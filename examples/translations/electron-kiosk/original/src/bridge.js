// Events between the modules (main process) and the page (renderer). Only listed channels cross.
const { ipcMain } = require("electron");
const { EventEmitter } = require("events");

const TO_PAGE = new Set(["printer:status", "scanner:read", "idle:reset", "kiosk:moduleFailed", "updates:ready"]);
const FROM_PAGE = new Set(["printer:print", "idle:activity", "updates:install"]);

const bus = new EventEmitter();
let contents = null;

module.exports = {
  attach(webContents) {
    contents = webContents;
    for (const channel of FROM_PAGE) {
      ipcMain.on(channel, (_event, payload) => bus.emit(channel, payload));
    }
  },
  emit(channel, payload) {
    bus.emit(channel, payload);
    if (TO_PAGE.has(channel) && contents && !contents.isDestroyed()) {
      contents.send(channel, payload);
    }
  },
  on(channel, handler) {
    bus.on(channel, handler);
    return () => bus.off(channel, handler);
  },
  TO_PAGE,
  FROM_PAGE,
};
