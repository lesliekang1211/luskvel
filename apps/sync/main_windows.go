// Single-run Windows sync. No background service and no implicit network writes.
package main

import (
	"bufio"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"golang.org/x/term"
	"luskvel/internal/envelope"
	"luskvel/internal/remote"
	"luskvel/internal/syncclient"
	"luskvel/internal/workspace"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type Config struct {
	Root, Device, Vault, Workspace string
	Rules                          map[string]bool
}

var invalid = errors.New("配置或工作空间不匹配")

func main() {
	config := flag.String("config", "", "本机策略 JSON")
	send := flag.Bool("send", false, "预览后确认本次传输")
	initKey := flag.String("init-key", "", "首次创建凭据时指定新的离线恢复文件")
	flag.Parse()
	if e := run(*config, *initKey, *send); e != nil {
		switch e {
		case invalid, remote.ErrDenied, remote.ErrConflict, remote.ErrLimited, syncclient.ErrCompare, syncclient.ErrPreview, syncclient.ErrSecrets:
			fmt.Fprintln(os.Stderr, e)
		default:
			fmt.Fprintln(os.Stderr, "同步未完成，请检查工作库、解锁材料、网络与服务配置")
		}
		os.Exit(1)
	}
}
func exclusive(name string, data []byte) error {
	f, e := os.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return e
	}
	defer f.Close()
	if _, e = f.Write(data); e != nil {
		return e
	}
	return f.Sync()
}
func run(config, recovery string, send bool) error {
	ctx := context.Background()
	var cfg Config
	raw, e := os.ReadFile(config)
	if e != nil || json.Unmarshal(raw, &cfg) != nil || cfg.Rules == nil || cfg.Vault == "" {
		return invalid
	}
	if _, e = os.Stat(filepath.Join(cfg.Root, "workspace.db")); e != nil {
		return invalid
	}
	if !term.IsTerminal(int(os.Stdin.Fd())) {
		return invalid
	}
	fmt.Print("独立主密码 ")
	pw, e := term.ReadPassword(int(os.Stdin.Fd()))
	fmt.Println()
	if e != nil || len(pw) == 0 {
		return invalid
	}
	defer clear(pw)
	if recovery != "" {
		if send || len(pw) < 12 {
			return invalid
		}
		p, key, r, e := envelope.NewVault(string(pw))
		if e != nil {
			return e
		}
		check, e := p.Unlock("", r)
		if e != nil || check != key {
			return invalid
		}
		if e = exclusive(recovery, []byte(base64.StdEncoding.EncodeToString(r))); e != nil {
			return e
		}
		b, _ := json.Marshal(p)
		return exclusive(cfg.Vault, b)
	}
	var packet envelope.Packet
	b, e := os.ReadFile(cfg.Vault)
	if e != nil || json.Unmarshal(b, &packet) != nil {
		return invalid
	}
	key, e := packet.Unlock(string(pw), nil)
	if e != nil {
		return e
	}
	defer clear(key[:])
	data, e := os.ReadFile(cfg.Device)
	if e != nil {
		return e
	}
	plain, e := syncclient.Protect(data, true)
	if e != nil {
		return e
	}
	defer clear(plain)
	var pair [2]json.RawMessage
	var origin string
	var creds remote.Credentials
	if json.Unmarshal(plain, &pair) != nil || json.Unmarshal(pair[0], &origin) != nil || json.Unmarshal(pair[1], &creds) != nil {
		return invalid
	}
	s, e := workspace.Open(ctx, cfg.Root, "")
	if e != nil {
		return e
	}
	defer s.Close()
	tree, e := s.Tree(ctx)
	if e != nil {
		return e
	}
	fmt.Println("工作库", tree.Workspace, "目标", origin)
	if cfg.Workspace != tree.Workspace {
		return invalid
	}
	ids := map[string]bool{}
	for _, d := range tree.Docs {
		ids[d.ID] = true
	}
	for id := range cfg.Rules {
		if !ids[id] {
			return invalid
		}
	}
	p, e := s.Project(ctx, cfg.Rules)
	if e != nil {
		return e
	}
	for id := range p.Notes {
		fmt.Println("允许同步", id)
	}
	if len(p.Blocked) > 0 {
		fmt.Println("敏感内容，已暂停", p.Blocked)
		return syncclient.ErrSecrets
	}
	objects, e := syncclient.Indexed(p, packet)
	if e != nil {
		return e
	}
	db, e := sql.Open("sqlite", cfg.Device+"."+tree.Workspace+".db")
	if e != nil {
		return e
	}
	defer db.Close()
	q := syncclient.Queue{DB: db, Device: creds, Key: key}
	known := map[string]bool{remote.Digest("vault/v1"): true, remote.Digest("manifest/v1"): true}
	for id := range ids {
		known[remote.Digest("note/"+id)] = true
		known[remote.Digest("index/"+id)] = true
	}
	if e = q.CheckKnown(ctx, known); e != nil {
		return e
	}
	plan, e := q.Stage(ctx, objects)
	if e != nil {
		return e
	}
	fmt.Printf("待上传 %d，待清理 %d，需核对回执 %t\n", plan.Upload, plan.Erase, plan.Waiting)
	if !send || !plan.Waiting && plan.Upload+plan.Erase == 0 {
		return nil
	}
	fmt.Print("输入 SYNC 确认传输及清理 ")
	line, _ := bufio.NewReader(os.Stdin).ReadString('\n')
	if strings.TrimSpace(line) != "SYNC" {
		return nil
	}
	c := syncclient.Client{Origin: origin, HTTP: &http.Client{Timeout: 30 * time.Second}}
	if time.Now().Unix()+60 >= creds.Expires {
		var next remote.Credentials
		e = c.Post(ctx, "/oauth/token", remote.Credentials{}, remote.Exchange{Refresh: creds.Refresh}, &next)
		if e != nil {
			return e
		}
		if next.Epoch != creds.Epoch {
			return remote.ErrDenied
		}
		nextData, _ := json.Marshal([]any{origin, next})
		defer clear(nextData)
		protected, e := syncclient.Protect(nextData, false)
		if e != nil {
			return e
		}
		tmp := cfg.Device + "." + remote.Token() + ".tmp"
		if e = exclusive(tmp, protected); e != nil {
			return e
		}
		if e = os.Rename(tmp, cfg.Device); e != nil {
			return e
		}
		q.Device = next
	}
	// Refuse a changed policy file even while the user reviews the plan.
	latest, e := os.ReadFile(config)
	if e != nil || string(latest) != string(raw) {
		return syncclient.ErrPreview
	}
	if e = q.Send(ctx, c, objects); e != nil {
		return e
	}
	fmt.Println("远程已确认")
	return nil
}
