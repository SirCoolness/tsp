"""Tests for the TSP site builder (site/build.py): which files it picks up, the order it
lists them in, the manifest the viewer reads, and the plain messages it fails with. Also the viewer's indexer
(site/tsp.js, under node) where hover and go to definition depend on it: overloaded calls and wrappers.

All projects are made up in a temp dir. Run: python3 -m unittest discover -s tests -p test_tsp_site.py -v
"""
import json
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent / "site"
sys.path.insert(0, str(SITE))
import build  # noqa: E402


def run(*args):
    return subprocess.run([sys.executable, "-I", str(SITE / "build.py"), *map(str, args)], capture_output=True, text=True)


class Case(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.src, self.out = self.root / "proj" / "src", self.root / "site"
        self.src.mkdir(parents=True)

    def write(self, *paths, text="let x = 1;\n"):
        for rel in paths:
            p = self.src / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(text)

    def order(self, *paths, **files_json):
        """Write `paths`, and each `files_json[folder]` (folder "." for the root) as that folder's files.json."""
        self.write(*paths)
        for folder, entries in files_json.items():
            (self.src / folder.replace("__", "/") / "files.json").write_text(json.dumps(entries))
        return build.build(self.src, self.out)

    def manifest(self):
        return json.loads((self.out / "manifest.json").read_text())


class OrderTest(Case):
    def test_scope_then_index_then_alphabetical(self):
        files = self.order("zeta.tsp", "Alpha.tsp", "index.tsp", "beta.tsp", "scope.tsp")
        self.assertEqual(files, ["src/scope.tsp", "src/index.tsp", "src/Alpha.tsp", "src/beta.tsp", "src/zeta.tsp"])

    def test_folders_depth_first_after_the_folders_own_files(self):
        files = self.order("b/z.tsp", "b/a/deep.tsp", "a/one.tsp", "top.tsp", "b/index.tsp", "a/x/y.tsp")
        self.assertEqual(files, ["src/top.tsp", "src/a/one.tsp", "src/a/x/y.tsp",
                                 "src/b/index.tsp", "src/b/z.tsp", "src/b/a/deep.tsp"])

    def test_files_json_orders_the_folder_and_can_reach_into_subfolders(self):
        files = self.order("area/index.tsp", "area/rules.tsp", "area/detail/math.tsp", "area/detail/text.tsp",
                           area=["rules.tsp", "detail/text.tsp", "index.tsp"])
        # listed first in its order, then the folder's unlisted files, then subfolders without what was listed
        self.assertEqual(files, ["src/area/rules.tsp", "src/area/detail/text.tsp", "src/area/index.tsp",
                                 "src/area/detail/math.tsp"])

    def test_unlisted_files_come_after_the_list_in_the_default_order(self):
        files = self.order("b.tsp", "a.tsp", "scope.tsp", "c.tsp", **{".": ["c.tsp"]})
        self.assertEqual(files, ["src/c.tsp", "src/scope.tsp", "src/a.tsp", "src/b.tsp"])

    def test_files_json_entries_that_are_missing_or_not_sources_are_skipped_with_a_warning(self):
        self.write("a.tsp", "PLAN.md")
        (self.src / "files.json").write_text(json.dumps(["gone.tsp", "PLAN.md", "../escape.tsp", "a.tsp"]))
        warnings = []
        files = build.build(self.src, self.out, warn=warnings.append)
        self.assertEqual(files, ["src/a.tsp"])
        self.assertEqual(len(warnings), 3, warnings)
        said = "\n".join(warnings)
        self.assertIn("'gone.tsp': no such file", said)
        self.assertIn("'PLAN.md': not a TSP", said)
        self.assertIn("'../escape.tsp': list files inside the folder only", said)

    def test_a_bad_files_json_fails_plainly(self):
        self.write("a.tsp")
        (self.src / "files.json").write_text('{"a.tsp": 1}')
        with self.assertRaisesRegex(build.BuildError, "JSON list of file names"):
            build.build(self.src, self.out)
        (self.src / "files.json").write_text("[not json")
        with self.assertRaisesRegex(build.BuildError, "not valid JSON"):
            build.build(self.src, self.out)


class PickTest(Case):
    def test_templates_and_feature_files_are_picked_up_and_other_files_skipped(self):
        self.write("a.tsp", "mail/reminder.md.tspx", "mail/page.html.tspx", "mail/plain.tspx", "spec/orders.feature",
                   "notes.md", "data.json", "x.ts", "old.tsp.md", "a.tsp.bak", ".hidden.tsp", ".git/obj.tsp")
        (self.src / "files.json").write_text("[]")  # an order file, never a source itself
        files = build.build(self.src, self.out)
        self.assertEqual(files, ["src/a.tsp", "src/mail/page.html.tspx", "src/mail/plain.tspx",
                                 "src/mail/reminder.md.tspx", "src/spec/orders.feature"])

    def test_is_source(self):
        for name in ("a.tsp", "a.tspx", "reminder.md.tspx", "model.py.tspx", "orders.feature"):
            self.assertTrue(build.is_source(name), name)
        for name in ("a.ts", "a.tsx", "a.md", "tsp", ".tsp", ".tspx", ".a.tsp", "a.tsp.md", "a.tsp.", "files.json", "a.tspxx"):
            self.assertFalse(build.is_source(name), name)


class SiteTest(Case):
    def test_the_site_has_the_viewer_the_sources_and_the_manifest(self):
        self.write("scope.tsp", "billing/invoice.tsp")
        self.write("billing/mail.md.tspx", text="Dear ${name}\n")
        build.build(self.src, self.out, title="Billing <sketch>")
        for name in build.ASSETS:
            self.assertEqual((self.out / name).read_bytes(), (SITE / name).read_bytes(), name)
        self.assertEqual((self.out / "src/billing/mail.md.tspx").read_text(), "Dear ${name}\n")
        self.assertEqual(self.manifest(), {"generator": "tsp-site", "title": "Billing <sketch>",
                                           "files": ["src/scope.tsp", "src/billing/invoice.tsp", "src/billing/mail.md.tspx"],
                                           "levels": {"src/scope.tsp": 0, "src/billing/invoice.tsp": 2,
                                                      "src/billing/mail.md.tspx": 2}})

    def test_comments_add_the_add_on_and_its_script_tags(self):
        self.write("scope.tsp")
        build.build(self.src, self.out, comments=True)
        self.assertEqual((self.out / "code-comments.js").read_bytes(), (SITE / "code-comments.js").read_bytes())
        page = (self.out / "index.html").read_text()
        self.assertIn('<script src="/_orch/site.js"></script>', page)
        self.assertIn('<script src="code-comments.js"></script>', page)
        self.assertLess(page.index("code-comments.js"), page.index("</body>"))

    def test_without_comments_the_site_is_unchanged(self):
        self.write("scope.tsp")
        build.build(self.src, self.out)
        self.assertFalse((self.out / "code-comments.js").exists())
        self.assertEqual((self.out / "index.html").read_bytes(), (SITE / "index.html").read_bytes())

    def test_a_rebuild_without_comments_drops_the_add_on(self):
        self.write("scope.tsp")
        build.build(self.src, self.out, comments=True)
        build.build(self.src, self.out)
        self.assertFalse((self.out / "code-comments.js").exists())
        self.assertNotIn("code-comments.js", (self.out / "index.html").read_text())

    def test_the_comments_flag_on_the_command_line(self):
        self.write("scope.tsp")
        r = run(self.src, self.out, "--comments")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue((self.out / "code-comments.js").is_file())

    def test_the_title_defaults_to_the_projects_folder(self):
        self.write("a.tsp")
        build.build(self.src, self.out)
        self.assertEqual(self.manifest()["title"], "proj")  # the folder is proj/src, so the project's name
        other = self.root / "catalog"
        other.mkdir()
        (other / "a.tsp").write_text("")
        build.build(other, self.root / "site2")
        self.assertEqual(json.loads((self.root / "site2/manifest.json").read_text())["title"], "catalog")

    def test_a_rebuild_drops_files_the_project_no_longer_has(self):
        self.write("a.tsp", "old/b.tsp")
        build.build(self.src, self.out)
        (self.src / "old/b.tsp").unlink()
        files = build.build(self.src, self.out)
        self.assertEqual(files, ["src/a.tsp"])
        self.assertFalse((self.out / "src/old").exists())

    def test_the_viewer_has_no_sample_specific_text(self):
        for name in build.ASSETS:
            text = (SITE / name).read_text()
            for word in ("sample", "invoice", "billing", "shipping"):
                # `@sample` is the language's attribute, not a sample project
                self.assertNotRegex(text, rf"(?i)(?<!@)\b{word}\b", f"{name} mentions {word!r}")


class FailureTest(Case):
    def test_a_missing_folder_fails_with_a_plain_message(self):
        p = run(self.root / "nope", self.out)
        self.assertEqual(p.returncode, 2)
        self.assertIn("doesn't exist", p.stderr)
        self.assertNotIn("Traceback", p.stderr)

    def test_an_empty_folder_fails_with_a_plain_message(self):
        (self.src / "notes.md").write_text("no code here")
        p = run(self.src, self.out)
        self.assertEqual(p.returncode, 2)
        self.assertIn("no TSP files in", p.stderr)
        self.assertNotIn("Traceback", p.stderr)
        self.assertFalse(self.out.exists())

    def test_a_file_instead_of_a_folder_fails_plainly(self):
        self.write("a.tsp")
        p = run(self.src / "a.tsp", self.out)
        self.assertEqual(p.returncode, 2)
        self.assertIn("is a file", p.stderr)

    def test_an_output_folder_with_other_things_in_it_is_left_alone(self):
        self.write("a.tsp")
        self.out.mkdir()
        (self.out / "keep.txt").write_text("mine")
        p = run(self.src, self.out)
        self.assertEqual(p.returncode, 2)
        self.assertIn("isn't a site this script built", p.stderr)
        self.assertEqual(sorted(x.name for x in self.out.iterdir()), ["keep.txt"])

    def test_a_folder_with_someone_elses_manifest_is_left_alone(self):
        self.write("a.tsp")
        (self.out / "src").mkdir(parents=True)
        (self.out / "manifest.json").write_text('{"manifest_version": 3}')  # a browser extension
        (self.out / "src/background.ts").write_text("mine")
        p = run(self.src, self.out)
        self.assertEqual(p.returncode, 2)
        self.assertIn("isn't a site this script built", p.stderr)
        self.assertEqual((self.out / "src/background.ts").read_text(), "mine")
        self.assertEqual(json.loads((self.out / "manifest.json").read_text()), {"manifest_version": 3})

    def test_a_build_from_before_the_mark_is_rebuilt(self):
        self.write("a.tsp")
        (self.out / "src").mkdir(parents=True)
        (self.out / "manifest.json").write_text('{"title": "old", "files": ["src/gone.tsp"]}')
        (self.out / "src/gone.tsp").write_text("")
        build.build(self.src, self.out)
        self.assertEqual(self.manifest()["files"], ["src/a.tsp"])
        self.assertFalse((self.out / "src/gone.tsp").exists())

    def test_an_output_folder_inside_the_sources_is_refused(self):
        self.write("a.tsp")
        with self.assertRaisesRegex(build.BuildError, "inside the source folder"):
            build.build(self.src, self.src / "site")

    def test_the_cli_builds_and_says_where(self):
        self.write("a.tsp")
        p = run(self.src, self.out, "--title", "Mine")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("built 1 files into", p.stdout)
        self.assertEqual(self.manifest()["title"], "Mine")


class StatementCountTest(unittest.TestCase):
    """Size is counted in statements (build.count_statements): layout is free, so a pipe one stage per line or
    arguments one per line count once, as written on one line would."""

    def count(self, lang, src):
        return build.count_statements(textwrap.dedent(src), lang)

    def test_tsp_counts_statements_value_lines_and_declarations_not_lines(self):
        one = self.count("TSP", "let x = a |> f |> g;\nfunction h(): int {\n    let y = 1;\n    y + 1\n}\n")
        spread = self.count("TSP", """\
            let x = a
                |> f
                |> g;
            function h(): int {
                let y = Payment(
                    lease = l,
                    n = 1,
                );
                y + 1
            }
            """)
        self.assertEqual((one, spread), (4, 4))              # the multi-line pipe and call are one statement each

    def test_tsp_counts_another_languages_block_by_that_language(self):
        self.assertEqual(self.count("TSP", "function f(xs: list[int]): int <?python\n    a = [x * 2\n         for x in xs]\n    return sum(a)\n?>\n"), 2)

    def test_c_family_counts_semicolons_and_block_ends_not_for_headers(self):
        src = """\
            class A {
                void F() {
                    for (int i = 0; i < 3; i++) { G(); }
                    if (x) { H(); } else { I(); }
                }
            }
            """
        self.assertEqual(self.count("C#", src), 7)
        self.assertEqual(self.count("C++", "int main() {\n    return 0;\n}\n"), 2)
        self.assertEqual(self.count("GLSL", "void main() {\n    vec3 c = vec3(1.0);\n    gl_FragColor = vec4(c, 1.0);\n}\n"), 3)
        self.assertEqual(self.count("PHP", "<?php\nclass A {\n    public function f() {\n        $x = 1; # note\n        return $x;\n    }\n}\n"), 4)

    def test_js_counts_a_chain_over_lines_once(self):
        src = "const f = (x) => {\n  return x\n    .map(y => y + 1)\n    .filter(Boolean);\n};\nexport function g() { return 1; }\n"
        self.assertEqual((self.count("TypeScript", src), self.count("JavaScript", src)), (4, 4))

    def test_go_counts_the_semicolons_its_lexer_inserts(self):
        self.assertEqual(self.count("Go", "func f() {\n\tfor i := 0; i < 3; i++ {\n\t\tg(i,\n\t\t\t2)\n\t}\n}\n"), 3)

    def test_python_counts_logical_lines_not_decorators_docstrings_or_clauses(self):
        src = '@dec\ndef f(a,\n      b):\n    """doc"""\n    x = [1,\n         2]\n    if x:\n        g()\n    else:\n        h()\n'
        self.assertEqual(self.count("Python", src), 5)

    @unittest.skipUnless(shutil.which("node"), "node is not installed (scripts/test node runs it)")
    def test_the_viewer_counts_tsp_as_the_build_does(self):
        files = [p for p in sorted((SITE.parent / "examples").rglob("*.tsp")) if "<?" not in p.read_text() and "</" not in p.read_text() and "/original/" not in p.as_posix()]  # JSX: the build reads raw braces
        script = "const T = require(process.argv[1]); const fs = require('fs');" \
                 "console.log(JSON.stringify(process.argv.slice(2).map(p => T.countStatements(fs.readFileSync(p, 'utf8')))));"
        run = subprocess.run(["node", "-e", script, str(SITE / "tsp.js"), *map(str, files)], capture_output=True, text=True, timeout=60)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(json.loads(run.stdout), [build.count_statements(p.read_text(), "TSP") for p in files])

    @unittest.skipUnless(shutil.which("node"), "node is not installed (scripts/test node runs it)")
    def test_hover_shows_a_declarations_fields_and_parameters_one_per_line(self):
        script = "const T = require(process.argv[1]); console.log(JSON.stringify(process.argv.slice(2).map(T.signatureLines)));"
        sigs = ["record PaymentForm(lease: LeaseId, amount: decimal(10, 2), paidOn: date);",
                "struct Area { min: vec2; max: vec2; }", "function f(): int"]
        run = subprocess.run(["node", "-e", script, str(SITE / "tsp.js"), *sigs], capture_output=True, text=True, timeout=60)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(json.loads(run.stdout), [
            "record PaymentForm(\n    lease: LeaseId,\n    amount: decimal(10, 2),\n    paidOn: date,\n);",
            "struct Area {\n    min: vec2;\n    max: vec2;\n}",
            "function f(): int",                                      # nothing to split
        ])

    def test_comments_strings_and_unknown_files_count_nothing(self):
        self.assertEqual(self.count("TSP", "/* a; b; */\nlet s = \"x; y\";\n"), 1)
        self.assertEqual(self.count("", '{"a": 1}'), 0)


class PairTest(Case):
    """A folder with original/ and tsp/ is a translation pair: the original side takes any file, and the manifest lists it."""

    def sample(self):
        self.write("translations/unity/original/Recorder.cs", text="class Recorder {\n\n    void Add() { }\n}\n")
        self.write("translations/unity/original/Patch.cs", text="class Patch { }\n")
        self.write("translations/unity/original/notes.md", text="# notes\n")
        (self.src / "translations/unity/original/files.json").write_text('["Patch.cs", "Recorder.cs"]')
        self.write("translations/unity/tsp/stats.tsp", text="/** A stats mod. */\nclass Recorder {}\n")
        self.write("shaders/frame.tsp")
        return build.build(self.src, self.out)

    def test_the_original_side_takes_any_file_but_its_order_file(self):
        files = self.sample()
        self.assertEqual(files, ["src/shaders/frame.tsp", "src/translations/unity/original/Patch.cs",
                                 "src/translations/unity/original/Recorder.cs", "src/translations/unity/original/notes.md",
                                 "src/translations/unity/tsp/stats.tsp"])

    def test_the_manifest_lists_each_pair_with_its_sides_statements_lines_and_ratio(self):
        self.sample()
        pair = self.manifest()["pairs"][0]
        self.assertEqual(pair["dir"], "src/translations/unity/")
        self.assertEqual(pair["original"]["dir"], "src/translations/unity/original/")
        self.assertEqual((pair["original"]["statements"], pair["original"]["language"], pair["tsp"]["statements"], pair["ratio"]), (3, "C#", 1, 3.0))
        self.assertEqual((pair["original"]["lines"], pair["tsp"]["lines"]), (5, 2))      # kept for hover
        self.assertEqual(pair["original"]["files"][0], "src/translations/unity/original/Patch.cs")
        self.assertEqual(pair["tsp"]["files"], ["src/translations/unity/tsp/stats.tsp"])

    def test_a_folder_of_folders_is_a_workspace_and_each_pair_side_resolves_its_own_names(self):
        self.sample()
        self.assertEqual(self.manifest()["roots"], ["src/shaders/", "src/translations/", "src/translations/unity/original/",
                                                    "src/translations/unity/tsp/"])

    def test_a_project_with_files_of_its_own_is_one_project(self):
        self.write("index.tsp", "billing/invoice.tsp", "library/book.tsp")
        build.build(self.src, self.out)
        self.assertNotIn("roots", self.manifest())
        self.assertNotIn("pairs", self.manifest())

    def test_other_files_outside_a_pair_are_still_skipped(self):
        self.write("a.tsp", "notes.md", "x.cs")
        self.assertEqual(build.build(self.src, self.out), ["src/a.tsp"])

    def test_a_rebuild_drops_what_an_older_gallery_build_wrote(self):
        self.write("a/a.tsp")
        build.build(self.src, self.out)
        (self.out / "p/old").mkdir(parents=True)
        (self.out / "browse.html").write_text("old")
        (self.out / "gallery.css").write_text("old")
        build.build(self.src, self.out)
        for stale in ("p", "browse.html", "gallery.css"):
            self.assertFalse((self.out / stale).exists(), stale)


class FolderOrderTest(Case):
    def test_files_json_can_order_subfolders(self):
        files = self.order("alpha/a.tsp", "beta/b.tsp", "gamma/c.tsp", **{".": ["gamma", "alpha"]})
        self.assertEqual(files, ["src/gamma/c.tsp", "src/alpha/a.tsp", "src/beta/b.tsp"])

    def test_a_named_subfolder_comes_after_the_folders_own_files(self):
        files = self.order("top.tsp", "sub/x.tsp", **{".": ["sub", "top.tsp"]})
        self.assertEqual(files, ["src/top.tsp", "src/sub/x.tsp"])


class LevelTest(Case):
    """Levels (docs/spec.md, Levels): the manifest's `levels`, by the nearest level root."""
    SHOP = ("shop.tsp", "scope.tsp", "contracts.tsp", "orders/index.tsp", "orders/price.tsp", "orders/detail/tax.tsp",
            "mail/receipt.md.tspx")
    WANT = {"shop.tsp": 0, "scope.tsp": 1, "contracts.tsp": 1, "orders/index.tsp": 1, "orders/price.tsp": 2,
            "orders/detail/tax.tsp": 3, "mail/receipt.md.tspx": 2}

    def levels(self, src):
        build.build(src, self.out)
        return self.manifest().get("levels", {})

    def make(self, folder, *paths):
        for rel in paths:
            p = self.root / folder / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("let x = 1;\n")
        return self.root / folder

    def test_a_project_built_from_its_own_folder_is_its_own_level_root(self):
        src = self.make("tsp-src/shop", *self.SHOP)
        self.assertEqual(self.levels(src), {f"src/{rel}": lv for rel, lv in self.WANT.items()})

    def test_built_from_the_parent_the_same_files_get_the_same_levels(self):
        src = self.make("tsp-src", *(f"shop/{rel}" for rel in self.SHOP))
        self.assertEqual(self.levels(src), {f"src/shop/{rel}": lv for rel, lv in self.WANT.items()})

    def test_a_src_folder_takes_its_projects_name_for_the_entry(self):
        src = self.make("shop/src", *self.SHOP)
        self.assertEqual(self.levels(src)["src/shop.tsp"], 0)

    def test_with_no_file_named_after_it_the_source_folders_files_are_l0_and_each_folder_one_deeper(self):
        src = self.make("plain", "scope.tsp", "flow.tsp", "contracts.tsp", "orders/index.tsp", "orders/price.tsp",
                        "orders/detail/tax.tsp", "orders/detail/deeper/more.tsp")
        self.assertEqual(self.levels(src), {"src/scope.tsp": 0, "src/flow.tsp": 0, "src/contracts.tsp": 0,
                                            "src/orders/index.tsp": 1, "src/orders/price.tsp": 2,
                                            "src/orders/detail/tax.tsp": 3, "src/orders/detail/deeper/more.tsp": 3})

    def test_a_folder_holding_a_file_of_its_own_name_is_a_nearer_root(self):
        src = self.make("shop", "shop.tsp", "billing/billing.tsp", "billing/rates.tsp", "billing/run/index.tsp",
                        "billing/run/step.tsp")
        self.assertEqual(self.levels(src), {"src/shop.tsp": 0, "src/billing/billing.tsp": 0, "src/billing/rates.tsp": 1,
                                            "src/billing/run/index.tsp": 1, "src/billing/run/step.tsp": 2})

    def test_a_workspace_has_no_source_root_only_folders_with_an_entry(self):
        src = self.make("ws", "shaders/blur.tsp", "shaders/frame.tsp", "app/app.tsp", "app/ui/index.tsp")
        self.assertEqual(self.levels(src), {"src/app/app.tsp": 0, "src/app/ui/index.tsp": 1})

    def test_a_pairs_sides_take_no_levels_from_the_source_root(self):
        src = self.make("proj", "proj.tsp", "translations/unity/original/Recorder.cs", "translations/unity/tsp/stats.tsp",
                        "translations/unity/tsp/game/game.tsp", "translations/unity/tsp/game/score.tsp")
        self.assertEqual(self.levels(src), {"src/proj.tsp": 0, "src/translations/unity/tsp/game/game.tsp": 0,
                                            "src/translations/unity/tsp/game/score.tsp": 1})

    def test_the_viewer_reads_the_levels_from_the_manifest(self):
        app = (SITE / "app.js").read_text()
        self.assertIn("m.levels", app)
        self.assertNotIn("findLevelRoots", app)


class ExamplesTest(unittest.TestCase):
    """The repo's own examples/ build as one workspace with no warnings, and every translation is shorter in TSP."""

    def test_the_examples_build_cleanly(self):
        examples = SITE.parent / "examples"
        with tempfile.TemporaryDirectory() as tmp:
            warnings = []
            build.build(examples, Path(tmp) / "site", warn=warnings.append)
            m = json.loads((Path(tmp) / "site/manifest.json").read_text())
        self.assertEqual(warnings, [])
        self.assertGreaterEqual(len(m["pairs"]), 10)
        self.assertEqual(m["files"][0], "src/one-system/rentbook/rentbook.tsp")   # the examples' files.json order
        for pair in m["pairs"]:
            self.assertLess(pair["tsp"]["statements"], pair["original"]["statements"], pair["dir"])
        for root in m["roots"]:
            self.assertTrue(any(f.startswith(root) for f in m["files"]), root)
        # each example folder is its own project: only rentbook/ and the shop (a folder with a file of its own name) read
        # in levels
        r, s = "src/one-system/rentbook/", "src/pipelines/shop/"
        self.assertEqual(m["levels"], {f"{r}rentbook.tsp": 0, f"{r}scope.tsp": 1, f"{r}schema.tsp": 1, f"{r}api/index.tsp": 1,
                                       f"{r}chart/index.tsp": 1, f"{r}jobs/index.tsp": 1, f"{r}mail/late-notice.md.tspx": 2,
                                       f"{r}ui/dashboard.tsp": 2,
                                       f"{s}shop.tsp": 0, f"{s}contracts.tsp": 1, f"{s}scope.tsp": 1, f"{s}sources/index.tsp": 1,
                                       f"{s}stock/index.tsp": 1, f"{s}review/index.tsp": 1, f"{s}payments/index.tsp": 1,
                                       f"{s}payments/capture.tsp": 2, f"{s}fulfil/index.tsp": 1})


NODE = shutil.which("node")
# each name token that resolves: [line, name, the def it goes to as "file:line", overloads likeliest first, sure, fits,
# its wraps, what wraps it]
NAV = """
const TSP = require(process.argv[1]);
const files = JSON.parse(require("fs").readFileSync(0, "utf8"));
const p = TSP.analyse(files);
const at = id => `${p.defs[id].file}:${p.defs[id].line}`;
const out = [];
for (const t of p.files[0].toks) {
  const id = t.ref !== undefined ? t.ref : t.def;
  if (t.t !== "id" || id === undefined) continue;
  const d = p.defs[id];
  out.push([t.line, t.v, at(id), (t.overloads || []).map(at), !!t.overloadSure, t.overloadFits ?? null, d.wraps || [],
    (d.wrappedBy || []).map(w => `${w.name} ${w.file}:${w.line}`)]);
}
console.log(JSON.stringify(out));
"""
FMT = """/** Money as a reader says it. */
function fmt(x: Money): str => `${x.cents // 100} dollars`;
/** A date in its ISO form. */
function fmt(x: date): str => x.isoformat();
/** A rate as a percentage. */
function fmt(x: float, *, places: u8 = 1): str { ??? }
record Money(cents: int);
"""


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class NavigationTest(unittest.TestCase):
    def nav(self, src, *more):
        files = [{"path": "a.tsp", "src": src}] + [{"path": p, "src": s} for p, s in more]
        run = subprocess.run([NODE, "-e", NAV, str(SITE / "tsp.js")], input=json.dumps(files), capture_output=True,
                             text=True, timeout=60)
        self.assertEqual(run.returncode, 0, run.stderr)
        return json.loads(run.stdout)

    def call(self, got, line, name):
        hits = [g for g in got if g[0] == line and g[1] == name]
        self.assertEqual(len(hits), 1, got)
        _, _, goes, overloads, sure, fits, _, _ = hits[0]
        return goes, overloads, sure, fits

    def test_a_call_goes_to_the_overload_its_arguments_fit(self):
        got = self.nav(FMT + "let price: Money = Money(1);\nlet a = fmt(price);\nlet b = fmt(2026-12-11);\n"
                             "let c = fmt(rate, places = 2);\nlet d = fmt(Money(5));\n")
        self.assertEqual(self.call(got, 9, "fmt")[:3], ("a.tsp:2", ["a.tsp:2", "a.tsp:4", "a.tsp:6"], True))   # a typed name
        self.assertEqual(self.call(got, 10, "fmt")[:3], ("a.tsp:4", ["a.tsp:4", "a.tsp:2", "a.tsp:6"], True))  # a date literal
        self.assertEqual(self.call(got, 11, "fmt")[0], "a.tsp:6")       # a named argument only the third has
        self.assertEqual(self.call(got, 12, "fmt")[0], "a.tsp:2")       # a record built in the call

    def test_a_call_it_cant_tell_lists_every_overload(self):
        got = self.nav(FMT + "let a = fmt(somethingUntyped);\nlet d = fmt(\"soon\");\nlet f = rows |> map(fmt);\n")
        goes, overloads, sure, fits = self.call(got, 8, "fmt")
        self.assertEqual((sure, fits, len(overloads)), (False, 3, 3))
        self.assertEqual(goes, overloads[0])                            # go to definition: the likeliest
        _, overloads, sure, fits = self.call(got, 9, "fmt")             # a str: no overload takes one
        self.assertEqual((sure, fits, len(overloads)), (False, 0, 3))
        _, overloads, sure, _ = self.call(got, 10, "fmt")               # named, not called
        self.assertEqual((sure, len(overloads)), (False, 3))

    def test_merge_is_a_built_in_with_overloads(self):
        got = self.nav("record Settings(region: str);\nlet defaults = Settings(region = \"US\");\n"
                       "let s = merge(defaults, file, env);\n"
                       "let t = merge(shipEvents, refundEvents, by = e => e.at);\n"
                       "let xs: list[int] = [1];\nlet bad = merge(xs, xs);\nlet u = merge(left, right);\n")
        deep, dicts, sorted_ = "builtin/prelude.tsp:4", "builtin/prelude.tsp:7", "builtin/prelude.tsp:10"
        self.assertEqual(self.call(got, 3, "merge")[:3], (deep, [deep, dicts, sorted_], True))
        self.assertEqual(self.call(got, 4, "merge")[:3], (sorted_, [sorted_, deep, dicts], True))
        self.assertEqual(self.call(got, 6, "merge")[2:], (False, 0))    # two lists, no by =: none fits
        _, overloads, sure, fits = self.call(got, 7, "merge")           # untyped: the deep merges fit, not the sorted one
        self.assertEqual((overloads[-1], sure, fits), (sorted_, False, 2))

    def test_the_built_ins_can_be_left_out(self):
        run = subprocess.run([NODE, "-e", "const T = require(process.argv[1]); "
                              "console.log(T.analyse([{path: 'a.tsp', src: 'let s = merge(a, b);'}], {prelude: false}).files.length)",
                              str(SITE / "tsp.js")], capture_output=True, text=True, timeout=60)
        self.assertEqual(run.stdout.strip(), "1", run.stderr)

    def test_methods_overload_within_their_type(self):
        got = self.nav("class Inventory {\n    add(e: Entry): void { ??? }\n    add(es: list[Entry], *, atomic: bool): void { ??? }\n"
                       "    sum(): Money => ???;\n}\nlet l: Inventory = Inventory();\nl.add(xs, atomic = true);\n")
        self.assertEqual(self.call(got, 7, "add")[:3], ("a.tsp:3", ["a.tsp:3", "a.tsp:2"], True))

    def test_around_names_the_wrapper_on_its_target(self):
        lib = ("lib/checkout.tsp", "class Checkout {\n    submit(cart: Cart): !Receipt { ??? }\n}\n")
        got = self.nav("@around(Checkout.submit)\nfunction audit(original: typeof Checkout.submit, self: Checkout, cart: Cart): !Receipt {\n"
                       "    original(cart)\n}\nlet r = checkout.submit(cart);\n", lib)
        target = [g for g in got if g[0] == 1 and g[1] == "submit"]
        self.assertEqual(target[0][2], "lib/checkout.tsp:2")             # go to definition from @around(…)
        self.assertEqual(target[0][7], ["audit a.tsp:2"])               # wrapped by, on hover
        self.assertEqual([g[7] for g in got if g[0] == 5 and g[1] == "submit"], [["audit a.tsp:2"]])

    def test_wrap_lines_belong_to_the_function_and_their_names_resolve(self):
        got = self.nav("@wrap(timed)\n@wrap(retry(times = 3))\nfunction parse(f: File): !Row { ??? }\n"
                       "function timed<F>(original: F): F => (*args) => { original(*args) };\n"
                       "function retry(times: u8): <F>(original: F) => F { ??? }\nlet x = parse(f);\n")
        self.assertIn([1, "timed", "a.tsp:4", [], False, None, [], []], got)
        self.assertEqual([g[2] for g in got if g[0] == 2 and g[1] == "retry"], ["a.tsp:5"])
        self.assertEqual([g[6] for g in got if g[0] == 6 and g[1] == "parse"], [["@wrap(timed)", "@wrap(retry(times = 3))"]])
        self.assertEqual([g[2] for g in got if g[0] == 4 and g[1] == "args"], ["a.tsp:4", "a.tsp:4"])   # (*args) is a parameter

    def doc(self, src, name):
        run = subprocess.run([NODE, "-e", "const T = require(process.argv[1]); const p = T.analyse([{path: 'a.tsp', "
                              "src: require('fs').readFileSync(0, 'utf8')}]); console.log(JSON.stringify(p.defs.filter("
                              "d => d.name === process.argv[2] && d.file === 'a.tsp').map(d => d.doc)))", str(SITE / "tsp.js"), name],
                             input=src, capture_output=True, text=True, timeout=60)
        self.assertEqual(run.returncode, 0, run.stderr)
        return json.loads(run.stdout)

    def test_same_named_functions_in_two_files_are_not_overloads(self):
        src = "/** {0}'s run. */\nfunction run(ctx: Ctx): void {{ ??? }}\nlet x = run(c);\n"
        got = self.nav(src.format("shipping"), ("b/billing.tsp", src.format("billing")))
        goes, overloads, _, _ = self.call(got, 3, "run")
        self.assertEqual((goes, overloads), ("a.tsp:2", []))

    def test_a_doc_comment_above_wrap_and_around_is_kept(self):
        self.assertEqual(self.doc("/** Reads one file. */\n@wrap(timed)\n@wrap(retry(times = 3))\n"
                                  "function parse(f: File): !Row { ??? }\n", "parse"), ["Reads one file."])
        self.assertEqual(self.doc("/** Logs checkouts. */\n@around(Checkout.submit)\n"
                                  "async function audit(original: typeof Checkout.submit): !Receipt { ??? }\n", "audit"),
                         ["Logs checkouts."])
        self.assertEqual(self.doc("class C {\n    /** Adds. */\n    @wrap(timed)\n    add(x: int): int => x;\n}\n", "add"),
                         ["Adds."])

    def test_a_comma_inside_a_generic_stays_in_its_parameter(self):
        got = self.nav("function pick(m: Map<str, int>, k: str): int { ??? }\nfunction pick(m: Map<str, int>): int { ??? }\n"
                       "let a = pick(m, \"a\");\n")
        self.assertEqual(self.call(got, 3, "pick")[:3], ("a.tsp:1", ["a.tsp:1", "a.tsp:2"], True))

    def test_a_lambda_fits_a_function_type_alias(self):
        got = self.nav("type Handler = (e: Event) => !void;\nfunction on(e: Event, h: Handler): void { ??? }\n"
                       "function on(name: str, h: Handler): void { ??? }\nlet a = on(\"x\", e => log(e));\n")
        self.assertEqual(self.call(got, 4, "on")[:3], ("a.tsp:3", ["a.tsp:3", "a.tsp:2"], True))

    def test_an_exact_type_beats_a_generic(self):
        got = self.nav("record Money(cents: int);\nfunction show(x: Money): str { ??? }\nfunction show<T>(x: T): str { ??? }\n"
                       "let m: Money = Money(1);\nlet a = show(m);\nlet b = show(somethingUntyped);\n")
        self.assertEqual(self.call(got, 5, "show")[:3], ("a.tsp:2", ["a.tsp:2", "a.tsp:3"], True))
        self.assertFalse(self.call(got, 6, "show")[2])

    def test_around_on_an_async_function_still_names_its_target(self):
        got = self.nav("function price(x: int): int { ??? }\n@around(price)\nasync function logged(original: typeof price, x: int): int { ??? }\n")
        self.assertEqual([g[7] for g in got if g[0] == 1 and g[1] == "price"], [["logged a.tsp:3"]])


    def source(self, *files):
        code = ("const T = require(process.argv[1]); const p = T.analyse(JSON.parse(require('fs').readFileSync(0, 'utf8')));"
                "const out = p.files.filter(f => f.kind === 'source').map(f => ({path: f.path, lang: f.lang, toks: f.toks"
                ".filter(t => t.t !== 'ws' && t.t !== 'nl').map(t => [t.line, t.v, T.tokenClass(p, t), t.ref !== undefined ? "
                "`${p.defs[t.ref].file}:${p.defs[t.ref].line}` : null])}));"
                "const defs = p.defs.filter(d => !d.file.startsWith('builtin/')).map(d => [d.name, d.kind, d.owner || null, d.line, d.doc || '']);"
                "console.log(JSON.stringify({out, defs}));")
        run = subprocess.run([NODE, "-e", code, str(SITE / "tsp.js")], input=json.dumps([{"path": p, "src": s} for p, s in files]),
                             capture_output=True, text=True, timeout=60)
        self.assertEqual(run.returncode, 0, run.stderr)
        return json.loads(run.stdout)

    def test_source_in_another_language_is_highlighted_by_its_own_keywords(self):
        got = self.source(("Recorder.cs", "public class Recorder {\n    // counts kills\n    private int kills;\n    var s = \"async\";\n}\n"))
        toks = got["out"][0]["toks"]
        self.assertEqual(got["out"][0]["lang"], "csharp")
        cls = {v: c for _, v, c, _ in toks}
        self.assertEqual((cls["public"], cls["class"], cls["// counts kills"], cls['"async"']), ("k", "k", "c", "s"))
        php = self.source(("a.php", "<?php\n$user = new User();\n# a note\n"))["out"][0]["toks"]
        self.assertIn([2, "$user", "", None], php)
        self.assertEqual([c for _, v, c, _ in php if v == "# a note"], ["c"])

    def test_source_declarations_navigate(self):
        cs = ("Recorder.cs", "/// <summary>Keeps the stats.</summary>\npublic class Recorder {\n    private int kills;\n"
              "    /// Adds one.\n    public void AddKill(int n) {\n        kills += n;\n    }\n}\n")
        use = ("Patch.cs", "class Patch {\n    void Run(Recorder r) {\n        r.AddKill(1);\n    }\n}\n")
        got = self.source(cs, use)
        defs = {d[0]: d for d in got["defs"]}
        self.assertEqual(defs["Recorder"][:2], ["Recorder", "class"])
        self.assertEqual(defs["Recorder"][4], "Keeps the stats.")
        self.assertEqual(defs["AddKill"][1:5], ["method", "Recorder", 5, "Adds one."])
        self.assertEqual(defs["kills"][1:3], ["field", "Recorder"])
        patch = [t for f in got["out"] if f["path"] == "Patch.cs" for t in f["toks"]]
        self.assertIn([3, "AddKill", "fn", "Recorder.cs:5"], patch)    # a call goes to the method
        self.assertIn([2, "Recorder", "ty", "Recorder.cs:2"], patch)

    def test_python_and_go_declarations(self):
        py = ("hub/plugin.py", "class Plugin:\n    def start(self):\n        pass\n\n\ndef discover():\n    return Plugin.registry\n\nLIMIT = 5\n")
        go = ("feed/hub.go", "package feed\n\ntype Hub struct {\n}\n\nfunc (h *Hub) Publish(t Tick) {\n}\n\nfunc NewHub() *Hub {\n    return &Hub{}\n}\n")
        defs = {(d[0], d[1], d[2]) for d in self.source(py, go)["defs"]}
        for want in [("Plugin", "class", None), ("start", "method", "Plugin"), ("discover", "function", None), ("LIMIT", "const", None),
                     ("Hub", "struct", None), ("Publish", "function", None), ("NewHub", "function", None)]:
            self.assertIn(want, defs)

    def test_names_resolve_within_their_own_root(self):
        code = ("const T = require(process.argv[1]); const files = [{path: 'src/a/x.tsp', src: 'enum Step { One }\\nlet s: Step = .One;\\n'},"
                "{path: 'src/b/y.tsp', src: 'enum Step { Two }\\nlet t: Step = .Two;\\n'}];"
                "const go = roots => { const p = T.analyse(files, {roots}); return p.files.slice(0, 2).map(f => { const t = f.toks.find(t => t.v === 'Step' && t.ref !== undefined);"
                " return t ? p.defs[t.ref].file : null; }); };"
                "console.log(JSON.stringify([go(['src/a/', 'src/b/']), go([])]));")
        run = subprocess.run([NODE, "-e", code, str(SITE / "tsp.js")], capture_output=True, text=True, timeout=60)
        self.assertEqual(run.returncode, 0, run.stderr)
        scoped, flat = json.loads(run.stdout)
        self.assertEqual(scoped, ["src/a/x.tsp", "src/b/y.tsp"])
        self.assertEqual(flat[0], "src/a/x.tsp")

    def test_a_template_is_named_by_the_naming_setting_in_force(self):
        got = self.nav("let a = photo_grid(1);\nlet b = invoiceEmail(2);\nlet c = weekly_report(3);\n",
                       ("mail/scope.tsp", "settings { templates.naming = .snakeCase; }\n"),
                       ("mail/photoGrid.md.tspx", "<? params n: int ?>\nhi ${n}\n"),
                       ("notes/invoice-email.md.tspx", "<? params n: int ?>\nhi ${n}\n"),
                       ("raw/scope.tsp", "settings { templates.naming = .asIs; }\n"),
                       ("raw/weekly_report.md.tspx", "<? params n: int ?>\nhi\n"))
        self.assertEqual([(g[1], g[2]) for g in got if g[1] not in "abc"], [("photo_grid", "mail/photoGrid.md.tspx:1"),   # split at the case change
                                                       ("invoiceEmail", "notes/invoice-email.md.tspx:1"),   # the default
                                                       ("weekly_report", "raw/weekly_report.md.tspx:1")])

    def test_source_files_beside_tsp_dont_change_tsp_navigation(self):
        got = self.nav("function f(): int { ??? }\nlet a = f();\n", ("x.py", "def f():\n    pass\n"))
        self.assertEqual([g[2] for g in got if g[0] == 2 and g[1] == "f"], ["a.tsp:1"])

# each `.X` after a dot that starts a value: [line, name, "enum" or "ns", the member it goes to as "Owner.Name" or None]
SHORTHAND = """
const TSP = require(process.argv[1]);
const files = JSON.parse(require("fs").readFileSync(0, "utf8"));
const p = TSP.analyse(files);
const out = [];
for (const t of p.files[0].toks) {
  if (t.t !== "id" || !(t.shorthand || t.builtin === "ns")) continue;
  const d = t.ref !== undefined ? p.defs[t.ref] : null;
  out.push([t.line, t.v, t.shorthand ? "enum" : "ns", d ? `${d.owner}.${d.name}` : null]);
}
console.log(JSON.stringify(out));
"""
# two enums share the member name Red, so only the expected type can pick one
ENUMS = """enum Light { Red, Green }
enum Shade { Red, Teal }
record Lamp(color: Shade = .Teal, shades: list[Shade] = []);
function paint(on: Shade, label: str) { ??? }
function name(label: str) { ??? }
"""


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class EnumShorthandTest(unittest.TestCase):
    """`.X` is an enum's member only where an enum is expected, and the expected type picks which enum; anywhere else
    it is a namespace path (spec: Enums)."""

    def shorthands(self, src):
        run = subprocess.run([NODE, "-e", SHORTHAND, str(SITE / "tsp.js")], input=json.dumps([{"path": "a.tsp", "src": ENUMS + src}]),
                             capture_output=True, text=True, timeout=60)
        self.assertEqual(run.returncode, 0, run.stderr)
        return {(line - 5, name): (kind, goes) for line, name, kind, goes in json.loads(run.stdout)}   # lines of `src`

    def test_a_typed_let(self):
        got = self.shorthands("let a: Shade = .Red;\nlet b: Light = .Red;\n")
        self.assertEqual(got[(1, "Red")], ("enum", "Shade.Red"))
        self.assertEqual(got[(2, "Red")], ("enum", "Light.Red"))

    def test_an_optional(self):
        got = self.shorthands("let a: ?Shade = .Red;\nlet b: Light | None = .Red;\n")
        self.assertEqual(got[(1, "Red")], ("enum", "Shade.Red"))
        self.assertEqual(got[(2, "Red")], ("enum", "Light.Red"))

    def test_a_parameter_default(self):
        got = self.shorthands("function f(x: Shade = .Red) { ??? }\n")
        self.assertEqual(got[(1, "Red")], ("enum", "Shade.Red"))

    def test_a_field(self):
        got = self.shorthands("let a = Lamp(color = .Red);\nlet b: Lamp = {color: .Red};\nlet c: Lamp = Lamp();\n"
                              "let d = c with { color = .Red };\n")
        self.assertEqual(self.shorthands("")[(-2, "Teal")], ("enum", "Shade.Teal"))       # the record's own default
        for line in (1, 2, 4):                                                          # named argument, key, with
            self.assertEqual(got[(line, "Red")], ("enum", "Shade.Red"), line)

    def test_a_switch_on_an_enum(self):
        got = self.shorthands("let s: Shade = .Teal;\nlet n = switch s {\n    .Red => 1,\n    .Teal | .Red => 2,\n};\n")
        self.assertEqual(got[(3, "Red")], ("enum", "Shade.Red"))
        self.assertEqual(got[(4, "Red")], ("enum", "Shade.Red"))

    def test_an_argument_to_an_enum_parameter(self):
        got = self.shorthands("paint(.Red, \"now\");\npaint(label = \"now\", on = .Red);\n")
        self.assertEqual(got[(1, "Red")], ("enum", "Shade.Red"))
        self.assertEqual(got[(2, "Red")], ("enum", "Shade.Red"))

    def test_list_elements(self):
        got = self.shorthands("let a: list[Shade] = [.Red, .Teal];\nlet b = Lamp(shades = [.Red]);\n")
        self.assertEqual(got[(1, "Red")], ("enum", "Shade.Red"))
        self.assertEqual(got[(2, "Red")], ("enum", "Shade.Red"))

    def test_a_comparison(self):
        got = self.shorthands("let a: Shade = .Teal;\nif (a == .Red) { ??? }\nlet b = a in [.Red];\n")
        self.assertEqual(got[(2, "Red")], ("enum", "Shade.Red"))
        self.assertEqual(got[(3, "Red")], ("enum", "Shade.Red"))

    def test_a_returned_value(self):
        got = self.shorthands("function f(): Shade { .Red }\nfunction g(): ?Light => .Red;\n")
        self.assertEqual(got[(1, "Red")], ("enum", "Shade.Red"))
        self.assertEqual(got[(2, "Red")], ("enum", "Light.Red"))

    def test_an_inline_enum_has_no_declaration_to_go_to(self):
        got = self.shorthands("function badge(tone: .Info | .Warn) { ??? }\nbadge(.Warn);\n")
        self.assertEqual(got[(1, "Info")], ("enum", None))
        self.assertEqual(got[(2, "Warn")], ("enum", None))

    def test_elsewhere_it_is_a_namespace_path(self):
        got = self.shorthands("let a = .Red;\nname(.Red);\nlet b: str = .Red;\n")
        for line in (1, 2, 3):                                                          # untyped, a str parameter, a str
            self.assertEqual(got[(line, "Red")], ("ns", None), line)

if __name__ == "__main__":
    unittest.main()
