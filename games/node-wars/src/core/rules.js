(() => {
    "use strict";

    const HZ = 30;
    const LIMIT = 100;
    const RATIOS = [25, 50, 75, 100];

    // Settings use tenths of a second. Never let a fractional tick enter the decision clock.
    function timeRange(max, fallback) {
        const valid = value => Number.isFinite(value) && value >= 0 && value <= max && Number.isInteger(value * 10);
        const seconds = value => valid(value) ? value : fallback;
        return { min: 0, max, step: 0.1, seconds, valid, ticks: value => Math.round(seconds(value) * HZ),
            validTicks: ticks => Number.isInteger(ticks) && valid(ticks / HZ) };
    }

    const timings = {
        commandInterval: timeRange(2, 0.2),
        firstDelay: timeRange(5, 0),
        aiInterval: timeRange(5, 1)
    };

    const defaultSettings = {
        commandInterval: timings.commandInterval.seconds(),
        pace: { level: "normal", first: timings.firstDelay.ticks(), interval: timings.aiInterval.ticks() }
    };

    function selectSide(map, preferred) {
        const sides = Object.keys(map.spawns);
        return sides.includes(preferred) ? preferred : sides[0];
    }

    function commandWait(state, side) {
        const last = state.lastCommand[side];
        return last === undefined ? 0 : Math.max(0, last + state.commandTicks - state.tick);
    }

    function sendCount(troops, ratio) {
        if (!RATIOS.includes(ratio) || troops <= 0) return 0;
        if (ratio === 100) return troops;
        return Math.min(troops - 1, Math.max(1, Math.floor(troops * ratio / 100)));
    }

    function dispatch(state, map, order) {
        const { tick, side, action, from, to, ratio } = order;
        const source = state.nodes[from];
        if (state.result || tick !== state.tick || action !== "send" ||
            !side || source?.owner !== side) return null;
        const steps = map.steps(from, to);
        const troops = sendCount(source.troops, ratio);
        if (!steps || !troops) return null;
        return { side, from, to, troops, start: tick, arrival: tick + steps };
    }

    function supplyError(state, map, order) {
        const { tick, side, action, from, to } = order;
        const source = state.nodes[from];
        if (state.result || tick !== state.tick || !side || source?.owner !== side) return "请选择己方节点";
        if (action === "stop") return source.supply ? null : "该节点未设置持续派兵";
        if (action !== "supply" || from === to || !state.nodes[to] || !map.steps(from, to)) {
            return "只能派往直接相连的节点";
        }
        for (let id = to; id; id = state.nodes[id].supply?.to) {
            if (id === from) return "派兵路线会形成循环";
        }
        return null;
    }

    // Rebuild player orders from the local seat and simulation clock, including on the server.
    function prepareOrder(state, map, side, { action, from, to, ratio }, pending = []) {
        if (state.result || typeof from !== "string" || !Object.hasOwn(state.nodes, from) ||
            !side || state.nodes[from].owner !== side) return { error: "请选择己方节点" };
        if (action !== "stop" && (typeof to !== "string" || !Object.hasOwn(state.nodes, to))) {
            return { error: "目标无效" };
        }
        const order = { action, from, to, side, tick: state.tick };
        let army;
        if (action === "send") {
            order.ratio = ratio;
            army = dispatch(state, map, order);
            if (!army) return { error: "无法派兵，请检查路线和兵力" };
        } else {
            const error = supplyError(state, map, order);
            if (error) return { error };
            if (action === "supply" && state.nodes[from].supply?.to === to) return { unchanged: true };
        }
        if (action !== "stop") {
            const wait = pending.some(item => item.action !== "stop")
                ? state.commandTicks : commandWait(state, side);
            if (wait) return { error: "指令冷却中", wait };
        }
        if (army && pending.some(item => item.action === "send" && item.from === from)) {
            return { error: "该节点已派兵" };
        }
        return { order, army };
    }

    function producing(node) {
        return node.owner !== null && node.troops < LIMIT;
    }

    function production(node, steps = 1) {
        if (!producing(node)) return { troops: node.troops, progress: 0 };
        const elapsed = node.progress + steps;
        const troops = Math.min(LIMIT, node.troops + Math.floor(elapsed / HZ));
        return { troops, progress: troops === LIMIT ? 0 : elapsed % HZ };
    }

    // Break ties with one stable ranking for the entire battle, independent
    // of arrival order and of any other battles on this tick.
    function priority(seed, tick, id, side) {
        let value = seed >>> 0;
        for (const char of `${tick}:${id}:${side}`) {
            value = Math.imul(value ^ char.charCodeAt(0), 16777619) >>> 0;
        }
        return value;
    }

    function resolve(node, arrivals, seed = 0, tick = 0) {
        const totals = new Map();
        if (node.troops) totals.set(node.owner, node.troops);
        for (const army of arrivals) totals.set(army.side, (totals.get(army.side) ?? 0) + army.troops);
        const forces = [...totals].map(([side, troops]) => ({
            side, troops, rank: priority(seed, tick, node.id, side)
        }));
        let losses = 0;
        while (forces.length > 1) {
            forces.sort((a, b) => b.troops - a.troops || a.rank - b.rank || (a.side < b.side ? -1 : 1));
            const pairs = forces.length === 2 ? forces[1].troops : 1;
            forces[0].troops -= pairs;
            forces[1].troops -= pairs;
            losses += pairs;
            if (!forces[1].troops) forces.splice(1, 1);
            if (!forces[0].troops) forces.shift();
        }
        const { side: owner = null, troops = 0 } = forces[0] ?? {};
        return {
            owner, troops, losses,
            progress: owner === node.owner && troops < LIMIT ? node.progress : 0
        };
    }

    function statistics(state) {
        const stats = Object.fromEntries(state.sides.map(side => [side, { nodes: 0, troops: 0, income: 0 }]));
        for (const node of Object.values(state.nodes)) {
            if (!node.owner) continue;
            const side = stats[node.owner];
            side.nodes++;
            side.troops += node.troops;
            if (producing(node)) side.income++;
        }
        for (const army of state.armies) stats[army.side].troops += army.troops;
        return stats;
    }

    function alive(side) {
        return side.nodes > 0 || side.troops > 0;
    }

    function canSpectate(state, side) {
        return Object.hasOwn(state.defeats, side) && state.sides.length - Object.keys(state.defeats).length >= 2;
    }

    function outcome(state, stats = statistics(state)) {
        const count = Object.keys(state.nodes).length;
        const winner = state.sides.find(side => stats[side].nodes === count &&
            state.armies.every(army => army.side === side));
        if (!Object.values(stats).some(alive)) return "draw";
        return winner ?? null;
    }

    function playerResult({ result, defeats }, side) {
        if (side === null || result === "draw") return result;
        if (result === side) return "victory";
        return result || Object.hasOwn(defeats, side) ? "defeat" : null;
    }

    const rules = { HZ, LIMIT, RATIOS, timings, defaultSettings, commandWait, sendCount, dispatch, supplyError, producing, production, resolve,
        selectSide, prepareOrder, statistics, alive, canSpectate, outcome, playerResult };
    if (typeof module === "object" && module.exports) module.exports = rules;
    else (globalThis.NodeWars ??= {}).rules = rules;
})();
