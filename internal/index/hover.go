package index

import (
	"strings"

	"github.com/SirCoolness/tsp/internal/syntax"
)

// Format only signature lists. Keep expressions and type syntax (including
// commas in defaults and type arguments) exactly as the parser grouped them.
func hoverNode(n *Node) string {
	if (n.Kind == "parameters" || n.Kind == "object_type" || n.Kind == "members") && len(n.Children) >= 2 {
		var lines []string
		for _, c := range n.Children[1 : len(n.Children)-1] {
			switch c.Kind {
			case ",", ";":
				if len(lines) > 0 {
					lines[len(lines)-1] += c.Text
				}
			default:
				lines = append(lines, hoverNode(c))
			}
		}
		if len(lines) > 0 {
			return hoverBlock(n.Children[0].Text, lines, n.Children[len(n.Children)-1].Text)
		}
	}
	if len(n.Children) == 0 {
		return n.Text
	}
	var out strings.Builder
	offset := 0
	for _, c := range n.Children {
		// Projected templates use source positions from multiple islands.
		i := strings.Index(n.Text[offset:], c.Text)
		if i < 0 {
			return n.Text
		}
		out.WriteString(n.Text[offset : offset+i])
		out.WriteString(hoverNode(c))
		offset += i + len(c.Text)
	}
	out.WriteString(n.Text[offset:])
	return out.String()
}

func hoverBlock(open string, lines []string, close string) string {
	return open + "\n    " + strings.ReplaceAll(strings.Join(lines, "\n"), "\n", "\n    ") + "\n" + close
}

func (s *Symbol) hoverSignature() string {
	sig := s.Signature
	if s.Template != nil {
		// The expanded declaration has concrete names and types. Its source
		// positions for navigation still belong to the original template.
		return hoverNode(syntax.Parse("generated.tsp", sig).Root)
	}
	for _, c := range s.Decl.Children {
		switch c.Kind {
		case "parameters", "type_expression":
			sig = strings.Replace(sig, c.Text, hoverNode(c), 1)
		}
	}
	if members := s.Decl.First("members"); members != nil && !s.Synthetic {
		var lines []string
		var doc string
		for _, c := range members.Children {
			if c.Kind == "comment" {
				if strings.HasPrefix(c.Text, "/**") {
					doc = c.Text
				}
				continue
			}
			if c.Kind == "property" || c.Kind == "static_field" || c.Kind == "binding" {
				if doc != "" {
					lines = append(lines, doc)
				}
				lines = append(lines, hoverNode(c))
			}
			doc = ""
		}
		if len(lines) > 0 {
			sig += " " + hoverBlock("{", lines, "}")
		}
	}
	return sig
}

// Hover includes the field declarations for values of a known aggregate type.
func (w *Workspace) Hover(s *Symbol) string {
	text := s.Hover()
	if pipe := s.Decl.First("binary"); (s.Kind == "let" || s.Kind == "const") && isPipe(pipe) {
		text += "\n\n" + w.pipeDescription(s.File, pipe)
	}
	switch s.Kind {
	case "let", "const", "parameter", "property", "pattern", "object field", "constructor local":
	default:
		return text
	}
	if ann := (annotation{s.File, s.Decl.Child("type")}).underlying(); ann.node != nil && ann.node.First("object_type") != nil {
		if ann.node != s.Decl.Child("type") {
			text += "\n\n```tsp\n" + hoverNode(ann.node) + "\n```"
		}
		return text
	}
	owners := w.owners(s.File, s.NameNode, simpleType(w.typeOf(s.File, s.NameNode, 0)), 0)
	for owner := range owners {
		if owner.Decl.Kind == "aggregate" && (len(owners) == 1 || owner.Template != nil) {
			return text + "\n\n" + owner.Hover()
		}
	}
	return text
}
