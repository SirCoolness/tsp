// Package index binds syntax nodes to declarations within lexical and folder namespaces.
package index

import (
	"fmt"
	"github.com/SirCoolness/tsp/internal/syntax"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

type Node = syntax.Node
type Diagnostic struct {
	Code     string       `json:"code"`
	Range    syntax.Range `json:"range"`
	Severity int          `json:"severity"`
	Message  string       `json:"message"`
}
type File struct {
	folder                        string
	blocks                        map[*Node]string
	Settings                      map[string]string
	Path, Namespace, RelativePath string
	Doc                           *syntax.Document
	Root                          *Node
	IDs                           []*Node
	Holes                         []Diagnostic
	Bindings                      map[*Node][]*Symbol
	Imports                       map[string]string
	Sources                       []SourceOffer
	Diagnostics                   []Diagnostic
}
type Symbol struct {
	Name, Kind, Type, Signature, Doc string
	File                             *File
	NameNode, Decl, Scope            *Node
	Owner                            *Symbol
	Wrappers                         []*Symbol
	Template                         *Symbol
	Synthetic                        bool
}
type Workspace struct {
	namespaces map[string]bool
	Root       string
	Files      map[string]*File
	Symbols    []*Symbol
	ByName     map[string][]*Symbol
}

func Load(root string) (*Workspace, error) {
	w := &Workspace{Root: root, Files: map[string]*File{}}
	err := filepath.WalkDir(root, func(path string, e fs.DirEntry, err error) error {
		if err != nil {
			if e != nil && e.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if e.IsDir() {
			if e.Name() == ".git" || e.Name() == "node_modules" {
				return fs.SkipDir
			}
			return nil
		}
		if ext := filepath.Ext(path); ext != ".tsp" && ext != ".tspx" {
			return nil
		}
		b, err := os.ReadFile(path)
		if err == nil {
			w.Set(path, string(b))
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	w.Rebuild()
	return w, nil
}
func (w *Workspace) Set(path, src string) {
	rel, _ := filepath.Rel(w.Root, filepath.Dir(path))
	if rel == "." || rel == "src" {
		rel = ""
	}
	ns := strings.ReplaceAll(strings.TrimPrefix(filepath.ToSlash(rel), "src/"), "/", ".")
	d := syntax.Parse(path, src)
	relative, _ := filepath.Rel(w.Root, path)
	w.Files[path] = &File{RelativePath: filepath.ToSlash(relative), Path: path, folder: ns, Namespace: ns, Doc: d, Root: d.Code(path)}
}
func ancestor(n *Node, kinds ...string) *Node {
	for ; n != nil; n = n.Parent {
		for _, k := range kinds {
			if n.Kind == k {
				return n
			}
		}
	}
	return nil
}
func val(n *Node) string {
	if n == nil {
		return ""
	}
	return n.Text
}
func within(n, scope *Node) bool { return scope != nil && scope.Start <= n.Start && n.End <= scope.End }
func (w *Workspace) Rebuild() {
	w.configureNamespaces()
	w.Symbols = nil
	w.ByName = map[string][]*Symbol{}
	paths := []string{}
	for p := range w.Files {
		paths = append(paths, p)
	}
	sort.Strings(paths)
	for _, p := range paths {
		f := w.Files[p]
		f.Bindings = map[*Node][]*Symbol{}
		f.Imports = map[string]string{}
		f.Diagnostics = nil
		f.IDs = nil
		f.Holes = nil
		f.Sources = nil
		for _, e := range f.Doc.Errors {
			msg := "unexpected syntax"
			if e.Kind == "missing_space_code" {
				msg = "expected a space before template code"
			}
			if e.Start == e.End {
				msg = "missing " + e.Kind
			}
			f.Diagnostics = append(f.Diagnostics, Diagnostic{"syntax", f.Doc.Range(e), 1, msg})
		}
		w.collect(f, f.Root, nil)
	}
	for _, p := range paths {
		f := w.Files[p]
		f.Root.Walk(func(n *Node) {
			if n.Kind == "import_statement" {
				w.collectImport(f, n)
			}
		})
	}
	w.flowInputs()
	w.collectConstructorNames()
	w.synthesize()
	// A comprehension's source follows its result, and declarations may be hoisted.
	for {
		changed := false
		for _, p := range paths {
			f := w.Files[p]
			for _, n := range f.IDs {
				if len(f.Bindings[n]) == 0 {
					if ds := w.lookup(f, n); len(ds) > 0 {
						f.Bindings[n] = ds
						changed = true
					}
				}
			}
		}
		if !changed {
			break
		}
	}
	for _, p := range paths {
		f := w.Files[p]
		for _, n := range f.IDs {
			ds := f.Bindings[n]
			// A shorthand may have found a namespace value before the call
			// providing its expected enum type was bound. Revisit the path
			// now that receivers and argument types are available.
			if contextualPath(n) && (len(ds) == 0 || ds[0].NameNode != n) {
				ds = w.lookup(f, n)
				f.Bindings[n] = ds
			}
			if len(ds) > 1 {
				ds = w.rank(f, n, ds)
				f.Bindings[n] = ds
			}
			if len(ds) > 1 && w.tiedCall(f, n, ds) {
				f.Diagnostics = append(f.Diagnostics, Diagnostic{"ambiguous", f.Doc.Range(n), 2, "ambiguous name " + n.Text})
			}
			if len(ds) == 0 && !known(n, f, w) {
				if n.Parent.Kind == "shorthand" {
					if hint := spreadHint(n.Parent); hint != "" {
						f.Diagnostics = append(f.Diagnostics, Diagnostic{"spread", f.Doc.Range(n.Parent), 1, hint})
						continue
					}
				}
				f.Diagnostics = append(f.Diagnostics, Diagnostic{"unresolved", f.Doc.Range(n), 2, "unresolved name " + n.Text})
			}
		}
	}
	for _, p := range paths {
		w.collectHoles(w.Files[p])
		w.checkRules(w.Files[p])
		w.branchPredicates(w.Files[p])
	}
	w.findSources()
	w.describeFunctions()
	for _, s := range w.Symbols {
		if s.Decl.Parent == nil || s.Decl.Parent.Kind != "declaration" {
			continue
		}
		for _, a := range s.Decl.Parent.Children {
			if a.Kind != "attribute" || val(a.Child("name")) != "around" {
				continue
			}
			args := a.First("arguments")
			if args == nil {
				continue
			}
			var target *Node
			args.Walk(func(n *Node) {
				if n.Kind == "identifier" {
					target = n
				}
			})
			for _, t := range s.File.Bindings[target] {
				t.Wrappers = append(t.Wrappers, s)
			}
		}
	}
}
func (w *Workspace) add(f *File, name, decl, scope *Node, owner *Symbol, kind string) *Symbol {
	if name == nil {
		return nil
	}
	if name.Text == "global" {
		switch kind {
		case "let", "const", "pattern", "parameter", "property", "object field", "constructor local", "node":
			f.Diagnostics = append(f.Diagnostics, Diagnostic{"reserved-global", f.Doc.Range(name), 1, "global is reserved for the root namespace"})
		}
	}
	sig := decl.Text
	for _, c := range decl.Children {
		if c.Kind == "block" || c.Kind == "members" || c.Kind == "embedded" || c.Kind == "=>" || c.Kind == "{" {
			sig = strings.TrimSpace(f.Doc.Text[min(decl.Start, c.Start):c.Start])
			break
		}
	}
	s := &Symbol{Name: name.Text, Kind: kind, Type: val(decl.Child("type")), Signature: strings.TrimSpace(sig), NameNode: name, Decl: decl, Scope: scope, File: f, Owner: owner}
	top := decl
	if top.Parent != nil && top.Parent.Kind == "declaration" {
		top = top.Parent
	}
	var attrs []string
	for _, c := range top.Children {
		if c.Kind == "attribute" {
			attrs = append(attrs, c.Text)
			if top == decl {
				s.Signature = strings.TrimSpace(strings.Replace(s.Signature, c.Text, "", 1))
			}
		}
	}
	if len(attrs) > 0 {
		s.Signature = strings.Join(attrs, "\n") + "\n" + s.Signature
	}
	if top.Parent != nil {
		var prev *Node
		for _, c := range top.Parent.Children {
			if c == top {
				break
			}
			prev = c
		}
		if prev != nil && prev.Kind == "comment" && strings.HasPrefix(prev.Text, "/**") {
			s.Doc = strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(prev.Text, "/**"), "*/"))
		}
	}
	if decl.Kind == "function_declaration" && strings.HasSuffix(f.Path, ".tspx") && decl.Parent.Parent == f.Root {
		s.Kind = "template"
		s.Type = "str"
		if name.Text == "__template" {
			s.Name = w.templateName(f)
			name.End = name.Start
		}
		s.Signature = "template " + s.Name + val(decl.First("parameters")) + ": str"
	}
	w.Symbols = append(w.Symbols, s)
	w.ByName[s.Name] = append(w.ByName[s.Name], s)
	f.Bindings[name] = []*Symbol{s}
	return s
}
func (w *Workspace) collect(f *File, n *Node, owner *Symbol) {
	kind := n.Kind
	name := n.Child("name")
	scope := ancestor(n.Parent, "block")
	switch kind {
	case "function_declaration", "aggregate", "alias_declaration":
		kind = val(n.Child("kind"))
		if kind == "" {
			kind = n.Children[0].Text
		}
	case "enum_declaration":
		kind = "enum"
	case "sequence_declaration":
		kind = "sequence"
	case "settings_block":
		f.checkSettings(n)
	case "object_field":
		w.add(f, name, n, n.Parent, owner, "object field")
		name = nil
	case "type_expression":
		var leaves []*Node
		if n.First("|") != nil && inlineMembers(n, &leaves) {
			for _, leaf := range leaves {
				if len(f.Bindings[leaf]) == 0 {
					w.add(f, leaf, leaf.Parent, n, owner, "inline enum member")
				}
			}
		}
		name = nil
	case "none_declaration":
		if !legalReason(n) {
			f.Diagnostics = append(f.Diagnostics, Diagnostic{"none-scope", f.Doc.Range(n), 1, "none must be declared at file or namespace level"})
			name = nil
		}
		kind = "none"
	case "match_pattern":
		kind = "pattern"
		scope = ancestor(n.Parent, "switch_arm", "if_statement", "while_statement", "conditional", "comprehension", "binding", "block")
	case "group_declaration":
		kind = "group"
	case "static_field":
		kind = "property"
	case "enum_member", "method", "label", "property":
	case "parameter":
		if p := ancestor(n.Parent, "parameters"); p != nil && p.Parent.Kind == "aggregate" {
			if val(p.Parent.Child("kind")) == "class" && n.First("public") == nil && n.First("private") == nil && n.First("protected") == nil {
				scope = p.Parent
			} else {
				kind = "property"
			}
		} else {
			scope = ancestor(n.Parent, "function_declaration", "method", "enum_member", "lambda", "none_declaration")
		}
	case "pattern":
		if b := ancestor(n.Parent, "names"); b != nil {
			switch parent := b.Parent; parent.Kind {
			case "binding":
				kind = val(parent.Child("kind"))
				w.add(f, name, parent, scope, owner, kind)
				name = nil
			case "comprehension":
				scope = parent.Parent
			case "for_statement":
				scope = parent
			}
		}
	case "generics":
		for _, c := range n.Children {
			if c.Field == "name" {
				w.add(f, c, n, n.Parent, owner, "type parameter")
			}
		}
		name = nil
	case "catch_expression":
		scope = n

	default:
		name = nil
	}
	if kind == "type_expression" && n.First("in") != nil {
		if k := n.First("identifier"); k != nil {
			w.add(f, k, n, n, owner, "type parameter")
		}
	}
	if kind == "lambda" && n.Child("params") != nil {
		n.Child("params").Walk(func(c *Node) {
			if c.Kind == "identifier" && ancestor(c, "type_expression", "parameter") == nil {
				w.add(f, c, c, n, owner, "parameter")
			}
		})
	}
	if kind == "binary" && val(n.Child("operator")) == "=" {
		left := n.Child("left")
		if left != nil && left.Kind == "identifier" && n.Parent.Kind == "block" && (owner != nil && owner.Kind == "flow" || n.Parent.Parent != nil && (n.Parent.Parent.Kind == "inline_flow" || strings.Contains(n.Parent.Parent.Kind, "where"))) {
			if n.Parent.Parent.Kind == "where_expression" {
				scope = n.Parent.Parent
			}
			w.add(f, left, n, scope, owner, "node")
		}
	}
	if kind == "identifier" {
		f.IDs = append(f.IDs, n)
	}
	if name != nil {
		if owner != nil && owner.Decl.Kind == "aggregate" && (kind == "method" || kind == "property" || kind == "group") {
			scope = nil
		}
		s := w.add(f, name, n, scope, owner, kind)
		switch kind {
		case "function", "flow", "class", "enum", "record", "struct", "trait", "module", "interface", "method":
			owner = s
		}
	}
	for _, c := range n.Children {
		w.collect(f, c, owner)
	}
}
func (s *Symbol) Hover() string {
	t := "```tsp\n" + s.hoverSignature() + "\n```"
	if s.Kind == "group" && !s.Synthetic && s.Owner != nil {
		t += "\n\nDeclared in " + qualified(s.Owner)
	}
	if s.Kind == "class" {
		var fields []string
		if members := s.Decl.First("members"); members != nil {
			for _, c := range members.Children {
				if c.Kind == "property" && c.First("static") == nil {
					fields = append(fields, val(c.Child("name")))
				}
			}
		}
		order := "fields top to bottom"
		if len(fields) > 0 {
			order += " (" + strings.Join(fields, ", ") + ")"
		}
		t += "\n\nConstruction: constructor, then " + order + ", then after"
	}
	if s.Doc != "" {
		t += "\n\n" + s.Doc
	}
	if s.Kind == "alias" && filepath.Base(s.File.Path) == "scope.tsp" {
		t += "\n\nDeclared in " + s.File.RelativePath
	}
	for _, r := range s.Wrappers {
		t += fmt.Sprintf("\n\nwrapped by: %s (%s:%d)", r.Name, r.File.RelativePath, r.File.Doc.Pos(r.NameNode.Start).Line+1)
	}
	return t
}
func (f *File) At(p syntax.Position) *Node {
	i := f.Doc.Offset(p)
	var previous *Node
	for _, n := range f.IDs {
		if n.End == i {
			previous = n
		}
		if n.Start <= i && i < n.End {
			return n
		}
	}
	return previous
}

// All field symbols must exist before binding a returned key, including fields
// declared below the constructor in a class body.
func (w *Workspace) collectConstructorNames() {
	for _, s := range w.Symbols {
		if s.Kind != "class" {
			continue
		}
		members := s.Decl.First("members")
		if members == nil {
			continue
		}
		var prev *Node
		for _, c := range members.Children {
			if c.Kind == "comment" {
				continue
			}
			if c.Kind == "block" && prev != nil && prev.Kind == "constructor" {
				c.Walk(func(ret *Node) {
					if ret.First("return") == nil || ancestor(ret, "lambda", "generic_lambda", "function_declaration", "method", "aggregate") != s.Decl {
						return
					}
					obj := ret.First("object")
					if obj == nil {
						return
					}
					for _, field := range obj.Children {
						if field.Kind != "binary" || val(field.Child("operator")) != "=" {
							continue
						}
						key := field.Child("left")
						if key == nil || key.Kind != "identifier" {
							continue
						}
						for _, d := range w.ByName[key.Text] {
							if d.Owner == s && (d.Kind == "property" || d.Kind == "constructor local") {
								s.File.Bindings[key] = []*Symbol{d}
								break
							}
						}
						if len(s.File.Bindings[key]) == 0 {
							w.add(s.File, key, field, members, s, "constructor local")
						}
					}
				})
			}
			prev = c
		}
	}
}

func (w *Workspace) collectImport(f *File, n *Node) {
	ns := absoluteName(f.namespaceAt(n), val(n.First("namespace_path")))
	if path := n.First("namespace_path"); path != nil {
		if resolved, ok := w.namespacePath(f, n, path.Text); ok {
			ns = resolved
		} else {
			return
		}
	}
	if ns == "" {
		ns = strings.Trim(val(n.First("string")), "'\"")
		if strings.HasPrefix(ns, "./") || strings.HasPrefix(ns, "../") {
			path, err := filepath.Rel(w.Root, filepath.Join(filepath.Dir(f.Path), filepath.FromSlash(ns)))
			if err == nil {
				ns = strings.TrimPrefix(filepath.ToSlash(path), "src/")
			}
		}
		ns = strings.ReplaceAll(strings.TrimSuffix(ns, ".tsp"), "/", ".")
	}
	for _, c := range n.Children {
		if c.Kind == "identifier" {
			f.Imports[f.namespaceAt(n)+"#"+c.Text] = ns
		}
	}
}
