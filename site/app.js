// The site's viewer: renders a TSP project's files, and navigates them with the index from tsp.js.
// manifest.json (written by build.py) gives the title and the files, in reading order, relative to the site.
// Laid out as VS Code: an explorer tree, editor groups with tabs and breadcrumbs, and a split editor for a translation
// pair (a folder with original/ and tsp/, listed in the manifest's `pairs`): the original left, its TSP right.
(function () {
  "use strict";
  const FILES = [];
  let START = null;
  const SRC = "src/";
  const $ = id => document.getElementById(id);
  const disp = p => (p.startsWith(SRC) ? p.slice(SRC.length) : p);   // a path as the reader sees it
  const url = p => p.split("/").map(encodeURIComponent).join("/");
  const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const KIND_BADGE = { record: ["R", "ty"], struct: ["S", "ty"], class: ["C", "ty"], enum: ["E", "ty"], trait: ["T", "ty"], interface: ["I", "ty"], type: ["T", "ty"], alias: ["A", "ty"],
    newtype: ["N", "ty"], module: ["M", "ty"], function: ["ƒ", "fn"], method: ["m", "fn"], sequence: ["S", "fn"], template: ["ƒ", "fn"], field: ["f", "fd"],
    binding: ["b", "fd"], member: ["e", "en"], const: ["c", "va"], var: ["v", "va"], label: ["L", "lb"], step: ["›", "st"], flow: ["F", "fn"], node: ["n", "va"],
    let: ["l", "va"], feature: ["F", "ty"], scenario: ["›", "st"] };
  const OUTLINE_KINDS = new Set(Object.keys(KIND_BADGE));

  let P = null;
  const html = new Map();          // path -> rendered html
  const openTabs = [];
  let active = null;               // the main group's file
  let activeSide = null;           // the left group's file, when a translation is open
  const openSide = [];             // originals opened, the left group's tabs
  let PAIRS = [];                  // from the manifest: {dir, original: {dir, lines, language, files}, tsp: {…}, ratio}
  const pairView = new Map();      // a pair's dir -> the file each side shows
  const hist = []; let hpos = -1;

  // ---------- load ----------
  async function load() {
    const m = await fetch("manifest.json").then(r => {
      if (!r.ok) throw new Error(`manifest.json: ${r.status} ${r.statusText}. Build the site with build.py and serve its folder.`);
      return r.json();
    });
    const title = m.title || "TSP project";
    document.title = `${title} · TSP`;
    $("project").textContent = title;
    const files = (await Promise.all((m.files || []).map(p => fetch(url(p)).then(r => (r.ok ? r.text() : null)).then(src => ({ path: p, src })))))
      .filter(f => f.src !== null);
    if (!files.length) throw new Error("manifest.json lists no files the server has.");
    FILES.splice(0, FILES.length, ...files.map(f => f.path));
    PAIRS = m.pairs || [];
    P = TSP.analyse(files, { roots: m.roots || [] });
    LEVELS = m.levels || {};
    START = (m.start && FILES.includes(m.start) && m.start) || FILES.find(p => levelOf(p) === 0 && !/(^|\/)scope\.tsp$/.test(p))
      || FILES.find(p => !/(^|\/)scope\.tsp$/.test(p)) || FILES[0];
    $("levels-help").hidden = !Object.keys(LEVELS).length;
    buildTree();
    let want = "";
    try { want = decodeURIComponent(location.hash.slice(1)); } catch (e) { /* a malformed hash: the start file */ }
    go({ file: FILES.includes(want) ? want : START, line: 1 }, true);
  }
  load().catch(e => { $("editor").innerHTML = `<div class="empty">Could not load the project: ${esc(String(e && e.message || e))}</div>`; });

  // ---------- rendering ----------
  const tokClass = t => TSP.tokenClass(P, t);
  function featureKey(t) {
    if (t.src) return null;                         // another language's keyword is not a TSP feature
    if (t.t === "kw" || t.t === "op" || t.t === "hole") return P.FEATURES[t.v] ? t.v : null;
    if (t.t === "attr") return P.FEATURES[t.v] ? t.v : null;
    if (t.t === "num" && t.date) return "date";
    if (t.t === "id" && ["many", "registry", "reflect", "nameof", "getattr", "Some", "params", "fromBits", "toBits"].includes(t.v) && P.FEATURES[t.v]) return t.v;
    if (t.t === "tag" && t.v.startsWith("<?")) return t.tmpl && (t.lang === "tsp" || t.lang === "=") ? "<? ?>" : "<?";
    if (t.t === "interp" && t.v === "${" && t.tmpl) return "${";
    return null;
  }

  // A file as written (the house form), or in its familiar form (TSP.familiar: each idiom as a TS reader knows it).
  // In the familiar form the original tokens keep their index, so hover and go to definition work the same; a line
  // that still holds a construct the rewrite left alone is marked "shown as written" in the margin.
  let outerText = localStorage.getItem("tsp.templateText") !== "off";   // the template's own language, highlighted
  function render(file, form) {
    const key = file.path + (form === "familiar" ? "\u0000familiar" : "") + (file.kind === "template" ? (outerText ? "\u0000outer" : "\u0000plain") : "");
    if (html.has(key)) return html.get(key);
    const fam = form === "familiar" ? TSP.familiar(P, file) : null;
    const outer = !fam && file.kind === "template" ? TSP.templateText(file, outerText) : null;
    const items = fam ? fam.items : file.toks.map((t, k) => ({ t, k }));
    const hints = TSP.inlayHints(P, file);   // a positional argument's parameter name, drawn before it (Parameter names inline)
    const lines = [[]]; const foreign = new Set(); let lineStartTok = true;
    const origLine = [], asIs = new Map();
    items.forEach(({ t, k }) => {
      const real = k !== undefined;
      const cls = tokClass(t);
      const id = !real ? undefined : t.def !== undefined ? t.def : t.ref;
      const fk = real ? featureKey(t) : null;
      const attrs = real ? [`data-k="${k}"`] : [];
      const classes = [];
      if (cls) classes.push(cls);
      if (id !== undefined) { classes.push("nav"); attrs.push(`data-d="${id}"`); }
      else if (fk) { classes.push("feat"); attrs.push(`data-f="${esc(fk)}"`); }
      if (real && file.views && file.views.has(k)) { classes.push("view"); if (file.views.get(k) === "lint") classes.push("lint"); attrs.push(`data-v="${file.views.get(k)}"`); }
      if (t.syn) classes.push("syn");
      if (t.foreign) classes.push("fx-tok");
      if (real && !fam && file.tagToks && file.tagToks.has(k)) classes.push("tagtok");
      if (real && fam && fam.marks.has(k) && !asIs.has(lines.length - 1)) asIs.set(lines.length - 1, fam.marks.get(k));
      const parts = t.v.split("\n");
      if (real && hints.has(k)) lines[lines.length - 1].push(`<span class="inlay" data-p="${esc(hints.get(k))}"></span>`);
      parts.forEach((part, j) => {
        if (j > 0) { lines.push([]); lineStartTok = true; }
        if (real && origLine[lines.length - 1] === undefined && t.t !== "ws" && t.t !== "nl") origLine[lines.length - 1] = t.line + j;
        if (t.foreign || (t.t === "tag" && t.lang && t.lang !== "tsp" && t.lang !== "=")) foreign.add(lines.length - 1);
        if (!part) return;
        let text = esc(part);
        if (outer && real && outer.has(k)) text = outer.get(k).map(g => `<span class="${g.c}">${esc(g.v)}</span>`).join("");
        if (!fam && lineStartTok && t.t === "ws" && file.dedent && file.dedent.has(lines.length) && part.length >= 2) {
          text = `<span class="esc-ind">${esc(part.slice(0, 2))}</span>${esc(part.slice(2))}`;
        }
        lineStartTok = false;
        lines[lines.length - 1].push(`<span class="${classes.join(" ")}" ${attrs.join(" ")}>${text}</span>`);
      });
    });
    // a familiar line stands for the original line of its first original token, or the one before it
    for (let i = 0, last = 1; i < lines.length; i++) { if (origLine[i] === undefined) origLine[i] = last; last = origLine[i]; }
    const rendered = lines.map((spans, i) => {
      const at = fam ? origLine[i] : i + 1;
      const own = file.owners && file.owners[at];
      const cls = ["ln"];
      if (foreign.has(i)) cls.push("fx");
      if (own) cls.push("own-" + own.who);
      if (!fam && file.tagLines && file.tagLines.has(i + 1)) cls.push("tagline");
      if (asIs.has(i)) cls.push("asis");
      const title = asIs.has(i) ? ` title="shown as written: ${esc(asIs.get(i))}"` : own ? ` title="${esc(own.label)}"` : "";
      const lnTitle = asIs.has(i) ? title : "";
      return `<div class="${cls.join(" ")}" data-line="${at}"${lnTitle}><span class="no"${title}>${i + 1}</span><span class="tx">${spans.join("") || " "}</span></div>`;
    });
    if (fam) {
      const out = rendered.join("");
      html.set(key, out); lineCount.set(key, lines.length);
      return out;
    }
    lineHtml.set(file.path, rendered);
    // fold markers for the owner filter: one before each run of lines the filter hides
    const blank = i => !lines[i].length || lines[i].every(sp => /^<span[^>]*>\s*<\/span>$/.test(sp));
    const folds = { user: new Map(), agent: new Map() };
    for (const who of ["user", "agent"]) {
      let start = -1, count = 0;
      const flush = end => { if (start >= 0 && count > 0) folds[who].set(start, { count, end }); start = -1; count = 0; };
      for (let i = 0; i < lines.length; i++) {
        const own = file.owners && file.owners[i + 1];
        const keep = own && own.who === who;
        if (keep) { flush(i); continue; }
        if (start < 0) start = i;
        if (!blank(i)) count++;
      }
      flush(lines.length);
    }
    const other = { user: "the agent's or untagged", agent: "yours or untagged" };
    const out = rendered.map((h, i) => {
      let pre = "";
      for (const who of ["user", "agent"]) {
        const f = folds[who].get(i);
        if (f) pre += `<div class="fold fold-${who}" data-line="${i + 1}">… ${f.count} line${f.count === 1 ? "" : "s"} ${other[who]}, hidden</div>`;
      }
      return pre + h;
    }).join("");
    html.set(key, out); lineCount.set(key, lines.length);
    return out;
  }
  const lineCount = new Map();      // a rendering's key -> its line count
  const lineHtml = new Map();       // a file -> its house form's lines, for the code a preview shows

  // ---------- navigation ----------
  function fileOf(path) { return P.files.find(f => f.path === path); }

  function go(loc, push) {
    hideTip(true);
    if (push) { hist.splice(hpos + 1); hist.push(loc); hpos = hist.length - 1; }
    show(loc);
    $("back").disabled = hpos <= 0; $("fwd").disabled = hpos >= hist.length - 1;
  }
  function pairOf(path) { return PAIRS.find(p => path.startsWith(p.dir)) || null; }
  function sideOf(path, pair) { return path.startsWith(pair.original.dir) ? "original" : path.startsWith(pair.tsp.dir) ? "tsp" : null; }
  function show(loc) {
    // a file of a translation opens the pair: its original in the left group, its TSP in the main one
    const pair = pairOf(loc.file), side = pair && sideOf(loc.file, pair);
    let mainPath = loc.file, sidePath = null;
    if (side) {
      const view = pairView.get(pair.dir) || { original: pair.original.files[0], tsp: pair.tsp.files[0] };
      view[side] = loc.file;
      pairView.set(pair.dir, view);
      mainPath = view.tsp; sidePath = view.original;
    }
    const file = fileOf(mainPath);
    const onMain = loc.file === mainPath;
    const hasFlows = file.flows && file.flows.length > 0;
    if (onMain && loc.view) viewMode.set(file.path, loc.view);
    else if (onMain && loc.tok !== undefined) viewMode.set(file.path, "code");
    else if (!viewMode.has(file.path)) viewMode.set(file.path, hasFlows ? "graph" : "code");
    const graphOn = hasFlows && viewMode.get(file.path) === "graph";
    // the form: house, familiar, or both side by side (the house form in the left group, in place of an original)
    const f = file.kind === "code" && !graphOn ? form : "house";
    if (f === "side") {
      sidePath = null; activeSide = null;
      if (sideKey !== mainPath) { sideKey = mainPath; $("editor2").innerHTML = render(file, "house"); $("editor2").dataset.file = mainPath; }
    } else sideKey = null;
    if (sidePath) {
      if (!openSide.includes(sidePath)) openSide.push(sidePath);
      if (activeSide !== sidePath) { activeSide = sidePath; $("editor2").innerHTML = render(fileOf(sidePath)); $("editor2").dataset.file = sidePath; }
    } else activeSide = null;
    $("g-side").hidden = !sidePath && f !== "side";
    if (!openTabs.includes(mainPath)) openTabs.push(mainPath);
    const mainForm = f === "house" ? "house" : "familiar";
    if (active !== mainPath || activeForm !== mainForm) {
      active = mainPath; activeForm = mainForm;
      $("editor").innerHTML = render(file, mainForm); $("editor").dataset.file = mainPath;
    }
    const shown = fileOf(loc.file);
    if (side) { expanded.add(pair.dir); expanded.add(pair.original.dir); expanded.add(pair.tsp.dir); }   // both sides open in the explorer
    buildOutline(shown); buildFeatures(shown); buildTabs(); revealInTree(loc.file);
    crumbs2(pair, sidePath);
    if (f === "side") {
      $("tabs2").innerHTML = `<div class="tab active"><span>house form</span></div>`;
      $("crumbpath2").innerHTML = crumbPath(mainPath, []);
      $("pairinfo2").innerHTML = `<span title="${lineCount.get(mainPath)} lines">House · ${TSP.countStatements(file.src)} statements</span>`;
    }
    $("graph").hidden = !graphOn; $("editor").hidden = graphOn;
    if (graphOn) drawGraph(file);
    viewControls(file, hasFlows, graphOn);
    if (onMain) scrollTo($("editor"), loc); else scrollTo($("editor2"), loc);
    if (f === "side") scrollTo($("editor2"), Object.assign({}, loc, { tok: undefined }));
    crumbs(file, onMain ? loc.line : 1, pair);
    if (f !== "house") {
      const house = TSP.countStatements(file.src), fam = TSP.countStatements(TSP.familiarText(P, file).text);
      $("pairinfo").innerHTML = `<span title="${lineCount.get(mainPath + "\u0000familiar")} lines">Familiar · ${fam} statements · <b>${(fam / Math.max(house, 1)).toFixed(1)}×</b> the house form's</span>`;
    }
    history.replaceState(null, "", "#" + encodeURIComponent(loc.file));
  }
  function scrollTo(ed, loc) {
    ed.querySelectorAll(".ln.cur").forEach(e => e.classList.remove("cur"));
    const ln = ed.querySelector(`.ln[data-line="${loc.line}"]`);
    if (ln) {
      ln.classList.add("cur");
      const top = ln.offsetTop - ed.clientHeight / 3;
      ed.scrollTo({ top: Math.max(0, top), behavior: loc.smooth === false ? "auto" : "smooth" });
    }
    if (loc.tok !== undefined) {
      const el = ed.querySelector(`[data-k="${loc.tok}"]`);
      if (el) { el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); }
    }
  }
  function goDef(d, view) { go({ file: d.file, line: d.line, tok: d.tok, view: view === undefined ? undefined : view }, true); }
  const viewMode = new Map();
  let form = "house", activeForm = "house", sideKey = null;   // House | Familiar | Side by side, for every TSP file
  function viewControls(file, hasFlows, graphOn) {
    const tagsShown = !document.body.classList.contains("hide-tags");
    const forms = file.kind === "code" && !graphOn ? `<span class="seg form" title="The same code with each TSP idiom in the form a TS reader knows">${
      [["house", "House"], ["familiar", "Familiar"], ["side", "Side by side"]].map(([v, l]) => `<button data-form="${v}" class="${form === v ? "on" : ""}">${l}</button>`).join("")}</span>` : "";
    const textToggle = file.kind === "template" ? `<span class="seg" title="Highlight the template's own language (HTML, Markdown…); the TSP parts stay highlighted">Highlight template text: ${
      [["on", "on"], ["off", "off"]].map(([v, l]) => `<button data-outer="${v}" class="${(outerText ? "on" : "off") === v ? "on" : ""}">${l}</button>`).join("")}</span>` : "";
    // parameter names inline: offered where the file has any, in the code
    const inlay = !graphOn && TSP.inlayHints(P, file).size ? `<span class="seg" title="Each argument passed by position, labelled with its parameter's name">Inlay hints: ${
      [["on", "on"], ["off", "off"]].map(([v, l]) => `<button data-inlay="${v}" class="${(inlayOn ? "on" : "off") === v ? "on" : ""}">${l}</button>`).join("")}</span>` : "";
    $("viewctl").innerHTML = textToggle + inlay + (hasFlows ? `<span class="seg"><button data-v="graph" class="${graphOn ? "on" : ""}">Graph</button><button data-v="code" class="${graphOn ? "" : "on"}">Code</button></span>` : "") + forms +
      `<span class="seg own-filter" title="Teal: you decided. Orange: an agent filled it in">${[["all", "All"], ["user", "Yours"], ["agent", "Agent's"]].map(([v, l]) => `<button data-own="${v}" class="${ownFilter === v ? "on" : ""}">${v === "all" ? "" : `<span class="own-key ${v}"></span>`}${l}</button>`).join("")}</span>` +
      `<label class="tagsw"><input type="checkbox" id="showtags" ${tagsShown ? "checked" : ""}> show tags</label>`;
  }
  // inlay hints are drawn always and hidden by a class on the body, so the switch never re-renders a file
  let inlayOn = localStorage.getItem("tsp.inlay") !== "off";
  function setInlay(on) {
    inlayOn = on;
    localStorage.setItem("tsp.inlay", on ? "on" : "off");
    document.body.classList.toggle("inlay-off", !on);
    document.querySelectorAll("#viewctl [data-inlay]").forEach(b => b.classList.toggle("on", (b.dataset.inlay === "on") === on));
  }
  document.body.classList.toggle("inlay-off", !inlayOn);
  let ownFilter = "all";
  function setOwnFilter(v) {
    ownFilter = v;
    document.body.classList.toggle("filter-user", v === "user");
    document.body.classList.toggle("filter-agent", v === "agent");
    document.querySelectorAll("#viewctl [data-own]").forEach(b => b.classList.toggle("on", b.dataset.own === v));
  }
  $("viewctl").addEventListener("click", e => {
    if (e.target.dataset && e.target.dataset.own) { setOwnFilter(e.target.dataset.own); return; }
    if (e.target.dataset && e.target.dataset.inlay) { setInlay(e.target.dataset.inlay === "on"); return; }
    if (e.target.dataset && e.target.dataset.outer) {
      outerText = e.target.dataset.outer === "on";
      localStorage.setItem("tsp.templateText", outerText ? "on" : "off");
      go({ file: active, line: 1, view: "code" }, true);
      return;
    }
    if (e.target.dataset && e.target.dataset.form) { form = e.target.dataset.form; go({ file: active, line: 1, view: "code" }, true); return; }
    const v = e.target.dataset && e.target.dataset.v;
    if (v) go({ file: active, line: 1, view: v }, true);
  });
  $("viewctl").addEventListener("change", e => {
    if (e.target.id === "showtags") document.body.classList.toggle("hide-tags", !e.target.checked);
  });

  // ---------- graph view ----------
  // A flow is drawn by nav.js (layoutFlow): data runs left to right, the inputs are one card, a card's sockets are
  // where its edges join, and a stage that is itself a flow can be drawn in place, one position to its right.
  // The same drawing serves the Graph view, a preview and a pinned card: `surface` keeps their open stages apart.
  const NAV = TSPNav;
  const openSubs = new Set();      // "surface|stage key": the stages whose flow is drawn in place
  let charW = 0;
  function monoWidth() {
    if (charW) return charW;
    const probe = document.createElement("span");
    probe.className = "gmeasure"; probe.textContent = "0".repeat(50);
    document.body.appendChild(probe); charW = probe.getBoundingClientRect().width / 50 || NAV.METRICS.cw; probe.remove();
    return charW;
  }
  function flowOf(d) { const f = d && fileOf(d.file); return f && f.flows ? f.flows.find(fl => fl.def === d || (fl.name === d.name && fl.line === d.line)) || null : null; }
  function stageInfo(flow, st) {
    const t = st.tok === null || st.tok === undefined ? null : fileOf(flow.def.file).toks[st.tok];
    if (!t || t.ref === undefined) return {};
    const d = P.defs[t.ref];
    return { def: d.id, flow: flowOf(d), level: levelOf(d.file), hole: !!holeOf(d), code: ["function", "method"].includes(d.kind) };
  }
  // a function whose whole body is a typed hole: {note}, or null. Its preview is its note and the type it needs
  function holeOf(d) {
    const f = fileOf(d.file);
    if (!f || f.kind !== "code" || !["function", "method"].includes(d.kind)) return null;
    const c = (f.containers || []).find(x => x.def === d);
    if (!c || c.close - c.open < 2) return null;
    const S = n => f.toks[f.sig[n]];
    if (S(c.open + 1).t !== "hole") return null;
    for (let n = c.open + 2; n < c.close; n++) if (S(n).v === ";" || S(n).t === "kw") return null;
    const note = S(c.open + 2) && S(c.open + 2).t === "str" ? S(c.open + 2).v.slice(1, -1) : "";
    return { note };
  }
  // a stage's mark: a flow, code or a hole, so the reader knows what hover will show before the pointer gets there
  const GLYPH = {
    flow: `<span class="gk flow" title="a flow: hover shows its graph"><svg viewBox="0 0 10 10" width="9" height="9"><path d="M5,0.8 L9.2,5 L5,9.2 L0.8,5 z"/></svg></span>`,
    code: `<span class="gk code" title="a function: hover shows its code">{ }</span>`,
    hole: `<span class="gk hole" title="a hole: hover shows its note and the type it needs">???</span>`,
  };
  // a stage's text, its name a link to what it names
  function stageText(row) {
    const toks = TSP.tokenize(row.text, "code", "");
    const parts = row.name ? row.name.split(".") : [];
    let at = -1;
    if (parts.length && row.def !== undefined) {
      for (let i = row.via ? 1 : 0; i < toks.length; i++) if (toks[i].t === "id" && toks[i].v === parts[0]) { at = i; break; }
    }
    const span = t => { const c = { kw: "k", str: "s", num: "n", com: "c", attr: "at", op: "o", punc: "p", hole: "hole" }[t.t] || ""; return c ? `<span class="${c}">${esc(t.v)}</span>` : esc(t.v); };
    if (at < 0) return toks.map(span).join("");
    const end = at + parts.length * 2 - 1;
    return toks.slice(0, at).map(span).join("") + `<span class="gstage link${row.isFlow ? " isflow" : ""}"${sym(row.def)}>${esc(toks.slice(at, end).map(t => t.v).join(""))}</span>` + toks.slice(end).map(span).join("");
  }
  const TRI = open => `<svg viewBox="0 0 10 10" width="8" height="8"><path d="${open ? "M1,3 L9,3 L5,8 z" : "M3,1 L8,5 L3,9 z"}" fill="currentColor"/></svg>`;   // a toggle's triangle
  const sym = id => (id === undefined || id === null ? "" : ` data-sym="${id}"`);
  function flowHtml(flow, surface) {
    const key = String(flow.def.id);
    const model = NAV.flowModel(flow, { stage: stageInfo, open: k => openSubs.has(surface + "|" + k) }, key);
    const L = NAV.layoutFlow(model, { cw: monoWidth() });
    const px = v => Math.round(v * 10) / 10;
    const box = b => `left:${px(b.x)}px;top:${px(b.y)}px;width:${px(b.w)}px;height:${px(b.h)}px`;
    const long = r => r.text.length + (r.kind === "stage" ? 3 : 0) > NAV.METRICS.maxChars;
    // an arm's edges say which arm they are on hover; a stub ends in a cross: nothing takes what the filter drops
    const edges = L.edges.map(e => `<path class="edge ${e.kind}"${e.kind === "arm" ? ` data-arm="${esc(e.name)}"` : ""} d="${NAV.edgePath(e.pts)}">${e.kind === "arm" ? `<title>${esc(e.name)}</title>` : ""}</path>` +
      (e.kind === "stub" ? (([x, y]) => `<path class="edge drop" d="M${px(x + 1)},${px(y - 4)} l7,7 m0,-7 l-7,7"><title>dropped: nothing takes these</title></path>`)(e.pts[e.pts.length - 1]) : "")).join("");
    const frames = L.frames.map(f => `<div class="gframe" style="${box(f)}"><div class="gf-head"><button class="gexp" data-exp="${esc(f.key)}" title="Fold this flow back into its stage">${TRI(true)}</button><span class="k">flow</span> <span class="fn link"${sym(f.def)}>${esc(f.name)}</span></div></div>`).join("");
    const marks = r => (r.glyph ? GLYPH[r.glyph] : "") + (r.level !== null && r.level !== undefined ? `<span class="lvl l${r.level}">L${r.level}</span>` : "");
    // an arm's label: then and else as keywords, a type as a type, a pattern highlighted as code
    const armLabel = (r, file) => (r.branch === "if" ? `<span class="k">${esc(r.text)}</span>` : highlightSnippet(r.text, file));
    const cards = L.cards.map(c => {
      const own = c.kind !== "inputs" && c.kind !== "chip" && c.line && fileOf(c.file).owners && fileOf(c.file).owners[c.line];
      if (c.kind === "chip") {
        const tip = c.text.length > NAV.METRICS.maxChars ? ` title="${esc(c.text)}"` : "";
        return `<div class="gnode chip" style="${box(c)}"${c.label ? ` data-arm="${esc(c.label)}"` : ""}><div class="gn-row"${tip}><span class="gtext">${stageText(c)}</span>${marks(c)}</div></div>`;
      }
      let h = `<div class="gnode ${c.kind}${c.output ? " output" : ""}${own ? " own-" + own.who : ""}" style="${box(c)}">`;
      if (c.kind === "node") h += `<div class="gn-head"><span class="gname${c.output ? " out" : ""}" data-line="${c.line}" data-file="${esc(c.file)}" title="Its line in the code">${c.output ? "output" : esc(c.name)}</span></div>`;
      for (const r of c.rows) {
        const tip = long(r) ? ` title="${esc(r.text)}"` : "";
        if (r.kind === "input") h += `<div class="gn-row"${tip}><span class="gtext"><span class="gin${r.def === undefined ? "" : " link"}"${sym(r.def)}>${esc(r.text)}</span>${r.type ? `<span class="p">: </span><span class="ty${r.inferred ? " inferred" : ""}"${r.inferred ? ` title="inferred from the switch on ${esc(r.text)}"` : ""}>${esc(r.type)}</span>` : ""}</span></div>`;
        else if (r.kind === "src") h += `<div class="gn-row"${tip}><span class="gtext">${highlightSnippet(r.text, fileOf(c.file))}</span></div>`;
        else if (r.kind === "arm") h += `<div class="gn-row garm"${tip}><span class="gtext">${armLabel(r, fileOf(c.file))}</span></div>`;
        else if (r.kind === "rest") h += `<div class="gn-row grest"><span class="gtext">rest</span></div>`;
        else h += `<div class="gn-row${r.kind === "branch" ? " gbranch" : ""}"${tip}><span class="gtext"><span class="o">|&gt;</span> ${stageText(r)}</span>` + marks(r) +
          (r.key ? `<button class="gexp" data-exp="${esc(r.key)}" title="${r.open ? "Fold this flow back into its stage" : "Draw this flow here, one position to the right"}">${TRI(r.open)}</button>` : "") + `</div>`;
      }
      return h + `</div>`;
    }).join("");
    const socks = L.sockets.map(k => `<i class="gsock ${k.side}${k.diamond ? " diamond" : ""}" style="left:${px(k.x)}px;top:${px(k.y)}px"></i>`).join("");
    return `<div class="gbox" style="width:${Math.ceil(L.w)}px;height:${Math.ceil(L.h)}px"><svg class="gedges" width="${Math.ceil(L.w)}" height="${Math.ceil(L.h)}">${edges}</svg>${frames}${cards}${socks}</div>`;
  }
  // where a flow's drawing lives: opening or folding a stage redraws it in place
  const drawn = new Map();         // a drawn flow's id -> the flow: a declared one's def id, an inline one's place
  function flowHost(flow, surface) {
    drawn.set(String(flow.def.id), flow);
    return `<div class="ghost" data-flow="${esc(String(flow.def.id))}" data-surface="${surface}">${flowHtml(flow, surface)}</div>`;
  }
  function drawGraph(file) {
    $("graph").innerHTML = `<div class="gcanvas">${file.flows.map(fl =>
      `<div class="gflow"><div class="gtitle"><span class="k">flow</span> <span class="fn">${esc(fl.name)}</span> <a class="gcode" data-line="${fl.line}" data-file="${esc(file.path)}">code ›</a></div>` +
      (fl.doc ? `<div class="gdoc">${esc(fl.doc)}</div>` : "") + flowHost(fl, "main") + `</div>`).join("")}</div>`;
  }
  // a graph is a canvas wherever it is drawn: bigger than its pane, it scrolls both ways, and a drag of its background
  // pans it. The Graph view's pane, a pinned card's panel and a preview's drawing each scroll on their own
  (function () {
    let drag = null;
    document.addEventListener("mousedown", e => {
      if (e.button !== 0 || e.target.closest("[data-sym],[data-line],[data-exp],a,button,.pin-head")) return;
      const g = e.target.closest("#graph, .pin-panel, .tip .ghost");
      if (!g || (g.id !== "graph" && !e.target.closest(".ghost"))) return;   // in a card: only over its drawing
      drag = { g, x: e.clientX, y: e.clientY, l: g.scrollLeft, t: g.scrollTop }; g.classList.add("panning");
      e.preventDefault();
    });
    addEventListener("mousemove", e => {
      if (!drag) return;
      drag.g.scrollLeft = drag.l - (e.clientX - drag.x); drag.g.scrollTop = drag.t - (e.clientY - drag.y); e.preventDefault();
    });
    addEventListener("mouseup", () => { if (drag) { drag.g.classList.remove("panning"); drag = null; } });
  })();
  // in any drawing: a stage's toggle draws its flow in place or folds it back; a node's name goes to its line
  document.addEventListener("click", e => {
    const ex = e.target.closest(".ghost [data-exp]");
    if (ex) {
      const host = ex.closest(".ghost"), k = host.dataset.surface + "|" + ex.dataset.exp;
      if (openSubs.has(k)) openSubs.delete(k); else openSubs.add(k);
      host.innerHTML = flowHtml(drawn.get(host.dataset.flow), host.dataset.surface);
      hideTip(true);
      if (host.closest("#pin")) pinResize();
      return;
    }
    const ln = e.target.closest(".graph [data-line], .ghost [data-line]");
    if (ln) { hideTip(true); go({ file: ln.dataset.file || active, line: +ln.dataset.line, view: "code" }, true); }
  });
  // Levels (docs/spec.md, Levels): build.py works them out per file, by the nearest level root (a folder holding a file
  // of its own name, `orders/orders.tsp`, and the source folder of a one-project build), and the manifest carries them.
  let LEVELS = {};
  function levelOf(path) {
    return Object.prototype.hasOwnProperty.call(LEVELS, path) ? LEVELS[path] : null;
  }
  $("back").onclick = () => { if (hpos > 0) { hpos--; go(hist[hpos], false); } };
  $("fwd").onclick = () => { if (hpos < hist.length - 1) { hpos++; go(hist[hpos], false); } };

  // ---------- the explorer, as VS Code's ----------
  const ICON = { tsp: "TS", tspx: "TX", feature: "FE", cs: "C#", php: "php", py: "py", ts: "TS", tsx: "TSX", js: "JS", jsx: "JSX", mjs: "JS",
    cpp: "C++", cc: "C++", h: "h", hpp: "h", c: "C", go: "go", rs: "rs", json: "{}", md: "M↓", glsl: "gl", vert: "gl", frag: "gl", wgsl: "gl",
    sql: "sql", html: "<>", css: "#", sh: "$" };
  function icon(name) {
    const ext = (/\.([A-Za-z0-9]+)$/.exec(name) || [])[1] || "";
    const e = ext.toLowerCase();
    const label = e === "tsp" ? "◆" : e === "tspx" ? "◇" : ICON[e] || "·";
    return `<span class="icon ${ICON[e] ? e : "other"}">${esc(label)}</span>`;
  }
  // the tree: folders and files from the manifest's paths, a folder holding one folder and no files shown as one row
  let TREE = null;
  const expanded = new Set();
  let rows = [], focusIdx = 0;
  function buildTree() {
    const root = { name: "", path: SRC, dirs: new Map(), files: [] };
    for (const p of FILES) {
      const parts = disp(p).split("/");
      let node = root;
      for (const part of parts.slice(0, -1)) {
        if (!node.dirs.has(part)) node.dirs.set(part, { name: part, path: node.path + part + "/", dirs: new Map(), files: [] });
        node = node.dirs.get(part);
      }
      node.files.push(p);
    }
    TREE = root;
    renderTree();
  }
  // Expand all / collapse all: every folder in the tree
  function allDirs(node, out = []) { for (const d of node.dirs.values()) { out.push(d.path); allDirs(d, out); } return out; }
  function syncExpandAll() {
    const b = $("expandall"); if (!b || !TREE) return;
    const all = allDirs(TREE), open = all.length && all.every(p => expanded.has(p));
    b.textContent = open ? "\u2212" : "+"; b.title = open ? "Collapse all folders" : "Expand all folders";
  }
  $("expandall").addEventListener("click", e => {
    e.stopPropagation(); if (!TREE) return;
    const all = allDirs(TREE);
    if (all.every(p => expanded.has(p))) all.forEach(p => expanded.delete(p)); else all.forEach(p => expanded.add(p));
    renderTree();
  });
  function visibleRows() {
    const out = [];
    const walk = (node, depth) => {
      for (const d of node.dirs.values()) {
        let names = [d.name], n = d;   // compact folders: a chain of single folders is one row
        while (!n.files.length && n.dirs.size === 1 && !PAIRS.some(pr => pr.dir === n.path)) {
          const only = [...n.dirs.values()][0];
          if (PAIRS.some(pr => pr.original.dir === only.path || pr.tsp.dir === only.path)) break;
          names.push(only.name); n = only;
        }
        out.push({ kind: "dir", node: n, names, depth });
        if (expanded.has(n.path)) walk(n, depth + 1);
      }
      for (const f of node.files) out.push({ kind: "file", path: f, depth });
    };
    walk(TREE, 0);
    return out;
  }
  function renderTree() {
    rows = visibleRows();
    syncExpandAll();
    const IND = 12;
    $("tree").innerHTML = rows.map((r, i) => {
      const guides = Array.from({ length: r.depth }, (_, g) => `<span class="guide" style="left:${8 + g * IND + 7}px"></span>`).join("");
      const pad = `padding-left:${8 + r.depth * IND}px`;
      if (r.kind === "dir") {
        const pair = PAIRS.find(p => p.dir === r.node.path);
        const meta = pair ? `<span class="meta" title="${esc(pair.original.language)} ${pair.original.statements} statements (${pair.original.lines} lines), TSP ${pair.tsp.statements} (${pair.tsp.lines} lines)">${pair.ratio.toFixed(1)}×</span>` : "";
        return `<div class="row dir${expanded.has(r.node.path) ? " open" : ""}${pair ? " pair" : ""}${i === focusIdx ? " focus" : ""}" data-i="${i}" role="treeitem" style="${pad}">${guides}<span class="chev"></span><span class="name">${r.names.map(esc).join('<span class="sep">/</span>')}</span>${meta}</div>`;
      }
      const name = r.path.split("/").pop();
      const lv = levelOf(r.path);
      const f = fileOf(r.path);
      const nu = f && f.owners ? f.owners.filter(o => o && o.who === "user").length : 0;
      const na = f && f.owners ? f.owners.filter(o => o && o.who === "agent").length : 0;
      const on = r.path === active || r.path === activeSide;
      return `<div class="row file${on ? " active" : ""}${nu ? " has-user" : ""}${na ? " has-agent" : ""}${i === focusIdx ? " focus" : ""}" data-i="${i}" role="treeitem" title="${esc(disp(r.path))}" style="${pad}">${guides}<span class="chev-space"></span>${icon(name)}<span class="name">${esc(name)}</span>${lv !== null ? `<span class="lvl l${lv}">L${lv}</span>` : ""}</div>`;
    }).join("");
  }
  // reveal a file: open the folders above it and focus its row
  function revealInTree(path) {
    let dir = SRC;
    for (const part of disp(path).split("/").slice(0, -1)) { dir += part + "/"; expanded.add(dir); }
    rows = visibleRows();
    const i = rows.findIndex(r => r.kind === "file" && r.path === path);
    if (i >= 0) focusIdx = i;
    renderTree();
    const el = $("tree").querySelector(`[data-i="${focusIdx}"]`);
    if (el) el.scrollIntoView({ block: "nearest" });
  }
  function activate(i, fromKey) {
    const r = rows[i]; if (!r) return;
    focusIdx = i;
    if (r.kind === "file") { go({ file: r.path, line: 1 }, true); return; }
    const pair = PAIRS.find(p => p.dir === r.node.path);
    if (expanded.has(r.node.path)) expanded.delete(r.node.path); else expanded.add(r.node.path);
    if (pair && expanded.has(r.node.path) && !fromKey) { go({ file: (pairView.get(pair.dir) || {}).tsp || pair.tsp.files[0], line: 1 }, true); return; }
    renderTree();
  }
  $("tree").addEventListener("click", e => { const r = e.target.closest(".row"); if (r) { $("tree").focus(); activate(+r.dataset.i); } });
  $("tree").addEventListener("keydown", e => {
    const r = rows[focusIdx]; if (!r) return;
    const move = i => { focusIdx = Math.max(0, Math.min(rows.length - 1, i)); renderTree(); const el = $("tree").querySelector(`[data-i="${focusIdx}"]`); if (el) el.scrollIntoView({ block: "nearest" }); };
    if (e.key === "ArrowDown") move(focusIdx + 1);
    else if (e.key === "ArrowUp") move(focusIdx - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(rows.length - 1);
    else if (e.key === "ArrowRight") {
      if (r.kind === "dir" && !expanded.has(r.node.path)) { expanded.add(r.node.path); move(focusIdx); }
      else if (r.kind === "dir") move(focusIdx + 1);
    } else if (e.key === "ArrowLeft") {
      if (r.kind === "dir" && expanded.has(r.node.path)) { expanded.delete(r.node.path); move(focusIdx); }
      else { let j = focusIdx - 1; while (j >= 0 && !(rows[j].kind === "dir" && rows[j].depth < r.depth)) j--; if (j >= 0) move(j); }
    } else if (e.key === "Enter" || e.key === " ") {
      if (r.kind === "dir" && PAIRS.some(p => p.dir === r.node.path)) { const pr = PAIRS.find(p => p.dir === r.node.path); expanded.add(r.node.path); go({ file: pr.tsp.files[0], line: 1 }, true); }
      else activate(focusIdx, true);
    } else return;
    e.preventDefault();
  });
  document.querySelectorAll(".pane-head").forEach(h => h.addEventListener("click", () => h.parentElement.classList.toggle("open")));

  // ---------- tabs and breadcrumbs ----------
  function tabHtml(p, on, lines) {
    return `<div class="tab${on ? " active" : ""}" data-p="${esc(p)}" title="${esc(disp(p))}">${icon(p)}<span>${esc(p.split("/").pop())}</span>${lines ? `<span class="lines">${lines}</span>` : ""}<span class="x" data-x="${esc(p)}">×</span></div>`;
  }
  function buildTabs() {
    const pair = activeSide && pairOf(activeSide);
    $("tabs").innerHTML = openTabs.map(p => tabHtml(p, p === active)).join("");
    $("tabs2").innerHTML = pair ? openSide.filter(p => p.startsWith(pair.original.dir)).map(p => tabHtml(p, p === activeSide)).join("") : "";
    const at = $("tabs").querySelector(".tab.active"); if (at) at.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function closeTab(list, x, current) {
    const i = list.indexOf(x); list.splice(i, 1);
    if (x !== current) { buildTabs(); return; }
    const next = list[Math.max(0, i - 1)];
    if (next) go({ file: next, line: 1 }, true);
    else if (list === openSide) { const pr = pairOf(x); $("g-side").hidden = true; activeSide = null; buildTabs(); if (pr) pairView.delete(pr.dir); }
    else { active = null; $("editor").innerHTML = ""; buildTabs(); }
  }
  $("tabs").onclick = e => {
    if (e.target.dataset.x) { closeTab(openTabs, e.target.dataset.x, active); return; }
    const t = e.target.closest(".tab"); if (t) go({ file: t.dataset.p, line: 1 }, true);
  };
  $("tabs2").onclick = e => {
    if (e.target.dataset.x) { closeTab(openSide, e.target.dataset.x, activeSide); return; }
    const t = e.target.closest(".tab"); if (t) go({ file: t.dataset.p, line: 1 }, true);
  };
  function crumbPath(path, symbols) {
    const parts = disp(path).split("/");
    const segs = parts.map((x, i) => `<span class="seg-c">${i === parts.length - 1 ? icon(x) : ""}${esc(x)}</span>`);
    return [...segs, ...symbols.map(x => `<span class="seg-c">${esc(x)}</span>`)].join('<span class="csep">›</span>');
  }
  function crumbs(file, line, pair) {
    const within = (file.containers || []).filter(c => {
      const a = file.toks[file.sig[c.open]], b = file.toks[file.sig[Math.min(c.close, file.sig.length - 1)]];
      return a && b && a.line <= line && line <= b.line;
    }).sort((a, b) => a.open - b.open).map(c => c.name);
    $("crumbpath").innerHTML = crumbPath(file.path, within);
    $("pairinfo").innerHTML = pair && activeSide ? `<span title="${pair.tsp.lines} lines">TSP · ${pair.tsp.statements} statements · <b>${pair.ratio.toFixed(1)}×</b> fewer</span>` : "";
  }
  function crumbs2(pair, sidePath) {
    $("crumbpath2").innerHTML = sidePath ? crumbPath(sidePath, []) : "";
    $("pairinfo2").innerHTML = pair && sidePath ? `<span title="${pair.original.lines} lines">${esc(pair.original.language)} · ${pair.original.statements} statements</span>` : "";
  }
  function buildOutline(file) {
    const items = P.defs.filter(d => d.file === file.path && OUTLINE_KINDS.has(d.kind));
    $("outline").innerHTML = items.map(d => {
      const [b, c] = KIND_BADGE[d.kind];
      const depth = d.owner ? 1 : 0;
      return `<div class="item" data-d="${d.id}" style="padding-left:${12 + depth * 14}px"><span class="kind ${c}">${b}</span>${esc(d.name)}</div>`;
    }).join("") || '<div class="empty">Nothing declared here.</div>';
  }
  $("outline").onclick = e => { const it = e.target.closest(".item"); if (it) { const d = P.defs[+it.dataset.d]; goDef(d); showRefs(d); } };

  const featCursor = new Map();
  function buildFeatures(file) {
    const found = new Map();
    file.toks.forEach((t, k) => { const fk = featureKey(t); if (fk) { if (!found.has(fk)) found.set(fk, []); found.get(fk).push(k); } });
    $("features").innerHTML = [...found.entries()].map(([fk, ks]) =>
      `<div class="item" data-f="${esc(fk)}" title="${esc(P.FEATURES[fk][1])}">${esc(fk)}<span class="src">${esc(P.FEATURES[fk][0])}</span><span class="cnt">${ks.length}</span></div>`).join("") ||
      '<div class="empty">None.</div>';
    $("features").onclick = e => {
      const it = e.target.closest(".item"); if (!it) return;
      const ks = found.get(it.dataset.f); const i = ((featCursor.get(it.dataset.f) ?? -1) + 1) % ks.length; featCursor.set(it.dataset.f, i);
      const t = file.toks[ks[i]]; go({ file: file.path, line: t.line, tok: ks[i] }, true);
    };
  }

  function lineText(file, line) { return file.src.split("\n")[line - 1] || ""; }
  function showRefs(d) {
    const refs = d.refs.slice().sort((a, b) => (a.file === d.file ? -1 : 0) - (b.file === d.file ? -1 : 0) || a.file.localeCompare(b.file) || a.line - b.line);
    const uses = refs.filter(r => !r.decl).length;
    $("refs-title").textContent = `References to ${d.name} · ${uses} use${uses === 1 ? "" : "s"} · ${d.kind}${d.owner ? " of " + d.owner : ""}`;
    let out = ""; let last = null;
    for (const r of refs) {
      if (r.file !== last) { out += `<div class="file">${esc(disp(r.file))}</div>`; last = r.file; }
      out += `<div class="hit${r.decl ? " decl" : ""}" data-f="${esc(r.file)}" data-l="${r.line}" data-k="${r.tok}"><span class="lnum">${r.line}</span>${esc(lineText(fileOf(r.file), r.line).trim())}</div>`;
    }
    $("refs").innerHTML = out || '<div class="empty">No references.</div>';
    // highlight uses in the open file
    document.querySelectorAll(".editor .hl").forEach(e => e.classList.remove("hl"));
    document.querySelectorAll(`.editor [data-d="${d.id}"]`).forEach(e => e.classList.add("hl"));
  }
  $("refs").onclick = e => { const h = e.target.closest(".hit"); if (h) go({ file: h.dataset.f, line: +h.dataset.l, tok: +h.dataset.k }, true); };

  // ---------- editor interaction ----------
  const fileAt = el => fileOf(el.closest(".editor").dataset.file);   // the file of the editor an element is in
  for (const ed of [$("editor"), $("editor2")]) ed.addEventListener("click", e => {
    const fold = e.target.closest(".fold");
    if (fold) { setOwnFilter("all"); go({ file: fileAt(fold).path, line: +fold.dataset.line, view: "code" }, true); }
  });

  function signature(d) {
    const file = fileOf(d.file);
    const lines = file.src.split("\n");
    let text = lines[d.line - 1].trim();
    const body = (file.containers || []).find(c => c.def === d);
    const open = body && file.toks[file.sig[body.open]];
    if (open && file.kind === "code" && ["function", "flow"].includes(d.kind)) {
      // up to the body's own `{` or `=>`: a `=>` in a parameter's type (`by: (item: T) => K`) is not the body
      const from = lines.slice(0, d.line - 1).reduce((a, l) => a + l.length + 1, 0);
      text = file.src.slice(from, open.s).split("\n").map(l => l.trim()).join("\n").replace(/\s+$/, "");
    } else if (["function", "method", "record", "struct", "class", "enum", "trait", "interface", "module", "sequence", "template", "flow"].includes(d.kind) && fileOf(d.file).kind === "code") {
      // up to the body
      let i = d.line - 1; text = "";
      while (i < lines.length) {
        const l = lines[i].trim();
        const stop = l.search(/\{\s*$|=>|<\?(?!=)/);
        if (stop >= 0 && !(d.kind === "record" && l.endsWith("("))) { text += (text ? "\n" : "") + l.slice(0, stop).replace(/\s+$/, ""); break; }
        text += (text ? "\n" : "") + l; i++;
        if (i - d.line > 10) break;
      }
      text = text.replace(/\s*\{$/, "");
    }
    text = text.replace(/\s*\/\*(?:(?!\*\/)[\s\S])*\*\/\s*$/, "");
    if (file.kind === "source" || d.kind === "param") text = text.replace(/\s*(\{|:)\s*$/, "");   // a parameter's line is its function's: without the body's brace
    // hover shows a declaration's parameters or fields one per line, however the source wrote them
    else if (["function", "method", "record", "struct", "class", "flow", "template"].includes(d.kind)) text = TSP.signatureLines(text);
    return text;
  }
  function highlightSnippet(text, file) {
    const source = file && file.kind === "source";
    return TSP.tokenize(text, source ? "source" : "code", source ? file.lang : "").map(t => {
      let c = { kw: "k", str: "s", num: "n", com: "c", attr: "at", op: "o", punc: "p", hole: "hole", tag: "tag" }[t.t] || "";
      if (t.t === "id") c = P.BUILTIN_TYPES.has(t.v) || /^[A-Z]/.test(t.v) ? "ty" : "";
      return `<span class="${c}">${esc(t.v)}</span>`;
    }).join("");
  }
  // a declaration's signature (its @wrap lines first), its doc comment and what wraps it from outside (@around)
  function defBody(d) {
    const wraps = (d.wraps || []).join("\n");
    // a flow's input with no type: the union its switch accepts (docs/spec.md, Branches, filters and sources)
    const fl = d.kind === "flow" ? flowOf(d) : null;
    const inferred = d.inferredType ? [d] : fl ? fl.params.map(x => x.def).filter(p => p.inferredType) : [];
    return `<div class="sig">${highlightSnippet((wraps ? wraps + "\n" : "") + signature(d), fileOf(d.file))}</div>` +
      inferred.map(p => `<div class="from">${esc(p.name)}: ${esc(p.inferredType)}, inferred from its switch</div>`).join("") +
      (d.doc ? `<div class="doc">${esc(d.doc)}</div>` : "") +
      (d.wrappedBy || []).map(w => `<div class="from">wrapped by: ${esc(w.name)} (${esc(disp(w.file))}:${w.line})</div>`).join("");
  }
  // a call the scanner can't pin to one overload: every overload, the likeliest first
  function overloadList(t) {
    const all = t.overloads.map(id => P.defs[id]);
    const head = t.overloadFits === 0 ? `No overload of ${all[0].name} fits these arguments as far as the browser can tell. All ${all.length}:`
      : `${all.length} overloads of ${all[0].name}; the browser can't tell which this call picks. The likeliest first:`;
    return `<div class="feat-title">${esc(head)}</div>` + all.map((d, i) =>
      `<div class="overload">${defBody(d)}<div class="meta">${i === 0 && t.overloadFits ? "likeliest · " : ""}${esc(disp(d.file))}:${d.line}${i === 0 ? " · click to go to it" : ""}</div></div>`).join("");
  }
  // the other renderings of a construct (TSP.viewsAt): a pipe as nested calls and its stages, a deep nesting as a pipe,
  // an enum-keyed object as a table, a @packed struct's bits, a per-component tuple expression written out, the command
  // line a @main implies
  function viewsHtml(views, file) {
    return views.map(v => {
      const head = `<div class="from vtitle">${esc(v.title)}</div>`;
      if (v.kind === "note") return `<div class="from vtitle${v.warn ? " warn" : ""}">${esc(v.title)}</div><div class="doc">${esc(v.text)}</div>`;
      if (v.kind === "nested" || v.kind === "pipe" || v.kind === "components") return head + `<div class="sig">${highlightSnippet(v.text, file)}</div>`;
      if (v.kind === "graph") {
        // a stage is a node, or a fan-out: its branches stacked, each a row of nodes, joined by the next stage
        const node = x => `<span class="vnode">${highlightSnippet(x, file)}</span>`;
        const stage = x => (x.branches ? `<span class="vfan">${x.branches.map(br =>
          `<span class="vbranch">${br.name ? `<i>${esc(br.name)}</i>` : ""}${br.stages.map(node).join('<span class="varrow">→</span>')}</span>`).join("")}</span>` : node(x));
        return head + `<div class="vgraph">${v.stages.map(stage).join('<span class="varrow">→</span>')}</div>`;
      }
      if (v.kind === "flow") return head + flowHost(v.flow, "tip");   // an inline flow: the Graph view's drawing
      if (v.kind === "table") return head + `<table class="vtable"><tr>${v.head.map(h => `<th>${esc(h)}</th>`).join("")}</tr>${
        v.rows.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${highlightSnippet(b, file)}</td></tr>`).join("")}</table>`;
      if (v.kind === "command") {
        // the usage line, the doc comment and a row per argument; then each subcommand the same way
        const one = c => `<div class="sig">${esc(c.usage)}</div>` + (c.about ? `<div class="doc">${esc(c.about)}</div>` : "") +
          `<table class="vtable"><tr>${v.head.map(h => `<th>${esc(h)}</th>`).join("")}</tr>${
          c.rows.map(([a, t, d, h]) => `<tr><td>${esc(a)}</td><td>${t ? highlightSnippet(t, file) : ""}</td><td>${d ? highlightSnippet(d, file) : ""}</td><td>${esc(h)}</td></tr>`).join("")}</table>`;
        return head + one(v) + v.subcommands.map(one).join("");
      }
      if (v.kind === "bits") {
        const span = f => (f.at === null || f.bits === null ? "?" : f.bits === 1 ? `${f.at}` : `${f.at}–${f.at + f.bits - 1}`);
        return head + `<div class="vbits">${v.fields.map(f => `<span style="flex-grow:${f.bits || 1}" title="${esc(f.type)}">${esc(f.name)}<i>${span(f)}</i></span>`).join("")}</div>` +
          `<table class="vtable"><tr><th>bits</th><th>field</th><th>type</th></tr>${v.fields.map(f => `<tr><td>${span(f)}</td><td>${esc(f.name)}</td><td>${highlightSnippet(f.type, file)}</td></tr>`).join("")}</table>` +
          `<div class="meta">${v.total === null ? "a field's size is unknown to the browser" : `${v.total} bits, ${Math.ceil(v.total / 8)} byte${Math.ceil(v.total / 8) === 1 ? "" : "s"}`}</div>`;
      }
      return "";
    }).join("");
  }
  // ---------- previews ----------
  // A name's preview is its definition: a flow as its graph, anything else with a body as its code, the rest as its
  // signature. Hovering shows it; a click keeps it as the pinned card.
  // the lines a definition takes: its own, or its owner's with its line marked (a field, a parameter, a flow's node)
  function defRange(d) {
    const file = fileOf(d.file);
    const lineOf = n => file.toks[file.sig[Math.max(0, Math.min(n, file.sig.length - 1))]].line;
    const own = (file.containers || []).find(c => c.def === d);
    const n = file.sig.indexOf(d.tok);
    if (file.kind === "code" && n >= 0 && (own || !["field", "param", "member", "node", "binding", "let", "var"].includes(d.kind))) {
      // to the end of the statement: its body's `}`, or the `;` after an expression
      let q = n, expr = false, end = d.line;
      for (; q < file.sig.length; q++) {
        const x = file.toks[file.sig[q]];
        if (x.t === "punc" && "([{".includes(x.v) && file.match.has(q)) {
          const brace = x.v === "{";
          q = file.match.get(q); end = lineOf(q);
          if (brace && !expr) break;
          continue;
        }
        if (x.t === "tag") { end = x.line + x.v.split("\n").length - 1; if (x.v.startsWith("?>")) break; continue; }
        end = x.line;
        if (x.v === "=" || x.v === "=>") expr = true;
        if (x.v === ";" || (x.t === "punc" && ")]}".includes(x.v))) { if (x.v !== ";") end = lineOf(q - 1); break; }
      }
      return { file, from: d.line, to: Math.max(d.line, end), mark: null };
    }
    const around = (file.containers || []).filter(c => c.open < n && n < c.close).sort((a, b) => b.open - a.open)[0];
    if (around && around.def && around.def !== d) {
      const r = defRange(around.def);
      if (r.to - r.from <= 60 && r.from <= d.line && d.line <= r.to) return { file, from: r.from, to: r.to, mark: d.line };
    }
    return { file, from: d.line, to: d.line, mark: null };
  }
  function codeBlock(d) {
    const r = defRange(d);
    if (!lineHtml.has(r.file.path)) render(r.file, "house");
    const lines = (lineHtml.get(r.file.path) || []).slice(r.from - 1, r.to);
    if (r.mark !== null && lines[r.mark - r.from]) lines[r.mark - r.from] = lines[r.mark - r.from].replace('class="ln', 'class="ln cur');
    return `<div class="editor pc-code" data-file="${esc(r.file.path)}">${lines.join("")}</div>`;
  }
  // a function's code is its implementation, however short; anything else shows as code when it runs over a line
  const showsCode = d => { if (fileOf(d.file).kind !== "code") return false; const r = defRange(d); return r.to > r.from || r.mark !== null || ["function", "method", "sequence", "template"].includes(d.kind); };
  // what a preview shows of a definition
  function previewBody(d, surface) {
    const fl = flowOf(d);
    const from = (d.wrappedBy || []).map(w => `<div class="from">wrapped by: ${esc(w.name)} (${esc(disp(w.file))}:${w.line})</div>`).join("");
    if (fl) return (d.doc ? `<div class="doc">${esc(d.doc)}</div>` : "") + from + flowHost(fl, surface);
    // a hole: what it needs (its signature) and its note, nothing to read yet
    const hole = holeOf(d);
    if (hole) return defBody(d) + `<div class="hole-note"><span class="hole">???</span> ${hole.note ? esc(hole.note) : "not designed yet"}</div>`;
    if (showsCode(d)) return (d.doc ? `<div class="doc">${esc(d.doc)}</div>` : "") + from + codeBlock(d);
    return defBody(d);
  }
  const kindChip = d => { const fl = flowOf(d), lv = levelOf(d.file); return `<span class="pv-kind${fl ? " flow" : ""}">${esc(d.kind)}</span><span class="pv-name">${esc(d.name)}</span>${lv !== null && lv !== undefined ? `<span class="lvl l${lv}">L${lv}</span>` : ""}`; };

  let tipTimer = null, tipHide = null, tipFor = null;   // tipFor: {el, def} the name the open preview is of
  const keepTip = () => { clearTimeout(tipHide); tipHide = null; };
  // hide the preview: at once, or after the moment the pointer needs to reach it
  function hideTip(now) {
    clearTimeout(tipTimer);
    if (now) { keepTip(); $("tip").hidden = true; tipFor = null; return; }
    if (tipHide === null) tipHide = setTimeout(() => { tipHide = null; $("tip").hidden = true; tipFor = null; }, 220);
  }
  const TIP_TARGET = ".editor [data-d], .editor [data-f], .editor [data-v], .gbox [data-sym]";
  document.addEventListener("mouseover", e => {
    if (e.target.closest("#tip")) { keepTip(); return; }                  // on the preview itself: it stays
    const el = e.target.closest(TIP_TARGET);
    if (!el) { if (!$("tip").hidden) hideTip(); else clearTimeout(tipTimer); return; }
    if (tipFor && tipFor.el === el) { keepTip(); return; }
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => { keepTip(); tip(el); }, 180);
  });
  document.addEventListener("mouseleave", () => hideTip());
  document.addEventListener("scroll", e => { if (!$("tip").hidden && e.target !== $("tip") && !(e.target.closest && e.target.closest("#tip"))) hideTip(true); }, true);
  document.addEventListener("mousedown", e => { if (!$("tip").hidden && !e.target.closest("#tip") && !e.target.closest(TIP_TARGET)) hideTip(true); });

  function tip(el) {
    const box = $("tip");
    let body = "", def = null;
    const inEditor = !!el.closest(".editor");
    const views = inEditor && el.dataset.v ? TSP.viewsAt(P, fileAt(el), +el.dataset.k) : [];
    const id = el.dataset.d !== undefined ? +el.dataset.d : el.dataset.sym !== undefined ? +el.dataset.sym : undefined;
    if (id === undefined && el.dataset.f === undefined) {
      if (!views.length) return;
    } else if (id !== undefined) {
      const d = P.defs[id];
      const t = inEditor ? fileAt(el).toks[+el.dataset.k] : null;
      const isDecl = inEditor && d.refs.some(r => r.tok === +el.dataset.k && r.decl && r.file === fileAt(el).path);
      if (t && t.overloads && !t.overloadSure && !isDecl) body = overloadList(t);
      else {
        def = d;
        const uses = d.refs.filter(r => !r.decl).length;
        const kind = d.kind + (d.owner ? ` of ${d.owner}` : "");
        const which = d.overloads ? ` · overload ${d.overloads.indexOf(d.id) + 1} of ${d.overloads.length}${t && t.overloadSure ? ", the one this call picks" : ""}` : "";
        // at its own declaration the code is already on screen: the signature and the doc comment are enough
        body = (isDecl ? defBody(d) : `<div class="pv-head">${kindChip(d)}</div>` + previewBody(d, "tip")) +
          `<div class="meta">${esc(kind)}${which} · ${esc(disp(d.file))}:${d.line} · ${uses} use${uses === 1 ? "" : "s"}</div>`;
      }
      const fk = t && featureKey(t);
      if (fk) body += `<div class="from" style="margin-top:6px">${esc(fk)} · from ${esc(P.FEATURES[fk][0])}: ${esc(P.FEATURES[fk][1])}</div>`;
    } else {
      const fk = el.dataset.f; const [from, what] = P.FEATURES[fk];
      body = `<div class="feat-title">${esc(fk)}</div>` + (from ? `<div class="from">from ${esc(from)}</div>` : "") + `<div class="doc">${esc(what)}</div>`;
    }
    if (inEditor) body += viewsHtml(views, fileAt(el));
    box.style.maxHeight = ""; box.style.left = "0px"; box.style.top = "0px";
    box.innerHTML = body;
    box.hidden = false;
    tipFor = { el, def, inPin: !!el.closest("#pin") };
    const at = NAV.placePopover(el.getBoundingClientRect(), { w: box.offsetWidth, h: box.offsetHeight }, { w: innerWidth, h: innerHeight });
    box.style.left = at.left + "px"; box.style.top = at.top + "px"; box.style.maxHeight = at.h + "px";
  }

  // ---------- clicks on a name (nav.js, clickAction) ----------
  // Ctrl-click, Cmd-click or a middle click: the definition, in the main editor. A plain click: the preview stays,
  // as the pinned card; inside the card it moves the card on. A declaration lists its uses.
  function nameClick(e) {
    const el = e.target.closest(".editor [data-d], .gbox [data-sym]");
    if (!el) return;
    const id = +(el.dataset.d !== undefined ? el.dataset.d : el.dataset.sym);
    const d = P.defs[id];
    const inEditor = !!el.closest(".editor");
    const t = inEditor ? fileAt(el).toks[+el.dataset.k] : null;
    const inTip = !!el.closest("#tip"), inPin = !!el.closest("#pin") || (inTip && tipFor && tipFor.inPin);
    const act = NAV.clickAction(e, { decl: !!(t && t.isDecl && d.file === fileAt(el).path), card: inPin });
    if (!act) return;
    e.preventDefault();
    showRefs(d);
    if (act === "refs") { setTimeout(() => document.querySelectorAll(`.editor [data-d="${d.id}"]`).forEach(x => x.classList.add("hl")), 0); return; }
    if (act === "goto") {
      hideTip(true);
      const f = fileOf(d.file);
      goDef(d, inEditor ? "code" : f.flows && f.flows.length ? "graph" : "code");
      showRefs(d);
      return;
    }
    // the preview stays: where it is when it is showing, else placed as it would have been
    const from = inTip && tipFor && tipFor.def ? tipFor.def : null;     // a click inside a preview: the preview first
    const showing = !$("tip").hidden && tipFor && (inTip || tipFor.el === el) ? $("tip").getBoundingClientRect() : null;
    const anchor = el.getBoundingClientRect();
    hideTip(true);
    if (act === "open") { if (from) pinOpen(from); pinOpen(d); return; }
    pinNew(from || d, showing ? { left: showing.left, top: showing.top } : null, anchor);
    if (from && from !== d) pinOpen(d);
  }
  document.addEventListener("click", nameClick);
  document.addEventListener("auxclick", e => { if (e.button === 1) nameClick(e); });
  document.addEventListener("mousedown", e => { if (e.button === 1 && e.target.closest(".editor [data-d], .gbox [data-sym]")) e.preventDefault(); });   // no autoscroll
  // holding Ctrl or Cmd shows what a click would follow
  const modOn = e => document.body.classList.toggle("mod", e.ctrlKey || e.metaKey);
  addEventListener("keydown", modOn); addEventListener("keyup", modOn); addEventListener("blur", () => document.body.classList.remove("mod"));

  // ---------- the pinned card ----------
  // A preview that stays. Its bar keeps its place on the screen; under it, one panel per step of the card's history,
  // side by side: a sideways scroll walks them, and the card takes each panel's size on the way. Over the bar, the
  // tree of what was opened from what (nav.js, navTree): a name opened again is the node it already has.
  const pin = { tree: null, panels: [], target: null, left: 0, top: 0 };
  const pinEl = $("pin"), pinBody = $("pin-body");
  // room after the last panel: a scroll to it is asked for while the card is still as wide as the panel before it
  const pinEnd = document.createElement("div"); pinEnd.className = "pin-end"; pinBody.appendChild(pinEnd);
  function pinNew(d, at, anchor) {
    pinClose();
    pin.tree = NAV.navTree();
    pinEl.hidden = false;
    // room first: a card this near the edge could not grow
    const vw = innerWidth, vh = innerHeight, bar = 34, treeRoom = 56;
    pinEl.style.setProperty("--pin-maxw", Math.min(1100, vw - 24) + "px");
    pinEl.style.setProperty("--pin-maxh", Math.max(160, Math.round(vh * 0.7) - bar) + "px");
    pin.left = 0; pin.top = treeRoom; pinMove();
    pinOpen(d, true);
    const p0 = pin.panels[0];
    const pos = at || NAV.placePopover(anchor, { w: p0.w, h: p0.h + bar }, { w: vw, h: vh });
    const roomW = Math.min(720, vw - 24), roomH = Math.min(380, vh - treeRoom - 16);
    pin.left = Math.round(Math.max(8, Math.min(pos.left, vw - 12 - Math.max(roomW, p0.w))));
    pin.top = Math.round(Math.max(treeRoom, Math.min(pos.top, vh - 12 - Math.max(roomH, Math.min(p0.h + bar, vh - treeRoom - 12)))));
    pinMove();
    pinEl.style.setProperty("--pin-maxw", (vw - pin.left - 12) + "px");
    pinEl.style.setProperty("--pin-maxh", (vh - pin.top - bar - 12) + "px");
    pinResize();
  }
  function pinMove() { pinEl.style.left = pin.left + "px"; pinEl.style.top = pin.top + "px"; }
  function pinClose() { pinEl.hidden = true; pin.panels.forEach(p => p.el.remove()); pin.panels = []; pin.tree = null; pin.target = null; }
  // open a name in the card: a new node under the one shown, or the node the tree already has for it
  function pinOpen(d, instant) {
    if (!pin.tree) return;
    const before = pin.tree.cursor;
    const node = pin.tree.open(d.id);
    if (node === before) return;
    // the history lost what was ahead of where the reader stood: so do the panels
    while (pin.panels.length > pin.tree.hist.length - 1) pin.panels.pop().el.remove();
    const el = document.createElement("section");
    el.className = "pin-panel";
    el.innerHTML = previewBody(d, "pin");
    pinBody.insertBefore(el, pinEnd);
    pin.panels.push({ el, node: node.id, w: 0, h: 0 });
    pinMeasure(pin.panels[pin.panels.length - 1]);
    pinShow(pin.tree.hpos, !instant);
  }
  function pinMeasure(p) {
    p.el.style.width = ""; p.el.style.height = "";
    const r = p.el.getBoundingClientRect();
    p.w = Math.ceil(r.width); p.h = Math.ceil(r.height);
    p.el.style.width = p.w + "px"; p.el.style.height = p.h + "px";
    pinEnd.style.width = Math.max(...pin.panels.map(x => x.w)) + "px";
  }
  // a drawing in the card changed its size (a stage opened or folded)
  function pinResize() { pin.panels.forEach(pinMeasure); pinFit(); }
  const pinOffset = i => pin.panels.slice(0, i).reduce((a, p) => a + p.w, 0);
  // the card's size for where the panels are scrolled to: between two panels, between their sizes
  function pinFit() {
    if (!pin.panels.length) return;
    let x = pinBody.scrollLeft, i = 0;
    while (i < pin.panels.length - 1 && x >= pin.panels[i].w) { x -= pin.panels[i].w; i++; }
    const a = pin.panels[i], b = pin.panels[i + 1] || a, t = Math.max(0, Math.min(1, x / a.w));
    pinEl.style.setProperty("--w", (a.w + (b.w - a.w) * t).toFixed(1) + "px");
    pinEl.style.setProperty("--h", (a.h + (b.h - a.h) * t).toFixed(1) + "px");
    return t < 0.5 ? i : i + 1;
  }
  function pinShow(i, smooth) {
    pin.target = i;
    pinHead();
    if (!smooth) { pinBody.style.scrollBehavior = "auto"; pinFitTo(i); pinBody.scrollLeft = pinOffset(i); pinBody.style.scrollBehavior = ""; pinFit(); pin.target = null; return; }
    pinBody.scrollTo({ left: pinOffset(i), behavior: "smooth" });
    if (Math.abs(pinBody.scrollLeft - pinOffset(i)) < 1) { pin.target = null; pinFit(); }
  }
  function pinFitTo(i) { const p = pin.panels[i]; pinEl.style.setProperty("--w", p.w + "px"); pinEl.style.setProperty("--h", p.h + "px"); }
  pinBody.addEventListener("scroll", () => {
    const near = pinFit();
    if (pin.target !== null) { if (Math.abs(pinBody.scrollLeft - pinOffset(pin.target)) < 1) pin.target = null; return; }
    if (pin.tree && near !== undefined && near !== pin.tree.hpos) { pin.tree.at(near); pinHead(); }   // the reader scrolled: that step of the history
  });
  pinBody.addEventListener("scrollend", () => { pin.target = null; const near = pinFit(); if (pin.tree && near !== undefined && near !== pin.tree.hpos) { pin.tree.at(near); pinHead(); } });
  // the bar and the tree, for the step the card shows
  function pinHead() {
    const tree = pin.tree, cur = tree.cursor, d = P.defs[cur.key];
    $("pin-title").innerHTML = kindChip(d) + `<span class="pv-file">${esc(disp(d.file))}:${d.line}</span>`;
    $("pin-back").disabled = !tree.canBack; $("pin-fwd").disabled = !tree.canForward;
    const cw = monoWidth() * 11 / 12;
    const L = NAV.treeLayout(tree, n => Math.ceil(P.defs[n.key].name.length * cw) + 16, { rowH: 22, gap: 20 });
    const on = new Set(tree.path());
    const links = L.links.map(l => {
      const a = L.nodes[l.from], b = L.nodes[l.to], x1 = a.x + a.w, y1 = a.y + 11, x2 = b.x, y2 = b.y + 11, mx = x2 - 10;
      return `<path class="${on.has(l.to) ? "on" : ""}" d="M${x1},${y1} H${mx} V${y2} H${x2}"/>`;
    }).join("");
    $("pin-tree").innerHTML = `<div class="pt-box" style="width:${L.w}px;height:${L.h}px"><svg width="${L.w}" height="${L.h}">${links}</svg>${L.nodes.map(n =>
      `<button class="pt-node${n.id === cur.id ? " cur" : on.has(n.id) ? " on" : ""}" data-n="${n.id}" style="left:${n.x}px;top:${n.y}px;width:${n.w}px">${esc(P.defs[tree.nodes[n.id].key].name)}</button>`).join("")}</div>`;
    $("pin-tree").hidden = tree.nodes.length < 2;            // one name is no tree yet
    const c = $("pin-tree").querySelector(".cur"); if (c) c.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function pinStep(by) {
    const tree = pin.tree; if (!tree) return;
    const was = tree.hpos;
    if (by < 0) tree.back(); else tree.forward();
    if (tree.hpos !== was) pinShow(tree.hpos, true);
  }
  $("pin-back").onclick = () => pinStep(-1);
  $("pin-fwd").onclick = () => pinStep(1);
  $("pin-close").onclick = pinClose;
  $("pin-focus").onclick = () => { const d = P.defs[pin.tree.cursor.key]; pinClose(); goDef(d, flowOf(d) ? "graph" : "code"); showRefs(d); };
  $("pin-tree").addEventListener("click", e => { const n = e.target.closest("[data-n]"); if (n) pinOpen(P.defs[pin.tree.nodes[+n.dataset.n].key]); });
  // a sideways scroll over the bar or the tree walks the history too, a step a gesture
  (function () {
    let sum = 0, last = 0, done = false;
    const onWheel = e => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      const now = performance.now();
      if (now - last > 160) { sum = 0; done = false; }
      last = now; sum += e.deltaX;
      if (!done && Math.abs(sum) > 40) { done = true; pinStep(sum > 0 ? 1 : -1); }
    };
    $("pin-tree").addEventListener("wheel", onWheel, { passive: false });
    document.querySelector("#pin .pin-head").addEventListener("wheel", onWheel, { passive: false });
  })();
  // the bar drags the card
  (function () {
    let drag = null;
    document.querySelector("#pin .pin-head").addEventListener("mousedown", e => {
      if (e.button !== 0 || e.target.closest("button")) return;
      drag = { x: e.clientX - pin.left, y: e.clientY - pin.top }; e.preventDefault();
    });
    addEventListener("mousemove", e => {
      if (!drag) return;
      pin.left = Math.max(0, Math.min(innerWidth - 80, e.clientX - drag.x)); pin.top = Math.max(0, Math.min(innerHeight - 40, e.clientY - drag.y)); pinMove();
    });
    addEventListener("mouseup", () => { drag = null; });
  })();

  // ---------- go to symbol ----------
  const q = $("q"), qres = $("qres"); let qsel = 0; let qitems = [];
  function score(name, s) {
    const n = name.toLowerCase(); s = s.toLowerCase();
    if (n === s) return 100; if (n.startsWith(s)) return 80; if (n.includes(s)) return 60;
    let i = 0; for (const ch of n) if (ch === s[i]) i++; return i === s.length ? 30 : -1;
  }
  function search() {
    const s = q.value.trim();
    if (!s) { qres.hidden = true; return; }
    qitems = P.defs.filter(d => OUTLINE_KINDS.has(d.kind)).map(d => [score(d.name, s), d]).filter(x => x[0] >= 0)
      .sort((a, b) => b[0] - a[0] || a[1].name.length - b[1].name.length).slice(0, 30).map(x => x[1]);
    qsel = 0;
    qres.innerHTML = qitems.map((d, i) => { const [b, c] = KIND_BADGE[d.kind]; return `<div data-i="${i}" class="${i === 0 ? "sel" : ""}"><span class="kind ${c}" style="width:16px;text-align:center;border-radius:3px;color:#263238;font-weight:700;font-size:10px;background:var(--${{ ty: "type", fn: "fn", fd: "field", en: "num", lb: "red", va: "ui-text", st: "str" }[c]})">${b}</span>${esc(d.name)}${d.owner ? `<span style="color:var(--ui-muted)">· ${esc(d.owner)}</span>` : ""}<span class="where">${esc(disp(d.file))}:${d.line}</span></div>`; }).join("") || '<div class="empty">No match.</div>';
    qres.hidden = false;
  }
  function pick(i) { const d = qitems[i]; if (!d) return; qres.hidden = true; q.value = ""; q.blur(); goDef(d); showRefs(d); }
  q.addEventListener("input", search);
  q.addEventListener("keydown", e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); qsel = (qsel + (e.key === "ArrowDown" ? 1 : -1) + qitems.length) % Math.max(1, qitems.length); [...qres.children].forEach((c, i) => c.classList.toggle("sel", i === qsel)); }
    else if (e.key === "Enter") pick(qsel);
    else if (e.key === "Escape") { qres.hidden = true; q.blur(); }
  });
  qres.addEventListener("mousedown", e => { const it = e.target.closest("[data-i]"); if (it) { e.preventDefault(); pick(+it.dataset.i); } });
  q.addEventListener("blur", () => setTimeout(() => { qres.hidden = true; }, 100));

  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) { e.preventDefault(); q.focus(); q.select(); }
    // back and forward: the card's own history while the pointer or the focus is on it, else the editor's
    const inPin = !pinEl.hidden && (pinEl.matches(":hover") || pinEl.contains(document.activeElement));
    // Alt+←/→, and JetBrains' own on a Mac: Cmd+[ and Cmd+]
    const step = e.altKey && e.key === "ArrowLeft" ? -1 : e.altKey && e.key === "ArrowRight" ? 1 : e.metaKey && e.key === "[" ? -1 : e.metaKey && e.key === "]" ? 1 : 0;
    if (step) { e.preventDefault(); if (inPin) pinStep(step); else $(step < 0 ? "back" : "fwd").click(); }
    if (e.key === "Escape" && document.activeElement !== q) { if (!$("tip").hidden) hideTip(true); else if (!pinEl.hidden) pinClose(); }
  });
  document.addEventListener("mouseup", e => { if (e.button === 3) $("back").click(); if (e.button === 4) $("fwd").click(); });
})();
