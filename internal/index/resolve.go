package index

import (
	"path/filepath"
	"sort"
	"strings"
)

func (w *Workspace) exported(ns, name string) []*Symbol {
	var out []*Symbol
	for _, s := range w.ByName[name] {
		if s.Scope == nil && s.Owner == nil && s.File.namespaceAt(s.NameNode) == ns && s.Kind != "alias" && s.Kind != "none" {
			out = append(out, s)
		}
	}
	return out
}
func (w *Workspace) visible(f *File, n *Node, name string) []*Symbol {
	ds, _ := w.resolveName(f, n, name, false)
	return ds
}

// A qualified head can designate either a binding or a namespace at this level.
func (w *Workspace) resolveName(f *File, n *Node, name string, allowNamespace bool) ([]*Symbol, string) {
	best := int(^uint(0) >> 1)
	var result []*Symbol
	for _, s := range w.ByName[name] {
		if s.File != f || s.Scope == nil || !within(n, s.Scope) {
			continue
		}
		if s.Kind == "parameter" && s.Owner != nil && s.Owner.Kind == "class" && ancestor(n, "method") != nil {
			continue
		}
		if (s.Kind == "let" || s.Kind == "const") && s.NameNode.Start > n.Start {
			continue
		}
		width := s.Scope.End - s.Scope.Start
		if width < best {
			best = width
			result = nil
		}
		if width == best {
			result = append(result, s)
		}
	}
	if len(result) > 0 {
		return result, ""
	}
	for p := n.Parent; p != nil; p = p.Parent {
		if p.Kind != "aggregate" && p.Kind != "enum_declaration" {
			continue
		}
		for _, d := range w.ByName[name] {
			if d.File == f && d.Scope == nil && d.Owner != nil && d.Owner.Decl == p {
				return []*Symbol{d}, ""
			}
		}
	}
	dir := filepath.Dir(f.Path)
	for ns := f.namespaceAt(n); ; ns = parentNamespace(ns) {
		if ds := w.exported(ns, name); len(ds) > 0 {
			return ds, ""
		}
		if ds := w.aliasOrImport(f, ns, name); len(ds) > 0 {
			return ds, ""
		}
		// Follow physical scope files. A block adds namespace levels without
		// adding folders, so defer an ancestor's scope until reaching its level.
		for dir != "" {
			scope := w.Files[filepath.Join(dir, "scope.tsp")]
			if scope != nil && scope.folder != ns && (scope.folder == "" || strings.HasPrefix(ns, scope.folder+".")) {
				break
			}
			if scope != nil {
				if ds := w.aliasOrImport(scope, scope.Namespace, name); len(ds) > 0 {
					return ds, ""
				}
			}
			if dir == w.Root || dir == filepath.Dir(dir) {
				dir = ""
			} else {
				dir = filepath.Dir(dir)
			}
		}
		candidate := strings.Trim(ns+"."+name, ".")
		if allowNamespace && w.namespaces[candidate] {
			return nil, candidate
		}
		if ns == "" {
			break
		}
	}
	return nil, ""
}

func (w *Workspace) aliasOrImport(f *File, ns, name string) []*Symbol {
	for _, s := range w.ByName[name] {
		if s.File == f && s.Kind == "alias" && s.Scope == nil && s.Owner == nil && f.namespaceAt(s.NameNode) == ns {
			return []*Symbol{s}
		}
	}
	if imported, ok := f.Imports[ns+"#"+name]; ok {
		return w.exported(imported, name)
	}
	return nil
}

func arguments(n *Node) []*Node {
	var args []*Node
	if n != nil {
		for _, c := range n.Children {
			switch c.Kind {
			case "(", ")", ",", "comment":
			default:
				args = append(args, c)
			}
		}
	}
	return args
}

// callArguments includes the value supplied implicitly to a pipe stage.
func callArguments(call *Node) []*Node {
	args := arguments(call.First("arguments"))
	if !isPipe(call.Parent) || call.Field != "right" {
		return args
	}
	for _, arg := range args {
		if arg.Kind == "binary" && val(arg.Child("operator")) == "=" {
			arg = arg.Child("right")
		}
		if val(arg) == "_" {
			return args
		}
	}
	return append([]*Node{call.Parent.Child("left")}, args...)
}

func simpleType(t string) string {
	t = strings.TrimLeft(t, "?!")
	if i := strings.IndexAny(t, "[<("); i >= 0 {
		t = t[:i]
	}
	return t
}
func (w *Workspace) typeOf(f *File, n *Node, depth int) string {
	if n == nil || depth > 20 {
		return ""
	}
	switch n.Kind {
	case "as_expression":
		return "?" + val(n.Child("type"))
	case "hole":
		return val(n.Child("type"))
	case "string", "template":
		return "str"
	case "number":
		if len(n.Text) == 10 && n.Text[4] == '-' && n.Text[7] == '-' {
			return "date"
		}
		if strings.Contains(n.Text, ".") {
			return "float"
		}
		return "int"
	case "tuple":
		return w.typeOf(f, n.Children[1], depth+1)
	case "array":
		if len(n.Children) > 2 {
			return "list[" + w.typeOf(f, n.Children[1], depth+1) + "]"
		}
		return "list"
	case "object":
		return "dict"
	case "catch_expression":
		return w.typeOf(f, n.Children[0], depth+1)
	case "subscript":
		return elementType(w.typeOf(f, n.Children[0], depth+1))
	case "inline_flow":
		if b := n.First("block"); b != nil && len(b.Children) > 2 {
			return w.typeOf(f, b.Children[len(b.Children)-2], depth+1)
		}
	case "binary":
		if isPipe(n) {
			return w.pipeType(f, n, depth)
		}
		return w.typeOf(f, n.Child("left"), depth+1)
	case "with_expression", "where_expression", "specialize":
		return w.typeOf(f, n.Children[0], depth+1)
	case "call":
		fn := n.Child("function")
		if fn != nil && fn.Kind == "identifier" {
			switch fn.Text {
			case "list", "set", "dict", "str", "int", "float", "date":
				return fn.Text
			case "sorted":
				args := arguments(n.First("arguments"))
				if len(args) > 0 {
					return w.typeOf(f, args[0], depth+1)
				}
			}
		}
		if fn != nil && fn.Kind == "member" {
			recv := w.typeOf(f, fn.Child("object"), depth+1)
			switch val(fn.Child("name")) {
			case "get", "First", "FirstOrDefault", "Last", "MaxBy", "MinBy":
				return elementType(recv)
			case "Where", "OrderBy", "ThenBy", "ThenByDescending", "OrderByDescending", "ToList", "Distinct":
				return recv
			case "values":
				return "list[" + elementType(recv) + "]"
			}
		}
		return w.typeOf(f, fn, depth+1)
	case "member", "shorthand":
		return w.typeOf(f, n.Child("name"), depth+1)
	case "unary", "ref_argument":
		if n.First("typeof") != nil {
			return "type"
		}
		return w.typeOf(f, n.Children[len(n.Children)-1], depth+1)
	case "literal":
		if n.Text == "None" {
			return "None"
		}
		return "bool"
	case "identifier":
		if n.Text == "_" {
			if args := ancestor(n, "arguments"); args != nil && args.Parent.Kind == "call" && isPipe(args.Parent.Parent) && args.Parent.Field == "right" {
				return w.typeOf(f, args.Parent.Parent.Child("left"), depth+1)
			}
			if branch := ancestor(n, "flow_if"); branch != nil && isPipe(branch.Parent) && within(n, branch.Child("condition")) {
				return w.typeOf(f, branch.Parent.Child("left"), depth+1)
			}
		}
		if n.Text == "this" || n.Text == "Self" {
			for _, s := range w.Symbols {
				if s.File == f && (s.Decl.Kind == "aggregate" || s.Decl.Kind == "enum_declaration") && within(n, s.Decl) {
					return qualified(s)
				}
			}
		}
		defs := f.Bindings[n]
		if len(defs) == 0 {
			return ""
		}
		s := defs[0]
		if s.Type != "" {
			if target := typeNameNode(s.Decl.Child("type")); target != nil {
				if ds := s.File.Bindings[target]; len(ds) == 1 {
					switch ds[0].Kind {
					case "enum", "struct", "record", "class", "trait", "interface":
						return qualified(ds[0])
					}
				}
			}
			return strings.TrimLeft(s.Type, "?!")
		}
		switch s.Kind {
		case "type parameter":
			return "type"
		case "enum_member":
			if s.Owner != nil {
				return qualified(s.Owner)
			}
		case "enum", "record", "struct", "class", "module", "interface", "trait":
			return qualified(s)
		case "alias":
			return val(s.Decl.First("type_expression"))
		case "pattern":
			if payload := ancestor(s.NameNode, "payload_pattern"); payload != nil {
				return payloadType(s.File, s.NameNode, payload)
			}
			if names := ancestor(s.NameNode, "names"); names != nil {
				loop := names.Parent
				for i, c := range loop.Children {
					if c.Kind == "in" && i+1 < len(loop.Children) {
						return elementType(w.typeOf(f, loop.Children[i+1], depth+1))
					}
				}
			}
		case "parameter":
			if l := ancestor(s.NameNode, "lambda"); l != nil && l.Parent.Kind == "arguments" {
				call := l.Parent.Parent
				if pipe := call.Parent; isPipe(pipe) && call.Field == "right" {
					fn := call.Child("function")
					if fn != nil && len(f.Bindings[fn]) == 0 {
						switch fn.Text {
						case "fold":
							params := l.Child("params")
							args := arguments(l.Parent)
							if params != nil && params.First("identifier") == s.NameNode && len(args) > 0 {
								return w.typeOf(f, args[0], depth+1)
							}
							fallthrough
						case "map", "filter", "parallel":
							return elementType(w.typeOf(f, pipe.Child("left"), depth+1))
						}
					}
				}
				fn := l.Parent.Parent.Child("function")
				if fn != nil && fn.Kind == "member" {
					return elementType(w.typeOf(f, fn.Child("object"), depth+1))
				}
			}
		case "let", "const", "node", "constructor local":
			for i, c := range s.Decl.Children {
				if c.Text == "=" && i+1 < len(s.Decl.Children) {
					return w.typeOf(s.File, s.Decl.Children[i+1], depth+1)
				}
			}
		}
	}
	return ""
}
func (w *Workspace) lookup(f *File, n *Node) []*Symbol {
	p := n.Parent
	if p.Kind == "binary" && n.Field == "left" && p.Parent.Kind == "object" && val(p.Child("operator")) == "=" {
		if a := w.expected(f, p.Parent, 0).field(n.Text); a.node != nil {
			return a.file.Bindings[a.node.Parent.Child("name")]
		}
	}
	if p.Kind == "binary" && n.Field == "left" && val(p.Child("operator")) == "=" && p.Parent.Kind == "arguments" {
		if call := p.Parent.Parent; call.Kind == "call" {
			target := call.Child("function")
			if target != nil && target.Kind == "member" {
				target = target.Child("name")
			}
			for _, s := range f.Bindings[target] {
				if params := s.Decl.First("parameters"); params != nil {
					for _, param := range params.Children {
						if param.Kind == "parameter" && val(param.Child("name")) == n.Text {
							return s.File.Bindings[param.Child("name")]
						}
					}
				}
			}
		}
	}
	if n.Text == "Self" && (p.Kind == "type_expression" || n.Field == "function" || n.Field == "object") {
		if a := ancestor(n, "aggregate"); a != nil {
			return f.Bindings[a.Child("name")]
		}
	}
	if p.Kind == "selection" && n.Field != "object" {
		owners := w.owners(f, n, w.typeOf(f, p.Child("object"), 0), 0)
		for _, s := range w.ByName[n.Text] {
			if owners[s.Owner] && s.Kind == "property" {
				return []*Symbol{s}
			}
		}
		return nil
	}
	if p.Kind == "namespace_path" || ancestor(n, "settings_block") != nil {
		return nil
	}
	if p.Kind == "path" {
		if p.Parent.Kind == "jsx_element" && n == p.Children[0] {
			return w.visible(f, n, n.Text)
		}
		return nil
	}
	if p.Kind == "type_expression" && len(p.Children) >= 3 && p.Children[1].Text == "." && n == p.Children[2] {
		qualifier := p.Children[0].Text
		if ns, ok := w.namespacePath(f, n, qualifier); ok {
			return w.exported(ns, n.Text)
		}
		owners := w.owners(f, n, qualifier, 0)
		var ds []*Symbol
		for _, s := range w.ByName[n.Text] {
			if s.Owner != nil && owners[s.Owner] && s.Scope == nil {
				ds = append(ds, s)
			}
		}
		return ds
	}
	if p.Kind == "shorthand" {
		if ds, enum := w.enumShorthand(f, n); enum {
			return ds
		}
		prefix := p.Children[0].Text
		if p.Parent.Kind == "member" && w.namespaces[absoluteName(f.namespaceAt(n), p.Text)] {
			return nil
		}
		return w.exported(absoluteName(f.namespaceAt(n), prefix), n.Text)
	}
	if p.Kind == "member" && n.Field == "name" {
		obj := p.Child("object")
		if obj == nil {
			return nil
		}
		if obj.Kind == "literal" && obj.Text == "None" {
			var reasons []*Symbol
			for _, s := range w.ByName[n.Text] {
				if s.Kind == "none" {
					reasons = append(reasons, s)
				}
			}
			return reasons
		}
		if !w.claimedEnumPath(f, obj) {
			if ns, ok := w.namespacePath(f, n, obj.Text); ok {
				return w.exported(ns, n.Text)
			}
		}
		if a := expressionAnnotation(f, obj).field(n.Text); a.node != nil {
			return a.file.Bindings[a.node.Parent.Child("name")]
		}
		owners := w.owners(f, n, simpleType(w.typeOf(f, obj, 0)), 0)
		var out []*Symbol
		for _, s := range w.ByName[n.Text] {
			if s.Scope == nil && s.Owner != nil && owners[s.Owner] {
				out = append(out, s)
			}
		}
		return out
	}
	if globalPrefix(n) {
		return nil
	}
	if p.Kind == "member" && n.Field == "object" || p.Kind == "type_expression" && p.Parent != nil && p.Parent.First(".") != nil {
		if _, ns := w.resolveName(f, n, n.Text, true); ns != "" {
			return nil
		}
	}
	if ds := w.visible(f, n, n.Text); len(ds) > 0 {
		return ds
	}
	return nil
}
func (w *Workspace) rank(f *File, n *Node, defs []*Symbol) []*Symbol {
	if len(defs) < 2 {
		return defs
	}
	callee := n
	if n.Parent.Kind == "member" || n.Parent.Kind == "shorthand" {
		callee = n.Parent
	}
	call := callee.Parent
	if call.Kind != "call" || call.Child("function") != callee {
		return defs
	}
	args := callArguments(call)
	scores := map[*Symbol]int{}
	for _, s := range defs {
		scores[s] = w.callScore(f, s, args)
	}
	out := append([]*Symbol(nil), defs...)
	sort.SliceStable(out, func(i, j int) bool { return scores[out[i]] > scores[out[j]] })
	if best := scores[out[0]]; best >= 100 {
		for i, s := range out {
			if scores[s] < best {
				return out[:i]
			}
		}
	}
	return out
}

const builtins = " type copy avg permutations callable record regex abs int uint float bool str bytes decimal instant date time datetime duration uuid json list dict set tuple stream many vector vec2 vec3 vec4 mat2 mat3 mat4 u8 u16 u32 u64 u128 i8 i16 i32 i64 i128 f16 f32 f64 void Promise Mutex RwLock Atomic Channel Task Iterator Option Ref texture2d sampler range registry Result patch len sorted sum max min open now log reflect nameof getattr hasattr setattr skip map filter batch count parallel barrier atomicAdd mix clamp normalize dot distance smoothstep ceil_div pad embed orthographic history similar_to print Some Err Ok raw flatten partial pack unpack sizeof labels cosine norm format enumerate zip any all take fold merge true false None Self this _ error panic break continue "

func known(n *Node, f *File, w *Workspace) bool {
	if n.Parent.Kind == "pipe_branch" && n.Field == "name" {
		return true
	}
	if n.Parent.Kind == "shorthand" {
		if _, enum := w.enumShorthand(f, n); enum {
			return false
		}
	}
	if n.Parent.Kind == "none_declaration" && n.Field == "name" {
		return true
	}
	if n.Parent.Kind == "object_field" && n.Field == "name" {
		return true
	}
	if n.Parent.Kind == "path" && n.Parent.Parent.Kind == "jsx_element" {
		return len(n.Text) > 0 && n.Text[0] >= 'a' && n.Text[0] <= 'z'
	}
	if n.Parent.Kind == "jsx_attribute" && n == n.Parent.Children[0] {
		return true
	}
	if n.Parent.Kind == "namespace_path" || ancestor(n, "settings_block") != nil {
		return true
	}
	if n.Parent.Kind == "shorthand" || n.Parent.Kind == "member" || n.Parent.Kind == "type_expression" {
		if _, ok := w.namespacePath(f, n, n.Parent.Text); ok && (n.Parent.Text != "global" || globalPrefix(n)) {
			return true
		}
	}
	if globalPrefix(n) {
		return true
	}
	if n.Parent.Kind == "path" || n.Parent.Kind == "attribute" || n.Text == "__template" {
		return true
	}
	if n.Parent.Kind == "member" && n.Field == "name" {
		obj := n.Parent.Child("object")
		if obj != nil && !w.claimedEnumPath(f, obj) {
			if _, ok := w.namespacePath(f, n, obj.Text); ok {
				return false
			}
		}
		return w.intrinsicMember(f, n)
	}
	if strings.Contains(builtins, " "+n.Text+" ") {
		return true
	}
	if n.Parent.Kind == "pair" && n.Parent.Children[0] == n {
		return true
	}
	if n.Parent.Kind == "binary" && val(n.Parent.Child("operator")) == "=" && n.Field == "left" && n.Parent.Parent.Kind == "arguments" {
		return true
	}
	if n.Parent.Kind != "type_expression" && n.Parent.Kind != "member" {
		return false
	}
	prefix := n.Text
	if n.Parent.Kind == "type_expression" {
		prefix = n.Parent.Text
	}
	if prefix == "global" {
		return globalPrefix(n)
	}
	_, ok := w.namespacePath(f, n, prefix)
	return ok
}

// elementType extracts a collection value while preserving nested type arguments.
func elementType(t string) string {
	i := strings.IndexAny(t, "[<")
	if i < 0 || len(t) <= i+2 {
		return ""
	}
	body := t[i+1 : len(t)-1]
	depth := 0
	for j, c := range body {
		switch c {
		case '[', '(', '<':
			depth++
		case ']', ')', '>':
			depth--
		case ',':
			if depth == 0 && t[:i] == "dict" {
				return strings.TrimSpace(body[j+1:])
			}
		}
	}
	return strings.TrimSpace(body)
}

// Members supplied by the language have no source location. Only recognize them
// on a receiver of the corresponding type; a misspelled application member warns.
func (w *Workspace) intrinsicMember(f *File, n *Node) bool {
	obj := n.Parent.Child("object")
	if obj == nil {
		return false
	}
	if obj.Kind == "literal" && obj.Text == "None" {
		return false
	}
	t := simpleType(w.typeOf(f, obj, 0))
	methods := ""
	switch t {
	case "list", "set", "dict", "many", "stream":
		methods = "Any All Count Where OrderBy OrderByDescending ThenBy ThenByDescending First FirstOrDefault Last Distinct GroupBy ToList Min Max MaxBy MinBy Select Sum every"
	case "str":
		methods = "lower upper split join startswith endswith startsWith endsWith trim strip replace count index find contains"
	case "date", "instant", "datetime":
		methods = "year month day days isoformat"
	case "vec2", "vec3", "vec4":
		methods = "x y z w xy xyz"
	}
	switch t {
	case "list", "many":
		methods += " append extend index remove reverse sort"
	case "dict":
		methods += " get items keys values setdefault update"
	case "set":
		methods += " add update intersection difference union discard"
	}
	switch obj.Kind {
	case "identifier":
		if obj.Text == "regex" {
			methods += " search match findall sub fullmatch"
		}
	}
	owners := w.owners(f, n, t, 0)
	for sym := range owners {
		if sym.Kind == "enum" {
			methods += " value tag name cases parse tryFrom jsonSchema"
			break
		}
	}
	return (methods == "" && len(owners) == 0) || strings.Contains(" "+methods+" ", " "+n.Text+" ")
}

func qualified(s *Symbol) string {
	if s.Owner != nil {
		return qualified(s.Owner) + "." + s.Name
	}
	return strings.Trim(s.File.namespaceAt(s.NameNode)+"."+s.Name, ".")
}
func (w *Workspace) owners(f *File, n *Node, t string, depth int) map[*Symbol]bool {
	out := map[*Symbol]bool{}
	if strings.HasPrefix(t, ".") || strings.HasPrefix(t, "global.") {
		t = absoluteName(f.namespaceAt(n), t)
	} else if i := strings.LastIndexByte(t, '.'); i >= 0 {
		if ns, ok := w.namespacePath(f, n, t[:i]); ok {
			t = strings.Trim(ns+t[i:], ".")
		}
	}
	if t == "" || depth > 8 {
		return out
	}
	name := t
	if i := strings.LastIndexByte(t, '.'); i >= 0 {
		name = t[i+1:]
	}
	ds := w.ByName[name]
	if name == t {
		ds = w.visible(f, n, name)
	}
	for _, s := range ds {
		if name != t && qualified(s) != t {
			continue
		}
		switch s.Kind {
		case "alias", "type":
			rhs := s.Decl.First("type_expression")
			if rhs != nil {
				for target := range w.owners(s.File, s.NameNode, simpleType(rhs.Text), depth+1) {
					out[target] = true
				}
			}
		case "enum", "class", "interface", "record", "trait", "struct", "module":
			out[s] = true
			if s.Template != nil {
				out[s.Template] = true
			}
		}
	}
	return out
}

type argumentMatch struct{ value, param *Node }

func matchArguments(s *Symbol, args []*Node) ([]argumentMatch, bool) {
	params := arguments(s.Decl.First("parameters"))
	named := map[string]*Node{}
	var positional []*Node
	var keywords *Node
	keywordOnly := false
	for _, p := range params {
		if p.Kind == "*" {
			keywordOnly = true
			continue
		}
		if p.Kind != "parameter" || p.First("context") != nil {
			continue
		}
		if p.First("**") != nil {
			keywords = p
			keywordOnly = true
			continue
		}
		named[val(p.Child("name"))] = p
		if !keywordOnly {
			positional = append(positional, p)
		}
		if p.First("*") != nil {
			keywordOnly = true
		}
	}
	used := map[*Node]bool{}
	next := 0
	var matches []argumentMatch
	for _, arg := range args {
		var p *Node
		if arg.Kind == "binary" && val(arg.Child("operator")) == "=" {
			p = named[val(arg.Child("left"))]
			if p == nil {
				p = keywords
			}
			arg = arg.Child("right")
		} else if next < len(positional) {
			p = positional[next]
			if p.First("*") == nil {
				next++
			}
		}
		if p != nil && p == keywords {
			continue
		}
		if p == nil || arg == nil || used[p] && p.First("*") == nil {
			return nil, false
		}
		used[p] = true
		matches = append(matches, argumentMatch{arg, p})

	}
	for _, p := range named {
		if !used[p] && p.First("=") == nil && p.First("*") == nil && p.First("**") == nil {
			return nil, false
		}
	}
	return matches, true
}

// Rank only declarations accepting the call shape.
func (w *Workspace) callScore(f *File, s *Symbol, args []*Node) int {
	matches, ok := matchArguments(s, args)
	if !ok {
		return -100
	}
	score := 0
	for _, match := range matches {
		p, arg := match.param, match.value
		if (p.First("ref") != nil) != (arg.Kind == "ref_argument") {
			return -100
		}
		t := w.typeOf(f, arg, 0)
		if t == "" && arg.Kind == "identifier" {
			if ds := w.visible(f, arg, arg.Text); len(ds) == 1 {
				t = ds[0].Type
			}
		}
		want := w.baseType(s.File, p, val(p.Child("type")))
		t = w.baseType(f, arg, t)
		if t != "" {
			if t == want || strings.HasSuffix(t, "."+want) {
				score += 2
			} else if t == "int" && len(want) > 1 && (want[0] == 'u' || want[0] == 'i') && want[1] >= '0' && want[1] <= '9' {
				score++
			} else if (strings.Contains(builtins, " "+want+" ") || len(w.owners(s.File, p, want, 0)) > 0) && strings.Contains(builtins, " "+t+" ") {
				return -1
			}
		}
	}
	return 100 + score
}

func (w *Workspace) baseType(f *File, n *Node, t string) string {
	seen := map[*Symbol]bool{}
	for t != "" {
		ds := w.visible(f, n, t)
		if len(ds) != 1 {
			break
		}
		s := ds[0]
		if seen[s] || (s.Kind != "alias" && s.Kind != "newtype" && s.Kind != "type") {
			break
		}
		seen[s] = true
		t = val(s.Decl.First("type_expression"))
		f = s.File
		n = s.NameNode
	}
	return t
}

func (w *Workspace) tiedCall(f *File, n *Node, ds []*Symbol) bool {
	callee := n
	if n.Parent.Kind == "member" || n.Parent.Kind == "shorthand" {
		callee = n.Parent
	}
	call := callee.Parent
	if call.Kind != "call" || call.Child("function") != callee {
		return false
	}
	args := callArguments(call)
	first := w.callScore(f, ds[0], args)
	for _, arg := range args {
		if arg.Kind == "binary" && val(arg.Child("operator")) == "=" {
			arg = arg.Child("right")
		}
		if arg == nil {
			continue
		}
		if arg.Kind == "hole" && arg.Child("type") == nil {
			return false
		}
	}
	return first >= 100 && first == w.callScore(f, ds[1], args)
}

func payloadType(f *File, binding, payload *Node) string {
	target := payload.Children[0]
	if target.Kind == "member" || target.Kind == "shorthand" {
		target = target.Child("name")
	}
	ds := f.Bindings[target]
	if len(ds) != 1 {
		return ""
	}
	params := arguments(ds[0].Decl.First("parameters"))
	for i, arg := range arguments(payload.First("tuple_pattern")) {
		if i < len(params) && arg.First("match_pattern") == binding.Parent {
			return val(params[i].Child("type"))
		}
	}
	return ""
}

func globalPrefix(n *Node) bool {
	if n.Text != "global" {
		return false
	}
	p := n.Parent
	if p.Kind == "member" {
		return n.Field == "object"
	}
	return p.Kind == "type_expression" && p.Parent != nil && p.Parent.Kind == "type_expression" && p.Parent.Children[0] == p && p.Parent.First(".") != nil
}
