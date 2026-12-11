package server

import (
	"bytes"
	"github.com/SirCoolness/tsp/internal/syntax"
	"os"
	"path/filepath"
	"testing"
)

func TestDocumentOverlay(t *testing.T) {
	root := t.TempDir()
	file := filepath.Join(root, "source.tsp")
	original := "let original = 1;"
	if err := os.WriteFile(file, []byte(original), 0600); err != nil {
		t.Fatal(err)
	}
	var messages bytes.Buffer
	s := session{out: &messages}
	p := params{RootURI: uri(root)}
	if _, err := s.handle("initialize", p); err != nil {
		t.Fatal(err)
	}
	p.TextDocument.URI = uri(file)
	p.TextDocument.Text = "let edited = missing;"
	if _, err := s.handle("textDocument/didOpen", p); err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(messages.Bytes(), []byte("unresolved name missing")) {
		t.Fatal("no warning on open")
	}
	p.ContentChanges = []struct {
		Text  string
		Range *syntax.Range
	}{{Text: "let edited = 2;"}}
	if _, err := s.handle("textDocument/didChange", p); err != nil {
		t.Fatal(err)
	}
	if len(s.w.Files[file].Diagnostics) != 0 {
		t.Fatal("stale warning after full change")
	}
	if _, err := s.handle("textDocument/didClose", p); err != nil {
		t.Fatal(err)
	}
	if s.w.Files[file].Doc.Text != original {
		t.Fatal("close did not restore disk content")
	}
}
