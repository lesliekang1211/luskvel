package workspace

import (
	"database/sql"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/pressly/goose/v3"
	migration "luskvel/migrations/workspace"
)

func TestBeforePythonUpgrade(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	check(t, os.Mkdir(filepath.Join(root, "assets"), 0700))
	db, e := sql.Open("sqlite", dsn(filepath.Join(root, "workspace.db")))
	check(t, e)
	provider, e := goose.NewProvider(goose.DialectSQLite3, db, migration.FS)
	check(t, e)
	_, e = provider.UpTo(ctx, 3)
	check(t, e)
	old := Store{db: db, root: root}
	check(t, old.initialize(ctx, ""))
	tree, e := old.Tree(ctx)
	check(t, e)
	before, e := old.Read(ctx, tree.Active)
	check(t, e)
	check(t, db.Close())
	_, e = VerifySnapshot(ctx, root)
	check(t, e)
	upgraded, e := Open(ctx, root, "")
	check(t, e)
	after, e := upgraded.Read(ctx, tree.Active)
	check(t, e)
	if !reflect.DeepEqual(before, after) {
		t.Fatal("changed old document")
	}
	copies, e := filepath.Glob(filepath.Join(root, "before-upgrade-*"))
	check(t, e)
	if len(copies) != 1 {
		t.Fatal("missing pre-upgrade copy")
	}
	_, e = VerifySnapshot(ctx, copies[0])
	check(t, e)
	r := Run{ID: newID(), Doc: after.ID, Placement: after.Blocks[1].ID}
	check(t, upgraded.BeginRun(ctx, r))
	check(t, upgraded.Close())
	reopened, e := Open(ctx, root, "")
	check(t, e)
	defer reopened.Close()
	list, e := reopened.RunHistory(ctx, r.Doc, r.Placement, "list", "", 0)
	check(t, e)
	if len(list.Items) != 1 || list.Items[0].State != "lost" {
		t.Fatal("interrupted run incorrectly resumed")
	}
}
