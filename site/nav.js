// The viewer's navigation, with no DOM in it, so node can test it:
//   clickAction   what a click on a name does (JetBrains' bindings)
//   placePopover  where a preview goes: above or below its anchor, whichever ends nearer the middle of the screen
//   navTree       where a pinned card has been: a tree of what was opened from what, and the history through it
//   treeLayout    that tree as rows of chips
//   flowModel     a flow as cards: one for its inputs, one per node, a nested flow inside its stage
//   layoutFlow    the cards placed left to right with sockets, a nested flow one position right of its stage
(function (root) {
  "use strict";

  // ---------- clicks ----------
  // e: the mouse event's button and modifier keys. at: {decl} the name's own declaration, {card} inside a pinned card.
  //   "goto"  the definition, in the main editor: Ctrl-click, Cmd-click or a middle click
  //   "pin"   keep the preview as a card: a plain click
  //   "open"  the same inside a pinned card: the card moves on to the name (a sub-navigation)
  //   "refs"  a declaration is already where it is defined: list its uses
  function clickAction(e, at) {
    at = at || {};
    const button = e.button || 0;
    if (button !== 0 && button !== 1) return null;
    if (at.decl) return "refs";
    if (button === 1 || e.ctrlKey || e.metaKey) return "goto";
    if (e.shiftKey || e.altKey) return null;          // a selection or a browser gesture, not a navigation
    return at.card ? "open" : "pin";
  }

  // ---------- popovers ----------
  // anchor: {left, top, right, bottom}; size: {w, h}; view: {w, h}. The side is the one that leaves the popover's
  // middle nearer the screen's, when it fits there; with room on neither side, the roomier one, and `h` is the
  // height it can have. {left, top, side: "below" | "above", h}
  function placePopover(anchor, size, view, opt) {
    const gap = opt && opt.gap !== undefined ? opt.gap : 6, margin = opt && opt.margin !== undefined ? opt.margin : 8;
    const below = anchor.bottom + gap, above = anchor.top - size.h - gap;
    const roomBelow = view.h - margin - below, roomAbove = anchor.top - gap - margin;
    const off = top => Math.abs(top + size.h / 2 - view.h / 2);
    let side = off(below) <= off(above) ? "below" : "above";
    const fits = s => (s === "below" ? roomBelow : roomAbove) >= size.h;
    if (!fits(side)) {
      const other = side === "below" ? "above" : "below";
      if (fits(other) || (other === "below" ? roomBelow : roomAbove) > (side === "below" ? roomBelow : roomAbove)) side = other;
    }
    const h = Math.max(0, Math.min(size.h, side === "below" ? roomBelow : roomAbove));
    const top = side === "below" ? below : anchor.top - gap - h;
    const left = Math.max(margin, Math.min(anchor.left, view.w - size.w - margin));
    return { left, top, side, h };
  }

  // ---------- the navigation tree ----------
  // A node per name opened, under the node it was opened from. Opening a name the tree already has moves to its node
  // and adds none, so what is opened next branches there. The history is apart from the tree: the plain list of
  // where the reader was, in order, that back and forward (and a sideways scroll) walk.
  function navTree() {
    const nodes = [], byKey = new Map(), hist = [];
    let hpos = -1;
    const tree = {
      nodes, hist,
      get hpos() { return hpos; },
      get cursor() { return hpos < 0 ? null : nodes[hist[hpos]]; },
      get canBack() { return hpos > 0; },
      get canForward() { return hpos < hist.length - 1; },
      has: key => byKey.has(key),
      open(key, data) {
        const cur = tree.cursor;
        if (cur && cur.key === key) return cur;
        let node = byKey.get(key);
        if (!node) {
          node = { id: nodes.length, key, parent: cur ? cur.id : null, children: [], data };
          nodes.push(node); byKey.set(key, node);
          if (cur) cur.children.push(node.id);
        }
        hist.splice(hpos + 1); hist.push(node.id); hpos = hist.length - 1;
        return node;
      },
      back() { if (hpos > 0) hpos--; return tree.cursor; },
      forward() { if (hpos < hist.length - 1) hpos++; return tree.cursor; },
      at(i) { if (i >= 0 && i < hist.length) hpos = i; return tree.cursor; },   // a place in the history, as a scroll lands on it
      path() { const out = []; for (let n = tree.cursor; n; n = n.parent === null ? null : nodes[n.parent]) out.unshift(n.id); return out; },
    };
    return tree;
  }

  // The tree as rows of chips, left to right: a node's first child continues its row, each further child starts a
  // row below. width(node) is a chip's width. {nodes: [{id, depth, row, x, y, w}], links: [{from, to}], w, h}
  function treeLayout(tree, width, opt) {
    const rowH = (opt && opt.rowH) || 22, gap = (opt && opt.gap) || 18;
    const out = [], links = [];
    let rows = 0;
    const walk = (id, depth, row) => {
      const n = tree.nodes[id];
      out[id] = { id, depth, row, w: width(n) };
      n.children.forEach((c, i) => { if (i > 0) rows++; links.push({ from: id, to: c }); walk(c, depth + 1, i === 0 ? row : rows); });
    };
    if (tree.nodes.length) walk(0, 0, 0);
    const colW = [];
    for (const p of out) colW[p.depth] = Math.max(colW[p.depth] || 0, p.w);
    const colX = []; let x = 0;
    colW.forEach((w, d) => { colX[d] = x; x += w + gap; });
    for (const p of out) { p.x = colX[p.depth]; p.y = p.row * rowH; }
    return { nodes: out, links, w: Math.max(0, x - gap), h: (rows + 1) * rowH, rowH };
  }

  // ---------- flow graphs ----------
  // A flow (an entry of the indexer's file.flows) as cards. opt.stage(flow, st) says what a stage is: {def, flow,
  // level}, flow being the indexed flow it names, if it names one. opt.open(key) says whether that stage's flow is
  // drawn inside it. A flow inside itself is never opened.
  function flowModel(flow, opt, key, chain) {
    key = key || flow.name; chain = chain || [];
    const stageOf = (opt && opt.stage) || (() => ({}));
    const isOpen = (opt && opt.open) || (() => false);
    const here = chain.concat([flow]);
    // what a stage, an arm or a rest names: its definition, whether it is a flow, a function or a hole (its glyph)
    const named = st => {
      const what = (st.tok === null || st.tok === undefined ? {} : stageOf(flow, st)) || {};
      return { def: what.def, isFlow: !!what.flow, level: what.level === undefined ? null : what.level,
        glyph: what.flow ? "flow" : what.hole ? "hole" : what.def !== undefined && what.code ? "code" : null };
    };
    const nodes = flow.nodes.map(nd => {
      const rows = (nd.head || []).map(h => ({ kind: "src", text: h.text, reads: h.reads }));
      const headReads = rows.reduce((a, r) => a.concat(r.reads), []);
      nd.stages.forEach((st, i) => {
        // a branch: its condition or subject, then a row per arm, each arm's stage a card of its own
        if (st.branch) {
          const b = st.branch;
          rows.push(Object.assign({ kind: "branch", branch: b.kind, text: b.head, name: b.condName || null, via: null,
            reads: (st.reads || []).filter(r => !headReads.includes(r)),
            arms: b.arms.map(a => Object.assign({ label: a.label, text: a.text, name: a.name, pass: !!a.pass }, a.pass ? { def: undefined, isFlow: false, level: null, glyph: null } : named(a))) },
          b.condTok ? named({ tok: b.condTok, name: b.condName }) : {}));
          return;
        }
        const what = stageOf(flow, st) || {};
        const k = `${key}>${nd.name}.${i}`;
        const can = !!what.flow && !here.includes(what.flow);
        const open = can && !!isOpen(k);
        rows.push({ kind: "stage", text: st.text !== undefined ? st.text : (st.via ? `${st.via}(${st.name})` : st.name), reads: st.reads || [], name: st.name, via: st.via,
          def: what.def, isFlow: !!what.flow, level: what.level === undefined ? null : what.level, key: can ? k : null, open,
          glyph: named(st).glyph,
          // a filter's dropped items: the stage they go to, or a stub
          rest: st.via !== "filter" ? null : st.rest ? Object.assign({ text: st.rest.text, name: st.rest.name }, named(st.rest)) : { stub: true },
          sub: open ? flowModel(what.flow, opt, k, here) : null });
      });
      return { name: nd.name, output: !!nd.output, line: nd.line, tok: nd.tok, rows };
    });
    return { key, name: flow.name, def: flow.def ? flow.def.id : undefined, file: flow.def ? flow.def.file : undefined, line: flow.line, depth: chain.length,
      inputs: flow.params.map(p => ({ name: p.name, type: p.type || "", inferred: !!p.inferred, def: p.def ? p.def.id : undefined })), nodes };
  }

  const METRICS = { cw: 7.2, row: 20, head: 24, padX: 12, padY: 5, gapX: 64, gapY: 28, seg: 34, minW: 96, maxChars: 44,
    framePad: 14, frameHead: 24, lane: 12, chip: 24, chipGap: 6, stub: 22, join: 16, glyph: 32 };

  // The cards placed. Data runs left to right: the inputs' one card in the first column, each node a column right of
  // the deepest thing it reads. A socket on a card's left edge takes a value in, beside the row that reads it; the one
  // on its right gives the node's value out. An open stage's flow is a frame one position right of the stage's card,
  // and what follows that stage in the node moves to a card right of the frame, so a value never runs right to left.
  // Everything is in one coordinate space: {w, h, cards, frames, sockets, edges}.
  // A branch (docs/spec.md, Branches, filters and sources) ends its card with a row per arm, each with a diamond socket
  // on the card's right edge; each arm's stage is a chip one position right of its row, and the paths rejoin at the
  // node that reads them (a diamond socket), or first at a join dot when two nodes read them. A filter's card has one
  // more row, `rest`, with a hollow socket: an edge to the chip of the stage its dropped items go to, or a stub.
  //   card   {kind: "inputs" | "node" | "more" | "chip", graph, depth, x, y, w, h, name, output, line, rows: [{y, …row}]}
  //   frame  {graph, depth, x, y, w, h, name, def, key}
  //   socket {side: "in" | "out" | "arm" | "rest" | "join", x, y, name, graph, diamond?}
  //   edge   {kind: "data" | "call" | "ret" | "arm" | "rest" | "stub", name, pts: [[x, y]…]}  between sockets, round the cards between them
  function layoutFlow(model, metrics) {
    const m = Object.assign({}, METRICS, metrics || {});
    const g = layoutGraph(model, m);
    return { w: g.w, h: g.h, cards: g.cards, frames: g.frames, sockets: g.sockets, edges: g.edges };
  }

  function shift(g, dx, dy) {
    for (const c of g.cards) { c.x += dx; c.y += dy; for (const r of c.rows) r.y += dy; }
    for (const f of g.frames) { f.x += dx; f.y += dy; }
    for (const s of g.sockets) { s.x += dx; s.y += dy; }
    for (const e of g.edges) for (const p of e.pts) { p[0] += dx; p[1] += dy; }
    if (g.out) { g.out.x += dx; g.out.y += dy; }
    if (g.entry) { g.entry.x += dx; g.entry.y += dy; }
    return g;
  }

  function rowWidth(row, m) {
    const piped = row.kind === "stage" || row.kind === "branch";
    const chars = Math.min(m.maxChars, row.text.length + (piped ? 3 : 0));
    return m.padX * 2 + chars * m.cw + (piped && row.level !== null && row.level !== undefined ? 26 : 0) + (row.kind === "stage" && row.key ? 22 : 0) +
      (piped && row.glyph ? m.glyph : 0);
  }
  // a chip: one stage alone, an arm's or a rest's, as a small card
  function chipOf(model, what, m) {
    const chars = Math.min(m.maxChars, what.text.length);
    const w = Math.ceil(Math.max(m.minW / 2, m.padX * 2 + chars * m.cw + (what.glyph ? m.glyph : 0) + (what.level !== null && what.level !== undefined ? 26 : 0)));
    return { kind: "chip", graph: model.key, file: model.file, depth: model.depth, x: 0, y: 0, w, h: m.chip, name: what.name, output: false,
      line: null, text: what.text, def: what.def, isFlow: !!what.isFlow, level: what.level === undefined ? null : what.level, glyph: what.glyph || null, label: what.label || null, rows: [] };
  }

  function layoutGraph(model, m) {
    const cards = [], frames = [], sockets = [], edges = [];
    const out = new Map();          // a name -> the socket that gives its value: {x, y, col}
    const slots = [];
    let inputs = null;
    if (model.inputs.length) {
      const w = Math.ceil(Math.max(m.minW, ...model.inputs.map(p => m.padX * 2 + Math.min(m.maxChars, p.name.length + (p.type ? p.type.length + 2 : 0)) * m.cw)));
      inputs = { kind: "inputs", graph: model.key, file: model.file, depth: model.depth, x: 0, y: 0, w, h: model.inputs.length * m.row + m.padY * 2, name: "", output: false, line: model.line,
        rows: model.inputs.map((p, i) => ({ kind: "input", text: p.name, type: p.type, inferred: !!p.inferred, def: p.def, y: m.padY + i * m.row + m.row / 2 })) };
      cards.push(inputs);
    }
    const depthOf = new Map(model.inputs.map(p => [p.name, 0]));
    const first = inputs ? 1 : 0;
    // each node's slot: its card, then for each open stage its flow's frame and a card for the rows after it
    for (const nd of model.nodes) {
      const segs = [];
      let cur = null;
      const card = () => cur || (cur = { kind: segs.length ? "more" : "node", graph: model.key, file: model.file, depth: model.depth, x: 0, y: 0, w: 0, h: 0, name: nd.name, output: nd.output, line: nd.line, tok: nd.tok, rows: [] });
      const close = () => {
        if (!cur) return;
        const top = cur.kind === "node" ? m.head : m.padY;
        cur.rows.forEach((r, i) => { r.y = top + i * m.row + m.row / 2; });
        cur.h = top + cur.rows.length * m.row + m.padY;
        cur.w = Math.ceil(Math.max(m.minW, cur.kind === "node" ? m.padX * 2 + nd.name.length * m.cw * 1.06 + 14 : 0, ...cur.rows.map(r => rowWidth(r, m))));
        // a filter's rest: the chip of the stage its dropped items go to, beside its row, or a stub
        cur.side = cur.rows.filter(r => r.kind === "rest").map(r => {
          const chip = r.rest.stub ? null : chipOf(model, r.rest, m);
          if (chip) chip.y = r.y - chip.h / 2;
          return { row: r, chip };
        });
        cur.sideW = cur.side.length ? m.seg + Math.max(...cur.side.map(s => (s.chip ? s.chip.w : m.stub))) : 0;
        cur.sideH = Math.max(0, ...cur.side.map(s => (s.chip ? s.chip.y + s.chip.h : 0)));
        segs.push({ card: cur }); cur = null;
      };
      card();
      for (const row of nd.rows) {
        if (row.kind === "branch") {
          const c = card();
          c.rows.push(Object.assign({}, row, { arms: undefined, y: 0 }));
          row.arms.forEach((a, j) => c.rows.push({ kind: "arm", text: a.label, branch: row.branch, arm: j, reads: [], y: 0 }));
          close();
          // the arms' chips, each level with its row where there is room, stacked down where there isn't
          let below = -Infinity;
          const arms = row.arms.map((a, j) => {
            const r = c.rows.find(x => x.kind === "arm" && x.arm === j);
            if (a.pass) return { arm: a, row: r, chip: null };
            const chip = chipOf(model, Object.assign({}, a, { label: a.label }), m);
            chip.y = Math.max(r.y - chip.h / 2, below);
            below = chip.y + chip.h + m.chipGap;
            return { arm: a, row: r, chip };
          });
          const chips = arms.filter(a => a.chip).map(a => a.chip);
          segs.push({ arms, from: c, branch: row.branch, w: Math.max(0, ...chips.map(k => k.w)), h: Math.max(c.h, ...chips.map(k => k.y + k.h)) });
          continue;
        }
        card().rows.push(Object.assign({}, row, { sub: undefined, y: 0 }));
        if (row.rest) card().rows.push({ kind: "rest", text: "rest", rest: row.rest, reads: [], y: 0 });
        if (row.sub) { close(); segs.push({ sub: layoutGraph(row.sub, m), model: row.sub, row }); }
      }
      close();
      let x = 0, h = 0;
      for (const s of segs) {
        s.x = x;
        if (s.card) { x += s.card.w + s.card.sideW; h = Math.max(h, s.card.h, s.card.sideH); }
        else if (s.arms) { x += s.w; h = Math.max(h, s.h); }
        else { s.w = s.sub.w + m.framePad * 2; s.h = s.sub.h + m.frameHead + m.framePad; x += s.w; h = Math.max(h, s.h); }
        x += m.seg;
      }
      const reads = [];
      for (const row of nd.rows) for (const r of row.reads) if (!reads.includes(r)) reads.push(r);
      const known = reads.filter(r => depthOf.has(r));
      const depth = known.length ? 1 + Math.max(...known.map(r => depthOf.get(r))) : first;
      depthOf.set(nd.name, depth);
      slots.push({ node: nd, segs, w: x - m.seg, h, depth, x: 0, y: 0 });
    }
    // columns: as wide as their widest slot
    const cols = [];
    if (inputs) cols[0] = { slots: [], w: inputs.w, x: 0 };
    for (const s of slots) (cols[s.depth] = cols[s.depth] || { slots: [], w: 0, x: 0 }).slots.push(s);
    let x = 0;
    for (let d = 0; d < cols.length; d++) { const c = cols[d] = cols[d] || { slots: [], w: 0, x: 0 }; c.w = Math.max(c.w, ...c.slots.map(s => s.w)); c.x = x; x += c.w + m.gapX; }
    const width = x - m.gapX;
    if (inputs) model.inputs.forEach((p, i) => {
      const s = { side: "out", x: inputs.w, y: inputs.rows[i].y, name: p.name, graph: model.key };
      sockets.push(s); out.set(p.name, { x: s.x, y: s.y, col: 0 });
    });
    // a column at a time, each slot level with what it reads where there is room
    const local = [];               // per slot: its sockets in, relative to the slot: {name, x, y}
    slots.forEach((s, i) => {
      const ins = [];
      for (const seg of s.segs) {
        if (!seg.card) continue;
        for (const r of seg.card.rows) {
          const names = r.reads.filter(n => depthOf.has(n) && n !== s.node.name);
          names.forEach((n, j) => ins.push({ name: n, x: seg.x, y: r.y + (j - (names.length - 1) / 2) * 7 }));
        }
      }
      local[i] = ins;
    });
    let height = inputs ? inputs.h : 0;
    const used = new Map();         // lanes taken, so two edges through one gap run side by side
    for (let d = first; d < cols.length; d++) {
      const col = cols[d];
      const want = s => {
        const ins = local[slots.indexOf(s)].filter(q => out.has(q.name));
        return ins.length ? ins.reduce((a, q) => a + out.get(q.name).y - q.y, 0) / ins.length : 0;
      };
      const order = col.slots.map((s, i) => ({ s, i, y: want(s) })).sort((a, b) => a.y - b.y || a.i - b.i);
      let cursor = 0;
      for (const o of order) {
        const s = o.s;
        s.x = col.x; s.y = Math.max(cursor, Math.round(o.y)); cursor = s.y + s.h + m.gapY;
        height = Math.max(height, s.y + s.h);
        place(s, d);
      }
      col.slots = order.map(o => o.s);
    }
    function place(s, d) {
      let outAt = null;
      s.segs.forEach((seg, i) => {
        if (seg.card) {
          const c = seg.card;
          c.x = s.x + seg.x; c.y = s.y;
          for (const r of c.rows) r.y += c.y;
          cards.push(c);
          for (const side of c.side) {
            const at = [c.x + c.w, side.row.y];
            sockets.push({ side: "rest", x: at[0], y: at[1], name: s.node.name, graph: model.key });
            if (side.chip) {
              const k = side.chip;
              k.x = c.x + c.w + m.seg; k.y += s.y;
              cards.push(k);
              edges.push({ kind: "rest", name: "rest", pts: [at, [k.x, k.y + k.h / 2]] });
            } else edges.push({ kind: "stub", name: "rest", pts: [at, [at[0] + m.stub, at[1]]] });
          }
          outAt = c.kind === "node" ? { x: c.x + c.w, y: c.y + m.head / 2 } : { x: c.x + c.w, y: c.rows[c.rows.length - 1].y };
          return;
        }
        if (seg.arms) {
          // a socket per arm on the branch card's right edge, then the arm's chip; a pass arm runs on level
          const prev = seg.from, ends = [], right = s.x + seg.x + seg.w;
          for (const { arm, row, chip } of seg.arms) {
            const at = [prev.x + prev.w, row.y];
            sockets.push({ side: "arm", x: at[0], y: at[1], name: arm.label, graph: model.key });
            if (!chip) { edges.push({ kind: "arm", name: arm.label, pts: [at, [right, at[1]]] }); ends.push({ x: right, y: at[1], label: arm.label }); continue; }
            chip.x = s.x + seg.x; chip.y += s.y;
            cards.push(chip);
            edges.push({ kind: "arm", name: arm.label, pts: [at, [chip.x, chip.y + chip.h / 2]] });
            if (chip.x + chip.w < right) edges.push({ kind: "arm", name: arm.label, pts: [[chip.x + chip.w, chip.y + chip.h / 2], [right, chip.y + chip.h / 2]] });
            ends.push({ x: right, y: chip.y + chip.h / 2, label: arm.label });
          }
          const next = s.segs[i + 1] && s.segs[i + 1].card;
          if (next) {
            // the paths rejoin where the node goes on: the first row of the card after them
            const to = { x: s.x + s.segs[i + 1].x, y: s.y + next.rows[0].y };
            sockets.push({ side: "in", diamond: true, x: to.x, y: to.y, name: s.node.name, graph: model.key });
            for (const e of ends) edges.push({ kind: "arm", name: e.label, pts: [[e.x, e.y], [to.x, to.y]] });
          }
          outAt = { x: right, y: ends.reduce((a, e) => a + e.y, 0) / Math.max(1, ends.length), ends };
          return;
        }
        // the stage's flow: a frame, entered from the stage's row and left towards what comes after the stage
        const fx = s.x + seg.x, fy = s.y;
        const sub = shift(seg.sub, fx + m.framePad, fy + m.frameHead);
        frames.push({ graph: seg.model.key, file: seg.model.file, depth: seg.model.depth, x: fx, y: fy, w: seg.w, h: seg.h, name: seg.model.name, def: seg.model.def, key: seg.model.key });
        frames.push(...sub.frames); cards.push(...sub.cards); sockets.push(...sub.sockets); edges.push(...sub.edges);
        const prev = s.segs[i - 1].card, row = prev.rows[prev.rows.length - 1];
        const entry = sub.entry || { x: fx, y: fy + m.frameHead / 2 };
        edges.push({ kind: "call", name: seg.row.name, pts: [[prev.x + prev.w, row.y], [entry.x, entry.y]] });
        const from = sub.out || { x: fx + seg.w - m.framePad, y: fy + m.frameHead + m.framePad };
        const edge = { x: fx + seg.w, y: from.y };
        const next = s.segs[i + 1] && s.segs[i + 1].card;
        const pts = [[from.x, from.y], [edge.x, edge.y]];
        if (next) pts.push([s.x + s.segs[i + 1].x, s.y + next.rows[0].y]);
        edges.push({ kind: "ret", name: seg.row.name, pts });
        outAt = edge;
      });
      const last = s.segs[s.segs.length - 1];
      if (outAt.ends) {
        // a branch that ends the node: its paths go on to the one node that reads them, or meet in a join dot first
        const readers = model.nodes.filter(n2 => n2 !== s.node && n2.rows.some(r => (r.reads || []).includes(s.node.name))).length;
        if (readers === 1) {
          s.out = outAt;
          out.set(s.node.name, { x: outAt.x, y: outAt.y, col: d, ends: outAt.ends });
        } else {
          const dot = { x: outAt.x + m.join, y: outAt.y };
          for (const e of outAt.ends) edges.push({ kind: "arm", name: e.label, pts: [[e.x, e.y], [dot.x, dot.y]] });
          sockets.push({ side: "join", x: dot.x, y: dot.y, name: s.node.name, graph: model.key });
          s.out = dot;
          out.set(s.node.name, { x: dot.x, y: dot.y, col: d });
        }
      } else {
        s.out = outAt;
        if (!s.node.output || model.depth > 0) sockets.push({ side: "out", x: outAt.x, y: outAt.y, name: s.node.name, graph: model.key, frame: !last.card });
        // a card with a rest chip beside it: its edges run level past the chip before they turn
        const lead = last.card && last.card.sideW ? last.card.x + last.card.w + last.card.sideW : null;
        out.set(s.node.name, { x: outAt.x, y: outAt.y, col: d, lead });
      }
      for (const q of local[slots.indexOf(s)]) {
        const from = out.get(q.name); if (!from || q.name === s.node.name) continue;
        const to = { x: s.x + q.x, y: s.y + q.y };
        // a branch's paths rejoin here: one diamond socket, an edge from each arm
        sockets.push(Object.assign({ side: "in", x: to.x, y: to.y, name: q.name, graph: model.key }, from.ends ? { diamond: true } : {}));
        for (const e of from.ends || [from]) {
          const pts = route({ x: e.x, y: e.y, col: from.col }, to, d);
          if (from.lead && from.lead < to.x) pts.splice(1, 0, [from.lead, e.y]);
          // a row after an open stage reads from a card right of the frame: over the top of what is left of it
          if (q.x > 0) pts.splice(pts.length - 1, 0, [s.x - 10, s.y - m.lane], [s.x + q.x - 16, s.y - m.lane]);
          edges.push(Object.assign({ kind: from.ends ? "arm" : "data", name: from.ends ? e.label : q.name, pts }));
        }
      }
    }
    // an edge over more than one column goes round the cards of the columns between: through the gap nearest its line
    function route(a, b, col) {
      const pts = [[a.x, a.y]];
      for (let c = a.col + 1; c < col; c++) {
        const k = cols[c];
        if (!k.slots.length) continue;
        const mid = k.x + k.w / 2, line = a.y + (b.y - a.y) * (mid - a.x) / Math.max(1, b.x - a.x);
        const obs = k.slots.map(s => [s.y, s.y + s.h]).sort((p, q) => p[0] - q[0]);
        const lanes = [obs[0][0] - m.lane];
        for (let i = 0; i + 1 < obs.length; i++) lanes.push((obs[i][1] + obs[i + 1][0]) / 2);
        lanes.push(obs[obs.length - 1][1] + m.lane);
        let y = lanes.reduce((best, l) => (Math.abs(l - line) < Math.abs(best - line) ? l : best), lanes[0]);
        if (!obs.some(o => line > o[0] - 6 && line < o[1] + 6)) y = line;
        const key = `${c}:${Math.round(y / 4)}`, n = used.get(key) || 0;
        used.set(key, n + 1);
        y += [0, 4, -4, 8, -8][n % 5];
        pts.push([k.x - 10, y], [k.x + k.w + 10, y]);
      }
      pts.push([b.x, b.y]);
      return pts;
    }
    const result = model.nodes.length ? slots[slots.length - 1] : null;
    const g = { w: Math.max(width, 0), h: height, cards, frames, sockets, edges,
      out: result && result.node.output ? { x: result.out.x, y: result.out.y } : null,
      entry: inputs ? { x: 0, y: inputs.h / 2 } : null };
    // the lanes an edge took above the first card or below the last are part of the graph's box
    let top = 0;
    for (const e of edges) for (const p of e.pts) { top = Math.min(top, p[1] - 3); g.h = Math.max(g.h, p[1] + 3); g.w = Math.max(g.w, p[0]); }
    if (top < 0) { shift(g, 0, -top); g.h -= top; }
    return g;
  }

  // An edge's points as an SVG path: level runs straight, the rest curves that leave and arrive level.
  function edgePath(pts) {
    let d = `M${r1(pts[0][0])},${r1(pts[0][1])}`;
    for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i - 1], [x2, y2] = pts[i];
      if (y1 === y2) { d += ` L${r1(x2)},${r1(y2)}`; continue; }
      const dx = Math.max(18, Math.abs(x2 - x1) / 2);
      d += ` C${r1(x1 + dx)},${r1(y1)} ${r1(x2 - dx)},${r1(y2)} ${r1(x2)},${r1(y2)}`;
    }
    return d;
  }
  const r1 = v => Math.round(v * 10) / 10;

  root.TSPNav = { clickAction, placePopover, navTree, treeLayout, flowModel, layoutFlow, edgePath, METRICS };
  if (typeof module !== "undefined") module.exports = root.TSPNav;
})(typeof globalThis !== "undefined" ? globalThis : this);
