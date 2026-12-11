"""The code browser's navigation logic (site/nav.js, under node), with no browser:

- the graph: a flow's inputs are one card with a socket each, a node's card names it once and holds its expression,
  sockets on a card's edges are where its edges join, an edge goes round the cards between its ends, and a stage that
  is a flow opens as a frame one position to its right
- branches and filters in a flow: a branch's card has a row and a diamond socket per arm, each arm's stage a chip right
  of its row, the paths rejoining at the node that reads them or first at a join dot; a filter's rest is a hollow
  socket and a chip, or a stub; an untyped input is the union its type switch accepts
- parameter names inline: which arguments get their parameter's name
- a preview's place: above or below its anchor, whichever ends nearer the middle of the screen
- what a click does: plain, with Ctrl or Cmd, the middle button, on a declaration, inside a pinned card
- the pinned card's tree: a name opened again is the node it has, what is opened next branches there, and the history
  stays the plain order of visits

Run: scripts/test node (the python image has no node, so these skip there)
"""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent / "site"
NODE = shutil.which("node")

SCRIPT = r"""
const TSP = require(process.argv[1]), NAV = require(process.argv[2]);
const job = JSON.parse(require("fs").readFileSync(0, "utf8"));
const out = [];
for (const step of job) {
  if (step.do === "layout") {
    const P = TSP.analyse([{ path: "a.tsp", src: step.src }]);
    const file = P.files.find(f => f.path === "a.tsp");
    const flowOf = d => file.flows.find(fl => fl.def === d) || null;
    const stage = (flow, st) => {
      const t = st.tok === null ? null : file.toks[st.tok];
      const d = t && t.ref !== undefined ? P.defs[t.ref] : null;
      return d ? { def: d.id, flow: flowOf(d), level: null } : {};
    };
    const flow = file.flows.find(fl => fl.name === step.flow);
    const model = NAV.flowModel(flow, { stage, open: k => step.open === "all" || (step.open || []).includes(k) }, flow.name);
    const keys = [];
    const walk = m => m.nodes.forEach(n => n.rows.forEach(r => { if (r.kind === "stage") keys.push([r.name, r.key, r.isFlow]); if (r.sub) walk(r.sub); }));
    walk(model);
    out.push({ index: { params: flow.params.map(p => [p.name, p.type]), inferred: flow.params.map(p => !!p.inferred),
        nodes: flow.nodes.map(n => ({ name: n.name, head: n.head, stages: n.stages.map(s => [s.name, s.text, s.reads]),
          branches: n.stages.map(s => s.branch || null), rests: n.stages.map(s => (s.via === "filter" ? (s.rest ? s.rest.text : "stub") : null)) })) },
      keys, layout: NAV.layoutFlow(model, { cw: 7 }) });
  } else if (step.do === "hints") {
    const P = TSP.analyse([{ path: "a.tsp", src: step.src }]);
    const file = P.files.find(f => f.path === "a.tsp");
    out.push([...TSP.inlayHints(P, file)].map(([k, name]) => [file.toks[k].line, file.toks[k].v, name]));
  } else if (step.do === "place") out.push(NAV.placePopover(step.anchor, step.size, step.view));
  else if (step.do === "click") out.push(NAV.clickAction(step.e, step.at));
  else if (step.do === "tree") {
    const tree = NAV.navTree(), seen = [];
    const snap = () => ({ cursor: tree.cursor && tree.cursor.key, hist: tree.hist.map(i => tree.nodes[i].key), hpos: tree.hpos,
      parents: Object.fromEntries(tree.nodes.map(n => [n.key, n.parent === null ? null : tree.nodes[n.parent].key])),
      children: Object.fromEntries(tree.nodes.map(n => [n.key, n.children.map(c => tree.nodes[c].key)])), path: tree.path().map(i => tree.nodes[i].key) });
    for (const [op, arg] of step.ops) {
      if (op === "open") tree.open(arg); else if (op === "back") tree.back(); else if (op === "forward") tree.forward(); else if (op === "at") tree.at(arg);
      seen.push(snap());
    }
    const L = NAV.treeLayout(tree, n => 10 * n.key.length);
    out.push({ seen, last: snap(), layout: { w: L.w, h: L.h, nodes: Object.fromEntries(L.nodes.map(n => [tree.nodes[n.id].key, { depth: n.depth, row: n.row, x: n.x, y: n.y, w: n.w }])),
      links: L.links.map(l => [tree.nodes[l.from].key, tree.nodes[l.to].key]) } });
  }
}
console.log(JSON.stringify(out));
"""


def node(*steps):
    run = subprocess.run([NODE, "-e", SCRIPT, str(SITE / "tsp.js"), str(SITE / "nav.js")], input=json.dumps(steps),
                         capture_output=True, text=True, timeout=120)
    if run.returncode:
        raise AssertionError(run.stderr)
    return json.loads(run.stdout)


# a bakery's morning: `bake` reads two inputs, `proof` and `mix` are flows one level down, `knead` one more
BAKERY = """
/** A morning's order, baked and boxed. */
flow bake(order: Order, oven: Oven, context ctx: Shift): !Box {
    dough  = order |> mix;
    loaves = (dough, oven) |> proof |> bakeAll(oven);
    labels = order.lines |> map(Label.forLine);
    (loaves, labels) |> pack
}

/** Flour and water, worked into dough. */
flow mix(order: Order): !Dough {
    flour = order |> weigh;
    wet   = flour |> hydrate;
    wet |> knead
}

/** Dough worked until it holds. */
flow knead(wet: Dough): !Dough {
    folded = wet |> fold;
    folded |> rest
}

/** Dough left to rise in the oven's warmth. */
flow proof(dough: Dough, oven: Oven): !Dough {
    warm = oven |> warmth;
    (dough, warm) |> rise
}

/** A flow that calls itself. */
flow again(dough: Dough): !Dough {
    dough |> again
}

record Order(lines: list[str]);
record Oven(degrees: u16);
record Shift(baker: str);
record Dough(grams: uint);
record Box(loaves: list[Dough], labels: list[Label]);
record Label(text: str) {
    static function forLine(line: str): Label { Label(line) }
}
function weigh(order: Order): Dough { ??? }
function hydrate(flour: Dough): Dough { ??? }
function fold(wet: Dough): Dough { wet }
function rest(folded: Dough): Dough { ??? }
function warmth(oven: Oven): float { ??? }
function rise(dough: Dough, warm: float): Dough { ??? }
function bakeAll(dough: Dough, oven: Oven): list[Dough] { ??? }
function pack(loaves: list[Dough], labels: list[Label]): Box { Box(loaves, labels) }
"""


def cards(layout, kind=None, graph=None):
    return [c for c in layout["cards"] if (kind is None or c["kind"] == kind) and (graph is None or c["graph"] == graph)]


def card(layout, name, graph="bake", kind="node"):
    hits = [c for c in cards(layout, kind, graph) if c["name"] == name]
    assert len(hits) == 1, (name, [c["name"] for c in layout["cards"]])
    return hits[0]


def inside(box, x, y, pad=0.5):
    return box["x"] - pad <= x <= box["x"] + box["w"] + pad and box["y"] - pad <= y <= box["y"] + box["h"] + pad


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class GraphLayoutTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.closed, cls.one, cls.deep, cls.loop = node(
            {"do": "layout", "src": BAKERY, "flow": "bake"},
            {"do": "layout", "src": BAKERY, "flow": "bake", "open": ["bake>loaves.0"]},
            {"do": "layout", "src": BAKERY, "flow": "bake", "open": "all"},
            {"do": "layout", "src": BAKERY, "flow": "again", "open": "all"})

    def test_the_indexer_keeps_each_nodes_expression(self):
        index = self.closed["index"]
        self.assertEqual(index["params"], [["order", "Order"], ["oven", "Oven"]])          # the context parameter is no input
        loaves, labels = index["nodes"][1], index["nodes"][2]
        self.assertEqual(loaves["head"], [{"text": "dough", "reads": ["dough"]}, {"text": "oven", "reads": ["oven"]}])
        self.assertEqual(loaves["stages"], [["proof", "proof", []], ["bakeAll", "bakeAll(oven)", ["oven"]]])
        self.assertEqual(labels["head"], [{"text": "order.lines", "reads": ["order"]}])
        self.assertEqual(labels["stages"], [["Label.forLine", "map(Label.forLine)", []]])  # a dotted stage, named whole

    def test_the_inputs_are_one_card_with_a_socket_each(self):
        lay = self.closed["layout"]
        inputs = cards(lay, "inputs")
        self.assertEqual(len(inputs), 1)
        box = inputs[0]
        self.assertEqual([(r["text"], r["type"]) for r in box["rows"]], [("order", "Order"), ("oven", "Oven")])
        self.assertEqual(box["x"], min(c["x"] for c in lay["cards"]))                      # at the left of the graph
        for row in box["rows"]:
            socks = [s for s in lay["sockets"] if s["side"] == "out" and s["name"] == row["text"]]
            self.assertEqual(len(socks), 1, row)
            self.assertEqual((socks[0]["x"], socks[0]["y"]), (box["x"] + box["w"], row["y"]))

    def test_a_card_names_its_node_once_and_holds_its_expression(self):
        lay = self.closed["layout"]
        self.assertEqual(sorted(c["name"] for c in cards(lay, "node")), ["dough", "labels", "loaves", "result"])
        loaves = card(lay, "loaves")
        self.assertEqual([(r["kind"], r["text"]) for r in loaves["rows"]],
                         [("src", "dough"), ("src", "oven"), ("stage", "proof"), ("stage", "bakeAll(oven)")])
        self.assertTrue(card(lay, "result")["output"])
        for e in lay["edges"]:                                                             # an edge carries no label to draw
            self.assertEqual(set(e), {"kind", "name", "pts"})

    def test_each_read_is_a_socket_on_the_left_edge_beside_its_row_and_the_value_leaves_on_the_right(self):
        lay = self.closed["layout"]
        loaves = card(lay, "loaves")
        ins = sorted((s["name"], s["x"], s["y"]) for s in lay["sockets"] if s["side"] == "in" and inside(loaves, s["x"], s["y"]))
        rows = {r["text"]: r["y"] for r in loaves["rows"]}
        self.assertEqual(ins, sorted([("dough", loaves["x"], rows["dough"]), ("oven", loaves["x"], rows["oven"]),
                                      ("oven", loaves["x"], rows["bakeAll(oven)"])]))
        out = [s for s in lay["sockets"] if s["side"] == "out" and s["name"] == "loaves"]
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["x"], loaves["x"] + loaves["w"])
        self.assertTrue(loaves["y"] < out[0]["y"] < loaves["rows"][0]["y"])                # level with the card's name
        self.assertFalse([s for s in lay["sockets"] if s["side"] == "out" and s["name"] == "result"])   # the flow's output feeds nothing here

    def test_every_edge_joins_a_socket_that_gives_to_one_that_takes(self):
        lay = self.closed["layout"]
        outs = {(s["x"], s["y"]): s["name"] for s in lay["sockets"] if s["side"] == "out"}
        ins = {(s["x"], s["y"]): s["name"] for s in lay["sockets"] if s["side"] == "in"}
        data = [e for e in lay["edges"] if e["kind"] == "data"]
        self.assertEqual(len(data), len(ins))
        for e in data:
            self.assertEqual(outs[tuple(e["pts"][0])], e["name"])
            self.assertEqual(ins[tuple(e["pts"][-1])], e["name"])

    def test_data_runs_left_to_right(self):
        lay = self.closed["layout"]
        inputs = cards(lay, "inputs")[0]
        dough, loaves, labels, result = (card(lay, n) for n in ("dough", "loaves", "labels", "result"))
        self.assertGreater(dough["x"], inputs["x"] + inputs["w"])
        self.assertEqual(dough["x"], labels["x"])                                          # both read only inputs: one column
        self.assertGreater(loaves["x"], dough["x"] + dough["w"])
        self.assertGreater(result["x"], loaves["x"] + loaves["w"])
        self.assertGreaterEqual(min(labels["y"], dough["y"]) + 1, 0)
        self.assertFalse(inside(dough, labels["x"], labels["y"]))                          # stacked, not overlapping
        self.assertTrue(labels["y"] >= dough["y"] + dough["h"] or dough["y"] >= labels["y"] + labels["h"])

    def test_an_edge_over_a_column_goes_round_its_cards(self):
        for lay in (self.closed["layout"], self.deep["layout"]):
            boxes = lay["cards"]
            for e in lay["edges"]:
                if e["kind"] != "data":
                    continue
                for (x1, y1), (x2, y2) in zip(e["pts"], e["pts"][1:]):
                    if y1 != y2:
                        continue                                                           # a level run across a column
                    for c in boxes:
                        over = x1 < c["x"] + c["w"] and x2 > c["x"] and c["y"] < y1 < c["y"] + c["h"]
                        self.assertFalse(over, (e["name"], c["name"], e["pts"]))
        # oven feeds loaves two columns on, past dough and labels: its edges take a lane, not a straight line
        far = [e for e in self.closed["layout"]["edges"] if e["name"] == "oven"]
        self.assertTrue(far and all(len(e["pts"]) == 4 for e in far), far)

    def test_a_closed_stage_draws_no_flow_and_says_it_can_open(self):
        self.assertEqual(self.closed["layout"]["frames"], [])
        keys = {name: (key, is_flow) for name, key, is_flow in self.closed["keys"]}
        self.assertEqual(keys["mix"], ("bake>dough.0", True))
        self.assertEqual(keys["proof"], ("bake>loaves.0", True))
        self.assertEqual(keys["pack"], (None, False))                                      # plain code: nothing to draw

    def test_a_stage_that_is_a_flow_opens_one_position_to_its_right(self):
        lay = self.one["layout"]
        self.assertEqual([(f["name"], f["depth"]) for f in lay["frames"]], [("proof", 1)])
        frame = lay["frames"][0]
        loaves = card(lay, "loaves")
        self.assertEqual([r["text"] for r in loaves["rows"]], ["dough", "oven", "proof"])  # the card ends at the open stage
        self.assertGreater(frame["x"], loaves["x"] + loaves["w"])
        self.assertEqual(frame["y"], loaves["y"])
        inner = cards(lay, graph="bake>loaves.0")
        self.assertEqual(sorted((c["kind"], c["name"]) for c in inner), [("inputs", ""), ("node", "result"), ("node", "warm")])
        for c in inner:
            self.assertTrue(inside(frame, c["x"], c["y"]) and inside(frame, c["x"] + c["w"], c["y"] + c["h"]), c["name"])
        # the stage's row points into the flow's inputs, and the flow's output comes back out of the frame's right edge
        call = [e for e in lay["edges"] if e["kind"] == "call"]
        self.assertEqual(len(call), 1)
        self.assertEqual(call[0]["pts"][0], [loaves["x"] + loaves["w"], loaves["rows"][-1]["y"]])
        entry = [c for c in inner if c["kind"] == "inputs"][0]
        self.assertEqual(call[0]["pts"][-1][0], entry["x"])
        ret = [e for e in lay["edges"] if e["kind"] == "ret"][0]
        self.assertEqual(ret["pts"][1][0], frame["x"] + frame["w"])

    def test_what_follows_an_open_stage_moves_right_of_its_frame(self):
        lay = self.one["layout"]
        frame = lay["frames"][0]
        more = card(lay, "loaves", kind="more")
        self.assertEqual([r["text"] for r in more["rows"]], ["bakeAll(oven)"])
        self.assertGreater(more["x"], frame["x"] + frame["w"])
        ret = [e for e in lay["edges"] if e["kind"] == "ret"][0]
        self.assertEqual(ret["pts"][-1], [more["x"], more["rows"][0]["y"]])               # the flow's value goes on into it
        out = [s for s in lay["sockets"] if s["side"] == "out" and s["name"] == "loaves" and s["graph"] == "bake"][0]
        self.assertEqual(out["x"], more["x"] + more["w"])                                  # the node's value leaves after its last stage
        self.assertGreater(card(lay, "result")["x"], more["x"] + more["w"])                # and what reads it is further right still
        oven = [s for s in lay["sockets"] if s["side"] == "in" and s["name"] == "oven" and s["x"] == more["x"]]
        self.assertEqual(len(oven), 1)

    def test_each_level_down_is_one_more_position_to_the_right(self):
        lay = self.deep["layout"]
        frames = {f["name"]: f for f in lay["frames"]}
        self.assertEqual({n: f["depth"] for n, f in frames.items()}, {"mix": 1, "knead": 2, "proof": 1})
        mix, knead = frames["mix"], frames["knead"]
        self.assertTrue(inside(mix, knead["x"], knead["y"]) and inside(mix, knead["x"] + knead["w"], knead["y"] + knead["h"]))
        stage = card(lay, "result", graph="bake>dough.0")                                  # `wet |> knead`, inside mix
        self.assertGreater(knead["x"], stage["x"] + stage["w"])
        self.assertGreater(mix["x"], card(lay, "dough")["x"] + card(lay, "dough")["w"])
        # the frame of a last stage gives the node's value: its socket is on the frame's right edge
        out = [s for s in lay["sockets"] if s["side"] == "out" and s["name"] == "dough" and s["graph"] == "bake"][0]
        self.assertEqual(out["x"], mix["x"] + mix["w"])
        self.assertGreater(card(lay, "loaves")["x"], mix["x"] + mix["w"])
        for c in lay["cards"]:                                                             # nothing left of or above the graph's box
            self.assertTrue(c["x"] >= 0 and c["y"] >= 0 and c["x"] + c["w"] <= lay["w"] + 0.5 and c["y"] + c["h"] <= lay["h"] + 0.5, c["name"])

    def test_a_flow_inside_itself_is_never_opened(self):
        self.assertEqual(self.loop["keys"], [["again", None, True]])
        self.assertEqual(self.loop["layout"]["frames"], [])


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class PopoverPlaceTest(unittest.TestCase):
    VIEW = {"w": 1400, "h": 900}

    def place(self, top, size=(500, 300), left=600, view=None):
        return node({"do": "place", "anchor": {"left": left, "top": top, "right": left + 60, "bottom": top + 18},
                     "size": {"w": size[0], "h": size[1]}, "view": view or self.VIEW})[0]

    def test_an_anchor_in_the_top_half_opens_below_towards_the_middle(self):
        at = self.place(120)
        self.assertEqual((at["side"], at["top"], at["h"]), ("below", 120 + 18 + 6, 300))

    def test_an_anchor_in_the_bottom_half_opens_above_though_it_would_fit_below(self):
        at = self.place(500)
        self.assertEqual((at["side"], at["top"]), ("above", 500 - 6 - 300))
        self.assertLessEqual(500 + 18 + 6 + 300, 900 - 8)                                 # below had room: the middle decided

    def test_the_side_is_the_one_that_ends_nearer_the_middle(self):
        for top in range(20, 860, 20):
            at = self.place(top, size=(400, 200))
            if at["h"] < 200:
                continue
            other = top - 6 - 200 if at["side"] == "below" else top + 18 + 6
            fits = other >= 8 and other + 200 <= 900 - 8
            if fits:
                self.assertLessEqual(abs(at["top"] + 100 - 450), abs(other + 100 - 450), top)

    def test_it_never_covers_its_anchor_or_leaves_the_screen(self):
        for height in (200, 500, 800):
            for top in range(20, 860, 20):
                at = self.place(top, size=(400, height))
                self.assertGreaterEqual(at["top"], 8, (top, height))
                self.assertLessEqual(at["top"] + at["h"], 900 - 8, (top, height))
                self.assertTrue(at["top"] >= top + 18 + 6 or at["top"] + at["h"] <= top - 6, (top, height, at))

    def test_with_room_on_neither_side_it_takes_the_roomier_and_says_how_tall_it_can_be(self):
        at = self.place(400, size=(500, 800))
        self.assertEqual(at["side"], "below")
        self.assertEqual(at["h"], 900 - 8 - (400 + 18 + 6))
        at = self.place(600, size=(500, 800))
        self.assertEqual((at["side"], at["top"], at["h"]), ("above", 8, 600 - 6 - 8))

    def test_it_starts_at_the_anchors_left_and_stays_on_the_screen(self):
        self.assertEqual(self.place(100, left=300)["left"], 300)
        self.assertEqual(self.place(100, left=1200)["left"], 1400 - 500 - 8)
        self.assertEqual(self.place(100, left=-40)["left"], 8)


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class ClickTest(unittest.TestCase):
    def act(self, at=None, **e):
        return node({"do": "click", "e": dict({"button": 0}, **e), "at": at or {}})[0]

    def test_a_plain_click_pins_the_preview(self):
        self.assertEqual(self.act(), "pin")

    def test_ctrl_cmd_and_the_middle_button_go_to_the_definition(self):
        self.assertEqual(self.act(ctrlKey=True), "goto")
        self.assertEqual(self.act(metaKey=True), "goto")
        self.assertEqual(self.act(button=1), "goto")
        self.assertEqual(self.act({"card": True}, metaKey=True), "goto")                   # from inside a card too

    def test_inside_a_pinned_card_a_plain_click_moves_the_card_on(self):
        self.assertEqual(self.act({"card": True}), "open")

    def test_a_declaration_lists_its_uses_whatever_the_keys(self):
        for e in ({}, {"ctrlKey": True}, {"metaKey": True}, {"button": 1}):
            self.assertEqual(self.act({"decl": True}, **e), "refs", e)
        self.assertEqual(self.act({"decl": True, "card": True}), "refs")

    def test_other_buttons_and_selecting_clicks_do_nothing(self):
        self.assertIsNone(self.act(button=2))
        self.assertIsNone(self.act(shiftKey=True))
        self.assertIsNone(self.act(altKey=True))


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class NavTreeTest(unittest.TestCase):
    def tree(self, *ops):
        return node({"do": "tree", "ops": [list(op) for op in ops]})[0]

    # the user's example: root, child one, child two; child two references child three; child three references child
    # one. That click jumps back to child one, so child four, clicked there, branches at child one
    CHAIN = (("open", "root"), ("open", "one"), ("open", "two"), ("open", "three"), ("open", "one"), ("open", "four"))

    def test_a_name_already_in_the_tree_is_jumped_to_and_the_next_one_branches_there(self):
        got = self.tree(*self.CHAIN)
        jumped, last = got["seen"][4], got["last"]
        self.assertEqual(jumped["cursor"], "one")
        self.assertEqual(list(jumped["parents"]), ["root", "one", "two", "three"])         # no second node for child one
        self.assertEqual(jumped["children"]["three"], [])                                  # and no edge from child three to it
        self.assertEqual(last["parents"], {"root": None, "one": "root", "two": "one", "three": "two", "four": "one"})
        self.assertEqual(last["children"]["one"], ["two", "four"])                         # the branch
        self.assertEqual(last["path"], ["root", "one", "four"])

    def test_the_history_is_the_order_of_visits_not_the_tree(self):
        back = [("back",)] * 5
        got = self.tree(*self.CHAIN, *back)
        self.assertEqual(got["seen"][5]["hist"], ["root", "one", "two", "three", "one", "four"])
        self.assertEqual([s["cursor"] for s in got["seen"][6:]], ["one", "three", "two", "one", "root"])   # not four, one, root
        self.assertEqual(got["last"]["hpos"], 0)
        got = self.tree(*self.CHAIN, ("back",), ("back",), ("forward",), ("at", 2))
        self.assertEqual([s["cursor"] for s in got["seen"][6:]], ["one", "three", "one", "two"])           # a scroll lands on a step

    def test_the_same_holds_when_the_root_references_both_children(self):
        got = self.tree(("open", "root"), ("open", "one"), ("back",), ("open", "two"), ("open", "three"), ("open", "one"), ("open", "four"))
        last = got["last"]
        self.assertEqual(last["parents"], {"root": None, "one": "root", "two": "root", "three": "two", "four": "one"})
        self.assertEqual(last["hist"], ["root", "two", "three", "one", "four"])            # going back, then on, dropped what was ahead
        self.assertEqual(last["children"]["root"], ["one", "two"])                         # but the tree keeps every node

    def test_opening_what_is_already_shown_changes_nothing(self):
        got = self.tree(("open", "root"), ("open", "one"), ("open", "one"))
        self.assertEqual(got["last"]["hist"], ["root", "one"])

    def test_back_then_a_new_name_branches_from_where_the_reader_stands(self):
        got = self.tree(("open", "root"), ("open", "one"), ("open", "two"), ("back",), ("open", "five"))
        self.assertEqual(got["last"]["parents"]["five"], "one")
        self.assertEqual(got["last"]["hist"], ["root", "one", "five"])

    def test_the_tree_lays_out_as_rows_a_branch_a_row_down(self):
        lay = self.tree(*self.CHAIN)["layout"]
        nodes = lay["nodes"]
        self.assertEqual({k: (n["depth"], n["row"]) for k, n in nodes.items()},
                         {"root": (0, 0), "one": (1, 0), "two": (2, 0), "three": (3, 0), "four": (2, 1)})
        self.assertEqual(nodes["two"]["x"], nodes["four"]["x"])                            # siblings share a column
        self.assertGreater(nodes["four"]["y"], nodes["two"]["y"])
        self.assertGreater(nodes["one"]["x"], nodes["root"]["x"] + nodes["root"]["w"])
        self.assertEqual(sorted(lay["links"]), sorted([["root", "one"], ["one", "two"], ["two", "three"], ["one", "four"]]))


if __name__ == "__main__":
    unittest.main()


# the shop's intake, with every form a flow can branch in: a type switch on an untyped input (read by two nodes: a
# join dot), a filter whose rest goes to a stage and one with none (a stub), an if after a stage, an if with no else,
# and a switch on a subject with a stage after it (its paths rejoin in the node's next card)
SHOP = """
/** An order, however it arrives, in; a receipt out. */
flow intake(input, context ctx: Shop): !Receipt {
    order   = input |> switch {
        let order: Order  => order,
        let form: WebForm => fromForm(form),
    };
    lines   = order.lines |> filter(inStock, rest = backorder);
    kept    = lines |> filter(fresh);
    checked = (order, kept) |> price |> if (needsReview) { review } else { approve };
    noted   = checked |> if (_.total > 500) { addNote };
    paid    = noted |> switch noted.payment {
        .Card | .Wallet => charge,
        .Invoice        => invoice |> awaitTransfer,
    } |> settle;
    (paid, lines) |> fulfil
}

function fromForm(form: WebForm): Order { ??? }
function inStock(line: Line): bool { ??? }
function backorder(lines: list[Line]) { ??? }
function fresh(line: Line): bool { ??? }
function price(order: Order, lines: list[Line]): Priced { ??? }
function needsReview(priced: Priced): bool { ??? }
function review(priced: Priced): Priced { ??? }
function approve(priced: Priced): Priced { ??? }
function addNote(priced: Priced): Priced { ??? }
function charge(priced: Priced): Paid { ??? }
function invoice(priced: Priced): Sent { ??? }
function awaitTransfer(sent: Sent): Paid { ??? }
function settle(paid: Paid): Paid { ??? }
function fulfil(paid: Paid, lines: list[Line]): Receipt { ??? }
"""


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class BranchLayoutTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.shop, = node({"do": "layout", "src": SHOP, "flow": "intake"})
        cls.lay = cls.shop["layout"]
        cls.nodes = {n["name"]: n for n in cls.shop["index"]["nodes"]}

    def card(self, name, kind="node"):
        return card(self.lay, name, graph="intake", kind=kind)

    def chip(self, text):
        hits = [c for c in self.lay["cards"] if c["kind"] == "chip" and c["text"] == text]
        self.assertEqual(len(hits), 1, text)
        return hits[0]

    def sockets(self, side, **kw):
        return [s for s in self.lay["sockets"] if s["side"] == side and all(s.get(k) == v for k, v in kw.items())]

    def ends_at(self, x, y):
        return [e for e in self.lay["edges"] if abs(e["pts"][-1][0] - x) < 0.5 and abs(e["pts"][-1][1] - y) < 0.5]

    # ---- the index
    def test_the_indexer_reads_each_branch_and_its_arms(self):
        order = self.nodes["order"]["branches"][0]
        self.assertEqual((order["kind"], order["subject"]), ("switch", ""))
        self.assertEqual([(a["label"], a["text"], a["name"], a["pass"]) for a in order["arms"]],
                         [("Order", "order", None, True), ("WebForm", "fromForm(form)", "fromForm", False)])
        checked = self.nodes["checked"]["branches"]
        self.assertIsNone(checked[0])                                                      # price, then the branch
        self.assertEqual((checked[1]["kind"], checked[1]["cond"], checked[1]["condName"]), ("if", "needsReview", "needsReview"))
        self.assertEqual([(a["label"], a["name"]) for a in checked[1]["arms"]], [("then", "review"), ("else", "approve")])
        paid = self.nodes["paid"]["branches"][0]
        self.assertEqual(paid["subject"], "noted.payment")
        self.assertEqual([(a["label"], a["text"], a["name"]) for a in paid["arms"]],
                         [(".Card | .Wallet", "charge", "charge"), (".Invoice", "invoice |> awaitTransfer", "invoice")])

    def test_an_if_with_no_else_passes_the_value_and_underscore_is_the_value(self):
        noted = self.nodes["noted"]["branches"][0]
        self.assertEqual((noted["cond"], noted["condName"]), ("_.total > 500", None))
        self.assertEqual([(a["label"], a["pass"]) for a in noted["arms"]], [("then", False), ("else", True)])

    def test_a_filters_rest_is_read_and_the_stage_shows_the_filter_without_it(self):
        self.assertEqual(self.nodes["lines"]["rests"], ["backorder"])
        self.assertEqual(self.nodes["lines"]["stages"][0][1], "filter(inStock)")
        self.assertEqual(self.nodes["kept"]["rests"], ["stub"])

    def test_an_untyped_input_is_the_union_its_type_switch_accepts(self):
        self.assertEqual(self.shop["index"]["params"], [["input", "Order | WebForm"]])
        self.assertEqual(self.shop["index"]["inferred"], [True])

    # ---- the drawing
    def test_a_branch_card_has_a_row_and_a_diamond_socket_per_arm_on_its_right_edge(self):
        c = self.card("paid")
        rows = [r for r in c["rows"] if r["kind"] == "arm"]
        self.assertEqual([r["text"] for r in rows], [".Card | .Wallet", ".Invoice"])
        arms = [s for s in self.sockets("arm") if abs(s["x"] - (c["x"] + c["w"])) < 0.5]
        self.assertEqual(sorted(s["y"] for s in arms), [r["y"] for r in rows])

    def test_each_arm_that_names_a_stage_is_a_chip_right_of_its_card_with_an_edge_from_its_socket(self):
        c = self.card("paid")
        for text in ("charge", "invoice |> awaitTransfer"):
            k = self.chip(text)
            self.assertGreater(k["x"], c["x"] + c["w"])
            into = self.ends_at(k["x"], k["y"] + k["h"] / 2)
            self.assertEqual(len(into), 1, text)
            self.assertEqual(into[0]["kind"], "arm")
            self.assertAlmostEqual(into[0]["pts"][0][0], c["x"] + c["w"])                   # from the arm's socket
        self.assertEqual(len([k for k in cards(self.lay, "chip") if k["text"] == "order"]), 0)   # a pass arm has no chip

    def test_paths_rejoin_on_a_diamond_socket_of_the_one_node_that_reads_them(self):
        noted = self.card("noted")
        first = [r for r in noted["rows"] if r["kind"] == "src"][0]
        diamond = [s for s in self.sockets("in", diamond=True) if abs(s["x"] - noted["x"]) < 0.5 and abs(s["y"] - first["y"]) < 0.5]
        self.assertEqual(len(diamond), 1)
        self.assertEqual(len(self.ends_at(noted["x"], first["y"])), 2)                    # then and else, one edge each

    def test_paths_read_by_two_nodes_meet_in_a_join_dot_first(self):
        dots = self.sockets("join", name="order")
        self.assertEqual(len(dots), 1)
        self.assertEqual(len(self.ends_at(dots[0]["x"], dots[0]["y"])), 2)               # both arms into the dot
        self.assertFalse(self.sockets("join", name="checked"))                            # one reader: no dot

    def test_a_stage_after_a_branch_takes_its_paths_in_the_nodes_next_card(self):
        more = [c for c in cards(self.lay, "more") if c["name"] == "paid"]
        self.assertEqual(len(more), 1)
        y = more[0]["rows"][0]["y"]
        self.assertEqual(len([s for s in self.sockets("in", diamond=True) if abs(s["x"] - more[0]["x"]) < 0.5]), 1)
        self.assertEqual(len(self.ends_at(more[0]["x"], y)), 2)
        for k in (self.chip("charge"), self.chip("invoice |> awaitTransfer")):
            self.assertGreater(more[0]["x"], k["x"] + k["w"])

    def test_a_filters_rest_is_a_hollow_socket_and_a_chip_or_a_stub(self):
        lines = self.card("lines")
        rest = [r for r in lines["rows"] if r["kind"] == "rest"]
        self.assertEqual(len(rest), 1)
        sock = self.sockets("rest", name="lines")
        self.assertEqual([(s["x"], s["y"]) for s in sock], [(lines["x"] + lines["w"], rest[0]["y"])])
        k = self.chip("backorder")
        self.assertEqual([e["kind"] for e in self.ends_at(k["x"], k["y"] + k["h"] / 2)], ["rest"])
        kept = self.card("kept")
        self.assertEqual(len(self.sockets("rest", name="kept")), 1)
        stubs = [e for e in self.lay["edges"] if e["kind"] == "stub"]
        self.assertEqual(len(stubs), 1)
        self.assertAlmostEqual(stubs[0]["pts"][0][0], kept["x"] + kept["w"])

    def test_nothing_overlaps_and_everything_is_inside_the_box(self):
        boxes = [c for c in self.lay["cards"] if c["kind"] != "inputs"]
        for c in self.lay["cards"]:
            self.assertTrue(c["x"] >= 0 and c["y"] >= 0 and c["x"] + c["w"] <= self.lay["w"] + 0.5 and c["y"] + c["h"] <= self.lay["h"] + 0.5, c["name"])
        for i, a in enumerate(boxes):
            for b in boxes[i + 1:]:
                apart = a["x"] + a["w"] <= b["x"] or b["x"] + b["w"] <= a["x"] or a["y"] + a["h"] <= b["y"] or b["y"] + b["h"] <= a["y"]
                self.assertTrue(apart, (a["name"], a.get("text"), b["name"], b.get("text")))


HINTS = """
record Point(x: float, y: float);
record Msg(to: str, subject: str, text: str);
function clamp(x: float, min: float, max: float): float { ??? }
function send(to: str, subject: str, body: str) { ??? }
function one(n: int): int { n }

function run(body: str, owner: str, x: float, msg: Msg) {
    clamp(x, 0.0, 1.0);
    send(owner, "late", body);
    send(owner, subject = "s", body = body);
    send(msg.to, msg.subject, msg.text);
    one(3);
    let p = Point(1.0, 2.0);
    let q = 0.5 |> clamp(0.0, 1.0);
    let r = 0.5 |> clamp(0.0, _, 1.0);
    unknown(1, 2);
}
"""


@unittest.skipUnless(NODE, "node is not installed (scripts/test node runs it)")
class InlayHintsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.hints, = node({"do": "hints", "src": HINTS})

    def on(self, line):
        return [[v, n] for ln, v, n in self.hints if ln == line]

    def test_each_argument_passed_by_position_gets_its_parameters_name(self):
        self.assertEqual(self.on(9), [["0.0", "min"], ["1.0", "max"]])                    # x is x: no label
        self.assertEqual(self.on(14), [["1.0", "x"], ["2.0", "y"]])                       # a record's fields

    def test_a_variable_or_field_of_the_parameters_name_and_a_named_argument_get_none(self):
        self.assertEqual(self.on(10), [["owner", "to"], ['"late"', "subject"]])          # body is body
        self.assertEqual(self.on(11), [["owner", "to"]])                                  # the rest are named
        self.assertEqual(self.on(12), [["msg", "body"]])                                  # msg.to, msg.subject say it; msg.text doesn't

    def test_a_call_of_one_argument_and_an_unknown_callee_get_none(self):
        self.assertEqual(self.on(13), [])
        self.assertEqual(self.on(17), [])

    def test_in_a_pipe_the_value_fills_the_first_parameter_unless_underscore_places_it(self):
        self.assertEqual(self.on(15), [["0.0", "min"], ["1.0", "max"]])
        self.assertEqual(self.on(16), [["0.0", "x"], ["_", "min"], ["1.0", "max"]])
