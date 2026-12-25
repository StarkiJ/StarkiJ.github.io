(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const { HZ, RATIOS, timings, defaultSettings, selectSide } = commonJs ? require("./core/rules.js") : NodeWars.rules;
    const maps = commonJs ? require("./maps/maps.js") : NodeWars.maps;
    const generator = commonJs ? require("./maps/generator.js") : NodeWars.generator;
    const { paces } = commonJs ? require("./core/ai.js") : NodeWars.ai;
    const key = "node-wars.preferences.v1";

    function restoreMap(data, libs) {
        if (!data) return maps.firstMap;
        try {
            return generator.fromRecipe(libs, data);
        } catch {
            // The generator also validates version, parameters and map feasibility.
            return maps.firstMap;
        }
    }

    function read(host = globalThis) {
        let data;
        try {
            data = JSON.parse(host.localStorage.getItem(key));
        } catch {
            // Storage can be unavailable even when reading its property (e.g. file URLs).
        }
        if (data?.version !== 1) data = {};
        const map = restoreMap(data.map, host);
        const level = typeof data.level === "string" && Object.hasOwn(paces, data.level) ? data.level : defaultSettings.pace.level;
        return {
            side: selectSide(map, data.side),
            ratio: RATIOS.includes(data.ratio) ? data.ratio : 50,
            commandInterval: timings.commandInterval.seconds(data.commandInterval),
            pace: { level, first: timings.firstDelay.ticks(data.firstDelay), interval: timings.aiInterval.ticks(data.interval) },
            map
        };
    }

    function save({ ratio, pace, map, side, commandInterval }, host = globalThis) {
        const settings = {
            version: 1, side: selectSide(map, side), ratio, commandInterval, level: pace.level, firstDelay: pace.first / HZ, interval: pace.interval / HZ,
            map: generator.recipe(map)
        };
        try {
            host.localStorage.setItem(key, JSON.stringify(settings));
        } catch {
            // Keep using this page's in-memory preferences.
        }
    }

    const preferences = { key, read, save };
    if (commonJs) module.exports = preferences;
    else NodeWars.preferences = preferences;
})();
