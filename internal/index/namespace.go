package index

import (
	"path/filepath"
	"strings"
)

func parentNamespace(ns string) string {
	if i := strings.LastIndexByte(ns, '.'); i >= 0 {
		return ns[:i]
	}
	return ""
}
func absoluteName(ns, path string) string {
	if strings.HasPrefix(path, "global.") {
		return strings.TrimPrefix(path, "global.")
	}
	rest := strings.TrimLeft(path, ".")
	dots := len(path) - len(rest)
	if dots == 0 {
		return path
	}
	for level := 1; level < dots; level++ {
		if ns == "" {
			return "\x00"
		}
		ns = parentNamespace(ns)
	}
	return strings.Trim(ns+"."+rest, ".")
}
func (f *File) namespaceAt(n *Node) string {
	for ; n != nil; n = n.Parent {
		if ns, ok := f.blocks[n]; ok {
			return ns
		}
	}
	return f.Namespace
}
func (w *Workspace) configureNamespaces() {
	w.namespaces = map[string]bool{}
	for _, f := range w.Files {
		f.Settings = map[string]string{}
		if filepath.Base(f.Path) != "scope.tsp" {
			continue
		}
		for _, b := range f.Root.Children {
			if b.Kind != "settings_block" {
				continue
			}
			for _, s := range b.Children {
				if s.Kind == "setting" {
					f.Settings[val(s.Child("key"))] = val(s.Child("value"))
				}
			}
		}
	}
	for _, f := range w.Files {
		ns := f.folder
		if h := f.Root.First("namespace_header"); h != nil {
			ns = absoluteName(ns, val(h.Child("path")))
		} else if filepath.Ext(f.Path) == ".tsp" && filepath.Base(f.Path) != "scope.tsp" && w.setting(f, "namespaces.fileLevel") == "true" {
			base := filepath.Base(f.Path)
			ns = strings.Trim(ns+"."+strings.TrimSuffix(base, filepath.Ext(base)), ".")
		}
		f.Namespace = ns
		f.blocks = map[*Node]string{f.Root: ns}
		f.Root.Walk(func(n *Node) {
			if n.Kind == "namespace_block" {
				f.blocks[n] = absoluteName(f.namespaceAt(n.Parent), val(n.Child("path")))
			}
		})
		for _, ns := range f.blocks {
			for ; ns != ""; ns = parentNamespace(ns) {
				w.namespaces[ns] = true
			}
		}
	}
}

func (f *File) checkSettings(block *Node) {
	if filepath.Base(f.Path) != "scope.tsp" {
		f.Diagnostics = append(f.Diagnostics, Diagnostic{"settings", f.Doc.Range(block), 1, "settings belong in scope.tsp"})
		return
	}
	for _, s := range block.Children {
		if s.Kind != "setting" {
			continue
		}
		key, value := val(s.Child("key")), val(s.Child("value"))
		var msg string
		switch key {
		case "templates.naming":
			if value != ".camelCase" && value != ".snakeCase" && value != ".asIs" {
				msg = "expected .camelCase, .snakeCase or .asIs"
			}
		case "hints.notSources":
			if s.Child("value") == nil || s.Child("value").Kind != "array" {
				msg = "expected an array of source types"
			}
		case "hints.sources", "namespaces.fileLevel":
			if value != "true" && value != "false" {
				msg = "expected true or false"
			}
		default:
			msg = "unknown setting " + key
		}
		if msg != "" {
			f.Diagnostics = append(f.Diagnostics, Diagnostic{"settings", f.Doc.Range(s), 1, msg})
		}
	}
}

// Resolve the first namespace segment nearest first. Once selected, its
// remaining segments stay anchored there, even if the suffix is missing.
func (w *Workspace) namespacePath(f *File, n *Node, path string) (string, bool) {
	ns := f.namespaceAt(n)
	if path == "global" {
		return "", true
	}
	if strings.HasPrefix(path, ".") || strings.HasPrefix(path, "global.") {
		resolved := absoluteName(ns, path)
		return resolved, w.namespaces[resolved] || resolved == ""
	}
	head, _, _ := strings.Cut(path, ".")
	_, base := w.resolveName(f, n, head, true)
	if base == "" {
		return "", false
	}
	resolved := base + strings.TrimPrefix(path, head)
	return resolved, w.namespaces[resolved]
}
