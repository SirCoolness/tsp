#!/usr/bin/env python3
"""Build a static site for browsing a folder of TSP code.

    python3 build.py <src-dir> <out-dir> [--title <text>]

The site is the viewer next to this file (index.html, app.js, tsp.js, nav.js, style.css), the project's source files under
`<out-dir>/src/`, and `manifest.json`, the list the viewer loads. Any static file server can serve it; opened as a
file:// page, the browser blocks the viewer's fetches.

Sources are `*.tsp`, templates (`*.tspx`, named `<name>.<ext>.tspx`), and Gherkin `*.feature` files. Everything else is skipped,
and so are hidden files and folders. Order, which the explorer and the go-to list follow:
  - within a folder, the folder's `files.json` (a JSON list of paths relative to it, which may reach into its
    subfolders) when there is one; the files it doesn't list come after, in the default order
  - the default order: `scope.tsp`, then `index.tsp`, then the rest alphabetically
  - folders depth first: a folder's own files, then each subfolder in full, alphabetically

Folders, which the explorer shows as VS Code does:
  - a folder's `files.json` may name subfolders too: they come in its order, before the ones it doesn't name
  - a translation pair is a folder holding `original/` (code in another language: every file there but
    `files.json`) and `tsp/` (the same system in TSP). The viewer opens it as a split editor, the original left, with
    each side's statement count and the ratio (count_statements: layout is free, what a reader carries is the number
    of statements), and the line counts on hover. The manifest lists the pairs (`pairs`)
  - a source folder holding only folders is a workspace of projects: each top-level folder resolves its own names,
    as does each side of a pair (`roots` in the manifest). One with files of its own is one project

Levels (docs/spec.md, Levels), which the explorer shows as L0 to L3 badges (`levels` in the manifest):
  - a level root is a folder holding a file of its own name (`orders/orders.tsp`, its entry), and the source folder
    itself when it is one project, whether or not it holds a file named after it (`<name>.tsp`, by the title's name)
  - under a root: the entry is L0, its other files L1 (all its files L0 when it has no entry); a subfolder's
    `index.tsp` L1 and its other files L2; anything deeper L3. The nearest root wins; a pair's side reads in levels only
    from a root at or inside it

Standard library only; runs on Python 3.11 and later.
"""
import argparse
import json
import re
import shutil
import sys
from pathlib import Path, PurePosixPath

HERE = Path(__file__).resolve().parent
ASSETS = ("index.html", "app.js", "tsp.js", "nav.js", "style.css")
ORDER_FILE = "files.json"
FIRST = ("scope.tsp", "index.tsp")
SOURCE_EXTS = (".tsp", ".tspx", ".feature")
SOURCES_DIR = "src"
GENERATOR = "tsp-site"  # the manifest's mark that this script built the folder
PAIR_SIDES = ("original", "tsp")
STALE = ("p", "browse.html", "gallery.css")  # what an older build of this script wrote, removed on a rebuild
COMMENTS_JS = "code-comments.js"  # the comments add-on, copied in only with --comments
COMMENTS_TAGS = '<script src="/_orch/site.js"></script>\n<script src="code-comments.js"></script>\n'
# a file's language, for a pair's line counts, by extension
LANGUAGES = {".cs": "C#", ".cpp": "C++", ".cc": "C++", ".h": "C++", ".hpp": "C++", ".c": "C", ".hlsl": "HLSL",
             ".glsl": "GLSL", ".vert": "GLSL", ".frag": "GLSL", ".wgsl": "WGSL", ".php": "PHP", ".ts": "TypeScript", ".tsx": "TypeScript",
             ".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript", ".go": "Go", ".py": "Python", ".rs": "Rust",
             ".sql": "SQL", ".sh": "Shell", ".html": "HTML", ".css": "CSS", ".tsp": "TSP", ".tspx": "TSP"}


class BuildError(Exception):
    """A problem with the input or the output folder, said plainly."""


def is_source(name: str) -> bool:
    """`*.tsp`, `*.tspx` (a template) or `*.feature`, with a name before the extension."""
    if name.startswith("."):
        return False
    return any(name.endswith(ext) and len(name) > len(ext) for ext in SOURCE_EXTS)


def find_pairs(src: Path) -> list[str]:
    """Every translation pair under `src` (a folder with `original/` and `tsp/`), as POSIX paths relative to it."""
    found = []
    for path in sorted(src.rglob(PAIR_SIDES[0])):
        rel = path.parent.relative_to(src)
        if path.is_dir() and (path.parent / PAIR_SIDES[1]).is_dir() and not any(x.startswith(".") for x in rel.parts):
            found.append(rel.as_posix())
    return found


def find_sources(src: Path, pairs: list[str] = ()) -> set[str]:
    """Every source file under `src`, as a POSIX path relative to it. Hidden files and folders are skipped. Under a
    pair's `original/` every file is a source but the order files."""
    originals = tuple((PurePosixPath(p) / PAIR_SIDES[0]).as_posix() + "/" for p in pairs)
    found = set()
    for path in src.rglob("*"):
        rel = path.relative_to(src)
        if any(part.startswith(".") for part in rel.parts) or not path.is_file():
            continue
        posix = rel.as_posix()
        if is_source(path.name) or (posix.startswith(tuple(o.removeprefix("./") for o in originals)) and path.name != ORDER_FILE):
            found.add(posix)
    return found


def default_key(name: str):
    """`scope.tsp`, then `index.tsp`, then the rest alphabetically (case-insensitive, then exact)."""
    return (FIRST.index(name) if name in FIRST else len(FIRST), name.casefold(), name)


def read_order(src: Path, folder: str, warn) -> list[str]:
    """The folder's files.json, as paths relative to `src`; [] when there is none."""
    path = src / folder / ORDER_FILE
    if not path.is_file():
        return []
    shown = (PurePosixPath(folder) / ORDER_FILE).as_posix()
    try:
        entries = json.loads(path.read_text(encoding="utf-8"))
    except (ValueError, UnicodeDecodeError) as e:
        raise BuildError(f"{shown} is not valid JSON: {e}") from None
    if not isinstance(entries, list) or not all(isinstance(e, str) for e in entries):
        raise BuildError(f"{shown} must be a JSON list of file names, like [\"index.tsp\", \"detail/rules.tsp\"]")
    out = []
    for entry in entries:
        rel = PurePosixPath(folder) / entry
        if entry.startswith("/") or ".." in PurePosixPath(entry).parts:
            warn(f"{shown}: skipped {entry!r}: list files inside the folder only")
            continue
        out.append(PurePosixPath(*[p for p in rel.parts if p != "."]).as_posix())
    return out


def order_sources(src: Path, sources: set[str], warn=lambda msg: None) -> list[str]:
    """The sources in reading order (see the module doc)."""
    folders: dict[str, list[str]] = {}
    for rel in sources:
        parent = PurePosixPath(rel).parent.as_posix()
        folders.setdefault(parent, []).append(rel)
        # every folder on the way down, so a folder holding only subfolders is still walked
        p = PurePosixPath(parent)
        while p.as_posix() != ".":
            p = p.parent
            folders.setdefault(p.as_posix(), [])
    out: list[str] = []
    placed: set[str] = set()

    def walk(folder: str):
        named_dirs: list[str] = []
        for rel in read_order(src, folder, warn):
            if rel in placed:
                continue
            if rel in folders and (src / rel).is_dir():
                named_dirs.append(rel)   # a subfolder: walked in this order, after the folder's own files
                continue
            if rel not in sources:
                shown = (PurePosixPath(folder) / ORDER_FILE).as_posix()
                missing = not (src / rel).exists()
                warn(f"{shown}: skipped {rel!r}: " + ("no such file" if missing else "not a TSP, template or feature file"))
                continue
            out.append(rel)
            placed.add(rel)
        for rel in sorted(folders.get(folder, []), key=lambda r: default_key(PurePosixPath(r).name)):
            if rel not in placed:
                out.append(rel)
                placed.add(rel)
        subs = sorted((f for f in folders if f != folder and PurePosixPath(f).parent.as_posix() == folder),
                      key=lambda f: (named_dirs.index(f) if f in named_dirs else len(named_dirs), default_key(PurePosixPath(f).name)))
        for sub in subs:
            walk(sub)

    walk(".")
    return out


def check_out_dir(src: Path, out: Path):
    """Refuse an output folder that would hold the sources, or one with other things in it."""
    if out == src or src in out.parents:
        raise BuildError(f"the output folder {out} is inside the source folder {src}: pick one outside it")
    if out in src.parents:
        raise BuildError(f"the output folder {out} holds the source folder {src}: pick one outside it")
    if out.exists() and not out.is_dir():
        raise BuildError(f"{out} is a file, not a folder")
    if out.is_dir() and any(out.iterdir()) and not built_here(out):
        raise BuildError(f"{out} has files in it and no manifest.json of ours, so it isn't a site this script built: "
                         "pick an empty or new folder")


def built_here(out: Path) -> bool:
    """Whether `out` holds a site this script built: its manifest carries our mark, or (a build from before the
    mark) has only a title and a list of files under src/. A browser extension's manifest.json is neither."""
    try:
        m = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    if not isinstance(m, dict):
        return False
    if m.get("generator") == GENERATOR:
        return True
    files = m.get("files")
    return (set(m) == {"title", "files"} and isinstance(files, list)
            and all(isinstance(f, str) and f.startswith(SOURCES_DIR + "/") for f in files))


def count_lines(src: Path, rels: list[str]) -> int:
    """Lines with something on them, over the files."""
    return sum(1 for rel in rels for line in (src / rel).read_text(encoding="utf-8", errors="replace").splitlines() if line.strip())


# ---------- statements ----------
# The size of a side is its statement count, not its lines: TSP spreads a pipe one stage per line, and layout costs a
# reader nothing. TSP and the C family count `;`-terminated statements (not the `;` of a `for (;;)` header), each block
# statement once at its closing brace (a declaration, an `if … else`), and in TSP a block's value line too. Go counts
# the semicolons its lexer inserts at line ends; Python its logical lines. Other files (JSON, go.mod) count none.
C_FAMILY = {"C#", "C++", "C", "HLSL", "GLSL", "WGSL", "PHP", "TypeScript", "JavaScript", "Rust", "CSS", "SQL", "Shell"}
CLAUSES = ("else", "catch", "finally", "orelse", "elif", "except")
FOREIGN = re.compile(r"<(\?+)([a-z][a-z0-9]*)\s(.*?)\1>", re.S)


def strip_code(text: str, lang: str) -> str:
    """The code with its comments removed and its string contents blanked, quotes kept, newlines kept."""
    out, i, n = [], 0, len(text)
    hash_comments = lang in ("Python", "PHP", "Shell")
    while i < n:
        c = text[i]
        if text.startswith("/*", i) and lang != "Python":
            e = text.find("*/", i + 2)
            e = n if e < 0 else e + 2
            out.append("\n" * text.count("\n", i, e)); i = e; continue
        if (text.startswith("//", i) and lang not in ("Python", "TSP")) or (c == "#" and hash_comments):
            e = text.find("\n", i)
            i = n if e < 0 else e; continue
        if lang == "Python" and text.startswith(('"""', "'''"), i):
            q = text[i:i + 3]; e = text.find(q, i + 3); e = n if e < 0 else e + 3
            out.append('""' + "\n" * text.count("\n", i, e)); i = e; continue
        if c in "\"'`" and not (c == "'" and lang == "Rust"):
            j = i + 1
            while j < n and text[j] != c and (c == "`" or text[j] != "\n"):
                j += 2 if text[j] == "\\" else 1
            out.append(c + c + "\n" * text.count("\n", i, j)); i = j + 1; continue
        out.append(c); i += 1
    return "".join(out)


def count_c(code: str, values: bool = False) -> int:
    """Statements in C-family code (comments and strings stripped). `values`: TSP's block value lines count too."""
    count = 0
    frames = [{"block": True, "parens": 0, "content": False}]
    lines = code.split("\n")
    for ln, line in enumerate(lines):
        for i, c in enumerate(line):
            f = frames[-1]
            if c.isspace():
                continue
            if c in "([":
                f["parens"] += 1; f["content"] = True
            elif c in ")]":
                f["parens"] = max(0, f["parens"] - 1)
            elif c == ";":
                if f["parens"] == 0:
                    count += 1; f["content"] = False
            elif c == "{":
                before = line[:i].rstrip() or next((l.rstrip() for l in reversed(lines[:ln]) if l.strip()), "")
                word = re.search(r"([A-Za-z_]\w*)$", before)
                block = before.endswith(("=>", ")", "]", "?")) or (bool(word) and word.group(1) not in ("return", "with", "in"))
                f["content"] = True
                frames.append({"block": block, "parens": 0, "content": False})
            elif c == "}":
                inner = frames.pop() if len(frames) > 1 else {"block": False, "content": False}
                f = frames[-1]
                if values and inner["block"] and inner["content"]:
                    count += 1
                rest = line[i + 1:].strip()
                after = rest or next((l.strip() for l in lines[ln + 1:] if l.strip()), "")
                ends = not rest and not after.startswith(CLAUSES) and f["parens"] == 0
                if inner["block"] and ends:
                    count += 1; f["content"] = False
                else:
                    f["content"] = True
            else:
                f["content"] = True
    return count


GO_END = re.compile(r"([\w\"'`)\]}]|\+\+|--)$")


def count_go(code: str) -> int:
    """Go's statements: the semicolons its lexer inserts at line ends, and the ones written outside a `for` header."""
    count = 0
    for line in code.split("\n"):
        t = line.strip()
        if not t:
            continue
        if not t.startswith("for "):
            count += t.count(";")
        if GO_END.search(t):
            count += 1
    return count


def count_python(code: str) -> int:
    """Python's logical lines: brackets and backslashes join physical lines. Decorators, docstrings and the clauses
    of a compound statement (`else:`, `except …:`) don't count: the statement does."""
    count, depth, joined = 0, 0, ""
    for line in code.split("\n"):
        joined += " " + line.strip()
        depth += sum(line.count(o) for o in "([{") - sum(line.count(o) for o in ")]}")
        if depth > 0 or line.rstrip().endswith("\\"):
            continue
        t = joined.strip(); joined = ""; depth = 0
        if not t or t.startswith("@") or t in ('""', "''") or re.match(r"(else|elif|except|finally|try)\b.*:$", t):
            continue
        count += 1
    return count


def count_statements(text: str, lang: str) -> int:
    """One file's statements, by its language (see above). TSP's `<?lang … ?>` blocks count by their own language."""
    if lang == "TSP":
        inner = 0
        def foreign(m):
            nonlocal inner
            sub = {"python": "Python", "py": "Python", "go": "Go"}.get(m.group(2), "C")
            if m.group(2) != "tsp":
                inner += count_statements(m.group(3), sub)
                return "x"
            return m.group(0)
        code = FOREIGN.sub(foreign, text)
        return inner + count_c(strip_code(code, "TSP"), values=True)
    if lang == "Python":
        return count_python(strip_code(text, lang))
    if lang == "Go":
        return count_go(strip_code(text, lang))
    if lang in C_FAMILY:
        return count_c(strip_code(text, lang))
    return 0


def count_side(src: Path, rels: list[str]) -> int:
    """Statements over a side's files, each by its language."""
    return sum(count_statements((src / rel).read_text(encoding="utf-8", errors="replace"),
                                LANGUAGES.get(PurePosixPath(rel).suffix.lower(), "")) for rel in rels)


def language(src: Path, rels: list[str]) -> str:
    """The languages a side is written in, the one with most lines first: "C#", "Python, GLSL"."""
    lines: dict[str, int] = {}
    for rel in rels:
        name = LANGUAGES.get(PurePosixPath(rel).suffix.lower())
        if name:
            lines[name] = lines.get(name, 0) + count_lines(src, [rel])
    return ", ".join(sorted(lines, key=lambda k: -lines[k])) or "code"


def describe_pairs(src: Path, pairs: list[str], ordered: list[str]) -> list[dict]:
    """Each pair as the viewer needs it: its folder, each side's folder, files, statement and line counts and language,
    and the ratio of the statements."""
    out = []
    for pair in pairs:
        sides = {}
        for side in PAIR_SIDES:
            prefix = (PurePosixPath(pair) / side).as_posix() + "/"
            rels = [r for r in ordered if r.startswith(prefix.removeprefix("./"))]
            sides[side] = {"dir": f"{SOURCES_DIR}/{prefix}", "statements": count_side(src, rels), "lines": count_lines(src, rels),
                           "language": language(src, rels), "files": [f"{SOURCES_DIR}/{r}" for r in rels]}
        ratio = round(sides["original"]["statements"] / max(sides["tsp"]["statements"], 1), 1)
        out.append({"dir": f"{SOURCES_DIR}/{pair}/", **sides, "ratio": ratio})
    return out


def is_workspace(sources: set[str]) -> bool:
    """A source folder holding only folders is a workspace of projects."""
    return not any("/" not in rel for rel in sources)


def workspace_roots(src: Path, sources: set[str], pairs: list[str]) -> list[str]:
    """The folders that resolve names on their own: each top-level folder when the source folder holds only folders,
    and each side of every pair."""
    roots = []
    if is_workspace(sources):
        roots += sorted({rel.split("/")[0] for rel in sources})
    roots += [(PurePosixPath(p) / side).as_posix() for p in pairs for side in PAIR_SIDES]
    return [f"{SOURCES_DIR}/{r}/" for r in roots]


def find_levels(sources: set[str], name: str, workspace: bool, pairs: list[str]) -> dict[str, int]:
    """Each file's level, 0 to 3, by its nearest level root (the module docstring, Levels). Files under no root have none.
    `name` is the project's name (the entry of the source folder is `<name>.tsp`)."""
    roots = {}   # a root's folder, "" for the source folder, to its entry's file name or None
    for rel in sources:
        p = PurePosixPath(rel)
        if len(p.parts) >= 2 and p.name == p.parent.name + ".tsp":
            roots[p.parent.as_posix()] = p.name
    if not workspace:
        roots[""] = f"{name}.tsp" if f"{name}.tsp" in sources else None
    sides = sorted(((PurePosixPath(p) / side).as_posix() for p in pairs for side in PAIR_SIDES), key=len, reverse=True)
    levels = {}
    for rel in sources:
        parts = rel.split("/")
        side = next((sd for sd in sides if rel.startswith(sd + "/")), None)
        floor = len(PurePosixPath(side).parts) if side else 0   # a pair's side reads in levels only from itself down
        for depth in range(len(parts) - 1, floor - 1, -1):   # the nearest root first
            root = "/".join(parts[:depth])
            if root in roots:
                below, entry = parts[depth:], roots[root]
                if len(below) == 1:
                    levels[rel] = 0 if entry is None or below[0] == entry else 1
                elif len(below) == 2:
                    levels[rel] = 1 if below[1] == FIRST[1] else 2
                else:
                    levels[rel] = 3
                break
    return levels


def project_name(src: Path) -> str:
    """The project's name: the source folder's, or its parent's when the source folder is a `src/`."""
    return src.parent.name if src.name == SOURCES_DIR and src.parent.name else src.name


def build(src: Path, out: Path, title: str | None = None, warn=lambda msg: None, comments: bool = False) -> list[str]:
    """Write the site for `src` into `out`. Returns the manifest's file list."""
    src, out = src.resolve(), out.resolve()
    if not src.exists():
        raise BuildError(f"{src} doesn't exist")
    if not src.is_dir():
        raise BuildError(f"{src} is a file: give the folder that holds the TSP code")
    pairs = find_pairs(src)
    sources = find_sources(src, pairs)
    if not sources:
        raise BuildError(f"no TSP files in {src}: looked for *.tsp, *.tspx templates and *.feature files")
    check_out_dir(src, out)
    ordered = order_sources(src, sources, warn)   # reads every files.json before anything is written

    out.mkdir(parents=True, exist_ok=True)
    for stale in (SOURCES_DIR, COMMENTS_JS) + STALE:
        if (out / stale).is_dir():
            shutil.rmtree(out / stale)  # a rebuild: drop files the project no longer has
        elif (out / stale).is_file():
            (out / stale).unlink()
    for name in ASSETS:
        shutil.copyfile(HERE / name, out / name)
    if comments:  # served by a host with a comment store at /_orch/site.js: its site.js, then the add-on, before </body>
        shutil.copyfile(HERE / COMMENTS_JS, out / COMMENTS_JS)
        page = (out / "index.html").read_text(encoding="utf-8")
        (out / "index.html").write_text(page.replace("</body>", COMMENTS_TAGS + "</body>", 1), encoding="utf-8")
    for rel in ordered:
        dest = out / SOURCES_DIR / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src / rel, dest)
    if not title:
        title = project_name(src)
    files = [f"{SOURCES_DIR}/{rel}" for rel in ordered]
    manifest = {"generator": GENERATOR, "title": title, "files": files}
    roots = workspace_roots(src, sources, pairs)
    if roots:
        manifest["roots"] = roots
    if pairs:
        manifest["pairs"] = describe_pairs(src, pairs, ordered)
    levels = find_levels(sources, project_name(src), is_workspace(sources), pairs)
    if levels:
        manifest["levels"] = {f"{SOURCES_DIR}/{rel}": levels[rel] for rel in ordered if rel in levels}
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return files


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Build a static site for browsing a folder of TSP code.")
    ap.add_argument("src", type=Path, help="the folder of TSP code")
    ap.add_argument("out", type=Path, help="the folder to write the site into (new, empty, or an earlier build)")
    ap.add_argument("--title", help="the project's name in the site (default: the source folder's name)")
    ap.add_argument("--comments", action="store_true",
                    help="comments on lines, ranges and files, for a host that serves a comment store at /_orch/site.js")
    args = ap.parse_args(argv)
    warn = lambda msg: print(f"build.py: warning: {msg}", file=sys.stderr)  # noqa: E731
    try:
        files = build(args.src, args.out, args.title, warn, comments=args.comments)
    except BuildError as e:
        print(f"build.py: {e}", file=sys.stderr)
        return 2
    print(f"built {len(files)} files into {args.out.resolve()}: serve that folder with any static file server")
    return 0


if __name__ == "__main__":
    sys.exit(main())
