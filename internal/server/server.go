package server

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/SirCoolness/tsp/internal/index"
	"github.com/SirCoolness/tsp/internal/syntax"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
)

type object = map[string]any
type Location struct {
	URI   string       `json:"uri"`
	Range syntax.Range `json:"range"`
}

func uri(path string) string {
	return (&url.URL{Scheme: "file", Path: filepath.ToSlash(path)}).String()
}
func path(raw string) string {
	u, e := url.Parse(raw)
	if e != nil || u.Scheme != "file" {
		return ""
	}
	return filepath.FromSlash(u.Path)
}

type params struct {
	Capabilities struct {
		Workspace struct {
			DidChangeWatchedFiles struct{ DynamicRegistration bool }
			WorkspaceEdit         struct{ ResourceOperations []string }
		}
	}
	Changes []struct {
		URI  string
		Type int
	}

	RootURI, RootPath, Query, NewName string
	WorkspaceFolders                  []struct{ URI string }
	TextDocument                      struct{ URI, Text string }
	ContentChanges                    []struct {
		Text  string
		Range *syntax.Range
	}
	Range    syntax.Range
	Position syntax.Position
	Context  struct{ IncludeDeclaration bool }
}
type session struct {
	w         *index.Workspace
	out       io.Writer
	shutdown  bool
	watch     bool
	canCreate bool
	open      map[string]bool
}

func (s *session) send(v object) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	_, err = fmt.Fprintf(s.out, "Content-Length: %d\r\n\r\n%s", len(b), b)
	return err
}
func Run(in io.Reader, out io.Writer) error {
	r := bufio.NewReader(in)
	s := session{out: out}
	for {
		size := -1
		for {
			line, e := r.ReadString('\n')
			if e != nil {
				return e
			}
			line = strings.TrimSpace(line)
			if line == "" {
				break
			}
			key, v, ok := strings.Cut(line, ":")
			if ok && strings.EqualFold(key, "Content-Length") {
				size, _ = strconv.Atoi(strings.TrimSpace(v))
			}
		}
		if size < 0 || size > 64<<20 {
			return errors.New("invalid Content-Length")
		}
		b := make([]byte, size)
		if _, err := io.ReadFull(r, b); err != nil {
			return err
		}
		if !json.Valid(b) {
			if err := s.rpcError(nil, -32700, "invalid JSON"); err != nil {
				return err
			}
			continue
		}
		var req struct {
			ID     json.RawMessage
			Method string
			Params json.RawMessage
		}
		if err := json.Unmarshal(b, &req); err != nil {
			if err = s.rpcError(req.ID, -32600, "invalid request"); err != nil {
				return err
			}
			continue
		}
		if req.Method == "" {
			continue
		} // Responses to server-initiated registrations have no method.
		var p params
		if len(req.Params) > 0 {
			if err := json.Unmarshal(req.Params, &p); err != nil {
				if req.ID != nil {
					if err = s.rpcError(req.ID, -32602, err.Error()); err != nil {
						return err
					}
				}
				continue
			}
		}
		if req.Method == "exit" {
			return nil
		}
		result, err := s.handle(req.Method, p)
		if req.ID != nil {
			msg := object{"jsonrpc": "2.0", "id": req.ID}
			if err == nil {
				msg["result"] = result
			} else {
				msg["error"] = object{"code": -32602, "message": err.Error()}
				if errors.Is(err, errMethod) {
					msg["error"] = object{"code": -32601, "message": err.Error()}
				}
			}
			if e := s.send(msg); e != nil {
				return e
			}
		}
	}
}

func (s *session) rpcError(id json.RawMessage, code int, message string) error {
	return s.send(object{"jsonrpc": "2.0", "id": id, "error": object{"code": code, "message": message}})
}

var errMethod = errors.New("unknown method")
var identifier = regexp.MustCompile(`^[a-zA-Z_$][a-zA-Z0-9_$]*$`)

func (s *session) diagnose() error {
	for _, f := range s.w.Files {
		ds := append([]index.Diagnostic{}, f.Diagnostics...)
		var previous *index.Node
		for _, offer := range f.Sources {
			if offer.Switch != previous {
				ds = append(ds, offer.Diagnostic)
				previous = offer.Switch
			} else {
				ds[len(ds)-1].Message += " " + offer.Diagnostic.Message
			}
		}
		if ds == nil {
			ds = []index.Diagnostic{}
		}
		if err := s.send(object{"jsonrpc": "2.0", "method": "textDocument/publishDiagnostics", "params": object{"uri": uri(f.Path), "diagnostics": ds}}); err != nil {
			return err
		}
	}
	return nil
}
func (s *session) handle(method string, p params) (any, error) {
	switch method {
	case "initialize":
		root := path(p.RootURI)
		if root == "" && len(p.WorkspaceFolders) > 0 {
			root = path(p.WorkspaceFolders[0].URI)
		}
		if root == "" {
			root = p.RootPath
		}
		if root == "" {
			root = "."
		}
		root, e := filepath.Abs(root)
		if e != nil {
			return nil, e
		}
		s.open = make(map[string]bool)
		s.canCreate = slices.Contains(p.Capabilities.Workspace.WorkspaceEdit.ResourceOperations, "create")
		s.watch = p.Capabilities.Workspace.DidChangeWatchedFiles.DynamicRegistration
		s.w, e = index.Load(root)
		if e != nil {
			return nil, e
		}
		return object{"capabilities": object{"textDocumentSync": 1, "definitionProvider": true, "referencesProvider": true, "inlayHintProvider": true, "codeActionProvider": true, "hoverProvider": true, "documentSymbolProvider": true, "workspaceSymbolProvider": true, "renameProvider": true}}, nil
	case "shutdown":
		s.shutdown = true
		return nil, nil
	}
	if s.w == nil || s.shutdown {
		return nil, errors.New("server is inactive")
	}
	file := path(p.TextDocument.URI)
	f := s.w.Files[file]
	switch method {
	case "initialized":
		if s.watch {
			registration := object{"id": "tsp-sources", "method": "workspace/didChangeWatchedFiles", "registerOptions": object{"watchers": []object{{"globPattern": "**/*.{tsp,tspx}"}}}}
			if err := s.send(object{"jsonrpc": "2.0", "id": "register-tsp-sources", "method": "client/registerCapability", "params": object{"registrations": []object{registration}}}); err != nil {
				return nil, err
			}
		}
		return nil, s.diagnose()
	case "textDocument/didOpen":
		s.open[file] = true
		s.w.Set(file, p.TextDocument.Text)
	case "textDocument/didChange":
		for _, change := range p.ContentChanges {
			if change.Range != nil {
				return nil, errors.New("full document sync required")
			}
			s.w.Set(file, change.Text)
		}
	case "textDocument/didClose":
		delete(s.open, file)
		if err := s.reload(file, false); err != nil {
			return nil, err
		}
	case "workspace/didChangeWatchedFiles":
		for _, change := range p.Changes {
			path := path(change.URI)
			ext := filepath.Ext(path)
			rel, err := filepath.Rel(s.w.Root, path)
			if err != nil || !filepath.IsLocal(rel) || s.open[path] || (ext != ".tsp" && ext != ".tspx") {
				continue
			}
			if err = s.reload(path, change.Type == 3); err != nil {
				return nil, err
			}
		}
	case "workspace/symbol", "textDocument/documentSymbol":
		items := []object{}
		for _, sym := range s.w.Symbols {
			if method == "textDocument/documentSymbol" && sym.File != f || !strings.Contains(strings.ToLower(sym.Name), strings.ToLower(p.Query)) {
				continue
			}
			items = append(items, object{"name": sym.Name, "kind": symbolKind(sym.Kind), "location": location(sym.File, sym.NameNode)})
		}
		return items, nil
	default:
		if f == nil {
			return nil, nil
		}
		if method == "textDocument/inlayHint" {
			return s.w.InlayHints(f, p.Range), nil
		}
		if method == "textDocument/codeAction" {
			return s.sourceActions(f, p.Range), nil
		}
		if method == "textDocument/hover" {
			if hint := s.w.PipeHover(f, f.Doc.Offset(p.Position)); hint != "" {
				return object{"contents": object{"kind": "markdown", "value": hint}}, nil
			}
			for _, h := range f.Holes {
				at := f.Doc.Offset(p.Position)
				if f.Doc.Offset(h.Range.Start) <= at && at < f.Doc.Offset(h.Range.End) {
					return object{"contents": h.Message, "range": h.Range}, nil
				}
			}
		}
		n := f.At(p.Position)
		ds := f.Bindings[n]
		if method == "textDocument/rename" && n != nil {
			if files := s.unboundMemberFiles(n.Text); len(files) > 0 {
				return nil, fmt.Errorf("unresolved member %s in %s", n.Text, strings.Join(files, ", "))
			}
		}
		if len(ds) == 0 {
			return nil, nil
		}
		switch method {
		case "textDocument/hover":
			parts := []string{}
			for _, d := range ds {
				parts = append(parts, s.w.Hover(d))
			}
			return object{"contents": object{"kind": "markdown", "value": strings.Join(parts, "\n\n---\n\n")}, "range": f.Doc.Range(n)}, nil
		case "textDocument/definition":
			return []Location{location(ds[0].File, ds[0].NameNode)}, nil
		case "textDocument/references", "textDocument/rename":
			rename := method == "textDocument/rename"
			if rename && (len(ds) != 1 || !identifier.MatchString(p.NewName) || len(syntax.Parse("rename.tsp", "let "+p.NewName+" = 0;").Errors) != 0) {
				return nil, errors.New("rename requires one declaration and a valid identifier")
			}
			locs := []Location{}
			changes := map[string][]object{}
			for _, other := range s.w.Files {
				for _, id := range other.IDs {
					for _, target := range ds {
						if !rename && !p.Context.IncludeDeclaration && id == target.NameNode {
							continue
						}
						if contains(other.Bindings[id], target) {
							if rename && (target.Synthetic || target.Kind == "template" || len(other.Bindings[id]) > 1) {
								return nil, errors.New("rename would change an ambiguous reference or require moving a template file")
							}
							l := location(other, id)
							locs = append(locs, l)
							changes[l.URI] = append(changes[l.URI], object{"range": l.Range, "newText": p.NewName})
							break
						}
					}
				}
			}
			if rename {
				return object{"changes": changes}, nil
			}
			sort.SliceStable(locs, func(i, j int) bool { return locs[i].URI < locs[j].URI })
			return locs, nil
		default:
			return nil, errMethod
		}
	}
	s.w.Rebuild()
	return nil, s.diagnose()
}
func (s *session) unboundMemberFiles(oldName string) []string {
	var files []string
	for _, doc := range s.w.Files {
		for _, n := range doc.IDs {
			if n.Text != oldName || len(doc.Bindings[n]) != 0 {
				continue
			}
			p := n.Parent
			member := (p.Kind == "member" || p.Kind == "shorthand") && n.Field == "name"
			qualifiedType := p.Kind == "type_expression" && len(p.Children) > 2 && p.Children[1].Text == "." && p.Children[2] == n
			if member || qualifiedType {
				files = append(files, doc.RelativePath)
				break
			}
		}
	}
	sort.Strings(files)
	return files
}

func (s *session) reload(file string, deleted bool) error {
	if !deleted {
		b, err := os.ReadFile(file)
		if err == nil {
			s.w.Set(file, string(b))
			return nil
		}
		if !os.IsNotExist(err) {
			return err
		}
	}
	delete(s.w.Files, file)
	return s.send(object{"jsonrpc": "2.0", "method": "textDocument/publishDiagnostics", "params": object{"uri": uri(file), "diagnostics": []any{}}})
}
func contains(ds []*index.Symbol, s *index.Symbol) bool {
	for _, d := range ds {
		if d == s {
			return true
		}
	}
	return false
}
func location(f *index.File, n *syntax.Node) Location { return Location{uri(f.Path), f.Doc.Range(n)} }
func symbolKind(kind string) int {
	switch kind {
	case "class":
		return 5
	case "method":
		return 6
	case "property":
		return 7
	case "enum":
		return 10
	case "interface":
		return 11
	case "function", "flow", "sequence":
		return 12
	case "enum_member":
		return 22
	case "record", "struct":
		return 23
	}
	return 13
}
