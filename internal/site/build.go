package site

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"

	tsp "github.com/SirCoolness/tsp"
)

type Options struct {
	Title, Viewer string
	Comments      bool
}
type side struct {
	Dir        string   `json:"dir"`
	Statements int      `json:"statements"`
	Lines      int      `json:"lines"`
	Language   string   `json:"language"`
	Files      []string `json:"files"`
}

func describeSide(src fs.FS, dir string, files []string) (side, error) {
	prefix := dir + "/"
	s := side{Dir: "src/" + prefix, Files: []string{}}
	var langs []string
	counts := map[string]int{}
	for _, rel := range files {
		if !strings.HasPrefix(rel, prefix) {
			continue
		}
		s.Files = append(s.Files, "src/"+rel)
		b, err := fs.ReadFile(src, rel)
		if err != nil {
			return s, err
		}
		text := strings.ReplaceAll(strings.ReplaceAll(string(b), "\r\n", "\n"), "\r", "\n")
		lines := 0
		for _, line := range strings.Split(text, "\n") {
			if strings.TrimSpace(line) != "" {
				lines++
			}
		}
		s.Lines += lines
		lang := languages[strings.ToLower(path.Ext(rel))]
		if lang != "" {
			if _, seen := counts[lang]; !seen {
				langs = append(langs, lang)
			}
			counts[lang] += lines
		}
		s.Statements += statements(text, lang)
	}
	sort.SliceStable(langs, func(i, j int) bool { return counts[langs[i]] > counts[langs[j]] })
	s.Language = strings.Join(langs, ", ")
	if s.Language == "" {
		s.Language = "code"
	}
	return s, nil
}
func manifest(src fs.FS, p project, title string) ([]byte, error) {
	files := []string{}
	for _, rel := range p.files {
		files = append(files, "src/"+rel)
	}
	m := map[string]any{"generator": "tsp-site", "title": title, "files": files}
	if len(p.roots) > 0 {
		m["roots"] = p.roots
	}
	if len(p.levels) > 0 {
		m["levels"] = p.levels
	}
	var pairs []map[string]any
	for _, dir := range p.pairs {
		original, err := describeSide(src, path.Join(dir, "original"), p.files)
		if err != nil {
			return nil, err
		}
		other, err := describeSide(src, path.Join(dir, "tsp"), p.files)
		if err != nil {
			return nil, err
		}
		ratio := strconv.FormatFloat(float64(original.Statements)/float64(max(1, other.Statements)), 'f', 1, 64)
		pairs = append(pairs, map[string]any{"dir": "src/" + dir + "/", "original": original, "tsp": other, "ratio": json.Number(ratio)})
	}
	if len(pairs) > 0 {
		m["pairs"] = pairs
	}
	return json.MarshalIndent(m, "", "  ")
}

func embedded() fs.FS {
	f, err := fs.Sub(tsp.Viewer, "site")
	if err != nil {
		panic(err)
	}
	return f
}

const readme = "# Viewer files\n\n- index.html defines the page layout.\n- style.css controls colors, typography and layout.\n- nav.js controls file and symbol navigation.\n- app.js controls navigation and interactions.\n- tsp.js analyzes and highlights source code.\n- code-comments.js adds comments when built with --comments.\n"

func viewerFiles(out string, viewer fs.FS, comments bool, eject bool) ([]string, error) {
	var names []string
	err := fs.WalkDir(viewer, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if name == "." {
			return nil
		}
		if strings.HasPrefix(d.Name(), ".") {
			if d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if name == "README.md" || name == "build.py" || (!comments && name == "code-comments.js") {
			return nil
		}
		if d.IsDir() {
			if name == "src" {
				return fmt.Errorf("viewer path %s conflicts with generated sources", name)
			}
			return nil
		}
		if name == "manifest.json" || name == "src" {
			return fmt.Errorf("reserved viewer path: %s", name)
		}
		if err := os.MkdirAll(filepath.Dir(filepath.Join(out, name)), 0755); err != nil {
			return err
		}
		b, err := fs.ReadFile(viewer, name)
		if err != nil {
			return err
		}
		if comments && !eject && name == "index.html" {
			b = []byte(strings.Replace(string(b), "</body>", "<script src=\"/_orch/site.js\"></script>\n<script src=\"code-comments.js\"></script>\n</body>", 1))
		}
		if err = os.WriteFile(filepath.Join(out, name), b, 0644); err != nil {
			return err
		}
		names = append(names, name)
		return nil
	})
	if err == nil && !slices.Contains(names, "index.html") {
		err = errors.New("viewer needs index.html")
	}
	return names, err
}
func Eject(dir string) error {
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	if len(entries) > 0 {
		return fmt.Errorf("eject needs an empty folder: %s", dir)
	}
	if _, err := viewerFiles(dir, embedded(), true, true); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, "README.md"), []byte(readme), 0644)
}

// Resolve existing ancestors too, so a new output under a symlink cannot overlap its source.
func canonical(p string) (string, error) {
	abs, err := filepath.Abs(p)
	if err != nil {
		return "", err
	}
	resolved, err := filepath.EvalSymlinks(abs)
	if !os.IsNotExist(err) {
		return resolved, err
	}
	if _, err := os.Lstat(abs); err == nil {
		return "", fmt.Errorf("broken link: %s", abs)
	}
	parent, err := canonical(filepath.Dir(abs))
	return filepath.Join(parent, filepath.Base(abs)), err
}
func within(dir, file string) bool {
	rel, err := filepath.Rel(dir, file)
	return err == nil && (rel == "." || filepath.IsLocal(rel))
}
func owned(dir string) bool {
	b, err := os.ReadFile(filepath.Join(dir, "manifest.json"))
	if err != nil {
		return false
	}
	var m map[string]json.RawMessage
	if json.Unmarshal(b, &m) != nil {
		return false
	}
	var gen string
	if json.Unmarshal(m["generator"], &gen) == nil && gen == "tsp-site" {
		return true
	}
	var files []string
	if len(m) != 2 || m["title"] == nil || json.Unmarshal(m["files"], &files) != nil || files == nil {
		return false
	}
	for _, f := range files {
		if !strings.HasPrefix(f, "src/") {
			return false
		}
	}
	return true
}

func Build(source, out string, opt Options, warn io.Writer) error {
	src, err := canonical(source)
	if err != nil {
		return err
	}
	out, err = canonical(out)
	if err != nil {
		return err
	}
	if within(src, out) || within(out, src) {
		return errors.New("source and output folders must be separate")
	}
	entries, err := os.ReadDir(out)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	if len(entries) > 0 && !owned(out) {
		return fmt.Errorf("%s needs to be empty or a generated site", out)
	}
	root, err := os.OpenRoot(src)
	if err != nil {
		return err
	}
	defer root.Close()
	name := filepath.Base(src)
	if name == "src" {
		name = filepath.Base(filepath.Dir(src))
	}
	p, err := discover(root.FS(), name, warn)
	if err != nil {
		return err
	}
	if opt.Title == "" {
		opt.Title = name
	}
	data, err := manifest(root.FS(), p, opt.Title)
	if err != nil {
		return err
	}
	if err = os.MkdirAll(out, 0755); err != nil {
		return err
	}
	stage, err := os.MkdirTemp(out, ".build-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	viewer := embedded()
	if opt.Viewer != "" {
		dir, err := canonical(opt.Viewer)
		if err != nil {
			return err
		}
		if within(dir, out) || within(out, dir) {
			return errors.New("viewer and output folders must be separate")
		}
		custom, err := os.OpenRoot(dir)
		if err != nil {
			return err
		}
		defer custom.Close()
		viewer = custom.FS()
	}
	names, err := viewerFiles(stage, viewer, opt.Comments, false)
	if err != nil {
		return err
	}
	for _, rel := range p.files {
		b, err := fs.ReadFile(root.FS(), rel)
		if err != nil {
			return err
		}
		dest := filepath.Join(stage, "src", filepath.FromSlash(rel))
		if err = os.MkdirAll(filepath.Dir(dest), 0755); err != nil {
			return err
		}
		if err = os.WriteFile(dest, b, 0644); err != nil {
			return err
		}
	}
	if err = os.WriteFile(filepath.Join(stage, "manifest.json"), append(data, '\n'), 0644); err != nil {
		return err
	}
	for _, name := range []string{"src", "p", "browse.html", "gallery.css", "code-comments.js"} {
		if err = os.RemoveAll(filepath.Join(out, name)); err != nil {
			return err
		}
	}
	for _, n := range append(names, "src", "manifest.json") {
		dest := filepath.Join(out, n)
		parent := filepath.Dir(dest)
		resolved, err := canonical(parent)
		if err != nil {
			return err
		}
		if resolved != parent {
			return fmt.Errorf("output directory traverses a link: %s", parent)
		}
		if err = os.MkdirAll(parent, 0755); err != nil {
			return err
		}
		if err = os.Remove(dest); err != nil && !os.IsNotExist(err) {
			return err
		}
		if err = os.Rename(filepath.Join(stage, n), dest); err != nil {
			return err
		}
	}
	return nil
}
