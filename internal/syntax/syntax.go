// Package syntax owns the native parser lifetime. Documents retain immutable Go nodes.
package syntax

import (
	tsp "github.com/SirCoolness/tsp/tree-sitter-tsp/src"
	tspx "github.com/SirCoolness/tsp/tree-sitter-tsp/tspx/src"
	sitter "github.com/tree-sitter/go-tree-sitter"
	"strings"
	"unicode/utf16"
)

type Position struct {
	Line      int `json:"line"`
	Character int `json:"character"`
}
type Range struct {
	Start Position `json:"start"`
	End   Position `json:"end"`
}
type Node struct {
	Kind, Field, Text string
	Start, End        int
	Parent            *Node
	Children          []*Node
}

func (n *Node) Child(field string) *Node {
	for _, c := range n.Children {
		if c.Field == field {
			return c
		}
	}
	return nil
}
func (n *Node) First(kind string) *Node {
	for _, c := range n.Children {
		if c.Kind == kind {
			return c
		}
	}
	return nil
}
func (n *Node) Walk(f func(*Node)) {
	f(n)
	for _, c := range n.Children {
		c.Walk(f)
	}
}

type Document struct {
	Text   string
	Root   *Node
	Errors []*Node
	lines  []int
}

func Parse(path, src string) *Document {
	d := &Document{Text: src, lines: []int{0}}
	for i, c := range src {
		if c == '\n' {
			d.lines = append(d.lines, i+1)
		}
	}
	lang := tsp.Language()
	if strings.HasSuffix(path, ".tspx") {
		lang = tspx.Language()
	}
	parser := sitter.NewParser()
	defer parser.Close()
	if err := parser.SetLanguage(sitter.NewLanguage(lang)); err != nil {
		panic(err)
	}
	tree := parser.Parse([]byte(src), nil)
	defer tree.Close()
	var copyNode func(*sitter.Node, *Node, string) *Node
	copyNode = func(t *sitter.Node, parent *Node, field string) *Node {
		n := &Node{Kind: t.Kind(), Start: int(t.StartByte()), End: int(t.EndByte()), Parent: parent, Field: field}
		n.Text = src[n.Start:n.End]
		if t.IsError() || t.IsMissing() || n.Kind == "missing_space_code" || (n.Kind == "identifier" && n.Start == n.End) {
			d.Errors = append(d.Errors, n)
		}
		for i := uint(0); i < t.ChildCount(); i++ {
			c := t.Child(i)
			n.Children = append(n.Children, copyNode(c, n, t.FieldNameForChild(uint32(i))))
		}
		return n
	}
	d.Root = copyNode(tree.RootNode(), nil, "")
	return d
}
func (d *Document) Pos(offset int) Position {
	lo, hi := 0, len(d.lines)
	for lo+1 < hi {
		mid := (lo + hi) / 2
		if d.lines[mid] <= offset {
			lo = mid
		} else {
			hi = mid
		}
	}
	units := 0
	for _, r := range d.Text[d.lines[lo]:offset] {
		units += utf16.RuneLen(r)
	}
	return Position{lo, units}
}
func (d *Document) Offset(p Position) int {
	if p.Line < 0 || p.Line >= len(d.lines) {
		return -1
	}
	start := d.lines[p.Line]
	units := 0
	for i, r := range d.Text[start:] {
		if units == p.Character {
			return start + i
		}
		if r == '\n' {
			return -1
		}
		units += utf16.RuneLen(r)
	}
	if units == p.Character {
		return len(d.Text)
	}
	return -1
}

// ClampedOffset maps a range endpoint onto the document. Editors may request
// a whole file with an end line beyond EOF or a column beyond its line.
func (d *Document) ClampedOffset(p Position) int {
	if p.Line < 0 {
		return 0
	}
	if p.Line >= len(d.lines) {
		return len(d.Text)
	}
	start := d.lines[p.Line]
	remaining := max(0, p.Character)
	for i, r := range d.Text[start:] {
		width := utf16.RuneLen(r)
		if remaining < width || r == '\n' {
			return start + i
		}
		remaining -= width
	}
	return len(d.Text)
}

func (d *Document) Range(n *Node) Range { return Range{d.Pos(n.Start), d.Pos(n.End)} }
