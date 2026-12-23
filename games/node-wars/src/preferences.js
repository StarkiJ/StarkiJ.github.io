(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const { HZ, RATIOS } = commonJs ? require("./core/rules.js") : NodeWars.rules;
    const maps = commonJs ? require("./maps/maps.js") : NodeWars.maps;
    const generator = commonJs ? require("./maps/generator.js") : NodeWars.generator;
    const { paces } = commonJs ? require("./core/ai.js") : NodeWars.ai;
    const key = "node-wars.preferences.v1";

    function pace(firstDelay, intervalSeconds) {
        const valid = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
        const first = valid(firstDelay, 15) ? firstDelay * HZ : paces.normal.first;
        const interval = valid(intervalSeconds, 10) ? intervalSeconds * HZ : paces.normal.interval;
        return Object.values(paces).find(p => p.first === first && p.interval === interval)
            ?? { first, interval, level: "normal" };
    }

    function restoreMap(data, libs) {
        const preset = maps.getPreset(data?.id, data?.sideCount);
        if (preset || !data) return preset ?? maps.firstMap;
        const { version, seed, nodeCount, sideCount, density } = data;
        try {
            if (typeof density === "string") {
                return generator.generate(libs.d3, libs.graphlib, { version, seed, nodeCount, sideCount, density });
            }
        } catch {
            // The generator also validates version, parameters and map feasibility.
        }
        return maps.firstMap;
    }

    function read(host = globalThis) {
        let data;
        try {
            data = JSON.parse(host.localStorage.getItem(key));
        } catch {
            // Storage can be unavailable even when reading its property (e.g. file URLs).
        }
        if (data?.version !== 1) data = {};
        return {
            ratio: RATIOS.includes(data.ratio) ? data.ratio : 50,
            pace: pace(data.firstDelay, data.interval),
            map: restoreMap(data.map, host)
        };
    }

    function save({ ratio, pace, map }, host = globalThis) {
        const settings = {
            version: 1, ratio, firstDelay: pace.first / HZ, interval: pace.interval / HZ,
            map: map.config ?? { id: map.id, sideCount: Object.keys(map.spawns).length }
        };
        try {
            host.localStorage.setItem(key, JSON.stringify(settings));
        } catch {
            // Keep using this page's in-memory preferences.
        }
    }

    const preferences = { key, read, save, pace };
    if (commonJs) module.exports = preferences;
    else NodeWars.preferences = preferences;
})();
