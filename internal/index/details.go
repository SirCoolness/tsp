package index

import (
	"path/filepath"
	"regexp"
	"strings"
	"unicode"
)

var camelBoundary = regexp.MustCompile(`([a-z0-9])([A-Z])`)
var acronymBoundary = regexp.MustCompile(`([A-Z])([A-Z][a-z])`)
var validName = regexp.MustCompile(`^[A-Za-z_$][A-Za-z0-9_$]*$`)

func (w *Workspace) setting(f *File, key string) string {
	for dir := filepath.Dir(f.Path); ; dir = filepath.Dir(dir) {
		if scope := w.Files[filepath.Join(dir, "scope.tsp")]; scope != nil {
			if v, ok := scope.Settings[key]; ok {
				return v
			}
		}
		if dir == w.Root || dir == filepath.Dir(dir) {
			return ""
		}
	}
}

func (w *Workspace) templateName(f *File) string {
	base := strings.TrimSuffix(filepath.Base(f.Path), ".tspx")
	base = strings.TrimSuffix(base, filepath.Ext(base))
	words := strings.FieldsFunc(base, func(r rune) bool { return r == '-' || r == '_' })
	switch w.setting(f, "templates.naming") {
	case ".asIs":
	case ".snakeCase":
		base = acronymBoundary.ReplaceAllString(strings.Join(words, "_"), "${1}_${2}")
		base = strings.ToLower(camelBoundary.ReplaceAllString(base, "${1}_${2}"))
	default:
		for i := 1; i < len(words); i++ {
			r := []rune(words[i])
			r[0] = unicode.ToUpper(r[0])
			words[i] = string(r)
		}
		base = strings.Join(words, "")
	}
	if !validName.MatchString(base) {
		f.Diagnostics = append(f.Diagnostics, Diagnostic{"template-name", f.Doc.Range(f.Root), 1, "invalid template name: add a template line"})
	}
	return base
}

func (w *Workspace) holeType(f *File, h *Node) string {
	if t := h.Child("type"); t != nil {
		return t.Text
	}
	for n := h; n.Parent != nil; n = n.Parent {
		p := n.Parent
		switch p.Kind {
		case "binding", "property", "function_declaration", "method":
			return val(p.Child("type"))
		case "unary", "jump_statement":
			if fn := ancestor(p, "lambda", "generic_lambda", "method", "function_declaration"); fn != nil && p.First("return") != nil {
				return val(fn.Child("type"))
			}
			return ""
		case "tuple":
			if len(arguments(p)) != 1 {
				return ""
			}
		case "if_statement", "conditional":
			if n == p.First("tuple") {
				return "bool"
			}
		case "block":
			for _, c := range p.Children {
				if c.Start >= n.End && c.Kind != "}" && c.Kind != "comment" {
					return ""
				}
			}
		case "arguments":
			if p.Parent.Kind != "call" {
				return ""
			}
			fn := p.Parent.Child("function")
			if fn != nil && fn.Kind == "member" {
				fn = fn.Child("name")
			}
			var expected string
			for _, d := range f.Bindings[fn] {
				matches, ok := matchArguments(d, arguments(p))
				if !ok {
					continue
				}
				for _, match := range matches {
					if within(h, match.value) {
						t := val(match.param.Child("type"))
						if expected != "" && expected != t {
							return ""
						}
						expected = t
					}
				}
			}
			return expected
		case "binary":
			if n.Field == "right" && p.Parent.Kind == "arguments" && val(p.Child("operator")) == "=" {
				continue
			}
			if op := val(p.Child("operator")); op == "|>" || op == "in" || op == "not in" {
				return ""
			}
			if n.Field == "right" {
				return w.typeOf(f, p.Child("left"), 0)
			}
			return ""
		default:
			return ""
		}
	}
	return ""
}
func (w *Workspace) collectHoles(f *File) {
	f.Root.Walk(func(n *Node) {
		if n.Kind != "hole" {
			return
		}
		msg := "hole"
		if t := w.holeType(f, n); t != "" {
			msg += " : " + t
		}
		if note := n.Child("note"); note != nil {
			msg += " " + note.Text
		}
		f.Holes = append(f.Holes, Diagnostic{"hole", f.Doc.Range(n), 3, msg})
	})
}

func (w *Workspace) mutationReceiver(f *File, n *Node) *Node {
	switch n.Kind {
	case "binary":
		switch val(n.Child("operator")) {
		case "=", "+=", "-=", "*=", "/=":
			left := n.Child("left")
			if left != nil && left.Kind == "subscript" {
				return left.Children[0]
			}
			if left != nil && left.Kind == "member" {
				return left.Child("object")
			}
		}
	case "call":
		fn := n.Child("function")
		if fn == nil || fn.Kind != "member" {
			return nil
		}
		obj := fn.Child("object")
		var methods string
		switch simpleType(w.typeOf(f, obj, 0)) {
		case "list":
			methods = " append extend sort reverse remove clear pop "
		case "dict":
			methods = " update clear pop setdefault "
		case "set":
			methods = " add update discard remove clear pop "
		}
		if strings.Contains(methods, " "+val(fn.Child("name"))+" ") {
			return obj
		}
	}
	return nil
}
func rootReceiver(n *Node) *Node {
	for n != nil {
		switch n.Kind {
		case "member":
			n = n.Child("object")
		case "subscript":
			n = n.Children[0]
		default:
			return n
		}
	}
	return n
}
func (w *Workspace) describeFunctions() {
	mutates := map[*Symbol]bool{}
	for _, s := range w.Symbols {
		if s.Kind != "method" || s.Owner != nil && s.Owner.Kind == "record" {
			continue
		}
		s.Decl.Walk(func(n *Node) {
			if val(rootReceiver(w.mutationReceiver(s.File, n))) == "this" {
				mutates[s] = true
			}
		})
	}
	for _, s := range w.Symbols {
		if s.Kind != "function" && s.Kind != "method" {
			continue
		}
		changed := map[*Symbol]bool{}
		s.Decl.Walk(func(n *Node) {
			recv := w.mutationReceiver(s.File, n)
			if n.Kind == "binary" && strings.Contains(" = += -= *= /= ", " "+val(n.Child("operator"))+" ") {
				left := n.Child("left")
				if left != nil && left.Kind == "identifier" {
					for _, d := range s.File.Bindings[left] {
						if d.Decl.First("ref") != nil {
							recv = left
						}
					}
				}
			}
			if recv == nil && n.Kind == "call" {
				fn := n.Child("function")
				if fn != nil && fn.Kind == "member" {
					for _, d := range s.File.Bindings[fn.Child("name")] {
						if mutates[d] {
							recv = fn.Child("object")
						}
					}
				}
			}
			for _, d := range s.File.Bindings[rootReceiver(recv)] {
				if d.Kind == "parameter" && d.Owner == s {
					changed[d] = true
				}
			}
		})
		for _, p := range arguments(s.Decl.First("parameters")) {
			for _, d := range s.File.Bindings[p.Child("name")] {
				if changed[d] && (d.Decl.First("ref") != nil || !w.copyParameter(d)) {
					s.Doc = strings.TrimSpace(s.Doc + "\n\nchanges " + d.Name)
				}
			}
		}
	}
}

func (w *Workspace) ignoredSources(f *File) map[string]bool {
	out := map[string]bool{}
	for dir := filepath.Dir(f.Path); ; dir = filepath.Dir(dir) {
		if scope := w.Files[filepath.Join(dir, "scope.tsp")]; scope != nil {
			for _, block := range scope.Root.Children {
				if block.Kind != "settings_block" {
					continue
				}
				for _, s := range block.Children {
					if s.Kind != "setting" || val(s.Child("key")) != "hints.notSources" {
						continue
					}
					v := s.Child("value")
					if v == nil || v.Kind != "array" {
						continue
					}
					for _, v := range v.Children {
						out[v.Text] = true
					}
				}
			}
		}
		if dir == w.Root || dir == filepath.Dir(dir) {
			return out
		}
	}
}
