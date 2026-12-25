(() => {
    "use strict";

    const commonJs = typeof module === "object" && module.exports;
    const maps = commonJs ? require("./maps.js") : NodeWars.maps;
    const version = 1;
    const densities = { sparse: .15, standard: .35, dense: .60 };
    const spacing = 4;
    const clearance = spacing / 2;
    const attempts = 8;
    const squared = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

    // Best of 64 samples on a quarter-unit grid, with a bounded search for tight spots.
    function place(random, count, bounds) {
        const { width, height } = bounds;
        const nodes = [];
        for (let i = 0; i < count; i++) {
            let best;
            let farthest = 0;
            for (let sample = 0; sample < 512; sample++) {
                if (sample >= 64 && farthest >= spacing ** 2) break;
                const point = {
                    x: Math.floor(random() * (width * 4 + 1)) / 4,
                    y: Math.floor(random() * (height * 4 + 1)) / 4
                };
                let nearest = Infinity;
                for (const node of nodes) nearest = Math.min(nearest, squared(point, node));
                if (nearest > farthest) {
                    best = point;
                    farthest = nearest;
                }
            }
            if (farthest < spacing ** 2) return null;
            nodes.push(best);
        }
        if (nodes.every(p => !cross(nodes[0], nodes[1], p))) return null;
        nodes.sort((a, b) => a.x - b.x || a.y - b.y);
        return nodes.map((p, i) => ({ id: maps.nodeId(i), ...p }));
    }

    function blocked(a, b, p) {
        const projection = (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y);
        const length2 = squared(a, b);
        return projection > 0 && projection < length2 && cross(a, b, p) ** 2 <= clearance ** 2 * length2;
    }

    function candidates(d3, nodes) {
        const mesh = d3.Delaunay.from(nodes, p => p.x, p => p.y);
        const pairs = [];
        nodes.forEach((a, i) => {
            for (const j of mesh.neighbors(i)) {
                const b = nodes[j];
                if (a.id < b.id && !nodes.some(p => blocked(a, b, p))) pairs.push([a.id, b.id]);
            }
        });
        return pairs.sort();
    }

    function crosses(graph) {
        const edges = graph.edges();
        return edges.some(({ v, w }, i) => {
            const a = graph.node(v);
            const b = graph.node(w);
            return edges.slice(i + 1).some(edge => {
                const c = graph.node(edge.v);
                const d = graph.node(edge.w);
                return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
            });
        });
    }

    function connect(d3, graphlib, nodes, density, random) {
        const pairs = candidates(d3, nodes);
        const graph = maps.network(graphlib, nodes, pairs);
        if (graphlib.alg.components(graph).length !== 1 || crosses(graph)) return null;
        // Prim returns a directed graph without weights. Match endpoints in either order.
        const tree = graphlib.alg.prim(graph, edge => graph.edge(edge));
        const skeleton = [];
        const extra = [];
        for (const [a, b] of pairs) {
            const list = tree.hasEdge(a, b) || tree.hasEdge(b, a) ? skeleton : extra;
            list.push([a, b]);
        }
        d3.shuffler(random)(extra);
        return skeleton.concat(extra.slice(0, Math.round(extra.length * densities[density])));
    }

    // Try each point once as a starting anchor, then add the most distant candidate.
    // Penalize unequal expansion options and long waits for the first neutral node.
    function chooseSpawns(graphlib, graph, count) {
        const paths = graphlib.alg.dijkstraAll(graph, edge => graph.edge(edge), id => graph.nodeEdges(id));
        const ids = graph.nodes();
        const spread = values => Math.max(...values) - Math.min(...values);
        let best;
        let bestScore = -Infinity;
        for (const anchor of ids) {
            const group = [anchor];
            let separation = Infinity;
            while (group.length < count) {
                let next;
                let farthest = 0;
                for (const id of ids) {
                    const distance = Math.min(...group.map(start => paths[start][id].distance));
                    if (distance > farthest) {
                        next = id;
                        farthest = distance;
                    }
                }
                group.push(next);
                separation = Math.min(separation, farthest);
            }
            const options = group.map(id => graph.neighbors(id).filter(to => !group.includes(to)));
            if (options.some(list => !list.length)) continue;
            const times = options.map((list, i) => Math.min(...list.map(to => graph.edge(group[i], to))));
            const score = separation - spread(times) - 18 * spread(options.map(list => list.length));
            if (score > bestScore) {
                best = group;
                bestScore = score;
            }
        }
        return best && Object.fromEntries(best.map((id, i) => [maps.sides[i], id]));
    }

    function generate(d3, graphlib, config, bounds) {
        const { seed, nodeCount, sideCount, density } = config;
        if (config.version !== version) throw new Error("不支持此地图生成器版本");
        if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff ||
            !Number.isInteger(nodeCount) || nodeCount < 10 || nodeCount > 50 ||
            ![2, 3, 4].includes(sideCount) || typeof density !== "string" || !Object.hasOwn(densities, density)) {
            throw new Error("请检查地图种子、节点数、势力数和密度");
        }
        const random = d3.randomLcg(seed);
        const area = bounds ?? {
            width: Math.round(6.6 * Math.sqrt(nodeCount)),
            height: Math.round(3.8 * Math.sqrt(nodeCount))
        };
        for (let attempt = 0; attempt < attempts; attempt++) {
            const nodes = place(random, nodeCount, area);
            if (!nodes) continue;
            const edges = connect(d3, graphlib, nodes, density, random);
            if (!edges) continue;
            const graph = maps.network(graphlib, nodes, edges);
            const spawns = chooseSpawns(graphlib, graph, sideCount);
            if (spawns) return { id: "random", name: "随机地图", version, nodes, edges, spawns,
                config: { version, seed, nodeCount, sideCount, density } };
        }
        throw new Error(`种子 ${seed} 尝试 ${attempts} 次后仍无法生成地图。请调整参数或改用预设地图。`);
    }

    // A recipe contains only the preset choice or the five generator inputs.
    function recipe(map) {
        return map.config ?? { id: map.id, sideCount: Object.keys(map.spawns).length };
    }

    function fromRecipe(libs, data) {
        if (!data) throw Error("请选择地图");
        if (data.id === undefined) return generate(libs.d3, libs.graphlib, data);
        const preset = maps.getPreset(data.id, data.sideCount);
        if (!preset) throw Error("无效地图");
        return preset;
    }

    const generator = { version, clearance, generate, recipe, fromRecipe };
    if (commonJs) module.exports = generator;
    else NodeWars.generator = generator;
})();
