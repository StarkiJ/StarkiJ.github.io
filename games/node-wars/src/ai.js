(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const { HZ, LIMIT, sendCount } = commonJs ? require("./rules.js") : NodeWars.rules;

    function expectedGarrison(node, steps) {
        if (!node.owner || node.troops >= LIMIT) return node.troops;
        return Math.min(LIMIT, node.troops + Math.floor((node.progress + steps) / HZ));
    }

    // The normal opponent makes one decision per second from the same visible
    // snapshot as the player. Waiting is preferable to a losing attack.
    function decide(state, map) {
        if (state.result || !state.tick || state.tick % HZ) return [];
        const { nodes, armies, tick } = state;
        let best = null;
        let bestScore = 0;
        for (const source of Object.values(nodes)) {
            if (source.owner !== "orange" || source.troops < 2) continue;
            const from = source.id;
            const neighbors = map.neighbors(from);
            const rear = neighbors.every(id => nodes[id].owner === "orange");
            for (const to of neighbors) {
                const target = nodes[to];
                const steps = map.steps(from, to);
                const incoming = armies.filter(army => army.to === to);
                const support = incoming.filter(army => army.side === "orange").reduce((n, a) => n + a.troops, 0);
                const threat = incoming.filter(army => army.side === "blue").reduce((n, a) => n + a.troops, 0);
                const defenders = expectedGarrison(target, steps);
                const strength = sendCount(source.troops, 75);
                let score = 0;
                let ratio = 50;
                if (target.owner === "orange") {
                    const deficit = threat - support - defenders;
                    if (threat && deficit >= 0 && strength > deficit) {
                        score = 400;
                        if (sendCount(source.troops, 50) <= deficit) ratio = 75;
                    } else if (rear && source.troops >= 6 &&
                        map.neighbors(to).some(id => nodes[id].owner !== "orange")) {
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
                    best = { action: "send", tick, sequence: 0, side: "orange", from, to, ratio };
                }
            }
        }
        return best ? [best] : [];
    }

    const ai = { decide };
    if (commonJs) module.exports = ai;
    else NodeWars.ai = ai;
})();
