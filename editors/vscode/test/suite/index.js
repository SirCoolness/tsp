const Mocha = require("mocha");
const { join } = require("node:path");

exports.run = () => {
    const mocha = new Mocha({ ui: "bdd", timeout: 60000, color: false });
    mocha.addFile(join(__dirname, `${process.env.TSP_SUITE || "stub"}.test.js`));
    return new Promise((resolve, reject) => mocha.run((failures) => (failures ? reject(new Error(`${failures} failed`)) : resolve())));
};
