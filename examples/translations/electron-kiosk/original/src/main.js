// A self-service kiosk: one fullscreen window, and hardware modules loaded in order behind an event bridge.
const { app, BrowserWindow, powerSaveBlocker } = require("electron");
const path = require("path");
const fs = require("fs");
const bridge = require("./bridge");

const MODULE_DIR = path.join(__dirname, "modules");
const CONFIG_PATH = process.env.KIOSK_CONFIG || "/etc/kiosk/config.json";

function readConfig() {
  const defaults = { url: "https://kiosk.example.com", idleSeconds: 90, modules: {} };
  try {
    const file = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
    return { ...defaults, ...file, modules: { ...defaults.modules, ...(file.modules || {}) } };
  } catch (e) {
    console.warn(`[kiosk] no config at ${CONFIG_PATH}, using defaults`);
    return defaults;
  }
}

// Modules export { name, order, after, start(ctx), stop() }.
function loadModules(config) {
  const mods = fs
    .readdirSync(MODULE_DIR)
    .filter((f) => f.endsWith(".js"))
    .map((f) => require(path.join(MODULE_DIR, f)))
    .filter((m) => config.modules[m.name]?.enabled !== false);

  const byName = new Map(mods.map((m) => [m.name, m]));
  const done = new Set();
  const ordered = [];
  const visit = (m, stack = []) => {
    if (done.has(m.name)) return;
    if (stack.includes(m.name)) throw new Error(`module cycle: ${[...stack, m.name].join(" -> ")}`);
    for (const dep of m.after || []) {
      const d = byName.get(dep);
      if (!d) throw new Error(`${m.name} needs ${dep}, which is missing or disabled`);
      visit(d, [...stack, m.name]);
    }
    done.add(m.name);
    ordered.push(m);
  };
  [...mods].sort((a, b) => (a.order || 0) - (b.order || 0)).forEach((m) => visit(m));
  return ordered;
}

let win;
const started = [];

async function start() {
  const config = readConfig();
  powerSaveBlocker.start("prevent-display-sleep");

  win = new BrowserWindow({
    fullscreen: true,
    kiosk: true,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true },
  });
  bridge.attach(win.webContents);

  for (const m of loadModules(config)) {
    try {
      await m.start({ bridge, config: config.modules[m.name] || {}, app });
      started.push(m);
      console.log(`[kiosk] started ${m.name}`);
    } catch (e) {
      console.error(`[kiosk] ${m.name} failed: ${e.message}`);
      bridge.emit("kiosk:moduleFailed", { name: m.name, error: e.message });
    }
  }
  await win.loadURL(config.url);
}

app.whenReady().then(start);
app.on("before-quit", async () => {
  for (const m of started.reverse()) {
    try {
      await m.stop?.();
    } catch (e) {
      console.error(`[kiosk] ${m.name} did not stop cleanly: ${e.message}`);
    }
  }
});
