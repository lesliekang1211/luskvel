package workspace

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/google/uuid"
	"os"
	"path/filepath"
	"strings"
)

// Fail closed when a migration adds state whose backup policy is unknown.
var workspaceDirs = []string{"assets", "staging"}

const registeredTables = "archives assets attachments bin blocks checkpoints documents edges fragments goose_db_version notebooks parts preferences workspace"

func (s *Store) Snapshot(ctx context.Context, dir string) error {
	s.runAssets.Lock()
	defer s.runAssets.Unlock()
	// Called on the serialized writer. Immutable blobs stay pinned through GC.
	if err := os.Mkdir(filepath.Join(dir, "assets"), 0700); err != nil {
		return err
	}
	if _, err := s.db.ExecContext(ctx, "VACUUM INTO ?", filepath.Join(dir, "workspace.db")); err != nil {
		return err
	}
	hashes, err := stringsFor(ctx, s.db, "SELECT hash FROM assets")
	if err != nil {
		return err
	}
	for _, h := range hashes {
		if !validHash(h) {
			return ErrInvalid
		}
		from, to := filepath.Join(s.root, "assets", h), filepath.Join(dir, "assets", h)
		if err = os.Link(from, to); err != nil {
			data, e := os.ReadFile(from)
			if e != nil {
				return e
			}
			if e = os.WriteFile(to, data, 0600); e != nil {
				return e
			}
		}
	}
	return nil
}

// VerifySnapshot never initializes, upgrades or writes the supplied database.
func VerifySnapshot(ctx context.Context, dir string) ([]string, error) {
	db, e := sql.Open("sqlite", dsn(filepath.Join(dir, "workspace.db"))+"?mode=ro&immutable=1&_pragma=trusted_schema(0)")
	if e != nil {
		return nil, e
	}
	defer db.Close()
	tables, e := stringsFor(ctx, db, "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
	if e != nil {
		return nil, e
	}
	version := schemaVersion
	registered := strings.Replace(registeredTables, "preferences workspace", "preferences run_heads runs workspace", 1)
	if strings.Join(tables, " ") == registeredTables {
		version = 3
	} else if strings.Join(tables, " ") != registered {
		return nil, ErrInvalid
	}
	var ok bool
	if e = db.QueryRowContext(ctx, `SELECT (SELECT max(version_id) FROM goose_db_version)=? AND (SELECT count(*) FROM workspace)=1
 AND NOT EXISTS(SELECT 1 FROM pragma_foreign_key_check) AND (SELECT integrity_check FROM pragma_integrity_check)='ok'
 AND NOT EXISTS(SELECT 1 FROM parts p JOIN fragments f ON p.hash=f.hash WHERE p.block<>json_extract(f.payload,'$.Block.id'))
 AND NOT EXISTS(SELECT json_extract(j.value,'$.Hash') FROM fragments f,json_each(f.payload,'$.Files') j WHERE j.type='object' EXCEPT SELECT hash FROM assets)`, version).Scan(&ok); e != nil {
		return nil, e
	}
	if !ok {
		return nil, ErrInvalid
	}
	// Targets may legitimately have been purged. Their permanent IDs must remain valid.
	rows, e := db.QueryContext(ctx, `SELECT id FROM documents UNION ALL SELECT id FROM blocks UNION ALL SELECT target FROM edges UNION ALL SELECT slot FROM edges UNION ALL SELECT id FROM workspace UNION ALL SELECT id FROM notebooks`)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if rows.Scan(&id) != nil || uuid.Validate(id) != nil {
			return nil, ErrInvalid
		}
	}
	if e = rows.Err(); e != nil {
		return nil, e
	}
	rows, e = db.QueryContext(ctx, "SELECT hash,payload FROM fragments")
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	for rows.Next() {
		var h string
		var data []byte
		var f fragment
		if rows.Scan(&h, &data) != nil || sum(data) != h || json.Unmarshal(data, &f) != nil {
			return nil, ErrInvalid
		}
	}
	if e = rows.Err(); e != nil {
		return nil, e
	}
	hashes, e := stringsFor(ctx, db, "SELECT hash FROM assets ORDER BY hash")
	if e != nil {
		return nil, e
	}
	files := []string{"workspace.db"}
	for _, h := range hashes {
		if !validHash(h) {
			return nil, ErrInvalid
		}
		name := "assets/" + h
		data, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil || sum(data) != h {
			return nil, ErrInvalid
		}
		files = append(files, name)
	}
	return files, nil
}
