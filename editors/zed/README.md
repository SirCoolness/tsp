# TSP for Zed

Highlighting for `.tsp` and `.tspx` from this repo's tree-sitter grammars, and the TSP language server. Version 0.0.1: unstable.

## Install

From the built tarball (`dist/tsp-zed-0.0.1.tar.gz`, made by `build.sh`): no Rust needed.

1. Unpack it: `tar xzf tsp-zed-0.0.1.tar.gz`
2. In Zed: command palette, `zed: install dev extension`, pick `tsp-zed-0.0.1/`
3. Open a `.tsp` or `.tspx` file. The language shows as TSP or TSPX in the status bar

Zed still fetches the grammar sources from this repo at the `rev` in `extension.toml` and compiles them, so it needs git access to the repo. While the repo is private, that is your git credentials for github.com.

From source (this folder): the same `install dev extension`, on `editors/zed/`. Zed compiles the Rust part too, so it needs Rust from rustup.

## The language server

Zed starts the first of:

1. `lsp.tsp.binary.path` from your settings, with `lsp.tsp.binary.arguments` as its only arguments. Zed runs it without asking the extension, so give the arguments: `["lsp"]` for `tsp`, `[]` for a standalone `tsp-lsp`
2. `tsp` on the worktree's PATH, as `tsp lsp`, once `tsp --help` shows it is TSP's. Another `tsp` (TypeSpec's CLI, Debian's task-spooler) is never run beyond `--help`: the extension moves on to the download. To use a TSP `tsp` that isn't first on PATH, set `lsp.tsp.binary.path`
3. the release asset `tsp_<version>_<os>_<arch>.tar.gz` (`.zip` on Windows) from the latest GitHub release, downloaded into the extension's dir. When GitHub can't be reached, the one downloaded last time

The download only works once the repo and a release are public. Until then, put `tsp` on PATH, or point the settings at a binary:

```json
{
  "lsp": {
    "tsp": {
      "binary": { "path": "/abs/path/to/tsp", "arguments": ["lsp"] }
    }
  }
}
```

For the server built from main (`go build -o tsp-lsp ./cmd/tsp-lsp`), use its path with `"arguments": []`: `tsp-lsp` speaks LSP with no arguments. Without `arguments`, Zed starts the binary with none, and `tsp` prints its help instead of starting the server.

## What works

- highlighting for TSP, and for TSPX code tags, `${}` output and `<?lang ?>` blocks
- `<?lang ... ?>` blocks highlighted by that language, when Zed has it (`sql`, `html`, `glsl`, `python`)
- bracket matching, auto-indent inside `{}`, `[]`, `()`
- the outline: namespaces, functions and flows, records, classes, enums and members, aliases, sequences, methods, properties, top-level `let` and `const`
- `/* */` comments with the comment toggle
- the language server, started with the binary from the list above

## What doesn't

- the text around TSPX tags is plain: `page.html.tspx` doesn't get HTML highlighting
- no registry listing: install as a dev extension
- `<?` that opens a TSPX code tag is not coloured (the grammar folds it into a hidden token); its `?>` is
- no check in a running Zed yet: the build loads both grammars and every query with Zed's own packaging CLI, and runs the queries over the examples

## Build

`editors/zed/build.sh` (Docker only). In a throwaway rust container it builds the extension with Zed's own packaging CLI (`zed-extension`: the wasm, both grammars, every query parsed against them), runs each query over `examples/` and `corpus/` with the tree-sitter CLI, and writes `dist/tsp-zed-<version>.tar.gz`. The container is `linux/amd64`, since Zed's packaging CLI ships for x86-64 Linux only: on an ARM host, Docker needs emulation (binfmt/QEMU; Docker Desktop has it).

`languages/tspx/highlights.scm` starts with `languages/tsp/highlights.scm` up to its "TSP only" part, since Zed has no query inheritance. The build fails if they drift.
