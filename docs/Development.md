# Development
How the repository is laid out, and how to build and test it from source.

## Layout
- `docs/spec.md`: the spec
- `examples/`: example projects
    - `examples/two-ways/`: each TSP idiom beside its familiar form
    - `examples/translations/`: code in other languages beside its TSP
- `site/`: the code browser (`build.py`, `tsp.js`, `nav.js`)
- `grammar/`: TextMate grammars for `.tsp` and `.tspx`
- `tree-sitter-tsp/`: tree-sitter grammars for `.tsp` and `.tspx`
- `cmd/` and `internal/`: the parser and the language server
- `corpus/`: marked snippets that both tokenizers are checked against
- `tests/`: tests for the site, the grammars and the corpus
- `testdata/`: projects for the Go tests
- `scripts/`: the tests, the README's images and the Pages site

## Code Browser
### Requirements
- Python 3.11

### Building
- run `python3 site/build.py <src> <out> [--title <text>]`
- `<src>` is any folder of `.tsp` and `.tspx` files. `corpus/` is a small one to start with
- a `files.json` in a folder sets the order of its files
- `python3 site/build.py examples <out>` builds the examples as one workspace. A folder with `original/` and `tsp/` opens as a split editor
- serve `<out>` with any static file server. It will not load when opened as a `file://` page

## Language Server
### Requirements
- Go 1.24.13 or newer
- a C compiler

### Building
- run `go build -o tsp-lsp ./cmd/tsp-lsp`
- `./tsp-lsp`: LSP over stdio
- `./tsp-lsp check <dir>`: lists the syntax errors, unresolved names and open holes in a folder of TSP

## Tests
Everything but the Go tests runs in Docker.
- `scripts/test`: the Python tests in `python:3.11-slim`. The `tsp.js` checks need node, so they are skipped
- `scripts/test node`: the same tests in `node:22`, so the `tsp.js` checks run too
- `scripts/test browser`: the code browser in a real page, in an image with a Chromium
- `corpus/shiki-check.sh`: the corpus against the grammars under Shiki. It needs the network once, to install Shiki
- `go test ./...`: the parser and the language server

## README Images
The pictures in the README are drawn by a script, so they follow the code.
- run `scripts/readme-images`
- it draws `docs/hero.svg` and `docs/hero.png` from the `media-transcoder` example
- it draws each `tsp` block of the README as a PNG in `docs/readme/`, in GitHub's light and dark colours
- run it again when the README's code, that example or the highlighter changes

## Pages
`.github/workflows/pages.yml` publishes the examples in the code browser, behind a small landing page.
- run `scripts/pages <out>` to build the same site into a folder
- the landing page is `docs/pages/index.html`

## Related
- [The spec](./spec.md)
- [The grammars](../grammar/README.md)
- [The corpus](../corpus/README.md)
