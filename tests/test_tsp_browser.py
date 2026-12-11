"""The code browser in a real page (headless Chromium, driven by tests/cdp.js): the graph as drawn, previews, what a
click does, and the pinned card with its tree. One page session plays tests/browser_nav.js over a small project built
here; each test judges a part of what it saw. A second session (tests/browser_branches.js) draws branches and filters,
shows parameter names inline with their switch, and scrolls and pans a graph bigger than its pane, in the Graph view
and in a pinned card. $TSP_SHOTS, a folder, keeps its screenshots.

Needs node 22 or later (its WebSocket) and a Chromium: $TSP_CHROMIUM, the one a Playwright image carries, or one on
the PATH. Without them these skip. Run: scripts/test browser
"""
import glob
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SITE = HERE.parent / "site"
sys.path.insert(0, str(SITE))
import build  # noqa: E402

from tests.test_tsp_nav import BAKERY, HINTS, SHOP  # noqa: E402

NODE = shutil.which("node")


def chromium():
    found = [os.environ.get("TSP_CHROMIUM"), *sorted(glob.glob("/ms-playwright/chromium-*/chrome-linux*/chrome")),
             *(shutil.which(n) for n in ("chromium", "chromium-browser", "google-chrome"))]
    return next((p for p in found if p and os.access(p, os.X_OK)), None)


def node_has_websocket():
    return bool(NODE) and subprocess.run([NODE, "-e", "process.exit(typeof WebSocket === 'function' ? 0 : 1)"]).returncode == 0


# the stages `bake.tsp` names, in a file of their own: Ctrl-click has somewhere else to go
STAGES = BAKERY[BAKERY.index("function weigh"):]
# the user's example as code: root, child one, child two; two references three; three references one; one, four
LOOP = """let start = root(1);

/** Where the reader starts. */
function root(n: int): int {
    one(n) + two(n)
}

/** Child one. */
function one(n: int): int {
    two(n) + four(n)
}

/** Child two. */
function two(n: int): int {
    three(n)
}

/** Child three, which comes back round to child one. */
function three(n: int): int {
    one(n)
}

/** Child four. */
function four(n: int): int {
    n + 1
}
"""

CHROMIUM = chromium()


@unittest.skipUnless(CHROMIUM and node_has_websocket(), "needs a Chromium and node 22 or later (scripts/test browser runs it)")
class BrowserTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        src, out = Path(tmp.name) / "bakery", Path(tmp.name) / "site"
        src.mkdir()
        (src / "bake.tsp").write_text(BAKERY[:BAKERY.index("function weigh")].lstrip())
        (src / "stages.tsp").write_text(STAGES)
        (src / "loop.tsp").write_text(LOOP)
        build.build(src, out, title="Bakery")
        run = subprocess.run([NODE, str(HERE / "browser_nav.js"), str(out), CHROMIUM], capture_output=True, text=True,
                             timeout=300, env=dict(os.environ, HOME=tmp.name))
        if run.returncode:
            raise AssertionError(run.stderr[-4000:])
        cls.saw = json.loads(run.stdout)

    def test_the_page_threw_nothing(self):
        self.assertEqual(self.saw["errors"], [])

    # ---- the graph
    def test_the_inputs_are_one_card_at_the_left_and_each_name_is_written_once(self):
        g = self.saw["graph"]
        self.assertEqual(g["inputs"], 1)
        self.assertEqual(g["inputRows"], ["order: Order", "oven: Oven"])
        self.assertEqual(sorted(g["names"]), ["dough", "labels", "loaves", "output"])       # a card's name, once, at its top
        self.assertLess(g["inputsBox"][2], g["firstNode"][0])                               # the inputs' card is left of the nodes
        self.assertEqual(g["rows"]["loaves"], ["dough", "oven", "|> proof", "|> bakeAll(oven)"])   # the body is the expression
        self.assertEqual(g["text"].count("loaves"), 2)                                      # its card, and the one row that reads it
        self.assertEqual(g["flows"], 5)
        self.assertEqual(g["spills"], 0)

    def test_edges_join_sockets(self):
        g = self.saw["graph"]
        self.assertEqual(g["socketsIn"], 7)        # order, dough, oven, oven (in bakeAll), order (labels), loaves, labels
        self.assertEqual(g["socketsOut"], 5)       # two inputs and the three named nodes; the output feeds nothing
        self.assertEqual(g["edges"], 7)

    def test_a_stage_that_is_a_flow_opens_to_its_right_and_folds_back(self):
        o = self.saw["opened"]
        self.assertEqual((o["frames"], o["title"], o["calls"]), (1, "flow proof", 1))
        self.assertGreater(o["frame"]["left"], o["card"]["right"])
        self.assertGreater(o["more"]["left"], o["frame"]["right"])                         # what follows the stage, right of the frame
        self.assertEqual(self.saw["folded"], 0)

    # ---- previews
    def test_a_flow_previews_as_its_graph_and_a_function_as_its_code(self):
        flow, code = self.saw["hoverFlow"]["state"]["tip"], self.saw["hoverCode"]["state"]["tip"]
        self.assertEqual((flow["name"], flow["graph"], flow["code"]), ("mix", True, False))
        self.assertEqual((code["name"], code["graph"], code["code"]), ("pack", False, True))
        self.assertEqual(code["lines"], [8])                                                # pack's declaration in stages.tsp
        self.assertIsNone(self.saw["afterLeave"])                                           # it goes when the pointer leaves

    def test_a_hole_previews_as_what_it_needs_and_its_note(self):
        tip = self.saw["hoverHole"]
        self.assertEqual((tip["name"], tip["sig"], tip["code"], tip["graph"]), ("weigh", True, False, False))
        self.assertEqual(tip["hole"], "??? not designed yet")                               # weigh's hole has no note

    def test_a_preview_opens_towards_the_middle_of_the_screen(self):
        top, low = self.saw["hoverTop"], self.saw["hoverLow"]
        self.assertLess(top["anchor"]["bottom"], 450)
        self.assertGreaterEqual(top["state"]["tip"]["top"], top["anchor"]["bottom"])        # high on the screen: below
        self.assertGreater(low["anchor"]["top"], 450)
        self.assertLessEqual(low["state"]["tip"]["bottom"], low["anchor"]["top"] + 1)       # low on the screen: above
        for hover in (top, low, self.saw["hoverFlow"], self.saw["hoverCode"]):
            tip = hover["state"]["tip"]
            self.assertTrue(0 <= tip["left"] and tip["right"] <= 1440 and 0 <= tip["top"] and tip["bottom"] <= 900, tip)

    def test_a_preview_is_bigger_than_a_signature_card_and_holds_the_pointer(self):
        self.assertGreater(self.saw["hoverFlow"]["state"]["tip"]["w"], 560)                 # the old card stopped at 560px
        self.assertIsNotNone(self.saw["insideTip"])

    def test_a_declaration_still_shows_its_signature(self):
        tip = self.saw["hoverDecl"]["tip"]
        self.assertEqual((tip["sig"], tip["graph"], tip["code"]), (True, False, False))

    # ---- clicks
    def test_a_plain_click_pins_the_preview_and_leaves_the_editor_where_it_is(self):
        before, after = self.saw["plain"]["before"], self.saw["plain"]["after"]
        self.assertIsNone(before["pin"])
        self.assertEqual((after["pin"]["title"], after["pin"]["kind"], after["pin"]["panels"]), ("mix", "flow", 1))
        self.assertEqual((after["file"], after["line"], after["back"]), (before["file"], before["line"], before["back"]))
        self.assertIn("References to mix", after["refs"])                                   # the references still list
        self.assertEqual(after["pin"]["tree"], [])                                          # one name is no tree yet
        self.assertIsNone(self.saw["escaped"]["pin"])                                       # Esc closes it

    def test_ctrl_cmd_and_middle_click_go_to_the_definition(self):
        for how in ("ctrl", "meta", "middle"):
            s = self.saw[how]
            self.assertEqual((s["file"], s["line"], s["pin"], s["graph"]), ("stages.tsp", 1, None, False), how)
            self.assertTrue(s["back"], how)

    def test_a_declaration_lists_its_uses_and_alt_left_still_goes_back(self):
        s = self.saw["decl"]
        self.assertEqual((s["file"], s["pin"]), ("bake.tsp", None))
        self.assertIn("References to mix", s["refs"])
        self.assertTrue(s["back"])
        self.assertEqual((self.saw["altBack"]["file"], self.saw["altBack"]["back"]), ("bake.tsp", False))   # the editor's first step

    # ---- the pinned card
    def names(self, pin):
        return [n["name"] for n in pin["tree"]]

    def cur(self, pin):
        return [n["name"] for n in pin["tree"] if n["cur"]]

    def test_each_sub_navigation_adds_a_node_and_a_name_seen_before_is_jumped_to(self):
        steps = [s["pin"] for s in self.saw["steps"]]
        self.assertEqual([p["title"] for p in steps], ["root", "one", "two", "three", "one", "four"])
        self.assertEqual(self.names(steps[3]), ["root", "one", "two", "three"])
        self.assertEqual(self.names(steps[4]), ["root", "one", "two", "three"])            # child one again: no new node
        self.assertEqual(self.cur(steps[4]), ["one"])
        self.assertEqual(self.names(steps[5]), ["root", "one", "two", "three", "four"])
        at = {n["name"]: (n["x"], n["y"]) for n in steps[5]["tree"]}
        self.assertEqual(at["four"][0], at["two"][0])                                       # child four branches at child one:
        self.assertGreater(at["four"][1], at["two"][1])                                     # beside child two, a row down
        self.assertEqual([p["panels"] for p in steps], [1, 2, 3, 4, 5, 6])                  # the history is every visit

    def test_the_cards_bar_stays_put_while_its_body_changes_size(self):
        steps = [s["pin"] for s in self.saw["steps"]]
        self.assertEqual({(p["bar"]["left"], p["bar"]["top"]) for p in steps}, {(steps[0]["bar"]["left"], steps[0]["bar"]["top"])})
        card = self.saw["flowCard"]
        flows = [card[k]["pin"] for k in ("first", "next", "code")]                        # mix's graph, knead's, fold's line of code
        self.assertEqual(len({(p["bar"]["left"], p["bar"]["top"]) for p in flows}), 1)
        self.assertEqual(len({(p["body"]["w"], p["body"]["h"]) for p in flows}), 3)        # each as big as what it shows
        self.assertGreater(flows[0]["body"]["w"], flows[1]["body"]["w"])
        for p in steps[1:]:
            self.assertEqual(p["treeBox"]["bottom"], p["bar"]["top"])                       # the tree sits on the card's top
            self.assertEqual(p["treeBox"]["left"], p["box"]["left"])
            self.assertTrue(0 <= p["box"]["left"] and p["box"]["right"] <= 1440 and p["treeBox"]["top"] >= 0 and p["box"]["bottom"] <= 900, p["box"])

    def test_back_walks_the_history_not_the_tree(self):
        walk = self.saw["walk"]
        self.assertEqual([p["title"] for p in walk], ["one", "three", "two", "one", "two"])   # four's parent is one; before one came three
        self.assertEqual([self.cur(p) for p in walk], [["one"], ["three"], ["two"], ["one"], ["two"]])
        self.assertEqual({len(p["tree"]) for p in walk}, {5})                               # walking adds and drops no node
        self.assertTrue(walk[0]["canBack"] and walk[0]["canForward"])

    def test_a_chip_jumps_to_its_node_from_the_middle_of_the_history(self):
        pin = self.saw["chip"]
        self.assertEqual((pin["title"], self.cur(pin)), ("three", ["three"]))
        self.assertEqual(pin["panels"], 4)                                                  # root, one, two, then three: what was ahead went
        self.assertEqual(len(pin["tree"]), 5)                                               # the tree keeps child four
        self.assertFalse(pin["canForward"])

    def test_a_name_in_the_card_previews_too_and_focus_opens_the_card_in_the_editor(self):
        hover = self.saw["hoverInCard"]
        self.assertEqual(hover["tip"]["name"], "one")
        self.assertIsNotNone(hover["pin"])
        focus = self.saw["focus"]
        self.assertEqual((focus["pin"], focus["file"], focus["line"]), (None, "loop.tsp", 19))   # child three's declaration

    def test_a_flow_in_the_card_is_its_graph_and_its_stages_move_the_card_on(self):
        card = self.saw["flowCard"]
        self.assertEqual((card["first"]["pin"]["title"], card["first"]["graph"], card["first"]["file"]), ("mix", True, "bake.tsp"))
        self.assertEqual(card["next"]["pin"]["title"], "knead")
        self.assertEqual(card["code"]["pin"]["title"], "fold")
        self.assertEqual(card["kinds"], ["graph", "graph", "code"])
        self.assertEqual([n["name"] for n in card["code"]["pin"]["tree"]], ["mix", "knead", "fold"])



def big_flow():
    """A flow wider and taller than any pane: a chain of 14 nodes, and 24 nodes side by side off the input."""
    lines = [f"    n{i} = {'a' if i == 0 else f'n{i - 1}'} |> step{i};" for i in range(14)]
    lines += [f"    f{i} = a |> fan{i};" for i in range(24)]
    lines.append("    (n13, " + ", ".join(f"f{i}" for i in range(24)) + ") |> gather")
    return "/** Wider and taller than its pane. */\nflow big(a: A): Z {\n" + "\n".join(lines) + "\n}\n"


@unittest.skipUnless(CHROMIUM and node_has_websocket(), "needs a Chromium and node 22 or later (scripts/test browser runs it)")
class BranchesBrowserTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        src, out = Path(tmp.name) / "shop", Path(tmp.name) / "site"
        src.mkdir()
        (src / "shop.tsp").write_text(SHOP.lstrip())
        (src / "calls.tsp").write_text(HINTS + "\nfunction useBig(a: A): Z { big(a) }\n")
        (src / "big.tsp").write_text(big_flow())
        build.build(src, out, title="Shop")
        args = [NODE, str(HERE / "browser_branches.js"), str(out), CHROMIUM] + ([os.environ["TSP_SHOTS"]] if os.environ.get("TSP_SHOTS") else [])
        run = subprocess.run(args, capture_output=True, text=True, timeout=300, env=dict(os.environ, HOME=tmp.name))
        if run.returncode:
            raise AssertionError(run.stderr[-4000:])
        cls.saw = json.loads(run.stdout)

    def test_the_page_threw_nothing(self):
        self.assertEqual(self.saw["errors"], [])

    def test_each_branch_has_a_socket_and_a_label_per_arm_and_each_stage_arm_a_chip(self):
        g = self.saw["shop"]
        self.assertEqual(g["arms"], 8)                                                      # four branches of two arms
        self.assertEqual(g["labels"], ["Order", "WebForm", "then", "else", "then", "else", ".Card | .Wallet", ".Invoice"])
        self.assertEqual(g["chips"], sorted(["fromForm(form)", "backorder", "review", "approve", "addNote", "charge", "invoice |> awaitTransfer"]))
        self.assertEqual((g["joins"], g["diamonds"]), (1, 3))                               # order meets in a dot; three rejoin on a diamond
        self.assertEqual(g["spills"], [])

    def test_a_filter_shows_its_rest_as_a_hollow_socket_with_a_chip_or_a_stub(self):
        g = self.saw["shop"]
        self.assertEqual((g["rests"], g["restEdges"], g["stubs"], g["drops"]), (2, 1, 1, 1))

    def test_an_untyped_input_shows_the_union_its_switch_accepts(self):
        self.assertEqual(self.saw["shop"]["inputs"], ["input: Order | WebForm"])
        self.assertTrue(self.saw["shop"]["inferred"])

    def test_a_stage_is_marked_as_flow_code_or_hole(self):
        glyphs = self.saw["shop"]["glyphs"]
        self.assertEqual(glyphs["flow"], 0)
        self.assertGreater(glyphs["hole"], 5)                                               # every stage here is a hole

    def test_positional_arguments_show_their_parameters_names_and_the_switch_hides_them(self):
        on, off = self.saw["hintsOn"], self.saw["hintsOff"]
        self.assertIn(["min", "0.0"], on["labels"])
        self.assertIn(["max", "1.0"], on["labels"])
        self.assertNotIn("x", [p for p, _ in on["labels"][:1]])                             # clamp(x, …): x is x
        self.assertEqual(on["text"].strip(), "clamp(x, 0.0, 1.0);")                         # the labels are never text
        self.assertEqual((on["on"], on["shown"] > 0), ("on", True))
        self.assertEqual((off["on"], off["shown"], off["stored"]), ("off", 0, "off"))

    def test_a_graph_bigger_than_its_pane_scrolls_both_ways_and_a_drag_pans_it(self):
        b, a = self.saw["pane"]["before"], self.saw["pane"]["after"]
        self.assertGreater(b["sw"], b["cw"])
        self.assertGreater(b["sh"], b["ch"])
        self.assertEqual((b["drawn"], b["drawnH"]), (round(b["laid"]), round(b["laidH"])))  # never squeezed
        self.assertAlmostEqual(a["left"] - b["left"], 300, delta=2)
        self.assertAlmostEqual(a["top"] - b["top"], 200, delta=2)

    def test_in_a_pinned_card_the_panel_is_the_canvas(self):
        b, a = self.saw["pin"]["before"], self.saw["pin"]["after"]
        self.assertGreater(b["sw"], b["cw"])
        self.assertGreater(b["sh"], b["ch"])
        self.assertFalse(b["ghostScrolls"])                                                 # one scroller, not two
        self.assertEqual(b["drawn"], round(b["laid"]))
        self.assertAlmostEqual(a["left"] - b["left"], 200, delta=2)
        self.assertAlmostEqual(a["top"] - b["top"], 150, delta=2)


if __name__ == "__main__":
    unittest.main()
