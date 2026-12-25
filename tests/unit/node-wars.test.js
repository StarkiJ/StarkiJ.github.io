const { test } = require("node:test");
const assert = require("node:assert/strict");
const { probe, expected, loadLibraries } = require("../helpers/node-wars-libraries.js");
const recorded = require("../helpers/node-wars-replays.js");
const { build, firstMap, starts } = require("../../games/node-wars/src/maps/maps.js");
const rules = require("../../games/node-wars/src/core/rules.js");
const engine = require("../../games/node-wars/src/core/engine.js");
const ai = require("../../games/node-wars/src/core/ai.js");

const libs = loadLibraries();
const map = build(libs.graphlib);

function send(from, to, ratio = 50, side = "blue", tick = 0, sequence = 0) {
    return { action: "send", from, to, side, ratio, tick, sequence };
}

function occupy(state, id, owner, troops, progress = 0) {
    Object.assign(state.nodes[id], { owner, troops, progress });
}

function incoming(state, side, from, to, troops, arrival = 1) {
    state.armies.push({ id: state.nextId++, side, from, to, troops, arrival, start: arrival - map.steps(from, to) });
}

function checkNode(state, id, owner, troops, progress = 0) {
    assert.deepEqual(state.nodes[id], { id, owner, troops, progress });
}

function total(state) {
    return Object.values(rules.statistics(state)).reduce((sum, side) => sum + side.troops, 0);
}

function advance(state, count, orders = [], board = map) {
    const events = [];
    for (let i = 0; i < count; i++) {
        const before = total(state);
        const changes = engine.step(state, board, orders.filter(o => o.tick === state.tick));
        const produced = changes.filter(e => e.type === "produce").length;
        const losses = changes.reduce((n, e) => n + (e.losses ?? 0), 0);
        assert.equal(total(state), before + produced - 2 * losses, "conservation at " + state.tick);
        events.push(...changes);
    }
    return events;
}

test("Node Wars | pinned browser distributions support Delaunay, seeded randomness and undirected Prim paths", () => {
    assert.deepEqual(probe(libs.d3, libs.graphlib), expected);
});

test("Node Wars | first encounter has ten explicit bidirectional routes", () => {
    const state = engine.create(map);
    checkNode(state, "A", "blue", 30);
    checkNode(state, "G", "orange", 30);
    for (const id of "BCDEF") checkNode(state, id, null, 0);
    assert.equal(map.nodes.length, 7);
    assert.deepEqual(map.edges.map(e => e.from + e.to), ["AB", "AC", "BD", "BE", "CD", "CF", "DE", "DF", "EG", "FG"]);
    for (const { from, to } of map.edges) {
        assert.equal(map.steps(from, to), map.steps(to, from));
        assert.equal(map.steps(from, to), ["BE", "CF"].includes(from + to) ? 96 : 60);
    }
    for (const [from, to] of [["A", "G"], ["G", "A"]]) {
        const route = map.path(from, to);
        assert.equal(map.distance(from, to), 216);
        assert.equal(route.slice(1).reduce((sum, id, i) => sum + map.steps(route[i], id), 0), 216);
    }
    const withEdges = edges => build(libs.graphlib, { ...firstMap, edges });
    assert.equal(withEdges([...firstMap.edges, ["B", "A"]]).edges.length, 10);
    assert.throws(() => withEdges([["A", "A"]]), /端点/);
    assert.throws(() => withEdges([["A", "Z"]]), /端点/);
    assert.throws(() => withEdges([["A", "B"]]), /连通/);
});

test("Node Wars | arrival on tick 60 and production from the next tick", () => {
    const state = engine.create(map);
    advance(state, 1, [send("A", "B")]);
    checkNode(state, "A", "blue", 15, 1);
    assert.deepEqual(state.armies, [{ id: 1, side: "blue", from: "A", to: "B", troops: 15, start: 0, arrival: 60 }]);
    assert.deepEqual(rules.statistics(state).blue, { nodes: 1, troops: 30, income: 1 });
    advance(state, 58);
    checkNode(state, "B", null, 0);
    advance(state, 1);
    checkNode(state, "A", "blue", 17);
    checkNode(state, "B", "blue", 15);
    assert.equal(state.armies.length, 0);
    advance(state, 30);
    checkNode(state, "A", "blue", 18);
    checkNode(state, "B", "blue", 16);
});

test("Node Wars | previews match dispatch, including small forces and emptied bases", () => {
    for (const [ratio, expected] of [[25, 7], [50, 15], [75, 22], [100, 30]]) {
        const state = engine.create(map);
        assert.equal(rules.sendCount(30, ratio), expected);
        advance(state, 1, [send("A", "B", ratio)]);
        assert.equal(state.armies[0].troops, expected);
        checkNode(state, "A", "blue", 30 - expected, 1);
    }
    assert.equal(rules.sendCount(2, 25), 1);
    const state = engine.create(map);
    state.nodes.A.troops = 1;
    advance(state, 1, [send("A", "B")]);
    assert.equal(state.armies.length, 0);
    advance(state, 1, [send("A", "B", 100, "blue", 1)]);
    assert.equal(state.armies[0].troops, 1);
    checkNode(state, "A", "blue", 0, 2);
    advance(state, 28);
    checkNode(state, "A", "blue", 1);
});

test("Node Wars | reject illegal orders and take only the first valid order per source", () => {
    const invalid = [send("A", "D"), send("G", "F"), send("A", "B", 33), send("A", "A"), send("B", "A")];
    const state = engine.create(map);
    advance(state, 1, invalid);
    assert.equal(state.armies.length, 0);
    checkNode(state, "A", "blue", 30, 1);
    engine.step(state, map, [
        send("A", "B"), send("A", "C", 25, "blue", 1, 3), send("A", "D", 50, "blue", 1, 1),
        send("A", "B", 75, "blue", 1, 2), send("G", "F", 50, "orange", 1)
    ]);
    assert.deepEqual(state.armies.map(a => a.to).sort(), ["B", "F"]);
    assert.equal(state.nodes.A.troops, 8);
});

test("Node Wars | produce before battle, neutral ties stay empty", () => {
    const state = engine.create(map);
    occupy(state, "B", "orange", 9, 29);
    incoming(state, "blue", "A", "B", 10);
    advance(state, 1);
    checkNode(state, "B", null, 0);
    advance(state, 30);
    checkNode(state, "B", null, 0);
});

test("Node Wars | simultaneous reinforcements and attacks are independent of input order", () => {
    const state = engine.create(map);
    occupy(state, "D", "orange", 20, 17);
    incoming(state, "blue", "B", "D", 12);
    incoming(state, "blue", "C", "D", 11);
    incoming(state, "orange", "F", "D", 4);
    const other = structuredClone(state);
    other.armies.reverse();
    advance(state, 1);
    advance(other, 1);
    checkNode(state, "D", "orange", 1, 18);
    assert.deepEqual(state, other);
});

test("Node Wars | forecasting production matches stepping up to and beyond the limit", () => {
    for (const [owner, troops, progress] of [[null, 0, 0], ["blue", 0, 12], ["orange", 98, 29],
        ["orange", 100, 0], ["blue", 124, 0]]) {
        const node = Object.freeze({ owner, troops, progress });
        let current = { troops, progress };
        for (let steps = 0; steps <= 3 * rules.HZ; steps++) {
            assert.deepEqual(rules.production(node, steps), current);
            current = rules.production({ owner, ...current });
        }
    }
});

test("Node Wars | overflow clears progress and income until below 100", () => {
    const state = engine.create(map);
    occupy(state, "B", "blue", 95, 21);
    incoming(state, "blue", "A", "B", 12);
    advance(state, 1);
    checkNode(state, "B", "blue", 107);
    assert.equal(rules.statistics(state).blue.income, 1);
    advance(state, 60);
    checkNode(state, "B", "blue", 107);
    incoming(state, "orange", "E", "B", 8, 62);
    advance(state, 1);
    checkNode(state, "B", "blue", 99);
    advance(state, 30);
    checkNode(state, "B", "blue", 100);
});

test("Node Wars | a march retains its side after both endpoints change hands", () => {
    const state = engine.create(map);
    occupy(state, "B", "orange", 2);
    incoming(state, "orange", "C", "A", 20, 2);
    incoming(state, "blue", "D", "B", 5, 3);
    advance(state, 3, [send("A", "B")]);
    checkNode(state, "A", "orange", 5, 1);
    checkNode(state, "B", "blue", 3);
    assert.equal(state.armies[0].side, "blue");
    advance(state, 57);
    checkNode(state, "B", "blue", 19, 27);
});

test("Node Wars | a last army on a different road can recover a foothold", () => {
    const state = engine.create(map);
    occupy(state, "B", "orange", 12);
    incoming(state, "orange", "C", "A", 18, 50);
    advance(state, 50, [send("A", "B")]);
    assert.equal(rules.statistics(state).blue.nodes, 0);
    assert.equal(state.result, null);
    advance(state, 10);
    checkNode(state, "B", "blue", 1);
    assert.equal(state.result, null);
});

test("Node Wars | elimination with neutrals ends play and rejects further orders", () => {
    const state = engine.create(map);
    incoming(state, "orange", "B", "A", 31);
    advance(state, 1);
    assert.equal(state.result, "defeat");
    const snapshot = structuredClone(state);
    assert.equal(engine.spectate(state), false);
    assert.deepEqual(advance(state, 1, [send("G", "F", 50, "orange", 1)]), []);
    assert.deepEqual(state, snapshot);
});

test("Node Wars | victory requires every node but friendly marches do not delay it", () => {
    const state = engine.create(map);
    for (const id of "BCDEF") occupy(state, id, "blue", 10);
    occupy(state, "G", null, 0);
    advance(state, 59, [send("E", "G")]);
    assert.equal(state.result, null);
    advance(state, 1, [send("A", "B", 50, "blue", 59)]);
    assert.equal(state.result, "victory");
    assert.equal(state.armies.length, 1);
    assert.equal(state.armies[0].side, "blue");
});

test("Node Wars | after losing the map a final army can recapture, neutralize or fail for either side", () => {
    for (const [holder, attacker] of [["blue", "orange"], ["orange", "blue"]]) {
        for (const troops of [9, 10, 11]) {
            const state = engine.create(map);
            for (const id of "ABCDEF") occupy(state, id, holder, 10);
            occupy(state, "G", attacker, 1);
            incoming(state, holder, "E", "G", 5);
            incoming(state, attacker, "G", "F", troops, 2);
            advance(state, 1);
            assert.equal(rules.statistics(state)[holder].nodes, 7);
            assert.equal(state.result, null);
            const events = advance(state, 1);
            if (troops < 10) {
                checkNode(state, "F", holder, 1, 2);
                assert.equal(state.result, holder === "blue" ? "victory" : "defeat");
                assert.equal(events.filter(e => e.type === "end").length, 1);
            } else if (troops === 10) {
                checkNode(state, "F", null, 0);
                assert.equal(state.result, holder === "blue" ? null : "defeat");
            } else {
                checkNode(state, "F", attacker, 1);
                assert.equal(state.result, null);
            }
        }
    }
});

test("Node Wars | full control waits for every enemy faction until the last road interception", () => {
    const board = battleMap(4);
    const state = engine.create(board);
    for (const id of "ABCDEFG") occupy(state, id, "blue", 10);
    incoming(state, "orange", "E", "G", 1, 2);
    incoming(state, "purple", "B", "D", 1, 3);
    incoming(state, "rose", "F", "C", 4, 96);
    advance(state, 47, [send("C", "F")], board);
    assert.equal(state.result, null);
    assert.deepEqual(state.armies.map(a => a.side), ["rose", "blue"]);
    const events = advance(state, 1, [], board);
    assert.deepEqual(events.map(e => e.type), ["intercept", "end"]);
    assert.equal(state.result, "victory");
    assert.deepEqual(state.armies.map(a => [a.side, a.troops]), [["blue", 1]]);
});

test("Node Wars | simultaneous annihilation emits a single draw", () => {
    const state = engine.create(map);
    incoming(state, "orange", "C", "A", 30);
    incoming(state, "blue", "E", "G", 30);
    const endings = advance(state, 3).filter(e => e.type === "end");
    assert.deepEqual(endings, [{ type: "end", result: "draw" }]);
    assert.equal(state.tick, 1);
    assert.equal(total(state), 0);
});

test("Node Wars | normal AI expands, rescues, attacks and waits for a winning margin", () => {
    function check(state, target) {
        const snapshot = structuredClone(state);
        const orders = ai.decide(state, map);
        assert.deepEqual(state, snapshot);
        if (!target) return assert.deepEqual(orders, []);
        assert.equal(orders.length, 1);
        assert.equal(orders[0].from, "G");
        assert.equal(orders[0].to, target);
        assert.equal(orders[0].side, "orange");
        assert.ok(rules.dispatch(state, map, orders[0]));
        const events = advance(state, 1, orders);
        assert.equal(events.filter(e => e.type === "depart").length, 1);
    }
    const state = engine.create(map);
    advance(state, 29);
    check(state, null);
    advance(state, 1);
    check(structuredClone(state), "E");
    const rescue = structuredClone(state);
    occupy(rescue, "F", "orange", 4);
    incoming(rescue, "blue", "C", "F", 10, rescue.tick + 65);
    check(rescue, "F");
    occupy(state, "E", "blue", 30);
    occupy(state, "F", "blue", 25);
    check(state, null);
    occupy(state, "F", "blue", 5);
    check(state, "F");
});

test("Node Wars | default AI starts immediately and decides every second independently of benchmark timings", () => {
    function departures(pace) {
        const state = engine.create(map);
        const ticks = [];
        while (ticks.length < 3 && state.tick <= 330) {
            const orders = ai.decide(state, map, pace);
            assert.ok(orders.length <= 1);
            for (const order of orders) ticks.push(order.tick);
            advance(state, 1, orders);
        }
        return ticks;
    }
    assert.deepEqual(Object.keys(ai.paces), ["easy", "normal", "hard"]);
    assert.deepEqual(departures(ai.paces.easy), [90, 210, 330]);
    assert.deepEqual(departures(ai.paces.normal), [30, 90, 150]);
    assert.deepEqual(departures(ai.paces.hard), [30, 60, 90]);
    assert.deepEqual(ai.defaultPace, { first: 0, interval: 30, level: "normal" });
    assert.deepEqual(departures(), [0, 30, 60]);
});

test("Node Wars | changing the opening delay counts time already played without catching up", () => {
    const state = engine.create(map);
    const custom = { first: 15 * rules.HZ, interval: 10 * rules.HZ };
    advance(state, 90);
    const slower = ai.reschedule(ai.paces.easy, custom, state.tick);
    assert.deepEqual(ai.decide(state, map, slower), []);
    advance(state, 17);
    const faster = ai.reschedule(slower, ai.paces.hard, state.tick);
    const orders = ai.decide(state, map, faster);
    assert.equal(orders.length, 1);
    assert.equal(orders[0].tick, 107);
    advance(state, 1, orders);
    assert.deepEqual(ai.decide(state, map, faster), []);
    advance(state, rules.HZ - 1);
    assert.equal(ai.decide(state, map, faster).length, 1);
});

test("Node Wars | a new interval restarts once and editing only the opening keeps the countdown", () => {
    const state = engine.create(map);
    const custom = { first: 8 * rules.HZ, interval: 6 * rules.HZ };
    let schedule = custom;
    const ticks = [];
    while (state.tick <= 480) {
        if (state.tick === 249) schedule = ai.reschedule(schedule, ai.paces.hard, state.tick);
        if (state.tick === 260) schedule = ai.reschedule(schedule, { first: 450, interval: 90 }, state.tick);
        if (state.tick === 300) schedule = ai.reschedule(schedule, { first: 30, interval: 90 }, state.tick);
        const orders = ai.decide(state, map, schedule);
        for (const order of orders) ticks.push(order.tick);
        advance(state, 1, orders);
    }
    assert.deepEqual(ticks, [240, 350, 440]);
    assert.deepEqual(custom, { first: 240, interval: 180 });
});

test("Node Wars | opposing armies cross at 30.5 on a 61-step road, survivors keep their ETA", () => {
    const board = build(libs.graphlib, {
        ...firstMap, nodes: firstMap.nodes.map(node => node.id === "A" ? { ...node, x: -0.05 } : node)
    });
    assert.equal(board.steps("A", "B"), 61);
    for (const [troops, side] of [[13, "orange"], [8, "orange"], [8, "blue"]]) {
        // The friendly crossing requires two simultaneous orders from the same side.
        const state = engine.create(board, 0, false, side === "blue" ? 0 : 0.2);
        occupy(state, "A", "blue", troops);
        occupy(state, "B", side, 8);
        const orders = [send("A", "B", 100), send("B", "A", 100, side)];
        const departures = advance(state, 30, orders, board).filter(e => e.type === "depart");
        assert.deepEqual(state.armies.map(a => a.troops), [troops, 8]);
        const other = structuredClone(state);
        other.armies.reverse();
        const contacts = advance(state, 1, [], board).filter(e => e.type === "intercept");
        assert.deepEqual(contacts.map(e => [e.time, e.losses]), side === "blue" ? [] : [[30.5, 8]]);
        assert.equal(departures[0].army.troops, troops);
        assert.deepEqual(state.armies.map(a => a.troops), side === "blue" ? [8, 8] : troops === 13 ? [5] : []);
        advance(state, 29, [], board);
        checkNode(state, "B", side, 2);
        advance(state, 1, [], board);
        assert.equal(state.armies.length, 0);
        if (side === "blue") {
            checkNode(state, "A", "blue", 10, 1);
            checkNode(state, "B", "blue", 10, 1);
        } else if (troops === 13) checkNode(state, "B", "blue", 3);
        else checkNode(state, "B", "orange", 2, 1);
        advance(other, 31, [], board);
        assert.deepEqual(other, state);
    }
});

test("Node Wars | a column meets two waves in chronological order in one step", () => {
    const state = engine.create(map);
    incoming(state, "blue", "A", "B", 10, 60);
    incoming(state, "orange", "B", "A", 8, 59);
    incoming(state, "orange", "B", "A", 7, 60);
    for (const current of [structuredClone(state), state]) {
        if (current === state) current.armies.reverse();
        const events = advance(current, 30).filter(e => e.type === "intercept");
        assert.deepEqual(events.map(e => [e.time, e.losses]), [[29.5, 8], [30, 2]]);
        assert.deepEqual(current.armies.map(a => [a.id, a.troops, a.arrival]), [[3, 5, 60]]);
        advance(current, 30);
        checkNode(current, "A", "blue", 27);
    }
});

function supply(from, to, tick = 0, sequence = 0) {
    return { action: to ? "supply" : "stop", side: "blue", tick, sequence, from, to };
}

test("Node Wars | the first valid command locks only its own side for six ticks", () => {
    const state = engine.create(map);
    occupy(state, "B", "blue", 10);
    occupy(state, "E", "orange", 10);
    const events = advance(state, 1, [
        supply("B", "D", 0, 2), send("A", "G"), send("A", "C", 50, "blue", 0, 1),
        send("G", "F", 50, "orange"), send("E", "D", 50, "orange", 0, 1)
    ]);
    assert.deepEqual(state.armies.map(a => a.from).sort(), ["A", "G"]);
    assert.equal(events.filter(e => e.type === "reject" && e.error === "指令冷却中").length, 2);
    assert.equal(rules.commandWait(state, "blue"), 5);
    advance(state, 5, [supply("B", "D", 5)]);
    assert.equal(state.nodes.B.supply, undefined);
    assert.equal(rules.commandWait(state, "blue"), 0);
    advance(state, 1, [supply("B", "D", 6)]);
    advance(state, 5, [supply("B", "E", 7), supply("B", "D", 8), send("A", "C", 50, "blue", 11)]);
    assert.deepEqual(state.nodes.B.supply, { to: "D", next: 36 });
    assert.equal(state.armies.length, 2);
    advance(state, 1, [supply("B", "E", 12)]);
    assert.deepEqual(state.nodes.B.supply, { to: "E", next: 42 });
    advance(state, 5, [supply("B", null, 13), send("A", "C", 50, "blue", 17)]);
    assert.equal(state.nodes.B.supply, undefined);
    assert.equal(state.armies.length, 2);
    advance(state, 1, [send("A", "C", 50, "blue", 18)]);
    assert.equal(state.armies.at(-1).start, 18);
});

test("Node Wars | automatic departures ignore and never refresh a long command interval", () => {
    const state = engine.create(map, 0, false, 2);
    occupy(state, "C", "blue", 10);
    advance(state, 60, [supply("A", "B"), send("C", "D", 50, "blue", 30)]);
    assert.deepEqual(state.armies.map(a => a.start), [30]);
    assert.equal(rules.commandWait(state, "blue"), 0);
    advance(state, 1, [send("C", "D", 50, "blue", 60)]);
    assert.deepEqual(state.armies.map(a => [a.from, a.start]), [["A", 30], ["C", 60], ["A", 60]]);
});

test("Node Wars | disabled intervals allow simultaneous commands and AI obeys a longer interval", () => {
    const free = engine.create(map, 0, false, 0);
    occupy(free, "B", "blue", 10);
    advance(free, 1, [send("A", "C"), send("B", "D"), supply("A", "B")]);
    assert.equal(free.armies.length, 2);
    assert.equal(free.nodes.A.supply.to, "B");
    assert.equal(rules.commandWait(free, "blue"), 0);

    const state = engine.create(map, 0, false, 1.5);
    advance(state, 30);
    advance(state, 30, ai.decide(state, map, ai.paces.hard));
    assert.equal(rules.commandWait(state, "orange"), 15);
    assert.deepEqual(ai.decide(state, map, ai.paces.hard), []);
    advance(state, 30);
    assert.equal(ai.decide(state, map, ai.paces.hard).length, 1);
});

test("Node Wars | supply leaves one after production, only a valid manual send skips a cycle", () => {
    for (const manual of [null, "C", "G"]) {
        const state = engine.create(map);
        occupy(state, "A", "blue", 8);
        occupy(state, "B", "blue", 2);
        advance(state, 30, [supply("A", "B")]);
        assert.equal(state.armies.length, 0);
        assert.equal(state.nodes.A.troops, 9);
        advance(state, 1, manual ? [send("A", manual, 50, "blue", 30)] : []);
        const valid = manual === "C";
        assert.deepEqual(state.armies.map(a => [a.to, a.troops, a.start]), [[valid ? "C" : "B", valid ? 4 : 8, 30]]);
        assert.equal(state.nodes.A.troops, valid ? 5 : 1);
        advance(state, 30);
        assert.deepEqual(state.armies.map(a => [a.start, a.troops]), [[30, valid ? 4 : 8], [60, valid ? 5 : 1]]);
    }
});

test("Node Wars | continuous orders expand or attack, then reinforce on the same schedule", () => {
    for (const owner of [null, "orange"]) {
        const state = engine.create(map);
        if (owner) occupy(state, "B", owner, 10);
        advance(state, 30, [supply("A", "B"), supply("A", "B", 15)]);
        assert.equal(state.armies.length, 0);
        assert.equal(state.nodes.A.troops, 31);
        assert.deepEqual(state.nodes.A.supply, { to: "B", next: 30 });
        const events = advance(state, 61);
        assert.deepEqual(events.filter(e => e.type === "depart").map(e => [e.army.start, e.army.troops]),
            [[30, 30], [60, 1], [90, 1]]);
        assert.ok(!events.some(e => e.type === "cut"));
        checkNode(state, "B", "blue", owner ? 17 : 30, 1);
        assert.deepEqual(state.nodes.A.supply, { to: "B", next: 120 });
        advance(state, 29);
        checkNode(state, "B", "blue", owner ? 19 : 32);
    }
});

test("Node Wars | changing and cancelling supply on the due tick supersedes the old route", () => {
    const state = engine.create(map);
    occupy(state, "B", "blue", 1);
    occupy(state, "C", "blue", 0);
    advance(state, 30, [supply("A", "B")]);
    const errors = advance(state, 30, [
        supply("A", "C", 30), supply("C", "C", 30), supply("A", "G", 30), supply("G", "E", 30)
    ]).filter(e => e.type === "reject");
    assert.equal(errors.length, 3);
    assert.deepEqual(state.nodes.A.supply, { to: "C", next: 60 });
    assert.equal(state.armies.length, 0);
    advance(state, 31, [supply("A", null, 90)]);
    assert.equal(state.nodes.A.supply, undefined);
    assert.deepEqual(state.armies.map(a => [a.to, a.troops, a.start]), [["C", 31, 60]]);
});

test("Node Wars | reject cycles and cut only the outgoing order when a relay falls", () => {
    for (const attackers of [1, 2]) {
        const state = engine.create(map, 0, false, 0);
        for (const id of "BCDF") occupy(state, id, "blue", 8);
        incoming(state, "orange", "E", "B", attackers, 35);
        const orders = ["AB", "BD", "DB", "DC", "CA", "FD"].map(([from, to], i) => supply(from, to, 0, i));
        const events = advance(state, 35, orders.reverse());
        assert.deepEqual(events.filter(e => e.type === "reject").map(e => e.error),
            ["派兵路线会形成循环", "派兵路线会形成循环"]);
        assert.deepEqual(events.filter(e => e.type === "cut"), [{ type: "cut", side: "blue", from: "B", to: "D" }]);
        checkNode(state, "B", attackers === 1 ? null : "orange", attackers - 1);
        assert.deepEqual(state.nodes.A.supply, { to: "B", next: 60 });
        assert.equal(state.nodes.D.supply.to, "C");
        assert.equal(state.armies.length, 4);
        const later = advance(state, 55);
        assert.deepEqual(later.filter(e => e.type === "depart" && e.army.from === "A")
            .map(e => [e.army.to, e.army.start, e.army.troops]), [["B", 60, 1]]);
        assert.deepEqual(state.nodes.A.supply, { to: "B", next: 90 });
        checkNode(state, "B", "blue", attackers === 1 ? 30 : 28);
        assert.equal(state.nodes.B.supply, undefined);
        assert.ok(state.nodes.D.troops >= 16);
    }
});

function battleMap(count) {
    return build(libs.graphlib, { ...firstMap, spawns: starts[count] });
}

test("Node Wars | fixed positions require two to four distinct valid starting points", () => {
    for (const spawns of [{ blue: "A" }, { ...starts[2], purple: "G" }, { ...starts[2], purple: "Z" },
        { ...starts[4], red: "C" }]) {
        assert.throws(() => build(libs.graphlib, { ...firstMap, spawns }), /出生点/);
    }
});

test("Node Wars | seeded multi-way ties and merged defenders are independent of batch order", () => {
    const board = battleMap(3);
    for (const tied of [false, true]) {
        const state = engine.create(board, 42);
        occupy(state, "D", "purple", 1, 17);
        incoming(state, "blue", "B", "D", 1);
        if (!tied) incoming(state, "blue", "C", "D", 5);
        incoming(state, "orange", "E", "D", tied ? 1 : 3);
        const reversed = structuredClone(state);
        reversed.armies.reverse();
        for (const match of [state, reversed]) advance(match, 1, [], board);
        assert.deepEqual(state, reversed);
        if (tied) checkNode(state, "D", "purple", 1, 18);
        else checkNode(state, "D", "blue", 2);
    }
    const four = battleMap(4);
    const state = engine.create(four);
    for (const [side, from] of Object.entries({ blue: "C", orange: "E", purple: "B", rose: "F" })) {
        incoming(state, side, from, "D", 3);
    }
    advance(state, 1, [], four);
    checkNode(state, "D", null, 0);
});

test("Node Wars | tie ranking depends on the battle seed, resolution tick and destination", () => {
    const arrivals = ["orange", "purple", "blue"].map(side => ({ side, troops: 1 }));
    for (const [seed, tick, id, winner] of [[42, 1, "D", "purple"], [45, 1, "D", "blue"],
        [42, 2, "D", "blue"], [42, 1, "E", "orange"]]) {
        const node = { id, owner: null, troops: 0, progress: 0 };
        for (const group of [arrivals, [...arrivals].reverse(), [arrivals[2], arrivals[0], arrivals[1]]]) {
            assert.deepEqual(rules.resolve(node, group, seed, tick), { owner: winner, troops: 1, progress: 0, losses: 1 });
        }
    }
});

test("Node Wars | the last player army can be eliminated on a road while a third side survives", () => {
    const board = battleMap(3);
    for (const survivor of [true, false]) {
        const state = engine.create(board);
        for (const node of Object.values(state.nodes)) occupy(state, node.id, null, 0);
        if (survivor) occupy(state, "D", "purple", 0);
        incoming(state, "blue", "A", "B", 8, 60);
        incoming(state, "orange", "B", "A", 8, 60);
        advance(state, 29, [], board);
        assert.equal(state.result, null);
        const events = advance(state, 1, [], board);
        assert.deepEqual(events.map(e => e.type), survivor ? ["intercept", "produce", "end"] : ["intercept", "end"]);
        assert.equal(state.result, survivor ? "defeat" : "draw");
        assert.equal(engine.spectate(state), false);
    }
});

test("Node Wars | spectating preserves the defeated position and counts opponents still marching", () => {
    const board = battleMap(3);
    const state = engine.create(board);
    assert.equal(engine.spectate(state), false);
    occupy(state, "D", null, 0);
    incoming(state, "orange", "B", "A", 30);
    incoming(state, "purple", "E", "G", 30, 2);
    advance(state, 1, [], board);
    assert.equal(state.result, "defeat");
    const stopped = structuredClone(state);
    advance(state, 5, [], board);
    assert.deepEqual(state, stopped);
    assert.equal(engine.spectate(state), true);
    assert.equal(engine.spectate(state), false);
    assert.deepEqual(state, { ...stopped, result: null, spectator: true, defeatTick: 1 });
    const endings = advance(state, 5, [], board).filter(event => event.type === "end");
    assert.deepEqual(endings, [{ type: "end", result: "draw" }]);
    assert.equal(state.tick, 2);
    assert.equal(engine.spectate(state), false);
});

test("Node Wars | player peaks include marching troops and survive elimination", () => {
    const state = engine.create(map);
    advance(state, 30, [send("A", "B", 100)]);
    assert.deepEqual(state.bluePeak, { nodes: 1, troops: 31 });
    advance(state, 30);
    assert.deepEqual(state.bluePeak, { nodes: 2, troops: 32 });
    incoming(state, "orange", "C", "A", 10, 61);
    incoming(state, "orange", "D", "B", 35, 61);
    advance(state, 1);
    assert.equal(state.result, "defeat");
    assert.deepEqual(state.bluePeak, { nodes: 2, troops: 32 });
    assert.deepEqual(engine.create(map).bluePeak, { nodes: 1, troops: 30 });
});

test("Node Wars | recorded three- and four-side battles preserve supply cut and elimination timing", () => {
    for (const count of [3, 4]) {
        const board = battleMap(count);
        const state = engine.create(board);
        const opening = count === 3 ? "B" : "C";
        const player = [send("A", opening), supply("A", opening, 70)];
        const opponents = count === 3 ? recorded.three : recorded.four;
        const attacks = [];
        const cuts = [];
        const decisions = [];
        for (let tick = 0; tick <= 510; tick++) {
            const orders = opponents.filter(order => order.tick === tick);
            if (orders.length) decisions.push([tick, orders.map(o => o.side)]);
            assert.equal(new Set(orders.map(o => o.side)).size, orders.length);
            for (const order of orders) {
                assert.ok(rules.dispatch(state, board, order));
                const owner = state.nodes[order.to].owner;
                if (owner && owner !== order.side && owner !== "blue") attacks.push([tick, order.side, owner]);
            }
            const events = advance(state, 1, [...player, ...orders], board);
            for (const event of events) if (event.type === "cut") cuts.push([state.tick, event.from, event.to]);
            if (count === 4 && state.tick === 450) {
                assert.deepEqual(rules.statistics(state).rose, { nodes: 0, troops: 0, income: 0 });
            }
        }
        assert.deepEqual(decisions[0], [30, state.sides.slice(1)]);
        assert.ok(attacks.length > 0);
        assert.deepEqual(cuts, [[count === 3 ? 270 : 390, "A", opening]]);
        if (count === 3) assert.equal(state.nodes.B.owner, "blue");
        assert.equal(state.result, null);
        if (count === 4) {
            assert.ok(attacks.some(([, side, target]) => side === "orange" && target === "rose"));
            assert.deepEqual(decisions.find(([tick]) => tick === 450), [450, ["orange", "purple"]]);
            assert.ok(decisions.every(([tick, sides]) => tick < 450 || !sides.includes("rose")));
        }
    }
});

function replay(orders, opponents) {
    const state = engine.create(map);
    while (!state.result && state.tick < 30 * 180) {
        advance(state, 1, [...orders, ...(opponents ?? ai.decide(state, map))]);
    }
    return state;
}

test("Node Wars | normal AI defeats an abandoned opening reproducibly", () => {
    const orders = [send("A", "B"), send("A", "C", 50, "blue", 30)];
    const state = replay(orders);
    assert.equal(state.result, "defeat");
    assert.deepEqual(replay(orders), state);
});

test("Node Wars | recorded easy win with one player order every four seconds", () => {
    const plan = ["AB", "AC", "BD", "CD", "BE", "DF", "AB", "CF", "BE", "DF", "FG", "DE", "BE"];
    const orders = plan.map(([from, to], i) => send(from, to, 75, "blue", i * 4 * rules.HZ));
    const state = replay(orders, recorded.easy);
    assert.equal(state.result, "victory");
    assert.equal(state.tick, 1536);
});

test("Node Wars | recorded custom timing permits a slower five-second opening plan", () => {
    const plan = ["AB", "AC", "BD", "CD", "DE", "BE", "CF", "DF", "EG", "DF", "EG"];
    const orders = plan.map(([from, to], i) => send(from, to, 75, "blue", i * 5 * rules.HZ));
    const state = replay(orders, recorded.custom);
    assert.equal(state.result, "victory");
    assert.equal(state.tick, 52 * rules.HZ);
});

test("Node Wars | road interceptions shorten the original hard two-flank replay", () => {
    // Target timings of the playthrough, in simulation ticks, independent of browser input latency.
    const moves = [
        [0, "A", "B", 50], [15, "A", "C", 100], [66, "B", "D", 100], [84, "C", "F", 100],
        [135, "D", "E", 100], [222, "E", "D", 75], [252, "F", "D", 100], [276, "C", "D", 100],
        [321, "D", "B", 100], [351, "A", "B", 100], [429, "B", "D", 75], [459, "C", "D", 100],
        [495, "B", "E", 100], [525, "D", "F", 100], [594, "F", "G", 100], [612, "E", "G", 100],
        [642, "B", "D", 100]
    ];
    const state = replay(moves.map(([tick, from, to, ratio]) => send(from, to, ratio, "blue", tick)), recorded.hard);
    assert.equal(state.result, "victory");
    assert.equal(state.tick, 672);
    assert.deepEqual(rules.statistics(state).blue, { nodes: 7, troops: 47, income: 7 });
});
