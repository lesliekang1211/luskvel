package syncclient

import (
	"bytes"
	"testing"
)

func TestDPAPI(t *testing.T) {
	p := []byte("synthetic token")
	b, e := Protect(p, false)
	if e != nil || bytes.Contains(b, p) {
		t.Fatal(e)
	}
	out, e := Protect(b, true)
	if e != nil || !bytes.Equal(out, p) {
		t.Fatal(e)
	}
	b[len(b)-1] ^= 1
	if _, e = Protect(b, true); e == nil {
		t.Fatal("tampered")
	}
}
