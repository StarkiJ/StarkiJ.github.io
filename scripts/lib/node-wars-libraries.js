function loadLibraries() {
    const vm = require("node:vm");
    const { readFileSync } = require("node:fs");
    const libs = vm.createContext({});
    for (const name of ["d3", "graphlib"]) {
        vm.runInContext(readFileSync(require.resolve("../../games/node-wars/lib/" + name + ".min.js"), "utf8"), libs);
    }
    return libs;
}

module.exports = { loadLibraries };
