# TSP for Sublime Text

A Sublime Text 4 package: highlighting for `.tsp` and `.tspx` from the TextMate grammars in `grammar/`, and a client config for [sublimelsp/LSP](https://github.com/sublimelsp/LSP) that starts the TSP language server.

## Install

1. Build it: `editors/sublime/build.sh` (Docker only) writes `dist/TSP.sublime-package`.
2. Copy `TSP.sublime-package` into Sublime's `Installed Packages` folder (Preferences | Browse Packages…, then one folder up). Keep the file name: it names the package `TSP`.
3. For the language server: install `LSP` with Package Control, and put `tsp` on PATH or set `tsp_path` (below).

## Settings

- Preferences | Package Settings | LSP | Servers | LSP-tsp, or the command palette's `Preferences: LSP-tsp Settings`:
  - `tsp_path`: path to `tsp`. Empty: the first `tsp` on PATH that is TSP's, then `tsp-lsp` on PATH (a `go build ./cmd/tsp-lsp` build, which speaks LSP with no arguments)
  - a `tsp` counts as TSP's when `tsp --help` exits 0 within 3 s and says "Type-Safe Prototyping"; TypeSpec's and task-spooler's `tsp` are skipped, and nothing else runs on them. A `tsp_path` that fails the check is reported as such
  - `enabled`: `false` turns the server off
  - the other LSP client keys (`settings`, `initializationOptions`, …) as LSP documents them

## What works

- Highlighting of `.tsp` and `.tspx`, with `<?lang ?>` blocks in their language where Sublime has its syntax (Python, Rust, SQL, TypeScript, Go, C#, HTML, Markdown and the other default packages). Without one (Kotlin, Swift, Zig, WGSL, GLSL, HLSL, GraphQL by default) the block reads as plain text and the code after it still highlights.
- Toggle Comment with `/* */` in TSP code.
- With LSP installed: diagnostics, hover, go to definition, references, rename, document and workspace symbols, in `.tsp` and `.tspx` files (not yet tried in a running Sublime).
- No binary: highlighting still works, and the server reports one message with how to install (status bar and console).
- Without the LSP package: highlighting only, no errors.

## What doesn't

- No code browser command (the JetBrains and VS Code plugins have one).
- `.html.tspx` and other templates highlight the template tags and TSP, not the HTML or Markdown around them.
- Inside a `<??lang ??>` block, a `?>` in the embedded code ends that language's highlighting early (the block itself still closes at `??>`).
- Not on Package Control.

## How it's built

- `tools/to_plist.py` turns `grammar/*.tmLanguage.json` into plist `.tmLanguage` files (Sublime doesn't read JSON grammars) and writes, per embedded language, a hidden `.sublime-syntax` that embeds it and stops before `?>`: Sublime doesn't try a `.tmLanguage` end pattern inside an included `.sublime-syntax`, so without it a `<?python` block would run to the end of the file
- `package/`: the rest of the package (`plugin.py` for LSP, its settings, comment settings)

## License

MIT: `LICENSE`, also in the package.

## Check

- `editors/sublime/build.sh test`: builds the package, then runs the corpus (`corpus/`) under Sublime Text's own headless `syntax_tests` (build 4215, with Sublime's default packages for the embedded languages). Each mark becomes an assertion that reports the real scope at that spot, and `tools/corpus_check.py` maps the scopes to the corpus's kinds the way `corpus/run-shiki.mjs` does. It also checks that `plugin.py` parses as Python 3.8, and runs its binary lookup against fake binaries (`tools/test_plugin.py`). The runner's output and the generated tests go to `dist/sublime-tests/`
