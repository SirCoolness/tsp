package index

// A type annotation stays paired with its file so aliases and relative names
// inside another file's signature use that file's bindings.
type annotation struct {
	file *File
	node *Node
}

// Peel aliases and optional wrappers without losing the declaring file.
func (a annotation) underlying() annotation {
	seen := map[*Node]bool{}
	for a.node != nil && !seen[a.node] {
		n := a.node
		seen[n] = true
		if n.Kind != "type_expression" {
			break
		}
		if n.First("?") != nil {
			a.node = n.First("type_expression")
			continue
		}
		if n.First("|") != nil {
			var other *Node
			optional := false
			for _, c := range n.Children {
				if c.Kind != "type_expression" {
					continue
				}
				if c.Text == "None" {
					optional = true
				} else {
					other = c
				}
			}
			if optional {
				a.node = other
				continue
			}
		}
		ds := a.file.Bindings[typeNameNode(n)]
		if len(ds) != 1 || ds[0].Kind != "type" && ds[0].Kind != "alias" {
			break
		}
		a = annotation{ds[0].File, ds[0].Decl.First("type_expression")}
	}
	return a
}

func (a annotation) element() annotation {
	a = a.underlying()
	if a.node != nil && a.node.First("type_expression") != nil && a.node.First("type_expression").Text == "list" {
		if args := a.node.First("type_arguments"); args != nil {
			return annotation{a.file, args.First("type_expression")}
		}
		if a.node.First("[") != nil {
			for _, c := range a.node.Children[1:] {
				if c.Kind == "type_expression" {
					return annotation{a.file, c}
				}
			}
		}
	}
	return annotation{}
}

func (a annotation) field(name string) annotation {
	a = a.underlying()
	if a.node == nil {
		return annotation{}
	}
	if object := a.node.First("object_type"); object != nil {
		for _, c := range object.Children {
			if c.Kind == "object_field" && val(c.Child("name")) == name {
				return annotation{a.file, c.Child("type")}
			}
		}
	}
	return annotation{}
}

func typeNameNode(n *Node) *Node {
	if n == nil {
		return nil
	}
	switch n.Kind {
	case "identifier":
		return n
	case "member", "shorthand":
		return n.Child("name")
	case "type_expression":
		if len(n.Children) == 1 || len(n.Children) == 3 && n.Children[1].Kind == "." {
			return typeNameNode(n.Children[len(n.Children)-1])
		}
	}
	return nil
}

func expressionAnnotation(f *File, n *Node) annotation {
	seen := map[*Node]bool{}
	for n != nil && !seen[n] {
		seen[n] = true
		if n.Kind == "call" {
			n = n.Child("function")
			continue
		}
		ds := f.Bindings[typeNameNode(n)]
		if len(ds) != 1 {
			break
		}
		d := ds[0]
		if t := d.Decl.Child("type"); t != nil {
			return annotation{d.File, t}
		}
		if d.Kind != "let" && d.Kind != "const" {
			break
		}
		n = nil
		for i, c := range d.Decl.Children {
			if c.Kind == "=" && i+1 < len(d.Decl.Children) {
				n = d.Decl.Children[i+1]
				break
			}
		}
		f = d.File
	}
	return annotation{}
}

func (w *Workspace) expected(f *File, n *Node, depth int) annotation {
	for n.Parent != nil {
		p := n.Parent
		switch p.Kind {
		case "member":
			if n.Field != "object" {
				return annotation{}
			}
		case "binding", "parameter", "property", "method", "function_declaration":
			return annotation{f, p.Child("type")}
		case "arguments":
			if p.Parent.Kind != "call" {
				return annotation{}
			}
			fn := p.Parent.Child("function")
			if fn != nil && fn.Kind == "specialize" {
				fn = fn.Children[0]
			}
			for _, s := range f.Bindings[typeNameNode(fn)] {
				matches, ok := matchArguments(s, callArguments(p.Parent))
				for _, a := range matches {
					if within(a.value, n) {
						return annotation{s.File, a.param.Child("type")}
					}
				}
				if n.Kind == "binary" && val(n.Child("operator")) == "=" && (s.Kind == "record" || s.Kind == "struct" || !ok) {
					for _, field := range w.ByName[val(n.Child("left"))] {
						if field.Owner == s && field.Kind == "property" {
							return annotation{field.File, field.Decl.Child("type")}
						}
					}
				}
			}
			return annotation{}
		case "array":
			return w.expected(f, p, depth).element()
		case "binary":
			if p.Parent.Kind == "object" && val(p.Child("operator")) == "=" && n.Field == "right" {
				return w.expected(f, p.Parent, depth).field(val(p.Child("left")))
			}
			if p.Parent.Kind == "arguments" && val(p.Child("operator")) == "=" {
				break
			}
			if n.Field != "right" {
				return annotation{}
			}
			switch val(p.Child("operator")) {
			case "=":
				// A flow node gets its type from this RHS. Asking it for the
				// expected type would restart inference on the same pipe.
				left := p.Child("left")
				for _, d := range f.Bindings[left] {
					if d.Decl == p {
						return annotation{}
					}
				}
				return w.valueAnnotation(f, left, depth)
			case "==", "!=", "orelse":
				return w.valueAnnotation(f, p.Child("left"), depth)
			}
			return annotation{}
		case "pair":
			if p.Children[len(p.Children)-1] != n {
				return annotation{}
			}
			return w.expected(f, p.Parent, depth).field(p.Children[0].Text)
		case "switch_arm":
			if n.Kind == "case_pattern" && len(p.Parent.Children) > 1 {
				if p.Parent.Kind == "flow_switch" {
					subject := p.Parent.Child("subject")
					if subject == nil {
						subject = p.Parent.Parent.Child("left")
					}
					return w.valueAnnotation(f, subject, depth)
				}
				return w.valueAnnotation(f, p.Parent.Children[1], depth)
			}
		case "switch_expression", "flow_switch":
			if n.Kind != "switch_arm" {
				return annotation{}
			}
		case "is_pattern":
			return w.valueAnnotation(f, p.Children[0], depth)
		case "alternative_pattern", "case_pattern", "payload_pattern", "tuple_pattern", "block", "jump_statement", "conditional", "tuple":
		case "call":
			if n.Field != "function" {
				return annotation{}
			}
		case "unary":
			if p.First("return") == nil {
				return annotation{}
			}
		default:
			return annotation{}
		}
		n = p
	}
	return annotation{}
}

func (w *Workspace) valueAnnotation(f *File, n *Node, depth int) annotation {
	if a := expressionAnnotation(f, n); a.node != nil {
		return a
	}
	for d := range w.owners(f, n, simpleType(w.typeOf(f, n, depth+1)), 0) {
		if d.Kind == "enum" {
			return annotation{d.File, d.Decl}
		}
	}
	return annotation{}
}

func (w *Workspace) enumShorthand(f *File, n *Node) ([]*Symbol, bool) {
	p := n.Parent
	if p.Children[0].Text != "." {
		return nil, false
	}
	a := w.expected(f, p, 0).underlying()
	if a.node == nil {
		return nil, false
	}
	var leaves []*Node
	if a.node.First("|") != nil && inlineMembers(a.node, &leaves) {
		for _, leaf := range leaves {
			if leaf.Text == n.Text {
				return a.file.Bindings[leaf], true
			}
		}
		return nil, true
	}
	target := typeNameNode(a.node)
	if a.node.Kind == "enum_declaration" {
		target = a.node.Child("name")
	}
	owners := w.owners(a.file, a.node, simpleType(a.node.Text), 0)
	if defs := a.file.Bindings[target]; len(defs) == 1 && defs[0].Kind == "enum" {
		owners = map[*Symbol]bool{defs[0]: true}
	}
	for owner := range owners {
		if owner.Kind != "enum" {
			continue
		}
		for _, d := range w.ByName[n.Text] {
			if d.Owner == owner && d.Scope == nil {
				return []*Symbol{d}, true
			}
		}
		return nil, true
	}
	return nil, false
}

func contextualPath(n *Node) bool {
	p := n.Parent
	if p.Kind == "member" && n.Field != "name" {
		return false
	}
	for p != nil && p.Kind == "member" {
		p = p.Child("object")
	}
	return p != nil && p.Kind == "shorthand"
}

func (w *Workspace) claimedEnumPath(f *File, p *Node) bool {
	for p != nil && p.Kind == "member" {
		p = p.Child("object")
	}
	if p == nil || p.Kind != "shorthand" || p.Child("name") == nil {
		return false
	}
	_, claimed := w.enumShorthand(f, p.Child("name"))
	return claimed
}
