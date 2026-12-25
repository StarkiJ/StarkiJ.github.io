const { readFileSync } = require("node:fs");
const { d3, graphlib } = require("./lib/node-wars-libraries.js").loadLibraries();
const maps = require("../games/node-wars/src/maps/maps.js");
const { generate } = require("../games/node-wars/src/maps/generator.js");
const { simulate } = require("./lib/node-wars-match.js");
const ai = require("../games/node-wars/src/core/ai.js");
const { HZ } = require("../games/node-wars/src/core/rules.js");

const line = {
    id: "line", spawns: { blue: "E", orange: "A" },
    nodes: [..."ABCDE"].map((id, i) => ({ id, x: i * 5, y: 0 })),
    edges: ["AB", "BC", "CD", "DE"].map(pair => [...pair])
};

function regression(map, level) {
    const bots = { orange: level };
    if (map === "line") return {
        map, bots, limit: 450, initial: { A: ["orange", 100], B: ["orange", 1], C: ["orange", 1],
            D: ["orange", 1], E: ["blue", 100] }
    };
    return {
        map, bots: { ...bots, purple: level }, seed: 0, limit: 36000,
        orders: [{ tick: 0, sequence: 0, side: "blue", action: "send", from: "A", to: "B", ratio: 50 }]
    };
}

function board({ map, sideCount }) {
    const data = typeof map === "object" ? generate(d3, graphlib, map)
        : map === "line" ? line : maps.getPreset(map, sideCount);
    if (!data) throw new Error("Unknown map: " + map);
    return maps.build(graphlib, data);
}

function run(config, trace = false) {
    return simulate(board(config), config, trace);
}

function relative(state, schedules) {
    return JSON.stringify([
        Object.values(state.nodes).map(n => [n.owner, n.troops, n.progress]),
        state.armies.map(a => [a.side, a.from, a.to, a.troops, a.arrival - state.tick]).sort(),
        schedules.map(([, p]) => p.interval === 0 ? 0 : (p.first - state.tick % p.interval + p.interval) % p.interval)
    ]);
}

// The original triad stalemate repeated every 120 steps. Only this scenario needs probes.
const lateTick = 18000;
function runRegression(map, level) {
    const config = regression(map, level);
    if (map === "line") return run(config, true);
    let earlier, repeated, middle;
    const trace = simulate(board(config), config, true, (state, schedules) => {
        if (state.tick === 3330) earlier = relative(state, schedules);
        if (state.tick === 3450) repeated = relative(state, schedules) === earlier;
        if (state.tick === lateTick) middle = structuredClone(state.nodes);
    });
    return { ...trace, repeated, middle };
}

function baseline(map, level) {
    const { summary, state, departures, arrivals, captures, middle, repeated } = runRegression(map, level);
    if (map === "line") return { level, departures, arrivals, D: state.nodes.D };
    const late = departures.filter(a => a.start >= lateTick);
    const routes = Object.fromEntries([...Map.groupBy(late, a => a.from + "-" + a.to)].map(([k, v]) => [k, v.length]));
    const fronts = ["O", "W"].map(id => ({
        id, middle: middle?.[id], end: state.nodes[id],
        receivedLate: arrivals.filter(a => a.arrival > lateTick && a.to === id && a.side === a.previous).length,
        sentLate: late.filter(a => a.from === id).length,
        received: arrivals.filter(a => a.to === id && a.side === a.previous).length,
        sent: departures.filter(a => a.from === id).length,
        lastAttack: departures.findLast(a => a.from === id && a.to === "Y")
    }));
    return { ...summary, repeated, routes, fronts, neutral: Object.values(state.nodes).filter(n => !n.owner).length,
        firstY: captures.find(e => e.id === "Y"), lastCapture: captures.at(-1) };
}

function* suite(review = false) {
    const random = (nodeCount, sideCount) => ({ version: 1, seed: 42, nodeCount, sideCount, density: "dense" });
    for (const [map, count] of [...maps.presets.map(m => [m.id, Object.keys(m.spawns).length]),
        [random(10, 2), 2], [random(50, 4), 4]]) {
        const normal = Object.fromEntries(maps.sides.slice(0, count).map(side => [side, "normal"]));
        const groups = { equal: normal };
        if (count === 2 && !review) {
            groups.easyNormal = { blue: "easy", orange: "normal" };
            groups.normalHard = { blue: "normal", orange: "hard" };
            groups.easyHard = { blue: "easy", orange: "hard" };
            groups.lead = { blue: "normal", orange: { ...ai.paces.normal, first: 2 * HZ } };
        }
        for (const [group, bots] of Object.entries(groups)) {
            // Change the battle seed independently of the fixed random layout.
            const seeds = review ? [1, 2, 3, 4, 5, 6] : typeof map === "string" ? [0, 17, 42] : [42];
            for (const seed of seeds) {
                for (let rotate = 0; rotate < count; rotate++) {
                    yield { group, map, bots, seed, rotate, limit: 36000, spectator: true };
                }
            }
        }
    }
    if (review) {
        for (const config of suite()) {
            if (config.group !== "lead") continue;
            yield { ...config, group: "reverseLead", bots: { blue: config.bots.orange, orange: "normal" } };
        }
    }
}

// Each group reuses one fixed layout, including all rotations and battle seeds.
function* matches(review) {
    const layouts = new Map();
    for (const config of suite(review)) {
        if (!layouts.has(config.map)) layouts.set(config.map, board(config));
        yield simulate(layouts.get(config.map), config);
    }
}

function report(results) {
    const meanSeconds = steps => steps.length
        ? +(steps.reduce((a, b) => a + b, 0) / steps.length / HZ).toFixed(2) : null;
    const groups = Map.groupBy(results, r => r.group === "equal" ? r.map.nodeCount ?? r.map : r.group);
    groups.set("total", results);
    for (const [group, games] of groups) {
        const wins = {};
        const openings = {};
        const completed = games.filter(g => g.result !== "timeout");
        const bySpawn = games[0].group === "equal" && group !== "total";
        for (const game of games) {
            for (const [side, spawn] of Object.entries(game.spawns)) {
                const key = bySpawn ? spawn : side;
                wins[key] ??= 0;
                if (game.result === side) wins[key]++;
                if (game.first[side] !== undefined) (openings[key] ??= []).push(game.first[side]);
            }
        }
        const firstSeconds = Object.fromEntries(Object.entries(openings).map(([k, v]) => [k, meanSeconds(v)]));
        console.log(JSON.stringify({ group, games: games.length, wins, firstSeconds,
            draws: games.filter(g => g.result === "draw").length, timeouts: games.length - completed.length,
            meanSeconds: meanSeconds(completed.map(g => g.ticks)),
            inTarget: completed.filter(g => g.ticks >= 180 * HZ && g.ticks <= 600 * HZ).length,
            longestGapSeconds: +(Math.max(...games.map(g => g.longest)) / HZ).toFixed(2) }));
    }
}

if (require.main === module) {
    const [, , mode = "baseline", path] = process.argv;
    if (mode === "baseline") {
        for (const map of ["triad", "line"]) {
            for (const level of ["normal", "hard"]) console.log(JSON.stringify(baseline(map, level)));
        }
    } else if (mode === "suite" || mode === "review") {
        const results = matches(mode === "review");
        if (path === "--summary") report([...results]);
        else for (const result of results) console.log(JSON.stringify(result));
    } else if (mode === "replay") {
        console.log(JSON.stringify(run(JSON.parse(readFileSync(path, "utf8").trim()), true)));
    } else throw new Error("Usage: node scripts/node-wars.js [baseline|suite [--summary]|review [--summary]|replay file.json]");
}

module.exports = { run, regression, runRegression, suite };
