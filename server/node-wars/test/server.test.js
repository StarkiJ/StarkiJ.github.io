"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const WebSocket = require("ws");
const { startServer } = require("../server.js");
const { createRooms } = require("../rooms.js");
const { Match, battlefield } = require("../match.js");
const { loadAssets } = require("../assets.js");

const { libs } = loadAssets();

function connect(rooms) {
    const inbox = [];
    const p = {
        send(data) { inbox.push(structuredClone(data)); },
        last(type) { return inbox.findLast(m => m.type === type); },
        request(type, data = {}, now = 0) { rooms.receive(p, { type, ...data }, now); }
    };
    rooms.connect(p);
    return p;
}

test("four independent seats, private opening orders, server identity and cooldown", () => {
    const rooms = createRooms(libs);
    const host = connect(rooms);
    host.request("create", { name: "A" });
    const { id } = host.last("seat");
    const settings = { level: "normal", interval: 0.2, map: { id: "first-encounter", sideCount: 4 } };
    host.request("settings", settings);
    const guests = ["G", "B", "F"].map(name => {
        const guest = connect(rooms);
        guest.request("join", { id, name });
        return guest;
    });
    const [orange, purple] = guests;
    const extra = connect(rooms);
    extra.request("join", { id, name: "extra" });
    assert.match(extra.last("error").message, /已满/);
    orange.request("start");
    assert.match(orange.last("error").message, /房主/);
    host.request("start");
    assert.equal(host.last("frame"), undefined);
    guests.forEach(g => g.request("ready"));
    host.request("settings", { ...settings, map: { id: "triad" } });
    assert.match(host.last("error").message, /席位/);
    host.request("start");
    assert.equal(host.last("frame").remaining, 3000);
    const command = { action: "send", side: "blue", from: "A", to: "C", ratio: 50, tick: 98765 };
    orange.request("order", command);
    assert.match(orange.last("error").message, /己方/);
    host.request("order", { ...command, from: { toString: null } });
    assert.match(host.last("error").message, /己方/);
    host.request("order", command);
    assert.equal(orange.last("opening"), undefined);
    purple.request("order", { ...command, from: "B", to: "D" });
    orange.request("order", { ...command, from: "G", to: "E" });
    guests[2].request("order", { ...command, from: "F", to: "D" });
    rooms.advance(2999);
    assert.equal(orange.last("frame").state.tick, 0);
    rooms.advance(3100);
    const snapshot = orange.last("frame").state;
    assert.deepEqual(snapshot.armies.map(a => [a.side, a.start, a.troops]), snapshot.sides.map(s => [s, 0, 15]));
    assert.deepEqual(host.last("frame").state, snapshot);
    host.request("order", command);
    assert.match(host.last("error").message, /冷却/);
    rooms.advance(3200);
    host.request("order", command);
    rooms.advance(3300);
    assert.equal(orange.last("frame").state.armies.length, 5);
    assert.equal(orange.last("frame").state.armies[4].start, 6);
});

test("reconnection retains seat, explicit leave and grace expiry transfer ownership, empty rooms disappear", () => {
    const rooms = createRooms(libs);
    const host = connect(rooms);
    host.request("create", { name: "one" });
    const { id, token } = host.last("seat");
    const guest = connect(rooms);
    guest.request("join", { id, name: "two" });
    assert.ok(!JSON.stringify(guest.last("room")).includes(token));
    guest.request("ready");
    host.request("start");
    rooms.disconnect(host, 100);
    const replacement = connect(rooms);
    replacement.request("resume", { id, token: "someone" });
    assert.ok(replacement.last("left"));
    replacement.request("resume", { id, token }, 1000);
    assert.equal(replacement.last("frame").remaining, 2000);
    assert.equal(replacement.last("seat").side, "blue");
    rooms.disconnect(replacement, 1001);
    for (let t = 2000; t <= 31000; t += 1000) rooms.advance(t);
    assert.equal(guest.last("room").players.length, 2);
    rooms.advance(32000);
    assert.equal(guest.last("room").players.length, 1);
    assert.ok(guest.last("room").players[0].host);
    rooms.advance(32100); // The next normal AI turn starts on tick 870.
    assert.ok(guest.last("frame").state.armies.some(army => army.side === "blue"));
    guest.request("leave");
    assert.deepEqual(guest.last("list").rooms, []);
});

test("AI continues after blue falls, records separate peaks, resolves the whole board", () => {
    const field = battlefield(libs, { id: "triad" });
    const match = new Match({ field, interval: 0.2, level: "normal" }, 0);
    const { nodes } = match.state;
    Object.assign(nodes.A, { owner: null, troops: 0 });
    match.advance(3100, []);
    assert.equal(match.defeats.blue, 1);
    assert.equal(match.state.result, null);
    for (const node of Object.values(nodes)) Object.assign(node, { owner: "orange", troops: 5 });
    match.advance(3200, []);
    assert.equal(match.state.result, "orange");
    assert.equal(match.peaks.orange.nodes, 25);
    assert.equal(match.peaks.blue.nodes, 1);
});

test("random recipe, no supplied graph, AI fills open seats and host can rematch", () => {
    const rooms = createRooms(libs);
    const host = connect(rooms);
    host.request("create", { name: "one" });
    host.request("settings", { level: "easy", interval: 0, map: {
        id: "random", version: 1, sideCount: 3, density: "dense", seed: 42, nodeCount: 10, nodes: []
    } });
    assert.equal(host.last("room").map.nodes.length, 10);
    host.request("settings", { level: "normal", interval: 0.2, map: { id: "first-encounter" } });
    host.request("start");
    for (let t = 4000; t < 240000 && !host.last("frame").state.result; t += 1000) rooms.advance(t);
    assert.equal(host.last("frame").state.result, "orange");
    host.request("rematch");
    assert.equal(host.last("room").playing, false);
    host.request("start");
    assert.equal(host.last("frame").state.tick, 0);
});

test("HTTP serves the manifest only, preserves invitation URLs, checks WebSocket origins", async t => {
    const server = await startServer({ port: 0 });
    t.after(() => server.close());
    const url = server.local;
    const res = await fetch(url + "/?room=123456");
    assert.match(res.url, /games\/node-wars\/\?room=123456$/);
    assert.match(await res.text(), /id="lobby"/);
    for (const path of ["/tools/offer-compare/data/private.json", "/.git/config", "/server/node-wars/launch.js"]) {
        assert.equal((await fetch(url + path)).status, 404);
    }
    const socket = new WebSocket(url.replace("http:", "ws:") + "/ws", { origin: "https://example.org" });
    await once(socket, "error");
    const good = new WebSocket(url.replace("http:", "ws:") + "/ws", { origin: url });
    const [message] = await once(good, "message");
    assert.deepEqual(JSON.parse(message), { type: "hello", origins: [url] });
    good.close();
});

test("proxy mode advertises the configured HTTPS origin and accepts the same WebSocket protocol", async t => {
    const origin = "https://play.example.com";
    const server = await startServer({ port: 0, publicOrigin: origin });
    t.after(() => server.close());
    const socket = new WebSocket(server.local.replace("http:", "ws:") + "/ws", {
        origin, headers: { Host: "play.example.com" }
    });
    const [message] = await once(socket, "message");
    assert.deepEqual(JSON.parse(message), { type: "hello", origins: [origin] });
    socket.close();
});
