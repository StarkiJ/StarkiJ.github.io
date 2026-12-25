(() => {
    "use strict";

    const { maps, generator } = NodeWars;
    const byId = id => document.getElementById(id);
    const list = byId("mapList");
    const random = byId("randomOptions");
    const seed = byId("mapSeed");
    const count = byId("nodeCount");
    const sides = byId("randomSides");
    const density = byId("density");
    const play = byId("playMap");
    const error = byId("mapError");
    const fallback = byId("fallback");
    const sidePicker = byId("sidePicker");
    const presetSides = byId("presetSides");
    const choice = () => random.hidden ? selected : generated;
    let preferred;
    let selected = maps.firstMap;
    let generated;

    function chooseSide() {
        const map = choice();
        sidePicker.hidden = !map || !preferred;
        if (sidePicker.hidden) return;
        presetSides.hidden = map.id !== maps.firstMap.id;
        presetSides.value = Object.keys(map.spawns).length;
        const side = NodeWars.rules.selectSide(map, preferred);
        d3.select("#playerSides").selectAll("button").data(Object.keys(map.spawns)).join("button")
            .attr("type", "button").attr("class", s => s)
            .attr("aria-pressed", s => s === side)
            .attr("aria-label", s => `${NodeWars.feedback.colors[s]}，出生点 ${map.spawns[s]}`)
            .text(s => `${NodeWars.feedback.colors[s]} ${map.spawns[s]}`)
            .on("click", (_, s) => { preferred = s; chooseSide(); });
        d3.selectAll("#mapList circle, #randomPreview circle").classed("spawn", false);
        d3.select(random.hidden ? "#mapList [aria-pressed=true]" : "#randomPreview")
            .selectAll("circle").classed("spawn", p => p.id === map.spawns[side]);
    }

    function preview(svg, data) {
        const { nodes, edges, spawns } = data;
        const x = d3.scaleLinear(d3.extent(nodes, p => p.x), [10, 166]);
        const y = d3.scaleLinear(d3.extent(nodes, p => p.y), [9, 89]);
        const points = new Map(nodes.map(p => [p.id, [x(p.x), y(p.y)]]));
        const starts = new Map(Object.entries(spawns).map(([side, id]) => [id, side]));
        svg.attr("viewBox", "0 0 176 98");
        svg.selectAll("path").data(edges).join("path").lower()
            .attr("d", ([a, b]) => `M${points.get(a)}L${points.get(b)}`);
        svg.selectAll("circle").data(nodes).join("circle")
            .attr("class", p => starts.get(p.id) ?? "neutral")
            .attr("cx", p => x(p.x)).attr("cy", p => y(p.y))
            .attr("r", p => starts.has(p.id) ? 6 : nodes.length > 25 ? 3 : 4);
    }

    const cards = d3.select(list).selectAll("button").data(maps.presets).join("button")
        .attr("type", "button").attr("data-map", m => m.id).on("click", (_, m) => pick(m));
    cards.append("svg").attr("aria-hidden", true);
    cards.append("span").text(m => m.name);
    cards.append("small");
    function showCard(card, map) {
        card.datum(map);
        preview(card.select("svg"), map);
        card.select("small").text(`${map.nodes.length} 点 · ${Object.keys(map.spawns).length} 方`);
    }
    cards.each(function (map) { showCard(d3.select(this), map); });
    const firstCard = cards.filter(m => m.id === maps.firstMap.id);

    function pick(map) {
        if (map.id === maps.firstMap.id && firstCard.datum() !== map) showCard(firstCard, map);
        selected = map;
        cards.attr("aria-pressed", m => m.id === map.id);
        mode(false);
    }

    function mode(isRandom, version = generator.version, existing) {
        random.hidden = !isRandom;
        list.hidden = isRandom;
        byId("presetMode").setAttribute("aria-pressed", !isRandom);
        byId("randomMode").setAttribute("aria-pressed", isRandom);
        play.disabled = false;
        if (isRandom) renderRandom(version, existing);
        else chooseSide();
    }

    function renderRandom(version = generator.version, existing) {
        const config = { version, seed: seed.valueAsNumber, nodeCount: count.valueAsNumber,
            sideCount: Number(sides.value), density: density.value };
        generated = null;
        let message = "";
        if (!seed.validity.valid) message = "种子须为 0～4294967295 的整数。";
        else if (!count.validity.valid) message = "节点数须为 10～50 的整数。";
        else {
            try {
                const same = existing?.config && Object.keys(config).every(key => config[key] === existing.config[key]);
                generated = same ? existing : generator.generate(d3, graphlib, config);
            } catch (failure) {
                message = failure.message;
            }
        }
        error.textContent = message;
        error.hidden = !message;
        play.disabled = !generated;
        const substitute = maps.presets.find(m => Object.keys(m.spawns).length === config.sideCount);
        fallback.hidden = !!generated || !substitute || !seed.validity.valid || !count.validity.valid;
        if (substitute) {
            fallback.textContent = `改选「${substitute.name}」· ${config.sideCount} 方`;
            fallback.onclick = () => pick(substitute);
        }
        byId("previewGraphic").hidden = !generated;
        if (generated) {
            preview(d3.select("#randomPreview"), generated);
            byId("randomSummary").textContent =
                `${config.nodeCount} 个节点 · ${generated.edges.length} 条路线 · ${config.sideCount} 方`;
        }
        chooseSide();
    }

    function roll() {
        seed.value = Math.floor(Math.random() * 2 ** 32);
    }

    function fill(config) {
        seed.value = config.seed;
        count.value = config.nodeCount;
        sides.value = config.sideCount;
        density.value = config.density;
    }

    function prepare(map, side) {
        preferred = side;
        if (map.id !== maps.firstMap.id && firstCard.datum() !== maps.firstMap) pick(maps.firstMap);
        if (map.config) {
            fill(map.config);
            mode(true, map.config.version, map);
        } else {
            pick(map);
        }
    }

    // A bookmark carries only the five replay parameters, never an ongoing battle.
    function setHash(hash) {
        if (location.hash !== hash) history.replaceState(null, "", location.href.split("#")[0] + hash);
    }

    function restore(fallbackMap, side) {
        const params = new URLSearchParams(location.hash.slice(1));
        if (!params.has("seed")) {
            prepare(fallbackMap, side);
            return fallbackMap;
        }
        preferred = side;
        fill(Object.fromEntries(params));
        mode(true, Number(params.get("version")), fallbackMap);
        return generated;
    }

    byId("replayHint").textContent = `生成器 v${generator.version} · 开局后收藏地址即可重玩此图。`;
    byId("presetMode").onclick = () => mode(false);
    presetSides.onchange = () => pick(maps.getPreset(maps.firstMap.id, Number(presetSides.value)));
    byId("randomMode").onclick = () => mode(true);
    byId("rollSeed").onclick = () => { roll(); renderRandom(); };
    random.oninput = () => renderRandom();
    roll();
    pick(maps.firstMap);
    NodeWars.mapPicker = { prepare, setHash, restore, choice, side: () => NodeWars.rules.selectSide(choice(), preferred) };
})();
