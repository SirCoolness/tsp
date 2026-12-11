package main

import (
	"errors"
	"fmt"
	"github.com/SirCoolness/tsp/internal/cli"

	"github.com/SirCoolness/tsp/internal/server"
	"io"
	"os"
)

func main() {
	if len(os.Args) == 1 {
		if err := server.Run(os.Stdin, os.Stdout); err != nil && !errors.Is(err, io.EOF) {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) != 3 || os.Args[1] != "check" {
		fmt.Fprintln(os.Stderr, "usage: tsp-lsp [check <dir>]")
		os.Exit(2)
	}
	clean, err := cli.Check(os.Args[2], os.Stdout)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
	}
	if !clean {
		os.Exit(1)
	}
}
