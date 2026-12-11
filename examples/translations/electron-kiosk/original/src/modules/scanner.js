const { SerialPort, ReadlineParser } = require("serialport");

let port = null;

module.exports = {
  name: "scanner",
  order: 0,
  async start({ bridge, config }) {
    port = new SerialPort({ path: config.path || "/dev/ttyACM0", baudRate: 9600 });
    const lines = port.pipe(new ReadlineParser({ delimiter: "\r" }));
    lines.on("data", (code) => bridge.emit("scanner:read", { code: code.trim() }));
  },
  async stop() {
    if (port) await new Promise((r) => port.close(r));
  },
};
