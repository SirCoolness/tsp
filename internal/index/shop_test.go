package index

import (
	"path/filepath"
	"testing"
)

func TestShopFlowInferenceTerminates(t *testing.T) {
	w, err := Load(filepath.Join("..", "..", "examples", "pipelines", "shop"))
	if err != nil {
		t.Fatal(err)
	}
	if len(w.ByName["intake"]) == 0 {
		t.Fatal("shop flow missing")
	}
	for _, f := range w.Files {
		f.Root.Walk(func(n *Node) {
			if isPipe(n) {
				w.pipeDescription(f, n)
			}
		})
	}
}

func TestShopBranchResults(t *testing.T) {
	root := filepath.Join("..", "..", "examples")
	w, err := Load(root)
	if err != nil {
		t.Fatal(err)
	}
	f := w.Files[filepath.Join(root, "pipelines", "shop", "shop.tsp")]
	names := map[string]string{"checked": "!Checked", "paid": "!Paid"}
	for _, n := range f.IDs {
		if want, ok := names[n.Text]; ok && n.Field == "left" && val(n.Parent.Child("operator")) == "=" {
			if got := w.typeOf(f, n, 0); got != want {
				t.Errorf("%s: %s, want %s", n.Text, got, want)
			}
			delete(names, n.Text)
		}
	}
	if len(names) != 0 {
		t.Fatal(names)
	}
	count := 0
	for _, n := range f.IDs {
		if n.Parent.Kind == "shorthand" {
			ds := f.Bindings[n]
			if len(ds) != 1 || ds[0].Owner == nil || ds[0].Owner.Name != "PaidBy" {
				t.Errorf("unresolved PaidBy member %s", n.Text)
			}
			count++
		}
	}
	if count != 4 {
		t.Fatal(count)
	}
}
