package index

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"testing"
)

// Every ```tsp and ```tspx block in the skill's files (skill/tsp/*.md) parses with no syntax error:
// an agent learns the language from them, so none may teach a form the parser refuses.
func TestSkillBlocksParse(t *testing.T) {
	docs, err := filepath.Glob(filepath.Join("..", "..", "skill", "tsp", "*.md"))
	if err != nil || len(docs) == 0 {
		t.Fatalf("no skill files found: %v", err)
	}
	fence := regexp.MustCompile("(?ms)^```(tspx?)\\n(.*?)^```$")
	root := t.TempDir()
	from := map[string]string{}
	for _, doc := range docs {
		text, err := os.ReadFile(doc)
		if err != nil {
			t.Fatal(err)
		}
		for i, m := range fence.FindAllStringSubmatch(string(text), -1) {
			name := fmt.Sprintf("b%02d", len(from))
			file := name + ".tsp"
			if m[1] == "tspx" {
				file = name + ".txt.tspx"
			}
			if err := os.MkdirAll(filepath.Join(root, name), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(root, name, file), []byte(m[2]), 0o644); err != nil {
				t.Fatal(err)
			}
			from[name] = fmt.Sprintf("%s, block %d", filepath.Base(doc), i+1)
		}
	}
	if len(from) < 10 {
		t.Fatalf("only %d tsp blocks found in the skill's files", len(from))
	}
	w, err := Load(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(w.Files) != len(from) {
		t.Fatalf("%d blocks written, %d files loaded", len(from), len(w.Files))
	}
	for _, f := range w.Files {
		for _, d := range f.Diagnostics {
			if d.Code == "syntax" {
				t.Errorf("%s, line %d: %s", from[filepath.Base(filepath.Dir(f.Path))], d.Range.Start.Line+1, d.Message)
			}
		}
	}
}

// The design start-visually.md walks through is a whole project: written out under the paths the file gives,
// it checks with no syntax error and no unresolved or ambiguous name, and with the holes the file shows.
func TestSkillTutorialChecksClean(t *testing.T) {
	text, err := os.ReadFile(filepath.Join("..", "..", "skill", "tsp", "start-visually.md"))
	if err != nil {
		t.Fatal(err)
	}
	block := regexp.MustCompile("(?ms)^`design/coffee/([^`]+)`[^\n]*:\n\n```tsp\n(.*?)^```$")
	root := t.TempDir()
	found := block.FindAllStringSubmatch(string(text), -1)
	if len(found) != 3 {
		t.Fatalf("%d files of the tutorial found, want 3", len(found))
	}
	for _, m := range found {
		path := filepath.Join(root, filepath.FromSlash(m[1]))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(m[2]), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	w, err := Load(root)
	if err != nil {
		t.Fatal(err)
	}
	holes := 0
	for _, f := range w.Files {
		holes += len(f.Holes)
		for _, d := range f.Diagnostics {
			t.Errorf("%s:%d: %s: %s", f.RelativePath, d.Range.Start.Line+1, d.Code, d.Message)
		}
	}
	if holes != 3 {
		t.Errorf("%d open holes, the file shows 3", holes)
	}
}
