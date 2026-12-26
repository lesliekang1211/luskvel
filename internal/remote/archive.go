package remote

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

type Snapshot struct {
	Day        string
	Seq, Epoch int64
	Objects    map[string]Saved
	Parts      []Part
}
type Saved struct {
	Revision int64
	Payload  string
}
type PartReader interface {
	Read(context.Context, Part) ([]byte, error)
}

// Archive is run by a separate job against a separate database. Authentication
// material, bearer tokens and live upload grants are deliberately not copied.
func (s Server) Archive(ctx context.Context, dest *sql.DB) error {
	if dest == s.DB {
		return ErrInvalid
	}
	day := s.Now().UTC().Format(time.DateOnly)
	point := Snapshot{Day: day, Objects: map[string]Saved{}}
	err := s.write(ctx, func(tx *sql.Tx, o *owner) error {
		point.Seq = o.Seq
		point.Epoch = o.Epoch
		rows, e := tx.QueryContext(ctx, "SELECT id,rev,payload FROM p7_objects")
		if e != nil {
			return e
		}
		for rows.Next() {
			var id string
			var v Saved
			if e = rows.Scan(&id, &v.Revision, &v.Payload); e != nil {
				rows.Close()
				return e
			}
			point.Objects[id] = v
		}
		if e = rows.Err(); e != nil {
			return e
		}
		rows, e = tx.QueryContext(ctx, `SELECT p.body FROM p7_parts p JOIN p7_uploads u ON p.upload=u.id JOIN p7_objects d ON d.id=u.doc
 WHERE u.version=d.rev AND d.payload<>'' AND u.parts=(SELECT COUNT(*) FROM p7_parts f WHERE f.upload=u.id AND f.done=1) ORDER BY p.path`)
		if e != nil {
			return e
		}
		for rows.Next() {
			var raw string
			var p Part
			if rows.Scan(&raw) != nil || json.Unmarshal([]byte(raw), &p) != nil {
				rows.Close()
				return ErrInvalid
			}
			point.Parts = append(point.Parts, p)
		}
		return rows.Err()
	})
	if err != nil {
		return err
	}
	tx, e := dest.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	for _, q := range []string{"CREATE TABLE IF NOT EXISTS private_history(day TEXT PRIMARY KEY,body TEXT NOT NULL,digest TEXT NOT NULL)", "CREATE TABLE IF NOT EXISTS part_history(day TEXT,path TEXT,body TEXT NOT NULL,PRIMARY KEY(day,path))"} {
		if _, e = tx.ExecContext(ctx, q); e != nil {
			return e
		}
	}
	b, e := json.Marshal(point)
	if e != nil {
		return e
	}
	result, e := tx.ExecContext(ctx, "INSERT INTO private_history VALUES($1,$2,$3) ON CONFLICT(day) DO NOTHING", day, string(b), Digest(string(b)))
	if e != nil {
		return e
	}
	if n, e := result.RowsAffected(); e != nil || n == 0 {
		return e
	}
	for _, p := range point.Parts {
		reader, ok := s.Bucket.(PartReader)
		if !ok {
			return ErrInvalid
		}
		data, e := reader.Read(ctx, p)
		if e != nil {
			return e
		}
		if len(data) != p.Size || Digest(string(data)) != p.Hash {
			return ErrInvalid
		}
		if _, e = tx.ExecContext(ctx, "INSERT INTO part_history VALUES($1,$2,$3)", day, p.Path(), enc.EncodeToString(data)); e != nil {
			return e
		}
	}
	cutoff := s.Now().UTC().AddDate(0, 0, -6).Format(time.DateOnly)
	for _, q := range []string{"DELETE FROM part_history WHERE day<$1", "DELETE FROM private_history WHERE day<$1"} {
		if _, e = tx.ExecContext(ctx, q, cutoff); e != nil {
			return e
		}
	}
	return tx.Commit()
}

// RecoverIsolated verifies the complete point. It never makes it live. A
// stale or missing external watermark cannot authorize an online restore.
func RecoverIsolated(ctx context.Context, archive *sql.DB, day string, seq, epoch int64, save func(Part, []byte) error) (Snapshot, error) {
	var raw, digest string
	if e := archive.QueryRowContext(ctx, "SELECT body,digest FROM private_history WHERE day=$1", day).Scan(&raw, &digest); e != nil {
		return Snapshot{}, e
	}
	var snap Snapshot
	if Digest(raw) != digest || json.Unmarshal([]byte(raw), &snap) != nil || snap.Day != day {
		return Snapshot{}, ErrInvalid
	}
	if epoch < 1 || snap.Seq != seq || snap.Epoch != epoch {
		return Snapshot{}, ErrDenied
	}
	for _, p := range snap.Parts {
		var encoded string
		if e := archive.QueryRowContext(ctx, "SELECT body FROM part_history WHERE day=$1 AND path=$2", day, p.Path()).Scan(&encoded); e != nil {
			return Snapshot{}, e
		}
		b, e := enc.DecodeString(encoded)
		if e != nil || len(b) != p.Size || Digest(string(b)) != p.Hash || save == nil {
			return Snapshot{}, errors.New("invalid part")
		}
		if e = save(p, b); e != nil {
			return Snapshot{}, e
		}
	}
	return snap, nil
}
