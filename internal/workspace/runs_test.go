package workspace

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestRunRetention(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	s, e := Open(ctx, root, "")
	check(t, e)
	defer s.Close()
	tree, e := s.Tree(ctx)
	check(t, e)
	doc, e := s.Read(ctx, tree.Active)
	check(t, e)
	b := doc.Blocks[1]
	check(t, s.CheckCode(ctx, doc.ID, b.ID, b.ID, b.Text))
	if s.CheckCode(ctx, doc.ID, b.ID, b.ID, "changed") != ErrConflict {
		t.Fatal("accepted stale code")
	}
	history := func(op, key string) RunList {
		h, err := s.RunHistory(ctx, doc.ID, b.ID, op, key, 2)
		check(t, err)
		return h
	}
	history("keep", "")
	var first, last string
	for i := 0; i < 10; i++ {
		r := Run{ID: newID(), Doc: doc.ID, Placement: b.ID, Source: b.ID, Environment: "Python 3", State: "error", Started: time.Now().UnixMilli(), Ordinal: i + 1}
		if i <= 1 {
			r.State = "ok"
			last = r.ID
		}
		check(t, s.BeginRun(ctx, r))
		check(t, s.FinishRun(context.Background(), r, Payload{Code: b.Text, Outputs: []Output{{Kind: "value", Text: r.ID}}}))
		if i == 0 {
			first = r.ID
			history("star", first)
		}
	}
	h := history("list", "")
	if len(h.Items) != 4 || h.Items[2].ID != last || !h.Items[3].Starred || h.Items[0].Environment != "Python 3" {
		t.Fatal(h)
	}
	if len(history("clear", "").Items) != 4 || history("list", "").Display != "" {
		t.Fatal("clear lost history")
	}
	if len(history("star", first).Items) != 3 {
		t.Fatal("unstar did not trim")
	}
	files, e := os.ReadDir(filepath.Join(root, "assets"))
	check(t, e)
	if len(files) != 3 {
		t.Fatal("resource leak", len(files))
	}
	if _, e = s.ReadRun(ctx, doc.ID, newID(), last); e == nil {
		t.Fatal("read another placement")
	}
}
