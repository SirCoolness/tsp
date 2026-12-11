// Branches, filters, inlay hints and a graph bigger than its pane, in a real page: node tests/browser_branches.js
// <built site> <chromium> [shots dir] prints what it saw, as JSON, for tests/test_tsp_browser.py to judge. The site is
// the shop project that test builds; with a shots dir it also saves screenshots there.
"use strict";
const { open } = require("./cdp.js");
const [site, chromium, shots] = process.argv.slice(2);
const q = s => JSON.stringify(s);
const word = (root, text, nth = 0) => `js:[...document.querySelectorAll(${q(root + " .nav")})].filter(e => e.textContent === ${q(text)})[${nth}]`;

(async () => {
  const page = await open({ chromium, root: site, width: 1440, height: 900 });
  const out = {};
  const shot = async name => { if (shots) await page.shot(`${shots}/${name}.png`); };
  try {
    // ---- the shop's intake: branch cards, arm sockets and chips, rest sockets, a join dot, diamonds where paths rejoin
    await page.goto("#src/shop.tsp"); await page.sleep(500);
    out.shop = await page.eval(`(() => {
      const box = document.querySelector("#graph .gbox");
      const n = s => box.querySelectorAll(s).length;
      return { arms: n(".gsock.arm"), rests: n(".gsock.rest"), joins: n(".gsock.join"), diamonds: n(".gsock.in.diamond"),
        chips: [...box.querySelectorAll(".gnode.chip .gtext")].map(e => e.textContent).sort(),
        labels: [...box.querySelectorAll(".gn-row.garm")].map(e => e.textContent),
        armEdges: n(".edge.arm"), restEdges: n(".edge.rest"), stubs: n(".edge.stub"), drops: n(".edge.drop"),
        inputs: [...box.querySelectorAll(".gnode.inputs .gn-row")].map(e => e.textContent),
        inferred: !!box.querySelector(".gnode.inputs .ty.inferred"),
        glyphs: { flow: n(".gk.flow"), code: n(".gk.code"), hole: n(".gk.hole") },
        spills: [...box.querySelectorAll(".gn-row .gtext")].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent) };
    })()`);
    await shot("branches-intake");

    // ---- parameter names inline, and the switch that hides them
    await page.goto("#src/calls.tsp"); await page.sleep(300);
    await page.click(`#viewctl [data-v="code"]`).catch(() => {});
    const hints = () => page.eval(`(() => ({
      labels: [...document.querySelectorAll("#editor .inlay")].map(e => [e.dataset.p, e.nextElementSibling ? e.nextElementSibling.textContent : null]),
      shown: [...document.querySelectorAll("#editor .inlay")].filter(e => getComputedStyle(e).display !== "none").length,
      text: document.querySelector("#editor .ln[data-line='9'] .tx").textContent,
      on: (document.querySelector("#viewctl [data-inlay].on") || {}).dataset ? document.querySelector("#viewctl [data-inlay].on").dataset.inlay : null,
      stored: localStorage.getItem("tsp.inlay") }))()`);
    out.hintsOn = await hints();
    await shot("inlay-on");
    await page.click(`#viewctl [data-inlay="off"]`); await page.sleep(100);
    out.hintsOff = await hints();
    await shot("inlay-off");
    await page.click(`#viewctl [data-inlay="on"]`); await page.sleep(100);

    // ---- a graph bigger than its pane both ways: it scrolls both ways and a drag pans it
    await page.goto("#src/big.tsp"); await page.sleep(500);
    const pane = () => page.eval(`(() => { const g = document.getElementById("graph"), b = g.querySelector(".gbox"), r = g.getBoundingClientRect();
      return { sw: g.scrollWidth, cw: g.clientWidth, sh: g.scrollHeight, ch: g.clientHeight, left: g.scrollLeft, top: g.scrollTop,
        drawn: Math.round(b.getBoundingClientRect().width), laid: parseFloat(b.style.width), drawnH: Math.round(b.getBoundingClientRect().height), laidH: parseFloat(b.style.height),
        x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
    const before = await pane();
    // the background below the title, left of the first card: nothing there takes the click
    const at = { x: before.x + before.w - 40, y: before.y + before.h - 40 };
    await page.drag(at, { x: at.x - 300, y: at.y - 200 }); await page.sleep(100);
    out.pane = { before, after: await pane() };
    await shot("big-pane");

    // ---- the same graph pinned in a card: the card's panel is the canvas
    await page.goto("#src/calls.tsp"); await page.click(`#viewctl [data-v="code"]`).catch(() => {});
    await page.click(word("#editor", "big", 0)); await page.sleep(500);
    const panel = () => page.eval(`(() => { const p = document.querySelector(".pin-panel:last-of-type"), r = p.getBoundingClientRect(), b = p.querySelector(".gbox");
      return { sw: p.scrollWidth, cw: p.clientWidth, sh: p.scrollHeight, ch: p.clientHeight, left: p.scrollLeft, top: p.scrollTop,
        drawn: Math.round(b.getBoundingClientRect().width), laid: parseFloat(b.style.width), x: r.left, y: r.top, w: r.width, h: r.height,
        ghostScrolls: (() => { const g = p.querySelector(".ghost"); return g.scrollWidth > g.clientWidth + 1 || g.scrollHeight > g.clientHeight + 1; })() }; })()`);
    const pinned = await panel();
    const pat = { x: pinned.x + pinned.w - 30, y: pinned.y + pinned.h - 30 };
    await page.drag(pat, { x: pat.x - 200, y: pat.y - 150 }); await page.sleep(100);
    out.pin = { before: pinned, after: await panel() };
    await shot("big-pinned");
    out.errors = page.errors;
  } finally { await page.close(); }
  console.log(JSON.stringify(out));
})().catch(e => { console.error(e.stack || String(e)); process.exit(1); });
