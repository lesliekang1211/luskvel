package workspace

import (
	"errors"
	"testing"
)

func TestGraphCopyAndDetach(t *testing.T) {
	ctx := t.Context()
	s, e := Open(ctx, t.TempDir(), "")
	check(t, e)
	defer s.Close()
	tree, e := s.Tree(ctx)
	check(t, e)
	d, e := s.Read(ctx, tree.Active)
	check(t, e)
	a, b, c := d.Blocks[0].ID, d.Blocks[1].ID, d.Blocks[2].ID
	for _, edge := range [][3]string{{a, b, "embed"}, {b, a, "embed"}, {a, c, "ref"}} {
		check(t, s.Link(ctx, Move{ID: d.ID, Rev: d.Rev, Block: edge[0], Target: edge[1]}, edge[2]))
		d.Rev++
	}
	copied, e := s.Copy(ctx, Move{ID: d.ID, Rev: d.Rev}, []string{a, b})
	check(t, e)
	if copied.IDs[a] == a || copied.IDs[b] == b {
		t.Fatal("identity")
	}
	edges, e := s.Edges(ctx, copied.ID)
	check(t, e)
	if len(edges) != 3 || edges[0].Target != copied.IDs[b] || edges[1].Target != copied.IDs[a] || edges[2].Target != c {
		t.Fatal(edges)
	}
	check(t, s.MoveBlock(ctx, Move{ID: d.ID, Rev: d.Rev, Block: c, Target: copied.ID}))
	edges, e = s.Edges(ctx, d.ID)
	check(t, e)
	if edges[2].TargetDoc != copied.ID || edges[2].Target != c {
		t.Fatal(edges)
	}
	m := Move{ID: d.ID, Rev: d.Rev, Block: edges[0].Slot}
	if !errors.Is(s.Unlink(ctx, m, true), ErrConflict) {
		t.Fatal("stale")
	}
	m.Rev++
	check(t, s.Unlink(ctx, m, true))
	final, e := s.Read(ctx, d.ID)
	check(t, e)
	if len(final.Blocks) != 3 || final.Blocks[1].ID == b || final.Blocks[1].Text != d.Blocks[1].Text {
		t.Fatal(final)
	}
}
