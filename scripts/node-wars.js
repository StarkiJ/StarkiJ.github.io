// Headless matches. All commands, including the blue computer's, go through engine.step.
const { readFileSync } = require("node:fs");
const { d3, graphlib } = require("../tests/helpers/node-wars-libraries.js").loadLibraries();
const maps = require("../games/node-wars/src/maps/maps.js");
const { generate } = require("../games/node-wars/src/maps/generator.js");
const engine = require("../games/node-wars/src/core/engine.js");
const ai = require("../games/node-wars/src/core/ai.js");
const { HZ, LIMIT } = require("../games/node-wars/src/core/rules.js");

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

function board(name, rotate) {
    const data = typeof name === "object" ? generate(d3, graphlib, name)
        : [...maps.presets, line].find(m => m.id === name);
    if (!data) throw new Error("Unknown map: " + name);
    const ids = Object.values(data.spawns);
    const spawns = Object.fromEntries(Object.keys(data.spawns).map((side, i) => [side, ids[(i + rotate) % ids.length]]));
    return maps.build(graphlib, { ...data, spawns });
}

function relative(state, schedules) {
    return JSON.stringify([
        Object.values(state.nodes).map(n => [n.owner, n.troops, n.progress]),
        state.armies.map(a => [a.side, a.from, a.to, a.troops, a.arrival - state.tick]).sort(),
        schedules.map(([, p]) => (p.first - state.tick % p.interval + p.interval) % p.interval)
    ]);
}

function run(config, trace = false) {
    const { bots = {}, orders = [], initial = {}, rotate = 0, limit = 36000, spectator = false } = config;
    if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(rotate) || rotate < 0) {
        throw new Error("Expected a positive step limit and a nonnegative rotation");
    }
    const map = board(config.map, rotate);
    const state = engine.create(map, config.seed, spectator);
    for (const [id, [owner, troops, progress = 0]] of Object.entries(initial)) {
        if (!state.nodes[id] || (owner !== null && !state.sides.includes(owner)) ||
            !Number.isInteger(troops) || troops < 0 || !Number.isInteger(progress) || progress < 0 || progress >= HZ) {
            throw new Error("Invalid initial garrison: " + id);
        }
        Object.assign(state.nodes[id], { owner, troops, progress });
    }
    const schedules = Object.entries(bots).map(([side, level]) => {
        const pace = typeof level === "string" ? ai.paces[level] : level;
        if (!state.sides.includes(side) || !Number.isInteger(pace?.first) || !Number.isInteger(pace.interval)
            || (pace.level && !Object.hasOwn(ai.paces, pace.level))
            || pace.first < 0 || pace.interval < 1) throw new Error("Invalid bot: " + side);
        return [side, pace];
    });
    const scripted = Map.groupBy(orders, order => order.tick);
    const log = { orders: [], departures: [], arrivals: [], captures: [], snapshots: {} };
    const first = {};
    const traffic = {};
    function post(side, id) {
        return traffic[side + "/" + id] ??= { peak: 0, received: 0, sent: 0, lastSend: null };
    }
    function recordPeak(node) {
        if (node.troops <= LIMIT) return;
        const stats = post(node.owner, node.id);
        stats.peak = Math.max(stats.peak, node.troops);
    }
    for (const node of Object.values(state.nodes)) recordPeak(node);
    let last = 0;
    let longest = 0;
    let earlier;
    let repeated;
    while (!state.result && state.tick < limit) {
        const tick = state.tick;
        if (trace && tick === 3330) earlier = relative(state, schedules);
        if (trace && tick === 3450) repeated = relative(state, schedules) === earlier;
        if (trace && tick === 18000) log.snapshots[tick] = structuredClone(state.nodes);
        const commands = [...(scripted.get(tick) ?? [])];
        for (const [side, pace] of schedules) commands.push(...ai.decide(state, map, pace, [side]));
        if (trace) log.orders.push(...commands);
        for (const event of engine.step(state, map, commands)) {
            if (event.type === "capture") {
                longest = Math.max(longest, state.tick - last);
                last = state.tick;
                if (event.owner) first[event.owner] ??= last;
                if (trace) log.captures.push({ tick: last, id: event.id, owner: event.owner });
            } else if (event.type === "depart") {
                const a = event.army;
                const stats = post(a.side, a.from);
                stats.sent++;
                stats.lastSend = tick;
                if (trace) log.departures.push(a);
            } else if (event.type === "arrive") {
                // Only an arrival can push a garrison above the production limit.
                recordPeak(state.nodes[event.id]);
                for (const a of event.armies) {
                    if (event.previous === a.side) post(a.side, a.to).received++;
                    if (trace) log.arrivals.push({ ...a, previous: event.previous });
                }
            }
        }
    }
    const high = Object.fromEntries(Object.entries(traffic).filter(([, stats]) => stats.peak > LIMIT));
    const summary = { ...config, limit, seed: state.seed, spawns: map.spawns, result: state.result ?? "timeout",
        ticks: state.tick, first, last, longest: Math.max(longest, state.tick - last), high };
    return trace ? { summary, state, ...log, repeated } : summary;
}

function baseline(map, level) {
    const { summary, state, departures, arrivals, captures, snapshots, repeated } = run(regression(map, level), true);
    if (map === "line") return { level, departures, arrivals, D: state.nodes.D };
    const late = departures.filter(a => a.start >= 18000);
    const routes = Object.fromEntries([...Map.groupBy(late, a => a.from + "-" + a.to)].map(([k, v]) => [k, v.length]));
    const fronts = ["O", "W"].map(id => ({
        id, middle: snapshots[18000]?.[id], end: state.nodes[id],
        receivedLate: arrivals.filter(a => a.arrival > 18000 && a.to === id && a.side === a.previous).length,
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
        const configs = suite(mode === "review");
        if (path === "--summary") report(Array.from(configs, config => run(config)));
        else for (const config of configs) console.log(JSON.stringify(run(config)));
    } else if (mode === "replay") {
        console.log(JSON.stringify(run(JSON.parse(readFileSync(path, "utf8").trim()), true)));
    } else throw new Error("Usage: node scripts/node-wars.js [baseline|suite [--summary]|review [--summary]|replay file.json]");
}

module.exports = { run, regression, suite };
