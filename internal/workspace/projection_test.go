package workspace

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestSyncCannotWrite(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	s, e := Open(ctx, dir, "")
	check(t, e)
	check(t, s.Close())
	ro, e := OpenForSync(ctx, dir)
	check(t, e)
	defer ro.Close()
	if _, e = ro.db.ExecContext(ctx, "UPDATE documents SET title='write'"); e == nil {
		t.Fatal("writable database")
	}
}
func TestPolicyMoves(t *testing.T) {
	ctx := t.Context()
	s, e := Open(ctx, t.TempDir(), "")
	check(t, e)
	defer s.Close()
	tree, e := s.Tree(ctx)
	check(t, e)
	a := tree.Active
	b, e := s.Create(ctx, a, "隐私来源")
	check(t, e)
	d, e := s.Read(ctx, b)
	check(t, e)
	hidden := d.Blocks[0].ID
	src, e := s.Read(ctx, a)
	check(t, e)
	block := src.Blocks[0].ID
	check(t, s.Link(ctx, Move{ID: a, Rev: src.Rev, Block: src.Blocks[1].ID, Target: hidden}, "ref"))
	all, e := s.Project(ctx, map[string]bool{a: true})
	check(t, e)
	if len(all.Notes) != 2 {
		t.Fatal("inheritance")
	}
	for _, left := range []bool{false, true} {
		for _, right := range []bool{false, true} {
			rules := map[string]bool{a: left, b: right}
			for _, reverse := range []bool{false, true} {
				from, to := a, b
				if reverse {
					from, to = to, from
				}
				x, e := s.Read(ctx, from)
				check(t, e)
				y, e := s.Read(ctx, to)
				check(t, e)
				check(t, s.MoveBlock(ctx, Move{ID: from, Rev: x.Rev, Target: to, TargetRev: y.Rev, Block: block, Position: 0}))
				p, e := s.Project(ctx, rules)
				check(t, e)
				data, _ := json.Marshal(p.Notes)
				if strings.Contains(string(data), block) != rules[to] || !left && strings.Contains(string(data), a) || !right && (strings.Contains(string(data), b) || strings.Contains(string(data), hidden)) {
					t.Fatal("scope", left, right, reverse, string(data))
				}
			}
		}
	}
	x, e := s.Read(ctx, a)
	check(t, e)
	x.Blocks[0].Text = "api_key = fake"
	_, e = s.Apply(ctx, x)
	check(t, e)
	p, e := s.Project(ctx, map[string]bool{a: true, b: false})
	check(t, e)
	if len(p.Blocked) != 1 || len(p.Notes) != 0 {
		t.Fatal("not blocked", p)
	}
}
