package workspace

import "testing"

func TestDatasetRevision(t *testing.T) {
	ctx := t.Context()
	s, err := Open(ctx, t.TempDir(), "")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	tree, err := s.Tree(ctx)
	if err != nil {
		t.Fatal(err)
	}
	link, n := newID(), newID()
	d := Dataset{ID: newID(), Name: "干涉", Owner: tree.Active, Views: []View{}, Fields: []Field{{ID: link, Name: "来源", Kind: "link"}, {ID: n, Name: "读数", Kind: "number"}}, Rows: []Record{{ID: newID(), Title: "A", Values: map[string]string{link: "doc:" + tree.Active, n: "2.5"}}}}
	save := func(x Dataset) Dataset {
		r, e := s.Dataset(ctx, "save", x, 0)
		if e != nil {
			t.Fatal(e)
		}
		return *r.Data
	}
	first := save(d)
	if _, e := s.Dataset(ctx, "save", d, 0); e != ErrConflict {
		t.Fatal("stale revision", e)
	}
	d = first
	d.Rows[0].Values[n] = "NaN"
	if _, e := s.Dataset(ctx, "save", d, 0); e != ErrInvalid {
		t.Fatal("number", e)
	}
	d.Rows[0].Values[n] = "2"
	d.Rows[0].Values[link] = "block:" + newID()
	if _, e := s.Dataset(ctx, "save", d, 0); e != ErrInvalid {
		t.Fatal("dangling link", e)
	}
	delete(d.Rows[0].Values, link)
	d.Rows = append(d.Rows, Record{ID: newID(), Title: "B", Values: map[string]string{}})
	d = save(d)
	if _, e := s.Read(ctx, tree.Active); e != nil {
		t.Fatal(e)
	}
	restored, e := s.Dataset(ctx, "restore", d, 1)
	if e != nil {
		t.Fatal(e)
	}
	d = *restored.Data
	if len(d.Rows) != 1 || d.Rows[0].Seq != 1 || d.Rows[0].Values[n] != "2.5" || d.Rows[0].Values[link] == "" {
		t.Fatal(d)
	}
	d.Rows = append(d.Rows, Record{ID: newID(), Title: "C", Values: map[string]string{}})
	if save(d).Rows[1].Seq != 3 {
		t.Fatal("sequence reused")
	}
}
