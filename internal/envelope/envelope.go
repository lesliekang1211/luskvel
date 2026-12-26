// Package envelope exercises a P0 format using only Go standard library primitives.
package envelope

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"errors"
)

const Backup = "backup/v1"
const Index = "index/v1"

type Packet struct {
	Purpose                        string
	Salt, Password, Recovery, Data []byte
}

func random(n int) []byte { b := make([]byte, n); rand.Read(b); return b }
func derive(password string, salt []byte) ([]byte, error) {
	return pbkdf2.Key(sha256.New, password, salt, 600000, 32)
}
func aead(key []byte) (cipher.AEAD, error) {
	block, e := aes.NewCipher(key)
	if e != nil {
		return nil, e
	}
	return cipher.NewGCMWithRandomNonce(block)
}
func Seal(purpose, password string, data []byte) (Packet, []byte, error) {
	var p Packet
	if password == "" {
		return p, nil, errors.New("empty password")
	}
	p.Purpose = purpose
	p.Salt = random(16)
	pw, e := derive(password, p.Salt)
	if e != nil {
		return p, nil, e
	}
	kek, e := aead(pw)
	if e != nil {
		return p, nil, e
	}
	recovery := random(32)
	backup, e := aead(recovery)
	if e != nil {
		return p, nil, e
	}
	key := random(32)
	content, e := aead(key)
	if e != nil {
		return p, nil, e
	}
	p.Password = kek.Seal(nil, nil, key, []byte(purpose+"/password"))
	p.Recovery = backup.Seal(nil, nil, key, []byte(purpose+"/recovery"))
	p.Data = content.Seal(nil, nil, data, []byte(purpose+"/data"))
	return p, recovery, nil
}
func (p Packet) Restore(password string, recovery []byte) ([]byte, error) {
	return p.restore(Backup, password, recovery)
}
func (p Packet) restore(purpose, password string, recovery []byte) ([]byte, error) {
	if p.Purpose != purpose || len(p.Salt) != 16 || (recovery == nil && password == "") || (recovery != nil && len(recovery) != 32) {
		return nil, errors.New("format")
	}
	wrapped, label := p.Recovery, "/recovery"
	secret := recovery
	if recovery == nil {
		var e error
		secret, e = derive(password, p.Salt)
		if e != nil {
			return nil, e
		}
		wrapped, label = p.Password, "/password"
	}
	kek, e := aead(secret)
	if e != nil {
		return nil, e
	}
	key, e := kek.Open(nil, nil, wrapped, []byte(purpose+label))
	if e != nil {
		return nil, e
	}
	content, e := aead(key)
	if e != nil {
		return nil, e
	}
	return content.Open(nil, nil, p.Data, []byte(purpose+"/data"))
}
