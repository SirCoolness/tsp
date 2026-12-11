package index

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestRoundThreePaths(t *testing.T) {
	w := project(t, map[string]string{
		"scope.tsp":                "settings { namespaces.fileLevel=true; }",
		"lib.tsp":                  "namespace Data; let mark=1;",
		"local.tsp":                "namespace App.Data; let mark=2;",
		"root.tsp":                 "namespace App; let root=3;",
		"physical/scope.tsp":       "alias Local=str;",
		"physical/view.tsp":        "namespace App.Pages.Detail; let a=Data.mark; let b=global.Data.mark; let c=...root; let d:Local=a;",
		"physical/tool.tsp":        "namespace .Tools; let x=1;",
		"physical/banner.txt.tspx": "hello",
	})
	f := w.Files[filepath.Join(w.Root, "physical/view.tsp")]
	if len(f.Diagnostics) > 0 {
		t.Error(f.Diagnostics)
	}
	var files []string
	for _, n := range f.IDs {
		if n.Text == "mark" {
			for _, d := range f.Bindings[n] {
				files = append(files, d.File.RelativePath)
			}
		}
	}
	if strings.Join(files, ",") != "local.tsp,lib.tsp" {
		t.Error(files)
	}
	for file, want := range map[string]string{"physical/tool.tsp": "physical.Tools", "physical/banner.txt.tspx": "physical"} {
		if got := w.Files[filepath.Join(w.Root, file)].Namespace; got != want {
			t.Errorf("%s: %s", file, got)
		}
	}
}

func TestRoundThreeRules(t *testing.T) {
	for _, tc := range []struct {
		name, src, code string
		count           int
	}{
		{"enum", "enum Shade { Red } let Red=1; let x:Shade=.Red; let y=.Red;", "", 0},
		{"reserved", "function f(x:json){x.return(); x.if;}", "syntax", 0},
		{"type test", "struct Box { n:int; } function f(x:Box,t:type){t is Box; x is Box; typeof x is Box; x is let p:Box;}", "type-comparison", 1},
		{"ref", "struct Box { n:int; } function bump(ref x:Box){x.n=2;} function copyIt(x:Box){x.n=1;} let v=Box(); bump(ref v); bump(x = ref v); bump(v); copyIt(ref v);", "ref", 2},
		{"inline", "type Props={tone:.Info | .Warn};", "unresolved", 0},
		{"none", "none Fine; namespace .A {none Okay;} function f(){none Bad;} class C {none AlsoBad;} comptime for T in [C] {none Generated;}", "none-scope", 2},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := project(t, map[string]string{"m.tsp": tc.src})
			f := w.Files[filepath.Join(w.Root, "m.tsp")]
			count := 0
			for _, d := range f.Diagnostics {
				if d.Code == tc.code {
					count++
				} else {
					t.Error(d)
				}
			}
			if count != tc.count {
				t.Errorf("got %d %s diagnostics, want %d", count, tc.code, tc.count)
			}
			if tc.name == "ref" {
				if strings.Contains(w.ByName["copyIt"][0].Hover(), "changes x") || !strings.Contains(w.ByName["bump"][0].Hover(), "changes x") {
					t.Error("wrong mutation hover")
				}
			}
			if tc.name == "enum" {
				for _, n := range f.IDs {
					if n.Parent.Kind == "shorthand" {
						want := "let"
						if n.Start < strings.Index(tc.src, "let y") {
							want = "enum_member"
						}
						ds := f.Bindings[n]
						if len(ds) != 1 || ds[0].Kind != want {
							t.Error(n.Text, ds)
						}
					}
				}
			}
		})
	}
}

func TestSnakeCaseBoundaries(t *testing.T) {
	w := project(t, map[string]string{"scope.tsp": "settings {templates.naming=.snakeCase;}", "photoGrid.md.tspx": "hello"})
	if len(w.ByName["photo_grid"]) != 1 {
		t.Fatal("missing photo_grid")
	}
}

func TestContextualEnumUses(t *testing.T) {
	w := project(t, map[string]string{
		"defs.tsp": `namespace Theme; enum Shade { enum Tone { Light } }
            function paint(shade:Shade) {}
            function badge(props:{ tone:.Info | .Warn }){props.tone == .Info;}`,
		"ui.tsp": `namespace UI; namespace .Tone {let Light=2;}
            let shade:global.Theme.Shade=.Tone.Light;
            let number=.Tone.Light;
            global.Theme.paint(.Tone.Light);
            global.Theme.badge({tone=.Warn});`,
	})
	for _, f := range w.Files {
		if len(f.Diagnostics) != 0 {
			t.Error(f.RelativePath, f.Diagnostics)
		}
		for _, n := range f.IDs {
			if n.Text != "Light" && n.Text != "Info" && n.Text != "Warn" {
				continue
			}
			ds := f.Bindings[n]
			if len(ds) != 1 {
				t.Error(n.Text, ds)
				continue
			}
			if n.Text == "Light" && n.Parent.Kind == "member" {
				want := "enum_member"
				if strings.Contains(n.Parent.Parent.Text, "number=") {
					want = "let"
				}
				if ds[0].Kind != want {
					t.Errorf("%s chose %s, want %s", n.Parent.Parent.Text, ds[0].Kind, want)
				}
			}
			if (n.Text == "Info" || n.Text == "Warn") && ds[0].Kind != "inline enum member" {
				t.Error(ds[0].Kind)
			}
		}
	}
}
