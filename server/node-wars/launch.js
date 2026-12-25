"use strict";

const { spawn } = require("node:child_process");
const { isSea } = require("node:sea");
const { startServer } = require("./server.js");

async function launch() {
    const { HOST: host = "0.0.0.0", PORT, PUBLIC_ORIGIN: publicOrigin } = process.env;
    const port = Number(PORT ?? 3000);
    let server;
    for (let candidate = port; !server; candidate++) {
        try {
            server = await startServer({ host, port: candidate, publicOrigin });
        } catch (e) {
            if (PORT || e.code !== "EADDRINUSE" || candidate >= port + 9) throw e;
        }
    }
    console.log("Node Wars  |  节点战争 · 联机服务器");
    console.log("本机打开  " + server.local);
    for (const url of server.links) console.log("邀请地址  " + url);
    console.log("请保持此窗口开启。关闭窗口或按 Ctrl+C 将结束所有对局。");
    if (isSea() && !process.argv.includes("--no-open") && !publicOrigin) {
        const { join } = require("node:path");
        const opener = spawn(join(process.env.SystemRoot, "System32", "rundll32.exe"),
            ["url.dll,FileProtocolHandler", server.local], { windowsHide: true, stdio: "ignore" });
        opener.on("error", () => console.log("请在浏览器中打开上方本机地址。"));
    }
    process.once("SIGINT", () => server.close());
}

launch().catch(error => {
    console.error("无法启动服务器", error.message);
    process.exitCode = 1;
    if (isSea()) setTimeout(() => {}, 12000);
});
