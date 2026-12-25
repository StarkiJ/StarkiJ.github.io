"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { build } = require("esbuild");
const { inject } = require("postject");
const { manifest } = require("./assets.js");

async function bundle() {
    if (process.platform !== "win32" || process.arch !== "x64" || process.versions.node.split(".")[0] !== "24") {
        throw Error("请使用 Windows x64 版 Node.js 24 构建");
    }
    const dist = path.join(__dirname, "dist");
    fs.mkdirSync(dist, { recursive: true });
    const temp = fs.mkdtempSync(path.join(__dirname, "node_modules", ".sea-"));
    const main = path.join(temp, "main.cjs");
    const output = path.join(temp, "server.blob");
    const config = path.join(temp, "sea.json");
    process.once("exit", () => {
        for (const file of [main, output, config]) fs.rmSync(file, { force: true });
        fs.rmdirSync(temp);
    });
    const exe = path.join(dist, "NodeWarsServer.exe");
    const license = path.join(dist, "node-" + process.version + ".LICENSE");
    if (!fs.existsSync(license)) {
        const response = await fetch("https://raw.githubusercontent.com/nodejs/node/" + process.version + "/LICENSE");
        if (!response.ok) throw Error("无法获取 Node.js LICENSE");
        fs.writeFileSync(license, await response.text());
    }
    const assets = { ...manifest(), "/node.LICENSE": license };
    await build({
        entryPoints: [path.join(__dirname, "launch.js")], outfile: main,
        platform: "node", target: "node24", bundle: true, format: "cjs",
        external: ["bufferutil", "utf-8-validate"], logOverride: { "require-resolve-not-external": "silent" }
    });
    fs.writeFileSync(config, JSON.stringify({ main, output, assets, disableExperimentalSEAWarning: true }));
    execFileSync(process.execPath, ["--experimental-sea-config", config], { stdio: "inherit" });
    fs.copyFileSync(process.execPath, exe);
    const bin = path.join(process.env["ProgramFiles(x86)"], "Windows Kits", "10", "bin");
    const tool = fs.readdirSync(bin).sort().reverse().map(v => path.join(bin, v, "x64", "signtool.exe"))
        .find(file => fs.existsSync(file));
    if (!tool) throw Error("请安装 Windows SDK 的 signtool");
    // The copied runtime's Authenticode signature cannot cover our new application.
    execFileSync(tool, ["remove", "/s", exe], { stdio: "inherit" });
    await inject(exe, "NODE_SEA_BLOB", fs.readFileSync(output), {
        sentinelFuse: "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2"
    });
    console.log(exe);
}

bundle().catch(error => { console.error(error); process.exitCode = 1; });
