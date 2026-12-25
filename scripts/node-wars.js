const { readFileSync } = require("node:fs");
const libs = require("../games/node-wars/src/libraries.js").loadLibraries();
const maps = require("../games/node-wars/src/maps/maps.js");
const { fromRecipe } = require("../games/node-wars/src/maps/generator.js");
const engine = require("../games/node-wars/src/core/engine.js");
const ai = require("../games/node-wars/src/core/ai.js");
const { playerResult } = require("../games/node-wars/src/core/rules.js");

const line = {
    id: "line", spawns: { blue: "E", orange: "A" },
    nodes: [..."ABCDE"].map((id, i) => ({ id, x: i * 5, y: 0 })),
    edges: ["AB", "BC", "CD", "DE"].map(pair => [...pair])
};

function board({ map, sideCount }) {
    const recipe = typeof map === "string" ? { id: map, sideCount } : map;
    return maps.build(libs.graphlib, map === "line" ? line : fromRecipe(libs, recipe));
}

function rotateSpawns(data, rotate) {
    const ids = Object.values(data.spawns);
    const spawns = Object.fromEntries(Object.keys(data.spawns).map((side, i) => [side, ids[(i + rotate) % ids.length]]));
    return { ...data, spawns };
}

function run(config, trace = false) {
    const { bots = {}, orders = [], rotate = 0, limit = 36000 } = config;
    if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(rotate) || rotate < 0) {
        throw new Error("Expected a positive step limit and a nonnegative rotation");
    }
    const baseMap = board(config);
    const map = rotate ? rotateSpawns(baseMap, rotate) : baseMap;
    const state = engine.create(map, config);
    const { playerSide = state.sides[0] } = config;
    if (playerSide !== null && !state.sides.includes(playerSide)) throw Error("Invalid viewpoint");
    const schedules = Object.entries(bots).map(([side, level]) => {
        const pace = typeof level === "string" ? ai.paces[level] : level;
        if (!state.sides.includes(side) || !Number.isInteger(pace?.first) || !Number.isInteger(pace.interval)
            || (pace.level && !Object.hasOwn(ai.paces, pace.level))
            || pace.first < 0 || pace.interval < 0) throw new Error("Invalid bot: " + side);
        return [side, pace];
    });
    const scripted = Map.groupBy(orders, order => order.tick);
    const log = { orders: [], departures: [], arrivals: [], captures: [] };
    while (!playerResult(state, playerSide) && state.tick < limit) {
        const tick = state.tick;
        const commands = [...(scripted.get(tick) ?? [])];
        for (const [side, pace] of schedules) commands.push(...ai.decide(state, map, pace, [side]));
        if (trace) log.orders.push(...commands);
        const events = engine.step(state, map, commands);
        if (!trace) continue;
        for (const event of events) {
            if (event.type === "capture") log.captures.push({ tick: state.tick, id: event.id, owner: event.owner });
            if (event.type === "depart") log.departures.push(event.army);
            if (event.type === "arrive") {
                for (const army of event.armies) log.arrivals.push({ ...army, previous: event.previous });
            }
        }
    }
    const summary = { ...config, limit, seed: state.seed, spawns: map.spawns,
        result: playerResult(state, playerSide) ?? "timeout", ticks: state.tick };
    return trace ? { summary, state, ...log } : summary;
}

if (require.main === module) {
    const [, , mode, path] = process.argv;
    if (mode !== "replay" || !path) throw new Error("Usage: node scripts/node-wars.js replay match.json");
    console.log(JSON.stringify(run(JSON.parse(readFileSync(path, "utf8")), true)));
}

module.exports = { run };
