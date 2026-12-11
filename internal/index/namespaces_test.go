package index

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestRelativeNamespaces(t *testing.T) {
	w := project(t, map[string]string{"shop/items.tsp": `namespace .Admin;
record Report(id: int);
namespace .Internal { function read(x: ..Report): int { x.id } }
namespace ..Shared { record Banner(text: str); }`,
		"other/view.tsp": `namespace shop.Admin;
import { Banner } from ..Shared;
let x: .Report = .Report(1);
let y: ..Shared.Banner = ..Shared.Banner("ok");
let z: shop.Admin.Report = shop.Admin.Report(2);
let hidden = read(x);`})
	f := w.Files[filepath.Join(w.Root, "other", "view.tsp")]
	for _, n := range f.IDs {
		if n.Text == "Report" || n.Text == "Banner" {
			if len(f.Bindings[n]) != 1 {
				t.Errorf("%s unresolved at %v", n.Text, f.Doc.Pos(n.Start))
			}
		}
	}
	for _, f := range w.Files {
		for _, d := range f.Diagnostics {
			if !strings.Contains(d.Message, "name read") {
				t.Error(f.RelativePath, d)
			}
		}
	}
}
func TestNearScopeAndOverloadSet(t *testing.T) {
	w := project(t, map[string]string{"scope.tsp": "alias Theme = str;", "base.tsp": "let rootValue = 2;",
		"ui/types.tsp": "record Theme(value: int); function show(v: str): str { v }",
		"ui/view.tsp":  "function show(v: int): str { ??? } let a: Theme = ???; let n = show(1); let s = show(\"ok\"); let tied = show(unknown); let hidden = rootValue;"})
	f := w.Files[filepath.Join(w.Root, "ui", "view.tsp")]
	for _, n := range f.IDs {
		ds := f.Bindings[n]
		if n.Text == "Theme" && (len(ds) != 1 || ds[0].Kind != "record") {
			t.Error("wrong Theme")
		}
		if n.Text == "show" && n.Parent.Kind == "call" && strings.Contains(n.Parent.Text, "\"") && (len(ds) != 1 || ds[0].File == f) {
			t.Error("overload missed")
		}
		if n.Text == "rootValue" && len(ds) != 1 {
			t.Error("missing root declaration")
		}
	}
	var messages string
	for _, d := range f.Diagnostics {
		messages += d.Message
	}
	if !strings.Contains(messages, "ambiguous") {
		t.Fatal(messages)
	}
}
func TestEnumRelativeClash(t *testing.T) {
	w := project(t, map[string]string{"ui/colors.tsp": "enum Color { Red } let Red = 1; let shade: Color = .Red; let number = .Red;"})
	f := w.Files[filepath.Join(w.Root, "ui", "colors.tsp")]
	if len(f.Diagnostics) != 0 {
		t.Fatal(f.Diagnostics)
	}
}
func TestTemplateSpace(t *testing.T) {
	w := project(t, map[string]string{"x.txt.tspx": "<?-if (ok) { ?>x<? } ?>"})
	for _, f := range w.Files {
		for _, d := range f.Diagnostics {
			if strings.Contains(d.Message, "space") {
				return
			}
		}
	}
	t.Fatal("missing template spacing diagnostic")
}
func TestFileLevelSettings(t *testing.T) {
	w := project(t, map[string]string{
		"scope.tsp": "settings { namespaces.fileLevel = true; }", "ui/panel.tsp": "record Widget(id: int);", "ui/other.tsp": "namespace .Custom; record Button(id: int);", "ui/basic/scope.tsp": "settings { namespaces.fileLevel = false; }", "ui/basic/page.tsp": "record Page(id: int);", "src.tsp": "let w: ui.panel.Widget = ???; let b: ui.Custom.Button = ???; let p: ui.basic.Page = ???;"})
	for _, f := range w.Files {
		if len(f.Diagnostics) > 0 {
			t.Error(f.RelativePath, f.Diagnostics)
		}
	}
	for _, name := range []string{"ui.panel.Widget", "ui.Custom.Button", "ui.basic.Page"} {
		parts := strings.Split(name, ".")
		if got := qualified(w.ByName[parts[len(parts)-1]][0]); got != name {
			t.Errorf("got %s want %s", got, name)
		}
	}
}

func TestRelativeNameWhenExpectedRecord(t *testing.T) {
	w := project(t, map[string]string{"ui/p.tsp": "record R(Item: int); let Item=1; let r: R = .Item;"})
	f := w.Files[filepath.Join(w.Root, "ui", "p.tsp")]
	for _, n := range f.IDs {
		if n.Parent.Kind == "shorthand" {
			ds := f.Bindings[n]
			if len(ds) != 1 || ds[0].Kind != "let" {
				t.Fatal("relative name bound to record property")
			}
			return
		}
	}
	t.Fatal("missing shorthand")
}
