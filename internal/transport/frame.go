package transport

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"unicode/utf8"
)

const Max = 8 << 20

func Read(r io.Reader, v any) error {
	var n uint32
	if err := binary.Read(r, binary.BigEndian, &n); err != nil {
		return err
	}
	if n == 0 || n > Max {
		return errors.New("invalid length")
	}
	b := make([]byte, n)
	if _, err := io.ReadFull(r, b); err != nil {
		return err
	}
	if !utf8.Valid(b) {
		return errors.New("invalid encoding")
	}
	return json.Unmarshal(b, v)
}
func Write(w io.Writer, v any) error {
	b, e := json.Marshal(v)
	if e != nil {
		return e
	}
	if len(b) > Max {
		return errors.New("too large")
	}
	_, e = w.Write(append(binary.BigEndian.AppendUint32(nil, uint32(len(b))), b...))
	return e
}
