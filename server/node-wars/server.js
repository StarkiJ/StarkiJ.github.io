"use strict";

const http = require("node:http");
const os = require("node:os");
const { BlockList } = require("node:net");
const path = require("node:path");
const { WebSocketServer, WebSocket } = require("ws");
const { createRooms } = require("./rooms.js");
const { loadAssets, game } = require("./assets.js");

function localNetworks() {
    const sources = new BlockList();
    sources.addSubnet("127.0.0.0", 8);
    const candidates = Object.entries(os.networkInterfaces()).flatMap(([name, nets]) =>
        nets.filter(n => n.family === "IPv4" && !n.internal && !n.address.startsWith("169.254."))
            .map(n => {
                const prefix = Number(n.cidr?.split("/")[1]);
                if (prefix > 0) sources.addSubnet(n.address, prefix);
                else sources.addAddress(n.address);
                return { address: n.address, virtual: /virtual|vmware|vEthernet|vpn|docker|tailscale|zerotier/i.test(name) };
            }));
    const addresses = [...new Set(candidates.sort((a, b) => a.virtual - b.virtual).map(n => n.address))];
    return { sources, addresses };
}

const mime = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".jpg": "image/jpeg",
    ".html": "text/html", ".LICENSE": "text/plain", ".txt": "text/plain" };

async function startServer({ host = "127.0.0.1", port = 3000, publicOrigin } = {}) {
    const { files, libs } = loadAssets();
    const rooms = createRooms(libs);
    const external = publicOrigin && new URL(publicOrigin);
    if (external && !["https:", "http:"].includes(external.protocol)) throw Error("无效 PUBLIC_ORIGIN");
    const validHosts = new Set();
    const localNets = localNetworks();
    const allowed = req => validHosts.has(req.headers.host) &&
        (external || localNets.sources.check(req.socket.remoteAddress));
    const server = http.createServer((req, res) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Referrer-Policy", "no-referrer");
        if (!allowed(req)) return res.writeHead(403).end();
        const wsOrigin = (external?.protocol === "https:" ? "wss://" : "ws://") + req.headers.host;
        res.setHeader("Content-Security-Policy", "default-src 'self'; object-src 'none'; base-uri 'none'; " +
            "frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' " + wsOrigin);
        if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405).end();
        const route = req.url.split("?")[0];
        if (route === "/" || route === "/index.html" || route === game || route === game + "index.html") {
            const params = new URLSearchParams(req.url.slice(route.length));
            if (!params.has("solo")) params.set("lan", "1");
            const target = game + "?" + params;
            if (req.url !== target) return res.writeHead(302, { Location: target }).end();
        }
        const body = files.get(route);
        if (!body) return res.writeHead(404).end();
        const type = route === game ? "text/html" : mime[path.extname(route)] ?? "application/octet-stream";
        res.writeHead(200, { "Content-Type": type + "; charset=utf-8", "Content-Length": body.length });
        res.end(body);
    });

    const ws = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
    server.on("upgrade", (req, socket, head) => {
        const origin = external?.origin ?? "http://" + req.headers.host;
        if (req.url !== "/ws" || !allowed(req) || req.headers.origin !== origin ||
            ws.clients.size >= 100) return socket.destroy();
        ws.handleUpgrade(req, socket, head, client => ws.emit("connection", client, req));
    });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, resolve);
    });
    port = server.address().port;
    const local = "http://127.0.0.1:" + port;
    const interfaces = host === "0.0.0.0" ? localNets.addresses : [host];
    const links = external ? [external.origin] : interfaces.map(ip => new URL("http://" + ip + ":" + port).origin);
    if (!links.length) links.push(local);
    const origins = external ? links : [...links, local, "http://localhost:" + port];
    for (const origin of origins) validHosts.add(new URL(origin).host);

    ws.on("connection", (client, req) => {
        let remaining = 60;
        let reset = performance.now();
        const peer = {
            send(data) {
                if (client.readyState !== WebSocket.OPEN) return;
                if (client.bufferedAmount > 512 * 1024) return client.terminate();
                client.send(JSON.stringify(data));
            }
        };
        client.alive = true;
        client.on("pong", () => { client.alive = true; });
        client.on("error", () => client.terminate());
        client.on("close", () => rooms.disconnect(peer, performance.now()));
        client.on("message", (data, binary) => {
            const now = performance.now();
            if (now - reset >= 1000) { remaining = 60; reset = now; }
            if (binary || --remaining < 0) return client.close(1008);
            let msg;
            try { msg = JSON.parse(data); } catch { return client.close(1007); }
            rooms.receive(peer, msg, now);
        });
        const here = "http://" + req.headers.host;
        peer.send({ type: "hello", origins: links.includes(here) ? [here] : links });
        rooms.connect(peer);
    });
    const tick = setInterval(() => rooms.advance(performance.now()), 1000 / 60);
    const heartbeat = setInterval(() => {
        for (const client of ws.clients) {
            if (!client.alive) client.terminate();
            else { client.alive = false; client.ping(); }
        }
    }, 10000);
    return {
        local, links,
        close() {
            clearInterval(tick);
            clearInterval(heartbeat);
            for (const client of ws.clients) client.terminate();
            ws.close();
            return new Promise(resolve => server.close(resolve));
        }
    };
}

module.exports = { startServer };
