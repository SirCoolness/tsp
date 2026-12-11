package index

import "github.com/SirCoolness/tsp/internal/syntax"

type InlayHint struct {
	Position     syntax.Position `json:"position"`
	Label        string          `json:"label"`
	Kind         int             `json:"kind"`
	PaddingRight bool            `json:"paddingRight"`
}

func (w *Workspace) InlayHints(f *File, span syntax.Range) []InlayHint {
	hints := []InlayHint{}
	start, end := f.Doc.ClampedOffset(span.Start), f.Doc.ClampedOffset(span.End)
	f.Root.Walk(func(n *Node) {
		if n.Kind != "call" || n.End < start || n.Start > end {
			return
		}
		args := arguments(n.First("arguments"))
		if len(args) < 2 {
			return
		}
		target := n.Child("function")
		if target != nil && target.Kind == "specialize" {
			target = target.Children[0]
		}
		args = callArguments(n)
		ds := f.Bindings[typeNameNode(target)]
		if len(ds) != 1 || w.callScore(f, ds[0], args) < 100 {
			return
		}
		matches, _ := matchArguments(ds[0], args)
		for _, m := range matches {
			arg := m.value
			if arg.Parent != n.First("arguments") || arg.Start < start || arg.Start >= end {
				continue
			}
			name := val(m.param.Child("name"))
			if name == "" || arg.Kind == "identifier" && arg.Text == name || arg.Kind == "member" && val(arg.Child("name")) == name {
				continue
			}
			hints = append(hints, InlayHint{f.Doc.Pos(arg.Start), name + ":", 2, true})
		}
	})
	return hints
}
