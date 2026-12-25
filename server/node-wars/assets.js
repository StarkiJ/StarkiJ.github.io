"use strict";

const fs = require("node:fs");
const path = require("node:path");
const sea = require("node:sea");
const { loadLibraries } = require("../../games/node-wars/src/libraries.js");

const game = "/games/node-wars/";

// Only this manifest can enter the executable or be served over HTTP.
function manifest() {
    const root = path.resolve(__dirname, "../..");
    const files = {};
    for (const file of ["styles.css", "images/head.jpg", "site-navigation.js"]) files["/" + file] = path.join(root, file);
    for (const file of [
        "index.html", "script.js", "meadow.svg", "lib/d3.min.js", "lib/graphlib.min.js", "lib/d3.LICENSE", "lib/graphlib.LICENSE",
        "styles/layout.css", "styles/battlefield.css", "styles/dialogs.css", "styles/responsive.css",
        "src/core/rules.js", "src/core/engine.js", "src/core/ai.js", "src/core/match.js", "src/preferences.js", "src/clock.js",
        "src/maps/presets.js", "src/maps/maps.js", "src/maps/generator.js", "src/ui/map-picker.js", "src/ui/pace-picker.js",
        "src/ui/viewport.js", "src/ui/feedback.js", "src/ui/renderer.js", "src/ui/input.js", "src/ui/game.js",
        "src/ui/menu.js", "src/session/local.js", "src/session/remote.js"
    ]) files[game + file] = path.join(root, game, file);
    for (const file of ["lobby.html", "lobby.css", "lobby.js"]) {
        files[game + file] = path.join(__dirname, "public", file);
    }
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
    files.set(game, files.get(game + "index.html"));
    const licenses = [...files].filter(([key]) => key.endsWith(".LICENSE"));
    files.set("/licenses.txt", Buffer.from(licenses.map(([key, body]) => key + "\n\n" + body).join("\n\n")));
    return { files, libs: loadLibraries(text) };
}

module.exports = { manifest, loadAssets, game };
