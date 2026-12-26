package main

import (
	"context"
	"encoding/json"
	"luskvel/internal/execution"
	"luskvel/internal/workspace"
)

func (k *kernel) execute(ctx context.Context, q request, s *execution.Session, r workspace.Run) {
	defer k.wg.Done()
	response := object{"id": q.ID}
	defer func() {
		k.busy.Delete(r.Doc)
		k.send(response)
		if r.Source != "" {
			k.send(object{"method": "run.event", "params": object{"id": r.Doc, "slot": r.Placement, "run": r.ID, "done": true}})
		}
	}()
	ch, _ := k.busy.Load(r.Doc)
	var progress func(string)
	if r.Source != "" {
		progress = func(text string) {
			k.send(object{"method": "run.event", "params": object{"id": r.Doc, "slot": r.Placement, "run": r.ID, "text": text}})
		}
		progress("")
	}
	raw, e := s.Run(ctx, ch.(chan struct{}), q.Params.Code, progress)
	if r.Source == "" {
		if e != nil {
			s.Lost.Store(true)
			response["error"] = failure(-32003, "python unavailable")
		} else {
			response["result"] = raw
		}
		return
	}
	var result struct {
		State, Version string
		Outputs        []workspace.Output
	}
	if e != nil || json.Unmarshal(raw, &result) != nil || result.State == "" {
		result.State = "lost"
	}
	if result.State == "lost" {
		s.Lost.Store(true)
		s.Close()
		result.Outputs = append(result.Outputs, workspace.Output{Kind: "error", Text: "Python 会话已失效，内存变量丢失。请检查解释器和内核依赖。"})
	}
	r.State = result.State
	r.Environment = "Python " + result.Version
	if err := k.store.FinishRun(context.Background(), r, workspace.Payload{Code: q.Params.Code, Outputs: result.Outputs}); err != nil {
		_ = k.store.FailRun(context.Background(), r.ID)
		response["error"] = classify(err)
		return
	}
	response["result"] = r.ID
}
