package index

import "strings"

func isPipe(n *Node) bool {
	return n != nil && n.Kind == "binary" && val(n.Child("operator")) == "|>"
}

func collectionType(kind, item string) string {
	if item == "" {
		return kind
	}
	return kind + "[" + item + "]"
}

func (w *Workspace) stageReturn(f *File, n *Node, depth int) string {
	if n == nil {
		return ""
	}
	if n.Kind == "lambda" {
		n = n.Children[len(n.Children)-1]
	}
	if n.Kind == "block" && len(n.Children) > 2 {
		n = n.Children[len(n.Children)-2]
	}
	if n.Kind == "call" {
		n = n.Child("function")
	}
	if ds := f.Bindings[typeNameNode(n)]; len(ds) == 1 && ds[0].Type != "" {
		return ds[0].Type
	}
	return w.typeOf(f, n, depth+1)
}

func (w *Workspace) pipeType(f *File, pipe *Node, depth int) string {
	source := w.typeOf(f, pipe.Child("left"), depth+1)
	if a := expressionAnnotation(f, pipe.Child("left")); a.node != nil && strings.HasPrefix(a.node.Text, "!") {
		source = a.node.Text
	}
	want := w.expected(f, pipe, depth).underlying()
	collect := want.node != nil && simpleType(want.node.Text) == "list"
	return w.stageType(f, pipe.Child("right"), source, collect, depth)
}

func (w *Workspace) stageType(f *File, stage *Node, source string, collect bool, depth int) string {
	if stage == nil || depth > 30 {
		return ""
	}
	if isPipe(stage) {
		first := w.stageType(f, stage.Child("left"), source, false, depth+1)
		return w.stageType(f, stage.Child("right"), first, collect, depth+1)
	}
	switch stage.Kind {
	case "block":
		return w.stageType(f, armValue(stage), source, collect, depth+1)
	case "flow_if", "flow_switch":
		var result string
		mayFail := strings.HasPrefix(source, "!")
		for _, child := range stage.Children {
			arm := child
			switch {
			case child.Kind == "switch_arm":
				arm = armValue(child)
			case child.Field == "then", child.Field == "otherwise":
			default:
				continue
			}
			t := w.stageType(f, arm, source, collect, depth+1)
			mayFail = mayFail || strings.HasPrefix(t, "!")
			if result == "" {
				result = strings.TrimPrefix(t, "!")
			}
		}
		if mayFail && result != "" {
			return "!" + result
		}
		return result
	}
	if stage.Kind == "tuple" {
		var branches []string
		mayFail := strings.HasPrefix(source, "!")
		for _, branch := range arguments(stage) {
			name := ""
			if branch.Kind == "pipe_branch" {
				name = val(branch.Child("name")) + ": "
				branch = branch.Child("stage")
			}
			t := w.stageType(f, branch, source, false, depth+1)
			if t == "" {
				return ""
			}
			mayFail = mayFail || strings.HasPrefix(t, "!")
			branches = append(branches, name+strings.TrimPrefix(t, "!"))
		}
		t := "(" + strings.Join(branches, ", ") + ")"
		if mayFail {
			t = "!" + t
		}
		return t
	}
	target := stage
	if stage.Kind == "call" {
		target = stage.Child("function")
	}
	if target == nil {
		return ""
	}
	item := elementType(strings.TrimPrefix(source, "!"))
	mayFail := strings.HasPrefix(source, "!")
	var result string
	// User-defined stages, including ones shadowing builtins, use their signature.
	if target.Kind != "identifier" || len(f.Bindings[target]) != 0 {
		result = w.stageReturn(f, target, depth)
	} else {
		switch target.Text {
		case "count", "len":
			result = "int"
		case "sum":
			result = item
		case "int", "str", "float", "bool":
			result = target.Text
		case "fold":
			args := arguments(stage.First("arguments"))
			if len(args) >= 2 {
				result = w.stageReturn(f, args[1], depth)
				if result == "" {
					result = w.typeOf(f, args[0], depth+1)
				}
			}
		case "dict":
			result = "dict"
		case "list":
			result = collectionType("list", item)
		case "flatten", "skip", "take", "filter", "map", "parallel", "batch":
			switch target.Text {
			case "flatten":
				item = elementType(item)
			case "batch":
				item = collectionType("list", item)
			case "filter", "map", "parallel":
				args := arguments(stage.First("arguments"))
				callback := 0
				if target.Text == "parallel" {
					callback = 1
				}
				var out string
				if callback < len(args) {
					out = w.stageReturn(f, args[callback], depth)
				}
				mayFail = mayFail || strings.HasPrefix(out, "!")
				if target.Text != "filter" {
					item = strings.TrimPrefix(out, "!")
				}
			}
			kind := "stream"
			if collect || mayFail && simpleType(source) == "list" {
				kind = "list"
			}
			result = collectionType(kind, item)
		default:
			result = w.stageReturn(f, target, depth)
		}
	}
	if mayFail && result != "" && !strings.HasPrefix(result, "!") {
		result = "!" + result
	}
	return result
}

func (w *Workspace) pipeDescription(f *File, pipe *Node) string {
	t := w.typeOf(f, pipe, 0)
	if t == "" {
		return "Pipe"
	}
	message := "Pipe result: `" + t + "`."
	stage := pipe.Child("right")
	if stage != nil && stage.Kind == "identifier" && stage.Text == "flatten" && len(f.Bindings[stage]) == 0 {
		message += " Flattens one level of nested lists."
	}
	if strings.HasPrefix(t, "!") {
		message += " Stops at the first stage error."
	}
	return message
}

// Match an operator or a built-in stage at the requested source position.
func (w *Workspace) PipeHover(f *File, offset int) string {
	var hit *Node
	var visit func(*Node)
	visit = func(n *Node) {
		if offset < n.Start || offset >= n.End {
			return
		}
		if isPipe(n) {
			stage := n.Child("right")
			if stage != nil && stage.Kind == "call" {
				stage = stage.Child("function")
			}
			op := n.Child("operator")
			if offset >= op.Start && offset < op.End || stage != nil && stage.Kind == "identifier" && len(f.Bindings[stage]) == 0 && offset >= stage.Start && offset < stage.End {
				hit = n
			}
		}
		for _, c := range n.Children {
			visit(c)
		}
	}
	visit(f.Root)
	if hit != nil {
		return w.pipeDescription(f, hit)
	}
	return ""
}
