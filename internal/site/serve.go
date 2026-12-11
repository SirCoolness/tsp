package site

import (
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

func fingerprint(dirs []string) (string, error) {
	hash := sha256.New()
	for _, dir := range dirs {
		err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if p != dir && strings.HasPrefix(d.Name(), ".") {
				if d.IsDir() {
					return fs.SkipDir
				}
				return nil
			}
			if d.IsDir() {
				fmt.Fprintln(hash, p)
				return nil
			}
			info, err := os.Stat(p)
			if err != nil && d.Type()&fs.ModeSymlink != 0 {
				fmt.Fprintln(hash, p, err)
				return nil
			}
			if err != nil {
				return err
			}
			fmt.Fprintf(hash, "%q %d %d\n", p, info.Size(), info.ModTime().UnixNano())
			return nil
		})
		if err != nil {
			return "", err
		}
	}
	return string(hash.Sum(nil)), nil
}
func Serve(ctx context.Context, src, addr string, opt Options, out, warn io.Writer) error {
	src, err := canonical(src)
	if err != nil {
		return err
	}
	tmp, err := os.MkdirTemp("", "tsp-site-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	current := filepath.Join(tmp, "initial")
	watched := []string{src}
	if opt.Viewer != "" {
		opt.Viewer, err = canonical(opt.Viewer)
		if err != nil {
			return err
		}
		watched = append(watched, opt.Viewer)
	}
	stamp, err := fingerprint(watched)
	if err != nil {
		return err
	}
	if err := Build(src, current, opt, warn); err != nil {
		return err
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	var mu sync.RWMutex
	srv := &http.Server{ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.RLock()
		defer mu.RUnlock()
		http.FileServer(http.Dir(current)).ServeHTTP(w, r)
	})}
	done := make(chan error, 1)
	go func() { done <- srv.Serve(listener) }()
	defer srv.Close()
	fmt.Fprintf(out, "http://%s\n", listener.Addr())
	ticker := time.NewTicker(300 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case err := <-done:
			return err
		case <-ticker.C:
			next, err := fingerprint(watched)
			if err != nil {
				fmt.Fprintln(warn, err)
				continue
			}
			if next == stamp {
				continue
			}
			dest, err := os.MkdirTemp(tmp, "revision-")
			if err != nil {
				return err
			}
			if err = Build(src, dest, opt, warn); err != nil {
				os.RemoveAll(dest)
				fmt.Fprintln(warn, err)
				continue
			}
			mu.Lock()
			old := current
			current = dest
			mu.Unlock()
			os.RemoveAll(old)
			stamp = next
		}
	}
}
