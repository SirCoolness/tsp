# TSP grammars

TextMate grammars for TSP ([docs/spec.md](../docs/spec.md)). Shiki, VS Code and GitHub's Linguist all read this format.

| File | Scope | Files | What it covers |
|---|---|---|---|
| `tsp.tmLanguage.json` | `source.tsp` | `.tsp` | TSP code. Embeds JSX, and a `<?lang … ?>` / `<??lang … ??>` block in its own language's grammar (`source.python`, `source.rust`, `source.sql`, `source.ts` and others). An unknown language reads as plain text |
| `tsp-template.tmLanguage.json` | `text.tspx` | `.tspx` | templates (`reminder.md.tspx`). Text by default. `<? … ?>` (with its `+` / `-` marks) and `${ … }` hold `source.tsp`, and `<?python … ?>` embeds Python as it does in a `.tsp` file |

Both grammars, and the code browser's `../site/tsp.js`, are checked against one corpus of marked snippets: [../corpus](../corpus/README.md). A change of syntax adds a snippet there first.

Scope names follow the usual TextMate conventions (`entity.name.type`, `entity.name.function`, `storage.type`, `meta.decorator`, `string.template`), so any theme colours them. A few are TSP's own and need a theme rule if a host wants them to stand out: `keyword.other.authorship.user.tsp` / `.agent.tsp` (`@user`, `@agent`), `keyword.other.typed-hole.tsp` (`???`), `keyword.operator.pipe.tsp` (`|>`), `constant.numeric.date.tsp` (`2026-12-11`).

## Registering with Shiki

```ts
import tsp from "./tsp.tmLanguage.json";
import tspx from "./tsp-template.tmLanguage.json";

const langs = [
  { ...tsp, name: "tsp", scopeName: "source.tsp", embeddedLangs: ["python", "rust", "sql", "typescript", "tsx"] },
  { ...tspx, name: "tspx", scopeName: "text.tspx", embeddedLangs: ["tsp"] },
];
await createHighlighter({ themes: [...], langs: [...langs] });
```

`embeddedLangs` lists the languages that `<?lang ?>` blocks may use. Leave one out and its blocks still tokenize, as plain text inside the block.

## Templates over their output's language

A template's inner extension names its output's language (`page.html.tspx` is HTML). `text.tspx` alone shows that text as plain text. To highlight the text as that language as well, a host registers one grammar per inner extension that includes the outer language and injects the tags into it. This is how ERB and Blade work in VS Code:

```ts
{
  name: "html-tspx",
  scopeName: "text.html.tspx",
  embeddedLangs: ["html", "tsp", "tspx"],
  patterns: [{ include: "text.html.basic" }],
  injections: {
    "L:text.html.tspx - (meta.embedded.block.tsp | meta.template.expression.tspx)": {
      patterns: [{ include: "text.tspx#tags" }],
    },
  },
}
```

The host picks the grammar from the inner extension: `.html.tspx` → `text.html.tspx`, `.md.tspx` → a markdown one built the same way, and anything it doesn't know → `text.tspx`. Injected this way, the tags work inside the outer language's own tokens too: `<p class="${cls}">` highlights `cls` as TSP.
