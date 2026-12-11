package index

import (
	"fmt"
	"slices"
	"strings"
)

// firstSourceSwitch recognizes the input switch only at the entry to the flow.
func firstSourceSwitch(flow *Node, input string) *Node {
	block := flow.First("block")
	if block == nil {
		return nil
	}
	for _, n := range block.Children {
		if n.Kind == "comment" || n.Kind == "{" {
			continue
		}
		if n.Kind == "binary" && val(n.Child("operator")) == "=" {
			n = n.Child("right")
		}
		if isPipe(n) && val(n.Child("left")) == input {
			stage := n.Child("right")
			if stage != nil && stage.Kind == "flow_switch" && stage.Child("subject") == nil {
				return stage
			}
		}
		break
	}
	return nil
}

// Keep each union member in its declaring scope, including members reached
// through an imported alias. Cyclic aliases stop at the repeated declaration.
func sourceMembers(a annotation, visiting map[*Node]bool) []annotation {
	n := a.node
	if n == nil {
		return nil
	}
	if n.First("|") != nil {
		var out []annotation
		for _, c := range n.Children {
			if c.Kind == "type_expression" {
				out = append(out, sourceMembers(annotation{a.file, c}, visiting)...)
			}
		}
		return out
	}
	if ds := a.file.Bindings[typeNameNode(n)]; len(ds) == 1 && (ds[0].Kind == "type" || ds[0].Kind == "alias") && !visiting[ds[0].Decl] {
		if visiting == nil {
			visiting = map[*Node]bool{}
		}
		d := ds[0]
		visiting[d.Decl] = true
		members := sourceMembers(annotation{d.File, d.Decl.First("type_expression")}, visiting)
		delete(visiting, d.Decl)
		return members
	}
	return []annotation{a}
}

// A member-pattern switch or a catch-all is not a typed source contract.
func sourceArms(f *File, sw *Node, includeGuarded bool) ([]annotation, bool) {
	if sw == nil {
		return nil, false
	}
	var types []annotation
	allTyped := sw.First("switch_arm") != nil
	for _, arm := range sw.Children {
		if arm.Kind != "switch_arm" {
			continue
		}
		pat := arm.First("case_pattern")
		if pat == nil {
			return nil, false
		}
		bind := pat.First("match_pattern")
		if bind == nil || bind.Child("type") == nil {
			allTyped = false
			continue
		}
		if includeGuarded || arm.First("guard") == nil {
			types = append(types, sourceMembers(annotation{f, bind.Child("type")}, nil)...)
		}
	}
	return types, allTyped
}

func (w *Workspace) containsSource(types []annotation, f *File, n *Node, t string) bool {
	return slices.ContainsFunc(types, func(a annotation) bool {
		return w.sameSourceType(a.file, a.node, a.node.Text, f, n, t)
	})
}

func (w *Workspace) flowInputs() {
	for _, s := range w.Symbols {
		if s.Kind != "parameter" || s.Type != "" || s.Owner == nil || s.Owner.Kind != "flow" || s.Decl.Parent != s.Owner.Decl.First("parameters") {
			continue
		}
		f := s.File
		accepted, _ := sourceArms(f, firstSourceSwitch(s.Owner.Decl, s.Name), true)
		if len(accepted) == 0 {
			f.Diagnostics = append(f.Diagnostics, Diagnostic{"flow-input", f.Doc.Range(s.NameNode), 1, "an untyped input needs a type switch at the start of its flow"})
			continue
		}
		var names []string
		for _, a := range accepted {
			if !slices.Contains(names, a.node.Text) {
				names = append(names, a.node.Text)
			}
		}
		s.Type = strings.Join(names, " | ")
		s.Signature = s.Name + ": " + s.Type
		s.Owner.Doc = strings.TrimSpace(s.Owner.Doc + "\n\nInput: " + s.Type)
	}
}

func (w *Workspace) checkSourceCoverage(f *File, flow *Node) {
	if val(flow.Child("kind")) != "flow" {
		return
	}
	params := arguments(flow.First("parameters"))
	if len(params) == 0 {
		return
	}
	input := params[0]
	sw := firstSourceSwitch(flow, val(input.Child("name")))
	covered, typed := sourceArms(f, sw, false)
	if !typed {
		return
	}
	for _, want := range sourceMembers(annotation{f, input.Child("type")}, nil) {
		if !w.containsSource(covered, want.file, want.node, want.node.Text) {
			f.Diagnostics = append(f.Diagnostics, Diagnostic{"missing-arm", f.Doc.Range(sw.First("switch")), 1, fmt.Sprintf("%s's switch has no arm for %s", val(flow.Child("name")), want.node.Text)})
		}
	}
}

func armValue(n *Node) *Node {
	for i := len(n.Children) - 1; i >= 0; i-- {
		c := n.Children[i]
		switch c.Kind {
		case "}", ",", ";", "comment":
			continue
		}
		return c
	}
	return nil
}

// Resolve a point-free predicate like a call with the pipe's input argument.
func (w *Workspace) branchPredicates(f *File) {
	f.Root.Walk(func(n *Node) {
		if n.Kind != "flow_if" || !isPipe(n.Parent) {
			return
		}
		args := arguments(n.Child("condition"))
		if len(args) != 1 || args[0].Kind != "identifier" || args[0].Text == "_" {
			return
		}
		p := args[0]
		input := n.Parent.Child("left")
		var best []*Symbol
		score := 99
		for _, s := range f.Bindings[p] {
			if s.Kind != "function" {
				return
			}
			if s.Type != "" && strings.TrimPrefix(s.Type, "!") != "bool" {
				continue
			}
			v := w.callScore(f, s, []*Node{input})
			if v > score {
				score = v
				best = nil
			}
			if v >= 100 && v == score {
				best = append(best, s)
			}
		}
		if len(best) > 0 {
			f.Bindings[p] = best
		}
		if len(f.Bindings[p]) > 0 && len(best) == 0 {
			f.Diagnostics = append(f.Diagnostics, Diagnostic{"flow-predicate", f.Doc.Range(p), 1, "predicate must accept the piped value and return bool"})
		}
	})
}

type SourceOffer struct {
	Diagnostic               Diagnostic
	Switch                   *Node
	Type, Parameter, Adapter string
	// A written union must widen along with its switch.
	Widen *Node
}

func (w *Workspace) findSources() {
	for _, flow := range w.Symbols {
		if flow.Kind != "flow" {
			continue
		}
		params := arguments(flow.Decl.First("parameters"))
		if len(params) == 0 {
			continue
		}
		input := params[0]
		sw := firstSourceSwitch(flow.Decl, val(input.Child("name")))
		accepted, typed := sourceArms(flow.File, sw, true)
		if len(accepted) == 0 || !typed || w.setting(flow.File, "hints.sources") == "false" {
			continue
		}

		// Adapters produce the switch result consumed by the next stage.
		result := strings.TrimPrefix(w.stageType(flow.File, sw, "", false, 0), "!")
		if result == "" {
			continue
		}
		excluded := w.ignoredSources(flow.File)
		var offered []string
		for _, fn := range w.Symbols {
			if fn.Kind != "function" || fn.Scope != nil || fn.Owner != nil || fn.Decl.Parent.First("private") != nil {
				continue
			}
			sample := false
			for _, a := range fn.Decl.Parent.Children {
				if a.Kind == "attribute" && val(a.Child("name")) == "sample" {
					sample = true
				}
			}
			if sample || !w.sameSourceType(flow.File, sw, result, fn.File, fn.Decl, strings.TrimPrefix(fn.Type, "!")) {
				continue
			}
			var valueParams []*Node
			for _, p := range arguments(fn.Decl.First("parameters")) {
				if p.Kind == "parameter" && p.First("context") == nil {
					valueParams = append(valueParams, p)
				}
			}
			if len(valueParams) != 1 {
				continue
			}
			p := valueParams[0]
			if _, ok := matchArguments(fn, []*Node{p}); !ok {
				continue
			}
			if p.First("ref") != nil || p.First("*") != nil || p.First("**") != nil {
				continue
			}
			t := val(p.Child("type"))
			if typeNameNode(p.Child("type")) == nil {
				continue
			}
			// Qualify a source type or adapter that the flow has not imported.
			if ds := fn.File.Bindings[typeNameNode(p.Child("type"))]; len(ds) == 1 && !slices.Contains(w.visible(flow.File, sw, t), ds[0]) && !strings.HasPrefix(t, "global.") {
				t = "global." + qualified(ds[0])
			}
			covered := w.containsSource(accepted, fn.File, p.Child("type"), val(p.Child("type")))
			if covered || excluded[t] || slices.Contains(offered, t) {
				continue
			}
			adapter := fn.Name
			if !slices.Contains(w.visible(flow.File, sw, adapter), fn) {
				adapter = "global." + qualified(fn)
			}
			offer := SourceOffer{Diagnostic: Diagnostic{"flow-source", flow.File.Doc.Range(sw.First("switch")), 4, "add an arm for " + t + "?"}, Switch: sw, Type: t, Parameter: val(p.Child("name")), Adapter: adapter}
			if declared := input.Child("type"); declared != nil && !w.containsSource(sourceMembers(annotation{flow.File, declared}, nil), fn.File, p.Child("type"), val(p.Child("type"))) {
				offer.Widen = declared
			}
			flow.File.Sources = append(flow.File.Sources, offer)
			offered = append(offered, t)
		}
	}
}

func (w *Workspace) sameSourceType(f *File, n *Node, t string, g *File, m *Node, u string) bool {
	if t == "" || u == "" {
		return false
	}
	a, b := w.owners(f, n, t, 0), w.owners(g, m, u, 0)
	for s := range a {
		if b[s] {
			return true
		}
	}
	if len(a) != 0 || len(b) != 0 {
		return false
	}
	if n.Kind == "type_expression" && n.Text == t {
		t = sourceSpelling(f, n)
	}
	if m.Kind == "type_expression" && m.Text == u {
		u = sourceSpelling(g, m)
	}
	return t == u
}

// Compare compound type syntax without trivia and qualify resolved names.
func sourceSpelling(f *File, n *Node) string {
	if n.Kind == "type_expression" {
		if ds := f.Bindings[typeNameNode(n)]; len(ds) == 1 {
			return qualified(ds[0])
		}
	}
	if len(n.Children) == 0 {
		return n.Text
	}
	var b strings.Builder
	for _, c := range n.Children {
		if c.Kind != "comment" {
			b.WriteString(sourceSpelling(f, c))
		}
	}
	return b.String()
}

// Check calls against the contract the flow's first source switch establishes.
func (w *Workspace) checkFlowCall(f *File, call *Node) {
	defs := f.Bindings[typeNameNode(call.Child("function"))]
	if len(defs) != 1 || defs[0].Kind != "flow" {
		return
	}
	flow := defs[0]
	params := arguments(flow.Decl.First("parameters"))
	if len(params) == 0 {
		return
	}
	input := params[0]
	sw := firstSourceSwitch(flow.Decl, val(input.Child("name")))
	if sw == nil {
		return
	}
	accepted, typed := sourceArms(flow.File, sw, true)
	if !typed {
		return
	}
	if declared := input.Child("type"); declared != nil {
		accepted = sourceMembers(annotation{flow.File, declared}, nil)
	}
	matches, ok := matchArguments(flow, callArguments(call))
	if !ok || len(accepted) == 0 {
		return
	}
	for _, m := range matches {
		if m.param != input {
			continue
		}
		got := w.typeOf(f, m.value, 0)
		if got == "" {
			return
		}
		if a := expressionAnnotation(f, m.value); a.node != nil && a.node.Text == got {
			for _, part := range sourceMembers(a, nil) {
				if !w.containsSource(accepted, part.file, part.node, part.node.Text) {
					f.Diagnostics = append(f.Diagnostics, Diagnostic{"flow-argument", f.Doc.Range(m.value), 1, flow.Name + " does not accept " + part.node.Text})
					return
				}
			}
			continue
		}
		for _, part := range strings.Split(got, " | ") {
			if !w.containsSource(accepted, f, m.value, part) {
				f.Diagnostics = append(f.Diagnostics, Diagnostic{"flow-argument", f.Doc.Range(m.value), 1, flow.Name + " does not accept " + part})
				return
			}
		}
	}
}
