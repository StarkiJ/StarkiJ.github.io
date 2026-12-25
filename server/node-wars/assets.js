"use strict";

const fs = require("node:fs");
const path = require("node:path");
const sea = require("node:sea");
const vm = require("node:vm");

const game = "/games/node-wars/";

// Only this manifest can enter the executable or be served over HTTP.
function manifest() {
    const root = path.resolve(__dirname, "../..");
    const files = {};
    for (const file of ["styles.css", "images/head.jpg"]) files["/" + file] = path.join(root, file);
    for (const file of [
        "index.html", "script.js", "meadow.svg", "lib/d3.min.js", "lib/graphlib.min.js", "lib/d3.LICENSE", "lib/graphlib.LICENSE",
        "styles/layout.css", "styles/battlefield.css", "styles/responsive.css",
        "src/core/rules.js", "src/core/engine.js", "src/core/ai.js", "src/preferences.js", "src/clock.js",
        "src/maps/presets.js", "src/maps/maps.js", "src/maps/generator.js", "src/ui/map-picker.js",
        "src/ui/viewport.js", "src/ui/feedback.js", "src/ui/renderer.js", "src/ui/input.js"
    ]) files[game + file] = path.join(root, game, file);
    for (const file of ["lobby.html", "lan.css", "battle.js", "client.js"]) {
        files[game + file] = path.join(__dirname, "public", file);
    }
    files["/site-navigation.js"] = path.join(root, "site-navigation.js");
    files[game + "qr.js"] = require.resolve("qrcode-generator");
    files["/ws.LICENSE"] = path.join(__dirname, "node_modules/ws/LICENSE");
    files["/qr.LICENSE"] = path.join(__dirname, "qr.LICENSE");
    return files;
}

function loadAssets() {
    const files = new Map();
    if (sea.isSea()) {
        for (const key of sea.getAssetKeys()) files.set(key, Buffer.from(sea.getAsset(key)));
    } else {
        for (const [key, file] of Object.entries(manifest())) files.set(key, fs.readFileSync(file));
    }
    const text = file => files.get(game + file).toString();
    // Reuse the battle controls and SVG board. Only the session controller changes.
    const licenses = [...files.keys()].filter(key => key.endsWith(".LICENSE"))
        .map(key => '<a href="' + key + '">' + path.basename(key, ".LICENSE") + '</a>');
    const page = text("index.html")
        .replace(/<header class="site-header[^]*?<\/header>/, text("lobby.html"))
        .replace('<script src="./script.js" defer></script>', [
            '<link rel="stylesheet" href="./lan.css">',
            '<script src="./qr.js" defer></script>',
            '<script src="./battle.js" defer></script>',
            '<script src="./client.js" defer></script>'
        ].join("\n"))
        .replace('<script src="../../site-navigation.js" defer></script>', "")
        .replace("<body>", '<body class="lan">')
        .replace('<span id="licenses"></span>', '许可 ' + licenses.join(" · "));
    const solo = Buffer.from(text("index.html").replace("<body>", "<body data-hosted>"));
    files.delete(game + "lobby.html");
    files.set(game + "index.html", Buffer.from(page));
    files.set(game, files.get(game + "index.html"));
    const libs = vm.createContext({});
    for (const library of ["d3", "graphlib"]) vm.runInContext(text("lib/" + library + ".min.js"), libs);
    return { files, libs, solo };
}

module.exports = { manifest, loadAssets, game };
