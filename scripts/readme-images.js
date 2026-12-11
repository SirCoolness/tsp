// Draws the README's images: the hero into docs/, the code pictures into docs/readme/. Run it with scripts/readme-images,
// which starts the container.
//
//   docs/hero.svg, hero.png   the media-transcoder translation: the original on the left, the TSP flow and its graph on
//                             the right, with the statement counts site/build.py gives
//   docs/readme/<name>-light.png, -dark.png   each ```tsp block of README.md, as GitHub shows a code block in its light and dark
//                             themes, coloured by the code browser's highlighter (site/tsp.js). A block is named by the
//                             <img src="./docs/readme/<name>-light.png"> above it. docs/readme/<name>.context.tsp, when
//                             there is one, holds the declarations the block leaves out, so its names resolve
//
// Usage: node scripts/readme-images.js <chromium>
"use strict";
const fs = require("fs"), os = require("os"), path = require("path");
const { execFileSync } = require("child_process");
const root = path.resolve(__dirname, "..");
const TSP = require(path.join(root, "site", "tsp.js"));
const { open } = require(path.join(root, "tests", "cdp.js"));
const DOCS = path.join(root, "docs"), OUT = path.join(DOCS, "readme");
const WIDTH = 830;                        // the width GitHub gives a README on a repository's front page
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// a file's lines as runs of [text, class], with the classes the code browser gives its tokens. null is white space
function lines(project, file) {
  const out = [[]];
  for (const t of file.toks) {
    const cls = t.t === "ws" || t.t === "nl" ? null : (TSP.tokenClass(project, t) || "");
    t.v.split("\n").forEach((part, k) => { if (k) out.push([]); if (part) out[out.length - 1].push([part, cls]); });
  }
  return out;
}

// ---------- the hero ----------
// Material Ocean, as site/style.css has it
const C = { bg: "#0F111A", fg: "#A6ACCD", chrome: "#263238", uiText: "#B0BEC5", accent: "#80CBC4", kw: "#C792EA", str: "#C3E88D", num: "#F78C6C",
  fn: "#82AAFF", type: "#FFCB6B", op: "#89DDFF", field: "#F07178", vr: "#EEFFFF", com: "#5C6378", ns: "#B2CCD6", red: "#FF5370",
  node: "#141725", nodeLine: "#3B3F51", outNode: "#13201f", inNode: "#10131d" };
const OCEAN = { k: [C.kw, 1], s: [C.str], n: [C.num], c: [C.com, 1], d: [C.com, 1], o: [C.op], p: [C.op], ip: [C.op], at: [C.op, 1], ty: [C.type],
  bt: [C.type], tp: [C.type, 1], fn: [C.fn], bf: [C.fn], fd: [C.field], en: [C.num], pa: [C.vr, 1], va: [C.vr], lb: [C.red], ns: [C.ns],
  aa: [C.num], mb: [C.fg], hole: [C.red], "": [C.fg] };
const MONO = "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', 'DejaVu Sans Mono', monospace";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif";

function oceanLine(runs, x, y) {
  const spans = runs.map(([v, cls]) => {
    if (cls === null) return esc(v);
    const [fill, italic] = OCEAN[cls] || OCEAN[""];
    return `<tspan fill="${fill}"${italic ? ' font-style="italic"' : ""}>${esc(v)}</tspan>`;
  }).join("");
  return `<text x="${x}" y="${y}" xml:space="preserve">${spans}</text>`;
}

// each side's statements, by the counter the code browser compares a translation with: site/build.py
function statementCounts(pair) {
  const py = `import json, sys
sys.path.insert(0, sys.argv[1])
import build
from pathlib import Path
src = Path(sys.argv[2])
print(json.dumps([build.count_side(src, sorted(str(f.relative_to(src)) for f in (src / side).rglob("*") if f.is_file() and f.name != "files.json")) for side in build.PAIR_SIDES]))`;
  return JSON.parse(execFileSync("python3", ["-c", py, path.join(root, "site"), pair], { encoding: "utf8", env: Object.assign({}, process.env, { PYTHONDONTWRITEBYTECODE: "1" }) }));
}

function hero() {
  const pair = path.join(root, "examples", "translations", "media-transcoder");
  const [pyCount, tspCount] = statementCounts(pair);
  const pySrc = fs.readFileSync(path.join(pair, "original", "transcoder", "tasks.py"), "utf8");
  const pyProject = TSP.analyse([{ path: "tasks.py", src: pySrc }]);
  const pyLines = lines(pyProject, pyProject.files[0]);
  const tspProject = TSP.analyse(["transcode.tsp", "encode.tsp"].map(f => ({ path: f, src: fs.readFileSync(path.join(pair, "tsp", f), "utf8") })));
  const tspFile = tspProject.files[0];
  const tspLines = lines(tspProject, tspFile);
  const flow = tspFile.flows[0];
  if (!flow || flow.name !== "transcode") throw new Error("the transcode flow is gone");

  // the flow's own lines. Its signature is one line in the file; here it goes one parameter per line, as the `@wrap(retry(`
  // call above it does: layout only, the tokens and the statement are the same
  const first = flow.line - 1;
  let last = first; while (!(tspLines[last].length === 1 && tspLines[last][0][0] === "}")) last++;
  const sig = tspLines[first], wrapped = [[]];
  let depth = 0;
  sig.forEach(([v, cls], k) => {
    if (v === ")" && depth === 1) wrapped.push([]);
    if (cls === null && depth === 1 && sig[k - 1] && sig[k - 1][0] === ",") return;   // the space after a comma
    wrapped[wrapped.length - 1].push([v, cls]);
    if (v === "(") { depth++; if (depth === 1) wrapped.push([["    ", null]]); }
    else if (v === ")") depth--;
    else if (v === "," && depth === 1) wrapped.push([["    ", null]]);
  });
  const flowLines = wrapped.concat(tspLines.slice(first + 1, last + 1));

  // layout
  const W = 1000, SPLIT = 510, PAD = 24, LH = 21, FS = 14.5, HEAD = 54, CODE_Y = 132, RX = SPLIT + 26;
  const PY_FROM = 22;                     // tasks.py, from the transcode task's decorator
  const flowEnd = CODE_Y + (flowLines.length - 1) * LH;
  const GY = flowEnd + 50, NH = 30, NGAP = 18, CHAIN_X = RX + 160, CHAIN_W = 236, SIDE_W = 142;
  const chain = flow.nodes, inputs = flow.params;
  const depthOf = new Map(inputs.map(p => [p.name, 0]));
  chain.forEach(n => depthOf.set(n.name, 1 + Math.max(0, ...n.sources.map(s => depthOf.get(s) || 0))));
  chain.forEach((n, i) => { if (depthOf.get(n.name) !== i + 1) throw new Error("the flow is no longer one chain: lay the graph out again"); });
  const top = inputs.find(p => chain[0].sources.includes(p.name));       // the input the chain starts from
  const side = inputs.filter(p => p !== top);                            // the input that joins further down
  if (side.length !== 1) throw new Error("the flow no longer has one side input: lay the graph out again");
  const rowY = d => GY + d * (NH + NGAP);
  const H = rowY(chain.length) + NH + 30;
  const pyShown = pyLines.slice(PY_FROM - 1, PY_FROM + Math.floor((H - CODE_Y - 8) / LH));

  let svg = `<rect width="${W}" height="${H}" rx="12" fill="${C.bg}"/>`;
  // the original, clipped at the split, fading out to the right and at the bottom
  svg += `<g clip-path="url(#left)" font-family="${MONO}" font-size="${FS}" fill="${C.fg}">${pyShown.map((runs, i) => oceanLine(runs, PAD, CODE_Y + i * LH)).join("")}</g>`;
  svg += `<rect x="${SPLIT - 90}" y="${HEAD}" width="90" height="${H - HEAD}" fill="url(#fadeRight)"/>`;
  svg += `<rect x="0" y="${H - 110}" width="${SPLIT}" height="110" fill="url(#fadeDown)"/>`;
  svg += `<g font-family="${MONO}" font-size="${FS}" fill="${C.fg}">${flowLines.map((runs, i) => oceanLine(runs, RX, CODE_Y + i * LH)).join("")}</g>`;
  // the header
  svg += `<path d="M0,12 a12,12 0 0 1 12,-12 H${W - 12} a12,12 0 0 1 12,12 V${HEAD} H0 Z" fill="${C.chrome}"/>`;
  svg += `<g font-family="${SANS}" font-size="16">` +
    `<text x="${PAD}" y="34" fill="${C.uiText}" font-weight="600">Python</text>` +
    `<text x="${SPLIT - 30}" y="34" fill="${C.uiText}" text-anchor="end">${pyCount} statements</text>` +
    `<text x="${RX}" y="34" fill="${C.accent}" font-weight="600">TSP</text>` +
    `<text x="${W - PAD}" y="34" fill="${C.accent}" text-anchor="end">${tspCount} statements</text></g>`;
  // one square a statement, the same grid on both sides
  const PER = 44, PITCH = 10;
  const dots = (x0, n, fill, opacity) => `<g fill="${fill}" opacity="${opacity}">${Array.from({ length: n }, (_, i) =>
    `<rect x="${x0 + (i % PER) * PITCH}" y="${HEAD + 16 + Math.floor(i / PER) * PITCH}" width="6.5" height="6.5" rx="1.5"/>`).join("")}</g>`;
  svg += dots(PAD, pyCount, C.fg, 0.55) + dots(RX, tspCount, C.accent, 0.95);
  // the split, and the arrow across it
  const AY = CODE_Y + 4 * LH;
  svg += `<line x1="${SPLIT}" y1="${HEAD}" x2="${SPLIT}" y2="${H}" stroke="${C.chrome}" stroke-width="2"/>` +
    `<circle cx="${SPLIT}" cy="${AY}" r="19" fill="${C.accent}"/>` +
    `<path d="M${SPLIT - 9},${AY} H${SPLIT + 8} M${SPLIT + 2},${AY - 6.5} L${SPLIT + 8.5},${AY} L${SPLIT + 2},${AY + 6.5}" fill="none" stroke="${C.bg}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;

  // the graph: the chain down the middle, the side input down the left, and a lane on the right for each node that
  // feeds one further down
  svg += `<line x1="${RX}" y1="${flowEnd + 22}" x2="${W - PAD}" y2="${flowEnd + 22}" stroke="${C.chrome}" stroke-width="1.5"/>`;
  const sideMid = RX + SIDE_W / 2, chainMid = CHAIN_X + CHAIN_W / 2, chainR = CHAIN_X + CHAIN_W, R = 9;
  const boxes = new Map();
  boxes.set(top.name, { x: CHAIN_X, y: rowY(0), w: CHAIN_W, kind: "input", name: top.name, sub: top.type });
  boxes.set(side[0].name, { x: RX, y: rowY(0), w: SIDE_W, kind: "input", name: side[0].name, sub: side[0].type });
  chain.forEach((n, i) => boxes.set(n.name, { x: CHAIN_X, y: rowY(i + 1), w: CHAIN_W, kind: n.output ? "output" : "node", name: n.name, sub: n.stages.map(s => s.name).join(" |> ") }));
  let edges = "";
  const laneOf = new Map();
  const edge = d => { edges += `<path d="${d}" marker-end="url(#arr)"/>`; };
  for (const n of chain) {
    const b = boxes.get(n.name), cy = b.y + NH / 2;
    const far = n.sources.filter(s => s !== side[0].name && depthOf.get(n.name) - depthOf.get(s) > 1);
    far.forEach((s, k) => {
      const ay = boxes.get(s).y + NH / 2;
      if (!laneOf.has(s)) laneOf.set(s, chainR + 20 + laneOf.size * 16);
      const lane = laneOf.get(s), y2 = cy + (far.length > 1 ? (k - (far.length - 1) / 2) * 12 : 0);
      edge(`M${chainR},${ay} H${lane - R} Q${lane},${ay} ${lane},${ay + R} V${y2 - R} Q${lane},${y2} ${lane - R},${y2} H${chainR + 6}`);
    });
    for (const s of n.sources) {
      if (s === side[0].name) edge(`M${sideMid},${rowY(0) + NH} V${cy - R} Q${sideMid},${cy} ${sideMid + R},${cy} H${CHAIN_X - 6}`);
      else if (depthOf.get(n.name) - depthOf.get(s) === 1) edge(`M${chainMid},${b.y - NGAP + 1} V${b.y - 4}`);
    }
  }
  if (chainR + 20 + laneOf.size * 16 > W - 8) throw new Error("the lanes run off the image");
  svg += `<g fill="none" stroke="${C.op}" stroke-opacity=".7" stroke-width="1.6">${edges}</g>`;
  for (const b of boxes.values()) {
    const fill = b.kind === "output" ? C.outNode : b.kind === "input" ? C.inNode : C.node, ty = b.y + NH / 2 + 4.6;
    svg += `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${NH}" rx="7" fill="${fill}" stroke="${b.kind === "output" ? C.accent : C.nodeLine}"${b.kind === "input" ? ' stroke-dasharray="4 3"' : ""}/>`;
    const name = b.kind === "output" ? `<tspan fill="${C.accent}" font-style="italic">output</tspan>`
      : b.kind === "input" ? `<tspan fill="${C.vr}" font-style="italic">${esc(b.name)}</tspan>` : `<tspan fill="${C.vr}" font-weight="600">${esc(b.name)}</tspan>`;
    svg += `<text x="${b.x + 13}" y="${ty}" font-family="${MONO}" font-size="14">${name}</text>` +
      `<text x="${b.x + b.w - 13}" y="${ty}" font-family="${MONO}" font-size="14" text-anchor="end" fill="${b.kind === "input" ? C.type : C.fn}">${esc(b.sub)}</text>`;
  }
  const defs = `<defs><clipPath id="left"><rect x="0" y="${HEAD}" width="${SPLIT - 6}" height="${H - HEAD}"/></clipPath>` +
    `<linearGradient id="fadeRight" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="${C.bg}" stop-opacity="0"/><stop offset=".8" stop-color="${C.bg}"/></linearGradient>` +
    `<linearGradient id="fadeDown" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${C.bg}" stop-opacity="0"/><stop offset=".85" stop-color="${C.bg}"/></linearGradient>` +
    `<marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill="${C.op}"/></marker></defs>`;
  const title = `The media-transcoder example: ${pyCount} statements of Python beside their ${tspCount} statements of TSP, and the graph of the TSP flow.`;
  fs.writeFileSync(path.join(DOCS, "hero.svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">` +
    `<title>${esc(title)}</title>${defs}${svg}</svg>\n`);
  return { W, H, pyCount, tspCount };
}

// ---------- the code blocks ----------
// GitHub's code colours, light and dark, by the part of the code a token is
const GITHUB = {
  light: { bg: "#f6f8fa", text: "#1f2328", comment: "#59636e", constant: "#0550ae", entity: "#6639ba", keyword: "#cf222e", string: "#0a3069", variable: "#953800", hole: "#ffebe9" },
  dark: { bg: "#151b23", text: "#f0f6fc", comment: "#9198a1", constant: "#79c0ff", entity: "#d2a8ff", keyword: "#ff7b72", string: "#a5d6ff", variable: "#ffa657", hole: "#f8514926" },
};
const PART = { k: "keyword", o: "keyword", s: "string", n: "constant", en: "constant", aa: "constant", c: "comment", d: "comment", at: "entity",
  fn: "entity", bf: "entity", ty: "variable", bt: "variable", tp: "variable", hole: "keyword" };

function blocks(readme) {
  const out = [], re = /<img src="\.\/docs\/readme\/([\w-]+)-light\.png"[^>]*>[\s\S]*?```tsp\n([\s\S]*?)\n```/g;
  for (let m; (m = re.exec(readme));) out.push({ name: m[1], src: m[2] });
  return out;
}

function blockPage(block, theme) {
  const files = [{ path: "block.tsp", src: block.src }];
  const context = path.join(OUT, `${block.name}.context.tsp`);
  if (fs.existsSync(context)) files.push({ path: "context.tsp", src: fs.readFileSync(context, "utf8") });
  const project = TSP.analyse(files), T = GITHUB[theme];
  const code = lines(project, project.files[0]).map(runs => runs.map(([v, cls]) => {
    const part = PART[cls];
    if (cls === null || !part) return esc(v);
    return `<span style="color:${T[part]}${cls === "hole" ? `;background:${T.hole};border-radius:3px` : ""}">${esc(v)}</span>`;
  }).join("")).join("\n");
  // a code block as GitHub's markdown draws one: 85% of 16px, 1.45 lines, 16px of padding, 6px corners
  return `<!doctype html><meta charset="utf-8"><body style="margin:0;background:transparent">` +
    `<pre id="block" style="margin:0;width:${WIDTH}px;box-sizing:border-box;padding:16px;border-radius:6px;overflow:hidden;background:${T.bg};color:${T.text};` +
    `font:13.6px/1.45 ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace;white-space:pre">${code}</pre></body>\n`;
}

// ---------- the page ----------
async function shot(page, url, dir, file, selector) {
  await page.cdp("Page.navigate", { url: page.base + url });
  await page.waitFor(`document.readyState === "complete" && document.querySelector(${JSON.stringify(selector)})`);
  const box = await page.eval(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height, wide: document.querySelector(${JSON.stringify(selector)}).scrollWidth > Math.ceil(r.width) }; })()`);
  if (box.wide) throw new Error(`${file}: a line is wider than the block`);
  const r = await page.cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 1 } });
  fs.writeFileSync(path.join(dir, file), Buffer.from(r.data, "base64"));
  return `${file}: ${Math.round(box.width * 2)}x${Math.round(box.height * 2)}, shown at ${Math.round(box.width)}x${Math.round(box.height)}`;
}

(async () => {
  const chromium = process.argv[2];
  if (!chromium) { console.error("usage: node scripts/readme-images.js <chromium>"); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const h = hero();
  const found = blocks(fs.readFileSync(path.join(root, "README.md"), "utf8"));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "tsp-readme-"));
  fs.writeFileSync(path.join(work, "hero.html"), `<!doctype html><body style="margin:0;background:transparent">${fs.readFileSync(path.join(DOCS, "hero.svg"), "utf8")}</body>`);
  for (const b of found) for (const theme of ["light", "dark"]) fs.writeFileSync(path.join(work, `${b.name}-${theme}.html`), blockPage(b, theme));
  const page = await open({ chromium, root: work, width: h.W, height: h.H });
  const done = [`hero.svg: ${h.W}x${h.H}, ${h.pyCount} statements of Python and ${h.tspCount} of TSP`];
  try {
    await page.cdp("Emulation.setDeviceMetricsOverride", { width: h.W, height: h.H, deviceScaleFactor: 2, mobile: false });   // every image at 2x
    await page.cdp("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });                     // the corners stay clear
    done.push(await shot(page, "hero.html", DOCS, "hero.png", "svg"));
    for (const b of found) for (const theme of ["light", "dark"]) done.push(await shot(page, `${b.name}-${theme}.html`, OUT, `${b.name}-${theme}.png`, "#block"));
    if (page.errors.length) throw new Error("the page threw: " + page.errors.join("; "));
  } finally {
    await page.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log(done.join("\n"));
})().catch(e => { console.error(e.message || e); process.exit(1); });
