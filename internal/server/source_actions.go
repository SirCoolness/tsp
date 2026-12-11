package server

import (
	"github.com/SirCoolness/tsp/internal/index"
	"github.com/SirCoolness/tsp/internal/syntax"
	"path/filepath"
	"strings"
)

func insert(pos syntax.Position, text string) object {
	return object{"range": syntax.Range{Start: pos, End: pos}, "newText": text}
}

func (s *session) sourceActions(f *index.File, span syntax.Range) []object {
	actions := []object{}
	start, end := f.Doc.ClampedOffset(span.Start), f.Doc.ClampedOffset(span.End)
	for _, o := range f.Sources {
		r := o.Diagnostic.Range
		if end < f.Doc.Offset(r.Start) || start > f.Doc.Offset(r.End) {
			continue
		}
		first := o.Switch.First("switch_arm")
		if first == nil {
			continue
		}
		before := f.Doc.Text[:first.Start]
		line := before[strings.LastIndexByte(before, '\n')+1:]
		separator := " "
		if strings.TrimSpace(line) == "" {
			separator = "\n" + line
		}
		arm := "let " + o.Parameter + ": " + o.Type + " => " + o.Adapter + "(" + o.Parameter + ")," + separator
		edits := []object{insert(f.Doc.Pos(first.Start), arm)}
		title := "Add an arm for " + o.Type
		if o.Widen != nil {
			title = "Add " + o.Type + " to the flow input and insert its arm"
			edits = append(edits, insert(f.Doc.Pos(o.Widen.End), " | "+o.Type))
		}
		actions = append(actions, object{"title": title, "kind": "quickfix", "edit": object{"changes": object{uri(f.Path): edits}}})
		if edit := s.ignoreSource(f, o.Type); edit != nil {
			actions = append(actions, object{"title": "Not a source: " + o.Type, "kind": "quickfix", "edit": edit})
		}
	}
	return actions
}

func (s *session) ignoreSource(f *index.File, t string) object {
	path := filepath.Join(filepath.Dir(f.Path), "scope.tsp")
	rel, err := filepath.Rel(s.w.Root, path)
	if err != nil || !filepath.IsLocal(rel) {
		return nil
	}
	scope := s.w.Files[path]
	text := "settings { hints.notSources = [" + t + "]; }\n"
	if scope == nil {
		if !s.canCreate {
			return nil
		}
		return object{"documentChanges": []object{
			{"kind": "create", "uri": uri(path)},
			{"textDocument": object{"uri": uri(path), "version": nil}, "edits": []object{insert(syntax.Position{}, text)}},
		}}
	}
	pos := scope.Doc.Pos(len(scope.Doc.Text))
	if len(scope.Doc.Text) > 0 && !strings.HasSuffix(scope.Doc.Text, "\n") {
		text = "\n" + text
	}
	if len(scope.Doc.Errors) > 0 {
		return nil
	}
	if first := scope.Root.First("settings_block"); first != nil {
		pos = scope.Doc.Pos(first.First("{").End)
		text = "\n    hints.notSources = [" + t + "];\n"
	}
	for _, block := range scope.Root.Children {
		if block.Kind != "settings_block" {
			continue
		}
		for _, setting := range block.Children {
			if setting.Kind != "setting" || setting.Child("key").Text != "hints.notSources" {
				continue
			}
			value := setting.Child("value")
			if value == nil || value.Kind != "array" {
				return nil
			}
			pos = scope.Doc.Pos(value.First("[").End)
			text = t + ", "
			return object{"changes": object{uri(path): []object{insert(pos, text)}}}
		}
	}
	return object{"changes": object{uri(path): []object{insert(pos, text)}}}
}
