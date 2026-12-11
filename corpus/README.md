# The TSP corpus

TSP has two tokenizers: the TextMate grammars in `../grammar` (Shiki, editors, GitHub) and the code browser's `../site/tsp.js`. They must read the syntax the same way. This folder is the check: small snippet files, one per feature area of the spec ([docs/spec.md](../docs/spec.md)), each with marks that name the kind of token at a spot. Both tokenizers run against the same marks.

## A mark

A mark is a line under the line it checks, as in tree-sitter's highlight tests:

```tsp
let n: int = 10 ** 30;
/* <- keyword */
/*     ^ type */
/*              ^ operator */
```

- `^ kind` checks the token at the caret's column on the last line above that isn't a mark. `<- kind` checks the token at the mark line's first column
- a mark sits in a comment of the language its line is in (`/* ^ type */` in TSP, `# ^ embedded` inside `<?python ?>`), or bare in a template's text
- the kinds are `marks.js`'s `KINDS`: `keyword`, `type`, `function`, `enum-member`, `property`, `variable`, `label`, `string`, `number`, `date`, `comment`, `doc`, `attribute`, `operator`, `punctuation`, `hole`, `tag`, `embedded`, `text`
- mark what the syntax decides. A name whose kind only resolution can tell (`Step.Placed` is a member; a grammar sees a capitalised name) is left unmarked

## Running it

| Side | Command | Where |
|---|---|---|
| `tsp.js`, as the viewer colours a file (`TSP.tokenClass`) | `node run-tsp.js` | `scripts/test node`: `tests/test_tsp_corpus.py` runs it |
| the grammars under Shiki | `./shiki-check.sh` | a throwaway `node:22-slim` container that installs `shiki@3` (the network needed once); `SHIKI_MODULES=<node_modules>` skips the install |

Each prints a line per failed mark (`file:line:col: expected X, got Y (why)`) and a count, and exits 1 on any failure.

## A change of syntax

The spec first. Then a snippet here with marks for it, then the grammar and `tsp.js` until both runs pass.
