package syntax

import (
	"io/fs"
	"os"
	"path/filepath"
	"testing"
)

func TestFixtures(t *testing.T) {
	for _, suite := range []string{"../../corpus", "../../examples", "../../testdata/corpus", "../../testdata/game"} {
		count, issues := 0, 0
		err := filepath.WalkDir(suite, func(p string, e fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if ext := filepath.Ext(p); ext != ".tsp" && ext != ".tspx" {
				return nil
			}
			b, err := os.ReadFile(p)
			if err != nil {
				return err
			}
			d := Parse(p, string(b))
			d.Code(p)
			count++
			t.Log(p)
			for _, n := range d.Errors {
				t.Errorf("%s:%v %s", p, d.Pos(n.Start), n.Kind)
				issues++
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
		if count == 0 {
			t.Fatal("empty fixture directory")
		}
		t.Logf("%s: %d files, %d ERROR/MISSING nodes", suite, count, issues)
	}
}
func TestInvalid(t *testing.T) {
	for _, s := range []string{"function broken( {", "let x = ;", "var x = 1;", "read(let x);", "record { id: int; }"} {
		if len(Parse("bad.tsp", s).Errors) == 0 {
			t.Errorf("accepted %q", s)
		}
	}
}

func TestOrelseJumps(t *testing.T) {
	for _, jump := range []string{"return", "return 1", "break", "continue"} {
		if errs := Parse("jump.tsp", "function f(){ let x=maybe orelse "+jump+"; }").Errors; len(errs) > 0 {
			t.Errorf("%s: %v", jump, errs)
		}
	}
}

func TestRefAsArgumentName(t *testing.T) {
	for _, arg := range []string{"ref.current", "ref - 1", "ref[0]", "ref(1)", "ref*2", "ref is x", "ref[0].x", "ref().x", "ref(1)[0]"} {
		d := Parse("r.tsp", "g("+arg+");")
		if len(d.Errors) != 0 {
			t.Error(arg, d.Errors)
		}
		d.Root.Walk(func(n *Node) {
			if n.Kind == "ref_argument" {
				t.Error(arg, "parsed as ref argument")
			}
		})
	}
}

func TestTemplateJSX(t *testing.T) {
	src := "${ top |> map(p =>\n<li class={if (p.isFriend) { \"friend\" }}><span>{p.name}</span></li>) }\n<? let badge =\n<span>{title}</span>; ?>"
	d := Parse("list.html.tspx", src)
	root := d.Code("list.html.tspx")
	for _, tree := range []*Node{d.Root, root} {
		count := 0
		tree.Walk(func(n *Node) {
			if n.Kind == "jsx_element" {
				count++
			}
		})
		if count != 3 {
			t.Errorf("parsed %d JSX elements, want 3", count)
		}
	}
	if len(d.Errors) != 0 {
		t.Error("JSX syntax errors", len(d.Errors))
	}
}

func TestTemplateJSXStatements(t *testing.T) {
	src := `<? for p in top {
    <li class={if (p.isFriend) { "friend" }}>
        <span>{p.name}</span> <b>{p.score}</b>
    </li>
    <hr/>
} ?>`
	d := Parse("list.html.tspx", src)
	count := 0
	d.Root.Walk(func(n *Node) {
		if n.Kind == "print_statement" {
			count++
		}
	})
	d.Code("list.html.tspx")
	if count != 2 || len(d.Errors) != 0 {
		t.Fatalf("%d print statements, %d errors", count, len(d.Errors))
	}
}

func TestClampedRangeOffset(t *testing.T) {
	d := Parse("a.tsp", "a🙂b\nx")
	for _, tc := range []struct {
		p      Position
		offset int
	}{
		{Position{-1, 4}, 0}, {Position{1, -1}, 7}, {Position{0, 3}, 5}, {Position{0, 100}, 6}, {Position{40, 0}, 8},
	} {
		if got := d.ClampedOffset(tc.p); got != tc.offset {
			t.Errorf("%v: got %d, want %d", tc.p, got, tc.offset)
		}
	}
}
