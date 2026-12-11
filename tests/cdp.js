// A headless Chromium driven over its DevTools protocol, with nothing to install: node's own WebSocket (node 22 on),
// its http server for the built site, and a Chromium on the machine. For the viewer's browser checks.
//   const { open } = require("./cdp.js");
//   const page = await open({ chromium, root: "/path/to/site", width: 1440, height: 900 });
//   await page.goto("#src/a.tsp"); await page.eval("document.title"); await page.hover(".nav"); await page.shot("a.png");
"use strict";
const fs = require("fs"), http = require("http"), os = require("os"), path = require("path");
const { spawn } = require("child_process");

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };

function serve(root) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split("?")[0].split("#")[0]);
    const file = path.join(root, path.normalize(rel === "/" ? "/index.html" : rel));
    if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end("not found"); return; }
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "text/plain; charset=utf-8", "cache-control": "no-store" });
      res.end(data);
    });
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function open({ chromium, root, width = 1440, height = 900 }) {
  const server = await serve(path.resolve(root));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "tsp-cdp-"));
  // --disable-dev-shm-usage: a container's /dev/shm is small, and a second page load then fails with ERR_INSUFFICIENT_RESOURCES
  const chrome = spawn(chromium, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--disable-dev-shm-usage", "--remote-debugging-port=0",
    `--user-data-dir=${profile}`, `--window-size=${width},${height}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const wsUrl = await new Promise((resolve, reject) => {
    let err = "";
    const t = setTimeout(() => reject(new Error("Chromium did not start: " + err)), 30000);
    chrome.stderr.on("data", d => { err += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(err); if (m) { clearTimeout(t); resolve(m[1]); } });
    chrome.on("exit", code => { clearTimeout(t); reject(new Error(`Chromium exited (${code}): ${err}`)); });
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error("no DevTools socket")); });
  let next = 1, loads = 0;
  const waiting = new Map(), errors = [], failed = [];
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && waiting.has(msg.id)) { const { resolve, reject } = waiting.get(msg.id); waiting.delete(msg.id); if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result); }
    else if (msg.method === "Network.loadingFailed") failed.push(`${msg.params.errorText}${msg.params.canceled ? " (canceled)" : ""}`);
    else if (msg.method === "Runtime.exceptionThrown") errors.push(msg.params.exceptionDetails.exception ? msg.params.exceptionDetails.exception.description : msg.params.exceptionDetails.text);
  };
  const send = (method, params, sessionId) => new Promise((resolve, reject) => {
    const id = next++; waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify(Object.assign({ id, method, params: params || {} }, sessionId ? { sessionId } : {})));
  });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const cdp = (method, params) => send(method, params, sessionId);
  await cdp("Page.enable"); await cdp("Runtime.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });

  const page = {
    base, errors, failed, cdp,
    async eval(expr) {
      const r = await cdp("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
      return r.result.value;
    },
    async waitFor(expr, ms = 8000) {
      const until = Date.now() + ms;
      for (;;) {
        if (await page.eval(`!!(${expr})`)) return;
        if (Date.now() > until) throw new Error("timed out waiting for: " + expr);
        await sleep(40);
      }
    },
    // the viewer at a file (its hash), loaded afresh
    async goto(hash = "") {
      await cdp("Page.navigate", { url: `${base}index.html?load=${++loads}${hash}` });   // a new address each time: a fresh load, not a hash change
      await page.waitFor(`document.querySelector("#tabs .tab.active")`);
    },
    async size(w, h) { await cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }); },
    // the middle of the first element a selector (or an expression giving an element) finds
    async at(sel) {
      const expr = sel.startsWith("js:") ? sel.slice(3) : `document.querySelector(${JSON.stringify(sel)})`;
      const r = await page.eval(`(() => { const e = ${expr}; if (!e) return null; e.scrollIntoView({ block: "nearest", inline: "nearest" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      if (!r) throw new Error("nothing matches " + sel);
      return r;
    },
    async move(x, y) { await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); },
    async hover(sel) { const p = await page.at(sel); await page.move(p.x - 3, p.y); await page.move(p.x, p.y); return p; },
    // mods: 2 is Ctrl, 4 is Meta (Cmd); button: "left" or "middle"
    async click(sel, { mods = 0, button = "left" } = {}) {
      const p = typeof sel === "string" ? await page.at(sel) : sel;
      await page.move(p.x, p.y);
      const ev = { x: p.x, y: p.y, button, clickCount: 1, modifiers: mods, buttons: button === "left" ? 1 : 4 };
      await cdp("Input.dispatchMouseEvent", Object.assign({ type: "mousePressed" }, ev));
      await cdp("Input.dispatchMouseEvent", Object.assign({ type: "mouseReleased" }, ev));
      return p;
    },
    // a left-button drag from one point to another, in a few steps: a pan
    async drag(from, to, steps = 6) {
      await page.move(from.x, from.y);
      await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x: from.x, y: from.y, button: "left", buttons: 1, clickCount: 1 });
      for (let i = 1; i <= steps; i++) {
        const x = from.x + (to.x - from.x) * i / steps, y = from.y + (to.y - from.y) * i / steps;
        await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left", buttons: 1 });
      }
      await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: to.x, y: to.y, button: "left", buttons: 0, clickCount: 1 });
    },
    async wheel(sel, dx, dy) { const p = await page.at(sel); await cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: p.x, y: p.y, deltaX: dx, deltaY: dy }); },
    async key(key, { mods = 0, code } = {}) {
      const ev = { key, code: code || key, modifiers: mods, windowsVirtualKeyCode: { Escape: 27, ArrowLeft: 37, ArrowRight: 39 }[key] || 0 };
      await cdp("Input.dispatchKeyEvent", Object.assign({ type: "keyDown" }, ev));
      await cdp("Input.dispatchKeyEvent", Object.assign({ type: "keyUp" }, ev));
    },
    async shot(file) {
      const r = await cdp("Page.captureScreenshot", { format: "png" });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(r.data, "base64"));
    },
    sleep,
    async close() {
      try { ws.close(); } catch (e) { /* already gone */ }
      chrome.kill("SIGKILL"); server.close();
      await sleep(100);
      fs.rmSync(profile, { recursive: true, force: true });
    },
  };
  return page;
}

module.exports = { open, sleep };
