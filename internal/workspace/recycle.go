package workspace

import (
	"context"
	"database/sql"
	"errors"
	"slices"
)

func archiveDeletion(ctx context.Context, tx *sql.Tx, id, block, batch string, depth int, now int64) error {
	key, e := capture(ctx, tx, id, "safety", "", now)
	if e != nil {
		return e
	}
	copy := newID()
	if _, e = tx.ExecContext(ctx, `INSERT INTO archives SELECT ?,doc,parent,title,rev,pos,created,'','bin' FROM archives WHERE id=?`, copy, key); e != nil {
		return e
	}
	r, e := tx.ExecContext(ctx, `INSERT INTO parts SELECT ?,pos,block,hash FROM parts WHERE version=? AND (?='' OR block=?)`, copy, key, block, block)
	if e != nil {
		return e
	}
	if n, _ := r.RowsAffected(); block != "" && n != 1 {
		return ErrInvalid
	}
	_, e = tx.ExecContext(ctx, "INSERT INTO bin VALUES(?,?,?,?)", batch, copy, block, depth)
	return e
}
func discard(ctx context.Context, tx *sql.Tx, p JournalRequest, now int64) (string, error) {
	batch := newID()
	if p.Op == "removeBlock" {
		if p.Block == "" {
			return "", ErrInvalid
		}
		if e := archiveDeletion(ctx, tx, p.ID, p.Block, batch, 0, now); e != nil {
			return "", e
		}
		if e := advance(ctx, tx, p.ID, p.Rev); e != nil {
			return "", e
		}
		if _, e := tx.ExecContext(ctx, "DELETE FROM blocks WHERE id=? AND doc_id=?", p.Block, p.ID); e != nil {
			return "", e
		}
		_, e := tx.ExecContext(ctx, `WITH ordered AS MATERIALIZED (SELECT id,row_number() OVER(ORDER BY sort_key,id)-1 n FROM blocks WHERE doc_id=?) UPDATE blocks SET sort_key=(SELECT n FROM ordered WHERE ordered.id=blocks.id) WHERE doc_id=?`, p.ID, p.ID)
		return p.ID, e
	}
	ids := []string{p.ID}
	if p.Op == "tree" {
		var e error
		ids, e = stringsFor(ctx, tx, `WITH RECURSIVE branch(id,level) AS (SELECT ?,0 UNION ALL SELECT d.id,b.level+1 FROM documents d JOIN branch b ON d.parent_id=b.id) SELECT id FROM branch ORDER BY level`, p.ID)
		if e != nil {
			return "", e
		}
	}
	for i, id := range ids {
		if e := archiveDeletion(ctx, tx, id, "", batch, i, now); e != nil {
			return "", e
		}
	}
	if p.Op == "trash" {
		if _, e := tx.ExecContext(ctx, "UPDATE documents SET parent_id=(SELECT parent_id FROM documents WHERE id=?),rev=rev+1 WHERE parent_id=?", p.ID, p.ID); e != nil {
			return "", e
		}
	}
	var next string
	e := tx.QueryRowContext(ctx, `SELECT id FROM documents WHERE id NOT IN (SELECT a.doc FROM archives a JOIN bin b ON b.version=a.id WHERE b.batch=?) ORDER BY sort_key,id LIMIT 1`, batch).Scan(&next)
	if errors.Is(e, sql.ErrNoRows) {
		next = newID()
		if _, e = tx.ExecContext(ctx, "INSERT INTO documents SELECT ?,notebook_id,NULL,'未命名文档',0,0 FROM documents WHERE id=?", next, p.ID); e != nil {
			return "", e
		}
		e = insertBlock(ctx, tx, next, 0, Block{ID: newID(), Kind: "paragraph"})
	}
	if e != nil {
		return "", e
	}
	if _, e = tx.ExecContext(ctx, "UPDATE workspace SET active_doc=?", next); e != nil {
		return "", e
	}
	slices.Reverse(ids)
	for _, id := range ids {
		for _, query := range []string{"DELETE FROM blocks WHERE doc_id=?", "DELETE FROM checkpoints WHERE doc=?", "DELETE FROM documents WHERE id=?"} {
			if _, e = tx.ExecContext(ctx, query, id); e != nil {
				return "", e
			}
		}
	}
	return next, nil
}
func putItems(ctx context.Context, tx *sql.Tx, id string, items []fragment, ids map[string]string, pos int) error {
	for i, x := range items {
		b := x.Block
		b.ID = ids[b.ID]
		if e := insertBlock(ctx, tx, id, pos+i, b); e != nil {
			return e
		}
		if e := copyEdges(ctx, tx, x.Edges, ids); e != nil {
			return e
		}
		for _, asset := range x.Files {
			if _, e := tx.ExecContext(ctx, "INSERT INTO attachments VALUES(?,?,?)", b.ID, asset.Hash, asset.Name); e != nil {
				return e
			}
		}
	}
	return checkSize(ctx, tx, id)
}
func recoverBatch(ctx context.Context, tx *sql.Tx, batch string, now int64) (string, error) {
	keys, e := stringsFor(ctx, tx, "SELECT version FROM bin WHERE batch=? ORDER BY depth", batch)
	if e != nil {
		return "", e
	}
	if len(keys) == 0 {
		return "", ErrInvalid
	}
	var active string
	for _, key := range keys {
		v, e := fetch(ctx, tx, key)
		if e != nil {
			return "", e
		}
		if active == "" {
			active = v.ID
		}
		var block string
		if e = tx.QueryRowContext(ctx, "SELECT block FROM bin WHERE version=?", key).Scan(&block); e != nil {
			return "", e
		}
		pos := 0
		if block == "" {
			_, e = tx.ExecContext(ctx, `INSERT INTO documents SELECT ?,id,(SELECT id FROM documents WHERE id=?),?,?,? FROM notebooks`, v.ID, v.Parent, v.Title, v.Pos, v.Rev+1)
			if e != nil {
				return "", e
			}
		} else {
			if _, e = capture(ctx, tx, v.ID, "safety", "", now); e != nil {
				return "", e
			}
			if e = tx.QueryRowContext(ctx, "SELECT min(pos,(SELECT count(*) FROM blocks WHERE doc_id=?)) FROM parts WHERE version=?", v.ID, key).Scan(&pos); e != nil {
				return "", e
			}
			if _, e = tx.ExecContext(ctx, "UPDATE documents SET rev=rev+1 WHERE id=?", v.ID); e != nil {
				return "", e
			}
			if _, e = tx.ExecContext(ctx, "UPDATE blocks SET sort_key=sort_key+1 WHERE doc_id=? AND sort_key>=?", v.ID, pos); e != nil {
				return "", e
			}
		}
		ids := map[string]string{}
		for _, x := range v.Items {
			ids[x.Block.ID] = x.Block.ID
		}
		if e = putItems(ctx, tx, v.ID, v.Items, ids, pos); e != nil {
			return "", e
		}
	}
	_, e = tx.ExecContext(ctx, "DELETE FROM bin WHERE batch=?", batch)
	return active, e
}
func restoreHistory(ctx context.Context, tx *sql.Tx, p JournalRequest, now int64) (string, error) {
	v, e := fetch(ctx, tx, p.Key)
	if e != nil {
		return "", e
	}
	dest := p.ID
	asCopy := p.Op == "saveAs"
	if !asCopy && v.ID != dest {
		return "", ErrInvalid
	}
	if asCopy {
		dest = newID()
		_, e = tx.ExecContext(ctx, `INSERT INTO documents SELECT ?,id,NULL,?,(SELECT coalesce(max(sort_key),-1)+1 FROM documents),0 FROM notebooks`, dest, v.Title)
		if e != nil {
			return "", e
		}
	} else {
		if _, e = capture(ctx, tx, dest, "safety", "", now); e != nil {
			return "", e
		}
		if e = advance(ctx, tx, dest, p.Rev); e != nil {
			return "", e
		}
	}
	var items []fragment
	ids := map[string]string{}
	pos := 0
	for i, x := range v.Items {
		old := x.Block.ID
		if p.Block != "" && p.Block != old {
			continue
		}
		items = append(items, x)
		next := newID()
		if !asCopy {
			var owner string
			var oldPos int
			err := tx.QueryRowContext(ctx, "SELECT doc_id,sort_key FROM blocks WHERE id=?", old).Scan(&owner, &oldPos)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return "", err
			}
			if owner == dest {
				next = old
			} else if owner == "" {
				r, err := tx.ExecContext(ctx, "DELETE FROM bin WHERE block=? AND version IN (SELECT id FROM archives WHERE doc=?)", old, dest)
				if err != nil {
					return "", err
				}
				if n, _ := r.RowsAffected(); n == 1 {
					next = old
				}
			}
			if p.Block != "" {
				var count int
				if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM blocks WHERE doc_id=?", dest).Scan(&count); e != nil {
					return "", e
				}
				pos = min(i, count)
				if owner == dest {
					pos = oldPos
					if _, e = tx.ExecContext(ctx, "DELETE FROM blocks WHERE id=?", old); e != nil {
						return "", e
					}
				} else if _, e = tx.ExecContext(ctx, "UPDATE blocks SET sort_key=sort_key+1 WHERE doc_id=? AND sort_key>=?", dest, pos); e != nil {
					return "", e
				}
			}
		}
		ids[old] = next
	}
	if p.Block != "" && len(items) != 1 {
		return "", ErrInvalid
	}
	if !asCopy && p.Block == "" {
		if _, e = tx.ExecContext(ctx, "UPDATE documents SET title=? WHERE id=?", v.Title, dest); e != nil {
			return "", e
		}
		if _, e = tx.ExecContext(ctx, "DELETE FROM blocks WHERE doc_id=?", dest); e != nil {
			return "", e
		}
	}
	return dest, putItems(ctx, tx, dest, items, ids, pos)
}
