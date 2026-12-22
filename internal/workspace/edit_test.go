package workspace

import (
	"errors"
	"reflect"
	"testing"
)

func TestOperations(t *testing.T) {
	ctx := t.Context()
	s, e := Open(ctx, t.TempDir(), "")
	check(t, e)
	defer s.Close()
	tree, e := s.Tree(ctx)
	check(t, e)
	a := tree.Active
	b, e := s.Create(ctx, a, "目标")
	check(t, e)
	if s.MoveDoc(ctx, Move{ID: a, Target: b}) != ErrInvalid {
		t.Fatal("cycle")
	}
	doc, e := s.Read(ctx, a)
	check(t, e)
	doc.Blocks[0], doc.Blocks[1] = doc.Blocks[1], doc.Blocks[0]
	doc.Blocks = append(doc.Blocks, Block{Kind: "heading", Text: "章节"})
	doc.Title = "新标题"
	saved, e := s.Apply(ctx, doc)
	check(t, e)
	if _, e = s.Apply(ctx, doc); !errors.Is(e, ErrConflict) {
		t.Fatal(e)
	}
	for _, bad := range [][]Block{saved.Blocks[1:], append([]Block{saved.Blocks[1]}, saved.Blocks[1:]...)} {
		d := saved
		d.Blocks = bad
		if _, e = s.Apply(ctx, d); !errors.Is(e, ErrInvalid) {
			t.Fatal("accepted missing/duplicate")
		}
	}
	m := Move{ID: a, Rev: 1, Target: b, Block: saved.Blocks[1].ID}
	_, e = s.db.Exec("CREATE TEMP TRIGGER fail BEFORE UPDATE OF doc_id ON blocks BEGIN SELECT RAISE(ABORT,'test');END")
	check(t, e)
	if s.MoveBlock(ctx, m) == nil {
		t.Fatal("fault")
	}
	got, e := s.Read(ctx, a)
	check(t, e)
	if !reflect.DeepEqual(got, saved) {
		t.Fatal("partial commit")
	}
	_, e = s.db.Exec("DROP TRIGGER fail")
	check(t, e)
	check(t, s.MoveBlock(ctx, m))
	if s.MoveBlock(ctx, m) != ErrConflict {
		t.Fatal("replay")
	}
	got, e = s.Read(ctx, b)
	check(t, e)
	if got.Rev != 1 || got.Blocks[1] != saved.Blocks[1] {
		t.Fatal(got)
	}
	check(t, s.MoveDoc(ctx, Move{ID: b, Rev: 1, Position: 0}))
	tree, e = s.Tree(ctx)
	check(t, e)
	if tree.Docs[0].ID != b || tree.Docs[0].Parent != "" {
		t.Fatal(tree)
	}
}
