package remote

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/aws/signer/v4"
	"io"
	"net/http"
	"os"
	"regexp"
	"time"
)

// Optional R2 adapter. Each AES-GCM chunk is an independent private object.
type R2 struct {
	Base        string
	Credentials aws.Credentials
}

func EnvironmentBucket() Bucket {
	id, name := os.Getenv("LUSKVEL_R2_ACCOUNT"), os.Getenv("LUSKVEL_R2_BUCKET")
	key, secret := os.Getenv("LUSKVEL_R2_KEY"), os.Getenv("LUSKVEL_R2_SECRET")
	if !regexp.MustCompile("^[a-f0-9]{32}$").MatchString(id) || !regexp.MustCompile("^[a-z0-9-]{3,63}$").MatchString(name) || key == "" || secret == "" {
		return nil
	}
	return R2{"https://" + id + ".r2.cloudflarestorage.com/" + name, aws.Credentials{AccessKeyID: key, SecretAccessKey: secret}}
}
func (r R2) Sign(ctx context.Context, p Part, now time.Time) (Ticket, error) {
	req, e := http.NewRequestWithContext(ctx, "PUT", r.Base+"/"+p.Path()+"?X-Amz-Expires=300", nil)
	if e != nil {
		return Ticket{}, e
	}
	hash, e := enc.DecodeString(p.Hash)
	if e != nil || len(hash) != 32 {
		return Ticket{}, ErrInvalid
	}
	req.ContentLength = int64(p.Size)
	req.Header.Set("X-Amz-Checksum-Sha256", base64.StdEncoding.EncodeToString(hash))
	link, h, e := v4.NewSigner().PresignHTTP(ctx, r.Credentials, req, "UNSIGNED-PAYLOAD", "s3", "auto", now, func(o *v4.SignerOptions) { o.DisableHeaderHoisting = true })
	return Ticket{URL: link, Headers: h}, e
}
func (r R2) request(ctx context.Context, p Part, method string, out io.Writer) error {
	req, e := http.NewRequestWithContext(ctx, method, r.Base+"/"+p.Path(), nil)
	if e != nil {
		return e
	}
	req.Header.Set("X-Amz-Content-Sha256", "UNSIGNED-PAYLOAD")
	if e = v4.NewSigner().SignHTTP(ctx, r.Credentials, req, "UNSIGNED-PAYLOAD", "s3", "auto", time.Now()); e != nil {
		return e
	}
	client := http.Client{Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, e := client.Do(req)
	if e != nil {
		return e
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		return ErrConflict
	}
	if method == "GET" {
		h := sha256.New()
		n, e := io.Copy(io.MultiWriter(h, out), io.LimitReader(res.Body, int64(p.Size+1)))
		if e != nil || int(n) != p.Size || enc.EncodeToString(h.Sum(nil)) != p.Hash {
			return ErrConflict
		}
	}
	return nil
}
func (r R2) Check(ctx context.Context, p Part) error  { return r.request(ctx, p, "GET", io.Discard) }
func (r R2) Delete(ctx context.Context, p Part) error { return r.request(ctx, p, "DELETE", io.Discard) }

func (r R2) Read(ctx context.Context, p Part) ([]byte, error) {
	var buf bytes.Buffer
	e := r.request(ctx, p, "GET", &buf)
	return buf.Bytes(), e
}
