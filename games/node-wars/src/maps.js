(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const { HZ } = commonJs ? require("./rules.js") : NodeWars.rules;
    const firstMap = {
        id: "first-encounter", version: 1, name: "初次交锋",
        spawns: { blue: "A", orange: "G" },
        nodes: [
            { id: "A", x: 0, y: 3 }, { id: "B", x: 4, y: 0 },
            { id: "C", x: 4, y: 6 }, { id: "D", x: 8, y: 3 },
            { id: "E", x: 12, y: 0 }, { id: "F", x: 12, y: 6 },
            { id: "G", x: 16, y: 3 }
        ],
        edges: [
            ["A", "B"], ["A", "C"], ["B", "D"], ["B", "E"], ["C", "D"],
            ["C", "F"], ["D", "E"], ["D", "F"], ["E", "G"], ["F", "G"]
        ]
    };

    // Fixed positions on the original board, shared by the page and replays.
    const starts = {
        2: firstMap.spawns,
        3: { ...firstMap.spawns, purple: "D" },
        4: { ...firstMap.spawns, purple: "B", rose: "F" }
    };

    function build(graphlib, data = firstMap) {
        const graph = new graphlib.Graph({ directed: false });
        for (const node of data.nodes) {
            const { id, x, y } = node;
            if (typeof id !== "string" || !id || graph.hasNode(id) || !Number.isFinite(x) || !Number.isFinite(y)) {
                throw new Error("节点编号或坐标无效");
            }
            graph.setNode(id, node);
        }
        const spawns = Object.values(data.spawns);
        if (!data.spawns.blue || spawns.length < 2 || spawns.length > 4 ||
            new Set(spawns).size !== spawns.length || spawns.some(id => !graph.hasNode(id))) {
            throw new Error("出生点无效");
        }

        const edges = [];
        for (const pair of data.edges) {
            const [from, to] = [...pair].sort();
            const a = graph.node(from);
            const b = graph.node(to);
            if (!a || !b || a === b) throw new Error("路线端点无效");
            if (graph.hasEdge(from, to)) continue;
            const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * HZ / 2.5));
            graph.setEdge(from, to, steps);
            edges.push({ from, to, steps });
        }
        if (graphlib.alg.components(graph).length !== 1) throw new Error("地图不连通");
        const paths = graphlib.alg.dijkstraAll(graph, edge => graph.edge(edge), id => graph.nodeEdges(id));
        return {
            ...data, edges,
            point: id => graph.node(id),
            neighbors: id => graph.neighbors(id).sort(),
            steps: (from, to) => graph.edge(from, to),
            distance: (from, to) => paths[from][to].distance,
            path(from, to) {
                const route = [to];
                while (route[0] !== from) route.unshift(paths[from][route[0]].predecessor);
                return route;
            }
        };
    }

    const maps = { firstMap, starts, build };
    if (commonJs) module.exports = maps;
    else NodeWars.maps = maps;
})();
