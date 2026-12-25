(() => {
    "use strict";

    const HZ = 30;
    const LIMIT = 100;
    const RATIOS = [25, 50, 75, 100];

    // Settings use tenths of a second. Never let a fractional tick enter the decision clock.
    function timeRange(min, max, fallback) {
        const seconds = value => Number.isFinite(value) && value >= min && value <= max && Number.isInteger(value * 10)
            ? value : fallback;
        return { min, max, step: 0.1, seconds, ticks: value => Math.round(seconds(value) * HZ) };
    }

    const commandTiming = timeRange(0, 2, 0.2);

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

    function canSpectate(state, stats = statistics(state)) {
        return state.result === "defeat" && Object.values(stats).filter(alive).length >= 2;
    }

    function outcome(state, stats = statistics(state)) {
        const count = Object.keys(state.nodes).length;
        const winner = state.sides.find(side => stats[side].nodes === count &&
            state.armies.every(army => army.side === side));
        if (!Object.values(stats).some(alive)) return "draw";
        // A spectator keeps watching the remaining computers after blue falls.
        if (state.spectator) return winner ?? null;
        if (winner === "blue") return "victory";
        return alive(stats.blue) ? null : "defeat";
    }

    const rules = { HZ, LIMIT, RATIOS, timeRange, commandTiming, commandWait, sendCount, dispatch, supplyError, producing, production, resolve,
        statistics, alive, canSpectate, outcome };
    if (typeof module === "object" && module.exports) module.exports = rules;
    else (globalThis.NodeWars ??= {}).rules = rules;
})();
