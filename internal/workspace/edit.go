package workspace

import (
	"context"
	"database/sql"
	"encoding/json"
	"unicode/utf8"
)

func (s *Store) Select(ctx context.Context, id string) (Document, error) {
	d, e := s.Read(ctx, id)
	if e != nil {
		return d, e
	}
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return d, e
	}
	defer tx.Rollback()
	result, e := tx.ExecContext(ctx, "UPDATE workspace SET active_doc=? WHERE active_doc<>?", id, id)
	if e != nil {
		return d, e
	}
	changed, e := result.RowsAffected()
	if e != nil {
		return d, e
	}
	var tracked bool
	if changed == 0 {
		if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM preferences WHERE key=?)", "lib/recent-"+id).Scan(&tracked); e != nil {
			return d, e
		}
	}
	if !tracked {
		if e = recent(ctx, tx, id); e != nil {
			return d, e
		}
	}
	return d, tx.Commit()
}

func advance(ctx context.Context, tx *sql.Tx, id string, rev int64) error {
	r, e := tx.ExecContext(ctx, "UPDATE documents SET rev=rev+1 WHERE id=? AND rev=?", id, rev)
	if e != nil {
		return e
	}
	n, e := r.RowsAffected()
	if e != nil {
		return e
	}
	if n != 1 {
		return ErrConflict
	}
	return nil
}

// A block may keep its ID across a math conversion only for one intact atom.
func compatibleKinds(a, b Block) bool {
	if a.Kind == b.Kind {
		return true
	}
	if a.Kind == "python" || b.Kind == "python" {
		return false
	}
	if b.Kind == "formula" {
		a, b = b, a
	}
	if a.Kind != "formula" {
		return true
	}
	var doc struct {
		Type    string
		Content []struct {
			Type    string
			Content []struct {
				Type  string
				Attrs struct{ RawLatex *string }
			}
		}
	}
	if json.Unmarshal([]byte(b.Rich), &doc) != nil || doc.Type != "doc" || len(doc.Content) != 1 {
		return false
	}
	line := doc.Content[0]
	if (line.Type != "paragraph" && line.Type != "heading") || len(line.Content) != 1 {
		return false
	}
	atom := line.Content[0]
	return atom.Type == "inlineMath" && atom.Attrs.RawLatex != nil && *atom.Attrs.RawLatex == a.Text && b.Text == "$"+a.Text+"$"
}

// Apply a complete ordered snapshot without allowing missing, foreign or duplicate IDs.
// Only a new block can arrive without an ID. No deletion is implicit.
func (s *Store) Apply(ctx context.Context, d Document) (Document, error) {
	if !validTitle(d.Title) || len(d.Blocks) > 10000 {
		return Document{}, ErrInvalid
	}
	raw, e := json.Marshal(d)
	if e != nil || len(raw)+36*len(d.Blocks) > 6<<20 {
		return Document{}, ErrInvalid
	}
	old, e := s.Read(ctx, d.ID)
	if e != nil {
		return Document{}, e
	}
	if old.Rev != d.Rev {
		return Document{}, ErrConflict
	}
	if old.Parent != d.Parent {
		return Document{}, ErrInvalid
	}
	prior := map[string]int{}
	for i, b := range old.Blocks {
		prior[b.ID] = i
	}
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return Document{}, e
	}
	defer tx.Rollback()
	if e = advance(ctx, tx, d.ID, d.Rev); e != nil {
		return Document{}, e
	}
	if _, e = tx.ExecContext(ctx, "UPDATE documents SET title=? WHERE id=?", d.Title, d.ID); e != nil {
		return Document{}, e
	}
	d.Blocks = append([]Block{}, d.Blocks...)
	for i, b := range d.Blocks {
		if b.Rich != "" && (len(b.Rich) > 1600000 || !json.Valid([]byte(b.Rich)) || b.Kind == "formula" || b.Kind == "python") {
			return Document{}, ErrInvalid
		}
		if utf8.RuneCountInString(b.Text) > 200000 {
			return Document{}, ErrInvalid
		}
		switch b.Kind {
		case "heading", "paragraph", "python", "formula":
		default:
			return Document{}, ErrInvalid
		}
		if b.ID == "" {
			b.ID = newID()
			d.Blocks[i] = b
			if e = insertBlock(ctx, tx, d.ID, i, b); e != nil {
				return Document{}, e
			}
			continue
		}
		j, ok := prior[b.ID]
		if !ok || !compatibleKinds(old.Blocks[j], b) {
			return Document{}, ErrInvalid
		}
		delete(prior, b.ID)
		if i == j && old.Blocks[j] == b {
			continue
		}
		if _, e = tx.ExecContext(ctx, "UPDATE blocks SET sort_key=?,kind=?,content_json=?,rev=rev+1 WHERE id=? AND doc_id=?", i, b.Kind, encode(b), b.ID, d.ID); e != nil {
			return Document{}, e
		}
	}
	if len(prior) > 0 {
		return Document{}, ErrInvalid
	}
	d.Rev++
	return d, tx.Commit()
}

type Move struct {
	ID        string `json:"id"`
	Rev       int64  `json:"rev"`
	Target    string `json:"target"`
	TargetRev int64  `json:"targetRev"`
	Block     string `json:"block"`
	Position  int    `json:"position"`
}

func (s *Store) MoveBlock(ctx context.Context, m Move) error {
	if m.ID == m.Target {
		return ErrInvalid
	}
	src, e := s.Read(ctx, m.ID)
	if e != nil {
		return e
	}
	dst, e := s.Read(ctx, m.Target)
	if e != nil {
		return e
	}
	if src.Rev != m.Rev || dst.Rev != m.TargetRev {
		return ErrConflict
	}
	var moved Block
	for _, b := range src.Blocks {
		if b.ID == m.Block {
			moved = b
		}
	}
	if moved.ID == "" || len(dst.Blocks) >= 10000 {
		return ErrInvalid
	}
	dst.Blocks = append(dst.Blocks, moved)
	if raw, e := json.Marshal(dst); e != nil || len(raw)+36*len(dst.Blocks) > 6<<20 {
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
	if e = advance(ctx, tx, m.Target, m.TargetRev); e != nil {
		return e
	}
	r, e := tx.ExecContext(ctx, `UPDATE blocks SET doc_id=?,sort_key=?,rev=rev+1 WHERE id=? AND doc_id=?`, m.Target, len(dst.Blocks)-1, m.Block, m.ID)
	if e != nil {
		return e
	}
	n, e := r.RowsAffected()
	if e != nil || n != 1 {
		return ErrConflict
	}
	pos := 0
	for _, b := range src.Blocks {
		if b.ID == m.Block {
			continue
		}
		if _, e = tx.ExecContext(ctx, "UPDATE blocks SET sort_key=? WHERE id=?", pos, b.ID); e != nil {
			return e
		}
		pos++
	}
	return tx.Commit()
}
func (s *Store) MoveDoc(ctx context.Context, m Move) error {
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	if e = advance(ctx, tx, m.ID, m.Rev); e != nil {
		return e
	}
	var cycle bool
	e = tx.QueryRowContext(ctx, `WITH RECURSIVE subtree(id) AS (SELECT ? UNION SELECT d.id FROM documents d JOIN subtree ON d.parent_id=subtree.id)
 SELECT EXISTS(SELECT 1 FROM subtree WHERE id=?)`, m.ID, m.Target).Scan(&cycle)
	if e != nil {
		return e
	}
	if cycle {
		return ErrInvalid
	}
	rows, e := tx.QueryContext(ctx, "SELECT id FROM documents WHERE parent_id IS nullif(?,'') AND id<>? ORDER BY sort_key,id", m.Target, m.ID)
	if e != nil {
		return e
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if e = rows.Scan(&id); e != nil {
			return e
		}
		ids = append(ids, id)
	}
	if e = rows.Err(); e != nil {
		return e
	}
	if m.Position < 0 || m.Position > len(ids) {
		return ErrInvalid
	}
	ids = append(ids, "")
	copy(ids[m.Position+1:], ids[m.Position:])
	ids[m.Position] = m.ID
	for pos, id := range ids {
		if _, e = tx.ExecContext(ctx, "UPDATE documents SET parent_id=nullif(?,''),sort_key=? WHERE id=?", m.Target, pos, id); e != nil {
			return e
		}
	}
	return tx.Commit()
}
