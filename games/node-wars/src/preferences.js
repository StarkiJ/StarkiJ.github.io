(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const { HZ, RATIOS, timeRange, commandTiming } = commonJs ? require("./core/rules.js") : NodeWars.rules;
    const maps = commonJs ? require("./maps/maps.js") : NodeWars.maps;
    const generator = commonJs ? require("./maps/generator.js") : NodeWars.generator;
    const { defaultPace, paces } = commonJs ? require("./core/ai.js") : NodeWars.ai;
    const key = "node-wars.preferences.v1";
    const maxAiSeconds = 5;
    const timings = {
        commandInterval: commandTiming,
        firstDelay: timeRange(0, maxAiSeconds, defaultPace.first / HZ),
        aiInterval: timeRange(0, maxAiSeconds, defaultPace.interval / HZ)
    };

    function pace(firstDelay, intervalSeconds, level) {
        const first = timings.firstDelay.ticks(firstDelay);
        const interval = timings.aiInterval.ticks(intervalSeconds);
        if (typeof level !== "string" || !Object.hasOwn(paces, level)) level = defaultPace.level;
        return { first, interval, level };
    }

    function restoreMap(data, libs) {
        const preset = maps.getPreset(data?.id, data?.sideCount);
        if (preset || !data) return preset ?? maps.firstMap;
        try {
            return generator.generate(libs.d3, libs.graphlib, data);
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
        return {
            ratio: RATIOS.includes(data.ratio) ? data.ratio : 50,
            commandInterval: commandTiming.seconds(data.commandInterval),
            pace: pace(data.firstDelay, data.interval, data.level),
            map: restoreMap(data.map, host)
        };
    }

    function save({ ratio, pace, map, commandInterval }, host = globalThis) {
        const settings = {
            version: 1, ratio, commandInterval, level: pace.level, firstDelay: pace.first / HZ, interval: pace.interval / HZ,
            map: map.config ?? { id: map.id, sideCount: Object.keys(map.spawns).length }
        };
        try {
            host.localStorage.setItem(key, JSON.stringify(settings));
        } catch {
            // Keep using this page's in-memory preferences.
        }
    }

    const preferences = { key, read, save, pace, timings };
    if (commonJs) module.exports = preferences;
    else NodeWars.preferences = preferences;
})();
