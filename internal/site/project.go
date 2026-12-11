package site

import (
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"slices"
	"sort"
	"strings"
)

type project struct {
	files  []string
	pairs  []string
	roots  []string
	levels map[string]int
}

func discover(src fs.FS, name string, warn io.Writer) (project, error) {
	var p project
	files := map[string]bool{}
	directories := map[string][]string{}
	children := map[string][]string{}
	err := fs.WalkDir(src, ".", func(rel string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if rel != "." && strings.HasPrefix(d.Name(), ".") {
			if d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if d.IsDir() {
			if entries, err := fs.ReadDir(src, rel); err != nil {
				return err
			} else {
				sides := 0
				for _, entry := range entries {
					if entry.IsDir() && (entry.Name() == "original" || entry.Name() == "tsp") {
						sides++
					}
				}
				if sides == 2 {
					p.pairs = append(p.pairs, rel)
				}
			}
			return nil
		}
		ext := path.Ext(rel)
		source := ext == ".tsp" || ext == ".tspx" || ext == ".feature"
		for _, pair := range p.pairs {
			if strings.HasPrefix(rel, path.Join(pair, "original")+"/") && d.Name() != "files.json" {
				source = true
				break
			}
		}
		if !source {
			return nil
		}
		info, err := fs.Stat(src, rel)
		if err != nil && d.Type()&fs.ModeSymlink != 0 {
			fmt.Fprintf(warn, "skipped link %s: %v\n", rel, err)
			return nil
		}
		if err != nil {
			return err
		}
		if !info.Mode().IsRegular() {
			return nil
		}
		parent := path.Dir(rel)
		files[rel] = true
		for f := parent; f != "."; f = path.Dir(f) {
			if _, seen := directories[f]; seen {
				break
			}
			directories[f] = nil
			children[path.Dir(f)] = append(children[path.Dir(f)], f)
		}
		directories[parent] = append(directories[parent], rel)
		return nil
	})
	if err != nil {
		return p, err
	}
	if len(files) == 0 {
		return p, fmt.Errorf("no TSP files in the source folder")
	}
	sort.Strings(p.pairs)
	placed := map[string]bool{}
	var walk func(string) error
	walk = func(folder string) error {
		orderFile := path.Join(folder, "files.json")
		entries := []string{}
		b, err := fs.ReadFile(src, orderFile)
		if err == nil {
			var raw []any
			if json.Unmarshal(b, &raw) != nil || raw == nil {
				return fmt.Errorf("%s must be a JSON list of names", orderFile)
			}
			for _, v := range raw {
				s, ok := v.(string)
				if !ok {
					return fmt.Errorf("%s contains a non-string name", orderFile)
				}
				entries = append(entries, s)
			}
		} else if !os.IsNotExist(err) {
			return err
		}
		own, subs := directories[folder], children[folder]
		sort.Slice(own, func(i, j int) bool { return nameLess(own[i], own[j]) })
		sort.Slice(subs, func(i, j int) bool { return nameLess(subs[i], subs[j]) })
		named := []string{}
		for _, entry := range entries {
			rel := path.Join(folder, entry)
			if strings.HasPrefix(entry, "/") || slices.Contains(strings.Split(entry, "/"), "..") {
				fmt.Fprintf(warn, "%s: skipped %q outside folder\n", orderFile, entry)
				continue
			}
			if files[rel] {
				if !placed[rel] {
					placed[rel] = true
					p.files = append(p.files, rel)
				}
			} else if slices.Contains(subs, rel) {
				if !slices.Contains(named, rel) {
					named = append(named, rel)
				}
			} else {
				fmt.Fprintf(warn, "%s: skipped %q\n", orderFile, entry)
			}
		}
		for _, rel := range own {
			if !placed[rel] {
				placed[rel] = true
				p.files = append(p.files, rel)
			}
		}
		for _, sub := range named {
			if err := walk(sub); err != nil {
				return err
			}
		}
		for _, sub := range subs {
			if !slices.Contains(named, sub) {
				if err := walk(sub); err != nil {
					return err
				}
			}
		}
		return nil
	}
	if err := walk("."); err != nil {
		return p, err
	}
	levelRoots := map[string]string{}
	if len(directories["."]) == 0 {
		top := slices.Clone(children["."])
		sort.Strings(top)
		for _, dir := range top {
			p.roots = append(p.roots, "src/"+dir+"/")
		}
	} else {
		entry := ""
		if files[name+".tsp"] {
			entry = name + ".tsp"
		}
		levelRoots["."] = entry
	}
	sides := map[string]bool{}
	for _, pair := range p.pairs {
		for _, side := range []string{"original", "tsp"} {
			dir := path.Join(pair, side)
			p.roots = append(p.roots, "src/"+dir+"/")
			sides[dir] = true
		}
	}
	for rel := range files {
		dir := path.Dir(rel)
		if dir != "." && path.Base(rel) == path.Base(dir)+".tsp" {
			levelRoots[dir] = path.Base(rel)
		}
	}
	p.levels = map[string]int{}
	for rel := range files {
		for dir, depth := path.Dir(rel), 0; ; dir, depth = path.Dir(dir), depth+1 {
			if entry, ok := levelRoots[dir]; ok {
				level := 3
				switch depth {
				case 0:
					level = 0
					if entry != "" && path.Base(rel) != entry {
						level = 1
					}
				case 1:
					level = 2
					if path.Base(rel) == "index.tsp" {
						level = 1
					}
				}
				p.levels["src/"+rel] = level
				break
			}
			if dir == "." || sides[dir] {
				break
			}
		}
	}
	return p, nil
}
func nameLess(a, b string) bool {
	a, b = path.Base(a), path.Base(b)
	for _, first := range []string{"scope.tsp", "index.tsp"} {
		if a == first || b == first {
			return a == first && b != first
		}
	}
	lowerA, lowerB := strings.ToLower(a), strings.ToLower(b)
	if lowerA != lowerB {
		return lowerA < lowerB
	}
	return a < b
}
