# TSP for VS Code

TSP (Type-Safe Prototyping) in VS Code, Cursor, VSCodium and Windsurf: highlighting for `.tsp` and `.tspx`, the TSP language server, and the code browser in an editor tab. Version 0.0.1, unstable.

## Install

- Build the `.vsix` from the repo root: `editors/vscode/build.sh` (Docker; it lands in `dist/tsp-vscode-0.0.1.vsix`)
- VS Code: Extensions view, `…` menu, **Install from VSIX…**, or `code --install-extension dist/tsp-vscode-0.0.1.vsix`
- Cursor, VSCodium, Windsurf: the same menu item, or `cursor` / `codium` / `windsurf --install-extension <file>`
- The `tsp` binary, for everything past highlighting: install it as the release's [INSTALL.md](https://github.com/SirCoolness/tsp/releases/latest/download/INSTALL.md) says, or set `tsp.path`. Without it the extension still highlights and says once how to get it
- Other programs are called `tsp` too (TypeSpec, task-spooler). The extension runs only `tsp --help` on each `tsp` it finds, at most 3 seconds, and uses the first whose help says `Type-Safe Prototyping`

## What it does

- Highlights `.tsp` files, with `<?python ?>`, `<?sql ?>`, `<?rust ?>` and the other blocks in their own language
- Highlights templates over their output: `page.html.tspx` as HTML, `report.md.tspx` as Markdown (also `.css`, `.js`, `.ts`, `.json`, `.yaml`, `.sql`, `.xml`, `.svg`, `.py`, `.sh`), with the `<? ?>` and `${ }` tags as TSP; any other `.tspx` as plain text with TSP tags
- Runs `tsp lsp`: problems, hover, go to definition, references, symbols and rename
- Comments (`/* */`, and `/** */` doc comments that continue on Enter), bracket matching, auto-closing of brackets, quotes and `<? ?>`, folding and indentation
- A suggested theme, **TSP Material Deep Ocean** (Preferences: Color Theme). Any theme works: the grammars use the usual scope names

## Settings

- `tsp.path`: the `tsp` binary. Empty: `PATH`, then `~/.local/bin` and `~/go/bin`. A path that isn't TSP's binary is named in a warning
- `tsp.browser.port`: the code browser's port. `0` picks a free one. A busy port is a failed start, never someone else's page
- `tsp.trace.server`: `off`, `messages` or `verbose`, logged to the TSP output

## Commands

- **TSP: Open code browser**: runs `tsp site serve` on the active file's folder and opens the URL it bound in the editor's Simple Browser (the system browser when there is none). One server per folder, stopped with the editor or when the folder leaves the workspace
- **TSP: Restart language server**: also picks up a new `tsp.path`
- **TSP: Check workspace**: runs `tsp check` on the active file's folder into the Problems panel, errors as errors, and says so when the check fails. The server checks one root; this checks any folder of a multi-root window. `tsp check` reads saved files: it offers to save the folder's unsaved ones first, or leaves those to the server. A finding the server already shows isn't listed twice

## Develop

Everything runs in Docker:

- `scripts/docker.sh build`: `npm ci`, the grammars and `dist/extension.js`
- `scripts/docker.sh test`: the suites in VS Code under Xvfb. `stub` runs a stand-in server over a small workspace; `real` builds `tsp` from `cmd/tsp` (`TSP_SRC=<tree>` for another source tree) and runs the repo's examples, with screenshots in `out/shots/`
- `TSP_EDITOR=<binary> scripts/docker.sh test`: the suites in another editor (VSCodium, a Cursor AppImage extracted into `.vscode-test/`)
- `scripts/grammars.mjs` copies `../../grammar/` into `syntaxes/` and writes the per-output template grammars and their entries in `package.json`. Edit the grammars there, never in `syntaxes/`
