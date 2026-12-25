package workspace

import (
	"errors"
	"reflect"
	"strings"
	"testing"
)

func TestFormulaKindChanges(t *testing.T) {
	f := Block{Kind: "formula", Text: " x "}
	p := Block{Kind: "paragraph", Text: "$ x $", Rich: `{"type":"doc","content":[{"type":"paragraph","content":[{"type":"inlineMath","attrs":{"rawLatex":" x "}}]}]}`}
	if !compatibleKinds(f, p) || !compatibleKinds(p, f) {
		t.Fatal("lossless conversion")
	}
	for _, other := range []Block{{Kind: "python", Text: f.Text}, {Kind: "paragraph", Text: p.Text}, {Kind: "paragraph", Text: p.Text, Rich: strings.Replace(p.Rich, " x ", "x", 1)}} {
		if compatibleKinds(f, other) || compatibleKinds(other, f) {
			t.Fatal("unsafe conversion", other)
		}
	}
}

func TestDiskFull(t *testing.T) {
	ctx := t.Context()
	s, e := Open(ctx, t.TempDir(), "")
	check(t, e)
	defer s.Close()
	tree, e := s.Tree(ctx)
	check(t, e)
	doc, e := s.Read(ctx, tree.Active)
	check(t, e)
	before := doc.Blocks[0].Text
	_, e = s.db.Exec("PRAGMA max_page_count=1")
	check(t, e)
	doc.Blocks[0].Text = strings.Repeat("测", 100000)
	var full interface{ Code() int }
	if _, e = s.Apply(ctx, doc); !errors.As(e, &full) || full.Code() != 13 {
		t.Fatalf("expected SQLITE_FULL, got %v", e)
	}
	restored, e := s.Read(ctx, doc.ID)
	check(t, e)
	if restored.Rev != doc.Rev || restored.Blocks[0].Text != before {
		t.Fatal("partial write")
	}
	_, e = s.db.Exec("PRAGMA max_page_count=100000")
	check(t, e)
	saved, e := s.Apply(ctx, doc)
	check(t, e)
	if saved.Rev != doc.Rev+1 {
		t.Fatal("retry")
	}
}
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
