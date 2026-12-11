// The viewer's navigation in a real page: node tests/browser_nav.js <built site> <chromium> prints what it saw, as JSON,
// for tests/test_tsp_browser.py to judge. The site is the bakery project that test builds.
"use strict";
const { open } = require("./cdp.js");
const [site, chromium] = process.argv.slice(2);

const q = s => JSON.stringify(s);
const stage = (root, name) => `js:[...document.querySelectorAll(${q(root + " .gstage")})].find(e => e.textContent === ${q(name)})`;
const toggle = (root, name) => `js:[...document.querySelectorAll(${q(root + " .gn-row")})].find(e => e.querySelector(".gstage") && e.querySelector(".gstage").textContent === ${q(name)}).querySelector(".gexp")`;
const word = (root, text, nth = 0) => `js:[...document.querySelectorAll(${q(root + " .nav")})].filter(e => e.textContent === ${q(text)})[${nth}]`;
const chip = name => `js:[...document.querySelectorAll(".pt-node")].find(e => e.textContent === ${q(name)})`;
const CTRL = 2, META = 4;

// what the page shows now
const STATE = `(() => {
  const box = e => { const r = e.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
  const tip = document.getElementById("tip"), pin = document.getElementById("pin");
  const cur = document.querySelector("#editor .ln.cur");
  return {
    file: (document.querySelector("#tabs .tab.active span:not(.icon)") || {}).textContent || null,
    graph: !document.getElementById("graph").hidden,
    line: cur ? +cur.dataset.line : null,
    back: !document.getElementById("back").disabled,
    refs: document.getElementById("refs-title").textContent,
    tip: tip.hidden ? null : Object.assign(box(tip), { graph: !!tip.querySelector(".gbox"), code: !!tip.querySelector(".pc-code"), sig: !!tip.querySelector(".sig"),
      hole: (tip.querySelector(".hole-note") || {}).textContent || null,
      name: (tip.querySelector(".pv-name") || {}).textContent || null, lines: [...tip.querySelectorAll(".pc-code .ln")].map(l => +l.dataset.line) }),
    pin: pin.hidden ? null : { box: box(pin), bar: box(pin.querySelector(".pin-head")), body: box(document.getElementById("pin-body")),
      title: (pin.querySelector(".pv-name") || {}).textContent, kind: (pin.querySelector(".pv-kind") || {}).textContent,
      panels: document.querySelectorAll(".pin-panel").length, scroll: Math.round(document.getElementById("pin-body").scrollLeft),
      tree: document.getElementById("pin-tree").hidden ? [] : [...document.querySelectorAll(".pt-node")].map(e => ({ name: e.textContent, cur: e.classList.contains("cur"), x: parseFloat(e.style.left), y: parseFloat(e.style.top) })),
      treeBox: document.getElementById("pin-tree").hidden ? null : box(document.getElementById("pin-tree")),
      canBack: !document.getElementById("pin-back").disabled, canForward: !document.getElementById("pin-fwd").disabled },
  };
})()`;

(async () => {
  const page = await open({ chromium, root: site, width: 1440, height: 900 });
  const out = {};
  const state = () => page.eval(STATE);
  const settle = () => page.sleep(700);                 // a smooth scroll of the card's panels
  const rect = sel => page.eval(`(() => { const e = ${sel.slice(3)}; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; })()`);
  try {
    // ---- the graph
    await page.goto("#src/bake.tsp");
    out.graph = await page.eval(`(() => {
      const box = document.querySelector("#graph .gbox");
      const r = e => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)]; };
      return { inputs: box.querySelectorAll(".gnode.inputs").length, inputRows: [...box.querySelectorAll(".gnode.inputs .gn-row")].map(e => e.textContent),
        names: [...box.querySelectorAll(".gname")].map(e => e.textContent), text: box.textContent,
        rows: Object.fromEntries([...box.querySelectorAll(".gnode.node")].map(n => [n.querySelector(".gname").textContent, [...n.querySelectorAll(".gn-row .gtext")].map(e => e.textContent)])),
        socketsIn: box.querySelectorAll(".gsock.in").length, socketsOut: box.querySelectorAll(".gsock.out").length, edges: box.querySelectorAll(".edge").length,
        inputsBox: r(box.querySelector(".gnode.inputs")), firstNode: r(box.querySelector(".gnode.node")), flows: document.querySelectorAll("#graph .gflow").length,
        spills: [...box.querySelectorAll(".gn-row .gtext")].filter(e => e.scrollWidth > e.clientWidth + 1).length };
    })()`);
    // a stage's flow opens to its right, and folds back
    await page.click(toggle("#graph", "proof"));
    out.opened = await page.eval(`(() => {
      const r = e => { const b = e.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; };
      const frame = document.querySelector("#graph .gframe");
      const cards = [...document.querySelectorAll("#graph .gbox")[0].querySelectorAll(".gnode")];
      const card = cards.find(c => c.querySelector(".gname") && c.querySelector(".gname").textContent === "loaves");
      return { frames: document.querySelectorAll("#graph .gframe").length, title: frame.querySelector(".gf-head").textContent.trim(), frame: r(frame), card: r(card),
        more: r(cards.find(c => c.classList.contains("more"))), calls: document.querySelectorAll("#graph .edge.call").length };
    })()`);
    await page.click("#graph .gframe .gexp");
    out.folded = await page.eval(`document.querySelectorAll("#graph .gframe").length`);

    // ---- previews: a flow as its graph, a function as its code; towards the middle of the screen
    await page.hover(stage("#graph", "mix")); await page.sleep(450);
    out.hoverFlow = { state: await state(), anchor: await rect(stage("#graph", "mix")) };
    await page.move(700, 880); await page.sleep(400);
    out.afterLeave = (await state()).tip;
    await page.hover(stage("#graph", "pack")); await page.sleep(450);
    out.hoverCode = { state: await state(), anchor: await rect(stage("#graph", "pack")) };
    await page.move(700, 880); await page.sleep(400);
    await page.click(`#viewctl [data-v="code"]`);                                     // a hole: weigh, where mix uses it
    await page.hover(word("#editor", "weigh", 0)); await page.sleep(450);
    out.hoverHole = (await state()).tip;
    await page.move(700, 880); await page.sleep(400);
    await page.click(`#viewctl [data-v="graph"]`); await page.sleep(300);
    await page.click(`#viewctl [data-v="code"]`);
    await page.hover(word("#editor", "mix", 0)); await page.sleep(450);          // line 4: the top of the screen
    out.hoverTop = { state: await state(), anchor: await rect(word("#editor", "mix", 0)) };
    await page.move(700, 880); await page.sleep(400);
    await page.hover(word("#editor", "again", 1)); await page.sleep(450);        // its use in its own body: the lower half
    out.hoverLow = { state: await state(), anchor: await rect(word("#editor", "again", 1)) };
    await page.move(700, 880); await page.sleep(400);
    await page.hover(word("#editor", "mix", 1)); await page.sleep(450);          // the declaration: its signature, as before
    out.hoverDecl = await state();
    await page.move(700, 880); await page.sleep(400);
    // the pointer can go into a preview, and it stays
    const use = await page.hover(word("#editor", "mix", 0)); await page.sleep(450);
    const tipBox = (await state()).tip;
    await page.move(use.x, tipBox.top + 4); await page.move(tipBox.left + 40, tipBox.top + 20); await page.sleep(450);
    out.insideTip = (await state()).tip;
    await page.move(700, 880); await page.sleep(400);

    // ---- clicks
    const before = await state();
    await page.click(word("#editor", "mix", 0)); await page.sleep(300);
    out.plain = { before, after: await state() };
    await page.key("Escape"); await page.sleep(100);
    out.escaped = await state();
    await page.click(word("#editor", "weigh", 0), { mods: CTRL }); await page.sleep(400);
    out.ctrl = await state();
    await page.goto("#src/bake.tsp"); await page.click(`#viewctl [data-v="code"]`);
    await page.click(word("#editor", "weigh", 0), { mods: META }); await page.sleep(400);
    out.meta = await state();
    await page.goto("#src/bake.tsp"); await page.click(`#viewctl [data-v="code"]`);
    await page.click(word("#editor", "weigh", 0), { button: "middle" }); await page.sleep(400);
    out.middle = await state();
    await page.goto("#src/bake.tsp"); await page.click(`#viewctl [data-v="code"]`);
    await page.click(word("#editor", "mix", 1)); await page.sleep(300);          // a declaration: its uses, no card
    out.decl = await state();
    await page.key("ArrowLeft", { mods: 1 }); await page.sleep(300);             // Alt+← still walks the editor's history
    out.altBack = await state();

    // ---- the pinned card and its tree: the user's example, in loop.tsp
    await page.goto("#src/loop.tsp");
    await page.click(word("#editor", "root", 0)); await page.sleep(300);
    const steps = [await state()];
    for (const name of ["one", "two", "three", "one", "four"]) {
      await page.click(word("#pin .pin-panel:last-of-type", name, 0)); await settle();
      steps.push(await state());
    }
    out.steps = steps;
    // back through the history: a sideways scroll over the bar, the arrow, Alt+←, and a scroll of the panels themselves
    const walk = [];
    await page.wheel("#pin .pin-head", -120, 0); await settle(); walk.push((await state()).pin);
    await page.click("#pin-back"); await settle(); walk.push((await state()).pin);
    await page.hover("#pin-title"); await page.key("ArrowLeft", { mods: 1 }); await settle(); walk.push((await state()).pin);
    await page.eval(`(() => { const b = document.getElementById("pin-body"); b.scrollTo({ left: b.querySelector(".pin-panel").getBoundingClientRect().width, behavior: "smooth" }); })()`);
    await settle(); walk.push((await state()).pin);
    await page.click("#pin-fwd"); await settle(); walk.push((await state()).pin);
    out.walk = walk;
    // from the middle of the history, a new name: what was ahead goes, the tree keeps it
    await page.click(chip("three")); await settle();
    out.chip = (await state()).pin;
    // a preview inside the card, then Ctrl-click from the card, then Focus
    await page.hover(word("#pin .pin-panel:last-of-type", "one", 0)); await page.sleep(450);
    out.hoverInCard = await state();
    await page.move(20, 880); await page.sleep(400);
    await page.click("#pin-focus"); await page.sleep(400);
    out.focus = await state();

    // ---- a flow in the card: its graph, whose stages move the card on
    await page.goto("#src/bake.tsp");
    await page.click(stage("#graph", "mix")); await page.sleep(300);
    const flowPin = await state();
    await page.click(stage("#pin", "knead")); await settle();
    const flowNext = await state();
    await page.click(stage("#pin .pin-panel:last-of-type", "fold")); await settle();
    out.flowCard = { first: flowPin, next: flowNext, code: await state(),
      kinds: await page.eval(`[...document.querySelectorAll(".pin-panel")].map(p => p.querySelector(".gbox") ? "graph" : p.querySelector(".pc-code") ? "code" : "sig")`) };
    out.errors = page.errors;
  } finally { await page.close(); }
  console.log(JSON.stringify(out));
})().catch(e => { console.error(e.stack || String(e)); process.exit(1); });
