package workspace

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"strings"
	"time"
	"unicode/utf8"
)

// Library entries are namespaced preferences. Payloads stay separate so listing
// templates never loads their rich bodies. Block ownership is resolved on read.
type LibraryItem struct {
	Key, Kind, Doc, Block, Label string
	Offset                       int
	Created                      int64
}
type LibraryResult struct {
	Active string
	Items  []LibraryItem
}

func saveItem(ctx context.Context, tx *sql.Tx, x LibraryItem) error {
	b, e := json.Marshal(x)
	if e != nil {
		return e
	}
	_, e = tx.ExecContext(ctx, "INSERT OR REPLACE INTO preferences VALUES(?,?)", "lib/"+x.Key, string(b))
	return e
}
func recent(ctx context.Context, tx *sql.Tx, id string) error {
	x := LibraryItem{Key: "recent-" + id, Kind: "recent", Doc: id, Created: time.Now().UnixMilli()}
	if e := saveItem(ctx, tx, x); e != nil {
		return e
	}
	_, e := tx.ExecContext(ctx, "DELETE FROM preferences WHERE key IN (SELECT key FROM preferences WHERE key LIKE 'lib/recent-%' ORDER BY json_extract(value,'$.Created') DESC LIMIT -1 OFFSET 50)")
	return e
}
func (s *Store) Library(ctx context.Context, op string, x LibraryItem) (LibraryResult, error) {
	out := LibraryResult{Items: []LibraryItem{}}
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	x.Label = strings.TrimSpace(x.Label)
	if utf8.RuneCountInString(x.Label) > 180 || x.Offset < 0 {
		return out, ErrInvalid
	}
	if op == "list" {
		rows, e := tx.QueryContext(ctx, `SELECT p.value,coalesce(b.doc_id,d.id,'') FROM preferences p
 LEFT JOIN blocks b ON b.id=json_extract(p.value,'$.Block')
 LEFT JOIN documents d ON d.id=json_extract(p.value,'$.Doc') AND json_extract(p.value,'$.Block')=''
 WHERE p.key GLOB 'lib/*' ORDER BY json_extract(p.value,'$.Created') DESC`)
		if e != nil {
			return out, e
		}
		defer rows.Close()
		for rows.Next() {
			var data, owner string
			var item LibraryItem
			if e = rows.Scan(&data, &owner); e != nil {
				return out, e
			}
			if json.Unmarshal([]byte(data), &item) != nil {
				return out, ErrInvalid
			}
			item.Doc = owner
			if item.Doc != "" || item.Kind != "recent" && item.Kind != "day" {
				out.Items = append(out.Items, item)
			}
		}
		return out, rows.Err()
	}
	switch op {
	case "remove":
		if uuid.Validate(x.Key) != nil {
			return out, ErrInvalid
		}
		_, e = tx.ExecContext(ctx, "DELETE FROM preferences WHERE key IN (?,?)", "lib/"+x.Key, "template/"+x.Key)
	case "day", "apply":
		var blocks []Block
		if op == "day" {
			if _, err := time.Parse("2006-01-02", x.Label); err != nil {
				return out, ErrInvalid
			}
			x.Key = "day-" + x.Label
			e = tx.QueryRowContext(ctx, `SELECT json_extract(value,'$.Doc') FROM preferences WHERE key=?`, "lib/"+x.Key).Scan(&out.Active)
			if e == nil {
				var exists, trash bool
				if e = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM documents WHERE id=?),EXISTS(SELECT 1 FROM bin b JOIN archives a ON a.id=b.version WHERE a.doc=? AND b.block='')`, out.Active, out.Active).Scan(&exists, &trash); e != nil {
					return out, e
				}
				if exists {
					return out, nil
				}
				if trash {
					return out, ErrConflict
				}
			} else if !errors.Is(e, sql.ErrNoRows) {
				return out, e
			}
			blocks = []Block{{Kind: "paragraph"}}
		} else {
			if uuid.Validate(x.Key) != nil || !validTitle(x.Label) {
				return out, ErrInvalid
			}
			var raw string
			if e = tx.QueryRowContext(ctx, "SELECT value FROM preferences WHERE key=?", "template/"+x.Key).Scan(&raw); e != nil {
				return out, e
			}
			if json.Unmarshal([]byte(raw), &blocks) != nil {
				return out, ErrInvalid
			}
		}
		out.Active = newID()
		if _, e = tx.ExecContext(ctx, `INSERT INTO documents SELECT ?,id,NULL,?,(SELECT coalesce(max(sort_key),-1)+1 FROM documents WHERE parent_id IS NULL),0 FROM notebooks`, out.Active, x.Label); e != nil {
			return out, e
		}
		for i, b := range blocks {
			b.ID = newID()
			if e = insertBlock(ctx, tx, out.Active, i, b); e != nil {
				return out, e
			}
		}
		if e = checkSize(ctx, tx, out.Active); e != nil {
			return out, e
		}
		if op == "day" {
			e = saveItem(ctx, tx, LibraryItem{Key: x.Key, Kind: "day", Doc: out.Active, Label: x.Label, Created: time.Now().UnixMilli()})
		}
	case "tag", "star", "bookmark", "template":
		d, err := read(ctx, tx, x.Doc)
		if err != nil {
			return out, err
		}
		if x.Block != "" {
			found := false
			for _, b := range d.Blocks {
				if b.ID == x.Block {
					found = true
					break
				}
			}
			if !found {
				return out, ErrInvalid
			}
		}
		x.Key = newID()
		x.Created = time.Now().UnixMilli()
		x.Kind = op
		if op == "template" {
			if x.Label == "" || len(d.Blocks) == 0 {
				return out, ErrInvalid
			}
			raw, e := json.Marshal(d.Blocks)
			if e != nil {
				return out, e
			}
			if _, e = tx.ExecContext(ctx, "INSERT INTO preferences VALUES(?,?)", "template/"+x.Key, string(raw)); e != nil {
				return out, e
			}
		} else if op == "tag" || op == "star" {
			if op == "tag" {
				parts := strings.Split(x.Label, "/")
				if len(parts) > 12 {
					return out, ErrInvalid
				}
				for i, p := range parts {
					parts[i] = strings.TrimSpace(p)
					if parts[i] == "" {
						return out, ErrInvalid
					}
				}
				x.Label = strings.Join(parts, "/")
			}
			var exists bool
			if e = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM preferences WHERE key GLOB 'lib/*' AND json_extract(value,'$.Kind')=? AND (json_extract(value,'$.Doc')=? OR ?<>'') AND json_extract(value,'$.Block')=? AND (?='star' OR json_extract(value,'$.Label')=?))`, op, x.Doc, x.Block, x.Block, op, x.Label).Scan(&exists); e != nil {
				return out, e
			}
			if exists {
				return out, nil
			}
		}
		e = saveItem(ctx, tx, x)
	default:
		return out, ErrInvalid
	}
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
