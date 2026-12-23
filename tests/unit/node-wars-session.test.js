const { test } = require("node:test");
const assert = require("node:assert/strict");
const libs = require("../helpers/node-wars-libraries.js").loadLibraries();
const clock = require("../../games/node-wars/src/clock.js");
const engine = require("../../games/node-wars/src/core/engine.js");
const ai = require("../../games/node-wars/src/core/ai.js");
const maps = require("../../games/node-wars/src/maps/maps.js");
const preferences = require("../../games/node-wars/src/preferences.js");

const first = maps.build(libs.graphlib);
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
    const state = engine.create(first);
    const reference = engine.create(first);
    const decisions = [];
    const departures = [];
    const orders = tick => tick === 0 ? [{ ...send, action: "supply" }] : tick === 30 ? [{ ...send, tick }] : [];
    const { timer, advance } = driver(() => {
        const bots = ai.decide(state, first);
        if (bots.length) decisions.push(state.tick);
        const events = engine.step(state, first, [...orders(state.tick), ...bots]);
        for (const e of events) if (e.type === "depart" && e.army.side === "blue") departures.push([e.army.start, e.army.troops]);
        engine.step(reference, first, [...orders(reference.tick), ...ai.decide(reference, first)]);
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
    assert.deepEqual(decisions, [30, 90, 150]);
    assert.deepEqual(departures, [[30, 15], [60, 16], [90, 1], [120, 1], [150, 1]]);
});

for (const [level, end] of [["normal", 7235], ["hard", 4115]]) {
    test("Node Wars | triad 1× and 2× agree at every step and end once on " + level, () => {
        const map = maps.build(libs.graphlib, maps.presets.find(m => m.id === "triad"));
        const [a, b] = [engine.create(map), engine.create(map)];
        const orders = state => state.tick ? ai.decide(state, map, ai.paces[level]) : [send];
        let endings = 0;
        const slow = driver(() => {
            engine.step(a, map, orders(a));
            return a.result;
        });
        const fast = driver(() => {
            assert.deepEqual(orders(a), orders(b));
            slow.advance(1000 / 30);
            const events = engine.step(b, map, orders(b));
            endings += events.filter(e => e.type === "end").length;
            assert.deepEqual(a, b);
            return b.result;
        });
        fast.timer.toggle();
        slow.timer.start();
        fast.timer.start();
        fast.advance(130000);
        fast.advance(130000);
        assert.deepEqual([b.tick, b.result, endings, fast.running(), slow.running()], [end, "defeat", 1, false, false]);
    });
}

const dense = { version: 1, seed: 42, nodeCount: 50, sideCount: 4, density: "dense" };

test("Node Wars | preferences round-trip only applied options and map parameters", () => {
    let raw;
    const host = { d3: libs.d3, graphlib: libs.graphlib, localStorage: {
        getItem: () => raw,
        setItem(key, data) { assert.equal(key, preferences.key); raw = data; }
    } };
    const defaults = { ratio: 50, pace: ai.paces.normal, map: maps.firstMap };
    for (raw of [undefined, "bad", "null", '{"version":2,"ratio":25}', '{"version":1,"ratio":0,"map":{"id":"missing"}}']) {
        assert.deepEqual(preferences.read(host), defaults);
    }
    for (const map of [{ ...dense, nodeCount: 51 }, { ...dense, version: 2 }, { ...dense, density: ["dense"] }]) {
        raw = JSON.stringify({ version: 1, firstDelay: 8, interval: 3, ratio: 75, map });
        assert.deepEqual(preferences.read(host), { ...defaults, ratio: 75, pace: { level: "normal", first: 240, interval: 90 } });
    }
    raw = JSON.stringify({ version: 1, firstDelay: 1.5, interval: 12, ratio: "25", map: dense });
    const settings = preferences.read(host);
    assert.equal(settings.pace, ai.paces.normal);
    assert.equal(settings.ratio, 50);
    assert.equal(settings.map.edges.length, 95);
    preferences.save({ ...settings, ratio: 100, pace: ai.paces.hard, speed: 2 }, host);
    assert.deepEqual(JSON.parse(raw), { version: 1, ratio: 100, firstDelay: 1, interval: 1, map: dense });
    assert.equal(preferences.read(host).pace, ai.paces.hard);
    preferences.save({ ...defaults, map: { ...first, spawns: maps.starts[4] } }, host);
    assert.deepEqual(preferences.read(host).map.spawns, maps.starts[4]);
    const blocked = { get localStorage() { throw new Error("denied"); } };
    assert.deepEqual(preferences.read(blocked), defaults);
    assert.doesNotThrow(() => preferences.save(settings, blocked));
});
