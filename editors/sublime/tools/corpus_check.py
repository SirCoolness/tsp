"""The corpus (../../corpus) against the Sublime package's grammars, under Sublime Text's own syntax_tests runner.

  corpus_check.py gen <corpus-dir> <tests-dir>   writes a syntax_test_* file per corpus file
  corpus_check.py check <corpus-dir> <output>    reads syntax_tests' output and checks each mark's kind

Each corpus mark becomes an assertion that can't pass (`^ tsp.probe`), so syntax_tests reports the token's real scope
stack at every mark. Those scopes go through the same kind mapping as run-shiki.mjs, and each kind is compared with the
mark's, as the Shiki check does. Exits 1 on any failed or unread mark.
"""
import re
import sys
from pathlib import Path

PROBE = "tsp.probe"
MARK = re.compile(r"^(\s*)(?:/\*|#|--)?(\s*)(\^|<-)\s*([a-z-]+)\s*(?:\*/)?\s*$")
TOKEN = {".tsp": ("/*", " */", "Packages/TSP/TSP.tmLanguage"), ".tspx": ("#", "", "Packages/TSP/TSP-Template.tmLanguage")}

# run-shiki.mjs's RULES: the first scope from the inside that one of these matches names the kind
RULES = [
    (r"^comment\.block\.documentation", "doc"), (r"^comment", "comment"),
    (r"^keyword\.other\.typed-hole", "hole"),
    (r"^(keyword\.other\.authorship|punctuation\.decorator|entity\.name\.function\.decorator)", "attribute"),
    (r"^constant\.numeric\.date", "date"), (r"^constant\.numeric", "number"),
    (r"^(punctuation\.section\.embedded|entity\.name\.tag\.language)", "tag"),
    (r"^(string|punctuation\.definition\.string)", "string"),
    (r"^variable\.other\.enummember", "enum-member"),
    (r"^(entity\.name\.type|support\.type|entity\.other\.inherited-class)", "type"),
    (r"^(entity\.name\.function|support\.function)", "function"),
    (r"^entity\.name\.label", "label"),
    (r"^(keyword\.operator\.expression|keyword\.operator\.new)", "keyword"),
    (r"^(keyword\.operator|storage\.type\.function\.arrow)", "operator"),
    (r"^(keyword|storage|constant\.language|variable\.language)", "keyword"),
    (r"^(variable\.other\.(property|object\.property)|entity\.other\.attribute-name)", "property"),
    (r"^variable", "variable"),
    (r"^punctuation", "punctuation"),
]


def kind_of(scopes):
    inner = scopes[1:]
    if any(s.startswith("source.") and s != "source.tsp" for s in inner) or "string.unquoted.embedded.other.tsp" in inner:
        last = inner[-1] if inner else ""
        return "tag" if re.match(r"^(punctuation\.section\.embedded|entity\.name\.tag\.language)", last) else "embedded"
    for scope in reversed(scopes):
        for pattern, kind in RULES:
            if re.match(pattern, scope):
                return kind
    return "text" if scopes[0] == "text.tspx" else "variable"


def marks(src):
    """[(line, col, kind)] as marks.js reads them: line is the checked line, 0-based."""
    out, target = [], -1
    for i, text in enumerate(src.split("\n")):
        m = MARK.match(text)
        if not m or target < 0:
            target = i
            continue
        col = len(m.group(1)) if m.group(3) == "<-" else text.index("^")
        out.append((target, col, m.group(4), i))
    return out


def corpus_files(corpus):
    return sorted(p for p in Path(corpus).iterdir() if p.suffix in TOKEN)


def test_name(path):
    return "syntax_test_" + path.name


def gen(corpus, tests):
    tests = Path(tests)
    tests.mkdir(parents=True, exist_ok=True)
    for path in corpus_files(corpus):
        token, close, syntax = TOKEN[path.suffix]
        lines = path.read_text().split("\n")
        for _target, col, _kind, at in marks(path.read_text()):
            text = lines[at]
            if "<-" in text and text.lstrip().lstrip("/*#-").lstrip().startswith("<-"):
                lines[at] = " " * col + token + " <- " + PROBE + close
            elif col > len(token):
                lines[at] = token + " " * (col - len(token)) + "^ " + PROBE + close
            # a caret too close to the line's start for the token stays as it is: check() reports it as unread
        header = f'{token} SYNTAX TEST "{syntax}"{close}'
        (tests / test_name(path)).write_text("\n".join([header] + lines))


def actual_scopes(output):
    """{(test file name, 1-based line, 1-based col): [scopes]} from syntax_tests' failure blocks."""
    found, current = {}, None
    for line in output.split("\n"):
        m = re.match(r"^\S*/(syntax_test_[^:/]+):(\d+):(\d+)$", line.strip())
        if m:
            current = (m.group(1), int(m.group(2)), int(m.group(3)))
            continue
        if current and line.strip() == "actual:":
            current = (*current, "actual")
            continue
        if current and len(current) == 4:
            m = re.match(r"^\s*\|\s*[\^]+\s+(.*)$", line)
            if m:
                found[current[:3]] = m.group(1).split()
                current = None
    return found


def check(corpus, output_file):
    output = Path(output_file).read_text()
    found = actual_scopes(output)
    failures, total = [], 0
    for path in corpus_files(corpus):
        name = test_name(path)
        for line, col, kind, _at in marks(path.read_text()):
            total += 1
            scopes = found.get((name, line + 2, col + 1))   # +1 for the header line, +1 for 1-based
            if scopes is None:
                failures.append(f"{path.name}:{line + 1}:{col + 1}: expected {kind}, not read (no assertion ran here)")
                continue
            got = kind_of(scopes)
            if got != kind:
                failures.append(f"{path.name}:{line + 1}:{col + 1}: expected {kind}, got {got} ({' '.join(scopes[1:])})")
    for f in failures:
        print(f)
    files = len(corpus_files(corpus))
    print(f"sublime: {total - len(failures)} of {total} marks in {files} files")
    return 1 if failures else 0


if __name__ == "__main__":
    mode, *args = sys.argv[1:]
    sys.exit(gen(*args) or 0 if mode == "gen" else check(*args))
