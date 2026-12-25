const { test } = require("node:test");
const assert = require("node:assert/strict");
const { graphlib } = require("../helpers/node-wars-libraries.js").loadLibraries();
const { run, runRegression } = require("../../scripts/node-wars.js");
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
    const result = ai.decide(state, map, { first: 30, interval: 30, level });
    assert.deepEqual(state, snapshot);
    assert.ok(result.length <= 1);
    for (const order of result) assert.ok(rules.dispatch(state, map, order));
    return result;
}

for (const level of ["normal", "hard"]) {
    test("Node Wars | triad breaks the repeated contest and replays exactly on " + level, () => {
        const trace = runRegression("triad", level);
        const { state, captures, departures, repeated, summary } = trace;
        assert.deepEqual(runRegression("triad", level), trace);
        assert.equal(state.result, "defeat");
        assert.equal(summary.ticks, level === "normal" ? 7235 : 4115);
        assert.equal(repeated, false);
        assert.ok(captures.some(e => e.owner && e.id === "Y"));
        assert.ok(captures.some(e => e.owner && e.owner !== "blue" && !"EY".includes(e.id) && e.tick > 398));
        if (level === "hard") {
            for (const [side, id] of [["orange", "O"], ["purple", "W"]]) {
                assert.ok(departures.some(a => a.side === side && a.from === id && a.start > 398));
                assert.ok(departures.some(a => a.side === side && a.from === id && a.to === "Y"));
            }
        }
    });

    test("Node Wars | rear column actually reaches D through B and C on " + level, () => {
        const { departures, arrivals } = runRegression("line", level);
        let ready = 0;
        for (const [from, to] of ["AB", "BC", "CD"]) {
            const first = departures.find(a => a.from === from);
            assert.equal(first.to, to);
            assert.ok(first.start >= ready);
            assert.equal(first.arrival, first.start + 60);
            const received = arrivals.find(a => a.id === first.id);
            assert.equal(received.previous, "orange");
            assert.equal(received.troops, first.troops);
            assert.ok(received.troops > 20);
            ready = received.arrival;
        }
        assert.ok(ready <= 450);
        assert.ok(departures.every(a => a.to.charCodeAt(0) === a.from.charCodeAt(0) + 1));
    });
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

test("Node Wars | a steady 75% player can finish against live easy and custom computers", () => {
    for (const [orange, interval, plan] of [
        ["easy", 120, "AC CD DF AB CF AB DE BE FG"],
        [{ first: 360, interval: 240 }, 150, "AB AC CD BE BD DF CF DE EG"]
    ]) {
        const commands = plan.split(" ").map(([from, to], i) => ({
            side: "blue", action: "send", sequence: 0, tick: i * interval, from, to, ratio: 75
        }));
        const trace = run({ map: "first-encounter", bots: { orange }, orders: commands, limit: 1800 }, true);
        assert.equal(trace.state.result, "victory");
        assert.equal(trace.departures.filter(a => a.side === "blue").length, commands.length);
    }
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

test("Node Wars | switching to every step keeps the opening delay and resumes without a backlog", () => {
    const map = maps.build(graphlib, maps.firstMap);
    const state = engine.create(map);
    const everyStep = { first: 30, interval: 0, level: "hard" };
    let schedule = ai.reschedule(ai.paces.normal, everyStep, 7);
    state.tick = 29;
    assert.deepEqual(ai.decide(state, map, schedule), []);
    state.tick = 30;
    assert.equal(ai.decide(state, map, schedule).length, 1);
    schedule = ai.reschedule(schedule, ai.paces.normal, 31);
    assert.equal(schedule.start, 91);
    state.tick = 32;
    assert.deepEqual(ai.decide(state, map, schedule), []);
    schedule = ai.reschedule(schedule, everyStep, state.tick);
    assert.equal(ai.decide(state, map, schedule).length, 1);
});

test("Node Wars | rescheduling can change strategy without resetting an unchanged interval", () => {
    const schedule = ai.reschedule(ai.paces.hard, { first: 240, interval: 30, level: "normal" }, 45);
    assert.equal(schedule.level, "normal");
    const map = maps.build(graphlib);
    const state = engine.create(map);
    state.tick = 59;
    assert.deepEqual(ai.decide(state, map, schedule), []);
    state.tick++;
    assert.equal(ai.decide(state, map, schedule).length, 1);
    assert.equal(ai.reschedule(schedule, ai.paces.easy, 61).level, "easy");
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

test("Node Wars | hard combines two legal waves, budgets production and protects a threatened origin", () => {
    const map = board({ A: [0, 0], B: [5, 0], C: [10, 0] }, ["AB", "BC"], "B");
    function position(defenders) {
        const state = engine.create(map);
        state.tick = 30;
        state.nodes.A.troops = 17;
        Object.assign(state.nodes.C, { owner: "orange", troops: 17 });
        state.nodes.B.troops = defenders;
        return state;
    }
    const state = position(18);
    for (const level of ["easy", "normal"]) assert.deepEqual(orders(state, map, level), []);
    // Even the second wave cannot cover the 3 soldiers produced by its arrival.
    assert.deepEqual(orders(position(23), map, "hard"), []);
    const sent = [];
    while (state.tick < 120) {
        const commands = orders(state, map, "hard");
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
    const safer = orders(risk, map, "hard");
    assert.ok(!safer.some(o => o.from === from && o.ratio === 75));
    while (risk.tick < 50) engine.step(risk, map, risk.tick === 30 ? safer : []);
    assert.equal(risk.nodes[from].owner, "orange");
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

test("Node Wars | live computers read one snapshot, attack one another and stop when eliminated", () => {
    for (const count of [3, 4]) {
        const map = maps.build(graphlib, { ...maps.firstMap, spawns: maps.starts[count] });
        const state = engine.create(map, 0, true);
        const attacks = new Set();
        while (!state.result && state.tick < 3600) {
            const snapshot = structuredClone(state);
            const commands = ai.decide(state, map);
            assert.deepEqual(state, snapshot);
            assert.equal(new Set(commands.map(o => o.side)).size, commands.length);
            if (state.tick === 0) assert.deepEqual(commands.map(o => o.side), state.sides.slice(1));
            for (const order of commands) {
                assert.ok(rules.dispatch(state, map, order));
                const owner = state.nodes[order.to].owner;
                if (owner && owner !== "blue" && owner !== order.side) attacks.add(order.side);
            }
            engine.step(state, map, commands);
        }
        assert.ok(attacks.size);
        assert.ok(state.sides.slice(1).some(side => rules.statistics(state)[side].nodes === 0));
    }
});

test("Node Wars | spectator victory waits for all nodes and the last enemy army, timeout is separate", () => {
    const map = maps.build(graphlib, { ...maps.firstMap, spawns: maps.starts[3] });
    const state = engine.create(map, 42, true);
    state.nodes.A.owner = null;
    state.nodes.A.troops = 0;
    engine.step(state, map);
    assert.equal(state.result, null);
    for (const n of Object.values(state.nodes)) Object.assign(n, { owner: "orange", troops: 10 });
    state.armies.push({ side: "purple", from: "D", to: "F", troops: 5, arrival: 3, start: -57 });
    engine.step(state, map);
    assert.equal(state.result, null);
    engine.step(state, map);
    assert.equal(state.result, "orange");
    const config = { map: "first-encounter", bots: { blue: "normal", orange: "hard" },
        rotate: 1, spectator: true, limit: 36000 };
    const match = run(config, true);
    assert.equal(match.summary.spawns.blue, "G");
    assert.ok(["orange", "blue"].includes(match.summary.result));
    const replay = run({ ...config, bots: {}, orders: match.orders }, true);
    assert.deepEqual(replay.state, match.state);
    assert.deepEqual(replay.captures, match.captures);
    assert.equal(run({ ...config, limit: 30 }).result, "timeout");
});
