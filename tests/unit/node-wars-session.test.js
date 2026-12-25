const { test } = require("node:test");
const assert = require("node:assert/strict");
const { d3, graphlib } = require("../../games/node-wars/src/libraries.js").loadLibraries();
const clock = require("../../games/node-wars/src/clock.js");
const { defaultSettings } = require("../../games/node-wars/src/core/rules.js");
const engine = require("../../games/node-wars/src/core/engine.js");
const ai = require("../../games/node-wars/src/core/ai.js");
const Match = require("../../games/node-wars/src/core/match.js");
const maps = require("../../games/node-wars/src/maps/maps.js");
const preferences = require("../../games/node-wars/src/preferences.js");

const first = maps.build(graphlib);
const send = { action: "send", from: "A", to: "B", side: "blue", ratio: 50, sequence: 0, tick: 0 };

function driver(step) {
    let now = 0;
    let next;
    let frame = 0;
    const timer = clock.create(step, fraction => assert.ok(fraction >= 0 && fraction < 1), {
        performance: { now: () => now },
        requestAnimationFrame(callback) {
            assert.equal(next, undefined, "only one outstanding frame");
            next = callback;
            return frame++;
        },
        cancelAnimationFrame() { next = undefined; }
    });
    return {
        timer,
        advance(ms, render = true) {
            now += ms;
            if (!render || !next) return;
            const callback = next;
            next = undefined;
            callback(now);
        },
        running: () => !!next
    };
}

test("Node Wars | exact fixed steps at 30, 60, 120 Hz and irregular intervals", () => {
    for (const frames of [30, 60, 120, null]) {
        for (const speed of [1, 2]) {
            const state = engine.create(first);
            const { timer, advance } = driver(() => {
                engine.step(state, first, state.tick ? [] : [send]);
            });
            if (speed === 2) timer.toggle();
            advance(2000);
            assert.equal(state.tick, 0);
            timer.start();
            timer.start();
            for (let s = 1; s <= 2 / speed; s++) {
                const times = frames ? Array(frames).fill(1000 / frames) : [13, 187, 1, 3, 42, 754];
                times.forEach(ms => advance(ms));
                assert.equal(state.tick, 30 * speed * s);
            }
            assert.deepEqual([state.nodes.A.troops, state.nodes.B.troops, state.nextId], [17, 15, 2]);
            assert.ok(timer.fraction < 1e-7);
            timer.reset();
            assert.equal(timer.speed, 1);
            advance(2000);
            assert.equal(state.tick, 60);
        }
    }
});

test("Node Wars | mid-frame toggles and pause preserve fractional time, supply and AI cadence", () => {
    const match = new Match(first, { players: ["blue"] });
    const { state } = match;
    const reference = engine.create(first);
    const issuedAt = [];
    const departures = [];
    const orders = tick => tick === 0 ? [{ ...send, action: "supply" }] : tick === 30 ? [{ ...send, tick }] : [];
    const { timer, advance } = driver(() => {
        for (const command of orders(state.tick)) assert.ok(match.submit("blue", command).order);
        const bots = ai.decide(reference, first, defaultSettings.pace, ["orange"]);
        if (bots.length) issuedAt.push(state.tick);
        const events = match.step();
        for (const e of events) if (e.type === "depart" && e.army.side === "blue") departures.push([e.army.start, e.army.troops]);
        engine.step(reference, first, [...orders(reference.tick), ...bots]);
        assert.deepEqual(state, reference);
    });
    timer.start();
    advance(985);
    advance(5, false);
    timer.toggle();
    assert.equal(state.tick, 29);
    assert.ok(Math.abs(timer.fraction - .7) < 1e-7);
    advance(5);
    assert.equal(state.tick, 30);
    advance(7);
    timer.stop();
    advance(2400);
    assert.equal(state.tick, 30);
    timer.start();
    advance(493, false);
    timer.toggle();
    assert.equal(state.tick, 60);
    advance(3100);
    assert.equal(state.tick, 153);
    assert.deepEqual(issuedAt, [0, 30, 60, 90, 120]);
    assert.deepEqual(departures, [[30, 15], [60, 16], [90, 1], [120, 1], [150, 1]]);
});

test("Node Wars | changing controller drops queued input and only stops the computer's routes on downgrade", () => {
    const match = new Match(first, { players: ["orange", "blue"], pace: ai.paces.hard, commandInterval: 0 });
    assert.equal(match.started, false);
    assert.ok(match.submit("orange", { action: "supply", from: "G", to: "E" }).order);
    assert.ok(match.submit("blue", { action: "supply", from: "A", to: "B" }).order);
    assert.equal(match.started, true);
    match.step();
    assert.ok(match.submit("blue", send).order);
    match.release("blue");
    assert.ok(match.submit("blue", send).error);
    match.configure({ pace: ai.paces.normal, commandInterval: 0.2 });
    assert.deepEqual(match.step().map(e => [e.type, e.side]), [["stop", "blue"]]);
    assert.equal(match.state.nodes.G.supply.to, "E");
    assert.equal(match.state.nodes.A.supply, undefined);
    assert.equal(match.state.commandTicks, 6);
});

test("Node Wars | a long frame stops at the first terminal step", () => {
    let steps = 0;
    const clock = driver(() => ++steps === 3);
    clock.timer.start();
    clock.advance(1000);
    clock.advance(1000);
    assert.equal(steps, 3);
    assert.equal(clock.running(), false);
});

const dense = { version: 1, seed: 42, nodeCount: 50, sideCount: 4, density: "dense" };

test("Node Wars | strategies and independent timing values round-trip in three-tick increments", () => {
    let raw;
    const host = { localStorage: { getItem: () => raw, setItem: (_, value) => { raw = value; } } };
    const levels = Object.keys(ai.paces);
    for (let i = 0; i <= 50; i++) {
        const commandInterval = Math.min(i, 20) / 10;
        const level = levels[i % levels.length];
        const pace = { level, first: i * 3, interval: (50 - i) * 3 };
        preferences.save({ map: maps.firstMap, ratio: 50, commandInterval, pace }, host);
        const restored = preferences.read(host);
        assert.deepEqual(restored.pace, pace);
        assert.equal(restored.commandInterval, commandInterval);
        assert.equal(engine.create(first, restored).commandTicks, Math.min(i, 20) * 3);
    }
    function readPace(firstDelay, interval, level) {
        raw = JSON.stringify({ version: 1, firstDelay, interval, level });
        return preferences.read(host).pace;
    }
    for (const invalid of [null, "harder", "__proto__", ["hard"]]) {
        assert.deepEqual(readPace(3, 4, invalid), { first: 90, interval: 120, level: "normal" });
    }
    for (const invalid of [null, "1", -0.1, 1.15, 5.1]) {
        assert.deepEqual(readPace(2, invalid, "hard"), { first: 60, interval: 30, level: "hard" });
        assert.deepEqual(readPace(invalid, 0.7, "easy"), { first: 0, interval: 21, level: "easy" });
    }
});

test("Node Wars | preferences round-trip only applied options and map parameters", () => {
    let raw;
    const host = { d3, graphlib, localStorage: {
        getItem: () => raw,
        setItem(key, data) { assert.equal(key, preferences.key); raw = data; }
    } };
    const defaults = { side: "blue", ratio: 50, ...defaultSettings, map: maps.firstMap };
    for (raw of [undefined, "bad", "null", '{"version":2,"ratio":25}', '{"version":1,"ratio":0,"map":{"id":"missing"}}']) {
        assert.deepEqual(preferences.read(host), defaults);
    }
    for (const map of [{ ...dense, nodeCount: 51 }, { ...dense, version: 2 }, { ...dense, density: ["dense"] }]) {
        raw = JSON.stringify({ version: 1, firstDelay: 5, interval: 3, ratio: 75, map });
        assert.deepEqual(preferences.read(host), { ...defaults, ratio: 75, pace: { level: "normal", first: 150, interval: 90 } });
    }
    raw = JSON.stringify({ version: 1, firstDelay: 1.55, interval: 12, ratio: "25", map: dense });
    const settings = preferences.read(host);
    assert.deepEqual(settings.pace, defaultSettings.pace);
    assert.equal(settings.ratio, 50);
    assert.equal(settings.map.edges.length, 95);
    assert.equal(engine.create(maps.build(graphlib, settings.map)).seed, dense.seed);
    preferences.save({ ...settings, ratio: 100, pace: ai.paces.hard, speed: 2 }, host);
    assert.deepEqual(JSON.parse(raw), { version: 1, side: "blue", ratio: 100, level: "hard", firstDelay: 1, interval: 1, commandInterval: 0.2, map: dense });
    assert.deepEqual(preferences.read(host).pace, ai.paces.hard);
    for (const commandInterval of [null, "0", -1, 0.15, 2.1]) {
        raw = JSON.stringify({ version: 1, ratio: 25, commandInterval });
        assert.deepEqual(preferences.read(host), { ...defaults, ratio: 25 });
    }
    preferences.save({ ...defaults, side: "purple", map: { ...first, spawns: maps.starts[4] } }, host);
    const restored = preferences.read(host);
    assert.deepEqual(restored.map.spawns, maps.starts[4]);
    assert.equal(restored.side, "purple");
    for (const side of ["purple", "__proto__", ["orange"], null]) {
        raw = JSON.stringify({ version: 1, side, map: { id: "first-encounter", sideCount: 2 } });
        assert.equal(preferences.read(host).side, "blue");
    }
    const blocked = { get localStorage() { throw new Error("denied"); } };
    assert.deepEqual(preferences.read(blocked), defaults);
    assert.doesNotThrow(() => preferences.save(settings, blocked));
});
