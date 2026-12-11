# Helix

## Install

1. Put `tsp` on your PATH: unpack it from a [release](https://github.com/SirCoolness/tsp/releases), or build it with `go build ./cmd/tsp`. Install Git and a C compiler.
2. From this checkout, append `editors/helix/languages.toml` to your Helix `languages.toml` once (a second append repeats its tables and Helix rejects the file). Copy the two query directories into your Helix runtime. On Linux:

   ```sh
   config="${XDG_CONFIG_HOME:-$HOME/.config}/helix"
   mkdir -p "$config/runtime/queries"
   cat editors/helix/languages.toml >> "$config/languages.toml"
   cp -R editors/helix/runtime/queries/tsp editors/helix/runtime/queries/tspx "$config/runtime/queries/"
   ```

3. TypeSpec and Debian task-spooler also install a command named `tsp`. Run `/full/path/to/tsp --help`, confirm it exits successfully and prints “Type-Safe Prototyping”, then set `command` under `[language-server.tsp]` to that full path.
4. Run `hx --grammar fetch` and `hx --grammar build`. These commands cover all configured grammars. Restart Helix.
5. Run `hx --health tsp` and `hx --health tspx` to check the installations.

## What works

- The user language definition takes precedence over built-in TypeSpec for `.tsp`.
- Filetype detection, highlighting and block comments for `.tsp` and `.tspx`. Embedded blocks can use installed language grammars.
- Helix starts `tsp lsp` for both languages. Use `gd` for definition or `Space k` for hover.
