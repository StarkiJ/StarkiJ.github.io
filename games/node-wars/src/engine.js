(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const rules = commonJs ? require("./rules.js") : NodeWars.rules;

    function create(map) {
        const nodes = {};
        for (const { id } of map.nodes) {
            nodes[id] = { id, owner: null, troops: 0, progress: 0 };
        }
        for (const [owner, id] of Object.entries(map.spawns)) {
            Object.assign(nodes[id], { owner, troops: 30 });
        }
        return { tick: 0, nodes, armies: [], nextId: 1, result: null };
    }

    function step(state, map, orders = []) {
        if (state.result) return [];
        const events = [];
        const sent = new Set();
        for (const order of [...orders].sort((a, b) => a.sequence - b.sequence)) {
            if (sent.has(order.from)) continue;
            const army = rules.dispatch(state, map, order);
            if (!army) continue;
            sent.add(army.from);
            state.nodes[army.from].troops -= army.troops;
            army.id = state.nextId++;
            state.armies.push(army);
            events.push({ type: "depart", army });
        }

        for (const node of Object.values(state.nodes)) {
            const next = rules.production(node);
            if (next.troops > node.troops) events.push({ type: "produce", id: node.id });
            Object.assign(node, next);
        }

        const arrivals = new Map();
        state.armies = state.armies.filter(army => {
            if (army.arrival !== state.tick + 1) return true;
            if (!arrivals.has(army.to)) arrivals.set(army.to, []);
            arrivals.get(army.to).push(army);
            return false;
        });
        const results = [];
        for (const [id, group] of arrivals) {
            const node = state.nodes[id];
            const { owner, troops, progress, losses } = rules.resolve(node, group);
            results.push({ id, owner, troops, progress });
            events.push({ type: "arrive", id, losses });
            if (owner !== node.owner) events.push({ type: "capture", id, owner });
        }
        for (const result of results) Object.assign(state.nodes[result.id], result);

        state.tick++;
        state.result = rules.outcome(state);
        if (state.result) events.push({ type: "end", result: state.result });
        return events;
    }

    const engine = { create, step };
    if (commonJs) module.exports = engine;
    else NodeWars.engine = engine;
})();
