// Package remote is the single-owner transactional API shared by Vercel and tests.
package remote

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

var ErrDenied = errors.New("access denied")
var ErrConflict = errors.New("version conflict")
var ErrLimited = errors.New("retry later")
var ErrInvalid = errors.New("invalid request")

// Migrate runs separately from requests. The singleton row serializes writes
// across function instances, including revocation and receipt creation.
func Migrate(ctx context.Context, db *sql.DB) error {
	for _, q := range []string{
		"CREATE TABLE IF NOT EXISTS p7_state (name TEXT PRIMARY KEY, body TEXT NOT NULL)",
		"INSERT INTO p7_state(name,body) VALUES('owner','{}') ON CONFLICT(name) DO NOTHING",
		"CREATE TABLE IF NOT EXISTS p7_objects (id TEXT PRIMARY KEY, rev BIGINT NOT NULL, payload TEXT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS p7_uploads(id TEXT PRIMARY KEY,doc TEXT NOT NULL,version BIGINT NOT NULL,epoch BIGINT NOT NULL,parts INTEGER NOT NULL)",
		"CREATE TABLE IF NOT EXISTS p7_parts(path TEXT PRIMARY KEY,upload TEXT NOT NULL,body TEXT NOT NULL,done INTEGER NOT NULL,expires BIGINT NOT NULL)",
		"CREATE TABLE IF NOT EXISTS p7_receipts (id TEXT PRIMARY KEY, digest TEXT NOT NULL, seq BIGINT NOT NULL)",
	} {
		if _, err := db.ExecContext(ctx, q); err != nil {
			return err
		}
	}
	return nil
}

type Store struct{ DB *sql.DB }
type owner struct {
	Trusted                                                                                   map[string]int64
	Epoch, Step, Failures, Retry, SessionExpiry, CodeExpiry, AccessExpiry, RefreshExpiry, Seq int64
	Session, CSRF, Code, Challenge, Callback, Access, Refresh                                 string
	Spent                                                                                     map[string]bool
	Replace                                                                                   bool
}
type change func(*sql.Tx, *owner) error

func (s Store) write(ctx context.Context, fn change) error {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var raw string
	if e = tx.QueryRowContext(ctx, "UPDATE p7_state SET body=body WHERE name='owner' RETURNING body").Scan(&raw); e != nil {
		return e
	}
	var o owner
	if e = json.Unmarshal([]byte(raw), &o); e != nil {
		return e
	}
	if o.Spent == nil {
		o.Spent = map[string]bool{}
	}
	if e = fn(tx, &o); e != nil {
		return e
	}
	b, e := json.Marshal(o)
	if e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, "UPDATE p7_state SET body=$1 WHERE name='owner'", string(b)); e != nil {
		return e
	}
	return tx.Commit()
}
