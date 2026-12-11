# TSP for JetBrains IDEs

An IntelliJ Platform plugin: highlighting for `.tsp` and `.tspx` from the TextMate grammars in `grammar/`, and the TSP language server through [LSP4IJ](https://plugins.jetbrains.com/plugin/23257-lsp4ij).

## Install

1. Build the zip: `editors/jetbrains/build.sh` (Docker only) writes `dist/tsp-jetbrains-0.0.1.zip`.
2. In the IDE: Settings | Plugins | ⚙ | Install Plugin from Disk…, pick the zip. The IDE installs LSP4IJ from the Marketplace if it is missing.
3. Put `tsp` on PATH, or set its path in Settings | Languages & Frameworks | TSP. A `tsp-lsp` build from `go build ./cmd/tsp-lsp` works too, for the language server only.

## IDEs

- 2025.2 or newer (build 252+), the versions the verifier and the tests run on: IntelliJ IDEA (free or paid), IDEA Community 2025.2, PyCharm, WebStorm, GoLand, and the other IDEs LSP4IJ runs on.
- LSP4IJ rather than the platform's own LSP API: that API is not in IDEA Community builds.

## Settings

- Settings | Languages & Frameworks | TSP | TSP binary: path to `tsp`. Blank: the first `tsp` on PATH that is TSP's, then `tsp-lsp` on PATH. A change restarts the server in open projects.
- A `tsp` counts as TSP's when `tsp --help` exits 0 within 3 s and says "Type-Safe Prototyping"; TypeSpec's and task-spooler's `tsp` are skipped, and nothing else runs on them. A settings path that fails the check gets a notice saying so.
- Disabling the server in LSP4IJ's Language Servers view is kept per project.
- Settings | Languages & Frameworks | Language Servers | TSP: LSP4IJ's own page (trace, debug, the server's log).

## What works

- Highlighting of `.tsp` and `.tspx`, with `<?lang ?>` blocks in their language where the IDE ships that grammar (Python, Rust, SQL, TypeScript and others).
- Comment / uncomment with `/* */`, brace matching and auto-close in `.tsp`, from the bundle's `language-configuration.json` (not yet tried in a running IDE).
- The language server: diagnostics as you type, hover, go to definition, references, rename, document and workspace symbols.
- Tools | TSP: Open Code Browser: runs `tsp site serve <project root> --port 0` and opens the URL it prints. One start at a time; once it runs, the action opens the same one. Cancelling the start, or closing the project, stops it (SIGTERM, a forced kill after 5 s).
- No binary: highlighting still works, and one notice says how to install.

## What doesn't

- No parser or PSI of its own: no structure view, folding or formatter beyond what LSP4IJ maps from the server.
- `.html.tspx` and other templates highlight the template tags and TSP, not the HTML or Markdown around them.
- `.tsp` is also TypeSpec's extension: with a TypeSpec plugin installed, the two plugins compete for the file type.
- Not on the Marketplace.

## License

MIT: `LICENSE`, also at the root of the plugin zip.

## Build and check

- `editors/jetbrains/build.sh`: `buildPlugin`, writes `dist/tsp-jetbrains-0.0.1.zip`
- `editors/jetbrains/build.sh verify`: also `verifyPlugin` against IDEA Community 2025.2.6 and IntelliJ IDEA 2026.3.1; the report goes to `dist/jetbrains-verifier/`
- `editors/jetbrains/build.sh test`: builds `tsp-lsp` from this repo in a Go container, then runs the plugin's tests in a headless IDE: the plugin loads, the grammars unpack, LSP4IJ has the server, the action is registered, a missing binary leaves the server off, and the server starts from the plugin's command line and answers `initialize` and a hover
- `editors/jetbrains/build.sh all`: all three
- Gradle's cache is the Docker volume `tsp-jetbrains-gradle`; `docker volume rm tsp-jetbrains-gradle` drops it
