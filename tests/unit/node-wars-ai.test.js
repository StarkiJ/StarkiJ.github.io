const { test } = require("node:test");
const assert = require("node:assert/strict");
const { graphlib } = require("../../games/node-wars/src/libraries.js").loadLibraries();
const { run } = require("../../scripts/node-wars.js");
const maps = require("../../games/node-wars/src/maps/maps.js");
const engine = require("../../games/node-wars/src/core/engine.js");
const rules = require("../../games/node-wars/src/core/rules.js");
const ai = require("../../games/node-wars/src/core/ai.js");

function board(points, edges, blue, orange = "A") {
    return maps.build(graphlib, {
        nodes: Object.entries(points).map(([id, [x, y]]) => ({ id, x, y })),
        edges: edges.map(pair => [...pair]), spawns: { blue, orange }
    });
}

function orders(state, map, level) {
    const snapshot = structuredClone(state);
    // Compare strategies on precisely the same decision clock.
    const result = ai.decide(state, map, { first: 30, interval: 30, level }, ["orange"]);
    assert.deepEqual(state, snapshot);
    assert.ok(result.filter(o => o.action !== "stop").length <= 1);
    for (const order of result) {
        if (order.action === "send") assert.ok(rules.dispatch(state, map, order));
        else assert.equal(rules.supplyError(state, map, order), null);
    }
    return result;
}

test("Node Wars | replay uses the same first encounter variants as the picker", () => {
    for (const sideCount of [2, 3, 4]) {
        const config = { map: "first-encounter", sideCount, limit: 1 };
        const { state, summary } = run(config, true);
        assert.deepEqual(summary.spawns, maps.starts[sideCount]);
        assert.equal(state.sides.length, sideCount);
        for (const [side, id] of Object.entries(maps.starts[sideCount])) assert.equal(state.nodes[id].owner, side);
    }
});

test("Node Wars | distance, access to further roads and threatened neighbors change priorities", () => {
    const map = board({ A: [0, 0], B: [4, 0], C: [0, 6], D: [9, 6], E: [14, 6] },
        ["AB", "AC", "CD", "DE"], "E");
    const state = engine.create(map);
    state.tick = 30;
    assert.equal(orders(state, map, "easy")[0].to, "B");
    assert.equal(orders(state, map, "normal")[0].to, "C");
    Object.assign(state.nodes.C, { owner: "orange", troops: 1 });
    state.armies.push({ side: "blue", from: "D", to: "C", troops: 12, start: 2, arrival: 110 });
    assert.equal(orders(state, map, "easy")[0].to, "B");
    assert.equal(orders(state, map, "normal")[0].to, "C");
});

test("Node Wars | zero delay starts with the player and zero interval still respects command cooldown", () => {
    for (const level of Object.keys(ai.paces)) {
        for (const [commandInterval, second] of [[0, 1], [0.2, 6]]) {
            const match = run({ map: "first-encounter", limit: 10, commandInterval,
                bots: { orange: { level, first: 0, interval: 0 } },
                orders: [{ tick: 0, sequence: 0, side: "blue", action: "send", from: "A", to: "B", ratio: 50 }]
            }, true);
            assert.deepEqual(match.departures.map(a => [a.side, a.start]), [["blue", 0], ["orange", 0], ["orange", second]]);
        }
    }
});

test("Node Wars | pace edits respect the opening and only restart a changed interval", () => {
    const map = maps.build(graphlib);
    const state = engine.create(map);
    let pace = ai.paces.easy;
    function decisions(tick, change) {
        state.tick = tick;
        if (change) pace = ai.reschedule(pace, { ...pace, ...change }, tick);
        return ai.decide(state, map, pace, ["orange"]).length;
    }
    assert.equal(decisions(90, { first: 150 }), 0);
    assert.equal(decisions(107, { first: 30, interval: 30 }), 1);
    assert.equal(decisions(108, { first: 240, level: "normal" }), 0);
    assert.equal(pace.level, "normal");
    assert.equal(decisions(137), 1);
    assert.equal(decisions(138, { interval: 60 }), 0);
    assert.equal(decisions(167), 0);
    assert.equal(decisions(198), 1);
    assert.equal(decisions(199, { interval: 0 }), 1);
});

test("Node Wars | early or simultaneous relief counts, a late recapture cannot prevent a loss", () => {
    const map = maps.build(graphlib);
    for (const eta of [null, 90, 95, 96]) {
        const state = engine.create(map);
        state.tick = 30;
        Object.assign(state.nodes.F, { owner: "orange", troops: 4 });
        state.armies.push({ side: "blue", from: "C", to: "F", troops: 10, arrival: 95, start: -1 });
        if (eta) state.armies.push({ side: "orange", from: "D", to: "F", troops: 10, arrival: eta, start: eta - 60 });
        const rescue = orders(state, map, "normal");
        assert.equal(rescue.some(o => o.to === "F"), !eta || eta > 95);
        while (state.tick < 95) engine.step(state, map, state.tick === 30 ? rescue : []);
        assert.equal(state.nodes.F.owner, "orange");
    }
});

test("Node Wars | normal and hard combine two waves, budget production and protect a threatened origin", () => {
    const map = board({ A: [0, 0], B: [5, 0], C: [10, 0] }, ["AB", "BC"], "B");
    function position(defenders) {
        const state = engine.create(map);
        state.tick = 30;
        state.nodes.A.troops = 17;
        Object.assign(state.nodes.C, { owner: "orange", troops: 17 });
        state.nodes.B.troops = defenders;
        return state;
    }
    assert.deepEqual(orders(position(18), map, "easy"), []);
    for (const level of ["normal", "hard"]) {
        // Even the second wave cannot cover the 3 soldiers produced by its arrival.
        assert.deepEqual(orders(position(23), map, level), []);
        const close = position(20);
        assert.equal(orders(close, map, level).length, 1);
        // A second wave delayed one turn by the command interval would only tie.
        engine.setCommandInterval(close, 1.5);
        assert.deepEqual(orders(close, map, level), []);
        const state = position(18);
        const sent = [];
        while (state.tick < 120) {
            const commands = orders(state, map, level);
            sent.push(...commands);
            engine.step(state, map, commands);
        }
        assert.deepEqual(sent.map(o => o.tick), [30, 60]);
        assert.equal(new Set(sent.map(o => o.from)).size, 2);
        assert.equal(state.nodes.B.owner, "orange");
        assert.equal(state.nodes.B.troops, 4);
        const risk = position(18);
        const from = sent[0].from;
        risk.armies.push({ side: "blue", from: "B", to: from, troops: 10, arrival: 50, start: -10 });
        const safer = orders(risk, map, level);
        assert.ok(!safer.some(o => o.from === from && o.ratio === 75));
        while (risk.tick < 50) engine.step(risk, map, risk.tick === 30 ? safer : []);
        assert.equal(risk.nodes[from].owner, "orange");
    }
});

test("Node Wars | the fastest friendly path changes after a relay falls, or stops when cut off", () => {
    const map = board({ A: [0, 0], X: [5, 0], B: [10, 0], D: [15, 0], E: [20, 0], Y: [5, 6], Z: [10, 6] },
        ["AX", "XB", "BD", "DE", "AY", "YZ", "ZD"], "E");
    const state = engine.create(map);
    state.tick = 30;
    for (const node of Object.values(state.nodes)) {
        if (node.id !== "E") node.owner = "orange";
        node.troops = "AE".includes(node.id) ? 100 : 1;
    }
    assert.equal(orders(state, map, "hard")[0].to, "X");
    // B has fallen and its occupier is about to take X too. Without the
    // incoming army X would itself be a valid front requesting support.
    Object.assign(state.nodes.B, { owner: "blue", troops: 100 });
    state.armies.push({ side: "blue", from: "B", to: "X", troops: 20, start: 0, arrival: 60 });
    assert.equal(orders(state, map, "hard")[0].to, "Y");
    Object.assign(state.nodes.Z, { owner: "blue", troops: 100 });
    state.armies.push({ side: "blue", from: "Z", to: "Y", troops: 20, start: 0, arrival: 60 });
    assert.deepEqual(orders(state, map, "hard"), []);
});

test("Node Wars | requested support excludes what is already marching and what the front can supply", () => {
    const map = board({ A: [0, 0], B: [5, 0], C: [10, 0] }, ["AB", "BC"], "C");
    const state = engine.create(map);
    state.tick = 30;
    Object.assign(state.nodes.B, { owner: "orange", troops: 5 });
    assert.equal(orders(state, map, "hard")[0].to, "B");
    state.armies.push({ side: "orange", from: "A", to: "B", troops: 50, arrival: 60, start: 0 });
    assert.deepEqual(orders(state, map, "hard"), []);
    state.armies = [];
    state.nodes.B.troops = 150;
    const [attack] = orders(state, map, "hard");
    assert.deepEqual([attack.from, attack.to], ["B", "C"]);
});

function relayMatch(level) {
    return run({
        map: "line", bots: { orange: level }, limit: 450,
        initial: { A: ["orange", 100], B: ["orange", 1], C: ["orange", 1], D: ["orange", 1], E: ["blue", 100] }
    }, true);
}

test("Node Wars | normal AI moves reserves through friendly relays to the front", () => {
    const { arrivals } = relayMatch("normal");
    assert.ok(arrivals.some(a => a.to === "D" && a.troops > 20));
});

test("Node Wars | hard builds a supply chain, forwards arriving troops and attacks manually", () => {
    const { orders, departures, arrivals } = relayMatch("hard");
    const lines = orders.filter(o => o.action === "supply");
    assert.deepEqual(lines.map(o => o.from + o.to), ["AB", "BC", "CD"]);
    for (const { from, to, tick } of lines) {
        const sent = departures.filter(a => a.from === from);
        assert.ok(sent.length >= 2 && sent.every(a => a.to === to));
        assert.deepEqual(sent.slice(0, 2).map(a => a.start), [tick + rules.HZ, tick + 2 * rules.HZ]);
    }
    assert.ok(arrivals.some(a => a.to === "D" && a.troops >= 99));
    assert.ok(orders.some(o => o.action === "send" && o.from === "D" && o.to === "E"));
});

test("Node Wars | only hard automates safe rear transfers and a rescue cannot wait a second", () => {
    const map = board({ A: [0, 0], B: [5, 0], C: [10, 0] }, ["AB", "BC"], "C");
    const state = engine.create(map);
    state.tick = 30;
    Object.assign(state.nodes.B, { owner: "orange", troops: 5 });
    for (const level of ["easy", "normal", "hard"]) {
        const [order] = orders(state, map, level);
        assert.deepEqual([order.action, order.from, order.to], [level === "hard" ? "supply" : "send", "A", "B"]);
    }
    state.nodes.A.supply = { to: "B", next: 60 };
    assert.deepEqual(orders(state, map, "hard"), []);
    delete state.nodes.A.supply;
    state.armies.push({ side: "blue", from: "C", to: "B", troops: 15, start: 30, arrival: 90 });
    const [rescue] = orders(state, map, "hard");
    assert.deepEqual([rescue.action, rescue.from, rescue.to], ["send", "A", "B"]);
});

test("Node Wars | hard reroutes a small relay, never closes a cycle and stops exposed lines during cooldown", () => {
    const map = board({ A: [0, 0], B: [5, 0], C: [10, 0], D: [15, 0] }, ["AB", "BC", "CD"], "D");
    const state = engine.create(map, { commandInterval: 2 });
    state.tick = 30;
    state.nodes.A.troops = 1;
    Object.assign(state.nodes.B, { owner: "orange", troops: 2, supply: { to: "A", next: 30 } });
    Object.assign(state.nodes.C, { owner: "orange", troops: 1, supply: { to: "B", next: 30 } });
    const blocked = orders(state, map, "hard");
    assert.deepEqual(blocked.map(o => [o.action, o.from]), [["stop", "C"]]);
    delete state.nodes.C.supply;
    const redirect = orders(state, map, "hard");
    assert.deepEqual(redirect.map(o => [o.action, o.from, o.to]), [["supply", "B", "C"]]);
    engine.step(state, map, redirect);
    while (state.tick < 60) engine.step(state, map);
    assert.equal(state.nodes.B.supply.next, 60);
    assert.equal(rules.commandWait(state, "orange"), 30);
    for (const danger of ["inbound", "border", "destination"]) {
        const risk = structuredClone(state);
        if (danger === "inbound") risk.armies.push({ side: "blue", from: "A", to: "B", troops: 5, start: 29, arrival: 89 });
        else risk.nodes[danger === "border" ? "A" : "C"].owner = "blue";
        const stop = orders(risk, map, "hard");
        assert.deepEqual(stop.map(o => [o.action, o.from]), [["stop", "B"]]);
        const events = engine.step(risk, map, stop);
        assert.equal(events.find(e => e.type === "stop").side, "orange");
        assert.ok(!events.some(e => e.type === "depart" || e.type === "reject"));
        assert.equal(risk.lastCommand.orange, 30);
    }
});

test("Node Wars | hard supply orders respect the command interval for both computers", () => {
    const config = { map: "two-fronts", playerSide: null, seed: 17, limit: 3000, commandInterval: 1.5,
        bots: { blue: "hard", orange: { level: "hard", first: 30, interval: 15 } } };
    const match = run(config, true);
    for (const side of ["blue", "orange"]) {
        const actions = match.orders.filter(o => o.side === side && o.action !== "stop");
        assert.ok(actions.some(o => o.action === "supply"));
        assert.ok(actions.every((o, i) => !i || o.tick - actions[i - 1].tick >= 45));
    }
});

test("Node Wars | computers share a snapshot, target rivals and skip eliminated sides", () => {
    const map = maps.build(graphlib, { ...maps.firstMap, spawns: maps.starts[4] });
    const state = engine.create(map);
    const bots = state.sides.slice(1);
    const snapshot = structuredClone(state);
    const decide = () => ai.decide(state, map, rules.defaultSettings.pace, bots);
    assert.deepEqual(decide().map(o => o.side), bots);
    assert.deepEqual(state, snapshot);

    // Purple takes the last rose base at F and surrounds orange at G.
    for (const id of ["E", "F"]) Object.assign(state.nodes[id], { owner: "purple", troops: 1 });
    const commands = decide();
    assert.ok(commands.some(o => o.side === "orange" && state.nodes[o.to].owner === "purple"));
    assert.ok(!commands.some(o => o.side === "rose"));
});

test("Node Wars | headless matches replay rotated spawns and distinguish timeouts", () => {
    const config = { map: "first-encounter", bots: { blue: "normal", orange: "hard" },
        rotate: 1, playerSide: null, limit: 36000 };
    const match = run(config, true);
    assert.equal(match.summary.spawns.blue, "G");
    assert.ok(["orange", "blue"].includes(match.summary.result));
    const replay = run({ ...config, bots: {}, orders: match.orders }, true);
    assert.deepEqual(replay.state, match.state);
    assert.deepEqual(replay.captures, match.captures);
    assert.deepEqual(replay.departures, match.departures);
    assert.equal(run({ ...config, limit: 30 }).result, "timeout");
});
