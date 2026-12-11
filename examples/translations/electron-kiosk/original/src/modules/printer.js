const escpos = require("escpos");
escpos.USB = require("escpos-usb");

let device = null;
let printer = null;

module.exports = {
  name: "printer",
  order: 0,
  async start({ bridge, config }) {
    device = new escpos.USB(config.vendorId, config.productId);
    printer = new escpos.Printer(device, { encoding: "GB18030" });
    await new Promise((resolve, reject) => device.open((err) => (err ? reject(err) : resolve())));
    bridge.emit("printer:status", { ready: true });
    bridge.on("printer:print", (receipt) => {
      printer.align("ct").text(receipt.title).align("lt");
      for (const line of receipt.lines) printer.text(`${line.label.padEnd(24)}${line.amount.padStart(8)}`);
      printer.cut().flush();
    });
  },
  async stop() {
    if (device) device.close();
  },
};
