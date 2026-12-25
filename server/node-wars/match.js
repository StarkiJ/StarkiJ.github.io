"use strict";

const engine = require("../../games/node-wars/src/core/engine.js");
const ai = require("../../games/node-wars/src/core/ai.js");
const rules = require("../../games/node-wars/src/core/rules.js");
const maps = require("../../games/node-wars/src/maps/maps.js");
const generator = require("../../games/node-wars/src/maps/generator.js");

// Clients select a recipe. They never supply the graph, garrisons, clock or AI orders.
function battlefield(libs, recipe) {
    if (!recipe) throw Error("请选择地图");
    const { id, sideCount, version, seed, nodeCount, density } = recipe;
    const data = id === "random"
        ? generator.generate(libs.d3, libs.graphlib, { sideCount, version, seed, nodeCount, density })
        : maps.getPreset(id, sideCount);
    if (!data) throw Error("无效地图");
    return { data, map: maps.build(libs.graphlib, data) };
}

class Match {
    constructor(room, now) {
        this.map = room.field.map;
        this.pace = ai.paces[room.level];
        // Global outcome (a side or draw), independent of any player's elimination.
        this.state = engine.create(this.map, undefined, true, room.interval);
        this.start = now + 3000;
        this.orders = new Map();
        this.events = [];
        this.peaks = rules.statistics(this.state);
        this.defeats = {};
    }

    queue(side, { action, from, to, ratio }) {
        const state = this.state;
        if (state.result || typeof from !== "string" || !Object.hasOwn(state.nodes, from) ||
            state.nodes[from].owner !== side) return "请选择己方节点";
        if (action !== "stop" && (typeof to !== "string" || !Object.hasOwn(state.nodes, to))) return "目标无效";
        const order = { action, from, to, ratio, side, tick: state.tick };
        if (action === "send") {
            if (!rules.dispatch(state, this.map, order)) return "无法派兵，请检查路线和兵力";
        } else {
            const error = rules.supplyError(state, this.map, order);
            if (error) return error;
        }
        if (action !== "stop" && rules.commandWait(state, side)) return "指令冷却中";
        // Each side can revise its secret opening order during the countdown.
        const pending = this.orders.get(side) ?? [];
        if (!state.tick) pending.length = 0;
        if (pending.length >= 8) return "指令过于频繁";
        pending.push(order);
        this.orders.set(side, pending);
        return null;
    }

    advance(now, bots) {
        const { state, map } = this;
        const target = Math.floor((now - this.start) * rules.HZ / 1000);
        // Bound catch-up after the host wakes up from sleep.
        const until = Math.min(target, state.tick + rules.HZ);
        if (target > until) this.start = now - until * 1000 / rules.HZ;
        let broadcast = false;
        while (!state.result && state.tick < until) {
            const orders = state.sides.flatMap(side => this.orders.get(side) ?? []);
            this.orders.clear();
            orders.forEach((order, i) => { order.sequence = i; });
            orders.push(...ai.decide(state, map, this.pace, bots));
            for (const event of engine.step(state, map, orders)) {
                if (["arrive", "intercept", "cut", "reject", "supply", "stop"].includes(event.type)) {
                    this.events.push(event);
                }
            }
            const stats = rules.statistics(state);
            for (const side of state.sides) {
                const peak = this.peaks[side];
                peak.nodes = Math.max(peak.nodes, stats[side].nodes);
                peak.troops = Math.max(peak.troops, stats[side].troops);
                if (!rules.alive(stats[side])) this.defeats[side] ??= state.tick;
            }
            if (state.tick % 3 === 0 || state.result) broadcast = true;
        }
        return broadcast;
    }

    snapshot(now, events = []) {
        const { tick, sides, nodes, armies, lastCommand, commandTicks, result } = this.state;
        return {
            type: "frame", remaining: Math.max(0, this.start - now), events,
            state: { tick, sides, nodes, armies, lastCommand, commandTicks, result },
            peaks: this.peaks, defeats: this.defeats
        };
    }
}

module.exports = { battlefield, Match };
