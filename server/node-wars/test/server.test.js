"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const WebSocket = require("ws");
const { startServer } = require("../server.js");
const { createRooms } = require("../rooms.js");
const Match = require("../../../games/node-wars/src/core/match.js");
const { paces } = require("../../../games/node-wars/src/core/ai.js");
const maps = require("../../../games/node-wars/src/maps/maps.js");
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

function createRoom() {
    const rooms = createRooms(libs);
    const host = connect(rooms);
    host.request("create", { name: "A" });
    const { id, token } = host.last("seat");
    return { rooms, host, id, token };
}

test("four independent seats, private opening orders, server identity and cooldown", () => {
    const { rooms, host, id } = createRoom();
    host.request("map", { map: { id: "first-encounter", sideCount: 4 } });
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
    host.request("map", { map: { id: "triad" } });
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

test("seats follow players across settings and map changes, only absent sides are reassigned", () => {
    const { rooms, host, id, token } = createRoom();
    const guest = connect(rooms);
    const changeMap = sideCount => host.request("map", { map: { id: "first-encounter", sideCount } });
    host.request("settings", { pace: paces.hard, commandInterval: 0.5 });
    changeMap(4);
    host.request("side", { side: "rose" });
    assert.deepEqual(host.last("seat"), { type: "seat", id, token, side: "rose" });
    guest.request("join", { id, name: "two" });
    assert.equal(guest.last("seat").side, "blue");
    guest.request("ready");
    guest.request("side", { side: "purple" });
    assert.equal(guest.last("room").players[1].ready, false);
    host.request("side", { side: "__proto__" });
    assert.match(host.last("error").message, /无效阵营/);
    changeMap(4);
    assert.deepEqual(host.last("room").players.map(p => p.side), ["rose", "purple"]);
    changeMap(3);
    assert.deepEqual(host.last("room").players.map(p => p.side), ["blue", "purple"]);
    guest.request("side", { side: "orange" });
    host.request("side", { side: "purple" });
    changeMap(2);
    assert.deepEqual(guest.last("room").pace, paces.hard);
    assert.equal(guest.last("room").commandInterval, 0.5);
    assert.deepEqual(host.last("room").players.map(p => p.side), ["blue", "orange"]);
    assert.equal(host.last("seat").side, "blue");
});

test("swaps require current consent, preserve identity and cannot take a disconnected or active seat", () => {
    const { rooms, host, id, token } = createRoom();
    const guest = connect(rooms);
    guest.request("join", { id, name: "two" });
    const guestToken = guest.last("seat").token;
    const ask = () => {
        host.request("side", { side: "orange" });
        return guest.last("room").swap.id;
    };
    guest.request("ready");
    const first = ask();
    host.request("swap", { id: first, accept: true });
    assert.match(host.last("error").message, /仅对方/);
    host.request("start");
    assert.equal(host.last("frame"), undefined);
    guest.request("swap", { id: first, accept: false });
    assert.equal(guest.last("room").swap, null);
    const next = ask();
    guest.request("swap", { id: first, accept: true });
    assert.equal(guest.last("seat").side, "orange");
    guest.request("swap", { id: next, accept: true });
    assert.deepEqual(guest.last("seat"), { type: "seat", id, token: guestToken, side: "blue" });
    assert.deepEqual(host.last("seat"), { type: "seat", id, token, side: "orange" });
    assert.deepEqual(guest.last("room").players.map(p => [p.host, p.ready]), [[true, true], [false, false]]);
    guest.request("side", { side: "orange" });
    rooms.advance(20000);
    assert.equal(host.last("room").swap, null);
    rooms.disconnect(guest, 20000);
    host.request("side", { side: "blue" }, 20100);
    assert.match(host.last("error").message, /重连/);
    const back = connect(rooms);
    back.request("resume", { id, token: guestToken }, 20200);
    assert.equal(back.last("seat").side, "blue");
    back.request("ready");
    host.request("start", {}, 21000);
    host.request("side", { side: "blue" });
    assert.match(host.last("error").message, /开战/);
    host.request("order", { side: "blue", action: "send", from: "A", to: "B", ratio: 50 });
    assert.match(host.last("error").message, /己方/);
    host.request("order", { action: "send", from: "G", to: "E", ratio: 50 });
    rooms.advance(24100);
    assert.deepEqual(host.last("frame").state.armies.map(a => a.side), ["orange"]);
});

test("only the host can set valid timings before the start, guests see the change and ready again", () => {
    const { rooms, host, id } = createRoom();
    const guest = connect(rooms);
    guest.request("join", { id, name: "B" });
    guest.request("ready");
    const initial = guest.last("room");
    assert.deepEqual(initial.pace, { level: "normal", first: 0, interval: 30 });
    assert.equal(initial.commandInterval, 0.2);
    const pace = { level: "easy", first: 150, interval: 0 };
    guest.request("settings", { commandInterval: 0, pace });
    assert.match(guest.last("error").message, /房主/);
    for (const invalid of [
        { commandInterval: 0.05 }, { commandInterval: 2.1 }, { pace: null },
        ...[{ level: "bad" }, { first: 1 }, { first: -3 }, { first: 153 }, { interval: "30" }, { interval: 151 }]
            .map(fields => ({ pace: { ...pace, ...fields } }))
    ]) {
        host.request("settings", { commandInterval: 0, pace, ...invalid });
        assert.match(host.last("error").message, /无效设置/);
        assert.equal(guest.last("room"), initial);
    }
    host.request("settings", { commandInterval: 0, pace: { ...pace, start: 1 } });
    assert.deepEqual(guest.last("room").pace, pace);
    assert.equal(guest.last("room").commandInterval, 0);
    assert.equal(guest.last("room").players[1].ready, false);
    guest.request("ready");
    host.request("start");
    host.request("settings", { commandInterval: 2, pace: initial.pace });
    assert.match(host.last("error").message, /已经开始/);
    assert.equal(host.last("frame").state.commandTicks, 0);
});

test("room AI follows custom opening and cadence after the countdown, including zero timings", () => {
    for (const [first, interval, commandInterval, starts] of [
        [12, 21, 0.2, [12, 33]], [0, 0, 0.3, [0, 9]], [0, 0, 0, [0, 1]]
    ]) {
        const { rooms, host } = createRoom();
        host.request("settings", { pace: { level: "normal", first, interval }, commandInterval });
        host.request("start");
        rooms.advance(3000);
        assert.equal(host.last("frame").state.tick, 0);
        for (let time = 3100; time <= 4200; time += 100) rooms.advance(time);
        const { armies, commandTicks } = host.last("frame").state;
        assert.equal(commandTicks, commandInterval * 30);
        assert.deepEqual(armies.slice(0, 2).map(army => army.start), starts);
    }
});

test("a local match and a room produce identical frames for the same seat and commands", () => {
    const { rooms, host } = createRoom();
    host.request("side", { side: "orange" });
    host.request("start");
    const local = new Match(maps.build(libs.graphlib), { players: ["orange"] });
    host.request("order", { action: "send", from: "G", to: "F", ratio: 100 });
    const commands = new Map([
        [0, { action: "send", from: "G", to: "E", ratio: 50 }],
        [6, { action: "supply", from: "G", to: "E" }],
        [90, { action: "stop", from: "G" }]
    ]);
    for (let tick = 0; tick < 180; tick += 3) {
        if (commands.has(tick)) {
            const cmd = commands.get(tick);
            assert.ok(local.submit("orange", cmd).order);
            host.request("order", cmd);
        }
        for (let i = 0; i < 3; i++) local.step();
        rooms.advance(3000 + (tick + 3) * 1000 / 30);
        const { state } = host.last("frame");
        for (const key of Object.keys(state)) assert.deepEqual(state[key], local.state[key], key);
    }
    assert.equal(host.last("error"), undefined);
});

test("either seat can play against a computer and keep its side on rematch", () => {
    for (const [player, computer] of [["orange", "blue"], ["blue", "orange"]]) {
        const { rooms, host } = createRoom();
        if (player !== "blue") host.request("side", { side: player });
        host.request("start");
        for (let t = 4000; t < 240000 && !host.last("frame").state.result; t += 1000) rooms.advance(t);
        const { result, peaks, defeats, highlights } = host.last("frame").state;
        assert.equal(result, computer);
        assert.equal(peaks[computer].nodes, 7);
        assert.equal(peaks[player].nodes, 1);
        assert.ok(defeats[player]);
        assert.ok(highlights.some(event => event.side === computer && event.type === "income"));
        host.request("rematch");
        assert.equal(host.last("room").players[0].side, player);
        assert.equal(host.last("room").playing, false);
        host.request("start");
        assert.equal(host.last("frame").state.tick, 0);
        assert.equal(host.last("frame").state.highlights, undefined);
    }
});

test("reconnection retains seat, explicit leave and grace expiry transfer ownership, empty rooms disappear", () => {
    const { rooms, host, id, token } = createRoom();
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

test("the server generates a random map from the recipe and ignores supplied nodes", () => {
    const { host } = createRoom();
    host.request("map", { map: {
        version: 1, sideCount: 3, density: "dense", seed: 42, nodeCount: 10, nodes: []
    } });
    assert.equal(host.last("room").map.nodes.length, 10);
    host.request("start");
    assert.equal(Object.keys(host.last("frame").state.nodes).length, 10);
});

test("HTTP serves the manifest only, preserves invitation URLs, checks WebSocket origins", async t => {
    const server = await startServer({ port: 0 });
    t.after(() => server.close());
    const url = server.local;
    const res = await fetch(url + "/?room=123456");
    const address = new URL(res.url);
    assert.equal(address.searchParams.get("room"), "123456");
    assert.equal(address.searchParams.get("lan"), "1");
    const lan = await res.text();
    const solo = await (await fetch(url + "/?solo=1")).text();
    assert.equal(lan, solo);
    assert.match(lan, /src="\.\/src\/ui\/game\.js"/);
    assert.match(await (await fetch(url + "/games/node-wars/lobby.html")).text(), /id="lobby"/);
    for (const path of ["/tools/offer-compare/data/examples.json", "/.git/config", "/server/node-wars/launch.js"]) {
        assert.equal((await fetch(url + path)).status, 404);
    }
    const socket = new WebSocket(url.replace("http:", "ws:") + "/ws", { origin: "https://example.org" });
    await once(socket, "error");
    const good = new WebSocket(url.replace("http:", "ws:") + "/ws", { origin: url });
    const [message] = await once(good, "message");
    assert.deepEqual(JSON.parse(message), { type: "hello", origins: [url] });
    assert.match(await (await fetch(url + "/licenses.txt")).text(), /ws\.LICENSE/);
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
