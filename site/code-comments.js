// Code comments for a TSP site published with --store: comment on a line, a range of lines, a selection or a whole file.
// Comments join the host's pending review (site.review), so they arrive as one event when sent.
// A comment doc: { kind: "comment", cid: "<file>#L<a>-L<b>" | "<file>", file, from, to, snippet, body, where }.
(function () {
  const COMMENTS = "comments";
  const EDITORS = ["editor", "editor2"];
  let all = [];            // store rows: { id, doc, declared_author, ... }
  let sel = null;          // { ed, file, from, to }
  let anchor = null;       // first clicked line, for shift-click

  const css = `
  .cc-sel { background: rgba(255, 203, 107, .16) !important; }
  .cc-has { box-shadow: inset 3px 0 0 #c792ea; }
  .cc-badge { position: absolute; right: 8px; font: 11px system-ui; background: #c792ea; color: #1e1e2e; border-radius: 9px;
    padding: 0 7px; cursor: pointer; z-index: 3; user-select: none; }
  .cc-badge.pending { background: #ffcb6b; }
  .ln { position: relative; }
  .ln .no { cursor: pointer; }
  .cc-btn { position: fixed; z-index: 50; font: 12px system-ui; background: #c792ea; color: #1e1e2e; border: 0; border-radius: 6px;
    padding: 5px 10px; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,.4); }
  .cc-pop { position: fixed; z-index: 60; width: 520px; max-width: 90vw; max-height: 60vh; overflow: auto; background: #1f2233; color: #ddd;
    border: 1px solid #444; border-radius: 8px; padding: 10px; font: 13px system-ui; box-shadow: 0 6px 24px rgba(0,0,0,.5); }
  .cc-pop h4 { margin: 0 0 6px; font-size: 12px; color: #aaa; font-weight: 500; overflow-wrap: anywhere; }
  .cc-pop pre { margin: 0 0 8px; padding: 6px; background: #151726; border-radius: 4px; font-size: 11px; max-height: 120px; overflow: auto; white-space: pre; }
  .cc-pop .c { border-top: 1px solid #333; padding: 6px 0; }
  .cc-pop .c b { color: #c792ea; } .cc-pop .c i { color: #ffcb6b; margin-left: 6px; font-size: 11px; }
  .cc-pop .c div { white-space: pre-wrap; overflow-wrap: anywhere; margin-top: 2px; }
  .cc-pop textarea { width: 100%; box-sizing: border-box; min-height: 70px; background: #151726; color: #eee; border: 1px solid #444;
    border-radius: 4px; padding: 6px; font: 13px system-ui; }
  .cc-pop input { width: 100%; box-sizing: border-box; margin-bottom: 6px; background: #151726; color: #eee; border: 1px solid #444; border-radius: 4px; padding: 4px 6px; }
  .cc-pop .row { display: flex; gap: 6px; justify-content: flex-end; margin-top: 6px; }
  .cc-pop button { font: 12px system-ui; border: 0; border-radius: 5px; padding: 4px 10px; cursor: pointer; }
  .cc-pop .go { background: #c792ea; color: #1e1e2e; } .cc-pop .no-btn { background: #333; color: #ccc; }
  .cc-file { display: inline-flex; align-items: center; gap: 3px; background: transparent; color: var(--ui-muted, #aaa); border: 0; padding: 2px 4px; cursor: pointer; }
  .cc-file:hover { color: #c792ea; } .cc-file .cc-n { font: 11px system-ui; color: #c792ea; }
  .cc-help { font-size: 12px; }`;

  // Lucide "message-square" (ISC licence)
  const LUCIDE_MSG = '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const ready = (fn) => (window.site ? fn() : setTimeout(() => ready(fn), 100));
  const fileOf = (ed) => ed && ed.dataset.file;
  const lineOf = (node) => { const ln = node && (node.nodeType === 1 ? node : node.parentElement)?.closest(".ln"); return ln ? +ln.dataset.line : null; };
  const edOf = (node) => (node && (node.nodeType === 1 ? node : node.parentElement)?.closest("#" + EDITORS.join(",#")));
  const textOf = (ed, a, b) => [...ed.querySelectorAll(".ln")].filter((l) => +l.dataset.line >= a && +l.dataset.line <= b)
    .map((l) => l.querySelector(".tx")?.textContent || "").join("\n").slice(0, 1500);
  const cidOf = (file, a, b) => (a == null ? file : `${file}#L${a}-L${b}`);

  async function refresh() {
    try { all = (await site.store(COMMENTS).list({ limit: 1000 })).filter((r) => r.doc && r.doc.kind === "comment" && r.doc.file); }
    catch (e) { /* store offline: keep what we had */ }
    EDITORS.forEach((id) => decorate(document.getElementById(id)));
  }

  function decorate(ed) {
    if (!ed || !fileOf(ed)) return;
    ed.querySelectorAll(".cc-badge").forEach((b) => b.remove());
    ed.querySelectorAll(".cc-has").forEach((l) => l.classList.remove("cc-has"));
    const mine = all.filter((r) => r.doc.file === fileOf(ed) && r.doc.from != null);
    const groups = new Map();
    for (const r of mine) { const k = r.doc.cid; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    for (const [cid, rows] of groups) {
      const { from, to } = rows[0].doc;
      ed.querySelectorAll(".ln").forEach((l) => { const n = +l.dataset.line; if (n >= from && n <= to) l.classList.add("cc-has"); });
      const first = ed.querySelector(`.ln[data-line="${from}"]`);
      if (!first) continue;
      const b = el("span", "cc-badge" + (rows.some((r) => r.doc.pending) ? " pending" : ""), `💬 ${rows.length}`);
      b.title = from === to ? `line ${from}` : `lines ${from}–${to}`;
      b.addEventListener("click", (e) => { e.stopPropagation(); openPop({ ed, file: fileOf(ed), from, to }, e.clientX, e.clientY); });
      first.appendChild(b);
    }
    markSel(ed);
    addFileButton();
  }

  function markSel(ed) {
    document.querySelectorAll(".cc-sel").forEach((l) => l.classList.remove("cc-sel"));
    if (!sel || !sel.ed.isConnected) return;
    sel.ed.querySelectorAll(".ln").forEach((l) => { const n = +l.dataset.line; if (n >= sel.from && n <= sel.to) l.classList.add("cc-sel"); });
  }

  // a floating "Comment" button by the selection
  let btn = null;
  function showBtn(x, y) {
    hideBtn();
    btn = el("button", "cc-btn", sel.from === sel.to ? `💬 Comment on line ${sel.from}` : `💬 Comment on lines ${sel.from}–${sel.to}`);
    btn.style.left = Math.min(x + 8, innerWidth - 220) + "px"; btn.style.top = Math.max(y - 36, 50) + "px";
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", (e) => { const r = btn.getBoundingClientRect(); hideBtn(); openPop(sel, r.left, r.bottom); });
    document.body.appendChild(btn);
  }
  function hideBtn() { if (btn) { btn.remove(); btn = null; } }

  let pop = null;
  function closePop() { if (pop) { pop.remove(); pop = null; } }
  function openPop(range, x, y) {
    closePop();
    const { ed, file, from, to } = range;
    const cid = cidOf(file, from, to);
    pop = el("div", "cc-pop");
    pop.appendChild(el("h4", null, from == null ? `${file} — whole file` : `${file} — ${from === to ? "line " + from : "lines " + from + "–" + to}`));
    const snippet = from == null ? "" : textOf(ed, from, to);
    if (snippet) pop.appendChild(el("pre", null, snippet));
    for (const r of all.filter((r) => r.doc.cid === cid)) {
      const c = el("div", "c"); const meta = el("div");
      meta.append(el("b", null, r.declared_author || "anonymous"));
      if (r.doc.pending) meta.append(el("i", null, "not sent yet"));
      c.append(meta, el("div", null, r.doc.body || "")); pop.appendChild(c);
    }
    if (!site.author()) { const nm = el("input"); nm.placeholder = "Your name"; nm.addEventListener("change", () => site.setAuthor(nm.value)); pop.appendChild(nm); }
    const ta = el("textarea"); ta.placeholder = "Comment… (Ctrl+Enter to add)"; pop.appendChild(ta);
    const row = el("div", "row"); const cancel = el("button", "no-btn", "Close"); const go = el("button", "go", "Add comment");
    row.append(cancel, go); pop.appendChild(row);
    pop.appendChild(el("div", "cc-help", "Comments wait in the review box (bottom right) until you send them, or 10 minutes after your last one."));
    cancel.addEventListener("click", closePop);
    const submit = async () => {
      const body = ta.value.trim(); if (!body) return;
      go.disabled = true;
      const where = from == null ? `${file} (whole file)` : `${file} ${from === to ? "line " + from : "lines " + from + "-" + to}: ${(snippet.split("\n")[0] || "").trim().slice(0, 80)}`;
      try {
        await site.review.add({ kind: "comment", cid, file, from: from ?? null, to: to ?? null, snippet, body, where });
        ta.value = ""; sel = null; await refresh(); openPop(range, x, y);
      } catch (e) { alert("Could not save: " + e.message); go.disabled = false; }
    };
    go.addEventListener("click", submit);
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit(); if (e.key === "Escape") closePop(); });
    pop.style.left = Math.max(8, Math.min(x, innerWidth - 540)) + "px";
    pop.style.top = Math.max(8, Math.min(y + 6, innerHeight - 320)) + "px";
    document.body.appendChild(pop); ta.focus();
  }

  function addFileButton() {
    const ed = document.getElementById("editor"); const host = document.getElementById("viewctl");
    if (!host || !ed || !fileOf(ed)) return;
    const old = host.querySelector(".cc-file"); if (old && old.dataset.file === fileOf(ed)) return; if (old) old.remove();
    const n = all.filter((r) => r.doc.file === fileOf(ed) && r.doc.from == null).length;
    const b = el("button", "cc-file");
    b.title = n ? `Comments on this file (${n})` : "Comment on this file";
    b.innerHTML = LUCIDE_MSG + (n ? `<span class="cc-n">${n}</span>` : "");
    b.dataset.file = fileOf(ed);
    b.addEventListener("click", (e) => { const r = b.getBoundingClientRect(); openPop({ ed, file: fileOf(ed), from: null, to: null }, r.left - 300, r.bottom); });
    host.appendChild(b);
  }

  function boot() {
    document.head.appendChild(Object.assign(document.createElement("style"), { textContent: css }));
    // the gutter: click a line number, shift-click to extend
    document.addEventListener("click", (e) => {
      const no = e.target.closest(".ln > .no"); const ed = edOf(e.target);
      if (!no || !ed) return;
      e.preventDefault(); e.stopPropagation();
      const n = lineOf(no);
      if (e.shiftKey && anchor && anchor.ed === ed) sel = { ed, file: fileOf(ed), from: Math.min(anchor.n, n), to: Math.max(anchor.n, n) };
      else { anchor = { ed, n }; sel = { ed, file: fileOf(ed), from: n, to: n }; }
      markSel(ed); showBtn(e.clientX, e.clientY);
    }, true);
    // a text selection inside the code
    document.addEventListener("mouseup", (e) => {
      if (e.target.closest(".cc-pop, .cc-btn, .cc-badge")) return;
      setTimeout(() => {
        const s = getSelection(); if (!s || s.isCollapsed) return;
        const ed = edOf(s.anchorNode); if (!ed || ed !== edOf(s.focusNode)) return;
        const a = lineOf(s.anchorNode), b = lineOf(s.focusNode); if (a == null || b == null) return;
        sel = { ed, file: fileOf(ed), from: Math.min(a, b), to: Math.max(a, b) };
        markSel(ed); showBtn(e.clientX, e.clientY);
      }, 0);
    });
    document.addEventListener("mousedown", (e) => {
      if (pop && !e.target.closest(".cc-pop")) closePop();
      if (btn && !e.target.closest(".cc-btn")) hideBtn();
    });
    // the app re-renders the editors on every navigation: decorate again
    const mo = new MutationObserver(() => { clearTimeout(mo.t); mo.t = setTimeout(() => { EDITORS.forEach((id) => decorate(document.getElementById(id))); }, 30); });
    EDITORS.forEach((id) => { const ed = document.getElementById(id); if (ed) mo.observe(ed, { childList: true }); });
    const vc = document.getElementById("viewctl"); if (vc) mo.observe(vc, { childList: true });
    site.review.watch();
    refresh();
    setInterval(refresh, 30000);
  }

  ready(boot);
})();
