package workspace

import (
	"testing"
	"time"
)

func TestLibrary(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	s, e := Open(ctx, root, "")
	check(t, e)
	tree, e := s.Tree(ctx)
	check(t, e)
	id := tree.Active
	doc, e := s.Read(ctx, id)
	check(t, e)
	run := func(op string, x LibraryItem) LibraryResult { r, e := s.Library(ctx, op, x); check(t, e); return r }
	block := doc.Blocks[0].ID
	item := LibraryItem{Doc: id, Block: block, Label: "光学 / 双缝"}
	run("tag", item)
	run("tag", item)
	run("star", item)
	run("bookmark", item)
	run("template", LibraryItem{Doc: id, Label: "基线"})
	day := LibraryItem{Label: "2026-10-18"}
	diary := run("day", day).Active
	if diary == "" || run("day", day).Active != diary {
		t.Fatal("daily uniqueness")
	}
	check(t, s.MoveBlock(ctx, Move{ID: id, Block: block, Target: diary, Rev: doc.Rev}))
	_, e = s.Select(ctx, diary)
	check(t, e)
	check(t, s.Close())
	s, e = Open(ctx, root, "")
	check(t, e)
	defer s.Close()
	rows := run("list", LibraryItem{}).Items
	if len(rows) != 6 {
		t.Fatal(rows)
	}
	for _, x := range rows {
		if x.Kind == "tag" && x.Label != "光学/双缝" {
			t.Fatal("split")
		}
		if x.Block != "" && x.Doc != diary {
			t.Fatal("block owner stale")
		}
		if x.Kind == "template" {
			newDoc := run("apply", LibraryItem{Key: x.Key, Label: "另一份"}).Active
			n, e := s.Read(ctx, newDoc)
			check(t, e)
			if len(n.Blocks) != 3 || n.Blocks[0].ID == block || n.Blocks[2].Text != doc.Blocks[2].Text {
				t.Fatal("template lost data")
			}
			run("remove", x)
		}
	}
	if len(run("list", LibraryItem{}).Items) != 5 {
		t.Fatal("remove")
	}
	if _, e = s.Library(ctx, "day", LibraryItem{Label: time.Now().String()}); e == nil {
		t.Fatal("invalid day")
	}
	if _, e = s.Library(ctx, "tag", LibraryItem{Doc: id, Label: "a//b"}); e == nil {
		t.Fatal("invalid tag")
	}
}
