let timer = null;

module.exports = {
  name: "idle",
  order: 10,
  after: ["scanner"],
  async start({ bridge, config }) {
    const seconds = config.seconds || 90;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => bridge.emit("idle:reset", {}), seconds * 1000);
    };
    bridge.on("idle:activity", arm);
    bridge.on("scanner:read", arm);
    arm();
  },
  async stop() {
    clearTimeout(timer);
  },
};
