package server

import (
	"bytes"
	"encoding/json"
	"fmt"
	"github.com/SirCoolness/tsp/internal/syntax"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Exercise client-visible ranges, both edits, and source diagnostics.
func TestFlowProtocol(t *testing.T) {
	root := t.TempDir()
	src := "record A; record B; function convert(b:B):A;\nflow intake(input) { input |> switch { let a:A => a } }\nfunction pair(x:int, y:int); pair(1, 2);"
	path := filepath.Join(root, "a.tsp")
	if err := os.WriteFile(path, []byte(src), 0600); err != nil {
		t.Fatal(err)
	}
	var in, out bytes.Buffer
	send := func(id int, method string, p object) {
		m := object{"jsonrpc": "2.0", "method": method, "params": p}
		if id != 0 {
			m["id"] = id
		}
		b, err := json.Marshal(m)
		if err != nil {
			t.Fatal(err)
		}
		fmt.Fprintf(&in, "Content-Length: %d\r\n\r\n%s", len(b), b)
	}
	doc := object{"uri": uri(path)}
	send(1, "initialize", object{"rootUri": uri(root), "capabilities": object{"workspace": object{"workspaceEdit": object{"resourceOperations": []string{"create"}}}}})
	send(0, "initialized", object{})
	send(2, "textDocument/hover", object{"textDocument": doc, "position": syntax.Position{Line: 1, Character: 5}})
	send(3, "textDocument/inlayHint", object{"textDocument": doc, "range": syntax.Range{Start: syntax.Position{Line: 2}, End: syntax.Position{Line: 200}}})
	at := syntax.Position{Line: 1, Character: 32}
	send(4, "textDocument/codeAction", object{"textDocument": doc, "range": syntax.Range{Start: at, End: syntax.Position{Line: 200}}})
	send(0, "exit", object{})
	if err := Run(&in, &out); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`"inlayHintProvider":true`, `"severity":4`, "add an arm for B?", `"label":"x:","kind":2`, "let b: B", "convert(b)", "hints.notSources = [B]", `"kind":"create"`, "Input: A"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("missing %q in %s", want, out.String())
		}
	}
}

func TestSourceActionsApply(t *testing.T) {
	root := t.TempDir()
	src := "record Order; record Fax; function adapt(f:Fax):Order; flow intake(input:Order) { input |> switch { let o:Order => o } }"
	path := filepath.Join(root, "orders.tsp")
	scope := filepath.Join(root, "scope.tsp")
	for file, text := range map[string]string{path: src, scope: "settings { hints.notSources = [Audit]; }"} {
		if err := os.WriteFile(file, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	var out bytes.Buffer
	s := session{out: &out}
	if _, err := s.handle("initialize", params{RootPath: root}); err != nil {
		t.Fatal(err)
	}
	f := s.w.Files[path]
	if len(f.Sources) != 1 {
		t.Fatal(f.Sources)
	}
	actions := s.sourceActions(f, f.Sources[0].Diagnostic.Range)
	if len(actions) != 2 {
		t.Fatal(actions)
	}
	for i, file := range []string{path, scope} {
		current := s.w.Files[file]
		text := current.Doc.Text
		changes := actions[i]["edit"].(object)["changes"].(object)[uri(file)].([]object)
		for _, edit := range changes {
			r := edit["range"].(syntax.Range)
			start, end := current.Doc.Offset(r.Start), current.Doc.Offset(r.End)
			text = text[:start] + edit["newText"].(string) + text[end:]
		}
		s.w.Set(file, text)
		s.w.Rebuild()
		if len(s.w.Files[file].Diagnostics) != 0 || len(s.w.Files[path].Sources) != 0 {
			t.Fatalf("invalid edit %s: %+v", text, s.w.Files[file].Diagnostics)
		}
		if i == 0 {
			s.w.Set(path, src)
			s.w.Rebuild()
		}
	}
}

func TestIgnoreSourceAvailability(t *testing.T) {
	root := t.TempDir()
	src := "record Order; record Fax; function adapt(f:Fax):Order; flow intake(input) { input |> switch { let o:Order => o } }"
	for _, tc := range []struct {
		name, settings  string
		outside, create bool
		actions         int
	}{
		{"unsupported create", "", false, false, 1},
		{"supported create", "", false, true, 2},
		{"outside workspace", "", true, true, 1},
		{"malformed exclusion", "settings { hints.notSources = false; }", false, true, 1},
		{"second settings block", "settings { hints.sources = true; } settings { hints.notSources = [Old]; }", false, false, 2},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var out bytes.Buffer
			s := session{out: &out}
			init := params{RootPath: root}
			if tc.create {
				init.Capabilities.Workspace.WorkspaceEdit.ResourceOperations = []string{"create"}
			}
			if _, err := s.handle("initialize", init); err != nil {
				t.Fatal(err)
			}
			dir := root
			if tc.outside {
				dir = t.TempDir()
			}
			docPath := filepath.Join(dir, "orders.tsp")
			scope := filepath.Join(dir, "scope.tsp")
			if tc.settings != "" {
				s.w.Set(scope, tc.settings)
			}
			p := params{}
			p.TextDocument.URI, p.TextDocument.Text = uri(docPath), src
			if _, err := s.handle("textDocument/didOpen", p); err != nil {
				t.Fatal(err)
			}
			actions := s.sourceActions(s.w.Files[docPath], syntax.Range{End: syntax.Position{Line: 99}})
			if len(actions) != tc.actions {
				t.Fatal(actions)
			}
			if tc.name == "second settings block" {
				edit := actions[1]["edit"].(object)["changes"].(object)[uri(scope)].([]object)[0]
				pos := s.w.Files[scope].Doc.Offset(edit["range"].(syntax.Range).Start)
				got := tc.settings[:pos] + edit["newText"].(string) + tc.settings[pos:]
				if !strings.Contains(got, "[Fax, Old]") || strings.Count(got, "hints.notSources") != 1 {
					t.Fatal(got)
				}
			}
		})
	}
}
