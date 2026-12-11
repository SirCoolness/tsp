// The corpus's marks, read the same way for both tokenizers (run-tsp.js: the site's tsp.js; run-shiki.mjs: the
// TextMate grammars under Shiki).
//
// A mark is a line under the line it checks, tree-sitter style: `^ kind` names the kind of the token at the caret's
// column, `<- kind` the token at the mark line's first column. The mark may sit in a comment of whatever language
// that line is in (`/* ^ type */`, `# ^ embedded`) or bare in a template's text. Several mark lines may follow one
// line; they all check the last line that isn't a mark.
"use strict";

// The kinds a mark can name. Each tokenizer maps its own classes or scopes onto these (kindOfClass, kindOfScopes).
const KINDS = ["keyword", "type", "function", "enum-member", "property", "variable", "label", "string", "number",
  "date", "comment", "doc", "attribute", "operator", "punctuation", "hole", "tag", "embedded", "text"];

const MARK = /^(\s*)(?:\/\*|#|--)?(\s*)(\^|<-)\s*([a-z-]+)\s*(?:\*\/)?\s*$/;

/** [{line, col, offset, kind, at}] for a corpus file's source: `line` and `col` 0-based, `offset` into src. */
function readMarks(src, file) {
  const lines = src.split("\n");
  const starts = []; { let o = 0; for (const l of lines) { starts.push(o); o += l.length + 1; } }
  const marks = [];
  let target = -1;
  lines.forEach((text, i) => {
    const m = MARK.exec(text);
    if (!m || target < 0) { target = i; return; }
    const col = m[3] === "<-" ? m[1].length : text.indexOf("^");
    if (!KINDS.includes(m[4])) throw new Error(`${file}:${i + 1}: unknown kind "${m[4]}" (kinds: ${KINDS.join(", ")})`);
    if (col >= lines[target].length) throw new Error(`${file}:${i + 1}: the mark points past the end of line ${target + 1}`);
    marks.push({ line: target, col, offset: starts[target] + col, kind: m[4], at: `${file}:${target + 1}:${col + 1}`,
      text: lines[target].slice(col, col + 24) });
  });
  return marks;
}

/** The token covering `offset`, from [{start, end, ...}] sorted by start. */
function tokenAt(tokens, offset) {
  return tokens.find(t => t.start <= offset && offset < t.end) || null;
}

/** Check every mark of one file against its tokens, each with a `kind`. Returns failure messages. */
function check(src, file, tokens) {
  const out = [];
  for (const m of readMarks(src, file)) {
    const t = tokenAt(tokens, m.offset);
    const got = t ? t.kind : "nothing";
    if (got !== m.kind) out.push(`${m.at}: expected ${m.kind}, got ${got}${t && t.why ? ` (${t.why})` : ""} at "${m.text}"`);
  }
  return out;
}

module.exports = { KINDS, readMarks, tokenAt, check };
