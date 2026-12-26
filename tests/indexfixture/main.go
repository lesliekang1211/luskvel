// Generates synthetic data exclusively for a local browser interoperability test.
package main

import (
	"encoding/json"
	"fmt"
	"luskvel/internal/envelope"
	"os"
)

func main() {
	type Row struct {
		Doc, Block int
		Text       string
	}
	rows := make([]Row, 100000)
	for i := range rows {
		text := fmt.Sprintf("实验记录 sample %d", i)
		if i == 23456 {
			text = "唯一短语损失函数"
		}
		rows[i] = Row{i/100 + 1, i + 1, text}
	}
	raw, e := json.Marshal(rows)
	if e != nil {
		panic(e)
	}
	packet, key, e := envelope.Seal(envelope.Index, "合成主密码", raw)
	if e != nil {
		panic(e)
	}
	if e = json.NewEncoder(os.Stdout).Encode(map[string]any{"p7": frames(), "packet": packet, "testRecovery": key, "plainBytes": len(raw)}); e != nil {
		panic(e)
	}
}
