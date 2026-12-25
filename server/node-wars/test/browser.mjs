import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { copyFile, mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import jsQR from "jsqr";
import { startSiteBrowser } from "../../../tests/browser/helpers/harness.mjs";
import { gameControls } from "../../../tests/browser/node-wars-flow.mjs";
import { startServer } from "../server.js";

async function executable() {
    const file = fileURLToPath(new URL("../dist/NodeWarsServer.exe", import.meta.url));
    // Test the exact file the host downloads, without the checkout or node_modules beside it.
    const dir = await mkdtemp(join(tmpdir(), "节点战争 LAN-"));
    const standalone = join(dir, "NodeWarsServer.exe");
    await copyFile(file, standalone);
    const proc = spawn(standalone, ["--no-open"], {
        cwd: dir,
        windowsHide: true, env: {
            ...process.env, HOST: process.argv.includes("--lan") ? "0.0.0.0" : "127.0.0.1", PORT: "0"
        }
    });
    const close = async () => {
        if (proc.pid && proc.exitCode === null && !proc.signalCode) {
            const exit = once(proc, "exit");
            proc.kill();
            await exit;
        }
        await unlink(standalone);
        await rmdir(dir);
    };
    proc.stderr.pipe(process.stderr);
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("Server did not start")), 10000);
        proc.once("error", error => { clearTimeout(timer); reject(error); });
        proc.stdout.on("data", data => {
            const local = String(data).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
            if (local) {
                clearTimeout(timer);
                resolve({ local, close });
            }
        });
    }).catch(async error => { await close(); throw error; });
}

const server = process.argv.includes("--exe") ? await executable() : await startServer({ port: 0 });
const browsers = [];
async function open(url, mobile) {
    const browser = await startSiteBrowser("/games/node-wars/index.html");
    browsers.push(browser);
    const g = gameControls(browser.client);
    if (mobile) await g.metrics(375, 812);
    await g.client.send("Page.navigate", { url });
    await g.wait("document.getElementById('connection')?.textContent === '已连接'");
    return g;
}

async function screenshot(g, file) {
    if (!process.argv.includes("--screenshots")) return;
    const { data } = await g.client.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    await writeFile(new URL("../dist/" + file + ".png", import.meta.url), Buffer.from(data, "base64"));
}

try {
    const host = await open(server.local);
    await host.read("nickname.value='房主';createRoom.click()");
    await host.wait("!document.getElementById('room').hidden && inviteAddress.value.includes('?room=')");
    await host.read("roomSides.value = '4'; roomSides.onchange()");
    await host.wait("roster.children.length === 4");
    await host.read("roomSides.value = '2'; roomSides.onchange()");
    await host.wait("roster.children.length === 2");
    const invitation = await host.read("inviteAddress.value");
    assert.match(invitation, /\/?\?room=\d{6}$/);
    if (process.argv.includes("--lan")) assert.notEqual(new URL(invitation).hostname, "127.0.0.1");
    const [size, pixels] = await host.read(`[inviteQR.width, Array.from(inviteQR.getContext("2d")
        .getImageData(0,0,inviteQR.width,inviteQR.height).data)]`);
    assert.equal(jsQR(new Uint8ClampedArray(pixels), size, size)?.data, invitation);

    const guest = await open(invitation, true);
    await guest.wait("document.getElementById('ready').textContent === '准备'");
    await host.wait("ready.disabled");
    await screenshot(host, "lobby");
    await screenshot(guest, "phone");
    assert.ok(await guest.read("document.documentElement.scrollWidth <= innerWidth"));
    await guest.read("ready.click()");
    await host.wait("!ready.disabled");
    await host.read("ready.click()");
    for (const g of [host, guest]) await g.wait("document.querySelector('[data-node=G].orange') && phase.textContent.includes('开战')");
    await guest.mouse("A");
    assert.equal(await guest.read("!!document.querySelector('.point.selected')"), false);
    await Promise.all([host.mouse("A", "B"), guest.mouse("G", "E")]);
    for (const g of [host, guest]) await g.wait("hint.textContent.includes('首令已选')");
    for (const g of [host, guest]) await g.wait("document.querySelector('.army.blue') && document.querySelector('.army.orange')");
    await screenshot(guest, "battle");
    for (const g of [host, guest]) await g.wait("document.querySelector('[data-node=B].blue') && document.querySelector('[data-node=E].orange')");
    await guest.read("supply.click()");
    await guest.mouse("E", "D");
    await host.wait("document.querySelector('.supply-line.orange')");
    await guest.client.send("Page.reload");
    await guest.wait("document.querySelector('.supply-line.orange') && mapInfo.textContent.includes('橙方')");
    await guest.mouse("E");
    await guest.read("stopSupply.click()");
    await host.wait("!document.querySelector('.supply-line.orange')");
    await guest.read("restart.click();exitPrompt.querySelector('.primary').click()");
    await guest.wait("!document.body.classList.contains('playing') && !document.getElementById('rooms').hidden");
    assert.deepEqual(browsers.flatMap(b => b.runtimeErrors), []);
    // Exercise the public site's join form without relying on a camera or clipboard.
    const publicSite = browsers[1].pageUrl;
    await guest.client.send("Page.navigate", { url: publicSite });
    await guest.wait("document.getElementById('lanEntry') && document.querySelector('[data-node=G].orange')");
    await guest.read("lanEntry.click(); lanAddress.value='javascript:alert(1)'; lanJoin.requestSubmit()");
    assert.equal(await guest.read("lanAddress.validity.customError"), true);
    const opened = [];
    guest.client.on("Page.windowOpen", ({ url }) => opened.push(url));
    for (const address of [new URL(server.local).host, invitation]) {
        await guest.read("lanAddress.value=" + JSON.stringify(address) + ";lanAddress.oninput();lanJoin.requestSubmit()");
    }
    assert.deepEqual(opened, [server.local + "/", invitation]);
    await guest.read("lanClose.click()");
    await guest.wait(guest.initial);
    assert.deepEqual(browsers.flatMap(b => b.runtimeErrors), []);
    console.log("LAN browser checks passed: invite + QR, ready, opening orders, capture, supplies, reconnect and leave");
} catch (error) {
    for (const { client, runtimeErrors } of browsers) {
        console.log(runtimeErrors, await gameControls(client).read("document.body.innerText.slice(0,450)").catch(() => ""));
    }
    throw error;
} finally {
    await Promise.all(browsers.map(b => b.close()));
    await server.close();
}
