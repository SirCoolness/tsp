package syntax

import "strings"

// Code joins islands into a function so braces and lexical scopes cross output text.
// Each synthetic byte maps back to its insertion point in the original template.
func (d *Document) Code(path string) *Node {
	if !strings.HasSuffix(path, ".tspx") {
		return d.Root
	}
	var code strings.Builder
	offsets := []int{}
	write := func(s string, at int, source bool) {
		code.WriteString(s)
		for i := range []byte(s) {
			p := at
			if source {
				p += i
			}
			offsets = append(offsets, p)
		}
	}
	write("function ", 0, false)
	var params *Node
	for _, tag := range d.Root.Children {
		c := tag.First("code")
		if c != nil && tag.Start == 0 && strings.HasPrefix(strings.TrimSpace(c.Text), "template ") {
			start := strings.Index(c.Text, "template ") + len("template ")
			write(c.Text[start:], c.Start+start, true)
			params = c
			break
		}
		if c != nil && strings.HasPrefix(strings.TrimSpace(c.Text), "params ") {
			params = c
			start := strings.Index(c.Text, "params ") + 7
			write("__template(", 0, false)
			write(c.Text[start:], c.Start+start, true)
			break
		}
	}
	if params == nil {
		write("__template()", 0, false)
	} else if strings.HasPrefix(strings.TrimSpace(params.Text), "params ") {
		write(")", params.End, false)
	}
	write("{", 0, false)
	var writeItem func(*Node)
	// Copy TSP verbatim except where a block emits template output.
	var writeRegion func(*Node)
	writeRegion = func(n *Node) {
		at := n.Start
		var visit func(*Node)
		visit = func(child *Node) {
			switch child.Kind {
			case "template_gap":
				write(d.Text[at:child.Start], at, true)
				for _, item := range child.Children {
					writeItem(item)
				}
				at = child.End
			case "print_statement":
				for _, c := range child.Children {
					visit(c)
				}
				write(d.Text[at:child.End], at, true)
				write(";", child.End, false)
				at = child.End
			default:
				for _, c := range child.Children {
					visit(c)
				}
			}
		}
		visit(n)
		write(d.Text[at:n.End], at, true)
	}
	writeItem = func(item *Node) {
		if c := item.First("code"); item.Kind == "tag" && c != nil && c != params {
			writeRegion(c)
			s := strings.TrimSpace(c.Text)
			if !strings.HasSuffix(s, "{") && !strings.HasSuffix(s, "}") && !strings.HasSuffix(s, ";") {
				write(";", c.End, false)
			}
		}
		if e := item.First("expression"); item.Kind == "output" && e != nil {
			writeRegion(e)
			write(";", e.End, false)
		}
	}
	for _, item := range d.Root.Children {
		writeItem(item)
	}
	write("}", len(d.Text), false)
	offsets = append(offsets, len(d.Text))
	projected := Parse("template.tsp", code.String())
	projected.Root.Walk(func(n *Node) {
		a, b := n.Start, n.End
		n.Start = offsets[a]
		n.End = n.Start
		if b > a {
			n.End = min(len(d.Text), offsets[b-1]+1)
		}
	})
	d.Errors = append(d.Errors, projected.Errors...)
	return projected.Root
}
