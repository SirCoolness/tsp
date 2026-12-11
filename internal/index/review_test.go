package index

import (
	"path/filepath"
	"strings"
	"testing"
)

func project(t *testing.T, src map[string]string) *Workspace {
	t.Helper()
	root := t.TempDir()
	w := &Workspace{Root: root, Files: map[string]*File{}}
	for path, text := range src {
		w.Set(filepath.Join(root, path), text)
	}
	w.Rebuild()
	return w
}
func TestUnknownReceivers(t *testing.T) {
	w := project(t, map[string]string{"a.tsp": "record R(x: int); function f(v: R, opaque: External, xs: list[int]) { opaque.foo; v.bad; xs.nope; } type C = callable; type AnyRecord = record;"})
	var warnings []string
	for _, f := range w.Files {
		for _, d := range f.Diagnostics {
			warnings = append(warnings, d.Message)
		}
	}
	got := strings.Join(warnings, ";")
	for _, bad := range []string{"name foo", "name callable", "name record"} {
		if strings.Contains(got, bad) {
			t.Errorf("spurious %s in %s", bad, got)
		}
	}
	for _, want := range []string{"name bad", "name nope", "name External"} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %s", want)
		}
	}
}
func TestDeclarationHover(t *testing.T) {
	w := project(t, map[string]string{"ui/scope.tsp": "alias Text = str;", "ui/actions.tsp": "@wrap(timed) function act(): int { 1 } class Box { @wrap(timed) view(): int { 2 } }", "ui/audit.tsp": "@around(act) function trace(): int { 1 }"})
	h := w.ByName["act"][0].Hover()
	for _, want := range []string{"@wrap(timed)\nfunction act", "ui/audit.tsp:1"} {
		if !strings.Contains(h, want) {
			t.Errorf("missing %s in %s", want, h)
		}
	}
	if h := w.ByName["view"][0].Hover(); !strings.Contains(h, "@wrap(timed)\nview") {
		t.Error(h)
	}
	if h := w.ByName["Text"][0].Hover(); !strings.Contains(h, "ui/scope.tsp") {
		t.Error(h)
	}
}
func TestCaretEnd(t *testing.T) {
	w := project(t, map[string]string{"a.tsp": "let item = 2;"})
	s := w.ByName["item"][0]
	if s.File.At(s.File.Doc.Pos(s.NameNode.End)) != s.NameNode {
		t.Error("caret lost at end of name")
	}
}
func TestCrossFileInitializer(t *testing.T) {
	w := project(t, map[string]string{"a.tsp": "record Box(id: int); let box = Box(1);", "b.tsp": "let key = box.id;"})
	f := w.Files[filepath.Join(w.Root, "b.tsp")]
	n := f.IDs[len(f.IDs)-1]
	if len(f.Bindings[n]) != 1 {
		t.Fatal("missing cross-file property")
	}
}
func TestKeywordBagAndNominalOverloads(t *testing.T) {
	for _, tc := range []struct{ name, decl, call, want string }{
		{"keywords", "function f(**opts: Settings): int { 1 } function f(x: str): int { 2 }", "f(extra = 1, level = 2)", "**opts"},
		{"positional", "function f(**opts: int): int { 1 } function f(n: int): int { 2 }", "f(1)", "n: int"},
		{"record", "record R(n: int); function f(r: R): int { 1 } function f<T>(x: T): int { 2 }", "f(false)", "x: T"},
		{"alias", "newtype Tick = int; alias Frame = Tick; function f(n: Frame): int { 1 } function f<T>(s: T): int { 2 }", "f(1)", "n: Frame"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := project(t, map[string]string{"a.tsp": tc.decl + " let v = " + tc.call + ";"})
			f := w.Files[filepath.Join(w.Root, "a.tsp")]
			for _, n := range f.IDs {
				if n.Text == "f" && n.Parent.Kind == "call" {
					ds := f.Bindings[n]
					if len(ds) != 1 || !strings.Contains(ds[0].Signature, tc.want) {
						t.Fatalf("overload result %v", ds)
					}
					return
				}
			}
			t.Fatal("missing call")
		})
	}
}
