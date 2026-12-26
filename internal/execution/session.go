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
	"strings"
	"sync/atomic"
	"time"
)

type Session struct {
	Python, Token string
	Ordinal       int
	Lost          atomic.Bool
	cmd           *exec.Cmd
	input         io.WriteCloser
	output        io.Reader
	seq           int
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

func (s *Session) Run(ctx context.Context, interrupt <-chan struct{}, code string, progress func(string)) (json.RawMessage, error) {
	if s.cmd == nil {
		python := s.Python
		if python == "" {
			python = os.Getenv("LUSKVEL_PYTHON")
		}
		if python == "" {
			python = "python"
		}
		cmd := exec.Command(python, "-I", "python/adapter/main.py")
		for _, v := range os.Environ() {
			key, _, _ := strings.Cut(v, "=")
			if !strings.HasPrefix(strings.ToUpper(key), "LUSKVEL_") {
				cmd.Env = append(cmd.Env, v)
			}
		}
		var err error
		if s.input, err = cmd.StdinPipe(); err != nil {
			return nil, err
		}
		if s.output, err = cmd.StdoutPipe(); err != nil {
			s.input.Close()
			return nil, err
		}
		if err = cmd.Start(); err != nil {
			s.input.Close()
			return nil, err
		}
		s.cmd = cmd
	}
	s.seq++
	id := strconv.Itoa(s.seq)
	input := s.input
	if transport.Write(input, map[string]any{"jsonrpc": "2.0", "id": id, "method": "kernel.execute", "params": map[string]any{"code": code, "rich": progress != nil}}) != nil {
		s.Close()
		return nil, errors.New("adapter disconnected")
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
		if progress != nil && res.ID == "event-"+id {
			var text string
			if json.Unmarshal(res.Result, &text) == nil {
				progress(text)
			}
		}
		if err != nil || res.ID == id {
			break
		}
	}
	close(done)
	<-stopped
	if err != nil {
		s.Close()
		return nil, errors.New("adapter lost")
	}
	return res.Result, nil
}
