// The corpus against the TextMate grammars (../grammar) under Shiki, as editors highlight a file.
// Needs `shiki` installed beside it or on NODE_PATH: no test container has npm packages, so this runs in a
// throwaway node container (README.md, Running it). Usage: node run-shiki.mjs [corpus-dir]. Exits 1 on any failure.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createHighlighter } from "shiki";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { check, readMarks } = require("./marks.js");
const grammar = name => JSON.parse(fs.readFileSync(path.join(here, "..", "grammar", name), "utf8"));

// a token's scopes, innermost last, as the corpus's kinds: the first scope from the inside that says
const RULES = [
  [/^comment\.block\.documentation/, "doc"], [/^comment/, "comment"],
  [/^keyword\.other\.typed-hole/, "hole"],
  [/^(keyword\.other\.authorship|punctuation\.decorator|entity\.name\.function\.decorator)/, "attribute"],
  [/^constant\.numeric\.date/, "date"], [/^constant\.numeric/, "number"],
  [/^(punctuation\.section\.embedded|entity\.name\.tag\.language)/, "tag"],
  [/^(string|punctuation\.definition\.string)/, "string"],
  [/^variable\.other\.enummember/, "enum-member"],
  [/^(entity\.name\.type|support\.type|entity\.other\.inherited-class)/, "type"],
  [/^(entity\.name\.function|support\.function)/, "function"],
  [/^entity\.name\.label/, "label"],
  [/^(keyword\.operator\.expression|keyword\.operator\.new)/, "keyword"],
  [/^(keyword\.operator|storage\.type\.function\.arrow)/, "operator"],
  [/^(keyword|storage|constant\.language|variable\.language)/, "keyword"],
  [/^(variable\.other\.(property|object\.property)|entity\.other\.attribute-name)/, "property"],
  [/^variable/, "variable"],
  [/^punctuation/, "punctuation"],
];
function kindOf(scopes) {
  const inner = scopes.slice(1);                       // [0] is the file's own scope
  if (inner.some(s => /^source\./.test(s) && s !== "source.tsp") || inner.includes("string.unquoted.embedded.other.tsp")) {
    const last = inner[inner.length - 1] || "";
    if (/^(punctuation\.section\.embedded|entity\.name\.tag\.language)/.test(last)) return "tag";
    return "embedded";
  }
  for (let k = scopes.length - 1; k >= 0; k--) {
    const rule = RULES.find(([re]) => re.test(scopes[k]));
    if (rule) return rule[1];
  }
  return scopes[0] === "text.tspx" ? "text" : "variable";
}

const tsp = grammar("tsp.tmLanguage.json"), tspx = grammar("tsp-template.tmLanguage.json");
const highlighter = await createHighlighter({
  themes: ["github-dark"],
  langs: ["python", "sql", "rust", "typescript",
    { ...tsp, name: "tsp", scopeName: "source.tsp", embeddedLangs: ["python", "rust", "sql", "typescript"] },
    { ...tspx, name: "tspx", scopeName: "text.tspx", embeddedLangs: ["tsp"] }],
});

const dir = process.argv[2] || here;
const files = fs.readdirSync(dir).filter(f => /\.tspx?$/.test(f)).sort();
let failures = [], count = 0;
for (const f of files) {
  const src = fs.readFileSync(path.join(dir, f), "utf8");
  const lines = highlighter.codeToTokensBase(src, { lang: f.endsWith(".tspx") ? "tspx" : "tsp", theme: "github-dark", includeExplanation: true });
  const toks = [];
  lines.forEach(line => {
    for (const tok of line) {
      let at = tok.offset;                             // from the file's start
      for (const part of tok.explanation || []) {
        const scopes = part.scopes.map(s => s.scopeName);
        if (part.content.trim()) toks.push({ start: at, end: at + part.content.length, kind: kindOf(scopes), why: scopes.slice(1).join(" ") });
        at += part.content.length;
      }
    }
  });
  count += readMarks(src, f).length;
  failures = failures.concat(check(src, f, toks));
}
for (const line of failures) console.log(line);
console.log(`shiki: ${count - failures.length} of ${count} marks in ${files.length} files`);
process.exit(failures.length ? 1 : 0);
