package index

import (
	"path/filepath"
	"testing"
)

func TestScopes(t *testing.T) {
	root := t.TempDir()
	w := &Workspace{Root: root, Files: map[string]*File{}}
	for p, s := range map[string]string{"a/model.tsp": "record M(x: int);", "b/model.tsp": "record M(x: str);", "scope.tsp": "import { M } from a;", "sub/scope.tsp": "import { M } from b;", "sub/inner/use.tsp": "let x: M = ???;", "sibling/use.tsp": "let x: M = ???;"} {
		w.Set(filepath.Join(root, p), s)
	}
	w.Rebuild()
	for p, want := range map[string]string{"sub/inner/use.tsp": "b", "sibling/use.tsp": "a"} {
		f := w.Files[filepath.Join(root, p)]
		for _, n := range f.IDs {
			if n.Text == "M" {
				ds := f.Bindings[n]
				if len(ds) != 1 || ds[0].File.Namespace != want {
					t.Errorf("%s expected %s.M, got %v", p, want, ds)
				}
			}
		}
	}
}

func TestMembersAndLabels(t *testing.T) {
	root := t.TempDir()
	p := filepath.Join(root, "use.tsp")
	w := &Workspace{Root: root, Files: map[string]*File{}}
	w.Set(p, `enum Event { enum Music { Sent } }
record Row(id: int);
function f(row: Row): Event { retry: { goto retry; } let e: Event = .Music.Sent; row.id; e }
flow wire(row: Row): int { fetched = row.id; fetched }`)
	w.Set(filepath.Join(root, "other", "rows.tsp"), "record Row(id: str);")
	w.Rebuild()
	f := w.Files[p]
	if len(f.Diagnostics) != 0 {
		t.Fatal(f.Diagnostics)
	}
	for _, n := range f.IDs {
		switch n.Text {
		case "id", "Sent", "retry", "fetched":
			ds := f.Bindings[n]
			if len(ds) != 1 || ds[0].File != f {
				t.Errorf("%s at %v bound to %v", n.Text, f.Doc.Pos(n.Start), ds)
			}
		}
	}
}
func TestIncompleteEdits(t *testing.T) {
	root := t.TempDir()
	w := &Workspace{Root: root, Files: map[string]*File{}}
	p := filepath.Join(root, "edit.tsp")
	s := "alias A = models.B; record Row(value: A); function f(x: Row): A { let y = x.value; y }"
	for i := 0; i < len(s); i++ {
		w.Set(p, s[:i])
		w.Rebuild()
	}
}

func TestOverloadFallbackAndAliases(t *testing.T) {
	root := t.TempDir()
	w := &Workspace{Root: root, Files: map[string]*File{}}
	w.Set(filepath.Join(root, "models", "item.tsp"), "record Item(id: int);")
	w.Set(filepath.Join(root, "scope.tsp"), "alias Thing = models.Item;")
	p := filepath.Join(root, "sub", "use.tsp")
	w.Set(p, `function choose(n: int): str => "";
function choose(s: str): str => "";
function use(v: Thing, n: int) { v.id; choose(n); choose(unknown); }`)
	w.Rebuild()
	f := w.Files[p]
	calls := 0
	for _, n := range f.IDs {
		if n.Text == "id" && len(f.Bindings[n]) != 1 {
			t.Fatal("alias lost its member")
		}
		if n.Text == "choose" && n.Parent.Kind == "call" {
			calls++
			ds := f.Bindings[n]
			if calls == 1 && (len(ds) != 1 || ds[0].Decl.First("parameters").Text != "(n: int)") {
				t.Fatal("declared argument type lost")
			}
			if calls == 2 && len(ds) != 2 {
				t.Fatal("unknown argument discarded overloads")
			}
		}
	}
}

func TestKeywordOnlyOverload(t *testing.T) {
	root := t.TempDir()
	p := filepath.Join(root, "overload.tsp")
	w := &Workspace{Root: root, Files: map[string]*File{}}
	w.Set(p, `function fmt(n: int): str => "";
function fmt(n: float, *, places: u8 = 1): str => "";
let s = fmt(1.5, places = 2);`)
	w.Rebuild()
	f := w.Files[p]
	for _, n := range f.IDs {
		if n.Text == "fmt" && n.Parent.Kind == "call" {
			ds := f.Bindings[n]
			if len(ds) != 1 || ds[0].NameNode.Start < 20 {
				t.Fatalf("unexpected overload: %v", ds)
			}
		}
	}
}
