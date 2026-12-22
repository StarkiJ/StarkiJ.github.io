const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const { probe, expected } = require("../helpers/node-wars-libraries.js");
const { build, firstMap } = require("../../games/node-wars/src/maps.js");
const rules = require("../../games/node-wars/src/rules.js");
const engine = require("../../games/node-wars/src/engine.js");
const ai = require("../../games/node-wars/src/ai.js");

const libs = vm.createContext({});
for (const name of ["d3", "graphlib"]) {
    vm.runInContext(readFileSync(require.resolve("../../games/node-wars/lib/" + name + ".min.js"), "utf8"), libs);
}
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
    const { blue, orange } = rules.statistics(state);
    return blue.troops + orange.troops;
}

function advance(state, count, orders = []) {
    const events = [];
    for (let i = 0; i < count; i++) {
        const before = total(state);
        const changes = engine.step(state, map, orders.filter(o => o.tick === state.tick));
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

test("Node Wars | a last army can recover a foothold, opposing marches pass each other", () => {
    const state = engine.create(map);
    occupy(state, "B", "orange", 12);
    incoming(state, "orange", "B", "A", 18, 50);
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
    assert.deepEqual(advance(state, 1, [send("G", "F", 50, "orange", 1)]), []);
    assert.deepEqual(state, snapshot);
});

test("Node Wars | require all nodes even after eliminating orange, map control beats marches", () => {
    const state = engine.create(map);
    for (const id of "BCDEF") occupy(state, id, "blue", 10);
    occupy(state, "G", null, 0);
    advance(state, 59, [send("E", "G")]);
    assert.equal(state.result, null);
    const other = structuredClone(state);
    incoming(other, "orange", "G", "F", 20, 61);
    for (const match of [state, other]) {
        advance(match, 1);
        assert.equal(match.result, "victory");
    }
    const lost = engine.create(map);
    for (const id of "ABCDEF") occupy(lost, id, "orange", 2);
    incoming(lost, "blue", "B", "A", 30, 2);
    advance(lost, 1);
    assert.equal(lost.result, "defeat");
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

test("Node Wars | opening delays and intervals match all presets and default to normal", () => {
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
    assert.deepEqual(departures(ai.paces.easy), [90, 210, 330]);
    assert.deepEqual(departures(ai.paces.normal), [30, 90, 150]);
    assert.deepEqual(departures(ai.paces.hard), [30, 60, 90]);
    assert.deepEqual(departures(), departures(ai.paces.normal));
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

function replay(orders, pace) {
    const state = engine.create(map);
    while (!state.result && state.tick < 30 * 180) {
        advance(state, 1, [...orders, ...ai.decide(state, map, pace)]);
    }
    return state;
}

test("Node Wars | normal AI defeats an abandoned opening reproducibly", () => {
    const orders = [send("A", "B"), send("A", "C", 50, "blue", 30)];
    const state = replay(orders);
    assert.equal(state.result, "defeat");
    assert.deepEqual(replay(orders), state);
});

test("Node Wars | a player issuing one order every four seconds can win on easy", () => {
    const plan = ["AB", "AC", "BD", "CD", "BE", "DF", "AB", "CF", "EG", "DF"];
    const orders = plan.map(([from, to], i) => send(from, to, 75, "blue", i * 4 * rules.HZ));
    const state = replay(orders, ai.paces.easy);
    assert.equal(state.result, "victory");
    assert.equal(state.tick, 38 * rules.HZ);
});

test("Node Wars | custom timing permits a slower five-second opening plan", () => {
    const plan = ["AB", "AC", "BD", "CD", "DE", "BE", "CF", "DF", "EG", "DF", "EG"];
    const orders = plan.map(([from, to], i) => send(from, to, 75, "blue", i * 5 * rules.HZ));
    const state = replay(orders, { first: 12 * rules.HZ, interval: 8 * rules.HZ });
    assert.equal(state.result, "victory");
    assert.equal(state.tick, 52 * rules.HZ);
});

test("Node Wars | hard preserves the fixed-tick browser attack on both flanks", () => {
    // Target timings of the playthrough, in simulation ticks, independent of browser input latency.
    const moves = [
        [0, "A", "B", 50], [15, "A", "C", 100], [66, "B", "D", 100], [84, "C", "F", 100],
        [135, "D", "E", 100], [222, "E", "D", 75], [252, "F", "D", 100], [276, "C", "D", 100],
        [321, "D", "B", 100], [351, "A", "B", 100], [429, "B", "D", 75], [459, "C", "D", 100],
        [495, "B", "E", 100], [525, "D", "F", 100], [594, "F", "G", 100], [612, "E", "G", 100],
        [642, "B", "D", 100], [672, "C", "D", 100], [738, "D", "E", 100], [762, "G", "F", 50],
        [789, "G", "E", 100], [822, "A", "B", 100], [858, "B", "D", 100], [894, "C", "D", 100],
        [930, "F", "D", 50], [969, "E", "D", 50], [1002, "D", "C", 75], [1035, "E", "G", 75],
        [1059, "F", "G", 75]
    ];
    const state = replay(moves.map(([tick, from, to, ratio]) => send(from, to, ratio, "blue", tick)), ai.paces.hard);
    assert.equal(state.result, "victory");
    assert.equal(state.tick, 1119);
    assert.deepEqual(rules.statistics(state).blue, { nodes: 7, troops: 83, income: 7 });
});
