package execution

import (
	"context"
	"errors"
	"io"
	"luskvel/internal/transport"
	"os"
	"os/exec"
	"strconv"
	"time"
)

type Session struct {
	cmd    *exec.Cmd
	input  io.WriteCloser
	output io.Reader
	seq    int
}

func (s *Session) Close() {
	if s.cmd == nil {
		return
	}
	s.input.Close()
	cmd := s.cmd
	timer := time.AfterFunc(6*time.Second, func() { cmd.Process.Kill() })
	s.cmd.Wait()
	timer.Stop()
	s.cmd = nil
}
func (s *Session) Run(ctx context.Context, code string) (string, error) {
	if s.cmd == nil {
		python := os.Getenv("LUSKVEL_PYTHON")
		if python == "" {
			python = "python"
		}
		cmd := exec.Command(python, "-I", "python/adapter/main.py")
		var e error
		s.input, e = cmd.StdinPipe()
		if e != nil {
			return "", e
		}
		s.output, e = cmd.StdoutPipe()
		if e != nil {
			return "", e
		}
		if e = cmd.Start(); e != nil {
			return "", e
		}
		s.cmd = cmd
	}
	input := s.input
	stop := context.AfterFunc(ctx, func() { input.Close() })
	defer stop()
	s.seq++
	id := strconv.Itoa(s.seq)
	req := map[string]any{"jsonrpc": "2.0", "id": id, "method": "kernel.execute", "params": map[string]string{"code": code}}
	var res struct{ ID, Result string }
	cmd := s.cmd
	timer := time.AfterFunc(26*time.Second, func() { cmd.Process.Kill() })
	defer timer.Stop()
	if transport.Write(s.input, req) != nil || transport.Read(s.output, &res) != nil || res.ID != id {
		s.Close()
		return "", errors.New("python unavailable")
	}
	if res.Result == "执行超时，请重启会话" || res.Result == "会话异常，请重启会话" {
		s.Close()
	}
	return res.Result, nil
}
