package workspace

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestBackupRegistry(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	s, e := Open(ctx, root, "")
	check(t, e)
	defer s.Close()
	if !slices.Equal(workspaceDirs, []string{"assets", "staging"}) {
		t.Fatal("register or explicitly exclude new workspace resource")
	}
	entries, e := os.ReadDir(root)
	check(t, e)
	for _, entry := range entries {
		if entry.IsDir() && !slices.Contains(workspaceDirs, entry.Name()) {
			t.Fatal(entry.Name())
		}
	}
	dir := t.TempDir()
	check(t, s.Snapshot(ctx, dir))
	_, e = VerifySnapshot(ctx, dir)
	check(t, e)
	_, e = s.db.Exec("create table future(id integer primary key)")
	check(t, e)
	dir = t.TempDir()
	check(t, s.Snapshot(ctx, dir))
	if _, e = VerifySnapshot(ctx, dir); e == nil {
		t.Fatal("unregistered table passed")
	}
	if _, e = os.Stat(filepath.Join(dir, "writer.lock")); !os.IsNotExist(e) {
		t.Fatal("lock included")
	}
}
func TestReleaseSafetyCopy(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	run := func() { s, e := Open(ctx, root, ""); check(t, e); check(t, s.Close()) }
	run()
	check(t, os.WriteFile(filepath.Join(root, "desktop-release"), []byte("P2.2"), 0600))
	run()
	run()
	paths, e := filepath.Glob(filepath.Join(root, "before-upgrade-*"))
	check(t, e)
	if len(paths) != 1 {
		t.Fatal(paths)
	}
	_, e = VerifySnapshot(ctx, paths[0])
	check(t, e)
}
