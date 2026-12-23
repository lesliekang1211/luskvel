package workspace

import (
	"context"
	"os"
	"path/filepath"
)

const schemaVersion = 2

func (s *Store) beforeUpgrade(ctx context.Context) error {
	stage, e := os.MkdirTemp(filepath.Join(s.root, "staging"), "migration-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(stage)
	if _, e = s.db.ExecContext(ctx, "VACUUM INTO ?", filepath.Join(stage, "workspace.db")); e != nil {
		return e
	}
	if e = os.CopyFS(filepath.Join(stage, "assets"), os.DirFS(filepath.Join(s.root, "assets"))); e != nil {
		return e
	}
	return os.Rename(stage, filepath.Join(s.root, "before-upgrade-"+newID()))
}
