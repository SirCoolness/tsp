const { autoUpdater } = require("electron-updater");

module.exports = {
  name: "updates",
  order: 100,
  after: ["idle"],
  async start({ bridge }) {
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.on("update-downloaded", (info) => bridge.emit("updates:ready", { version: info.version }));
    // Install only when the kiosk has been reset to its idle screen, never mid-transaction.
    bridge.on("updates:install", () => autoUpdater.quitAndInstall());
    setInterval(() => autoUpdater.checkForUpdates(), 6 * 60 * 60 * 1000);
    autoUpdater.checkForUpdates();
  },
};
