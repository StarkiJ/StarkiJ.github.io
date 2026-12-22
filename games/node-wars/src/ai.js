(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const { HZ, LIMIT, sendCount } = commonJs ? require("./rules.js") : NodeWars.rules;
    const paces = {
        easy: { first: 3 * HZ, interval: 4 * HZ },
        normal: { first: HZ, interval: 2 * HZ },
        hard: { first: HZ, interval: HZ }
    };

    function expectedGarrison(node, steps) {
        if (!node.owner || node.troops >= LIMIT) return node.troops;
        return Math.min(LIMIT, node.troops + Math.floor((node.progress + steps) / HZ));
    }

    // tick is the next unprocessed step. Once the opening is over, keep its
    // original boundary even when the player changes the interval repeatedly.
    function reschedule(current, next, tick) {
        if (tick <= current.first) return { ...next, first: Math.max(tick, next.first) };
        if (current.interval === next.interval) return current;
        return { first: current.first, interval: next.interval, start: tick + next.interval };
    }

    function decide(state, map, schedule = paces.normal) {
        const { first, interval, start = first } = schedule;
        if (state.result || state.tick < start || (state.tick - start) % interval !== 0) return [];
        return state.sides.filter(side => side !== "blue").map(side => decideFor(state, map, side)).filter(Boolean);
    }

    function decideFor(state, map, side) {
        const { nodes, armies, tick } = state;
        let best = null;
        let bestScore = 0;
        for (const source of Object.values(nodes)) {
            if (source.owner !== side || source.troops < 2) continue;
            const from = source.id;
            const neighbors = map.neighbors(from);
            const rear = neighbors.every(id => nodes[id].owner === side);
            for (const to of neighbors) {
                const target = nodes[to];
                const steps = map.steps(from, to);
                const incoming = armies.filter(army => army.to === to);
                const support = incoming.filter(army => army.side === side).reduce((n, a) => n + a.troops, 0);
                const threat = incoming.filter(army => army.side !== side).reduce((n, a) => n + a.troops, 0);
                const defenders = expectedGarrison(target, steps);
                const strength = sendCount(source.troops, 75);
                let score = 0;
                let ratio = 50;
                if (target.owner === side) {
                    const deficit = threat - support - defenders;
                    if (threat && deficit >= 0 && strength > deficit) {
                        score = 400;
                        if (sendCount(source.troops, 50) <= deficit) ratio = 75;
                    } else if (rear && source.troops >= 6 &&
                        map.neighbors(to).some(id => nodes[id].owner !== side)) {
                        score = 50 + source.troops / 10;
                    }
                } else if (!target.owner) {
                    if (support || strength <= threat) continue;
                    score = 300 + map.neighbors(to).length * 2;
                    if (sendCount(source.troops, 50) <= threat) ratio = 75;
                } else if (strength > defenders + threat && !support) {
                    score = 200 + Math.min(50, strength - defenders - threat);
                    ratio = 75;
                }
                score -= steps / HZ;
                if (score > bestScore) {
                    bestScore = score;
                    best = { action: "send", tick, sequence: 0, side, from, to, ratio };
                }
            }
        }
        return best;
    }

    const ai = { paces, reschedule, decide };
    if (commonJs) module.exports = ai;
    else NodeWars.ai = ai;
})();
