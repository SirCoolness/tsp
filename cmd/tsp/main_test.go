package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"
)

func invoke(t *testing.T, status int, args ...string) string {
	t.Helper()
	var out bytes.Buffer
	if got := run(context.Background(), args, strings.NewReader(""), &out, &out); got != status {
		t.Fatalf("tsp %v exited %d: %s", args, got, &out)
	}
	return out.String()
}
func put(t *testing.T, path, text string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(text), 0644); err != nil {
		t.Fatal(err)
	}
}
func TestHelpIdentifiesTSP(t *testing.T) {
	for _, arg := range []string{"--help", "-h", "help"} {
		var stdout, stderr bytes.Buffer
		if code := run(context.Background(), []string{arg}, nil, &stdout, &stderr); code != 0 || stderr.Len() != 0 {
			t.Fatalf("%s exited %d: %s", arg, code, &stderr)
		}
		first, _, _ := strings.Cut(stdout.String(), "\n")
		if !strings.Contains(first, "Type-Safe Prototyping") {
			t.Errorf("%s: unexpected first line %q", arg, first)
		}
	}
}
func TestCommands(t *testing.T) {
	for _, args := range []string{"help", "help -h", "version -h", "lsp -h", "check -h", "site -h", "site build -h", "site serve -h", "site eject -h"} {
		if invoke(t, 0, strings.Fields(args)...) == "" {
			t.Error(args)
		}
	}
	if got := invoke(t, 0, "version"); !strings.HasPrefix(got, "tsp 0.0.1 (") {
		t.Error(got)
	}
	request := `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}`
	input := fmt.Sprintf("Content-Length: %d\r\n\r\n%s", len(request), request)
	var response bytes.Buffer
	if run(context.Background(), []string{"lsp"}, strings.NewReader(input), &response, io.Discard) != 0 || !strings.Contains(response.String(), "capabilities") {
		t.Fatalf("initialize: %s", &response)
	}
	dir := t.TempDir()
	p := filepath.Join(dir, "demo.tsp")
	invoke(t, 1, "check", p)
	put(t, p, "let x: int = ???;")
	invoke(t, 1, "check", p)
	if s := invoke(t, 0, "check", dir); !strings.Contains(s, "hole") {
		t.Error(s)
	}
	put(t, p, "record {")
	invoke(t, 1, "check", dir)
}
func contents(t *testing.T, dir string) map[string]any {
	t.Helper()
	files := map[string]any{}
	err := fs.WalkDir(os.DirFS(dir), ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		b, err := os.ReadFile(filepath.Join(dir, p))
		if err != nil {
			return err
		}
		if p == "manifest.json" {
			var m any
			if err := json.Unmarshal(b, &m); err != nil {
				return err
			}
			files[p] = m
		} else {
			files[p] = string(b)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return files
}
func TestBuildParity(t *testing.T) {
	root := filepath.Join("..", "..")
	src := filepath.Join(root, "examples")
	for _, comments := range []bool{false, true} {
		t.Run(fmt.Sprint(comments), func(t *testing.T) {
			python, goOut := t.TempDir(), t.TempDir()
			pyArgs := []string{filepath.Join(root, "site", "build.py"), src, python, "--title", "Example project"}
			args := []string{"site", "build", src, goOut, "--title", "Example project"}
			if comments {
				pyArgs = append(pyArgs, "--comments")
				args = append(args, "--comments")
			}
			if b, err := exec.Command("python3", pyArgs...).CombinedOutput(); err != nil {
				t.Fatalf("%s: %v", b, err)
			}
			invoke(t, 0, args...)
			want, got := contents(t, python), contents(t, goOut)
			for p, v := range want {
				if !reflect.DeepEqual(v, got[p]) {
					t.Errorf("mismatch %s\nwant %v\ngot %v", p, v, got[p])
				}
			}
			if len(got) != len(want) {
				t.Errorf("%d files; want %d", len(got), len(want))
			}
		})
	}
}
func TestEject(t *testing.T) {
	dir, src, out := t.TempDir(), t.TempDir(), t.TempDir()
	invoke(t, 0, "site", "eject", dir)
	put(t, filepath.Join(dir, "nav.js"), "custom navigation")
	put(t, filepath.Join(src, "index.tsp"), "")
	invoke(t, 0, "site", "build", src, out, "--viewer", dir)
	if files := contents(t, out); files["nav.js"] != "custom navigation" || files["README.md"] != nil {
		t.Fatal("custom viewer was not applied")
	}
}
func TestServe(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "hello.tsp")
	put(t, p, "first")
	viewer := t.TempDir()
	invoke(t, 0, "site", "eject", viewer)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	reader, writer := io.Pipe()
	defer reader.Close()
	done := make(chan int, 1)
	go func() {
		code := run(ctx, []string{"site", "serve", dir, "--port", "0", "--viewer", viewer}, strings.NewReader(""), writer, os.Stderr)
		writer.Close()
		done <- code
	}()
	url, err := bufio.NewReader(reader).ReadString('\n')
	if err != nil {
		t.Fatal(err)
	}
	if !regexp.MustCompile(`^http://127\.0\.0\.1:[1-9][0-9]*\n$`).MatchString(url) {
		t.Fatalf("expected a bound loopback URL on the first line, got %q", url)
	}
	url = strings.TrimSuffix(url, "\n")
	client := http.Client{Timeout: time.Second}
	read := func(file string) string {
		res, err := client.Get(url + file)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	if read("/src/hello.tsp") != "first" {
		t.Fatal("initial source")
	}
	put(t, p, "updated")
	for read("/src/hello.tsp") != "updated" {
		if ctx.Err() != nil {
			t.Fatal("timed out waiting for rebuild")
		}
		time.Sleep(25 * time.Millisecond)
	}
	put(t, filepath.Join(viewer, "nav.js"), "edited viewer")
	for read("/nav.js") != "edited viewer" {
		if ctx.Err() != nil {
			t.Fatal("viewer did not rebuild")
		}
		time.Sleep(25 * time.Millisecond)
	}
	cancel()
	if <-done != 0 {
		t.Fatal("serve exit")
	}
}

func TestBuildSkipsExternalSourceLink(t *testing.T) {
	src, out := t.TempDir(), t.TempDir()
	put(t, filepath.Join(src, "local.tsp"), "local")
	external := filepath.Join(t.TempDir(), "other.tsp")
	put(t, external, "outside")
	if err := os.Symlink(external, filepath.Join(src, "link.tsp")); err != nil {
		t.Skip(err)
	}
	msg := invoke(t, 0, "site", "build", src, out)
	if !strings.Contains(msg, "skipped link") || contents(t, out)["src/link.tsp"] != nil {
		t.Fatalf("external link: %s", msg)
	}
}
