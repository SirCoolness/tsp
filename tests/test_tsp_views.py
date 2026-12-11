"""The code browser's views (site/tsp.js, under node): other renderings of the same code, display only.

- hover: a pipe as nested calls and as a graph of its stages, a nesting more than two deep as a pipe, an
  enum-keyed object as a table, a @packed struct as its bit layout (on its name, its uses and `T.fromBits`), a
  per-component tuple expression written out, `x is T` with T a type as a warning, a `ref` parameter as passed
  by reference
- the familiar form: a whole file with each TSP idiom written the way a TS or JS reader knows it, and the
  constructs it can't rewrite safely left as written and marked
- the house rule over the repo's own examples: no call nested more than two deep

Run: scripts/test node (the python image has no node, so these skip there)
"""
import json
import shutil
import subprocess
import textwrap
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TSP_JS = ROOT / "site" / "tsp.js"
NODE = shutil.which("node")

SCRIPT = """
const TSP = require(process.argv[1]);
const { files, mode } = JSON.parse(require("fs").readFileSync(0, "utf8"));
const p = TSP.analyse(files);
const out = {};
for (const f of p.files) {
  if (f.path.startsWith("builtin/") || f.kind === "source") continue;
  if (mode === "views") out[f.path] = [...f.views].map(([k, kind]) => {
    const ref = f.toks[k].ref;                                   // where go to definition lands, for @main
    return { kind, line: f.toks[k].line, v: f.toks[k].v, views: TSP.viewsAt(p, f, k), to: ref === undefined ? null : `${p.defs[ref].file}:${p.defs[ref].name}` };
  });
  else {
    const r = TSP.familiarText(p, f);
    const { items } = TSP.familiar(p, f);
    r.navigable = items.filter(it => it.k !== undefined && (it.t.ref !== undefined || it.t.def !== undefined)).map(it => it.t.v);
    out[f.path] = r;
  }
}
console.log(JSON.stringify(out));
"""


def node(files, mode):
    run = subprocess.run([NODE, "-e", SCRIPT, str(TSP_JS)], input=json.dumps({"files": files, "mode": mode}),
                         capture_output=True, text=True, timeout=120)
    if run.returncode:
        raise AssertionError(run.stderr)
    return json.loads(run.stdout)


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class HoverViewsTest(unittest.TestCase):
    def views(self, src):
        return node([{"path": "a.tsp", "src": textwrap.dedent(src)}], "views")["a.tsp"]

    def test_a_pipe_shows_its_nested_calls_and_its_stages(self):
        got = self.views("let spec = dot(f.normal, half) |> max(0.0) |> pow(SHINE);\n")
        self.assertEqual([g["kind"] for g in got], ["pipe", "pipe"])          # each |> of it
        nested, graph = got[0]["views"]
        self.assertEqual(nested["text"], "pow(max(dot(f.normal, half), 0.0), SHINE)")
        self.assertEqual(graph["stages"], ["dot(f.normal, half)", "max(0.0)", "pow(SHINE)"])

    def test_a_pipe_puts_the_value_where_underscore_is_and_spreads_a_tuple(self):
        got = self.views("let line = total |> format(\"{} due\", _);\nlet r = (a, b) |> f |> g(strict = true);\n")
        self.assertEqual(got[0]["views"][0]["text"], 'format("{} due", total)')
        self.assertEqual(got[1]["views"][0]["text"], "g(f(a, b), strict = true)")

    def test_a_multi_line_pipe_is_read_whole(self):
        got = self.views("""\
            let n = await (
                lines(path)
                |> skip(1)
                |> map(parse)
            );
            """)
        self.assertEqual(got[0]["views"][0]["text"], "map(skip(lines(path), 1), parse)")

    def test_a_nesting_more_than_two_deep_shows_as_a_pipe_on_its_outer_call(self):
        got = self.views("let spec = pow(max(dot(f.normal, half), 0.0), SHINE);\nlet two = max(dot(a, b), 0.0);\n")
        self.assertEqual([(g["kind"], g["v"]) for g in got], [("nested", "pow")])   # the two-deep one has none
        self.assertEqual(got[0]["views"][0]["text"], "dot(f.normal, half) |> max(0.0) |> pow(SHINE)")

    def test_a_nesting_in_a_later_argument_takes_underscore_and_runs_long_on_several_lines(self):
        got = self.views("let c = mix(color, FOG_COLOR, smoothstep(10.0, 60.0, distance(f.world, camera.eye)));\n")
        self.assertEqual(got[0]["views"][0]["text"],
                         "distance(f.world, camera.eye)\n    |> smoothstep(10.0, 60.0, _)\n    |> mix(color, FOG_COLOR, _)")

    def test_another_languages_calls_are_left_alone(self):
        self.assertEqual(self.views("function f(r: list[float]): float <?python\n    return float(np.mean(np.abs(r)))\n?>\n"), [])

    def test_an_enum_keyed_object_shows_as_a_table(self):
        got = self.views("""\
            const handlers: {[k in Event]: Handler} = {
                Billing: { InvoiceSent: notifyCustomer, _: logOnly },
                Delivery: { Packed: printLabel },
                _: logOnly,
            };
            """)
        self.assertEqual([(g["kind"], g["v"]) for g in got], [("table", "handlers")])
        table = got[0]["views"][0]
        self.assertEqual(table["head"], ["Event", "value"])
        self.assertEqual(table["rows"], [["Billing.InvoiceSent", "notifyCustomer"], ["Billing._", "logOnly"],
                                         ["Delivery.Packed", "printLabel"], ["_", "logOnly"]])

    def test_a_packed_struct_shows_its_bits_lowest_first(self):
        got = self.views("""\
            enum Level: u2 { Low, Mid, High }
            @packed struct Inner { on: bool; level: Level; }
            @packed struct Flags {
                compressed: bool;
                level: u3;
                inner: Inner;
                channel: u4;
            }
            @packed struct Odd { a: u4; b: Mystery; c: u4; }
            """)
        bits = {g["v"]: g["views"][0] for g in got if g["kind"] == "bits"}
        flags = bits["Flags"]
        self.assertEqual([(f["name"], f["bits"], f["at"]) for f in flags["fields"]],
                         [("compressed", 1, 0), ("level", 3, 1), ("inner", 3, 4), ("channel", 4, 7)])
        self.assertEqual(flags["total"], 11)
        odd = bits["Odd"]                                                  # an unknown size stops the offsets
        self.assertEqual([(f["bits"], f["at"]) for f in odd["fields"]], [(4, 0), (None, 4), (4, None)])
        self.assertIsNone(odd["total"])

    RGBA = """\
        @packed @swizzle("rgba")
        struct Rgba { a: u8; b: u8; g: u8; r: u8; }
        const REC709 = (54, 183, 19);
        """

    def test_from_bits_and_a_packed_structs_uses_show_its_layout(self):
        got = self.views(self.RGBA + """\
            function f(n: u32, pixels: list[Rgba]): u8 {
                let c = Rgba.fromBits(n);
                c.toBits()
            }
            """)
        bits = [(g["line"], g["v"], g["views"][0]) for g in got if g["kind"] == "bits"]
        self.assertEqual([(line, v) for line, v, _ in bits],
                         [(2, "Rgba"), (4, "Rgba"), (5, "Rgba"), (5, "fromBits"), (6, "toBits")])
        from_bits = bits[3][2]
        self.assertEqual(from_bits["title"], "Rgba.fromBits: a u32, bit layout, lowest bit first")
        self.assertEqual([(f["name"], f["at"]) for f in from_bits["fields"]], [("a", 0), ("b", 8), ("g", 16), ("r", 24)])

    def test_a_tuple_broadcast_and_a_dot_product_show_each_component(self):
        got = self.views(self.RGBA + """\
            function f(p: Rgba, n: u32) {
                let rgb = (n >> (24, 16, 8)) & 0xff;
                let luma = (rgb @ REC709) >> 8;
                let lit = (p.rgb @ REC709) >> 8;
                let mid = ((x1, y1) + (x2, y2)) // 2;
                let clip = camera.viewProj @ world;
                let r = (a, b) |> f;
                let w = f(n) >> (1, 2);
            }
            """)
        comps = [(g["line"], g["v"], g["views"][0]["text"]) for g in got if g["kind"] == "components"]
        self.assertEqual(comps, [
            (5, ">>", "((n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff)"),
            (6, "@", "rgb[0] * REC709[0] + rgb[1] * REC709[1] + rgb[2] * REC709[2]"),
            (7, "@", "p.r * REC709[0] + p.g * REC709[1] + p.b * REC709[2]"),
            (8, "+", "((x1 + x2) // 2, (y1 + y2) // 2)"),
        ])                                  # a matrix product, a tuple into a pipe and a call written twice: none

    def test_main_shows_the_command_line_its_signature_implies(self):
        got = self.views("""\
            enum Scale { Linear, Log }

            /**
             * Draws a death heatmap over a map image.
             * @param events the event log,
             *   one JSON object a line
             * @param bounds MIN_X MIN_Y MAX_X MAX_Y: the world area the image covers
             * @param size the image's size
             */
            @user /* a person's entry */
            @main
            async function run(events: str, mapName: str, *, bounds: (f32, f32, f32, f32), size: (u32, u32) = (512, 512),
                               @short("o") @env("HEATMAP_OUT") out: str = "heatmap.png", scale: Scale = .Linear,
                               @choices("png", "webp") format: str = "png", tags: list[str] = [], quiet: bool = false,
                               color: bool = true, @positional extra: ?str = None): !uint { ??? }

            function helper(x: str): str => x;
            """)
        mains = [g for g in got if g["kind"] == "command"]
        self.assertEqual([(g["v"], g["to"]) for g in mains], [("@main", "builtin/std/cli.tsp:main")])   # the preset in std.cli
        view, = mains[0]["views"]
        self.assertEqual(view["title"], "the command line run implies")
        self.assertEqual(view["usage"], "usage: a EVENTS MAP_NAME --bounds MIN_X MIN_Y MAX_X MAX_Y [--size SIZE1 SIZE2] "
                                        "[-o OUT] [--scale {Linear,Log}] [--format {png,webp}] [--tags TAGS...] [--quiet] "
                                        "[--no-color] [EXTRA]")
        self.assertEqual(view["about"], "Draws a death heatmap over a map image.")
        self.assertEqual(view["rows"], [
            ["EVENTS", "str", "", "the event log, one JSON object a line"],               # a @param over two lines
            ["MAP_NAME", "str", "", ""],                                                  # camelCase as its metavar
            ["--bounds MIN_X MIN_Y MAX_X MAX_Y", "(f32, f32, f32, f32)", "required", "the world area the image covers"],
            ["--size SIZE1 SIZE2", "(u32, u32)", "(512, 512)", "the image's size"],      # no names in its @param
            ["-o, --out OUT", "str", '"heatmap.png"', "else $HEATMAP_OUT"],
            ["--scale {Linear,Log}", "Scale", ".Linear", ""],                              # a plain enum's members
            ["--format {png,webp}", "str", '"png"', ""],
            ["--tags TAGS...", "list[str]", "[]", ""],
            ["--quiet", "bool", "false", ""],                                             # a flag
            ["--no-color", "bool", "true", ""],                                           # a flag that turns it off
            ["EXTRA", "?str", "None", ""],                                                # an optional positional
            ["-h, --help", "", "", "prints this"],
        ])
        self.assertEqual(view["subcommands"], [])

    def test_main_shows_an_enum_with_data_as_subcommands(self):
        got = self.views("""\
            /** Game analytics tools. */
            @main
            function run(cmd: Command): !uint {
                switch cmd {
                    Command.Heatmap(let a) => heatmap(a),
                    Command.Maps(let verbose) => listMaps(verbose),
                }
            }

            enum Command {
                /**
                 * Draws a death heatmap over a map image.
                 * @param out where the PNG goes
                 */
                Heatmap(events: str, mapName: str, @short("o") out: str = "heatmap.png"),
                /** Lists the known maps. */
                Maps(@flag verbose: bool = false),
            }
            """)
        view, = [g for g in got if g["kind"] == "command"][0]["views"]
        self.assertEqual((view["usage"], view["about"]), ("usage: a {heatmap,maps} ...", "Game analytics tools."))
        self.assertEqual(view["rows"][0], ["{heatmap,maps}", "Command", "", "the subcommand, then its own arguments"])
        self.assertEqual([(c["name"], c["usage"], c["about"]) for c in view["subcommands"]], [
            ("heatmap", "usage: a heatmap EVENTS MAP_NAME [-o OUT]", "Draws a death heatmap over a map image."),
            ("maps", "usage: a maps [--verbose]", "Lists the known maps."),
        ])
        self.assertEqual(view["subcommands"][0]["rows"][2], ["-o, --out OUT", "str", '"heatmap.png"', "where the PNG goes"])
        self.assertEqual(view["subcommands"][1]["rows"][0], ["--verbose", "bool", "false", ""])   # @flag

    def test_is_with_a_type_warns_that_a_value_never_equals_it(self):
        got = self.views("""\
            record Circle(r: f64);
            enum Ev { enum Order { Placed, Paid } Other }
            enum Payment { Card(last4: str), Wire }
            function f(shape: Circle, e: Ev, pay: Payment) {
                if (shape is Circle) { }
                if (e is Ev.Order) { }
                if (typeof shape is Circle) { }
                if (shape is let c: Circle) { }
                if (pay is Payment.Wire) { }
                if (pay is Payment.Card(let n)) { }
            }
            """)
        lints = [(g["line"], g["v"]) for g in got if g["kind"] == "lint"]
        self.assertEqual(lints, [(5, "is"), (5, "Circle")])   # a group's membership, typeof, let and values: none
        note = got[0]["views"][0]
        self.assertEqual(note["text"], "Circle is a type, and shape can never equal it: did you mean `typeof shape is Circle`?")
        self.assertTrue(note["warn"])

    def test_a_fan_out_draws_its_branches_and_nests_them_as_named_arguments(self):
        got = self.views("""\
            ts
                |> map(pack)
                |> (
                    header: count |> Header.forCount,
                    body:   bytes.concat,
                )
                |> socket.sendFramed;
            """)
        self.assertEqual([g["line"] for g in got], [2, 3, 7])           # the outer pipe's |>, none for a branch's own
        nested, graph = got[0]["views"]
        self.assertEqual(nested["text"], "socket.sendFramed(header = Header.forCount(count(map(ts, pack))), body = bytes.concat(map(ts, pack)))")
        self.assertEqual(graph["stages"], ["ts", "map(pack)", {"branches": [
            {"name": "header", "stages": ["count", "Header.forCount"]}, {"name": "body", "stages": ["bytes.concat"]}]}, "socket.sendFramed"])

    def test_an_inline_flow_draws_its_nodes_and_what_each_reads(self):
        got = self.views("""\
            let sent = flow {
                packed = ts |> map(pack);
                header = packed |> count |> Header.forCount;
                body   = packed |> bytes.concat;
                (header, body) |> socket.sendFramed
            };
            """)
        view = [g for g in got if g["kind"] == "flow"][0]["views"][0]
        self.assertEqual([(d["name"], d["from"]) for d in view["nodes"]], [("packed", []), ("header", ["packed"]), ("body", ["packed"])])
        self.assertEqual(view["out"], {"text": "(header, body) |> socket.sendFramed", "from": ["header", "body"]})

    def test_a_ref_parameter_says_it_is_passed_by_reference(self):
        got = self.views("""\
            struct Point { x: f64; y: f64; }
            function move(ref p: Point, q: Point) { p.x += q.x; }
            """)
        byref = [(g["line"], g["v"]) for g in got if g["kind"] == "byref"]
        self.assertEqual(byref, [(2, "p"), (2, "p")])                   # declared and used; q is copied in, so none
        self.assertEqual(got[0]["views"][0]["title"], "changes p: passed by reference")


OUTER = """
const TSP = require(process.argv[1]);
const { path, src, on } = JSON.parse(require("fs").readFileSync(0, "utf8"));
const p = TSP.analyse([{ path, src }]);
const f = p.files[0];
const texts = TSP.templateText(f, on);
console.log(JSON.stringify(f.toks.map((t, k) => texts.has(k) ? texts.get(k).filter(g => g.v.trim()).map(g => [g.v, g.c]) : null)
  .filter(Boolean).flat().concat([["tsp", f.toks.filter(t => t.t === "id").map(t => TSP.tokenClass(p, t)).join(" ")]])));
"""


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class TemplateTextTest(unittest.TestCase):
    """A template's own language highlighted (HTML, Markdown), and the toggle that turns it off."""

    def segs(self, path, src, on=True):
        run = subprocess.run([NODE, "-e", OUTER, str(TSP_JS)], input=json.dumps({"path": path, "src": src, "on": on}),
                             capture_output=True, text=True, timeout=60)
        if run.returncode:
            raise AssertionError(run.stderr)
        return json.loads(run.stdout)

    SRC = '<? params n: int ?>\n<!doctype html>\n<p class="note" id="${n}">Hi &amp; ${n}</p>\n<!-- end -->\n'

    def test_html_text_is_coloured_by_role(self):
        got = self.segs("note.html.tspx", self.SRC)
        self.assertIn(["!doctype", "k"], got)
        self.assertIn(["p", "fd"], got)                       # a tag's name, as a JSX tag's
        self.assertIn(["class", "ja"], got)                   # an attribute's name, as a JSX attribute's
        self.assertIn(['"note"', "s"], got)
        self.assertIn(['"', "s"], got)                        # the quote around ${n} stays a string across the TSP part
        self.assertIn(["&amp;", "n"], got)
        self.assertIn(["<!-- end -->", "c"], got)

    def test_markdown_text_is_coloured_too(self):
        got = self.segs("note.md.tspx", "<? params n: int ?>\n# Hello\n- **bold** and `code` and [a link](https://x.y)\n")
        self.assertIn(["# Hello", "k"], got)
        self.assertIn(["-", "o"], got)
        self.assertIn(["**bold**", "ty"], got)
        self.assertIn(["`code`", "s"], got)
        self.assertIn(["[a link]", "fn"], got)

    def test_the_toggle_leaves_the_text_plain_and_the_tsp_highlighted(self):
        on, off = self.segs("note.html.tspx", self.SRC), self.segs("note.html.tspx", self.SRC, on=False)
        self.assertTrue(all(c == "tx-t" for v, c in off[:-1]), off)
        self.assertEqual(on[-1], off[-1])                     # the TSP parts' classes don't change

    def test_a_text_template_has_no_outer_language(self):
        got = self.segs("note.txt.tspx", "<? params n: int ?>\n<p>${n}</p>\n")
        self.assertTrue(all(c == "tx-t" for v, c in got[:-1]), got)


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class FamiliarTest(unittest.TestCase):
    def familiar(self, src, *more):
        files = [{"path": "a.tsp", "src": textwrap.dedent(src)}] + [{"path": p, "src": s} for p, s in more]
        return node(files, "familiar")["a.tsp"]

    def same(self, src, want):
        got = self.familiar(src)
        self.assertEqual(got["text"], textwrap.dedent(want))
        self.assertEqual(got["asIs"], [], got["reasons"])

    def test_pipes_become_nested_calls(self):
        self.same("let spec = dot(n, h) |> max(0.0) |> pow(SHINE);\nlet line = total |> format(\"{} due\", _);\n",
                  "let spec = pow(max(dot(n, h), 0.0), SHINE);\nlet line = format(\"{} due\", total);\n")

    def test_for_in_becomes_for_of(self):
        self.same("""\
            for r in rows { log(r); }
            for k, v in d.items() { log(k); }
            for i in 0..=2 * RADIUS { sum += i; }
            comptime for T in [A, B] { }
            """, """\
            for (const r of rows) { log(r); }
            for (const [k, v] of d.items()) { log(k); }
            for (let i = 0; i <= 2 * RADIUS; i++) { sum += i; }
            comptime for T in [A, B] { }
            """)

    def test_comprehensions_become_filter_and_map(self):
        self.same("""\
            let a = [r.id for r in rows if r.active];
            let b = [r for r in rows if r.active];
            let c = [s for c in clips for s in c.scenes];
            let d = {k: v * 2 for k, v in xs.items()};
            """, """\
            let a = rows.filter(r => r.active).map(r => r.id);
            let b = rows.filter(r => r.active);
            let c = clips.flatMap(c => c.scenes);
            let d = Object.fromEntries(xs.items().map(([k, v]) => [k, v * 2]));
            """)

    def test_optionals_become_null_and_double_question_marks(self):
        self.same("""\
            function find(id: Id): ?User {
                let u = Users.get(id) orelse return None;
                let n = u.nick orelse "anon";
                if (u.gone is None) { log(n); }
                Some(u)
            }
            """, """\
            function find(id: Id): User | null {
                let u = Users.get(id);
                if (u === null) return null;
                let n = u.nick ?? "anon";
                if (u.gone === null) { log(n); }
                u
            }
            """)

    def test_error_unions_become_exceptions(self):
        self.same("""\
            function key(cfg: Config): ConfigError!str {
                let k = cfg.get("k") orelse return error.NotConfigured;
                if (len(k) != 32) return Err("bad key");
                let v = try check(k);
                v
            }
            function size(path: str): !int {
                let n = stat(path) catch |e| 0;
                n
            }
            """, """\
            function key(cfg: Config): str {
                let k = cfg.get("k");
                if (k === null) throw new Error("NotConfigured");
                if (len(k) != 32) throw new Error("bad key");
                let v = check(k);
                v
            }
            function size(path: str): int {
                let n;
                try {
                    n = stat(path);
                } catch (e) {
                    n = 0;
                }
                n
            }
            """)

    def test_defer_becomes_finally_and_errdefer_a_catch_that_rethrows(self):
        self.same("""\
            function load(path: str): !Rows {
                let f = try open(path);
                defer f.close();
                parse(f)
            }
            function save(rows: Rows) {
                let tx = db.begin();
                errdefer tx.rollback();
                tx.write(rows);
            }
            """, """\
            function load(path: str): Rows {
                let f = open(path);
                try {
                    parse(f)
                } finally {
                    f.close();
                }
            }
            function save(rows: Rows) {
                let tx = db.begin();
                try {
                    tx.write(rows);
                } catch (e) {
                    tx.rollback();
                    throw e;
                }
            }
            """)

    def test_where_puts_the_locals_first_and_with_becomes_a_spread(self):
        self.same("""\
            function summary(rows: Rows): str {
                `${n} rows, ${top} top` where {
                    n = len(rows);
                    top = max(rows);
                }
            }
            let fixed = tag with { kind = "clearance", note = "x" };
            """, """\
            function summary(rows: Rows): str {
                const n = len(rows);
                const top = max(rows);
                `${n} rows, ${top} top`
            }
            let fixed = { ...tag, kind: "clearance", note: "x" };
            """)

    def test_swizzle_groups_are_written_field_by_field(self):
        self.same("""\
            @swizzle("rgba") @componentwise struct Pixel { r: u8; g: u8; b: u8; a: u8; }
            struct Color { r: u8; g: u8; b: u8; a: u8; group warm = (r, g); }
            function f(p: Pixel, c: Color) {
                p.rgb = p.rgb |> map(curve.at);
                p.bgr = p.rgb;
                p.rgb = p.rgb // 2;
                p.rgba += 1;
                c.(r, a) = (255, 128);
                c.warm = p.rg;
            }
            """, """\
            @swizzle("rgba") @componentwise struct Pixel { r: u8; g: u8; b: u8; a: u8; }
            struct Color { r: u8; g: u8; b: u8; a: u8; group warm = (r, g); }
            function f(p: Pixel, c: Color) {
                p.r = curve.at(p.r);
                p.g = curve.at(p.g);
                p.b = curve.at(p.b);
                [p.b, p.g, p.r] = [p.r, p.g, p.b];
                p.r = p.r // 2;
                p.g = p.g // 2;
                p.b = p.b // 2;
                p.r += 1;
                p.g += 1;
                p.b += 1;
                p.a += 1;
                c.r = 255;
                c.a = 128;
                c.r = p.r;
                c.g = p.g;
            }
            """)

    def test_per_component_tuples_are_written_out(self):
        self.same("""\
            @swizzle("rgba") struct Led { r: u8; g: u8; b: u8; a: u8; }
            const REC709 = (54, 183, 19);
            function f(led: Led, hex: u32) {
                let r, g, b = (hex >> (16, 8, 0)) & 0xff;
                led.rgb = (hex >> (16, 8, 0)) & 0xff;
                let luma = (led.rgb @ REC709) >> 8;
                let sum = (1, 2) + (3, 4);
            }
            """, """\
            @swizzle("rgba") struct Led { r: u8; g: u8; b: u8; a: u8; }
            const REC709 = (54, 183, 19);
            function f(led: Led, hex: u32) {
                let r = (hex >> 16) & 0xff;
                let g = (hex >> 8) & 0xff;
                let b = hex & 0xff;
                led.r = (hex >> 16) & 0xff;
                led.g = (hex >> 8) & 0xff;
                led.b = hex & 0xff;
                let luma = (led.r * REC709[0] + led.g * REC709[1] + led.b * REC709[2]) >> 8;
                let sum = (1 + 3, 2 + 4);
            }
            """)

    def test_a_pipe_run_for_its_effects_is_the_loop_and_one_that_keeps_items_the_comprehension(self):
        self.same("""\
            function f(c: Client, rs: list[Reading]) {
                c.socket
                    |> filter(m => m.op is .Subscribe)
                    |> map(m => subscribe(c, m.symbols));
                const st = rs |> filter(r => r.humidity > 90.0) |> map(r => r.station);
                const t = rs |> map(r => r.mm) |> sum;
            }
            """, """\
            function f(c: Client, rs: list[Reading]) {
                for (const m of c.socket) { if (m.op is .Subscribe) subscribe(c, m.symbols); }
                const st = [r.station for r in rs if r.humidity > 90.0];
                const t = sum([r.mm for r in rs]);
            }
            """)

    def test_jsx_in_a_template_loop_is_the_text_mode_loop(self):
        src = textwrap.dedent("""\
            <? params top: list[Player] ?>
            <ol>
            ${top |> map(p =>
                <li class={if (p.isFriend) { "friend" }}>
                    <span>{p.name}</span>
                </li>
            )}
            </ol>
            """)
        got = node([{"path": "board.html.tspx", "src": src}], "familiar")["board.html.tspx"]["text"]
        self.assertEqual(got, textwrap.dedent("""\
            <? params top: list[Player] ?>
            <ol>
            <? for p in top { ?>
            <li<? if (p.isFriend) { ?> class="friend"<? } ?>>
                <span>${p.name}</span>
            </li>
            <? } ?>
            </ol>
            """))

    def test_what_it_cant_rewrite_is_shown_as_written_and_marked(self):
        src = """\
            let ok = [a for a in xs];
            let deep = [a for a in x for b in y for c in z];
            function f(): !int {
                parse(s) catch |e| switch e { _ => 0 }
            }
            """
        got = self.familiar(src)
        lines = got["text"].split("\n")
        self.assertEqual(lines[0], "let ok = [...xs];")
        self.assertEqual(lines[1], "let deep = [a for a in x for b in y for c in z];")    # as written
        self.assertEqual(lines[3], "    parse(s) catch |e| switch e { _ => 0 }")
        self.assertEqual(got["asIs"], [2, 4])
        self.assertIn("a comprehension with more than two for clauses", got["reasons"])

    def test_the_original_tokens_still_navigate_and_other_languages_are_left_alone(self):
        got = self.familiar("""\
            record Station(name: str);
            function label(s: Station): str { s.name |> upper }
            <?ts
            function label(s: Station): string { return s.name ?? ""; }
            ?>
            """)
        self.assertIn("function label(s: Station): str { upper(s.name) }", got["text"])
        self.assertIn('{ return s.name ?? ""; }', got["text"])                        # TS as written, unmarked
        self.assertEqual(got["asIs"], [])
        self.assertIn("Station", got["navigable"])
        self.assertIn("name", got["navigable"])


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class HouseRuleTest(unittest.TestCase):
    """The examples follow the house rule: no call nested more than two deep. examples/two-ways/ shows the
    familiar forms on purpose, so its nestings are the expected ones."""

    def test_no_example_nests_calls_more_than_two_deep(self):
        files = [{"path": str(p.relative_to(ROOT)), "src": p.read_text()} for p in sorted((ROOT / "examples").rglob("*.tsp"))]
        got = node(files, "views")
        deep = [f"{path}:{g['line']} {g['v']}" for path, views in got.items() for g in views
                if g["kind"] == "nested" and not path.startswith("examples/two-ways/")]
        self.assertEqual(deep, [])
        shown = [g["v"] for g in got["examples/two-ways/pipes.tsp"] if g["kind"] == "nested"]
        self.assertEqual(shown, ["round", "format"])                                   # the familiar forms
