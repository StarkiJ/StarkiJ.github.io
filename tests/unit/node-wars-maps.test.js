const { test } = require("node:test");
const assert = require("node:assert/strict");
const { d3, graphlib } = require("../helpers/node-wars-libraries.js").loadLibraries();
const maps = require("../../games/node-wars/src/maps/maps.js");
const { generate } = require("../../games/node-wars/src/maps/generator.js");
const engine = require("../../games/node-wars/src/core/engine.js");

const sample = { version: 1, seed: 42, nodeCount: 10, sideCount: 2, density: "standard" };

function checkMap(data, count, sides) {
    const map = maps.build(graphlib, data);
    const starts = Object.values(map.spawns);
    assert.equal(map.nodes.length, count);
    assert.equal(map.edges.length, data.edges.length);
    assert.deepEqual(Object.keys(map.spawns), ["blue", "orange", "purple", "rose"].slice(0, sides));
    assert.equal(new Set(starts).size, sides);
    for (const { id } of map.nodes) {
        assert.ok(map.neighbors(id).length);
        assert.ok(Number.isFinite(map.distance(map.spawns.blue, id)));
    }
    const orient = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
    for (const { from, to, steps } of map.edges) {
        const a = map.point(from);
        const b = map.point(to);
        assert.ok(from < to);
        assert.equal(steps, Math.ceil(Math.hypot(a.x - b.x, a.y - b.y) * 30 / 2.5));
        assert.equal(map.steps(to, from), steps);
        for (const edge of map.edges) {
            const c = map.point(edge.from);
            const d = map.point(edge.to);
            assert.ok(orient(a, b, c) * orient(a, b, d) >= 0 || orient(c, d, a) * orient(c, d, b) >= 0);
        }
        for (const p of map.nodes) {
            if (p === a || p === b) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
            assert.ok(Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) > 2);
        }
    }
    const state = engine.create(map);
    assert.equal(state.seed, data.config?.seed ?? 0);
    for (const [side, id] of Object.entries(map.spawns)) {
        assert.equal(state.nodes[id].owner, side);
        assert.equal(state.nodes[id].troops, 30);
        assert.ok(map.neighbors(id).some(to => !state.nodes[to].owner));
    }
    const from = map.spawns.blue;
    engine.step(state, map, [{ action: "send", side: "blue", from, to: map.neighbors(from)[0], ratio: 50, tick: 0 }]);
    assert.equal(state.armies[0].troops, 15);
    const restarted = engine.create(map);
    assert.equal(restarted.nodes[from].troops, 30);
    assert.equal(restarted.armies.length, 0);
    return map;
}

test("Node Wars | a board computes shortest paths only once, on first query", () => {
    let queries = 0;
    const alg = { ...graphlib.alg, dijkstraAll(...args) {
        queries++;
        return graphlib.alg.dijkstraAll(...args);
    } };
    const map = maps.build({ ...graphlib, alg });
    assert.equal(map.steps("A", "B"), 60);
    assert.deepEqual([...map.neighbors("A")], ["B", "C"]);
    assert.equal(queries, 0);
    assert.equal(map.distance("G", "A"), 216);
    assert.equal(map.path("A", "G").at(-1), "G");
    assert.equal(queries, 1);
});

test("Node Wars | all six presets open, dispatch and restart from distinct bases", () => {
    const expected = [
        ["初次交锋", 7, 2], ["双线战场", 12, 2], ["咽喉要道", 17, 2],
        ["环形战争", 18, 3], ["三足鼎立", 25, 3], ["四方混战", 36, 4]
    ];
    assert.equal(new Set(maps.presets.map(m => m.id)).size, 6);
    assert.equal(maps.presets.length, expected.length);
    maps.presets.forEach((preset, index) => {
        const [name, count, sides] = expected[index];
        assert.equal(preset.name, name);
        checkMap(preset, count, sides);
    });
});

for (const nodeCount of [10, 50]) {
    for (const sideCount of [2, 3, 4]) {
        test(`Node Wars | v1 seed 42, ${nodeCount} nodes, ${sideCount} sides, all densities share a tree`, () => {
            let previous;
            for (const density of ["sparse", "standard", "dense"]) {
                const config = { ...sample, nodeCount, sideCount, density };
                const data = generate(d3, graphlib, config);
                assert.deepEqual(data.config, config);
                const map = checkMap(data, nodeCount, sideCount);
                const replay = generate(d3, graphlib, data.config);
                assert.deepEqual(replay, data);
                assert.deepEqual(maps.build(graphlib, replay).edges, map.edges);
                for (const a of map.nodes) {
                    for (const b of map.nodes) {
                        if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 4);
                    }
                }
                if (previous) {
                    assert.deepEqual(map.nodes, previous.nodes);
                    assert.ok(map.edges.length > previous.edges.length);
                    assert.deepEqual(map.edges.slice(0, previous.edges.length), previous.edges);
                }
                const tree = maps.network(graphlib, data.nodes, data.edges.slice(0, nodeCount - 1));
                assert.equal(graphlib.alg.components(tree).length, 1);
                const total = graph => graph.edges().reduce((sum, edge) => sum + graph.edge(edge), 0);
                const complete = maps.network(graphlib, data.nodes, data.nodes.flatMap((a, i) =>
                    data.nodes.slice(i + 1).map(b => [a.id, b.id])));
                const mst = graphlib.alg.prim(complete, edge => complete.edge(edge));
                assert.equal(total(tree), mst.edges().reduce((sum, edge) => sum + complete.edge(edge), 0));
                previous = map;
            }
        });
    }
}

test("Node Wars | v1 fixture protects seed replay across generator changes", () => {
    const map = maps.build(graphlib, generate(d3, graphlib, sample));
    assert.deepEqual(map.spawns, { blue: "B", orange: "J" });
    assert.deepEqual(map.nodes.map(p => [p.x, p.y]), [
        [0, 2.75], [1, 8.5], [5.25, 1], [7.25, 6], [8, 12],
        [12.75, 4.75], [15, 10], [18.75, .5], [20, 7.25], [21, 12]
    ]);
    assert.deepEqual(map.edges.map(e => e.from + e.to + e.steps), [
        "AB71", "AC67", "CD65", "DE73", "DF68", "FG69", "GI69", "HI83", "IJ59", "EG88", "FH89", "GJ76", "CH163"
    ]);
});

test("Node Wars | unsigned seed boundaries, invalid parameters and incompatible versions", () => {
    for (const seed of [0, 4294967295]) {
        const config = { ...sample, seed, nodeCount: 27, sideCount: 3 };
        checkMap(generate(d3, graphlib, config), 27, 3);
    }
    for (const patch of [{ seed: -1 }, { seed: 4294967296 }, { seed: .5 }, { nodeCount: 9 }, { nodeCount: 51 },
        { nodeCount: 12.5 }, { sideCount: 1 }, { sideCount: 5 }, { density: "invalid" }, { version: 2 }]) {
        assert.throws(() => generate(d3, graphlib, { ...sample, ...patch }), /请检查|版本/);
    }
});

test("Node Wars | tiny or collinear layouts fail reproducibly with the original seed", () => {
    const config = Object.freeze({ ...sample, sideCount: 4 });
    for (const bounds of [{ width: 1, height: 1 }, { width: 100, height: 0 }]) {
        for (let replay = 0; replay < 2; replay++) {
            assert.throws(() => generate(d3, graphlib, config, bounds), /种子 42 尝试 8 次.*预设/);
        }
    }
});
