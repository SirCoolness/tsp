package index

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestReviewDiagnostics(t *testing.T) {
	for _, tc := range []struct {
		name, src  string
		unresolved []string
	}{
		{"called shorthand", `enum E { A(x:int), enum G { P(b:bool) } } function take(e:E){} take(.A(1)); let e:E=.G.P(true); function g():E{return .A(1);}`, nil},
		{"named record field", `enum Theme { Dark } record Prefs { theme:Theme; } let p=Prefs(theme=.Dark);`, nil},
		{"generic type comparison", `function test<T>(){T is int;}`, nil},
		{"namespace members", `namespace Data {let ok=1;} let x=global.nope; let y=Data.missing;`, []string{"nope", "missing"}},
		{"enum claims path", `enum Theme { Light } namespace .Presets {let current=1;} let bad:Theme=.Presets.current;`, []string{"Presets"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := project(t, map[string]string{"m.tsp": tc.src})
			f := w.Files[filepath.Join(w.Root, "m.tsp")]
			var got []string
			for _, d := range f.Diagnostics {
				got = append(got, strings.TrimPrefix(d.Message, "unresolved name "))
			}
			if strings.Join(got, ",") != strings.Join(tc.unresolved, ",") {
				t.Errorf("%v, want %v", got, tc.unresolved)
			}
			if tc.name == "enum claims path" {
				for _, n := range f.IDs {
					if n.Parent.Kind == "member" && n.Text == "current" && len(f.Bindings[n]) != 0 {
						t.Error("bound enum access to namespace")
					}
				}
			}
		})
	}
}
func TestReviewTypeOwners(t *testing.T) {
	w := project(t, map[string]string{"m.tsp": `namespace App; namespace .Theme {struct Point {x:int;} } function f(p:Theme.Point){p.x=1;} function use(cb:(int)=>Theme.Point){cb;}`})
	if strings.Contains(w.ByName["f"][0].Hover(), "changes p") {
		t.Error("struct passed by value")
	}
	f := w.Files[filepath.Join(w.Root, "m.tsp")]
	for _, n := range f.IDs {
		if n.Text == "cb" && n.Parent.Kind == "block" && !strings.Contains(w.typeOf(f, n, 0), "=>") {
			t.Error("function type became return type")
		}
	}
}
func TestReviewNamespaceWalk(t *testing.T) {
	w := project(t, map[string]string{"m.tsp": `let Data=1; namespace App {namespace .Data {let x=2;} record Box(x:int); let a=Data.x; function g(Data:Box){Data.x} }`})
	f := w.Files[filepath.Join(w.Root, "m.tsp")]
	var got []string
	for _, n := range f.IDs {
		if n.Text == "x" && n.Parent.Kind == "member" {
			ds := f.Bindings[n]
			if len(ds) == 1 {
				got = append(got, ds[0].Kind)
			}
		}
	}
	if strings.Join(got, ",") != "let,property" {
		t.Fatal(got)
	}
}
func TestImportOrder(t *testing.T) {
	for _, decl := range []string{"a.tsp", "z.tsp"} {
		w := project(t, map[string]string{decl: `namespace App; let Data=2; namespace .Data {let item=1;}`, "m.tsp": `namespace App; import {item} from Data; let x=item;`})
		f := w.Files[filepath.Join(w.Root, "m.tsp")]
		n := f.IDs[len(f.IDs)-1]
		if len(f.Bindings[n]) > 0 {
			t.Errorf("%s: bound through shadowed namespace", decl)
		}
	}
}

func TestFinalRulings(t *testing.T) {
	for _, tc := range []struct {
		name, src, code, msg string
		count                int
	}{
		{"global bindings", "let global=1; function use(global:int){} record Box(global:int); type Shape={global:int};", "reserved-global", "global is reserved for the root namespace", 4},
		{"spread", "function use(xs:list[int],opts:dict){ let ys=[*xs,1]; use(*xs,**opts); let fields={**opts,x:1}; let wrong=[...xs]; }", "spread", "spread is written *xs", 1},
		{"enum group", "enum E {enum G {A}} function has(e:E){e is E.G; e is not E.G;}", "", "", 0},
		{"expected enum", "enum Shade {Red} function colors():list[Shade]{return [.Red];} let one:?Shade=.Red; let two:Shade | None=.Red; let a=Shade.Red; a == .Red;", "", "", 0},
		{"inline enum", "function badge(level:.Info | .Warn):.Ok | .Fail { level is .Warn; return .Ok; } badge(.Info); badge(.Warn) is .Ok; let result=badge(.Info); result is .Fail; type Tone=.Soft | .Loud; let t:Tone=.Soft;", "", "", 0},
		{"comptime reasons", "namespace .N { comptime function make(){if(true){none A;}} @attribute comptime function gen(){none B;} comptime {none C;} } let a=None.A; let b=None.B; let c=None.C; function runtime(){comptime {none D;}}", "none-scope", "none must be declared at file or namespace level", 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := project(t, map[string]string{"m.tsp": tc.src})
			f := w.Files[filepath.Join(w.Root, "m.tsp")]
			if tc.name == "inline enum" {
				for _, n := range f.IDs {
					if n.Parent.Kind == "shorthand" {
						ds := f.Bindings[n]
						if len(ds) != 1 || ds[0].Kind != "inline enum member" {
							t.Errorf("%s is not bound to its inline enum", n.Text)
						}
					}
				}
			}
			if len(f.Diagnostics) != tc.count {
				t.Errorf("got %v, want %d diagnostics", f.Diagnostics, tc.count)
			}
			for _, d := range f.Diagnostics {
				if d.Code != tc.code || d.Message != tc.msg || d.Severity != 1 {
					t.Error(d)
				}
			}
		})
	}
}
func TestFolderAliasLocality(t *testing.T) {
	w := project(t, map[string]string{"m.tsp": "record Theme(id:int); namespace ui.Theme { let id=1; }", "ui/scope.tsp": "alias Theme=Box; record Box {static const id=2;}", "ui/page.tsp": "let id=Theme.id;"})
	f := w.Files[filepath.Join(w.Root, "ui/page.tsp")]
	for _, n := range f.IDs {
		if n.Text == "Theme" {
			ds := f.Bindings[n]
			if len(ds) != 1 || ds[0].Kind != "alias" {
				t.Fatal("folder alias lost to namespace", ds)
			}
		}
	}
}

func TestPipeStagesAndPatterns(t *testing.T) {
	w := project(t, map[string]string{"pipe.tsp": `enum Shade { Red, Blue }
function selected(s:Shade):bool { s is .Red | .Blue }
function choose(s:Shade):int {switch s {.Red | .Blue => 1}}
function parse(s:str):!int {???}
function keep(s:str):!bool {???}
function takeList(xs:list[int]) {}
function paint(xs:list[str], grid:list[list[int]]) {
  let flat:list[int]=grid |> flatten;
  let parsed=xs |> map(parse) |> list;
  let kept=xs |> filter(keep) |> list;
  takeList(grid |> flatten);
  let counted=xs |> map(parse) |> count;
  let both=xs |> (first: count |> str, count,);
  let inFlow=flow { n=xs |> count; n };
}`})
	f := w.Files[filepath.Join(w.Root, "pipe.tsp")]
	if len(f.Diagnostics) > 0 {
		t.Error(f.Diagnostics)
	}
	if got := w.PipeHover(f, strings.LastIndex(f.Doc.Text, "flatten")); !strings.Contains(got, "list[int]") || !strings.Contains(got, "one level") {
		t.Errorf("flatten hover: %s", got)
	}
	for name, want := range map[string]string{"flat": "list[int]", "parsed": "!list[int]", "kept": "!list[str]", "counted": "!int"} {
		s := w.ByName[name][0]
		value := s.Decl.First("binary")
		if value == nil {
			t.Errorf("missing pipe for %s", name)
			continue
		}
		if got := w.typeOf(f, value, 0); got != want {
			t.Errorf("%s result %q want %q", name, got, want)
		}
		if got := w.Hover(s); !strings.Contains(got, want) {
			t.Errorf("missing pipe type on hover: %s", got)
		}
	}
}

func TestFoldParameters(t *testing.T) {
	w := project(t, map[string]string{"fold.tsp": "record Frame(taken:date); function months(frames:stream<Frame>) {frames |> fold({}, (acc,p) => acc.get(p.taken.isoformat(),0))}"})
	for _, f := range w.Files {
		if len(f.Diagnostics) != 0 {
			t.Fatal(f.Diagnostics)
		}
	}
}

func TestGeneratedFieldHover(t *testing.T) {
	w := project(t, map[string]string{"tile.tsp": "record Tile(); comptime for T in [Tile] { @name(`${T.name}View`) class _ { /** Source. */ source:T; size:int; } }"})
	g := w.ByName["TileView"][0]
	if h := g.Hover(); !strings.Contains(h, "\n    /** Source. */\n    source:Tile;\n    size:int;\n}") {
		t.Fatal(h)
	}
}
