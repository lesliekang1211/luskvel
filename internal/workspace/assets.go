package workspace

import (
	"context"
	"database/sql"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
)

func validHash(key string) bool { _, e := hex.DecodeString(key); return len(key) == 64 && e == nil }
func (s *Store) Attach(ctx context.Context, m Move, source string) error {
	f, e := os.Open(source)
	if e != nil {
		return e
	}
	defer f.Close()
	stat, e := f.Stat()
	if e != nil || !stat.Mode().IsRegular() {
		return ErrInvalid
	}
	data, e := io.ReadAll(io.LimitReader(f, (64<<20)+1))
	if e != nil || len(data) > 64<<20 {
		return ErrInvalid
	}
	hash := sum(data)
	file, e := os.CreateTemp(filepath.Join(s.root, "staging"), "attachment-")
	if e != nil {
		return e
	}
	defer os.Remove(file.Name())
	_, e = file.Write(data)
	if e == nil {
		e = file.Sync()
	}
	if closeErr := file.Close(); e == nil {
		e = closeErr
	}
	if e != nil {
		return e
	}
	dest := filepath.Join(s.root, "assets", hash)
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	if e = advance(ctx, tx, m.ID, m.Rev); e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, "INSERT OR IGNORE INTO assets VALUES(?)", hash); e != nil {
		return e
	}
	r, e := tx.ExecContext(ctx, "INSERT INTO attachments SELECT id,?,? FROM blocks WHERE id=? AND doc_id=?", hash, filepath.Base(source), m.Block, m.ID)
	if e != nil {
		return e
	}
	if n, _ := r.RowsAffected(); n != 1 {
		return ErrInvalid
	}
	if e = os.Rename(file.Name(), dest); e != nil {
		return e
	}
	return tx.Commit()
}
func (s *Store) ExportAsset(ctx context.Context, hash, dest string) error {
	if !validHash(hash) {
		return ErrInvalid
	}
	var known bool
	if e := s.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM assets WHERE hash=?)", hash).Scan(&known); e != nil || !known {
		return ErrInvalid
	}
	data, e := os.ReadFile(filepath.Join(s.root, "assets", hash))
	if e != nil || sum(data) != hash {
		return ErrInvalid
	}
	f, e := os.OpenFile(dest, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return e
	}
	if _, e = f.Write(data); e != nil {
		f.Close()
		return e
	}
	return f.Close()
}
func (s *Store) collect(ctx context.Context, tx *sql.Tx) error {
	if _, e := tx.ExecContext(ctx, "DELETE FROM archives WHERE reason='bin' AND id NOT IN (SELECT version FROM bin)"); e != nil {
		return e
	}
	if _, e := tx.ExecContext(ctx, "DELETE FROM fragments WHERE NOT EXISTS(SELECT 1 FROM parts WHERE parts.hash=fragments.hash)"); e != nil {
		return e
	}
	garbage, e := stringsFor(ctx, tx, `SELECT hash FROM assets EXCEPT SELECT payload FROM runs WHERE payload IS NOT NULL EXCEPT SELECT hash FROM attachments EXCEPT SELECT json_extract(j.value,'$.Hash') FROM fragments f,json_each(f.payload,'$.Files') j WHERE j.type='object'`)
	if e != nil {
		return e
	}
	for _, hash := range garbage {
		if !validHash(hash) {
			return ErrInvalid
		}
		if _, e = tx.ExecContext(ctx, "DELETE FROM assets WHERE hash=?", hash); e != nil {
			return e
		}
	}
	if e = tx.Commit(); e != nil {
		return e
	}
	for _, hash := range garbage {
		if e = os.Remove(filepath.Join(s.root, "assets", hash)); e != nil && !os.IsNotExist(e) {
			return e
		}
	}
	return nil
}
