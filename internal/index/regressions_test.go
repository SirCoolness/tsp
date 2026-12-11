package index

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestScopeReview(t *testing.T) {
	for _, tc := range []struct {
		name, src string
		files     map[string]string
		path      string
		errors    string
	}{
		{"bound receiver", "record Shop(config: int); function f(shop: Shop){ shop.config }", map[string]string{"shop/config.tsp": "let config=1;"}, "main.tsp", ""},
		{"template namespace", "let x=invoiceEmail();", map[string]string{"scope.tsp": "settings { namespaces.fileLevel=true; }", "mail/invoice-email.md.tspx": "hello"}, "mail/main.tsp", ""},
		{"block aliases", "alias Item=str; import { Icon } from art; namespace .X { function f(a:Item,b:Icon,c:Theme) {} }", map[string]string{"art/a.tsp": "record Icon();", "ui/scope.tsp": "alias Theme=str;", "ui/model.tsp": "record Theme();"}, "ui/main.tsp", ""},
		{"constructor keys", "class Panel(seed:int) { constructor { return { initial=seed, count=seed }; } count:int; total:int=initial; }", nil, "main.tsp", ""},
		{"promoted fields", "class Panel(seed:int, protected value:int) { total:int=seed; } function f(p:Panel){p.value; p.seed;}", nil, "main.tsp", "unresolved name seed"},
		{"root parent", "let Card=1; let c=..Card;", nil, "main.tsp", "unresolved name Card"},
		{"permutations", `@swizzle("rg") struct Pixel {r:int;g:int;} function f(p:Pixel){p.gr; p.rr;}`, nil, "main.tsp", "unresolved name rr"},
		{"metatype", "function inspect(t:type) {}", nil, "main.tsp", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			files := tc.files
			if files == nil {
				files = map[string]string{}
			}
			files[tc.path] = tc.src
			w := project(t, files)
			f := w.Files[filepath.Join(w.Root, tc.path)]
			var msgs []string
			for _, d := range f.Diagnostics {
				msgs = append(msgs, d.Message)
			}
			if strings.Join(msgs, ",") != tc.errors {
				t.Errorf("diagnostics %v, want %q", msgs, tc.errors)
			}
			for _, n := range f.IDs {
				ds := f.Bindings[n]
				if n.Parent.Kind == "member" && n.Text == "config" && (len(ds) != 1 || ds[0].Kind != "property") {
					t.Error("config resolved outside receiver")
				}
				if n.Text == "Theme" && (len(ds) != 1 || ds[0].Kind != "record") {
					t.Error("scope alias shadowed namespace declaration")
				}
				if n.Text == "count" && (len(ds) != 1 || ds[0].Kind != "property") {
					t.Error("returned key should target declared field")
				}
			}
		})
	}
}

func TestPayloadTypes(t *testing.T) {
	w := project(t, map[string]string{"m.tsp": `enum Payment { Card(code:int,last:str) } none Hidden(by:str);
    function f(pay: Payment){ if (pay is Payment.Card(_, let s)){s;} if (pay is None.Hidden(let who)){who;} if (pay is Other(let x)){x;} }`})
	f := w.Files[filepath.Join(w.Root, "m.tsp")]
	for _, n := range f.IDs {
		if want, ok := map[string]string{"s": "str", "who": "str", "x": ""}[n.Text]; ok && n.Parent.Kind == "block" {
			if got := w.typeOf(f, n, 0); got != want {
				t.Errorf("%s: got %s, want %s", n.Text, got, want)
			}
		}
	}
}

func TestMutationReceivers(t *testing.T) {
	w := project(t, map[string]string{"m.tsp": `class Box { lines:list[int]; } record Item { add() {} }
    function f(counts:dict[str,int],o:Box,r:Item){counts["a"]=1; o.lines[0]=1; r.add();}`})
	h := w.ByName["f"][0].Hover()
	if !strings.Contains(h, "changes counts") || !strings.Contains(h, "changes o") || strings.Contains(h, "changes r") {
		t.Error(h)
	}
}

func TestHoleBoundaries(t *testing.T) {
	w := project(t, map[string]string{"h.tsp": `function f():int { 3 |> ???; 2 in ???; let g=x=>{ return ???; }; if (???) { log(1); } 1 }`})
	f := w.Files[filepath.Join(w.Root, "h.tsp")]
	if len(f.Holes) != 4 {
		t.Fatal(f.Holes)
	}
	for i, want := range []string{"hole", "hole", "hole", "hole : bool"} {
		if f.Holes[i].Message != want {
			t.Error(i, f.Holes[i].Message)
		}
	}
}
