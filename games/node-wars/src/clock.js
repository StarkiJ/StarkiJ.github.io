(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const { HZ } = commonJs ? require("./core/rules.js") : NodeWars.rules;

    function create(step, render, host = globalThis) {
        let frame = null;
        let previous;
        let speed = 1;
        let remainder = 0;

        function start() {
            if (frame !== null) return;
            previous = host.performance.now();
            frame = host.requestAnimationFrame(loop);
        }

        function stop() {
            if (frame !== null) host.cancelAnimationFrame(frame);
            frame = null;
        }

        function advance(time) {
            // Measure in thousandths of a tick, retaining fractions across pauses and speed changes.
            remainder += Math.max(0, time - previous) * HZ * speed;
            previous = Math.max(previous, time);
            while (remainder >= 1000 - 1e-7) {
                remainder = Math.max(0, remainder - 1000);
                if (step()) {
                    remainder = 0;
                    stop();
                    break;
                }
            }
            render(remainder / 1000);
        }

        function loop(time) {
            advance(time);
            if (frame !== null) frame = host.requestAnimationFrame(loop);
        }

        return {
            start, stop,
            get fraction() { return remainder / 1000; },
            get speed() { return speed; },
            toggle() {
                // Account for the part of this frame already played at the old speed.
                if (frame !== null) advance(host.performance.now());
                speed = speed === 1 ? 2 : 1;
            },
            reset() {
                stop();
                speed = 1;
                remainder = 0;
            }
        };
    }

    if (commonJs) module.exports = { create };
    else NodeWars.clock = { create };
})();
