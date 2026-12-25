package execution

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"luskvel/internal/transport"
	"os"
	"os/exec"
	"strconv"
	"time"
)

type Session struct {
	Python string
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

func (s *Session) Run(ctx context.Context, interrupt <-chan struct{}, code string) (string, error) {
	if s.cmd == nil {
		python := s.Python
		if python == "" {
			python = os.Getenv("LUSKVEL_PYTHON")
		}
		if python == "" {
			python = "python"
		}
		cmd := exec.Command(python, "-I", "python/adapter/main.py")
		var err error
		if s.input, err = cmd.StdinPipe(); err != nil {
			return "", err
		}
		if s.output, err = cmd.StdoutPipe(); err != nil {
			s.input.Close()
			return "", err
		}
		if err = cmd.Start(); err != nil {
			s.input.Close()
			return "", err
		}
		s.cmd = cmd
	}
	s.seq++
	id := strconv.Itoa(s.seq)
	input := s.input
	if transport.Write(input, map[string]any{"jsonrpc": "2.0", "id": id, "method": "kernel.execute", "params": map[string]string{"code": code}}) != nil {
		s.Close()
		return "", errors.New("adapter disconnected")
	}
	// Keep the control pipe writable while the foreground reader waits for IOPub.
	done, stopped := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(stopped)
		select {
		case <-done:
			return
		case <-ctx.Done():
			input.Close()
			return
		case <-interrupt:
			transport.Write(input, map[string]string{"jsonrpc": "2.0", "id": "interrupt", "method": "kernel.interrupt"})
		}
		select {
		case <-done:
		case <-ctx.Done():
			input.Close()
		case <-time.After(5 * time.Second):
			input.Close()
		}
	}()
	var res struct {
		ID     string
		Result json.RawMessage
	}
	var err error
	for {
		err = transport.Read(s.output, &res)
		if err != nil || res.ID == id {
			break
		}
	}
	close(done)
	<-stopped
	var text string
	if err != nil || json.Unmarshal(res.Result, &text) != nil {
		s.Close()
		return "", errors.New("adapter lost")
	}
	if text == "会话异常，请重启会话" {
		s.Close()
	}
	return text, nil
}
