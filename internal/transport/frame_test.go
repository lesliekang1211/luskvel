package transport

import (
	"bytes"
	"encoding/binary"
	"testing"
	"testing/iotest"
)

func TestFrames(t *testing.T) {
	var stream bytes.Buffer
	for _, s := range []string{"甲", "乙"} {
		if e := Write(&stream, s); e != nil {
			t.Fatal(e)
		}
	}
	r := iotest.OneByteReader(&stream)
	for _, want := range []string{"甲", "乙"} {
		var got string
		if e := Read(r, &got); e != nil || got != want {
			t.Fatal(got, e)
		}
	}
	for _, b := range [][]byte{{0, 0, 0}, {0, 0, 0, 2, 34}, {0, 0, 0, 1, 255}, binary.BigEndian.AppendUint32(nil, Max+1)} {
		var msg any
		if Read(bytes.NewReader(b), &msg) == nil {
			t.Fatal("invalid input accepted")
		}
	}
}
