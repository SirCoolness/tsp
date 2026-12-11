package server

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestWalkErrors(t *testing.T) {
	root := t.TempDir()
	os.Symlink("absent", filepath.Join(root, "missing.tsp"))
	s := session{out: &bytes.Buffer{}}
	if _, e := s.handle("initialize", params{RootPath: root}); e != nil {
		t.Fatal(e)
	}
}
func TestRenameUnbound(t *testing.T) {
	root := t.TempDir()
	p := filepath.Join(root, "a.tsp")
	os.WriteFile(p, []byte("record R(label: str);"), 0600)
	os.WriteFile(filepath.Join(root, "other.tsp"), []byte("let n = unknown.label;"), 0600)
	s := session{out: &bytes.Buffer{}}
	s.handle("initialize", params{RootPath: root})
	q := params{NewName: "title"}
	q.TextDocument.URI = uri(p)
	q.Position.Character = 9
	if _, e := s.handle("textDocument/rename", q); e == nil || !strings.Contains(e.Error(), "other.tsp") {
		t.Fatalf("got %v", e)
	}
}
func TestRenameFromUnboundMember(t *testing.T) {
	root := t.TempDir()
	file := filepath.Join(root, "opaque.tsp")
	if err := os.WriteFile(file, []byte("let n = unknown.label;"), 0600); err != nil {
		t.Fatal(err)
	}
	s := session{out: &bytes.Buffer{}}
	if _, err := s.handle("initialize", params{RootPath: root}); err != nil {
		t.Fatal(err)
	}
	q := params{NewName: "title"}
	q.TextDocument.URI = uri(file)
	q.Position.Character = 17
	if _, err := s.handle("textDocument/rename", q); err == nil || !strings.Contains(err.Error(), "opaque.tsp") {
		t.Fatalf("unbound member: %v", err)
	}
}
func TestWatcher(t *testing.T) {
	root := t.TempDir()
	var b bytes.Buffer
	s := session{out: &b}
	var init params
	json.Unmarshal([]byte(`{"capabilities":{"workspace":{"didChangeWatchedFiles":{"dynamicRegistration":true}}}}`), &init)
	init.RootPath = root
	s.handle("initialize", init)
	s.handle("initialized", params{})
	if !strings.Contains(b.String(), "**/*.{tsp,tspx}") {
		t.Error("missing registration")
	}
	p := filepath.Join(root, "added.tsp")
	os.WriteFile(p, []byte("let disk = 1;"), 0600)
	event := func(kind int) {
		var q params
		json.Unmarshal([]byte(fmt.Sprintf(`{"changes":[{"uri":%q,"type":%d}]}`, uri(p), kind)), &q)
		s.handle("workspace/didChangeWatchedFiles", q)
	}
	event(1)
	if s.w.Files[p] == nil {
		t.Fatal("missed new file")
	}
	q := params{}
	q.TextDocument.URI = uri(p)
	q.TextDocument.Text = "let buffer = 2;"
	s.handle("textDocument/didOpen", q)
	event(2)
	if s.w.Files[p].Doc.Text != q.TextDocument.Text {
		t.Error("overwrote open buffer")
	}
	s.handle("textDocument/didClose", q)
	os.Remove(p)
	event(3)
	if s.w.Files[p] != nil {
		t.Error("stale deleted file")
	}
}
func TestInvalidMessages(t *testing.T) {
	var in, out bytes.Buffer
	for _, payload := range []string{"{", `{"jsonrpc":"2.0","id":8,"method":"initialize","params":{"rootUri":4}}`, `{"jsonrpc":"2.0","id":9,"method":"shutdown"}`, `{"jsonrpc":"2.0","method":"exit"}`} {
		fmt.Fprintf(&in, "Content-Length: %d\r\n\r\n%s", len(payload), payload)
	}
	err := Run(&in, &out)
	for _, want := range []string{"-32700", "-32602", `"id":8`, `"id":9`} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("missing %s after %v", want, err)
		}
	}
}
