package envelope

import (
	"crypto/subtle"
	"errors"
	"fmt"
)

const Vault = "vault/v1"

type Key [32]byte

func NewVault(password string) (Packet, Key, []byte, error) {
	k := Key(random(32))
	p, r, e := Seal(Vault, password, k[:])
	if e != nil {
		return Packet{}, Key{}, nil, e
	}
	return p, k, r, nil
}
func (p Packet) Unlock(password string, recovery []byte) (Key, error) {
	k, e := p.restore(Vault, password, recovery)
	if e != nil || len(k) != 32 {
		return Key{}, errors.New("vault locked")
	}
	defer clear(k)
	return Key(k), nil
}
func (p Packet) Rewrap(recovery []byte, password string) (Packet, []byte, error) {
	k, e := p.Unlock("", recovery)
	if e != nil {
		return Packet{}, nil, e
	}
	defer clear(k[:])
	return Seal(Vault, password, k[:])
}
func (k Key) cipher(label string, raw []byte, open bool) ([]byte, error) {
	var zero Key
	if label == "" || subtle.ConstantTimeCompare(zero[:], k[:]) == 1 {
		return nil, errors.New("vault locked")
	}
	a, e := aead(k[:])
	if e != nil {
		return nil, e
	}
	aad := []byte(fmt.Sprintf("%s/%s", Vault, label))
	if open {
		return a.Open(nil, nil, raw, aad)
	}
	return a.Seal(nil, nil, raw, aad), nil
}
func (k Key) Encrypt(label string, b []byte) ([]byte, error) { return k.cipher(label, b, false) }
func (k Key) Decrypt(label string, b []byte) ([]byte, error) { return k.cipher(label, b, true) }
