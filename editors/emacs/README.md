# Emacs

## Install

1. Use Emacs 29+ built with tree-sitter and a tree-sitter library that supports grammar ABI 15. Evaluate `(treesit-library-abi-version)` to check. Install Git and a C compiler. Put `tsp` on your PATH: unpack it from a [release](https://github.com/SirCoolness/tsp/releases), or build it with `go build ./cmd/tsp`.
2. Copy `tsp-ts-mode.el` into a directory on your `load-path` and add `(require 'tsp-ts-mode)` to your init file. If another program uses the name `tsp`, set `(setq tsp-ts-executable "/full/path/to/tsp")` before loading the mode and Eglot. The mode registers the server when its help identifies Type-Safe Prototyping.
3. Run `M-x treesit-install-language-grammar` twice, choosing `tsp` and then `tspx`.
4. Open a TSP file and run `M-x eglot`. To start Eglot automatically, add the following to your init file.

   ```elisp
   (add-hook 'tsp-ts-mode-hook #'eglot-ensure)
   (add-hook 'tspx-ts-mode-hook #'eglot-ensure)
   ```

## What works

- Automatic major modes for `.tsp` and `.tspx`. Font Lock colors comments, literals, keywords, declarations and template delimiters. Foreign-language bodies use plain text.
- Eglot runs `tsp lsp` for both modes. Use `M-.` for definitions and `M-?` for references.
