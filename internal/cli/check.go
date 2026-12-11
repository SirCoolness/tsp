package cli

import (
	"fmt"
	"github.com/SirCoolness/tsp/internal/index"
	"io"
	"os"
	"path/filepath"
	"sort"
)

func Check(dir string, out io.Writer) (bool, error) {
	root, err := filepath.Abs(dir)
	if err != nil {
		return false, err
	}
	info, err := os.Stat(root)
	if err != nil {
		return false, err
	}
	if !info.IsDir() {
		return false, fmt.Errorf("%s is not a directory", dir)
	}
	w, err := index.Load(root)
	if err != nil {
		return false, err
	}
	return Report(out, w), nil
}

func Report(out io.Writer, w *index.Workspace) bool {
	clean := true
	paths := []string{}
	for path := range w.Files {
		paths = append(paths, path)
	}
	sort.Strings(paths)
	bad, unresolved, ambiguous := 0, 0, 0
	for _, p := range paths {
		rel := w.Files[p].RelativePath
		for _, h := range w.Files[p].Holes {
			fmt.Fprintf(out, "%s:%d:%d: %s\n", rel, h.Range.Start.Line+1, h.Range.Start.Character+1, h.Message)
		}
		for _, d := range w.Files[p].Diagnostics {
			fmt.Fprintf(out, "%s:%d:%d: %s\n", rel, d.Range.Start.Line+1, d.Range.Start.Character+1, d.Message)
			if d.Severity == 1 {
				clean = false
			}
			switch d.Code {
			case "syntax":
				bad++
			case "unresolved":
				unresolved++
			case "ambiguous":
				ambiguous++
			}
		}
	}
	fmt.Fprintf(out, "%d files, %d syntax errors, %d unresolved names, %d ambiguous names\n", len(paths), bad, unresolved, ambiguous)
	return clean
}
