const { contextBridge, ipcRenderer } = require("electron");

const TO_PAGE = ["printer:status", "scanner:read", "idle:reset", "kiosk:moduleFailed", "updates:ready"];
const FROM_PAGE = ["printer:print", "idle:activity", "updates:install"];

contextBridge.exposeInMainWorld("kiosk", {
  send(channel, payload) {
    if (!FROM_PAGE.includes(channel)) throw new Error(`channel ${channel} is not allowed`);
    ipcRenderer.send(channel, payload);
  },
  on(channel, handler) {
    if (!TO_PAGE.includes(channel)) throw new Error(`channel ${channel} is not allowed`);
    const listener = (_e, payload) => handler(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
});
