package workspace

import (
	"fmt"
	"os"
	"testing"
	"time"
)

// Opt-in local fixture: exactly 1000 documents / 100000 blocks. Never uses an existing profile.
func TestSearchScale(t *testing.T) {
	if os.Getenv("LUSKVEL_SCALE") != "1" {
		t.Skip("set LUSKVEL_SCALE=1 to seed a temporary 100k-block workspace")
	}
	ctx := t.Context()
	s, e := Open(ctx, t.TempDir(), "")
	check(t, e)
	defer s.Close()
	tree, e := s.Tree(ctx)
	check(t, e)
	tx, e := s.db.BeginTx(ctx, nil)
	check(t, e)
	defer tx.Rollback()
	for i := 0; i < 1000; i++ {
		id := tree.Active
		start := 3
		if i > 0 {
			id = newID()
			start = 0
			_, e = tx.Exec("INSERT INTO documents SELECT ?,id,NULL,?,?,0 FROM notebooks", id, fmt.Sprintf("实验 %03d", i), i)
			check(t, e)
		}
		for j := start; j < 100; j++ {
			text := fmt.Sprintf("普通样本 %d-%d optical data", i, j)
			if j == 99 && i%10 == 0 {
				text += " 偏振光 Spectroscopy"
			}
			check(t, insertBlock(ctx, tx, id, j, Block{ID: newID(), Kind: "paragraph", Text: text}))
		}
	}
	check(t, tx.Commit())
	for _, term := range []string{"偏", "偏振", "偏振光", "spectroscopy"} {
		start := time.Now()
		result, e := s.Search(ctx, Search{Term: term})
		check(t, e)
		if len(result.Hits) != 100 {
			t.Fatalf("got %d for %s", len(result.Hits), term)
		}
		t.Log(term, time.Since(start))
	}
	var pages, size int64
	check(t, s.index.db.QueryRow("PRAGMA page_count").Scan(&pages))
	check(t, s.index.db.QueryRow("PRAGMA page_size").Scan(&size))
	t.Log("index SQLite pages in MiB", float64(pages*size)/(1<<20))
}
