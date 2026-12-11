# TSP in an editor

Editor support has two parts. The language server, `tsp lsp`, is the same in every editor. Highlighting comes from each editor's plugin, which also starts the server.

## What `tsp lsp` serves

It speaks the Language Server Protocol over stdio.

| It gives | What the user gets |
|---|---|
| diagnostics, as they type | syntax errors, names it can't resolve, names that are ambiguous |
| hover | a name's type, its signature and its doc comment. On a typed hole, what the hole needs |
| go to definition | across the project's files |
| find references | every use of a name |
| rename | a name and all its uses |
| document and workspace symbols | the file's outline, and search by name across the project |
| inlay hints | parameter names at a call with two or more unnamed arguments |
| code actions | on a flow's source hint: add the missing arm, or record the type as not a source in `scope.tsp` |

It does not serve completion or semantic highlighting, and open holes are not listed as diagnostics: `tsp check` lists them. Don't promise what is not in the table.

## The plugins

| Editor | It comes from | It adds |
|---|---|---|
| VS Code, Cursor, VSCodium, Windsurf | a file of the release, `tsp-vscode-<version>.vsix` | highlighting for `.tsp` and `.tspx`, and the language server |
| JetBrains IDEs | a file of the release, `tsp-jetbrains-<version>.zip` | the same |
| Sublime Text | a file of the release, `TSP.sublime-package` | the same |
| Zed | a file of the release, `tsp-zed-<version>.tar.gz` | the same |
| Neovim | the repository, `editors/nvim` | filetype detection, tree-sitter highlighting, `gc` for block comments, and the language server |
| Helix | the repository, `editors/helix` | the language entries and highlighting queries, and the language server |
| Emacs | the repository, `editors/emacs` | a mode for `.tsp` and `.tspx`, and the language server |

1. a release carries the files for the editors that are built by then. One that is missing isn't out for that version: say so, and don't build one
2. each plugin has a README at `editors/<name>/README.md` in the repository (`vscode`, `jetbrains`, `sublime`, `zed`, `nvim`, `helix`, `emacs`). It is the authority on what that plugin does and how it installs: read it before you tell the user what they get
3. every plugin runs `tsp lsp`, so it needs the binary. When a shell doesn't find our `tsp` (it is not on `PATH`, or another program called `tsp` comes first), give the plugin the binary's full path: its README names the setting
4. TypeSpec also uses `.tsp`. A project with both needs the user to say which language its `.tsp` files are, in the editor's file associations
5. installing one for the user: the release's `INSTALL.md` does it, with the checks ([install.md](install.md))
