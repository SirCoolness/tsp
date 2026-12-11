package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"github.com/SirCoolness/tsp/internal/cli"
	"github.com/SirCoolness/tsp/internal/index"
	"github.com/SirCoolness/tsp/internal/server"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestServerProcess(t *testing.T) {
	if os.Getenv("TSP_PIPE_CHILD") == "yes" {
		if e := server.Run(os.Stdin, os.Stdout); e != nil {
			os.Exit(1)
		}
		os.Exit(0)
	}
}
func TestNavigation(t *testing.T) {
	root := t.TempDir()
	src := "record Checkout { /** Submit a cart. */ submit(n: int): int => n; }\n@around(Checkout.submit) function traced(original: methodof Checkout.submit): int => 1;\n/** Integer overload. */ function show(x: int): str => \"int\";\nfunction show(x: str): str => x;\nlet result = show(42);\n"
	src += "none Hidden;\nlet absent = None.Hidden;\nclass Panel { active: bool = false; }\nlet panel = Panel();\nfunction toggle(p: Panel) { p.active=true; }\ntoggle(panel);\nlet pending: Panel = ??? \"create\";\n"
	src += "record Canvas(/** Pixel width. */ width: int, scale: decimal(10, 2));\nlet canvas=Canvas(1,2);\nfunction draw(/** Input. */ picture: Canvas, count: int) {}\n"
	src += "let grids:list[list[int]]=???;\nlet flat:list[int]=grids |> flatten;\n"
	p := filepath.Join(root, "use.tsp")
	if e := os.WriteFile(p, []byte(src), 0600); e != nil {
		t.Fatal(e)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestServerProcess$")
	cmd.Env = append(os.Environ(), "TSP_PIPE_CHILD=yes")
	cmd.Stderr = os.Stderr
	in, _ := cmd.StdinPipe()
	out, _ := cmd.StdoutPipe()
	if e := cmd.Start(); e != nil {
		t.Fatal(e)
	}
	defer func() {
		in.Close()
		if e := cmd.Wait(); e != nil {
			t.Error(e)
		}
	}()
	r := bufio.NewReader(out)
	type obj = map[string]any
	id := 0
	call := func(method string, params obj) string {
		id++
		b, _ := json.Marshal(obj{"jsonrpc": "2.0", "id": id, "method": method, "params": params})
		fmt.Fprintf(in, "Content-Length: %d\r\n\r\n%s", len(b), b)
		if method == "exit" {
			return ""
		}
		line, e := r.ReadString('\n')
		if e != nil {
			t.Fatal(e)
		}
		size, e := strconv.Atoi(strings.TrimSpace(strings.TrimPrefix(line, "Content-Length: ")))
		if e != nil {
			t.Fatal(e)
		}
		r.ReadString('\n')
		b = make([]byte, size)
		if _, e = io.ReadFull(r, b); e != nil {
			t.Fatal(e)
		}
		return string(b)
	}
	uri := func(p string) string { return (&url.URL{Scheme: "file", Path: p}).String() }
	call("initialize", obj{"rootUri": uri(root)})
	for _, tc := range []struct {
		method    string
		line, col int
		has       string
		absent    string
	}{
		{"hover", 16, 25, "list[int]", ""},
		{"hover", 16, 30, "Flattens one level", ""},
		{"hover", 12, 9, `Canvas(\n    /** Pixel width. */\n    width: int,\n    scale: decimal(10, 2)\n)`, ""},
		{"hover", 13, 5, `Canvas(\n    /** Pixel width. */\n    width: int,\n    scale: decimal(10, 2)\n)`, ""},
		{"hover", 14, 10, `draw(\n    /** Input. */\n    picture: Canvas,\n    count: int\n)`, ""},
		{"definition", 6, 19, `"line":5`, ""},
		{"hover", 8, 14, "fields top to bottom (active)", ""},
		{"hover", 10, 2, "changes p", ""},
		{"hover", 11, 22, "hole : Panel", ""},
		{"definition", 4, 15, `"line":2`, `"line":3`},
		{"references", 4, 15, `"line":4`, ""},
		{"hover", 4, 15, "Integer overload", "x: str"},
		{"hover", 0, 42, "wrapped by: traced (use.tsp:2)", ""},
		{"rename", 4, 15, `"newText":"display"`, `"line":3`},
	} {
		s := call("textDocument/"+tc.method, obj{"textDocument": obj{"uri": uri(p)}, "position": obj{"line": tc.line, "character": tc.col}, "newName": "display", "context": obj{"includeDeclaration": true}})
		if !strings.Contains(s, tc.has) || tc.absent != "" && strings.Contains(s, tc.absent) {
			t.Errorf("%s: %s", tc.method, s)
		}
	}
	call("shutdown", nil)
	call("exit", nil)
}

func TestCheckListsTypedHoles(t *testing.T) {
	root := t.TempDir()
	src := "function read(value: int): str {\n??? \"format\"\n}\nlet s = read(value = ???);"
	src += "\nfunction show(v:int) {} function show(v:str) {} show(v = ???);"
	if err := os.WriteFile(filepath.Join(root, "todo.tsp"), []byte(src), 0600); err != nil {
		t.Fatal(err)
	}
	w, err := index.Load(root)
	if err != nil {
		t.Fatal(err)
	}
	var out strings.Builder
	if !cli.Report(&out, w) {
		t.Fatal(out.String())
	}
	for _, want := range []string{"todo.tsp:2:1: hole : str \"format\"", "todo.tsp:4:22: hole : int", "0 unresolved names", "0 ambiguous names"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("missing %s in %s", want, out.String())
		}
	}
}
