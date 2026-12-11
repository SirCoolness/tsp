package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"os"
	"os/signal"
	"runtime/debug"
	"strconv"
	"strings"
	"syscall"

	"github.com/SirCoolness/tsp/internal/cli"
	"github.com/SirCoolness/tsp/internal/server"
	"github.com/SirCoolness/tsp/internal/site"
)

var version = "0.0.1"
var commit = "unknown"

const summary = `tsp: the Type-Safe Prototyping language

Usage: tsp <command>

  lsp                  Run the language server over stdio
  check <dir>          Report syntax errors, unresolved names and holes
  site build           Build a static code browser
  site serve           Serve and rebuild the browser locally
  site eject <dir>     Copy the editable viewer into an empty directory
  version              Print the version and source commit
  help                 Show this help

Run tsp <command> -h for options.`

func main() {
	os.Exit(run(context.Background(), os.Args[1:], os.Stdin, os.Stdout, os.Stderr))
}

func run(ctx context.Context, args []string, in io.Reader, out, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(out, summary)
		return 0
	}
	command := args[0]
	args = args[1:]
	if command == "site" && len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		command += " " + args[0]
		args = args[1:]
	}
	forms := map[string]string{
		"lsp": "lsp", "check": "check <dir>", "version": "version", "help": "help",
		"site":       "site build | serve | eject",
		"site build": "site build <src> <out> [--title T] [--comments] [--viewer DIR]",
		"site serve": "site serve <src> [--port N] [--host HOST] [--title T] [--comments] [--viewer DIR]",
		"site eject": "site eject <dir>",
	}
	if command == "-h" || command == "--help" {
		fmt.Fprintln(out, summary)
		return 0
	}
	form, ok := forms[command]
	if !ok {
		fmt.Fprintln(stderr, summary)
		return 2
	}
	flags := flag.NewFlagSet(command, flag.ContinueOnError)
	flags.SetOutput(stderr)
	flags.Usage = func() { fmt.Fprintln(stderr, "usage: tsp "+form); flags.PrintDefaults() }
	var opt site.Options
	var host string
	var port int
	if command == "site build" || command == "site serve" {
		flags.StringVar(&opt.Title, "title", "", "project title")
		flags.StringVar(&opt.Viewer, "viewer", "", "custom viewer folder")
		flags.BoolVar(&opt.Comments, "comments", false, "enable comments")
	}
	if command == "site serve" {
		flags.IntVar(&port, "port", 8000, "HTTP port")
		flags.StringVar(&host, "host", "127.0.0.1", "listen address")
	}
	// flag.FlagSet stops at a positional argument. Resume parsing at each option.
	var paths []string
	for len(args) > 0 {
		if args[0] == "--" {
			paths = append(paths, args[1:]...)
			break
		}
		if strings.HasPrefix(args[0], "-") && args[0] != "-" {
			if err := flags.Parse(args); errors.Is(err, flag.ErrHelp) {
				return 0
			} else if err != nil {
				return 2
			}
			args = flags.Args()
		} else {
			paths = append(paths, args[0])
			args = args[1:]
		}
	}
	want := map[string]int{"check": 1, "site eject": 1, "site serve": 1, "site build": 2}
	if len(paths) != want[command] {
		flags.Usage()
		return 2
	}
	var err error
	switch command {
	case "help":
		fmt.Fprintln(out, summary)
	case "site":
		flags.Usage()
	case "version":
		rev := commit
		if rev == "unknown" {
			if info, ok := debug.ReadBuildInfo(); ok {
				for _, setting := range info.Settings {
					if setting.Key == "vcs.revision" {
						rev = setting.Value
					}
				}
			}
		}
		label := "tsp " + version
		if version == "nightly" {
			label = version
		}
		fmt.Fprintf(out, "%s (%s)\n", label, rev)
	case "site build":
		err = site.Build(paths[0], paths[1], opt, stderr)
	case "site eject":
		err = site.Eject(paths[0])
	case "site serve":
		ctx, stop := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
		defer stop()
		err = site.Serve(ctx, paths[0], net.JoinHostPort(host, strconv.Itoa(port)), opt, out, stderr)
	case "lsp":
		err = server.Run(in, out)
		if errors.Is(err, io.EOF) {
			err = nil
		}
	case "check":
		var clean bool
		clean, err = cli.Check(paths[0], out)
		if err == nil && !clean {
			return 1
		}
	}
	if err != nil {
		fmt.Fprintln(stderr, err)
		return 1
	}
	return 0
}
