// Run the same probes in Node's VM and the game page.
function probe(d3, graphlib) {
    const triangle = d3.Delaunay.from([[0, 0], [2, 0], [0, 1]]);
    const sequence = () => Array.from({ length: 6 }, d3.randomLcg(42));
    const graph = new graphlib.Graph({ directed: false });
    graph.setEdge("A", "B", 2).setEdge("B", "C", 3).setEdge("A", "C", 9);
    const tree = new graphlib.Graph({ directed: false });
    for (const { v, w } of graphlib.alg.prim(graph, edge => graph.edge(edge)).edges()) {
        tree.setEdge(v, w, graph.edge(v, w));
    }
    const paths = graphlib.alg.dijkstraAll(tree, edge => tree.edge(edge), id => tree.nodeEdges(id));
    return {
        versions: [d3.version, graphlib.version],
        neighbors: [0, 1, 2].map(i => [...triangle.neighbors(i)].sort().join("")),
        repeatable: sequence().join() === sequence().join(),
        edges: tree.edges().map(({ v, w }) => v + w).sort().join(),
        distances: [paths.A.C.distance, paths.C.A.distance]
    };
}

const expected = {
    versions: ["7.9.0", "4.0.5"], neighbors: ["12", "02", "01"],
    repeatable: true, edges: "AB,BC", distances: [5, 5]
};

function loadLibraries() {
    const vm = require("node:vm");
    const { readFileSync } = require("node:fs");
    const libs = vm.createContext({});
    for (const name of ["d3", "graphlib"]) {
        vm.runInContext(readFileSync(require.resolve("../../games/node-wars/lib/" + name + ".min.js"), "utf8"), libs);
    }
    return libs;
}

module.exports = { probe, expected, loadLibraries };
