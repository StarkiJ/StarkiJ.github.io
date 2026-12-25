(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const engine = commonJs ? require("./engine.js") : NodeWars.engine;
    const ai = commonJs ? require("./ai.js") : NodeWars.ai;
    const rules = commonJs ? require("./rules.js") : NodeWars.rules;

    // A queue belongs to a human seat. All other sides are controlled by the AI.
    class Match {
        #queues = new Map();
        #stops = [];

        constructor(map, { players, pace = rules.defaultSettings.pace, commandInterval }) {
            this.map = map;
            this.state = engine.create(map, { commandInterval });
            this.pace = pace;
            for (const side of players) {
                if (!this.state.sides.includes(side) || this.#queues.has(side)) throw Error("无效阵营");
                this.#queues.set(side, []);
            }
        }

        get computers() {
            return this.state.sides.filter(side => !this.#queues.has(side));
        }

        get started() {
            return this.state.tick > 0 || [...this.#queues.values()].some(queue => queue.length);
        }

        release(side) {
            this.#queues.delete(side);
        }

        submit(side, command, { replace = false, limit = Infinity } = {}) {
            const queue = this.#queues.get(side);
            if (!queue) return { error: "未控制该阵营" };
            if (!replace && queue.length >= limit) return { error: "指令过于频繁" };
            const checked = rules.prepareOrder(this.state, this.map, side, command, replace ? [] : queue);
            if (checked.order) {
                if (replace) queue.length = 0;
                queue.push(checked.order);
            }
            return checked;
        }

        configure({ pace, commandInterval }) {
            engine.setCommandInterval(this.state, commandInterval);
            if (this.pace.level === "hard" && pace.level !== "hard") {
                this.#stops = this.computers.flatMap(side => ai.stopSupplies(this.state, side));
            }
            this.pace = ai.reschedule(this.pace, pace, this.state.tick);
        }

        step() {
            const { state, map } = this;
            // Resolve simultaneous input in map order regardless of network timing.
            const orders = state.sides.flatMap(side => this.#queues.get(side)?.splice(0) ?? []);
            orders.forEach((order, i) => { order.sequence = i; });
            orders.push(...this.#stops, ...ai.decide(state, map, this.pace, this.computers));
            this.#stops.length = 0;
            return engine.step(state, map, orders);
        }
    }

    if (commonJs) module.exports = Match;
    else NodeWars.Match = Match;
})();
