package workspace

import (
	"context"
	"database/sql"
	"encoding/json"
)

type Edge struct {
	Slot      string `json:"slot"`
	Src       string `json:"src"`
	Target    string `json:"target"`
	Kind      string `json:"kind"`
	SourceDoc string `json:"sourceDoc"`
	TargetDoc string `json:"targetDoc"`
	State     string `json:"state"`
}

func relations(ctx context.Context, q reader, id string) ([]Edge, error) {
	rows, e := q.QueryContext(ctx, `SELECT e.slot,e.src,e.target,e.kind,b.doc_id,coalesce(t.doc_id,''),
 CASE WHEN t.id IS NOT NULL THEN 'live' WHEN EXISTS(SELECT 1 FROM bin j JOIN parts p ON p.version=j.version WHERE p.block=e.target AND (j.block='' OR j.block=p.block)) THEN 'trash' ELSE 'gone' END
 FROM edges e JOIN blocks b ON e.src=b.id LEFT JOIN blocks t ON e.target=t.id
 WHERE e.src IN (SELECT id FROM blocks WHERE doc_id=?) OR e.target IN (SELECT id FROM blocks WHERE doc_id=?)
 ORDER BY e.slot`, id, id)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []Edge{}
	for rows.Next() {
		var edge Edge
		if e = rows.Scan(&edge.Slot, &edge.Src, &edge.Target, &edge.Kind, &edge.SourceDoc, &edge.TargetDoc, &edge.State); e != nil {
			return nil, e
		}
		out = append(out, edge)
	}
	return out, rows.Err()
}
func (s *Store) Edges(ctx context.Context, id string) ([]Edge, error) {
	return relations(ctx, s.db, id)
}

func (s *Store) Link(ctx context.Context, m Move, kind string) error {
	if kind != "ref" && kind != "embed" {
		return ErrInvalid
	}
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	if e = advance(ctx, tx, m.ID, m.Rev); e != nil {
		return e
	}
	r, e := tx.ExecContext(ctx, `INSERT OR IGNORE INTO edges(slot,src,target,kind)
 SELECT ?,s.id,t.id,? FROM blocks s,blocks t WHERE s.id=? AND s.doc_id=? AND t.id=?`, newID(), kind, m.Block, m.ID, m.Target)
	if e != nil {
		return e
	}
	if n, _ := r.RowsAffected(); n != 1 {
		return ErrInvalid
	}
	return tx.Commit()
}
func replaceID(ids map[string]string, id string) string {
	if v, ok := ids[id]; ok {
		return v
	}
	return id
}
func copyEdges(ctx context.Context, tx *sql.Tx, edges []Edge, ids map[string]string) error {
	for _, edge := range edges {
		if src, ok := ids[edge.Src]; ok {
			if _, e := tx.ExecContext(ctx, "INSERT INTO edges(slot,src,target,kind) VALUES(?,?,?,?)", newID(), src, replaceID(ids, edge.Target), edge.Kind); e != nil {
				return e
			}
		}
	}
	return nil
}
func copyFiles(ctx context.Context, tx *sql.Tx, ids map[string]string) error {
	for old, next := range ids {
		if _, e := tx.ExecContext(ctx, "INSERT INTO attachments SELECT ?,hash,name FROM attachments WHERE block=?", next, old); e != nil {
			return e
		}
	}
	return nil
}

type Copies struct {
	ID  string            `json:"id"`
	IDs map[string]string `json:"ids"`
}

func checkSize(ctx context.Context, tx *sql.Tx, id string) error {
	d, e := read(ctx, tx, id)
	if e != nil {
		return e
	}
	raw, e := json.Marshal(d)
	if e != nil || len(d.Blocks) > 10000 || len(raw)+36*len(d.Blocks) > 6<<20 {
		return ErrInvalid
	}
	return nil
}

// Copy a selection into a document, or all blocks into a new sibling.
func (s *Store) Copy(ctx context.Context, m Move, selected []string) (Copies, error) {
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return Copies{}, e
	}
	defer tx.Rollback()
	d, e := read(ctx, tx, m.ID)
	if e != nil {
		return Copies{}, e
	}
	if d.Rev != m.Rev {
		return Copies{}, ErrConflict
	}
	edges, e := relations(ctx, tx, d.ID)
	if e != nil {
		return Copies{}, e
	}
	out := Copies{m.Target, map[string]string{}}
	if out.ID == "" {
		out.ID = newID()
		name := []rune(d.Title)
		if len(name) > 194 {
			name = name[:194]
		}
		_, e = tx.ExecContext(ctx, `INSERT INTO documents(id,notebook_id,parent_id,title,sort_key)
 SELECT ?,notebook_id,parent_id,?,(SELECT coalesce(max(sort_key),-1)+1 FROM documents WHERE parent_id IS nullif(?,'')) FROM documents WHERE id=?`, out.ID, string(name)+" · 副本", d.Parent, d.ID)
	} else {
		e = advance(ctx, tx, out.ID, m.TargetRev)
	}
	if e != nil {
		return Copies{}, e
	}
	var pos int
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM blocks WHERE doc_id=?", out.ID).Scan(&pos); e != nil {
		return Copies{}, e
	}
	take := map[string]bool{}
	for _, id := range selected {
		take[id] = true
	}
	for _, b := range d.Blocks {
		if len(selected) > 0 && !take[b.ID] {
			continue
		}
		out.IDs[b.ID] = newID()
		b.ID = out.IDs[b.ID]
		if e = insertBlock(ctx, tx, out.ID, pos, b); e != nil {
			return Copies{}, e
		}
		pos++
	}
	if len(selected) > 0 && len(selected) != len(out.IDs) {
		return Copies{}, ErrInvalid
	}
	if e = copyFiles(ctx, tx, out.IDs); e != nil {
		return Copies{}, e
	}
	if e = copyEdges(ctx, tx, edges, out.IDs); e != nil {
		return Copies{}, e
	}
	if e = checkSize(ctx, tx, out.ID); e != nil {
		return Copies{}, e
	}
	return out, tx.Commit()
}

// Detaching inserts a new block immediately after its host. Removing only drops the slot.
func (s *Store) Unlink(ctx context.Context, m Move, detach bool) error {
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	if e = advance(ctx, tx, m.ID, m.Rev); e != nil {
		return e
	}
	var target, kind string
	var pos int
	e = tx.QueryRowContext(ctx, `SELECT e.target,e.kind,b.sort_key FROM edges e JOIN blocks b ON e.src=b.id WHERE b.doc_id=? AND e.slot=?`, m.ID, m.Block).Scan(&target, &kind, &pos)
	if e != nil {
		return e
	}
	if detach {
		if kind != "embed" {
			return ErrInvalid
		}
		var doc string
		if e = tx.QueryRowContext(ctx, "SELECT doc_id FROM blocks WHERE id=?", target).Scan(&doc); e != nil {
			return e
		}
		edges, e := relations(ctx, tx, doc)
		if e != nil {
			return e
		}
		if _, e = tx.ExecContext(ctx, "UPDATE blocks SET sort_key=sort_key+1 WHERE doc_id=? AND sort_key>?", m.ID, pos); e != nil {
			return e
		}
		id := newID()
		if _, e = tx.ExecContext(ctx, "INSERT INTO blocks(id,doc_id,kind,sort_key,content_json) SELECT ?,?,kind,?,content_json FROM blocks WHERE id=?", id, m.ID, pos+1, target); e != nil {
			return e
		}
		if e = copyFiles(ctx, tx, map[string]string{target: id}); e != nil {
			return e
		}
		if e = copyEdges(ctx, tx, edges, map[string]string{target: id}); e != nil {
			return e
		}
		if e = checkSize(ctx, tx, m.ID); e != nil {
			return e
		}
	}
	if _, e = tx.ExecContext(ctx, "DELETE FROM edges WHERE slot=?", m.Block); e != nil {
		return e
	}
	return tx.Commit()
}
