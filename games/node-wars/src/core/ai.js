(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const { HZ, LIMIT, commandWait, sendCount, production, resolve, supplyError } = commonJs ? require("./rules.js") : NodeWars.rules;
    const defaultPace = { first: 0, interval: HZ, level: "normal" };
    // Headless benchmarks use fixed timings independent of the game's defaults.
    const paces = {
        easy: { first: 3 * HZ, interval: 4 * HZ, level: "easy" },
        normal: { first: HZ, interval: 2 * HZ, level: "normal" },
        hard: { first: HZ, interval: HZ, level: "hard" }
    };

    // Preserve the opening boundary when changing the interval after the first turn.
    function reschedule(current, next, tick) {
        if (tick <= current.first) return { ...next, first: Math.max(tick, next.first) };
        const start = current.interval === next.interval ? current.start : tick + next.interval;
        return { ...next, first: current.first, start };
    }

    function safeRear(state, map, side, from) {
        return map.neighbors(from).every(id => state.nodes[id].owner === side) &&
            !state.armies.some(a => a.to === from && a.side !== side);
    }

    function stopSupplies(state, side, keep = () => false) {
        return Object.values(state.nodes)
            .filter(n => n.owner === side && n.supply && !keep(n.id))
            .map(n => ({ action: "stop", tick: state.tick, sequence: -1, side, from: n.id }));
    }

    function decide(state, map, schedule = defaultPace, sides) {
        const { first, start = first } = schedule;
        // Zero removes the extra delay. A simulation step is the smallest decision window.
        const interval = Math.max(1, schedule.interval);
        if (state.result || state.tick < start || (state.tick - start) % interval !== 0) return [];
        const computers = sides ?? state.sides.filter(side => side !== "blue");
        const orders = [];
        for (const side of computers) {
            // Stop exposed routes before this tick's automatic departures, even during cooldown.
            if (schedule.level === "hard") {
                orders.push(...stopSupplies(state, side, from => safeRear(state, map, side, from)));
            }
            if (commandWait(state, side)) continue;
            const order = decideFor(state, map, side, interval, schedule.level);
            if (order) orders.push(order);
        }
        return orders;
    }

    // Independent, reproducible choices. No shared generator or dependency on bot order.
    function preference(seed, side, tick, key) {
        let n = seed >>> 0;
        for (const ch of side + ":" + tick + ":" + key) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
        n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
        return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    }

    function grow(node, steps) {
        return { ...node, ...production(node, steps) };
    }

    // Merge waves at the same ETA. A late recapture does not prevent an earlier loss.
    function predict(state, node, armies, until = Infinity) {
        let current = node;
        let tick = state.tick;
        let lost = Infinity;
        const sorted = armies.filter(a => a.arrival <= until).sort((a, b) => a.arrival - b.arrival);
        for (let i = 0; i < sorted.length;) {
            const arrival = sorted[i].arrival;
            const wave = [];
            while (sorted[i]?.arrival === arrival) wave.push(sorted[i++]);
            const battle = resolve(grow(current, arrival - tick), wave, state.seed, arrival);
            current = { ...battle, id: node.id };
            if (current.owner !== node.owner) lost = Math.min(lost, arrival);
            tick = arrival;
        }
        if (Number.isFinite(until)) current = grow(current, until - tick);
        return { ...current, lost };
    }

    // Multi-source Dijkstra on friendly roads. Each rear post serves the closest
    // requesting front. Rebuild after every turn so captured relays cannot be used.
    function reinforce(posts, map, offer, continuous) {
        const open = new Set();
        for (const post of posts.values()) {
            if (post.need > 0) {
                post.distance = 0;
                post.front = post;
                open.add(post);
            }
        }
        while (open.size) {
            let next;
            for (const p of open) if (!next || p.distance < next.distance) next = p;
            open.delete(next);
            for (const id of next.neighbors) {
                const post = posts.get(id);
                if (!post || post.border || post.lost < Infinity) continue;
                const distance = next.distance + map.steps(id, next.id);
                if (distance >= post.distance) continue;
                Object.assign(post, { distance, next, front: next.front });
                open.add(post);
            }
        }
        for (const post of posts.values()) {
            if (!post.next || !post.ratios.length) continue;
            // Existing lines leave only one soldier behind. Don't wait for six to reroute them.
            if (post.troops < 6 && !(continuous && post.supply)) continue;
            // Continuous relays can forward troops even while the next batch is on the road.
            if (!continuous && (post.support || post.next.support)) continue;
            let need = post.front.need;
            for (let p = post.next; p !== post.front; p = p.next) {
                // In transit to a relay is reserved, never spendable there until arrival.
                need -= p.support + Math.max(0, p.troops - 5);
            }
            if (need <= 0) continue;
            const ratio = post.ratios.findLast(r => sendCount(post.troops, r) >= need) ?? post.ratios[0];
            const useful = Math.min(need, sendCount(post.troops, ratio));
            const pressure = post.troops >= LIMIT ? 20 : 0;
            offer(post.id, post.next.id, ratio, 60 + Math.min(80, useful) + pressure - post.distance / HZ, continuous);
        }
    }

    function assessPosts(state, map, side, easy, arrivals) {
        const { nodes } = state;
        const posts = new Map();
        for (const node of Object.values(nodes)) {
            if (node.owner !== side) continue;
            const { id, troops } = node;
            const neighbors = map.neighbors(id);
            const border = neighbors.some(to => nodes[to].owner !== side);
            const waves = arrivals(id);
            const support = waves.reduce((n, a) => n + (a.side === side ? a.troops : 0), 0);
            const lost = waves.length ? predict(state, node, waves).lost : Infinity;
            // Try smaller legal sends if a sortie would expose the origin.
            const ratios = troops < 2 ? [] : [75, 50, 25].filter(ratio => {
                const remaining = troops - sendCount(troops, ratio);
                return easy || !waves.length || predict(state, { ...node, troops: remaining }, waves).lost === Infinity;
            });
            posts.set(id, { id, troops, supply: node.supply, neighbors, border, support, lost, ratios, distance: Infinity, need: 0 });
        }
        return posts;
    }

    // An enemy one road beyond the objective could respond on its next turn.
    function counterattack(nodes, map, side, to, neighbors, horizon) {
        let rival = 0;
        for (const id of neighbors) {
            const enemy = nodes[id];
            if (enemy.owner && enemy.owner !== side && map.steps(id, to) <= horizon) {
                rival = Math.max(rival, sendCount(enemy.troops, 50));
            }
        }
        return rival;
    }

    function decideFor(state, map, side, interval, level = defaultPace.level) {
        const { nodes, armies, tick, seed } = state;
        const easy = level === "easy";
        const hard = level === "hard";
        const nextTurn = Math.max(1, Math.ceil(state.commandTicks / interval)) * interval;
        const incoming = new Map();
        for (const army of armies) {
            if (!incoming.has(army.to)) incoming.set(army.to, []);
            incoming.get(army.to).push(army);
        }
        const arrivals = id => incoming.get(id) ?? [];
        const bias = key => preference(seed, side, tick, key);
        const stalled = tick - state.lastCapture > (12 + bias("wait") * 10) * HZ;
        // Keep a consistent willingness to save for a larger assault over several turns.
        const patience = preference(seed, side, Math.floor(tick / (60 * HZ)), "rally");
        let best = null;
        let bestScore = 0;
        function offer(from, to, ratio, score, continuous = false) {
            score += bias(from + ":" + to) * (stalled ? 12 : 0.25);
            if (score <= bestScore) return;
            const order = { tick, sequence: 0, side, from, to };
            if (continuous && safeRear(state, map, side, from)) {
                // Keep the current cadence. A redundant route must not crowd out another move.
                order.action = "supply";
                if (nodes[from].supply?.to === to || supplyError(state, map, order)) return;
            } else {
                order.action = "send";
                order.ratio = ratio;
            }
            bestScore = score;
            best = order;
        }

        const posts = assessPosts(state, map, side, easy, arrivals);
        const joint = new Map();
        for (const post of posts.values()) {
            const { id: from, troops, neighbors, ratios } = post;
            const ratio = ratios[0];
            const strength = sendCount(troops, ratio);
            let desired = Infinity;
            for (const to of neighbors) {
                const target = nodes[to];
                const steps = map.steps(from, to);
                const arrival = tick + steps;
                const waves = arrivals(to);
                const friend = posts.get(to);
                if (friend) {
                    if (easy || arrival > friend.lost || friend.lost === Infinity) continue;
                    for (const r of [50, 75, 25]) {
                        if (!ratios.includes(r)) continue;
                        const relief = { arrival, side, troops: sendCount(troops, r) };
                        if (predict(state, target, [...waves, relief]).lost === Infinity) {
                            offer(from, to, r, 500 - steps / HZ);
                            break;
                        }
                    }
                    continue;
                }

                const predicted = predict(state, target, waves, arrival);
                const backed = waves.some(a => a.side === side);
                if (predicted.owner === side || (backed && predict(state, target, waves).owner === side)) continue;
                const defenders = predicted.troops;
                const contest = state.contests[to];
                const record = contest?.sides[side];
                const misses = record && tick - record.tick < 10 * HZ ? record.misses : 0;
                const volatile = contest?.changes >= 3 && tick - contest.changed < 15 * HZ;
                const neighborsOfTarget = map.neighbors(to);
                const rival = counterattack(nodes, map, side, to, neighborsOfTarget, steps + interval);
                // Repeated changes of ownership warrant enough reserves to hold after capture.
                const reserve = volatile ? Math.ceil((40 + rival) * (0.5 + 2 * patience)) : Math.min(15, rival);
                desired = Math.min(desired, Math.ceil((defenders + reserve + 3) / 0.75));
                if (!ratio) continue;
                if (misses >= 2 && tick - record.tick < (2 + bias(to) * 6) * HZ && strength <= rival + 5) continue;
                const regroup = volatile && strength < defenders + reserve;
                // On hard, keep contested targets as a fallback without prioritizing follow-up attacks.
                if (regroup && !hard && !stalled && !backed && post.lost === Infinity) continue;
                const penalty = Math.min(3, misses) * 55 + (regroup ? 190 : 0);
                const value = (easy ? 0 : neighborsOfTarget.length * 2) - steps / HZ - penalty;
                if (!target.owner && !backed) {
                    if (strength <= defenders) continue;
                    const contested = defenders > 0 || rival >= sendCount(troops, 50) || misses > 0;
                    const send = contested || !ratios.includes(50) ? ratio : 50;
                    const risk = easy ? 0 : Math.min(80, Math.max(0, rival - strength));
                    offer(from, to, send, 300 + value - risk + Math.min(25, defenders) * 0.2);
                } else if (strength > defenders) {
                    const followUp = backed && !(hard && regroup);
                    offer(from, to, ratio, (followUp ? 350 : 220) + Math.min(50, strength - defenders) + value);
                } else if (!easy && !backed) {
                    if (!joint.has(to)) joint.set(to, []);
                    joint.get(to).push({ from, ratio, troops: strength, side, arrival });
                }
                // Full opposing fronts cannot break through by waiting for more production.
                if (stalled && target.owner && !backed && (!post.support || hard) && strength >= defenders * 0.6) {
                    offer(from, to, ratio, 160 + value + 30 * strength / (defenders + 1));
                }
            }
            if (desired < Infinity && post.lost === Infinity) post.need = desired - troops - post.support;
        }

        // Send only the first wave. Next turn the actual march and any new danger
        // are visible, so follow-up uses the same forecast as a single attack.
        for (const [to, candidates] of joint) {
            for (const first of candidates) {
                for (const other of candidates) {
                    if (other === first) continue;
                    const second = { ...other, arrival: other.arrival + nextTurn };
                    const until = Math.max(first.arrival, second.arrival);
                    const result = predict(state, nodes[to], [...arrivals(to), first, second], until);
                    if (result.owner === side) {
                        offer(first.from, to, first.ratio, 210 + Math.min(30, result.troops) - (until - tick) / HZ);
                    }
                }
            }
        }
        reinforce(posts, map, offer, hard);
        return best;
    }

    const ai = { defaultPace, paces, reschedule, decide, stopSupplies };
    if (commonJs) module.exports = ai;
    else NodeWars.ai = ai;
})();
