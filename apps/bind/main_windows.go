// Interactive binding helper. No token is printed or placed in the workspace backup.
package main

import (
	"context"
	"encoding/json"
	"log"
	"luskvel/internal/syncclient"
	"net/http"
	"os"
	"os/exec"
	"time"
)

func main() {
	if len(os.Args) != 3 {
		log.Fatal("usage: bind https://your-origin new-device-file")
	}
	f, e := os.OpenFile(os.Args[2], os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if e != nil {
		log.Fatal("choose a new device file")
	}
	defer f.Close()
	c := syncclient.Client{Origin: os.Args[1], HTTP: &http.Client{Timeout: 20 * time.Second}}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	grant, e := c.Bind(ctx, func(link string) error {
		return exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", link).Start()
	})
	if e != nil {
		log.Fatal("binding failed")
	}
	data, _ := json.Marshal([]any{c.Origin, grant})
	defer clear(data)
	sealed, e := syncclient.Protect(data, false)
	if e != nil {
		log.Fatal("cannot protect device token")
	}
	if _, e = f.Write(sealed); e != nil || f.Sync() != nil {
		log.Fatal("device file not saved")
	}
	log.Print("Device bound")
}
