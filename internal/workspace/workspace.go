// Package workspace owns a single writable SQLite workspace.
package workspace

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"

	"github.com/google/uuid"
	"github.com/pressly/goose/v3"
	"luskvel/internal/storage"
	migration "luskvel/migrations/workspace"
)

type Store struct {
	runAssets sync.Mutex
	index     searchCache
	db, guard *sql.DB
	root      string
}
type Entry struct {
	ID     string `json:"id"`
	Parent string `json:"parent"`
	Title  string `json:"title"`
	Rev    int64  `json:"rev"`
}
type Tree struct {
	Workspace string  `json:"workspace"`
	Active    string  `json:"active"`
	Docs      []Entry `json:"docs"`
}
type Block struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	Text string `json:"text"`
	Rich string `json:"rich,omitempty"`
}
type Document struct {
	Entry
	Blocks []Block `json:"blocks"`
}
type content struct {
	Rich   string `json:"rich,omitempty"`
	Schema int    `json:"schemaVersion"`
	Text   string `json:"text,omitempty"`
	Latex  string `json:"rawLatex,omitempty"`
}

func encode(b Block) string {
	c := content{Schema: 1, Text: b.Text, Rich: b.Rich}
	if b.Kind == "formula" {
		c.Text = ""
		c.Latex = b.Text
	}
	raw, _ := json.Marshal(c)
	return string(raw)
}

var ErrLocked = errors.New("workspace locked")
var ErrInvalid = errors.New("invalid request")
var ErrConflict = errors.New("revision conflict")

func newID() string { return uuid.Must(uuid.NewV7()).String() }
func dsn(path string) string {
	path = filepath.ToSlash(path)
	if runtime.GOOS == "windows" && !strings.HasPrefix(path, "/") {
		path = "/" + path
	}
	u := url.URL{Scheme: "file", Path: path}
	return u.String()
}

// A dedicated connection holds an exclusive SQLite transaction until Close or process death.
// The lock file stays in place, including after a crash.
func Open(ctx context.Context, root, prototype string) (*Store, error) {
	return openWorkspace(ctx, root, prototype, false)
}

// OpenForSync takes the same desktop writer lock but never migrates the
// database, initializes notes or changes the state of past executions.
func OpenForSync(ctx context.Context, root string) (*Store, error) {
	return openWorkspace(ctx, root, "", true)
}

func openWorkspace(ctx context.Context, root, prototype string, readOnly bool) (*Store, error) {
	dir, e := filepath.Abs(root)
	if e != nil {
		return nil, e
	}
	if readOnly {
		if root == "" {
			return nil, ErrInvalid
		}
		if info, err := os.Stat(filepath.Join(dir, "workspace.db")); err != nil || !info.Mode().IsRegular() {
			return nil, ErrInvalid
		}
	} else {
		for _, sub := range workspaceDirs {
			if e = os.MkdirAll(filepath.Join(dir, sub), 0700); e != nil {
				return nil, e
			}
		}
	}
	s := &Store{root: dir}
	ok := false
	defer func() {
		if !ok {
			s.Close()
		}
	}()
	s.guard, e = sql.Open("sqlite", dsn(filepath.Join(dir, "writer.lock")))
	if e != nil {
		return nil, e
	}
	s.guard.SetMaxOpenConns(1)
	if _, e = s.guard.ExecContext(ctx, "BEGIN EXCLUSIVE"); e != nil {
		if strings.Contains(e.Error(), "SQLITE_BUSY") {
			return nil, ErrLocked
		}
		return nil, e
	}
	options := "?_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_pragma=busy_timeout(3000)"
	if readOnly {
		options = "?mode=ro&_pragma=query_only(1)"
	}
	s.db, e = sql.Open("sqlite", dsn(filepath.Join(dir, "workspace.db"))+options)
	if e != nil {
		return nil, e
	}
	s.db.SetMaxOpenConns(1)
	if readOnly {
		var v int
		if err := s.db.QueryRowContext(ctx, "SELECT max(version_id) FROM goose_db_version").Scan(&v); err != nil || v != schemaVersion {
			return nil, ErrInvalid
		}
		ok = true
		return s, nil
	}
	provider, e := goose.NewProvider(goose.DialectSQLite3, s.db, migration.FS)
	if e != nil {
		return nil, e
	}
	version, e := provider.GetDBVersion(ctx)
	if e != nil {
		return nil, e
	}
	if version > schemaVersion {
		return nil, errors.New("newer workspace format")
	}
	stamp := filepath.Join(dir, "desktop-release")
	previous, err := os.ReadFile(stamp)
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	changed := string(previous) != desktopRelease
	if version > 0 && (version < schemaVersion || changed) {
		if e = s.beforeUpgrade(ctx); e != nil {
			return nil, e
		}
	}
	if _, e = provider.Up(ctx); e != nil {
		return nil, e
	}
	if _, e = s.db.ExecContext(ctx, "UPDATE runs SET state='lost' WHERE state='running'"); e != nil {
		return nil, e
	}
	if e = s.initialize(ctx, prototype); e != nil {
		return nil, e
	}
	if changed {
		if e = RecordRelease(dir); e != nil {
			return nil, e
		}
	}
	ok = true
	return s, nil
}
func (s *Store) Close() error {
	s.index.close()
	var e error
	if s.db != nil {
		e = s.db.Close()
	}
	if s.guard != nil {
		e = errors.Join(e, s.guard.Close())
	}
	return e
}
func (s *Store) initialize(ctx context.Context, prototype string) error {
	var exists bool
	if e := s.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM workspace)").Scan(&exists); e != nil || exists {
		return e
	}
	note := storage.Note{Blocks: []string{"研究光的传播。", "print(sum(range(10)))", "E = mc^2"}}
	if prototype != "" {
		path, e := filepath.Abs(prototype)
		if e != nil {
			return e
		}
		if _, e = os.Stat(path); e == nil {
			db, e := sql.Open("sqlite", dsn(path)+"?mode=ro")
			if e != nil {
				return e
			}
			defer db.Close()
			note, e = storage.Load(ctx, db)
			if e != nil {
				return e
			}
		} else if !os.IsNotExist(e) {
			return e
		}
	}
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	book, doc := newID(), newID()
	if _, e = tx.ExecContext(ctx, "INSERT INTO notebooks(id,title) VALUES(?,?)", book, "本地笔记"); e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO documents VALUES(?,?,NULL,?,0,?)", doc, book, "光与能量", note.Rev); e != nil {
		return e
	}
	for i, kind := range []string{"paragraph", "python", "formula"} {
		if e = insertBlock(ctx, tx, doc, i, Block{ID: newID(), Kind: kind, Text: note.Blocks[i]}); e != nil {
			return e
		}
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO workspace VALUES(1,?,?)", newID(), doc); e != nil {
		return e
	}
	return tx.Commit()
}
func insertBlock(ctx context.Context, tx *sql.Tx, doc string, pos int, b Block) error {
	_, e := tx.ExecContext(ctx, "INSERT INTO blocks(id,doc_id,kind,sort_key,content_json) VALUES(?,?,?,?,?)", b.ID, doc, b.Kind, pos, encode(b))
	return e
}

const columns = "id,coalesce(parent_id,''),title,rev"

func (s *Store) Tree(ctx context.Context) (Tree, error) {
	var t Tree
	if e := s.db.QueryRowContext(ctx, "SELECT id,active_doc FROM workspace").Scan(&t.Workspace, &t.Active); e != nil {
		return t, e
	}
	rows, e := s.db.QueryContext(ctx, "SELECT "+columns+" FROM documents ORDER BY sort_key,id")
	if e != nil {
		return t, e
	}
	defer rows.Close()
	for rows.Next() {
		var d Entry
		if e = rows.Scan(&d.ID, &d.Parent, &d.Title, &d.Rev); e != nil {
			return t, e
		}
		t.Docs = append(t.Docs, d)
	}
	return t, rows.Err()
}
func (s *Store) Read(ctx context.Context, id string) (Document, error) {
	return read(ctx, s.db, id)
}

type reader interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func read(ctx context.Context, db reader, id string) (Document, error) {
	d := Document{Blocks: []Block{}}
	e := db.QueryRowContext(ctx, "SELECT "+columns+" FROM documents WHERE id=?", id).Scan(&d.ID, &d.Parent, &d.Title, &d.Rev)
	if e != nil {
		return d, e
	}
	rows, e := db.QueryContext(ctx, "SELECT id,kind,content_json FROM blocks WHERE doc_id=? ORDER BY sort_key,id", id)
	if e != nil {
		return d, e
	}
	defer rows.Close()
	for rows.Next() {
		var b Block
		var raw []byte
		var c content
		if e = rows.Scan(&b.ID, &b.Kind, &raw); e != nil {
			return d, e
		}
		if e = json.Unmarshal(raw, &c); e != nil || c.Schema != 1 {
			return d, ErrInvalid
		}
		b.Rich = c.Rich
		b.Text = c.Text
		if b.Kind == "formula" {
			b.Text = c.Latex
		}
		d.Blocks = append(d.Blocks, b)
	}
	return d, rows.Err()
}
