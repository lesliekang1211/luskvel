package storage

import (
	"context"
	"database/sql"
	"errors"
	"github.com/pressly/goose/v3"
	"luskvel/internal/storage/queries"
	"luskvel/migrations/local"
	_ "modernc.org/sqlite"
)

type Note struct {
	Rev    int64    `json:"rev"`
	Blocks []string `json:"blocks"`
}

func Open(ctx context.Context, path string) (*sql.DB, error) {
	db, e := sql.Open("sqlite", path+"?_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_pragma=busy_timeout(3000)")
	if e != nil {
		return nil, e
	}
	db.SetMaxOpenConns(1)
	p, e := goose.NewProvider(goose.DialectSQLite3, db, local.FS)
	if e == nil {
		_, e = p.Up(ctx)
	}
	if e != nil {
		db.Close()
		return nil, e
	}
	return db, nil
}
func Load(ctx context.Context, db *sql.DB) (Note, error) {
	rows, e := queries.New(db).ReadNote(ctx)
	var n Note
	if e != nil {
		return n, e
	}
	if len(rows) != 3 {
		return n, errors.New("incomplete note")
	}
	for _, r := range rows {
		n.Blocks = append(n.Blocks, r.Body)
		n.Rev = r.Rev
	}
	return n, nil
}
func Save(ctx context.Context, db *sql.DB, n Note) error {
	if len(n.Blocks) != 3 {
		return errors.New("invalid blocks")
	}
	tx, e := db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	q := queries.New(tx)
	if count, e := q.Advance(ctx, n.Rev); e != nil || count != 1 {
		return errors.New("revision conflict")
	}
	for i, s := range n.Blocks {
		if count, e := q.Edit(ctx, queries.EditParams{ID: int64(i + 1), Body: s}); e != nil || count != 1 {
			return errors.New("edit failed")
		}
	}
	return tx.Commit()
}
