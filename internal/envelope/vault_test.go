package envelope

import "testing"

func TestVaultRecovery(t *testing.T) {
	p, k, r, e := NewVault("合成主密码")
	if e != nil {
		t.Fatal(e)
	}
	for _, cred := range []string{"网站密码", "备份密码", ""} {
		if _, err := p.Unlock(cred, nil); err == nil {
			t.Fatal("wrong unlock")
		}
	}
	b, _ := k.Encrypt("doc/v1", []byte("正文"))
	if _, e = k.Decrypt("index/v1", b); e == nil {
		t.Fatal("wrong context")
	}
	if _, e = p.Restore("", r); e == nil {
		t.Fatal("cross-purpose recovery")
	}
	next, newRecovery, e := p.Rewrap(r, "换密码")
	if e != nil {
		t.Fatal(e)
	}
	if _, err := next.Unlock("", r); err == nil {
		t.Fatal("old recovery")
	}
	for _, recovery := range [][]byte{nil, newRecovery} {
		restored, e := next.Unlock("换密码", recovery)
		if e != nil || restored != k {
			t.Fatal(e)
		}
		plain, e := restored.Decrypt("doc/v1", b)
		if e != nil || string(plain) != "正文" {
			t.Fatal(e)
		}
	}
	b[14] ^= 1
	if _, e = k.Decrypt("doc/v1", b); e == nil {
		t.Fatal("corruption")
	}
}
