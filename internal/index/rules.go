package index

import (
	"fmt"
	"strings"
)

func legalReason(n *Node) bool {
	// The outermost block must generate declarations. A runtime function or
	// class boundary always takes precedence over a nested comptime block.
	legal := true
	for p := n.Parent; p != nil; p = p.Parent {
		switch p.Kind {
		case "aggregate", "method", "lambda", "generic_lambda":
			return false
		case "function_declaration":
			if p.Parent.First("comptime") == nil {
				return false
			}
			legal = true
		case "block":
			legal = p.Parent.Kind == "comptime_block" || p.Parent.First("comptime") != nil
		}
	}
	return legal
}

func spreadHint(n *Node) string {
	if n.First("...") == nil {
		return ""
	}
	expr := n
	for expr.Parent.Kind == "member" && expr.Field == "object" {
		expr = expr.Parent
	}
	switch expr.Parent.Kind {
	case "array", "arguments":
		return "spread is written *" + strings.TrimPrefix(expr.Text, "...")
	case "object":
		return "spread is written **" + strings.TrimPrefix(expr.Text, "...")
	}
	return ""
}

func (w *Workspace) checkRules(f *File) {
	f.Root.Walk(func(n *Node) {
		switch n.Kind {
		case "function_declaration":
			w.checkSourceCoverage(f, n)
		case "call":
			w.checkFlowCall(f, n)
			target := n.Child("function")
			if target == nil {
				return
			}
			if target.Kind == "specialize" {
				target = target.Children[0]
			}
			if target.Kind == "member" || target.Kind == "shorthand" {
				target = target.Child("name")
			}
			defs := f.Bindings[target]
			var mismatch *Node
			for _, d := range defs {
				args, ok := matchArguments(d, callArguments(n))
				if !ok {
					continue
				}
				mismatch = nil
				for _, a := range args {
					if (a.param.First("ref") != nil) != (a.value.Kind == "ref_argument") {
						mismatch = a.value
						break
					}
				}
				if mismatch == nil {
					return
				}
			}
			if mismatch != nil {
				f.Diagnostics = append(f.Diagnostics, Diagnostic{"ref", f.Doc.Range(mismatch), 1, "argument and parameter must agree on ref"})
			}
		case "is_pattern":
			lhs := n.Children[0]
			if w.typeOf(f, lhs, 0) == "type" {
				return
			}
			pattern := n.First("case_pattern")
			if pattern == nil || len(pattern.Children) != 1 {
				return
			}
			operand := pattern.Children[0]
			target := operand
			if target.Kind == "member" {
				target = target.Child("name")
			}
			if target == nil || target.Kind != "identifier" {
				return
			}
			isType := false
			for _, d := range f.Bindings[target] {
				if d.Kind == "enum" && d.Owner != nil && d.Owner.Kind == "enum" {
					return
				}
				switch d.Kind {
				case "class", "struct", "record", "enum", "interface", "trait", "newtype", "type", "type parameter", "alias":
					isType = true
				}
			}
			if len(f.Bindings[target]) == 0 {
				isType = primitiveCopy(target.Text) || strings.Contains(" list set dict bytes instant date time datetime duration uuid json stream void never ", " "+target.Text+" ")
			}
			if isType {
				op := "is"
				if n.First("not") != nil {
					op = "is not"
				}
				msg := fmt.Sprintf("%s is a type, and %s can never equal it: did you mean `typeof %s %s %s`?", operand.Text, lhs.Text, lhs.Text, op, operand.Text)
				f.Diagnostics = append(f.Diagnostics, Diagnostic{"type-comparison", f.Doc.Range(n), 2, msg})
			}
		}
	})
}

func primitiveCopy(t string) bool {
	return strings.Contains(" int uint float bool str decimal i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f16 f32 f64 ", " "+t+" ")
}
func (w *Workspace) copyParameter(p *Symbol) bool {
	t := w.baseType(p.File, p.NameNode, p.Type)
	if primitiveCopy(t) || strings.HasPrefix(t, "(") && !strings.Contains(t, "=>") || simpleType(t) == "tuple" {
		return true
	}
	for s := range w.owners(p.File, p.NameNode, simpleType(t), 0) {
		if s.Kind == "struct" {
			return true
		}
	}
	return false
}

func inlineMembers(t *Node, out *[]*Node) bool {
	if t == nil {
		return false
	}
	if t.Kind == "shorthand" && t.Children[0].Text == "." {
		*out = append(*out, t.Child("name"))
		return true
	}
	if t.Kind != "type_expression" {
		return false
	}
	var parts []*Node
	for _, c := range t.Children {
		if c.Kind != "comment" {
			parts = append(parts, c)
		}
	}
	if len(parts) == 1 {
		return inlineMembers(parts[0], out)
	}
	return len(parts) == 3 && parts[1].Kind == "|" && inlineMembers(parts[0], out) && inlineMembers(parts[2], out)
}
