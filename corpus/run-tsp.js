// The corpus against the site's tokenizer and indexer (../site/tsp.js), as the viewer colours a file: each corpus
// file analysed as a project of its own, each token given the CSS class the viewer gives it (TSP.tokenClass).
// Usage: node run-tsp.js [corpus-dir]. Prints one line per failed mark; exits 1 on any.
"use strict";
const fs = require("fs");
const path = require("path");
const { check, readMarks } = require("./marks.js");
const TSP = require(path.join(__dirname, "..", "site", "tsp.js"));

// the viewer's CSS classes (tokenClass) as the corpus's kinds
const CLASS_KIND = { k: "keyword", s: "string", n: "number", c: "comment", d: "doc", at: "attribute", o: "operator",
  p: "punctuation", ip: "punctuation", hole: "hole", tag: "tag", "tx-t": "text", ty: "type", bt: "type", tp: "type",
  fn: "function", bf: "function", en: "enum-member", fd: "property", mb: "property", ja: "property", va: "variable",
  pa: "variable", aa: "variable", ns: "variable", "": "variable", lb: "label", st: "string" };

function kindOf(project, t) {
  if (t.foreign) return "embedded";
  if (t.t === "num" && t.date) return "date";
  const cls = TSP.tokenClass(project, t);
  return CLASS_KIND[cls] || `class ${cls}`;
}

const dir = process.argv[2] || __dirname;
const files = fs.readdirSync(dir).filter(f => /\.tspx?$/.test(f)).sort();
let failures = [], count = 0;
for (const f of files) {
  const src = fs.readFileSync(path.join(dir, f), "utf8");
  const project = TSP.analyse([{ path: f, src }]);
  const toks = project.files[0].toks.filter(t => t.t !== "ws" && t.t !== "nl")
    .map(t => ({ start: t.s, end: t.s + t.v.length, kind: kindOf(project, t), why: `${t.t} ${JSON.stringify(t.v.slice(0, 20))}` }));
  count += readMarks(src, f).length;
  failures = failures.concat(check(src, f, toks));
}
for (const line of failures) console.log(line);
console.log(`tsp.js: ${count - failures.length} of ${count} marks in ${files.length} files`);
process.exit(failures.length ? 1 : 0);
