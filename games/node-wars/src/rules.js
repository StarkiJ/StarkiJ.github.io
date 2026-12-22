(() => {
    "use strict";

    const HZ = 30;
    const LIMIT = 100;
    const RATIOS = [25, 50, 75, 100];

    function sendCount(troops, ratio) {
        if (!RATIOS.includes(ratio) || troops <= 0) return 0;
        if (ratio === 100) return troops;
        return Math.min(troops - 1, Math.max(1, Math.floor(troops * ratio / 100)));
    }

    function dispatch(state, map, order) {
        const { tick, side, action, from, to, ratio } = order;
        const source = state.nodes[from];
        if (state.result || tick !== state.tick || action !== "send" ||
            !side || source?.owner !== side || !map.steps(from, to)) return null;
        const troops = sendCount(source.troops, ratio);
        if (!troops) return null;
        return { side, from, to, troops, start: tick, arrival: tick + map.steps(from, to) };
    }

    function producing(node) {
        return node.owner !== null && node.troops < LIMIT;
    }

    function production(node) {
        if (!producing(node)) return { troops: node.troops, progress: 0 };
        const progress = node.progress + 1;
        return { troops: node.troops + Number(progress === HZ), progress: progress % HZ };
    }

    // Resolve the entire arrival group against the post-production garrison.
    function resolve(node, arrivals) {
        const totals = { blue: 0, orange: 0 };
        if (node.owner) totals[node.owner] = node.troops;
        for (const army of arrivals) totals[army.side] += army.troops;
        const delta = totals.blue - totals.orange;
        const owner = delta > 0 ? "blue" : delta < 0 ? "orange" : null;
        const troops = Math.abs(delta);
        return {
            owner, troops,
            progress: owner === node.owner && troops < LIMIT ? node.progress : 0,
            losses: Math.min(totals.blue, totals.orange)
        };
    }

    function statistics(state) {
        const stats = {
            blue: { nodes: 0, troops: 0, income: 0 },
            orange: { nodes: 0, troops: 0, income: 0 }
        };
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

    function outcome(state) {
        const { blue, orange } = statistics(state);
        const count = Object.keys(state.nodes).length;
        if (blue.nodes === count) return "victory";
        if (orange.nodes === count) return "defeat";
        if (blue.nodes || blue.troops) return null;
        return orange.nodes || orange.troops ? "defeat" : "draw";
    }

    const rules = { HZ, LIMIT, RATIOS, sendCount, dispatch, producing, production, resolve, statistics, outcome };
    if (typeof module === "object" && module.exports) module.exports = rules;
    else (globalThis.NodeWars ??= {}).rules = rules;
})();
