// Package backup manages one independent, append-only-until-verified repository.
package backup

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"luskvel/internal/envelope"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"time"
)

const chunkSize = 256 << 10
const header = "format.json"

var invalid = errors.New("invalid backup")
var object = regexp.MustCompile("^[0-9a-f]{64}[.]obj$")
var point = regexp.MustCompile("^[0-9]{13}[.]point$")

type format struct {
	Version int
	Wrapped *envelope.Packet
}
type repo struct {
	dir string
	key []byte
}
type file struct {
	Name   string
	Chunks []string
}
type manifest struct {
	Created int64
	Files   []file
}
type Policy struct{ Hours, Days, Weeks, Months int }

var Default = Policy{24, 7, 4, 12}

func create(dir, password string) (repo, string, error) {
	r := repo{dir: dir}
	var recovery string
	f := format{Version: 1}
	if password != "" {
		r.key = make([]byte, 32)
		rand.Read(r.key)
		p, secret, e := envelope.Seal(envelope.Backup, password, r.key)
		if e != nil {
			return r, "", e
		}
		recovery = base64.RawURLEncoding.EncodeToString(secret)
		f.Wrapped = &p
	}
	b, e := json.Marshal(f)
	if e != nil {
		return r, "", e
	}
	return r, recovery, r.put(header, b)
}
func open(dir, password, recovery string) (repo, error) {
	r := repo{dir: dir}
	b, e := r.get(header, 4096)
	if e != nil {
		return r, e
	}
	var f format
	if json.Unmarshal(b, &f) != nil || f.Version != 1 {
		return r, invalid
	}
	if f.Wrapped == nil {
		if recovery != "" || password != "" {
			return r, invalid
		}
		return r, nil
	}
	var secret []byte
	if recovery != "" {
		secret, e = base64.RawURLEncoding.DecodeString(recovery)
		if e != nil || len(secret) != 32 {
			return r, invalid
		}
	}
	r.key, e = f.Wrapped.Restore(password, secret)
	if e != nil || len(r.key) != 32 {
		return r, invalid
	}
	return r, nil
}
func (r repo) get(name string, max int64) ([]byte, error) {
	f, e := os.Open(filepath.Join(r.dir, name))
	if e != nil {
		return nil, e
	}
	defer f.Close()
	b, e := io.ReadAll(io.LimitReader(f, max+1))
	if int64(len(b)) > max {
		return nil, invalid
	}
	return b, e
}
func (r repo) put(name string, b []byte) error {
	tmp, e := os.CreateTemp(r.dir, ".pending-")
	if e != nil {
		return e
	}
	defer os.Remove(tmp.Name())
	_, e = tmp.Write(b)
	if e == nil {
		e = tmp.Sync()
	}
	if err := tmp.Close(); e == nil {
		e = err
	}
	if e != nil {
		return e
	}
	dest := filepath.Join(r.dir, name)
	if _, err := os.Lstat(dest); !os.IsNotExist(err) {
		return invalid
	}
	return os.Rename(tmp.Name(), dest)
}
func (r repo) digest(b []byte) string {
	h := hmac.New(sha256.New, r.key)
	h.Write(b)
	return hex.EncodeToString(h.Sum(nil))
}
func (r repo) encode(name string, b []byte, seal bool) ([]byte, error) {
	if r.key == nil {
		if seal {
			h := sha256.Sum256(b)
			return append(h[:], b...), nil
		}
		if len(b) < 32 {
			return nil, invalid
		}
		h := sha256.Sum256(b[32:])
		if !hmac.Equal(h[:], b[:32]) {
			return nil, invalid
		}
		return b[32:], nil
	}
	block, e := aes.NewCipher(r.key)
	if e != nil {
		return nil, e
	}
	a, e := cipher.NewGCMWithRandomNonce(block)
	if e != nil {
		return nil, e
	}
	if seal {
		return a.Seal(nil, nil, b, []byte(name)), nil
	}
	return a.Open(nil, nil, b, []byte(name))
}
func (r repo) chunk(name string) ([]byte, error) {
	if !object.MatchString(name) {
		return nil, invalid
	}
	b, e := r.get(name, chunkSize+32)
	if e != nil {
		return nil, e
	}
	b, e = r.encode(name, b, false)
	if e != nil || r.digest(b)+".obj" != name {
		return nil, invalid
	}
	return b, nil
}
func (r repo) add(path string) ([]string, error) {
	f, e := os.Open(path)
	if e != nil {
		return nil, e
	}
	defer f.Close()
	var names []string
	buf := make([]byte, chunkSize)
	for {
		n, err := io.ReadFull(f, buf)
		if err == io.EOF {
			break
		}
		if err != nil && err != io.ErrUnexpectedEOF {
			return nil, err
		}
		b := buf[:n]
		name := r.digest(b) + ".obj"
		if _, e = os.Lstat(filepath.Join(r.dir, name)); os.IsNotExist(e) {
			data, e := r.encode(name, b, true)
			if e != nil {
				return nil, e
			}
			if e = r.put(name, data); e != nil {
				return nil, e
			}
		} else if e != nil {
			return nil, e
		}
		names = append(names, name)
	}
	return names, nil
}
func stamp(ms int64) string { return strconv.FormatInt(ms, 10) + ".point" }
func (r repo) load(name string) (manifest, error) {
	var m manifest
	if !point.MatchString(name) {
		return m, invalid
	}
	data, e := r.get(name, 64<<20)
	if e != nil {
		return m, e
	}
	raw, e := r.encode(name, data, false)
	if e != nil || json.Unmarshal(raw, &m) != nil || stamp(m.Created) != name || len(m.Files) == 0 {
		return m, invalid
	}
	for _, file := range m.Files {
		for _, k := range file.Chunks {
			if !object.MatchString(k) {
				return m, invalid
			}
		}
	}
	return m, nil
}
func (r repo) points() ([]string, error) {
	entries, e := os.ReadDir(r.dir)
	if e != nil {
		return nil, e
	}
	names := []string{}
	for _, entry := range entries {
		if point.MatchString(entry.Name()) {
			names = append(names, entry.Name())
		}
	}
	slices.Reverse(names)
	return names, nil
}

// Points arrive newest first. Keep the union of elapsed hours and UTC calendar buckets.
func keep(points []manifest, p Policy) map[int64]bool {
	result := map[int64]bool{}
	if len(points) == 0 {
		return result
	}
	newest := time.UnixMilli(points[0].Created).UTC()
	seen := map[[2]int]bool{}
	for i, m := range points {
		t := time.UnixMilli(m.Created).UTC()
		if i == 0 || newest.Sub(t) < time.Duration(p.Hours)*time.Hour {
			result[m.Created] = true
		}
		day := func(d time.Time) int { return int(d.Unix() / 86400) }
		week := func(d time.Time) int { return (day(d) + 3) / 7 }
		month := func(d time.Time) int { return d.Year()*12 + int(d.Month()) }
		for j, age := range []int{day(newest) - day(t), week(newest) - week(t), month(newest) - month(t)} {
			k := [2]int{j, age}
			if age < []int{p.Days, p.Weeks, p.Months}[j] && !seen[k] {
				result[m.Created] = true
				seen[k] = true
			}
		}
	}
	return result
}
func (r repo) prune(p Policy) error {
	names, e := r.points()
	if e != nil {
		return e
	}
	var all []manifest
	for _, name := range names {
		m, err := r.load(name)
		if err != nil {
			return err
		}
		all = append(all, m)
	}
	retained := keep(all, p)
	used := map[string]bool{}
	for _, m := range all {
		if retained[m.Created] {
			for _, f := range m.Files {
				for _, k := range f.Chunks {
					used[k] = true
				}
			}
		}
	}
	// Only delete objects explicitly referenced by expired points in this repository.
	for _, m := range all {
		if retained[m.Created] {
			continue
		}
		if e = os.Remove(filepath.Join(r.dir, stamp(m.Created))); e != nil {
			return e
		}
		for _, f := range m.Files {
			for _, k := range f.Chunks {
				if !used[k] {
					if e = os.Remove(filepath.Join(r.dir, k)); e != nil && !os.IsNotExist(e) {
						return e
					}
					used[k] = true
				}
			}
		}
	}
	return nil
}
