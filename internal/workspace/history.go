package workspace

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"

	"strings"
	"time"
)

type JournalRequest struct {
	Selected                 []string
	Op, ID, Key, Block, Name string
	Rev                      int64
	Days                     int
}
type Version struct {
	Key, Doc, Title, Name, Reason, Batch, Block string
	Created                                     int64
	Count                                       int
}
type JournalResult struct {
	Active          string
	Versions, Trash []Version
	Preview         []Block
	Attachments     []Asset
	Days            int
}
type Asset struct{ Block, Hash, Name string }
type fragment struct {
	Block Block
	Edges []Edge
	Files []Asset
}
type snapshot struct {
	Entry
	Pos   int
	Items []fragment
}

func sum(data []byte) string { return fmt.Sprintf("%x", sha256.Sum256(data)) }
func files(ctx context.Context, q reader, id string) ([]Asset, error) {
	rows, e := q.QueryContext(ctx, `SELECT a.block,a.hash,a.name FROM attachments a JOIN blocks b ON b.id=a.block WHERE b.doc_id=? ORDER BY a.hash`, id)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	var out []Asset
	for rows.Next() {
		var a Asset
		if e = rows.Scan(&a.Block, &a.Hash, &a.Name); e != nil {
			return nil, e
		}
		out = append(out, a)
	}
	return out, rows.Err()
}
func capture(ctx context.Context, tx *sql.Tx, id, reason, name string, now int64) (string, error) {
	d, e := read(ctx, tx, id)
	if e != nil {
		return "", e
	}
	key := newID()
	if _, e = tx.ExecContext(ctx, `INSERT INTO archives SELECT ?,id,coalesce(parent_id,''),title,rev,sort_key,?,?,? FROM documents WHERE id=?`, key, now, name, reason, id); e != nil {
		return "", e
	}
	edges, e := relations(ctx, tx, id)
	if e != nil {
		return "", e
	}
	assets, e := files(ctx, tx, id)
	if e != nil {
		return "", e
	}
	links := map[string][]Edge{}
	for _, x := range edges {
		if x.SourceDoc == id {
			x.SourceDoc = ""
			x.TargetDoc = ""
			x.State = ""
			links[x.Src] = append(links[x.Src], x)
		}
	}
	refs := map[string][]Asset{}
	for _, x := range assets {
		refs[x.Block] = append(refs[x.Block], x)
	}
	for i, b := range d.Blocks {
		raw, e := json.Marshal(fragment{b, links[b.ID], refs[b.ID]})
		if e != nil {
			return "", e
		}
		hash := sum(raw)
		if _, e = tx.ExecContext(ctx, "INSERT OR IGNORE INTO fragments VALUES(?,?)", hash, string(raw)); e != nil {
			return "", e
		}
		if _, e = tx.ExecContext(ctx, "INSERT INTO parts VALUES(?,?,?,?)", key, i, b.ID, hash); e != nil {
			return "", e
		}
	}
	return key, nil
}
func fetch(ctx context.Context, tx *sql.Tx, key string) (snapshot, error) {
	var d snapshot
	e := tx.QueryRowContext(ctx, "SELECT doc,parent,title,rev,pos FROM archives WHERE id=?", key).Scan(&d.ID, &d.Parent, &d.Title, &d.Rev, &d.Pos)
	if e != nil {
		return d, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT p.hash,f.payload FROM parts p JOIN fragments f ON f.hash=p.hash WHERE p.version=? ORDER BY p.pos", key)
	if e != nil {
		return d, e
	}
	defer rows.Close()
	for rows.Next() {
		var hash string
		var data []byte
		var x fragment
		if e = rows.Scan(&hash, &data); e != nil {
			return d, e
		}
		if hash != sum(data) || json.Unmarshal(data, &x) != nil {
			return d, ErrInvalid
		}
		d.Items = append(d.Items, x)
	}
	return d, rows.Err()
}
func listVersions(ctx context.Context, tx *sql.Tx, id string, trash bool) ([]Version, error) {
	where := "WHERE a.doc=? AND a.reason<>'bin'"
	var args []any
	if trash {
		where = "WHERE b.depth=0 AND a.reason='bin'"
	} else if id == "" {
		where = "WHERE a.reason<>'bin'"
	} else {
		args = append(args, id)
	}
	rows, e := tx.QueryContext(ctx, `SELECT a.id,a.doc,a.title,a.name,a.reason,a.created,coalesce(b.batch,''),coalesce(b.block,''),
 (SELECT count(*) FROM bin z WHERE z.batch=b.batch)
 FROM archives a LEFT JOIN bin b ON b.version=a.id `+where+" ORDER BY a.created DESC,a.id DESC", args...)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []Version{}
	for rows.Next() {
		var v Version
		if e = rows.Scan(&v.Key, &v.Doc, &v.Title, &v.Name, &v.Reason, &v.Created, &v.Batch, &v.Block, &v.Count); e != nil {
			return nil, e
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func stringsFor(ctx context.Context, q reader, query string, args ...any) ([]string, error) {
	rows, e := q.QueryContext(ctx, query, args...)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	var result []string
	for rows.Next() {
		var s string
		if e = rows.Scan(&s); e != nil {
			return nil, e
		}
		result = append(result, s)
	}
	return result, rows.Err()
}
func (s *Store) Maintain(ctx context.Context, at time.Time) error {
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	now := at.Unix()
	var days int
	if e = tx.QueryRowContext(ctx, "SELECT value FROM preferences WHERE key='retention'").Scan(&days); e != nil {
		return e
	}
	if days < 1 || days > 36500 {
		return ErrInvalid
	}
	cutoff := now - int64(days)*86400
	ids, e := stringsFor(ctx, tx, `SELECT d.id FROM documents d LEFT JOIN checkpoints c ON d.id=c.doc
 WHERE c.doc IS NULL OR (d.rev<>c.rev AND c.created<=?)`, now-600)
	if e != nil {
		return e
	}
	for _, id := range ids {
		if _, e = capture(ctx, tx, id, "auto", "", now); e != nil {
			return e
		}
		if _, e = tx.ExecContext(ctx, "INSERT OR REPLACE INTO checkpoints SELECT id,rev,? FROM documents WHERE id=?", now, id); e != nil {
			return e
		}
	}
	if _, e = tx.ExecContext(ctx, "DELETE FROM bin WHERE version IN (SELECT id FROM archives WHERE created<=?)", cutoff); e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, "DELETE FROM archives WHERE reason NOT IN ('named','bin') AND created<=?", cutoff); e != nil {
		return e
	}
	return s.collect(ctx, tx)
}
func (s *Store) Journal(ctx context.Context, p JournalRequest) (JournalResult, error) {
	var out JournalResult
	now := time.Now().Unix()
	if p.Op == "tick" {
		return out, s.Maintain(ctx, time.Now())
	}
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if p.Op != "list" && p.Op != "preview" {
		var current int64
		if e = tx.QueryRowContext(ctx, "SELECT rev FROM documents WHERE id=?", p.ID).Scan(&current); e != nil {
			return out, e
		}
		if current != p.Rev {
			return out, ErrConflict
		}
	}
	switch p.Op {
	case "list":
		out.Versions, e = listVersions(ctx, tx, p.ID, false)
		if e == nil {
			out.Trash, e = listVersions(ctx, tx, p.ID, true)
		}
		if e == nil {
			out.Attachments, e = files(ctx, tx, p.ID)
		}
		if e == nil {
			e = tx.QueryRowContext(ctx, "SELECT value FROM preferences WHERE key='retention'").Scan(&out.Days)
		}
		return out, e
	case "preview":
		v, e := fetch(ctx, tx, p.Key)
		if e != nil {
			return out, e
		}
		out.Preview = []Block{}
		for _, x := range v.Items {
			out.Preview = append(out.Preview, x.Block)
			out.Attachments = append(out.Attachments, x.Files...)
		}
		return out, nil
	case "name":
		if strings.TrimSpace(p.Name) == "" || len([]rune(p.Name)) > 120 {
			return out, ErrInvalid
		}
		_, e = capture(ctx, tx, p.ID, "named", p.Name, now)
	case "restore", "saveAs":
		out.Active, e = restoreHistory(ctx, tx, p, now)
	case "trash", "tree", "removeBlock":
		out.Active, e = discard(ctx, tx, p, now)
	case "recover":
		out.Active, e = recoverBatch(ctx, tx, p.Key, now)
	case "purge":
		_, e = tx.ExecContext(ctx, "DELETE FROM bin WHERE batch=?", p.Key)
	case "deleteVersion":
		_, e = tx.ExecContext(ctx, "DELETE FROM archives WHERE id=? AND reason<>'bin'", p.Key)
	case "clearHistory":
		versions, err := listVersions(ctx, tx, p.Key, false)
		if err != nil {
			return out, err
		}
		if p.Key == "" || len(versions) != len(p.Selected) {
			return out, ErrConflict
		}
		for i, v := range versions {
			if v.Key != p.Selected[i] {
				return out, ErrConflict
			}
		}
		_, e = tx.ExecContext(ctx, "DELETE FROM archives WHERE doc=? AND reason<>'bin'", p.Key)
	case "retention":
		if p.Days < 1 || p.Days > 36500 {
			return out, ErrInvalid
		}
		_, e = tx.ExecContext(ctx, "UPDATE preferences SET value=? WHERE key='retention'", p.Days)
	default:
		return out, ErrInvalid
	}
	if e != nil {
		return out, e
	}
	if out.Active == "" {
		out.Active = p.ID
	}
	if p.Op == "purge" || p.Op == "deleteVersion" || p.Op == "clearHistory" {
		return out, s.collect(ctx, tx)
	}
	return out, tx.Commit()
}
