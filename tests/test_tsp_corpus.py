"""The TSP corpus (corpus/): snippet files with marks naming the token kind at a spot, run
against both of TSP's tokenizers. This module runs the site's tsp.js side under node; the TextMate grammar side needs
Shiki, which no test container has, and runs from corpus/shiki-check.sh in a throwaway node container.

Also checked here: the runner fails on a wrong mark (it isn't vacuous), both runners map onto the same kinds, and the
corpus covers the newer syntax of the spec.

Run: python3 -m unittest discover -s tests -p test_tsp_corpus.py -v"""
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

CORPUS = Path(__file__).resolve().parent.parent / "corpus"
NODE = shutil.which("node")
# the spec's newer syntax: each must appear in a corpus file (marks check most of them)
NEW_SYNTAX = ("matching", "lazy", "after {", "abstract", "panic", "fold", "merge", "patch<", "alias ", "@around",
              "@sample", "@discover", "@order", "@export", "@json", "@version", "@attribute", "comptime function",
              ".Data", "enum Billing", "reflect(",
              "@wrap", "typeof Checkout.submit", "T extends record", "by: (item: T)", "_: logOnly",
              "F extends callable", "const ", "copy(", "none Archived", "None.Archived", "settings {", "namespace .",
              "..Ledger", "is let c: Circle", "(let o: Order", " as Circle", "tone?: .Info", "@name(", "constructor {",
              "protected ", "<Self>", "async (x) =>", "<? template ", "group rgb", "@swizzle(", "c.(r, a)",
              "@componentwise", '??? "', "??? : ", ">> (24, 16, 8)", "@ REC709", "fromBits(",
              "|> switch {", "|> if (", "rest = backorder", "if (_.", "flow intake(input,")


def kinds():
    text = (CORPUS / "marks.js").read_text()
    return set(re.findall(r'"([a-z-]+)"', re.search(r"const KINDS = \[(.*?)\];", text, re.S).group(1)))


def node(*args, cwd=CORPUS):
    return subprocess.run([NODE, *map(str, args)], cwd=cwd, capture_output=True, text=True, timeout=120)


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class TspJsSideTest(unittest.TestCase):
    def test_every_mark_holds_for_tsp_js(self):
        run = node(CORPUS / "run-tsp.js")
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        self.assertRegex(run.stdout, r"tsp\.js: (\d+) of \1 marks in \d+ files")

    def test_a_wrong_mark_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "wrong.tsp").write_text("let n = 1;\n/* <- type */\n/*      ^ string */\n")
            run = node(CORPUS / "run-tsp.js", tmp)
        self.assertEqual(run.returncode, 1, run.stdout + run.stderr)
        self.assertIn("wrong.tsp:1:1: expected type, got keyword", run.stdout)
        self.assertIn("wrong.tsp:1:9: expected string, got number", run.stdout)
        self.assertIn("tsp.js: 0 of 2 marks", run.stdout)

    def test_an_unknown_kind_is_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "bad.tsp").write_text("let n = 1;\n/* <- keywrd */\n")
            run = node(CORPUS / "run-tsp.js", tmp)
        self.assertNotEqual(run.returncode, 0)
        self.assertIn('unknown kind "keywrd"', run.stderr)


CLASSES = """
const TSP = require(process.argv[1]);
const src = require("fs").readFileSync(0, "utf8");
const p = TSP.analyse([{ path: "a.tsp", src }]);
const out = p.files[0].toks.filter(t => t.t === "id" || t.t === "kw").map(t => [t.line, t.v, TSP.tokenClass(p, t)]);
console.log(JSON.stringify(out));
"""


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class TspJsResolutionTest(unittest.TestCase):
    """What only resolution decides, which the corpus leaves unmarked: the viewer's class for names in context."""

    def classes(self, src):
        run = subprocess.run([NODE, "-e", CLASSES, str(CORPUS.parent / "site" / "tsp.js")], input=src,
                             capture_output=True, text=True, timeout=60)
        self.assertEqual(run.returncode, 0, run.stderr)
        return [tuple(x) for x in __import__("json").loads(run.stdout)]

    def test_matching_is_a_name_outside_a_method_family(self):
        got = self.classes("let matching = [r for r in rows];\nlet n = len(matching);\n"
                           'type CheckName = methodof Checks matching "check*";\n')
        self.assertIn((1, "matching", "va"), got)
        self.assertIn((2, "matching", "va"), got)
        self.assertIn((3, "matching", "k"), got)

    def test_an_enum_alias_is_a_member_and_leaves_the_rest_of_the_enum_alone(self):
        got = self.classes("enum Step: int {\n    Placed = 1\n    alias Submitted = Placed\n"
                           "    next(): ?Step => Step.tryFrom(this.value + 1);\n}\n")
        self.assertIn((3, "Submitted", "en"), got)
        self.assertIn((3, "Placed", "en"), got)
        self.assertEqual([c for line, v, c in got if line == 4 and v == "Step"], ["ty", "ty"])

    def test_an_import_path_is_a_namespace(self):
        got = self.classes("import { log } from shared.log;\nimport { Row } from media.encode.detail;\n")
        self.assertEqual([g for g in got if g[0] == 1 and g[1] == "log"][-1], (1, "log", "ns"))
        self.assertIn((2, "detail", "ns"), got)

    def test_a_nested_generic_close_is_not_the_enum_shorthand(self):
        got = self.classes("let x = list<list<int>>.parse(raw);\n")
        self.assertNotIn((1, "parse", "en"), got)

    def test_after_is_a_keyword_only_at_the_start_of_a_line(self):
        got = self.classes("trait T {\n    after {\n        x();\n    }\n}\nfor s in after { s; }\n")
        self.assertIn((2, "after", "k"), got)
        self.assertNotIn((6, "after", "k"), got)

    def test_a_keyword_is_a_name_where_a_name_fits(self):
        got = self.classes("function f(type: str, from: date): str { ??? }\nlet record = 1;\nlet n = record.from;\n"
                           "record Tag(kind: str);\nif (x) { return type; }\n")
        self.assertNotIn((1, "type", "k"), got)
        self.assertNotIn((1, "from", "k"), got)
        self.assertNotIn((2, "record", "k"), got)
        self.assertNotIn((3, "record", "k"), got)
        self.assertIn((4, "record", "k"), got)
        self.assertIn((5, "return", "k"), got)

    def test_var_is_no_longer_a_keyword_and_const_is(self):
        got = self.classes("const a = 1;\nlet var = 2;\n")
        self.assertIn((1, "const", "k"), got)
        self.assertNotIn((2, "var", "k"), got)

    def test_a_template_is_named_after_its_file_in_camel_case(self):
        run = subprocess.run([NODE, "-e", "const T = require(process.argv[1]); const p = T.analyse([{path: 'mail/invoice-email.md.tspx', "
                              "src: '<? params a: int ?>\\nx'}]); console.log(p.defs.filter(d => d.kind === 'template').map(d => d.name).join())",
                              str(CORPUS.parent / "site" / "tsp.js")], capture_output=True, text=True, timeout=60)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(run.stdout.strip(), "invoiceEmail")


class CorpusTest(unittest.TestCase):
    def test_both_runners_map_onto_the_marks_kinds(self):
        known = kinds()
        tsp_side = (CORPUS / "run-tsp.js").read_text()
        mapped = set(re.findall(r':\s*"([a-z-]+)"', re.search(r"const CLASS_KIND = \{(.*?)\};", tsp_side, re.S).group(1)))
        self.assertLessEqual(mapped, known)
        shiki_side = (CORPUS / "run-shiki.mjs").read_text()
        returned = set(re.findall(r'\],\s*"([a-z-]+)"\]', shiki_side)) | set(re.findall(r'return "([a-z-]+)"', shiki_side))
        self.assertTrue(returned)
        self.assertLessEqual(returned, known)
        for runner in (tsp_side, shiki_side):
            self.assertIn('require("./marks.js")', runner)

    def test_every_file_has_marks(self):
        files = sorted(CORPUS.glob("*.tsp*"))
        self.assertGreaterEqual(len(files), 8)
        mark = re.compile(r"^\s*(?:/\*|#|--)?\s*(\^|<-)\s*[a-z-]+\s*(?:\*/)?\s*$", re.M)
        for f in files:
            with self.subTest(file=f.name):
                self.assertGreaterEqual(len(mark.findall(f.read_text())), 3)

    def test_the_new_syntax_is_covered(self):
        text = "\n".join(f.read_text() for f in CORPUS.glob("*.tsp*"))
        for word in NEW_SYNTAX:
            with self.subTest(syntax=word):
                self.assertIn(word, text)

    def test_methodof_names_methods_only(self):
        """A method's type is `typeof T.m`; `methodof T` is names only, so never `methodof T.m`."""
        spec = CORPUS.parent / "docs" / "spec.md"
        for f in [spec, *CORPUS.glob("*.tsp*")]:
            with self.subTest(file=f.name):
                self.assertNotRegex(f.read_text(), r"methodof\s+\w+\.\w")


if __name__ == "__main__":
    unittest.main()
