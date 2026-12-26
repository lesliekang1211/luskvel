package backup

import (
	"bytes"
	"encoding/base64"
	"luskvel/internal/workspace"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func check(t *testing.T, e error) {
	t.Helper()
	if e != nil {
		t.Fatal(e)
	}
}
func TestOffline(t *testing.T) {
	ctx := t.Context()
	s, e := workspace.Open(ctx, t.TempDir(), "")
	check(t, e)
	defer s.Close()
	tree, e := s.Tree(ctx)
	check(t, e)
	id := tree.Active
	read := func() workspace.Document { d, e := s.Read(ctx, id); check(t, e); return d }
	first := read().Blocks[0].ID
	_, e = s.Library(ctx, "tag", workspace.LibraryItem{Doc: id, Block: first, Label: "实验/光学"})
	check(t, e)
	png, e := os.ReadFile("../../docs/p2/embed.png")
	check(t, e)
	image := filepath.Join(t.TempDir(), "合成.png")
	run := workspace.Run{ID: "synthetic", Doc: id, Placement: first, Source: first, Started: time.Now().UnixMilli(), State: "ok", Environment: "Python"}
	check(t, s.BeginRun(ctx, run))
	output := workspace.Payload{Code: "display(image)", Outputs: []workspace.Output{{Kind: "plot", Text: base64.StdEncoding.EncodeToString(png)}}}
	check(t, s.FinishRun(ctx, run, output))
	_, e = s.RunHistory(ctx, id, first, "star", run.ID, 0)
	check(t, e)
	check(t, os.WriteFile(image, png, 0600))
	target := read().Blocks[2].ID
	for _, block := range []string{first, target} {
		check(t, s.Attach(ctx, workspace.Move{ID: id, Block: block, Rev: read().Rev}, image))
	}
	check(t, s.Link(ctx, workspace.Move{ID: id, Block: first, Rev: read().Rev, Target: target}, "embed"))
	_, e = s.Journal(ctx, workspace.JournalRequest{ID: id, Rev: read().Rev, Op: "name", Name: "保留这张图"})
	check(t, e)
	_, e = s.Journal(ctx, workspace.JournalRequest{ID: id, Rev: read().Rev, Op: "removeBlock", Block: read().Blocks[1].ID})
	check(t, e)
	set := workspace.Dataset{ID: "f393867e-301d-4d0c-925b-971196a33c52", Name: "同步辐射", Owner: id, Fields: []workspace.Field{}, Rows: []workspace.Record{{ID: "f393867e-301d-4d0c-925b-971196a33c53", Title: "样品", Detail: "晶格", Values: map[string]string{}}}, Views: []workspace.View{}}
	_, e = s.Dataset(ctx, "save", set, 0)
	check(t, e)
	snapshot := func() string {
		dir := t.TempDir()
		check(t, s.Snapshot(ctx, dir))
		check(t, os.WriteFile(filepath.Join(dir, "profile.json"), []byte(`{"Theme":"dark","Direct":true}`), 0600))
		check(t, os.WriteFile(filepath.Join(dir, "requirements.txt"), []byte("ipykernel"), 0600))
		return dir
	}
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	dir := filepath.Join(t.TempDir(), "repo")
	pw := "试验数据 password"
	q := Request{Op: "init", Dir: dir, Source: snapshot(), Password: pw, Policy: Default}
	one, e := Run(q, now)
	check(t, e)
	if one.Recovery == "" || len(one.Points) != 1 {
		t.Fatal("missing key or point")
	}
	q.Op = "save"
	q.Password = ""
	q.Recovery = one.Recovery
	q.Source = snapshot()
	skip, e := Run(q, now.Add(4*time.Hour))
	check(t, e)
	if !skip.Skipped {
		t.Fatal("unchanged snapshot created")
	}
	r, e := open(dir, pw, "")
	check(t, e)
	old, e := r.load(one.Points[0])
	check(t, e)
	shared := old.Files[1].Chunks[0]
	objectPath := filepath.Join(dir, shared)
	info, e := os.Stat(objectPath)
	check(t, e)
	d := read()
	d.Blocks[0].Text = "第二次测试"
	_, e = s.Apply(ctx, d)
	check(t, e)
	q.Source = snapshot()
	next, e := Run(q, now.AddDate(2, 0, 0))
	check(t, e)
	if len(next.Points) != 1 || next.Points[0] == one.Points[0] {
		t.Fatal("retention")
	}
	after, e := os.Stat(objectPath)
	check(t, e)
	if !os.SameFile(info, after) {
		t.Fatal("asset rewritten")
	}
	dest := t.TempDir()
	recover := Request{Op: "restore", Dir: dir, Dest: dest, Point: next.Points[0], Password: "wrong"}
	if _, e = Run(recover, now); e == nil {
		t.Fatal("bad password")
	}
	recover.Password = pw
	check(t, os.WriteFile(filepath.Join(dest, "sentinel"), png, 0600))
	if _, e = Run(recover, now); e == nil {
		t.Fatal("non-empty destination")
	}
	recover.Dest = t.TempDir()
	_, e = Run(recover, now)
	check(t, e)
	verify := func(dest string) {
		db, e := workspace.Open(ctx, filepath.Join(dest, "workspace"), "")
		check(t, e)
		defer db.Close()
		saved, e := db.Dataset(ctx, "get", set, 0)
		check(t, e)
		if len(saved.Data.Rows) != 1 || saved.Data.Rows[0].Detail != "晶格" {
			t.Fatal("lost dataset")
		}
		list, err := db.RunHistory(ctx, id, first, "list", "", 0)
		check(t, err)
		if len(list.Items) != 1 || !list.Items[0].Starred {
			t.Fatal("missing starred run")
		}
		savedPlot, err := db.ReadRun(ctx, id, first, list.Display)
		check(t, err)
		if savedPlot.Code != output.Code || len(savedPlot.Outputs) != 1 || savedPlot.Outputs[0].Text != output.Outputs[0].Text {
			t.Fatal("lost plot")
		}
		organizer, err := db.Library(ctx, "list", workspace.LibraryItem{})
		check(t, err)
		if len(organizer.Items) != 1 || organizer.Items[0].Block != first || organizer.Items[0].Label != "实验/光学" {
			t.Fatal("lost library metadata")
		}
		n, e := db.Read(ctx, id)
		check(t, e)
		links, e := db.Edges(ctx, id)
		check(t, e)
		j, e := db.Journal(ctx, workspace.JournalRequest{ID: id, Op: "list"})
		check(t, e)
		if n.Blocks[0].Text != "第二次测试" || len(links) != 1 || links[0].Target != target || len(j.Attachments) != 2 || len(j.Versions) != 2 || len(j.Trash) != 1 {
			t.Fatal("incomplete workspace")
		}
		out := filepath.Join(t.TempDir(), "output.png")
		check(t, db.ExportAsset(ctx, j.Attachments[0].Hash, out))
		got, e := os.ReadFile(out)
		check(t, e)
		if !bytes.Equal(got, png) {
			t.Fatal("data loss")
		}
	}
	pkg := filepath.Join(t.TempDir(), "manual.luskvel")
	result, e := Run(Request{Op: "export", Source: q.Source, Dest: pkg, Password: pw}, now)
	check(t, e)
	data, e := os.ReadFile(pkg)
	check(t, e)
	if bytes.Contains(data, []byte(pw)) || bytes.Contains(data, []byte(result.Recovery)) {
		t.Fatal("clear credentials")
	}
	check(t, os.Rename(dir, dir+"-offline"))
	if _, e = Run(q, now); e == nil {
		t.Fatal("disconnected drive")
	}
	verify(recover.Dest)
	plain := filepath.Join(t.TempDir(), "plain.luskvel")
	pub, e := Run(Request{Op: "export", Source: q.Source, Dest: plain}, now)
	check(t, e)
	if pub.Recovery != "" {
		t.Fatal("unexpected key")
	}
	empty := t.TempDir()
	_, e = Run(Request{Op: "import", Dir: plain, Dest: empty}, now)
	check(t, e)
	verify(empty)
	imp := Request{Op: "import", Dir: pkg, Dest: t.TempDir(), Recovery: result.Recovery}
	_, e = Run(imp, now)
	check(t, e)
	verify(imp.Dest)
	check(t, os.Truncate(pkg, 99))
	imp.Dest = t.TempDir()
	if _, e = Run(imp, now); e == nil {
		t.Fatal("truncation")
	}
	check(t, os.Rename(dir+"-offline", dir))
	check(t, os.WriteFile(objectPath, []byte("damaged"), 0600))
	if _, e = Run(q, now.AddDate(4, 0, 0)); e == nil {
		t.Fatal("corruption")
	}
	if _, e = os.Stat(filepath.Join(dir, next.Points[0])); e != nil {
		t.Fatal("point deleted after corruption")
	}
}
func TestRetention(t *testing.T) {
	now := time.Date(2026, 12, 15, 20, 0, 0, 0, time.UTC)
	var points []manifest
	// 44 and 45 days ago are Nov 1 and Oct 31, distinct calendar buckets.
	for _, days := range []float64{0, 0.2, 0.4, 1, 1.1, 5, 10, 11, 44, 45, 46, 366} {
		points = append(points, manifest{Created: now.Add(-time.Duration(days*24) * time.Hour).UnixMilli()})
	}
	got := keep(points, Default)
	for i, want := range []bool{true, true, true, true, false, true, true, false, true, true, false, false} {
		if got[points[i].Created] != want {
			t.Fatal(i)
		}
	}
}
