package backup

import (
	"archive/zip"
	"context"
	"encoding/json"
	"io"
	"luskvel/internal/workspace"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"time"
)

type Request struct {
	Op, Dir, Source, Dest, Password, Recovery, Point string
	Policy                                           Policy
}
type Result struct {
	Recovery string
	Points   []string
	Skipped  bool
}
type desktop struct {
	Theme  string
	Direct bool
	Python string
}

var assetPath = regexp.MustCompile("^assets/[0-9a-f]{64}$")

func files(dir string) ([]string, error) {
	names, e := workspace.VerifySnapshot(context.Background(), dir)
	if e != nil {
		return nil, e
	}
	var p desktop
	raw, e := os.ReadFile(filepath.Join(dir, "profile.json"))
	if e != nil || len(raw) > 4096 || json.Unmarshal(raw, &p) != nil || !slices.Contains([]string{"system", "dark", "light"}, p.Theme) {
		return nil, invalid
	}
	return append(names, "profile.json", "requirements.txt"), nil
}
func (r repo) save(source string, now time.Time, p Policy) (bool, error) {
	names, e := files(source)
	if e != nil {
		return false, e
	}
	points, e := r.points()
	if e != nil {
		return false, e
	}
	m := manifest{Created: now.UnixMilli()}
	for _, name := range names {
		chunks, e := r.add(filepath.Join(source, name))
		if e != nil {
			return false, e
		}
		m.Files = append(m.Files, file{name, chunks})
	}
	checked := map[string]bool{}
	for _, f := range m.Files {
		for _, k := range f.Chunks {
			if !checked[k] {
				if _, e = r.chunk(k); e != nil {
					return false, e
				}
				checked[k] = true
			}
		}
	}
	if len(points) > 0 {
		last, e := r.load(points[0])
		if e != nil {
			return false, e
		}
		if reflect.DeepEqual(m.Files, last.Files) {
			return true, nil
		}
		if last.Created >= m.Created {
			return false, invalid
		}
	}
	name := stamp(m.Created)
	b, e := json.Marshal(m)
	if e != nil {
		return false, e
	}
	b, e = r.encode(name, b, true)
	if e != nil {
		return false, e
	}
	if e = r.put(name, b); e != nil {
		return false, e
	}
	if got, err := r.load(name); err != nil || !reflect.DeepEqual(got, m) {
		return false, invalid
	}
	return false, r.prune(p)
}
func (r repo) restore(name, dest string) error {
	m, e := r.load(name)
	if e != nil {
		return e
	}
	if entries, err := os.ReadDir(dest); err != nil || len(entries) > 0 {
		return invalid
	}
	tmp, e := os.MkdirTemp(dest, ".restore-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(tmp)
	if e = os.Mkdir(filepath.Join(tmp, "assets"), 0700); e != nil {
		return e
	}
	var names []string
	for _, entry := range m.Files {
		n := entry.Name
		if n != "workspace.db" && n != "profile.json" && n != "requirements.txt" && !assetPath.MatchString(n) {
			return invalid
		}
		f, e := os.OpenFile(filepath.Join(tmp, n), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			return e
		}
		for _, k := range entry.Chunks {
			b, err := r.chunk(k)
			if err != nil {
				f.Close()
				return err
			}
			if _, e = f.Write(b); e != nil {
				f.Close()
				return e
			}
		}
		e = f.Sync()
		err := f.Close()
		if e != nil {
			return e
		}
		if err != nil {
			return err
		}
		names = append(names, n)
	}
	want, e := files(tmp)
	if e != nil {
		return e
	}
	if !slices.Equal(names, want) {
		return invalid
	}
	if e = workspace.RecordRelease(tmp); e != nil {
		return e
	}
	return os.Rename(tmp, filepath.Join(dest, "workspace"))
}

func pack(dir, dest string) error {
	f, e := os.OpenFile(dest, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return e
	}
	complete := false
	defer func() {
		f.Close()
		if !complete {
			os.Remove(dest)
		}
	}()
	z := zip.NewWriter(f)
	if e = z.AddFS(os.DirFS(dir)); e != nil {
		return e
	}
	if e = z.Close(); e != nil {
		return e
	}
	if e = f.Sync(); e != nil {
		return e
	}
	if e = f.Close(); e != nil {
		return e
	}
	// Check the final bytes and ZIP checksums before reporting success.
	zipFile, e := zip.OpenReader(dest)
	if e != nil {
		return e
	}
	defer zipFile.Close()
	for _, item := range zipFile.File {
		src, e := item.Open()
		if e != nil {
			return e
		}
		_, e = io.Copy(io.Discard, src)
		src.Close()
		if e != nil {
			return e
		}
	}
	complete = true
	return nil
}
func unpack(path, dir string) error {
	z, e := zip.OpenReader(path)
	if e != nil {
		return e
	}
	defer z.Close()
	if len(z.File) > 200000 {
		return invalid
	}
	for _, item := range z.File {
		n := item.Name
		limit := int64(chunkSize + 32)
		switch {
		case n == header:
			limit = 4096
		case point.MatchString(n):
			limit = 64 << 20
		case !object.MatchString(n):
			return invalid
		}
		if item.UncompressedSize64 > uint64(limit) {
			return invalid
		}
		f, e := item.Open()
		if e != nil {
			return e
		}
		b, e := io.ReadAll(io.LimitReader(f, limit+1))
		f.Close()
		if e != nil || int64(len(b)) > limit {
			return invalid
		}
		if e = (repo{dir: dir}).put(n, b); e != nil {
			return e
		}
	}
	return nil
}

// Run is invoked in an isolated worker. Only config and short results travel via stdio.
func Run(q Request, now time.Time) (Result, error) {
	var out Result
	var r repo
	var e error
	if q.Op == "export" || q.Op == "import" {
		dir, e := os.MkdirTemp("", "luskvel-package-")
		if e != nil {
			return out, e
		}
		defer os.RemoveAll(dir)
		if q.Op == "import" {
			if e = unpack(q.Dir, dir); e != nil {
				return out, e
			}
		}
		q.Dir = dir
	}
	if q.Op == "init" || q.Op == "export" {
		if q.Op == "init" {
			if e = os.Mkdir(q.Dir, 0700); e != nil {
				return out, e
			}
		}
		r, out.Recovery, e = create(q.Dir, q.Password)
	} else {
		r, e = open(q.Dir, q.Password, q.Recovery)
	}
	if e != nil {
		return out, e
	}
	switch q.Op {
	case "init", "save", "export":
		out.Skipped, e = r.save(q.Source, now, q.Policy)
		if e == nil && q.Op == "export" {
			e = pack(q.Dir, q.Dest)
		}
	case "restore":
		e = r.restore(q.Point, q.Dest)
	case "import":
		names, err := r.points()
		if err != nil || len(names) != 1 {
			return out, invalid
		}
		e = r.restore(names[0], q.Dest)
	case "list":
	default:
		return out, invalid
	}
	if e != nil {
		return out, e
	}
	out.Points, e = r.points()
	return out, e
}
