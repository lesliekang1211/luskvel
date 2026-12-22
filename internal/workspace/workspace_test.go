package workspace

import (
	"errors"
	"github.com/google/uuid"
	"luskvel/internal/storage"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func check(t *testing.T, e error) {
	t.Helper()
	if e != nil {
		t.Fatal(e)
	}
}
func TestBootstrap(t *testing.T) {
	ctx := t.Context()
	dir := filepath.Join(t.TempDir(), "中文 # 目录")
	old := filepath.Join(t.TempDir(), "prototype.db")
	db, e := storage.Open(ctx, old)
	check(t, e)
	check(t, storage.Save(ctx, db, storage.Note{Blocks: []string{"原文", "print(1)", " % raw "}}))
	check(t, db.Close())
	s, e := Open(ctx, dir, old)
	check(t, e)
	defer s.Close()
	if _, e = Open(ctx, dir, old); !errors.Is(e, ErrLocked) {
		t.Fatalf("second writer: %v", e)
	}
	for _, sub := range []string{"assets", "staging"} {
		_, e = os.Stat(filepath.Join(dir, sub))
		check(t, e)
	}
	tree, e := s.Tree(ctx)
	check(t, e)
	d, e := s.Read(ctx, tree.Active)
	check(t, e)
	if d.Rev != 1 || d.Blocks[0].Text != "原文" || d.Blocks[2].Text != " % raw " {
		t.Fatal(d)
	}
	child, e := s.Create(ctx, d.ID, "下一级")
	check(t, e)
	if _, e = s.Create(ctx, newID(), "孤儿"); e == nil {
		t.Fatal("missing FK")
	}
	for _, id := range []string{child, d.ID, d.Blocks[0].ID, tree.Workspace} {
		if uuid.MustParse(id).Version() != 7 {
			t.Fatal(id)
		}
	}
	check(t, s.Close())
	s, e = Open(ctx, dir, "")
	check(t, e)
	defer s.Close()
	t2, e := s.Tree(ctx)
	check(t, e)
	if len(t2.Docs) != 2 || tree.Workspace != t2.Workspace {
		t.Fatal(t2)
	}
	d2, e := s.Read(ctx, tree.Active)
	check(t, e)
	if !reflect.DeepEqual(d, d2) {
		t.Fatal("reopen mismatch")
	}
	sub, e := s.Read(ctx, child)
	check(t, e)
	if sub.Parent != d.ID || len(sub.Blocks) != 1 {
		t.Fatal(sub)
	}
}
func TestBadImport(t *testing.T) {
	dir := t.TempDir()
	old := filepath.Join(dir, "bad.db")
	check(t, os.WriteFile(old, []byte("invalid"), 0600))
	if _, e := Open(t.Context(), dir, old); e == nil {
		t.Fatal("unexpected fallback")
	}
	s, e := Open(t.Context(), dir, "")
	check(t, e)
	s.Close()
}
