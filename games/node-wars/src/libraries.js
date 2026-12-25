const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

// Node scripts read from disk. The host can supply the same files from its embedded assets.
function loadLibraries(read = file => readFileSync(join(__dirname, "..", file), "utf8")) {
    const libs = vm.createContext({});
    for (const name of ["d3", "graphlib"]) {
        vm.runInContext(read("lib/" + name + ".min.js"), libs);
    }
    return libs;
}

module.exports = { loadLibraries };
