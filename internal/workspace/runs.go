package workspace

import (
	"context"
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"time"
)

type Run struct {
	ID, Doc, Placement, Source, Session, State, Environment string
	Ordinal                                                 int
	Started, Elapsed                                        int64
	Starred                                                 bool
}
type RunList struct {
	Items   []Run
	Display string
	Keep    int
}
type Output struct {
	Kind, Text string
	Rows       [][]string
}
type Payload struct {
	Code    string
	Outputs []Output
}

func (s *Store) BeginRun(ctx context.Context, r Run) error {
	_, e := s.db.ExecContext(ctx, "INSERT INTO runs(id,doc,placement,source,session,ordinal,started,elapsed,state,environment) VALUES(?,?,?,?,?,?,?,0,'running',?)", r.ID, r.Doc, r.Placement, r.Source, r.Session, r.Ordinal, r.Started, r.Environment)
	return e
}
func (s *Store) FinishRun(ctx context.Context, r Run, p Payload) error {
	s.runAssets.Lock()
	defer s.runAssets.Unlock()
	data, e := json.Marshal(p)
	if e != nil {
		return e
	}
	if len(data) > 6<<20 {
		return ErrInvalid
	}
	h := sum(data)
	f, e := os.CreateTemp(filepath.Join(s.root, "staging"), "result-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	_, e = f.Write(data)
	if e == nil {
		e = f.Sync()
	}
	if closeErr := f.Close(); e == nil {
		e = closeErr
	}
	if e != nil {
		return e
	}
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	if e = os.Rename(f.Name(), filepath.Join(s.root, "assets", h)); e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, "INSERT OR IGNORE INTO assets VALUES(?)", h); e != nil {
		return e
	}
	result, e := tx.ExecContext(ctx, "UPDATE runs SET payload=?,state=?,environment=?,elapsed=? WHERE id=? AND state='running' AND doc=? AND placement=?", h, r.State, r.Environment, time.Now().UnixMilli()-r.Started, r.ID, r.Doc, r.Placement)
	if e != nil {
		return e
	}
	if n, _ := result.RowsAffected(); n != 1 {
		return ErrConflict
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO run_heads(doc,placement,display) VALUES(?,?,?) ON CONFLICT(doc,placement) DO UPDATE SET display=excluded.display", r.Doc, r.Placement, r.ID); e != nil {
		return e
	}
	return s.trimRuns(ctx, tx, r.Doc, r.Placement)
}
func (s *Store) trimRuns(ctx context.Context, tx *sql.Tx, doc, slot string) error {
	_, e := tx.ExecContext(ctx, `DELETE FROM runs WHERE doc=?1 AND placement=?2 AND NOT starred AND state!='running'
 AND id NOT IN (SELECT id FROM runs WHERE doc=?1 AND placement=?2 AND state='ok' ORDER BY started DESC,id DESC LIMIT 1)
 AND id NOT IN (SELECT id FROM runs WHERE doc=?1 AND placement=?2 ORDER BY started DESC,id DESC LIMIT (SELECT keep FROM run_heads WHERE doc=?1 AND placement=?2))`, doc, slot)
	if e != nil {
		return e
	}
	return s.collect(ctx, tx)
}
func (s *Store) RunHistory(ctx context.Context, doc, slot, op, key string, keep int) (RunList, error) {
	list := RunList{Items: []Run{}, Keep: 5}
	if op != "list" {
		s.runAssets.Lock()
		defer s.runAssets.Unlock()
		tx, e := s.db.BeginTx(ctx, nil)
		if e != nil {
			return list, e
		}
		defer tx.Rollback()
		switch op {
		case "star":
			_, e = tx.ExecContext(ctx, "UPDATE runs SET starred=1-starred WHERE doc=? AND placement=? AND id=? AND payload IS NOT NULL", doc, slot, key)
		case "clear":
			_, e = tx.ExecContext(ctx, "UPDATE run_heads SET display='' WHERE doc=? AND placement=?", doc, slot)
		case "delete":
			if _, e = tx.ExecContext(ctx, "UPDATE run_heads SET display='' WHERE doc=? AND placement=? AND display=?", doc, slot, key); e != nil {
				return list, e
			}
			_, e = tx.ExecContext(ctx, "DELETE FROM runs WHERE doc=? AND placement=? AND id=? AND state!='running'", doc, slot, key)
		case "keep":
			if keep < 1 || keep > 100 {
				return list, ErrInvalid
			}
			_, e = tx.ExecContext(ctx, "INSERT INTO run_heads(doc,placement,keep,display) VALUES(?,?,?,'') ON CONFLICT(doc,placement) DO UPDATE SET keep=excluded.keep", doc, slot, keep)
		default:
			return list, ErrInvalid
		}
		if e != nil {
			return list, e
		}
		if e = s.trimRuns(ctx, tx, doc, slot); e != nil {
			return list, e
		}
	}
	e := s.db.QueryRowContext(ctx, "SELECT display,keep FROM run_heads WHERE doc=? AND placement=?", doc, slot).Scan(&list.Display, &list.Keep)
	if e != nil && e != sql.ErrNoRows {
		return list, e
	}
	rows, e := s.db.QueryContext(ctx, "SELECT id,doc,placement,source,session,state,environment,ordinal,started,elapsed,starred FROM runs WHERE doc=? AND placement=? ORDER BY started DESC,id DESC", doc, slot)
	if e != nil {
		return list, e
	}
	defer rows.Close()
	for rows.Next() {
		var r Run
		if e = rows.Scan(&r.ID, &r.Doc, &r.Placement, &r.Source, &r.Session, &r.State, &r.Environment, &r.Ordinal, &r.Started, &r.Elapsed, &r.Starred); e != nil {
			return list, e
		}
		list.Items = append(list.Items, r)
	}
	return list, rows.Err()
}
func (s *Store) ReadRun(ctx context.Context, doc, slot, key string) (Payload, error) {
	var p Payload
	var h string
	if e := s.db.QueryRowContext(ctx, "SELECT payload FROM runs WHERE id=? AND doc=? AND placement=?", key, doc, slot).Scan(&h); e != nil {
		return p, e
	}
	if !validHash(h) {
		return p, ErrInvalid
	}
	data, e := os.ReadFile(filepath.Join(s.root, "assets", h))
	if e != nil || len(data) > 6<<20 || sum(data) != h {
		return p, ErrInvalid
	}
	e = json.Unmarshal(data, &p)
	return p, e
}
func (s *Store) CheckCode(ctx context.Context, doc, slot, source, code string) error {
	var match bool
	err := s.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM blocks t WHERE t.id=?3 AND t.kind='python' AND coalesce(json_extract(t.content_json,'$.text'),'')=?4 AND
 ((?2=?3 AND t.doc_id=?1) OR EXISTS (SELECT 1 FROM edges e JOIN blocks b ON b.id=e.src WHERE b.doc_id=?1 AND e.kind='embed' AND e.slot=?2 AND e.target=?3)))`, doc, slot, source, code).Scan(&match)
	if err != nil {
		return err
	}
	if !match {
		return ErrConflict
	}
	return nil
}
func (s *Store) FailRun(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, "UPDATE runs SET state='lost' WHERE id=? AND state='running'", id)
	return err
}
