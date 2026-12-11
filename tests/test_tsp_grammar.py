"""TSP's TextMate grammars (grammar/): what Shiki, VS Code and GitHub read to highlight `.tsp`
files and `.tspx` templates. These checks need no network and no Shiki:

  1. both files are JSON, with the scope names and file types hosts register them under;
  2. every `include` names a rule that exists: one of the grammar's own, one of source.tsp's, or another language's
     grammar (a `<?python ?>` block's source.python);
  3. every regex compiles. The grammars are Oniguruma, which Python's `re` mostly reads; a pattern `re` can't read for a
     known Oniguruma-only reason (a look-behind whose branches differ in length) is listed in a skip, not failed;
  4. the parts the spec settles: `//` is floor division, never a comment; `<?lang … ?>` and `<??lang … ??>` close with
     as many `?` as they opened with; the template's tags hold source.tsp.

Text only."""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GRAMMARS = ROOT / "grammar"
TSP_FILE, TEMPLATE_FILE = GRAMMARS / "tsp.tmLanguage.json", GRAMMARS / "tsp-template.tmLanguage.json"
REGEX_KEYS = ("match", "begin", "end", "while")
# Python's `re` rejects these for reasons that are Oniguruma features, not mistakes
ONIGURUMA_ONLY = ("look-behind requires fixed-width pattern", r"bad escape \h", r"bad escape \G", r"bad escape \p")
BACKREF = re.compile(r"(?<!\\)((?:\\\\)*)\\([1-9])")    # \2 in an end pattern: the begin's second group
CAPTURE_REF = re.compile(r"\$([0-9]+)")


def load(path: Path) -> dict:
    return json.loads(path.read_text())


def rules(node, where="$"):
    """Every rule object in a grammar, with a path to name it by."""
    if isinstance(node, dict):
        if any(k in node for k in REGEX_KEYS + ("include", "patterns")):
            yield where, node
        for key, value in node.items():
            yield from rules(value, f"{where}.{key}")
    elif isinstance(node, list):
        for i, value in enumerate(node):
            yield from rules(value, f"{where}[{i}]")


def scope_names(node):
    """Every scope name a grammar gives: rule names, content names and capture names."""
    if isinstance(node, dict):
        for key in ("name", "contentName"):
            if isinstance(node.get(key), str):
                yield key, node[key]
        for value in node.values():
            yield from scope_names(value)
    elif isinstance(node, list):
        for value in node:
            yield from scope_names(value)


def compile_end(end: str, begin: str) -> re.Pattern:
    """An end pattern may refer back to its begin's groups (`\\2`): stand a literal in for each."""
    return re.compile(BACKREF.sub(lambda m: m.group(1) + "(?:x)", end))


class TspGrammarTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tsp = load(TSP_FILE)
        cls.template = load(TEMPLATE_FILE)
        cls.grammars = {"tsp": cls.tsp, "template": cls.template}

    def test_scope_names_and_file_types(self):
        self.assertEqual(self.tsp["scopeName"], "source.tsp")
        self.assertEqual(self.tsp["fileTypes"], ["tsp"])
        self.assertEqual(self.template["scopeName"], "text.tspx")
        self.assertEqual(self.template["fileTypes"], ["tspx"])

    def test_every_scope_a_grammar_gives_ends_in_its_language(self):
        # a theme or a host can then tell TSP's tokens from an embedded language's
        for key, name in scope_names(self.tsp["repository"]):
            if key == "contentName" and not name.endswith(".tsp"):
                continue                      # the embedded language's own scope: source.python, meta.embedded.block.sql
            for part in name.split():
                self.assertTrue(part.endswith(".tsp"), name)
        for key, name in scope_names(self.template["repository"]):
            for part in name.split():
                self.assertTrue(part.endswith((".tspx", ".tsp")) or part == "source.tsp", name)

    def test_every_include_resolves(self):
        known = {"source.tsp": self.tsp, "text.tspx": self.template}
        external = {s for _, r in rules(self.tsp) for s in [r.get("include", "")]
                    if s and not s.startswith(("#", "$")) and "#" not in s and s not in known}
        for scope in external:              # another language's grammar, loaded by the host beside this one
            self.assertRegex(scope, r"^(source|text)\.[\w.]+$")
        for label, grammar in self.grammars.items():
            for where, rule in rules(grammar):
                ref = rule.get("include")
                if not ref or ref in ("$self", "$base") or ref in external or ref in known:
                    continue
                scope, _, name = ref.partition("#")
                target = known[scope] if scope else grammar
                with self.subTest(grammar=label, at=where, include=ref):
                    self.assertIn(scope or grammar["scopeName"], known)
                    self.assertIn(name, target["repository"])

    def regexes(self):
        """(grammar, path, key, rule, pattern, compiled or the re.error) for every regex in both grammars."""
        for label, grammar in self.grammars.items():
            for where, rule in rules(grammar):
                for key in REGEX_KEYS:
                    if key not in rule:
                        continue
                    try:
                        compiled = compile_end(rule[key], rule.get("begin", "")) if key in ("end", "while") \
                            else re.compile(rule[key])
                    except re.error as e:
                        compiled = e
                    yield label, where, key, rule, rule[key], compiled

    def test_every_regex_compiles(self):
        for label, where, key, rule, pattern, compiled in self.regexes():
            with self.subTest(grammar=label, at=f"{where}.{key}", pattern=pattern):
                if isinstance(compiled, re.error):
                    self.assertTrue(any(reason in str(compiled) for reason in ONIGURUMA_ONLY), str(compiled))
                    continue
                captures = rule.get({"begin": "beginCaptures", "end": "endCaptures"}.get(key, "captures")) \
                    or rule.get("captures") or {}
                for group, capture in captures.items():
                    self.assertLessEqual(int(group), compiled.groups, f"capture {group}")
                    for ref in CAPTURE_REF.findall(capture.get("name", "")):
                        self.assertLessEqual(int(ref), compiled.groups, capture["name"])
                refs = [int(m.group(2)) for m in BACKREF.finditer(pattern)] if key == "end" else []
                if refs:
                    try:
                        begin_groups = re.compile(rule["begin"]).groups
                    except re.error:
                        continue
                    self.assertLessEqual(max(refs), begin_groups, "an end refers to a group its begin lacks")

    def test_oniguruma_only_patterns_are_listed(self):
        skipped = [f"{label} {where}.{key}: {compiled}" for label, where, key, _, _, compiled in self.regexes()
                   if isinstance(compiled, re.error)]
        if skipped:
            self.skipTest(f"Python's re can't read {len(skipped)} Oniguruma pattern(s); Shiki reads them: "
                          + "; ".join(skipped))

    def test_floor_division_is_never_a_comment(self):
        comments = self.tsp["repository"]["comments"]["patterns"]
        self.assertTrue(comments)
        for rule in comments:
            self.assertIsNone(re.match(rule["begin"], "// not a comment"), rule["begin"])
        ops = [r["match"] for r in self.tsp["repository"]["operators"]["patterns"] if "match" in r]
        self.assertTrue(any(re.fullmatch(p, "//") for p in ops))

    def test_a_date_takes_its_offset(self):
        date = self.tsp["repository"]["dates"]["match"]
        for text in ("2026-12-11", "2026-12-11T10:00Z", "2026-12-11T10:00+02:00", "2026-12-11T10:00:30.5-05:00"):
            self.assertEqual(re.search(date, f"at = {text};").group(0), text)

    def test_other_languages_open_and_close_with_as_many_question_marks(self):
        known = self.tsp["repository"]["embedded-known"]["patterns"]
        by_scope = {r["contentName"]: r for r in known}
        for scope, opener in (("source.python", "python"), ("source.rust", "rust"), ("source.sql", "sql"),
                              ("source.ts", "ts")):
            rule = by_scope[scope]
            self.assertEqual(rule["patterns"], [{"include": scope}])
            for marks in ("?", "??"):
                begin = re.match(rule["begin"], f"<{marks}{opener}\n")
                self.assertIsNotNone(begin, (scope, marks))
                self.assertEqual(begin.group(2), marks)
            self.assertIsNone(re.match(rule["begin"], f"<?{opener}x"), "a longer name is another language")
            self.assertEqual(rule["end"], r"(\2)(>)")
        other = self.tsp["repository"]["embedded-other"]["patterns"][0]
        self.assertNotIn("patterns", other)   # an unknown language is plain text
        self.assertTrue(re.match(other["begin"], "<?prolog "))
        for text in ("Task<?int>", "stream<?str>", "list<?int>"):   # `?T` in a generic opens nothing
            self.assertIsNone(re.search(other["begin"], text), text)

    def test_contextual_words_are_keywords_only_in_place(self):
        # `after` opens a set-up hook only at a line's start before a block, `lazy` marks a field only before its
        # name, `matching` names a method family only before its pattern, `none` declares a reason only before a
        # capitalised name, `namespace` only at a line's start, `group` only before `name = (`: all stay plain names
        # elsewhere
        patterns = self.tsp["repository"]["keywords"]["patterns"]
        words = ("after", "lazy", "matching", "none", "namespace", "group")
        rule = {w: next(r["match"] for r in patterns if w in r.get("match", "")) for w in words}
        cases = {
            "after": (("after {", "    after{"), ("x.after()", "after()", "x.after {", "for s in after {")),
            "none": (("none Archived;", "none Redacted(by: UserId);"), ("let none = 1;", "x.none", "f(none)")),
            "namespace": (("namespace .Retry;", "namespace shop.models;", "namespace ..X {"), ("x.namespace", "f(namespace)")),
            "group": (("group rgb = (r, g, b);", "    @componentwise group lit = (r, g);"), ("group = 1", "let g = group;")),
            "lazy": (("lazy total: Money",), ("lazy = 1", "lazyTotal", "x.lazy y")),
            "matching": (('methodof Checks matching "check*"',), ("let matching = xs;", "len(matching)", "matching.x")),
        }
        for word, (yes, no) in cases.items():
            for text in yes:
                self.assertTrue(re.search(rule[word], text), (word, text))
            for text in no:
                self.assertIsNone(re.search(rule[word], text), (word, text))

    def test_ref_global_and_reserved_members(self):
        repo = self.tsp["repository"]
        for text, expected in (("ref value", "storage.modifier"), ("global.Data", "keyword"), ("ref.current", "variable")):
            matches = [rule["name"] for rule in repo["keywords"]["patterns"] + repo["names"]["patterns"]
                       if "match" in rule and "name" in rule and re.match(rule["match"], text)]
            self.assertTrue(matches and matches[0].startswith(expected), (text, matches))
        for word in ("None", "return", "if"):
            first = next(rule for rule in repo["member-access"]["patterns"] if re.match(rule["match"], "." + word))
            self.assertEqual(first["captures"]["2"]["name"], "variable.other.property.tsp")

    def test_a_keyword_is_a_name_where_a_name_fits(self):
        # only fifteen words are reserved: any other keyword before `:`, `?:`, `=` or `.` is a name
        rule = self.tsp["repository"]["contextual-names"]["match"]
        for text in ("type: str", "class: str", "from?: date", "record = 1", "record.from", "shared.log"):
            self.assertTrue(re.match(rule, text), text)
        for text in ("type Point = {", "record Tag(", "class X {", "if: 1", "return.x", "x == y", "None.Archived",
                     "this.x", "open: {", "a::b"):
            self.assertIsNone(re.match(rule, text), text)

    def test_leading_dots_are_the_parent_namespace_and_the_one_above(self):
        rule = self.tsp["repository"]["parent-namespace"]["match"]
        for text, dots in (("..Ledger", ".."), ("(..Ledger.post)", ".."), ("...Audit.log", "..."), ("[...Audit]", "...")):
            m = re.search(rule, text)
            self.assertTrue(m, text)
            self.assertEqual(m.group(1), dots, text)                  # TSP spreads with *, so ... is never the spread
        for text in ("0..n", "a..b", "f(x)..g"):
            self.assertIsNone(re.search(rule, text), text)

    def test_global_and_ref_are_keywords_only_where_they_read_as_one(self):
        kws = [p["match"] for p in self.tsp["repository"]["keywords"]["patterns"] if "match" in p]
        glob = next(m for m in kws if "global" in m)
        ref = next(m for m in kws if "]" in m and "])ref(?=" in m)
        self.assertTrue(re.search(glob, "let o = global.shop.Order;"))
        for text in ("x.global.y", "global(1)"):
            self.assertIsNone(re.search(glob, text), text)
        for text in ("function move(ref p: Point)", "move(ref a);", "f(x, ref q.pos)"):
            self.assertTrue(re.search(ref, text), text)
        for text in ("let ref = 3;", "x.ref a", "Ref<Order>"):
            self.assertIsNone(re.search(ref, text), text)

    def test_a_generic_close_is_not_the_enum_shorthand(self):
        shorthand = self.tsp["repository"]["enum-shorthand"]["match"]
        self.assertIsNone(re.search(shorthand, "patch<Settings>.parse(x)"))
        for text in ("let s: Step = .Verified;", "@export(.graphql)", "f(.Billing.InvoiceSent)"):
            self.assertTrue(re.search(shorthand, text), text)

    def test_template_tags_hold_tsp(self):
        repo = self.template["repository"]
        self.assertEqual(repo["code"]["patterns"], [{"include": "source.tsp"}])
        self.assertEqual(repo["print"]["patterns"][-1], {"include": "source.tsp"})
        begin = re.match(repo["code"]["begin"], "<?- params a: int ?>")
        self.assertEqual((begin.group(2), begin.group(3), begin.group(4)), ("?", "-", "params"))
        end = re.compile(repo["code"]["end"].replace(r"\2", re.escape(begin.group(2))))
        self.assertEqual(end.match("+?>").groups(), ("+", "?", ">"))
        self.assertIn({"include": "source.tsp#embedded-known"}, repo["tags"]["patterns"])

    def test_a_template_tag_naming_another_language_is_not_tsp(self):
        repo = self.template["repository"]
        tags = repo["tags"]["patterns"]
        self.assertLess(tags.index({"include": "#other"}), tags.index({"include": "#code"}))
        other = repo["other"]
        self.assertNotIn("patterns", other)
        for text in ("<?xml version='1.0'?>", "<?prolog x ?>"):
            self.assertTrue(re.match(other["begin"], text), text)
        for text in ("<? x ?>", "<?tsp x ?>", "<?params a: int ?>", "<?- params a ?>", "<?= x ?>"):
            self.assertIsNone(re.match(other["begin"], text), text)


if __name__ == "__main__":
    unittest.main()
