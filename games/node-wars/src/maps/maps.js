(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const { HZ } = commonJs ? require("../core/rules.js") : NodeWars.rules;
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

    const sides = ["blue", "orange", "purple", "rose"];
    const nodeId = i => (i >= 26 ? "A" : "") + String.fromCharCode(65 + i % 26);

    // Each path lists consecutive stops on one road. Only explicit links are playable.
    function preset(id, name, positions, paths, spawns) {
        const nodes = positions.map(([x, y], i) => ({ id: nodeId(i), x, y }));
        const edges = paths.flatMap(path => {
            const ids = path.split("-");
            return ids.slice(1).map((to, i) => [ids[i], to].sort());
        });
        return { id, version: 1, name, nodes, edges, spawns };
    }

    const presets = [
        firstMap,
        preset("two-fronts", "双线战场", [
            [0, 5], [4, 1], [4, 9], [9, 0], [9, 10], [14, 2],
            [14, 8], [19, 0], [19, 10], [24, 1], [24, 9], [28, 5]
        ], ["A-B-D-F-H-J-L", "A-C-E-G-I-K-L", "F-G"], { blue: "A", orange: "L" }),
        preset("chokepoint", "咽喉要道", [
            [0, 7], [4, 3], [4, 11], [9, 0], [9, 14], [9, 7], [14, 4], [14, 10],
            [19, 7],
            [24, 4], [24, 10], [29, 7], [29, 0], [29, 14], [34, 3], [34, 11], [38, 7]
        ], [
            "A-B-D-G-I-J-M-O-Q", "A-C-E-H-I-K-N-P-Q",
            "B-F-C", "G-F-H", "J-L-K", "O-L-P"
        ], { blue: "A", orange: "Q" }),
        preset("ring", "环形战争", [
            [0, 8], [2, 4], [6, 1], [11, 0], [16, 0], [21, 0], [26, 1], [30, 4], [32, 8],
            [32, 13], [30, 17], [26, 20], [21, 21], [16, 21], [11, 21], [6, 20], [2, 17], [0, 13]
        ], ["A-B-C-D-E-F-G-H-I-J-K-L-M-N-O-P-Q-R-A"], { blue: "A", orange: "G", purple: "M" }),
        preset("triad", "三足鼎立", [
            [16, 0], [11, 2], [21, 2], [7, 5], [16, 5], [25, 5], [12, 8], [20, 8],
            [0, 20], [0, 15], [5, 21], [3, 10], [5, 16], [10, 22], [8, 12], [11, 17],
            [32, 20], [32, 15], [27, 21], [29, 10], [27, 16], [22, 22], [24, 12], [21, 17],
            [16, 13]
        ], [
            "A-B-D-G-E-H-F-C-A", "B-E-C", "I-J-L-O-M-P-N-K-I", "J-M-K",
            "Q-R-T-W-U-X-V-S-Q", "R-U-S", "D-L", "F-T", "N-V",
            "O-G-Y-H-W", "O-Y-W", "P-Y-X-P"
        ], { blue: "A", orange: "I", purple: "Q" }),
        preset("four-corners", "四方混战",
            [0, 4, 8, 13, 17, 21].flatMap(y => [0, 6, 12, 19, 25, 31].map(x => [x, y])), [
                "A-B-C", "D-E-F", "G-H-I-J-K-L", "M-N-O-P-Q-R",
                "S-T-U-V-W-X", "Y-Z-AA-AB-AC-AD", "AE-AF-AG", "AH-AI-AJ",
                "A-G-M", "S-Y-AE", "B-H-N-T-Z-AF", "C-I-O-U-AA-AG",
                "D-J-P-V-AB-AH", "E-K-Q-W-AC-AI", "F-L-R", "X-AD-AJ"
            ], { blue: "A", orange: "AJ", purple: "F", rose: "AE" })
    ];

    function getPreset(id, sideCount) {
        const data = presets.find(m => m.id === id);
        if (data === firstMap && [3, 4].includes(sideCount)) {
            return { ...data, spawns: starts[sideCount] };
        }
        return data;
    }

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

    function distances(graphlib, graph) {
        return graphlib.alg.dijkstraAll(graph, edge => graph.edge(edge), id => graph.nodeEdges(id));
    }

    function build(graphlib, data = firstMap) {
        const graph = network(graphlib, data.nodes, data.edges);
        const spawns = Object.values(data.spawns);
        if (!data.spawns.blue || spawns.length < 2 || spawns.length > 4 ||
            new Set(spawns).size !== spawns.length || spawns.some(id => !graph.hasNode(id))) {
            throw new Error("出生点无效");
        }
        if (graphlib.alg.components(graph).length !== 1) throw new Error("地图不连通");
        const edges = Array.from(graph.edges(), edge => ({ from: edge.v, to: edge.w, steps: graph.edge(edge) }));
        const paths = distances(graphlib, graph);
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

    const maps = { firstMap, starts, presets, getPreset, sides, nodeId, network, distances, build };
    if (commonJs) module.exports = maps;
    else NodeWars.maps = maps;
})();
