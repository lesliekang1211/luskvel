package workspace

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestSearchOffsets(t *testing.T) {
	ctx := t.Context()
	s, e := Open(ctx, t.TempDir(), "")
	check(t, e)
	defer s.Close()
	tree, e := s.Tree(ctx)
	check(t, e)
	d, e := s.Read(ctx, tree.Active)
	check(t, e)
	body := "🔬光学干涉 光 · Optical interference 光学 光学干涉"
	d.Blocks[0].Text = body
	d, e = s.Apply(ctx, d)
	check(t, e)
	for _, term := range []string{"光", "光学", "光学干", "optical", "不存在", "光学干涉", "🔬光"} {
		q := Search{Term: term, Type: "paragraph"}
		out, e := s.Search(ctx, q)
		check(t, e)
		var want, got []int
		for from := 0; from < len(body); {
			idx := strings.Index(strings.ToLower(body[from:]), term)
			if idx < 0 {
				break
			}
			want = append(want, units(body[:from+idx]))
			from += idx + len(term)
		}
		for _, h := range out.Hits {
			got = append(got, h.Start)
			if h.Doc != d.ID || h.Block != d.Blocks[0].ID || h.End-h.Start != units(term) {
				t.Fatal(h)
			}
		}
		if !reflect.DeepEqual(want, got) {
			t.Fatalf("%s: %v want %v", term, got, want)
		}
		q.Rebuild = true
		after, e := s.Search(ctx, q)
		check(t, e)
		if !reflect.DeepEqual(out, after) {
			t.Fatal("rebuild mismatch")
		}
	}
	out, e := s.Search(ctx, Search{Term: "光学.涉", Regex: true, Doc: d.ID})
	check(t, e)
	if len(out.Hits) != 2 {
		t.Fatal(out)
	}
	d.Blocks[0].Text = "更新"
	_, e = s.Apply(ctx, d)
	check(t, e)
	out, e = s.Search(ctx, Search{Term: "光学"})
	check(t, e)
	if len(out.Hits) > 0 {
		t.Fatal("stale hit")
	}
	c, cancel := context.WithCancel(ctx)
	cancel()
	if _, e = s.Search(c, Search{Term: "更新"}); !errors.Is(e, context.Canceled) {
		t.Fatal(e)
	}
	if _, e = s.Search(ctx, Search{Term: "[", Regex: true}); e != ErrInvalid {
		t.Fatal(e)
	}
}

func TestSearchCancellationAndFields(t *testing.T) {
	ctx := t.Context()
	s, e := Open(ctx, t.TempDir(), "")
	check(t, e)
	defer s.Close()
	tree, e := s.Tree(ctx)
	check(t, e)
	d, e := s.Read(ctx, tree.Active)
	check(t, e)
	for i := 0; i < 1000; i++ {
		d.Blocks = append(d.Blocks, Block{Kind: "paragraph", Text: "光路调节以及若干测量点位 Optical"})
	}
	d, e = s.Apply(ctx, d)
	check(t, e)
	slow, cancel := context.WithTimeout(ctx, time.Millisecond)
	defer cancel()
	_, e = s.Search(slow, Search{Term: "光学", Rebuild: true})
	if e == nil || slow.Err() == nil {
		t.Fatal("deadline ignored")
	}
	out, e := s.Search(ctx, Search{Term: "mc", Type: "formula", Targets: []string{d.Blocks[2].ID}})
	check(t, e)
	if len(out.Hits) != 1 || out.Hits[0].Kind != "formula" {
		t.Fatal(out)
	}
	out, e = s.Search(ctx, Search{Term: "光路"})
	check(t, e)
	if !out.More || len(out.Hits) != 500 {
		t.Fatal("result bound")
	}
	out, e = s.Search(ctx, Search{Term: "光路", Since: time.Now().Add(time.Hour).UnixMilli()})
	check(t, e)
	if len(out.Hits) > 0 {
		t.Fatal("date filter")
	}
}
