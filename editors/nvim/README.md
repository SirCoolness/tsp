# Neovim

## Install

1. Put `tsp` on your PATH: unpack it from a [release](https://github.com/SirCoolness/tsp/releases), or build it with `go build ./cmd/tsp`. During setup the plugin checks `tsp --help` for “Type-Safe Prototyping” before enabling the server. Set `vim.g.tsp_cmd = "/full/path/to/tsp"` in your init file if another program uses the name.
2. On Neovim 0.12+, install a C compiler and tree-sitter CLI 0.26.1 or newer. Add these specs to lazy.nvim.

   ```lua
   { "nvim-treesitter/nvim-treesitter", branch = "main", lazy = false },
   {
     "SirCoolness/tsp",
     lazy = false,
     config = function(plugin)
       dofile(plugin.dir .. "/editors/nvim/lua/tsp.lua").setup(plugin.dir)
     end,
   },
   ```

3. Run `:TSInstall tsp tspx`, wait for both builds, then restart Neovim and open a file.
4. On Neovim 0.11, use just the TSP spec. Install the two parsers manually. From the plugin's checkout (`~/.local/share/nvim/lazy/tsp` with lazy.nvim), run the following on Linux with tree-sitter CLI 0.26.1+ and a C compiler. Replace the output directory if you use a custom Neovim data directory.

   ```sh
   parsers="${XDG_DATA_HOME:-$HOME/.local/share}/nvim/site/parser"
   mkdir -p "$parsers"
   (cd tree-sitter-tsp && tree-sitter build -o "$parsers/tsp.so")
   (cd tree-sitter-tsp/tspx && tree-sitter build -o "$parsers/tspx.so")
   ```

## What works

- Filetype detection and tree-sitter highlighting for `.tsp` and `.tspx`. Embedded language blocks use their own parsers when installed.
- Block comments with `gc`, and automatic LSP attachment for both filetypes. Use `K` for hover and `grr` for references.
