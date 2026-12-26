package remote

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"
)

const Chunk = 8 << 20

type Part struct {
	Upload, Document string
	Version          int64
	Number, Count    int
	Hash             string
	Size             int
}

func (p Part) Path() string { return fmt.Sprintf("private/%s/%d", p.Upload, p.Number) }

type Ticket struct {
	URL     string
	Headers http.Header
	Done    bool
}
type Bucket interface {
	Sign(context.Context, Part, time.Time) (Ticket, error)
	Check(context.Context, Part) error
	Delete(context.Context, Part) error
}

func (s Server) Part(ctx context.Context, c Credentials, p Part, confirm bool) (Ticket, error) {
	var t Ticket
	if s.Bucket == nil {
		return t, errors.New("bucket not configured")
	}
	if !opaque.MatchString(p.Upload) || !opaque.MatchString(p.Document) || p.Version < 1 || p.Number < 0 || p.Number >= p.Count || p.Count > 128 || p.Size <= 28 || p.Size > Chunk+28 || !opaque.MatchString(p.Hash) {
		return t, ErrInvalid
	}
	err := s.authorized(ctx, c, func(tx *sql.Tx, o *owner) error {
		var rev int64
		if e := tx.QueryRowContext(ctx, "SELECT rev FROM p7_objects WHERE id=$1 AND payload<>''", p.Document).Scan(&rev); e != nil || rev != p.Version {
			return ErrConflict
		}
		var doc string
		var version, epoch int64
		var count int
		_, e := tx.ExecContext(ctx, "INSERT INTO p7_uploads VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING", p.Upload, p.Document, p.Version, c.Epoch, p.Count)
		if e != nil {
			return e
		}
		if e = tx.QueryRowContext(ctx, "SELECT doc,version,epoch,parts FROM p7_uploads WHERE id=$1", p.Upload).Scan(&doc, &version, &epoch, &count); e != nil {
			return e
		}
		if doc != p.Document || version != rev || epoch != c.Epoch || count != p.Count {
			return ErrConflict
		}
		b, _ := json.Marshal(p)
		var raw string
		var done int
		e = tx.QueryRowContext(ctx, "SELECT body,done FROM p7_parts WHERE path=$1", p.Path()).Scan(&raw, &done)
		if e == nil {
			if raw != string(b) {
				return ErrConflict
			}
			if done == 1 {
				t.Done = true
				return nil
			}
		} else if !errors.Is(e, sql.ErrNoRows) {
			return e
		} else if confirm {
			return ErrConflict
		}
		if confirm {
			if e = s.Bucket.Check(ctx, p); e != nil {
				return e
			}
			_, e = tx.ExecContext(ctx, "UPDATE p7_parts SET done=1 WHERE path=$1", p.Path())
			t.Done = e == nil
			return e
		}
		now := s.Now()
		_, e = tx.ExecContext(ctx, "INSERT INTO p7_parts VALUES($1,$2,$3,0,$4) ON CONFLICT(path) DO UPDATE SET expires=excluded.expires", p.Path(), p.Upload, string(b), now.Unix()+300)
		if e != nil {
			return e
		}
		t, e = s.Bucket.Sign(ctx, p, now)
		return e
	})
	if err != nil {
		return Ticket{}, err
	}
	return t, nil
}

// Cleanup waits until outstanding PUT grants expire. An obsolete document
// version cannot acquire another ticket or attach late-arriving parts.
func (s Server) Cleanup(ctx context.Context) error {
	if s.Bucket == nil {
		return ErrInvalid
	}
	rows, e := s.DB.QueryContext(ctx, `SELECT p.body FROM p7_parts p JOIN p7_uploads u ON u.id=p.upload LEFT JOIN p7_objects d ON d.id=u.doc
 WHERE p.expires<=$1 AND (d.id IS NULL OR d.rev<>u.version OR d.payload='') LIMIT 128`, s.Now().Unix())
	if e != nil {
		return e
	}
	defer rows.Close()
	var obsolete []Part
	for rows.Next() {
		var raw string
		var p Part
		if rows.Scan(&raw) != nil || json.Unmarshal([]byte(raw), &p) != nil {
			return ErrInvalid
		}
		obsolete = append(obsolete, p)
	}
	if e = rows.Err(); e != nil {
		return e
	}
	for _, p := range obsolete {
		if e = s.Bucket.Delete(ctx, p); e != nil {
			return e
		}
		if _, e = s.DB.ExecContext(ctx, "DELETE FROM p7_parts WHERE path=$1", p.Path()); e != nil {
			return e
		}
	}
	return nil
}
func (s Server) Complete(ctx context.Context, c Credentials, id string) error {
	return s.authorized(ctx, c, func(tx *sql.Tx, o *owner) error {
		var parts, done int
		e := tx.QueryRowContext(ctx, `SELECT u.parts,(SELECT COUNT(*) FROM p7_parts p WHERE p.upload=u.id AND p.done=1) FROM p7_uploads u JOIN p7_objects d ON d.id=u.doc WHERE u.id=$1 AND u.epoch=$2 AND d.rev=u.version AND d.payload<>''`, id, c.Epoch).Scan(&parts, &done)
		if e != nil || parts != done {
			return ErrConflict
		}
		return nil
	})
}
