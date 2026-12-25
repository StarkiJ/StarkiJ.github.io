(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const rules = commonJs ? require("./rules.js") : NodeWars.rules;

    function create(map, { seed = map.config?.seed ?? 0, commandInterval, initial } = {}) {
        const sides = Object.keys(map.spawns);
        const nodes = {};
        for (const { id } of map.nodes) {
            nodes[id] = { id, owner: null, troops: 0, progress: 0 };
        }
        for (const [owner, id] of Object.entries(map.spawns)) {
            Object.assign(nodes[id], { owner, troops: 30 });
        }
        // Headless scenarios may start with custom garrisons. Sample their actual opening once.
        for (const [id, [owner, troops, progress = 0]] of Object.entries(initial ?? {})) {
            if (!Object.hasOwn(nodes, id) || (owner !== null && !sides.includes(owner)) ||
                !Number.isInteger(troops) || troops < 0 || !Number.isInteger(progress) || progress < 0 || progress >= rules.HZ) {
                throw new Error("Invalid initial garrison: " + id);
            }
            Object.assign(nodes[id], { owner, troops, progress });
        }
        const state = { tick: 0, seed, sides, nodes, armies: [], nextId: 1,
            lastCommand: {}, defeats: {}, peaks: {}, lastCapture: 0, contests: {}, result: null,
            highlights: [] };
        recordStats(state, map);
        setCommandInterval(state, commandInterval);
        return state;
    }

    function recordStats(state, map) {
        const stats = rules.statistics(state);
        const eliminated = [];
        for (const side of state.sides) {
            const peak = state.peaks[side] ??= { nodes: 0, troops: 0 };
            peak.nodes = Math.max(peak.nodes, stats[side].nodes);
            peak.troops = Math.max(peak.troops, stats[side].troops);
            if (state.tick && !state.defeats[side] && !rules.alive(stats[side])) {
                state.defeats[side] = state.tick;
                eliminated.push(side);
            }
        }
        if (!state.tick) return stats;
        const remaining = state.sides.filter(side => rules.alive(stats[side]));
        if (eliminated.length) state.highlights.push({ type: "elimination", tick: state.tick, eliminated, remaining });
        if (remaining.length < 2) return stats;

        for (const key of ["troops", "income", "nodes"]) {
            let leader, best = -1, second = -1;
            for (const side of remaining) {
                const count = stats[side][key];
                if (count > best) {
                    second = best;
                    best = count;
                    leader = side;
                } else second = Math.max(second, count);
            }
            const enough = key === "troops" ? best - second >= 10 && best * 100 >= second * 115 :
                key === "income" ? best - second >= 2 : best * 2 > map.nodes.length;
            if (enough && !state.highlights.some(event => event.type === key && event.side === leader)) {
                state.highlights.push({ tick: state.tick, type: key, side: leader, value: best, rival: second });
            }
        }
        return stats;
    }

    function setCommandInterval(state, seconds) {
        state.commandTicks = rules.timings.commandInterval.ticks(seconds);
    }

    function depart(state, army, events) {
        state.nodes[army.from].troops -= army.troops;
        army.id = state.nextId++;
        state.armies.push(army);
        events.push({ type: "depart", army: { ...army } });
    }

    // Only successful manual dispatches and new or changed routes spend a command.
    function takeCommand(state, order, events) {
        if (rules.commandWait(state, order.side)) {
            events.push({ type: "reject", order, error: "指令冷却中" });
            return false;
        }
        state.lastCommand[order.side] = state.tick;
        return true;
    }

    function issueOrders(state, map, orders, events) {
        const sent = new Set();
        for (const order of [...orders].sort((a, b) => a.sequence - b.sequence)) {
            if (order.action === "supply" || order.action === "stop") {
                const error = rules.supplyError(state, map, order);
                if (error) {
                    events.push({ type: "reject", order, error });
                    continue;
                }
                const node = state.nodes[order.from];
                if (order.action === "stop") delete node.supply;
                else if (node.supply?.to !== order.to) {
                    if (!takeCommand(state, order, events)) continue;
                    node.supply = { to: order.to, next: state.tick + rules.HZ };
                }
                events.push({ type: order.action, side: order.side, from: order.from, to: node.supply?.to });
                continue;
            }
            if (sent.has(order.from)) continue;
            const army = rules.dispatch(state, map, order);
            if (!army || !takeCommand(state, order, events)) continue;
            sent.add(army.from);
            depart(state, army, events);
        }
        for (const { id: from, owner: side, troops, supply } of Object.values(state.nodes)) {
            if (supply?.next !== state.tick) continue;
            supply.next += rules.HZ;
            if (sent.has(from) || troops <= 1) continue;
            const { to } = supply;
            depart(state, { side, from, to, troops: troops - 1, start: state.tick,
                arrival: state.tick + map.steps(from, to) }, events);
        }
    }

    function intercept(state, events) {
        if (state.armies.length < 2) return;
        const bySource = new Map();
        for (const army of state.armies) {
            if (!bySource.has(army.from)) bySource.set(army.from, []);
            bySource.get(army.from).push(army);
        }
        const meetings = [];
        for (const a of state.armies) {
            if (a.from > a.to) continue;
            for (const b of bySource.get(a.to) ?? []) {
                if (b.to !== a.from || a.side === b.side) continue;
                // Equal speeds on one edge: a.start + b.start + duration = 2t.
                // Only the open edge during (tick, tick + 1] belongs to this step.
                const time = (a.arrival + b.start) / 2;
                if (time > state.tick && time <= state.tick + 1 &&
                    time > a.start && time > b.start && time < a.arrival && time < b.arrival) {
                    meetings.push({ time, a, b });
                }
            }
        }
        meetings.sort((x, y) => x.time - y.time || x.a.id - y.a.id || x.b.id - y.b.id);
        for (const { time, a, b } of meetings) {
            const losses = Math.min(a.troops, b.troops);
            if (!losses) continue;
            a.troops -= losses;
            b.troops -= losses;
            events.push({ type: "intercept", time, from: a.from, to: a.to, losses });
        }
        if (meetings.length) state.armies = state.armies.filter(army => army.troops);
    }

    // Keep only the most recent public result for each side and destination.
    function rememberBattle(state, id, previousOwner, owner, group) {
        const tick = state.tick + 1;
        const record = state.contests[id] ??= { changed: 0, changes: 0, sides: {} };
        if (owner !== previousOwner) {
            state.lastCapture = tick;
            record.changes = tick - record.changed <= 15 * rules.HZ ? record.changes + 1 : 1;
            record.changed = tick;
            record.sides = {};
        }
        for (const side of new Set(group.map(army => army.side))) {
            const previous = record.sides[side];
            const recent = previous && tick - previous.tick <= 12 * rules.HZ;
            const misses = owner === side ? 0 : 1 + (recent ? previous.misses : 0);
            record.sides[side] = { tick, misses };
        }
    }

    function step(state, map, orders = []) {
        if (state.result) return [];
        const events = [];
        issueOrders(state, map, orders, events);
        intercept(state, events);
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
            const { owner, troops, progress, losses } = rules.resolve(node, group, state.seed, state.tick + 1);
            results.push({ id, owner, troops, progress });
            events.push({ type: "arrive", id, losses, armies: group, previous: node.owner });
            rememberBattle(state, id, node.owner, owner, group);
            if (owner !== node.owner) events.push({ type: "capture", id, owner });
        }
        for (const result of results) {
            const node = state.nodes[result.id];
            // Orders belong to the source. A change at the destination just changes who we fight.
            if (node.owner !== result.owner && node.supply) {
                events.push({ type: "cut", side: node.owner, from: node.id, to: node.supply.to });
                delete node.supply;
            }
            Object.assign(node, result);
        }

        state.tick++;
        state.result = rules.outcome(state, recordStats(state, map));
        if (state.result) events.push({ type: "end", result: state.result });
        return events;
    }

    const engine = { create, step, setCommandInterval };
    if (commonJs) module.exports = engine;
    else NodeWars.engine = engine;
})();
