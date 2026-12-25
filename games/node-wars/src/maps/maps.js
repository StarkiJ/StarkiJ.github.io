(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const { HZ } = commonJs ? require("../core/rules.js") : NodeWars.rules;
    const catalog = commonJs ? require("./presets.js") : NodeWars.catalog;

    function network(graphlib, nodes, pairs) {
        const graph = new graphlib.Graph({ directed: false });
        for (const node of nodes) {
            const { id, x, y } = node;
            if (typeof id !== "string" || !id || graph.hasNode(id) || !Number.isFinite(x) || !Number.isFinite(y)) {
                throw new Error("节点编号或坐标无效");
            }
            graph.setNode(id, node);
        }
        for (const pair of pairs) {
            const [from, to] = [...pair].sort();
            const a = graph.node(from);
            const b = graph.node(to);
            if (!a || !b || a === b) throw new Error("路线端点无效");
            if (graph.hasEdge(from, to)) continue;
            const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * HZ / 2.5));
            graph.setEdge(from, to, steps);
        }
        return graph;
    }

    function build(graphlib, data = catalog.firstMap) {
        const graph = network(graphlib, data.nodes, data.edges);
        const spawns = Object.values(data.spawns);
        if (Object.keys(data.spawns).some(side => !catalog.sides.includes(side)) || spawns.length < 2 || spawns.length > 4 ||
            new Set(spawns).size !== spawns.length || spawns.some(id => !graph.hasNode(id))) {
            throw new Error("出生点无效");
        }
        if (graphlib.alg.components(graph).length !== 1) throw new Error("地图不连通");
        const edges = Array.from(graph.edges(), edge => ({ from: edge.v, to: edge.w, steps: graph.edge(edge) }));
        const neighbors = new Map(data.nodes.map(({ id }) => [id, Object.freeze(graph.neighbors(id).sort())]));
        return {
            ...data, edges,
            point: id => graph.node(id),
            neighbors: id => neighbors.get(id),
            steps: (from, to) => graph.edge(from, to)
        };
    }

    const maps = { ...catalog, network, build };
    if (commonJs) module.exports = maps;
    else NodeWars.maps = maps;
})();
