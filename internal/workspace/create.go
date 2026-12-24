package workspace

import (
	"context"
	"strings"
	"unicode/utf8"
)

func validTitle(title string) bool {
	return strings.TrimSpace(title) != "" && utf8.RuneCountInString(title) <= 200
}

func (s *Store) Create(ctx context.Context, parent, title string) (string, error) {
	if !validTitle(title) {
		return "", ErrInvalid
	}
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return "", e
	}
	defer tx.Rollback()
	id := newID()
	_, e = tx.ExecContext(ctx, `INSERT INTO documents(id,notebook_id,parent_id,title,sort_key)
 SELECT ?,id,nullif(?,''),?,(SELECT coalesce(max(sort_key),-1)+1 FROM documents WHERE parent_id IS nullif(?,''))
 FROM notebooks`, id, parent, title, parent)
	if e != nil {
		return "", e
	}
	if e = insertBlock(ctx, tx, id, 0, Block{ID: newID(), Kind: "paragraph"}); e != nil {
		return "", e
	}
	return id, tx.Commit()
}
