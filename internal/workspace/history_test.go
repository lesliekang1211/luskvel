package workspace

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestTimeline(t *testing.T) {
	ctx := t.Context()
	s, e := Open(ctx, t.TempDir(), "")
	check(t, e)
	defer s.Close()
	tree, e := s.Tree(ctx)
	check(t, e)
	id := tree.Active
	doc := func(id string) Document { d, e := s.Read(ctx, id); check(t, e); return d }
	run := func(op, id, key, block string) JournalResult {
		r, e := s.Journal(ctx, JournalRequest{Op: op, ID: id, Rev: doc(id).Rev, Name: "实验基线", Key: key, Block: block})
		check(t, e)
		return r
	}
	start := time.Now()
	check(t, s.Maintain(ctx, start))
	d := doc(id)
	f := d.Blocks[2]
	d.Blocks[0].Text = "未入历史"
	_, e = s.Apply(ctx, d)
	check(t, e)
	check(t, s.Maintain(ctx, start.Add(599*time.Second)))
	if len(run("list", id, "", "").Versions) != 1 {
		t.Fatal("too soon")
	}
	check(t, s.Maintain(ctx, start.Add(600*time.Second)))
	if len(run("list", id, "", "").Versions) != 2 {
		t.Fatal("timer")
	}
	var count int
	check(t, s.db.QueryRow("SELECT count(*) FROM fragments").Scan(&count))
	if count != 4 {
		t.Fatal(count)
	}
	child, e := s.Create(ctx, id, "乙")
	check(t, e)
	third, e := s.Create(ctx, "", "丙")
	check(t, e)
	check(t, s.Link(ctx, Move{ID: third, Rev: doc(third).Rev, Block: doc(third).Blocks[0].ID, Target: f.ID}, "ref"))
	path := filepath.Join(t.TempDir(), "图像.png")
	data := []byte("shared image fixture")
	check(t, os.WriteFile(path, data, 0600))
	for _, b := range d.Blocks[:2] {
		check(t, s.Attach(ctx, Move{ID: id, Block: b.ID, Rev: doc(id).Rev}, path))
	}
	run("name", id, "", "")
	var key string
	for _, v := range run("list", id, "", "").Versions {
		if v.Name != "" {
			key = v.Key
		}
	}
	check(t, s.MoveBlock(ctx, Move{ID: id, Rev: doc(id).Rev, Block: f.ID, Target: child}))
	other := doc(child)
	other.Blocks[1].Text = "new"
	_, e = s.Apply(ctx, other)
	check(t, e)
	run("restore", id, key, f.ID)
	now := doc(id)
	links, e := s.Edges(ctx, third)
	check(t, e)
	if len(links) != 1 || links[0].TargetDoc != child || links[0].Target != f.ID {
		t.Fatal(links)
	}
	if now.Blocks[2].ID == f.ID || now.Blocks[2].Text != f.Text || doc(child).Blocks[1].Text != "new" {
		t.Fatal(now)
	}
	run("removeBlock", id, "", now.Blocks[0].ID)
	batch := run("list", id, "", "").Trash[0].Batch
	run("recover", id, batch, "")
	if doc(id).Blocks[0].ID != now.Blocks[0].ID {
		t.Fatal("identity lost")
	}
	run("trash", id, "", "")
	if doc(child).Parent != "" {
		t.Fatal("not promoted")
	}
	batch = run("list", child, "", "").Trash[0].Batch
	run("purge", child, batch, "")
	check(t, s.Maintain(ctx, start.Add(32*24*time.Hour)))
	file := filepath.Join(s.root, "assets", sum(data))
	if _, e = os.Stat(file); e != nil {
		t.Fatal("named history lost asset")
	}
	run("deleteVersion", child, key, "")
	if _, e = os.Stat(file); !os.IsNotExist(e) {
		t.Fatal("asset not reclaimed")
	}
	sub, e := s.Create(ctx, child, "孙")
	check(t, e)
	survivor := run("tree", child, "", "").Active
	links, e = s.Edges(ctx, third)
	check(t, e)
	if links[0].State != "trash" {
		t.Fatal(links)
	}
	batch = run("list", survivor, "", "").Trash[0].Batch
	run("recover", survivor, batch, "")
	if doc(sub).Parent != child {
		t.Fatal("subtree missing")
	}
	r := JournalRequest{ID: child, Rev: doc(child).Rev, Op: "clearHistory", Key: child}
	if _, e = s.Journal(ctx, r); e != ErrConflict {
		t.Fatal("outdated list accepted")
	}
	for _, v := range run("list", child, "", "").Versions {
		r.Selected = append(r.Selected, v.Key)
	}
	_, e = s.Journal(ctx, r)
	check(t, e)
	if len(run("list", child, "", "").Versions) != 0 {
		t.Fatal("remaining versions")
	}
}
