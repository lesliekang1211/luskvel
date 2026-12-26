package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"luskvel/internal/syncclient"
	"luskvel/internal/workspace"
)

func TestOfflinePreview(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	var buf bytes.Buffer
	if inspect(ctx, root, "", &buf) == nil {
		t.Fatal("created a missing workspace")
	}
	if files, e := os.ReadDir(root); e != nil || len(files) != 0 {
		t.Fatal("unexpected files", e)
	}
	s, e := workspace.Open(ctx, root, "")
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	tree, e := s.Tree(ctx)
	if e != nil {
		t.Fatal(e)
	}
	parent := tree.Active
	child, e := s.Create(ctx, parent, "合成的文档名")
	if e != nil {
		t.Fatal(e)
	}
	d, e := s.Read(ctx, child)
	if e != nil {
		t.Fatal(e)
	}
	d.Blocks[0].Text = "api_key = synthetic-sample"
	if _, e = s.Apply(ctx, d); e != nil {
		t.Fatal(e)
	}
	if inspect(ctx, root, "", &buf) != workspace.ErrLocked {
		t.Fatal("writer lock")
	}
	if e = s.Close(); e != nil {
		t.Fatal(e)
	}
	if e = inspect(ctx, root, "", &buf); e != nil {
		t.Fatal(e)
	}
	var listed workspace.Tree
	if json.Unmarshal(buf.Bytes(), &listed) != nil || listed.Workspace != tree.Workspace || len(listed.Docs) != 2 || !strings.Contains(buf.String(), "合成的文档名") || strings.Contains(buf.String(), "synthetic-sample") {
		t.Fatal("list")
	}
	file := filepath.Join(t.TempDir(), "policy.json")
	cfg := Config{Root: root, Workspace: tree.Workspace, Rules: map[string]bool{}}
	verify := func(want error, line string) {
		t.Helper()
		raw, _ := json.Marshal(cfg)
		if e = os.WriteFile(file, raw, 0600); e != nil {
			t.Fatal(e)
		}
		buf.Reset()
		if got := inspect(ctx, "", file, &buf); got != want || !strings.Contains(buf.String(), line) || strings.Contains(buf.String(), "合成的文档名") || strings.Contains(buf.String(), "synthetic-sample") {
			t.Fatal(got, buf.String())
		}
	}
	verify(nil, "仅本地 "+child+"  规则来源 默认")
	cfg.Rules[parent] = true
	verify(syncclient.ErrSecrets, "敏感内容，已暂停 "+child+"  规则来源 "+parent)
	cfg.Rules[child] = false
	verify(nil, "仅本地 "+child+"  规则来源 "+child)
	cfg.Rules["unknown"] = true
	verify(invalid, "")
	delete(cfg.Rules, "unknown")
	cfg.Workspace = "different"
	verify(invalid, "")
}
