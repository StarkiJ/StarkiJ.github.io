// Headless matches. All commands, including the blue computer's, go through engine.step.
const engine = require("../../games/node-wars/src/core/engine.js");
const ai = require("../../games/node-wars/src/core/ai.js");
const { HZ, LIMIT } = require("../../games/node-wars/src/core/rules.js");

function rotateSpawns(data, rotate) {
    const ids = Object.values(data.spawns);
    const spawns = Object.fromEntries(Object.keys(data.spawns).map((side, i) => [side, ids[(i + rotate) % ids.length]]));
    return { ...data, spawns };
}

function simulate(baseMap, config, trace = false, observe) {
    const { bots = {}, orders = [], initial = {}, rotate = 0, limit = 36000, spectator = false } = config;
    if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(rotate) || rotate < 0) {
        throw new Error("Expected a positive step limit and a nonnegative rotation");
    }
    const map = rotate ? rotateSpawns(baseMap, rotate) : baseMap;
    const state = engine.create(map, config.seed, spectator, config.commandInterval);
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
            || pace.first < 0 || pace.interval < 0) throw new Error("Invalid bot: " + side);
        return [side, pace];
    });
    const scripted = Map.groupBy(orders, order => order.tick);
    const log = { orders: [], departures: [], arrivals: [], captures: [] };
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
    while (!state.result && state.tick < limit) {
        const tick = state.tick;
        observe?.(state, schedules);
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
    return trace ? { summary, state, ...log } : summary;
}

module.exports = { simulate };
