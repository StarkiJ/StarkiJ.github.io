const test = require("node:test");
const assert = require("node:assert/strict");
const { emptyFamily, relativeEdge, linkRelatives, missingParentLinks, graph, validate, birthLabel, treeBranches, centerFamilyBranches, orderBranchLanes } = require("../../tools/family-atlas/core.js");

function familyFixture({ groups, couples = [], ranks = {}, women = [], siblings = [] }) {
    const female = new Set([...women, ...couples.map(([, wife]) => wife)]);
    const ids = new Set([...groups, ...couples, ...siblings].flat());
    const people = [...ids].map(id => ({
        id, name: id, gender: female.has(id) ? "female" : "male", birthOrder: ranks[id], note: ""
    }));
    const relations = [
        ...groups.flatMap(([parent, ...children]) => children.map(child => relativeEdge(parent, child, "child"))),
        ...couples.map(([a, b]) => relativeEdge(a, b, "partner")),
        ...siblings.map(([a, b]) => relativeEdge(a, b, "sibling"))
    ];
    return { ...emptyFamily(), people, relations };
}

function checkLayout({ rows, slots, branches }) {
    const visible = rows.flat();
    assert.equal(visible.length, new Set(visible).size);
    assert.deepEqual(new Set(slots.keys()), new Set(visible));
    for (const row of rows) {
        for (const [i, id] of row.entries()) {
            assert.ok(Number.isFinite(slots.get(id)));
            if (i) assert.ok(slots.get(id) - slots.get(row[i - 1]) >= 2 - 0.0001, "overlapping cards");
        }
    }
    const bounds = ids => {
        const xs = ids.map(id => slots.get(id));
        return [Math.min(...xs), Math.max(...xs)];
    };
    for (const { parents, children } of branches.families) {
        const [left, right] = bounds(parents), [first, last] = bounds(children);
        const center = (left + right) / 2;
        if (children.length === 1) {
            assert.ok(Math.abs(center - (first + last) / 2) < 0.0001, "misaligned children: " + children);
        } else {
            assert.ok(center >= first + 1 - 0.0001 && center <= last - 1 + 0.0001, "parent center too close to edge: " + parents);
        }
    }
}

function checkViewpoints(data, viewpoints, ranges) {
    for (const relations of [data.relations, data.relations.slice().reverse()]) {
        const family = graph(validate({ ...data, relations }));
        for (const focus of viewpoints) {
            for (const steps of ranges) checkLayout(family.layoutTree(focus, steps));
        }
    }
}

test("a child's parent row follows the grandparents just like the couple's own row", () => {
    const data = familyFixture({
        groups: [["grandfather", "mother", "younger", "older"], ["grandmother", "mother", "younger", "older"],
            ["mother", "focus"], ["father", "focus"], ["older", "a"], ["spouseA", "a"],
            ["younger", "b"], ["spouseB", "b"], ["focus", "child"], ["partner", "child"]],
        couples: [["grandfather", "grandmother"], ["father", "mother"], ["spouseA", "older"],
            ["spouseB", "younger"], ["partner", "focus"]],
        ranks: { mother: 1, older: 2, younger: 3 }
    });
    checkViewpoints(data, ["child", "focus", "partner"], [2, 3, 4, 5]);
});

test("ancestral siblings with separate descendants stay above their own branches", () => {
    const data = familyFixture({
        groups: [["root", "first", "early", "third", "late", "last"], ["early", "a", "b"], ["late", "c"],
            ["b", "grandfather"], ["c", "left", "right", "end"], ["right", "cousin"],
            ["grandfather", "uncle", "father"], ["grandmother", "uncle", "father"],
            ["father", "child"], ["mother", "child"], ["uncle", "peer"]],
        couples: [["grandfather", "grandmother"], ["father", "mother"]],
        ranks: { first: 1, early: 2, third: 3, late: 4, last: 5, a: 1, b: 2, left: 1, right: 2, end: 3, uncle: 1, father: 2 }
    });
    checkViewpoints(data, ["father", "mother", "child", "peer"], [5, 6, 7, 8]);
});

test("a collateral ancestor inherits the local couple's side and only visible cousins change the order", () => {
    const siblings = ["first", "bridge", "third", "fourth", "last"];
    for (const left of [true, false]) {
        const data = familyFixture({
            groups: [["root", ...siblings], ["bridge", "a", "b"], ["fourth", "c"],
                ["b", left ? "husband" : "wife"], ["c", "x", "y", "z"],
                ["husband", "relative"], ["wife", "relative"], ["other", "inLaw", "focus"]],
            couples: [["husband", "wife"], ["relative", "inLaw"]],
            // The ancestor's own gender must not decide the branch direction.
            women: left ? ["bridge", "b"] : [],
            ranks: { first: 1, bridge: 2, third: 3, fourth: 4, last: 5, a: 1, b: 2, x: 1, y: 2, z: 3 }
        });
        for (const relations of [data.relations, data.relations.slice().reverse()]) {
            const family = graph(validate({ ...data, relations }));
            for (const steps of [6, 7, 8]) {
                const layout = family.layoutTree("focus", steps);
                checkLayout(layout);
                const row = id => layout.rows.find(ids => ids.includes(id));
                assert.equal(layout.slots.has("c"), steps >= 7);
                const rest = ["first", "third", "fourth", "last"];
                assert.deepEqual(row("bridge"), steps === 6 ? siblings : left ? [...rest, "bridge"] : ["bridge", ...rest]);
                assert.deepEqual(row("b"), steps === 6 ? ["a", "b"] : left ? ["c", "a", "b"] : ["a", "b", "c"]);
                if (steps === 8) {
                    const relatives = row("x").filter(id => id !== "other");
                    const couple = ["husband", "wife"], cousins = ["x", "y", "z"];
                    assert.deepEqual(relatives, left ? [...cousins, ...couple] : [...couple, ...cousins]);
                }
            }
        }
    }
});

function remoteBranch(left) {
    const focal = left ? "wife" : "husband", sibling = left ? "sister" : "brother";
    const partner = left ? ["relative", sibling] : [sibling, "relative"];
    return familyFixture({
        groups: [["root", "first", "bridge", "third", "fourth", "last"],
            ["bridge", "a", "b"], ["fourth", "c"], ["b", left ? "grandpa" : "grandma"],
            ["c", "x", "y", "z"], ["y", "remote"],
            ["grandpa", "relative", "uncle"], ["grandma", "relative", "uncle"],
            ["otherRoot", "other"], ["other", focal, sibling], ["mate", focal, sibling],
            ["wife", "child"], ["husband", "child"]],
        couples: [["husband", "wife"], partner, ["grandpa", "grandma"], ["other", "mate"]],
        ranks: { first: 1, bridge: 2, third: 3, fourth: 4, last: 5,
            a: 1, b: 2, x: 1, y: 2, z: 3, uncle: 1, relative: 2 }
    });
}

test("a remote descendant can change sides without reversing the ancestor or splitting the focal family", () => {
    for (const left of [true, false]) {
        const data = remoteBranch(left);
        for (const relations of [data.relations, data.relations.slice().reverse()]) {
            const family = graph(validate({ ...data, relations }));
            for (const focus of ["wife", "husband", "child"]) {
                const limit = family.path(focus, "remote").length;
                for (const steps of [limit - 1, limit]) {
                    const layout = family.layoutTree(focus, steps);
                    checkLayout(layout);
                    const row = id => layout.rows.find(r => r.includes(id));
                    const rest = ["first", "third", "fourth", "last"];
                    assert.deepEqual(row("bridge"), left ? [...rest, "bridge"] : ["bridge", ...rest]);
                    assert.deepEqual(row("b").filter(id => id !== "otherRoot"), left ? ["c", "a", "b"] : ["a", "b", "c"]);
                    assert.deepEqual(row("y").filter(id => ["x", "y", "z"].includes(id)), ["x", "y", "z"]);
                    assert.equal(layout.slots.get("x") < layout.slots.get("grandpa"), left);
                    const core = left ? ["husband", "wife", "uncle", "relative", "sister"]
                        : ["brother", "relative", "uncle", "husband", "wife"];
                    assert.deepEqual(row("wife"), steps < limit ? core : left ? ["remote", ...core] : [...core, "remote"]);
                }
            }
        }
    }
});

test("in-laws stay outside a leaf branch and move together when both branches extend", () => {
    for (const left of [true, false]) {
        const data = remoteBranch(left);
        for (const relations of [data.relations, data.relations.slice().reverse()]) {
            const family = graph(validate({ ...data, relations }));
            for (const focus of ["other", "mate"]) {
                const first = family.path(focus, "c").length;
                const last = family.path(focus, "remote").length;
                for (let steps = first; steps <= last; steps++) {
                    const layout = family.layoutTree(focus, steps);
                    checkLayout(layout);
                    const row = id => layout.rows.find(r => r.includes(id));
                    const cousins = left ? ["c", "a", "b"] : ["a", "b", "c"];
                    const start = row("c").indexOf(cousins[0]);
                    assert.deepEqual(row("c").slice(start, start + cousins.length), cousins);
                    if (steps === last) {
                        assert.deepEqual(row("remote"), left
                            ? ["remote", "uncle", "relative", "sister", "husband", "wife"]
                            : ["husband", "wife", "brother", "relative", "uncle", "remote"]);
                    }
                }
            }
        }
    }
});

test("siblings with spouses and several child branches keep their relative ranks on the free side", () => {
    const data = familyFixture({
        groups: [["root", "last", "first", "bridge", "middle"], ["bridge", "father"],
            ["father", "self"], ["mother", "self"], ["first", "a"], ["partner", "a"],
            ["middle", "b"], ["last", "c"]],
        couples: [["father", "mother"], ["first", "partner"]],
        ranks: { first: 1, bridge: 2, middle: 3, last: 4 }
    });
    for (const relations of [data.relations, data.relations.slice().reverse()]) {
        const family = graph(validate({ ...data, relations }));
        const layout = family.layoutTree("self");
        checkLayout(layout);
        assert.deepEqual(layout.rows[layout.focusRow - 2], ["first", "partner", "middle", "last", "bridge"]);
        assert.deepEqual(layout.rows[layout.focusRow - 1], ["a", "b", "c", "father", "mother"]);
    }
});

test("a parent couple stays together while a cousin enters and leaves the child's view", () => {
    const data = familyFixture({
        groups: [["root", "older", "father", "last"], ["father", "self"], ["mother", "self"], ["last", "cousin"]],
        couples: [["father", "mother"]], ranks: { older: 1, father: 2, last: 3 }
    });
    const family = graph(validate(data));
    for (const steps of [2, 3, 2]) {
        const layout = family.layoutTree("self", steps);
        checkLayout(layout);
        assert.deepEqual(layout.rows[layout.focusRow - 1], steps === 2
            ? ["older", "father", "mother", "last"] : ["older", "last", "father", "mother"]);
        assert.deepEqual(layout.rows[layout.focusRow], steps === 2 ? ["self"] : ["cousin", "self"]);
    }
});

test("a lone parent's married sibling keeps the in-laws together across viewpoints", () => {
    const data = familyFixture({
        groups: [["grandpa", "parent", "uncle"], ["grandma", "parent", "uncle"],
            ["other", "aunt", "older", "younger"], ["parent", "focus"],
            ["uncle", "cousin"], ["aunt", "cousin"], ["older", "a"], ["younger", "b"]],
        couples: [["grandpa", "grandma"], ["uncle", "aunt"]],
        ranks: { parent: 1, uncle: 2, older: 1, aunt: 2, younger: 3 },
        women: ["older", "younger"]
    });
    for (const relations of [data.relations, data.relations.slice().reverse()]) {
        const family = graph(validate({ ...data, relations }));
        for (const focus of ["focus", "parent", "uncle", "cousin"]) {
            const layout = family.layoutTree(focus);
            checkLayout(layout);
            assert.deepEqual(layout.rows.find(row => row.includes("parent")), ["parent", "uncle", "aunt", "older", "younger"]);
            assert.ok(Math.abs(layout.slots.get("aunt") - layout.slots.get("uncle") - 2) < 0.0001);
        }
    }
});

test("sibling caches isolate callers and keep overlapping half-sibling groups distinct", () => {
    const data = familyFixture({ groups: [["p", "a", "b"], ["q", "b", "c"]], ranks: { b: 2, c: 1 } });
    const family = graph(validate(data));
    family.siblingGroup("b").pop();
    assert.deepEqual(new Set(family.siblingGroup("b")), new Set(["a", "b", "c"]));
    assert.deepEqual(new Set(family.siblingGroup("a")), new Set(["a", "b"]));
    assert.deepEqual(family.coupleBlocks(["a", "b", "c"]), [["a"], ["c"], ["b"]]);
});

test("parent connectors use the marriage line only for shared children", () => {
    const { people, relations } = familyFixture({
        groups: [["a", "shared", "own"], ["b", "shared"], ["c", "own"]], couples: [["b", "a"]]
    });
    const branches = treeBranches(relations, people.map(p => p.id));
    const pinsFor = child => branches.parentPins(branches.families.find(f => f.children.includes(child)).parents);
    assert.deepEqual(pinsFor("shared"), [["b", "a"]]);
    assert.deepEqual(pinsFor("own"), [["a"], ["c"]]);
});

test("households trade places only when the two neighboring generations benefit overall", () => {
    const ids = ["a", "b", "partner", "x", "y", "upper"];
    const data = emptyFamily();
    data.people = ids.map(id => ({ id, name: id, gender: "", note: "" }));
    data.relations = [relativeEdge("b", "partner", "partner"), relativeEdge("a", "x", "child"),
        relativeEdge("b", "y", "child"), relativeEdge("upper", "b", "child")];
    const family = graph(data);
    const blocks = [[["upper"]], [["a"], ["b", "partner"]], [["y"], ["x"]]];
    const slots = new Map([["upper", 0], ["a", 0], ["b", 4], ["partner", 6], ["y", 0], ["x", 6]]);
    const families = treeBranches(data.relations, ids).families;
    family.reduceBranchCrossings(blocks, slots, families, 2, new Set([2]), () => 0);
    assert.ok(slots.get("b") < slots.get("partner") && slots.get("partner") < slots.get("a"));

    data.relations.push(relativeEdge("a", "b", "sibling"));
    data.people[0].birthOrder = "1";
    data.people[1].birthOrder = "2";
    slots.set("a", 0);
    slots.set("b", 4);
    slots.set("partner", 6);
    graph(data).reduceBranchCrossings(blocks, slots, families, 2, new Set([2]), () => 0);
    assert.ok(slots.get("a") < slots.get("b"));
});

test("working outward keeps a collateral ancestor's children on one side of the focal grandparents", () => {
    const blocks = [
        [["先祖"]], [["甲祖"], ["乙祖"]],
        [["直系曾祖"], ["曾祖手足"], ["旁支曾祖"]],
        [["旁支长子"], ["祖父", "祖母"], ["旁支次子"], ["旁支幼子"]],
        [["旁支孙辈"], ["父方手足"], ["视角父亲"]],
        [["视角人物"]]
    ];
    const ids = blocks.flat(2);
    const data = emptyFamily();
    data.people = ids.map(id => ({ id, name: id, gender: id === "祖母" ? "female" : "male", note: "" }));
    data.relations = [relativeEdge("祖父", "祖母", "partner")];
    for (const [parent, ...children] of [["先祖", "甲祖", "乙祖"], ["甲祖", "直系曾祖", "曾祖手足"], ["乙祖", "旁支曾祖"],
        ["直系曾祖", "祖父"], ["旁支曾祖", "旁支长子", "旁支次子", "旁支幼子"],
        ["旁支长子", "旁支孙辈"], ["祖父", "父方手足", "视角父亲"], ["祖母", "父方手足", "视角父亲"], ["视角父亲", "视角人物"]]) {
        for (const child of children) data.relations.push(relativeEdge(parent, child, "child"));
    }
    const family = graph(validate(data)), families = treeBranches(data.relations, ids).families;
    const slots = new Map(blocks.flatMap(row => row.flat().map((id, i) => [id, 2 * i])));
    const focusRow = family.generations("视角人物").focusRow;
    family.reduceBranchCrossings(blocks, slots, families, focusRow, new Set([focusRow - 1]), () => 0);
    assert.ok(slots.get("旁支曾祖") < slots.get("直系曾祖"));
    for (const id of ["旁支长子", "旁支次子", "旁支幼子"]) assert.ok(slots.get(id) < slots.get("祖父"));
    assert.equal(slots.get("祖母") - slots.get("祖父"), 2);
    assert.ok(slots.get("旁支孙辈") < slots.get("父方手足"));
});

test("offset branches use crossing-free horizontal lanes for both directions", () => {
    function line(parent, child) {
        return { parents: [{ x: parent }], children: [{ x: child }], left: Math.min(parent, child), right: Math.max(parent, child) };
    }
    const a = line(0, 100), b = line(50, 150), c = line(200, 200);
    assert.deepEqual(orderBranchLanes([a, b, c]), [[b], [a, c]]);
    const left = line(100, 0), right = line(150, 50);
    assert.deepEqual(orderBranchLanes([right, left]), [[left], [right]]);
});

test("shared parents fill only the missing links for the selected siblings and can be retried", () => {
    const existing = [relativeEdge("a", "b", "sibling"), relativeEdge("a", "p", "parent"), relativeEdge("c", "q", "parent")];
    const missing = missingParentLinks(existing, ["a", "b", "b"], ["p", "q", "p"]);
    assert.deepEqual(missing, [relativeEdge("b", "p", "parent"), relativeEdge("a", "q", "parent"), relativeEdge("b", "q", "parent")]);
    assert.deepEqual(missingParentLinks(existing.concat(missing), ["a", "b"], ["p", "q"]), []);
});

test("a grandchild's view reserves room for both ancestral branches before centering each generation", () => {
    const rows = [
        ["直系曾祖", "旁支甲", "旁支乙", "祖母的父亲", "祖母的母亲"],
        ["祖父", "祖母", "外祖父"], ["父方手足", "视角父亲", "母亲", "小姨配偶", "小姨"], ["视角人物", "视角人物配偶"]
    ];
    const families = [
        { parents: ["直系曾祖"], children: ["祖父"] }, { parents: ["祖母的父亲", "祖母的母亲"], children: ["祖母"] },
        { parents: ["祖父", "祖母"], children: ["父方手足", "视角父亲"] }, { parents: ["外祖父"], children: ["母亲", "小姨"] },
        { parents: ["视角父亲", "母亲"], children: ["视角人物"] }
    ];
    const slots = new Map(rows.flatMap(row => row.map((id, i) => [id, 2 * i])));
    // Leave spare room in the aunt's marriage even after the paternal
    // branch expands to span both grandparents.
    slots.set("小姨", slots.get("小姨") + 6);
    const originalWidth = slots.get("祖母") - slots.get("祖父");
    const baseline = new Map(slots);
    centerFamilyBranches(rows, families, baseline);
    centerFamilyBranches(rows, families, slots, [relativeEdge("小姨配偶", "小姨", "partner")]);
    const gap = positions => positions.get("小姨") - positions.get("小姨配偶");
    const saved = gap(baseline) - gap(slots);
    assert.ok(saved > 0.1);
    for (const row of rows) {
        const width = positions => positions.get(row.at(-1)) - positions.get(row[0]);
        assert.ok(width(slots) <= width(baseline) + 0.0001);
        for (let i = 1; i < row.length; i++) {
            const distance = positions => positions.get(row[i]) - positions.get(row[i - 1]);
            assert.ok(distance(slots) >= 2 - 0.0001);
            assert.ok(distance(slots) - distance(baseline) < saved / 2 + 0.0001);
        }
    }
    checkLayout({ rows, slots, branches: { families } });
    assert.ok(Math.abs(gap(slots) - 2) < 0.0001);
    assert.ok(slots.get("祖母") - slots.get("祖父") > originalWidth);
});

test("a child and a parent see compact sibling households with centered child branches", () => {
    const families = [
        ["祖父", "视角父亲", "父方手足"], ["祖母", "视角父亲", "父方手足"], ["外祖父", "母亲", "大姨", "小姨"],
        ["视角父亲", "视角人物"], ["母亲", "视角人物"], ["祖母的父亲", "祖母", "姑婆"],
        ["小姨", "表兄", "表妹"], ["小姨配偶", "表兄", "表妹"]
    ];
    const couples = [["视角父亲", "母亲"], ["大姨配偶", "大姨"]];
    const data = familyFixture({ groups: families, couples, women: ["祖母", "小姨", "姑婆", "表妹"] });
    const beforeMarriage = graph(validate(data));
    assert.equal(beforeMarriage.path("视角人物", "小姨配偶").length, 4);
    assert.ok(!beforeMarriage.layoutTree("视角人物", 3).rows.flat().includes("小姨配偶"));
    data.relations.push(relativeEdge("小姨", "小姨配偶", "partner"));
    const family = graph(validate(data));
    assert.deepEqual(family.layoutTree("视角人物", 0).rows.flat(), ["视角人物"]);
    assert.ok(!family.layoutTree("视角人物", 2).rows.flat().includes("小姨配偶"));
    for (const focus of ["视角人物", "母亲"]) {
        const { slots, rows, focusRow, describe } = family.layoutTree(focus, 3);
        const members = rows.flat();
        assert.equal(members.length, new Set(members).size);
        assert.ok(rows[focusRow].includes(focus));
        assert.ok(members.every(id => Number.isFinite(slots.get(id))));
        if (focus === "视角人物") assert.equal(describe("小姨配偶"), "姨父");
        const center = (a, b) => (slots.get(a) + slots.get(b)) / 2;
        assert.deepEqual(rows.find(row => row.includes("母亲")), ["父方手足", "视角父亲", "母亲", "大姨配偶", "大姨", "小姨配偶", "小姨"]);
        for (const [a, b] of [["父方手足", "视角父亲"], ["母亲", "大姨配偶"], ["小姨配偶", "小姨"]]) {
            assert.ok(Math.abs(slots.get(b) - slots.get(a) - 2) < 0.0001);
        }
        assert.ok(Math.abs(center("祖父", "祖母") - center("父方手足", "视角父亲")) < 0.0001);
        assert.ok(Math.abs(center("视角父亲", "母亲") - slots.get("视角人物")) < 0.0001);
        assert.ok(Math.abs(center("小姨配偶", "小姨") - center("表兄", "表妹")) < 0.0001);
    }
});

test("cousins beside a focal couple follow their parents, not discovery order", () => {
    const ranks = { mother: 1, auntA: 2, auntB: 3, auntC: 4, uncle: 1, spouseA: 2 };
    const couples = [["partner", "focus"], ["father", "mother"], ["spouseA", "auntA"],
        ["spouseB", "auntB"], ["spouseC", "auntC"], ["cousinB", "partnerB"]];
    const groups = [
        ["grandparent", "mother", "auntA", "auntC", "auntB"],
        ["mother", "focus", "sister"], ["father", "focus", "sister"],
        ["auntA", "cousinA"], ["spouseA", "cousinA"], ["auntB", "cousinB"], ["spouseB", "cousinB"],
        ["auntC", "cousinC"], ["spouseC", "cousinC"], ["uncle", "otherChild"]
    ];
    const data = familyFixture({ groups, couples, ranks, women: ["sister"], siblings: [["spouseA", "uncle"]] });
    // At four steps a spouse appears. At five the last child discovered
    // belongs under the single parent to the left of all three couples.
    const expectedPeers = [
        [3, ["cousinA", "cousinB", "cousinC"]],
        [4, ["cousinA", "cousinB", "partnerB", "cousinC"]],
        [5, ["otherChild", "cousinA", "cousinB", "partnerB", "cousinC"]]
    ];
    for (const relations of [data.relations, data.relations.slice().reverse()]) {
        const family = graph(validate({ ...data, relations }));
        for (const [steps, peers] of expectedPeers) {
            const { rows, slots, focusRow } = family.layoutTree("focus", steps);
            const midpoint = (a, b) => (slots.get(a) + slots.get(b)) / 2;
            assert.deepEqual(rows[focusRow], ["partner", "focus", "sister", ...peers]);
            for (const letter of ["A", "B", "C"]) {
                assert.ok(Math.abs(slots.get("cousin" + letter) - midpoint("aunt" + letter, "spouse" + letter)) < 0.0001);
            }
            if (steps >= 5) assert.ok(Math.abs(slots.get("otherChild") - slots.get("uncle")) < 0.0001);
        }
    }
});

test("both spouses and their child see the same spacing in the older generation's sibling households", () => {
    const sisters = ["mother", "aunt", "younger"];
    const couples = [["partner", "focus"], ["father", "mother"], ["uncle", "aunt"],
        ["inLaw", "younger"], ["grandfather", "grandmother"]];
    const groups = [["ancestor", "older", "third", "fourth", "grandfather"],
        ["grandfather", ...sisters], ["grandmother", ...sisters], ["other", "brother", "uncle"],
        ["father", "focus"], ["mother", "focus"], ["uncle", "cousin"], ["aunt", "cousin"],
        ["inLaw", "child"], ["younger", "child"]];
    const data = familyFixture({
        groups: [...groups, ["focus", "grandchild"], ["partner", "grandchild"]], couples,
        ranks: { mother: 1, aunt: 2, younger: 3 }
    });
    for (const withParents of [false, true]) {
        if (withParents) {
            for (const [id, gender] of [["dad", "male"], ["mom", "female"]]) {
                data.people.push({ id, name: id, gender, note: "" });
                data.relations.push(relativeEdge(id, "partner", "child"));
            }
            data.relations.push(relativeEdge("dad", "mom", "partner"));
        }
        const family = graph(validate(data));
        for (const focus of ["focus", "partner", "grandchild"]) {
            const { slots } = family.layoutTree(focus);
            for (const [a, b, child] of [["uncle", "aunt", "cousin"], ["inLaw", "younger", "child"]]) {
                assert.ok(Math.abs(slots.get(b) - slots.get(a) - 2) < 0.0001);
                assert.ok(Math.abs(slots.get(child) - slots.get(a) - 1) < 0.0001);
            }
        }
    }
});

test("ranked siblings can use the free side of a couple only without child branches", () => {
    const data = emptyFamily();
    const siblings = ["older", "grandfather", "third", "fourth", "fifth"];
    const sisters = ["mother", "aunt", "second", "thirdAunt"];
    const groups = [["ancestor", ...siblings], ["grandfather", ...sisters],
        ["grandmother", ...sisters], ["other", "brother", "uncle"], ["mother", "focus"]];
    const women = new Set([...sisters, "grandmother", "focus"]);
    data.people = [...new Set([...groups.flat(), "spouse", "child"])].map(id => ({
        id, name: id, note: "", gender: women.has(id) ? "female" : "male",
        birthOrder: siblings.indexOf(id) + 1 || sisters.indexOf(id) + 1 || ""
    }));
    data.relations = groups.flatMap(([parent, ...children]) => children.map(id => relativeEdge(parent, id, "child")));
    data.relations.push(relativeEdge("focus", "spouse", "partner"), relativeEdge("aunt", "uncle", "partner"),
        relativeEdge("grandfather", "grandmother", "partner"));
    function grandparents() {
        const { rows, focusRow } = graph(validate(data)).layoutTree("focus", 4);
        return rows[focusRow - 2];
    }
    assert.deepEqual(grandparents(), ["other", "older", "grandfather", "grandmother", "third", "fourth", "fifth"]);
    data.relations.push(relativeEdge("third", "child", "child"));
    assert.deepEqual(grandparents(), ["other", "older", "third", "fourth", "fifth", "grandfather", "grandmother"]);
});

test("an outer household closes up to the nearer sibling or half a card pitch past the parent center", () => {
    const rows = [["other", "relative", "parentA", "parentB"],
        ["first", "neighbor", "middle", "partner", "last"], ["grandchild"]];
    const families = [
        { parents: ["other"], children: ["neighbor"] },
        { parents: ["parentA", "parentB"], children: ["first", "middle", "last"] },
        { parents: ["partner", "last"], children: ["grandchild"] }
    ];
    const partners = [relativeEdge("parentA", "parentB", "partner"), relativeEdge("partner", "last", "partner")];
    // The neighboring branch pins the parent row. Mirror the entire layout
    // to check both boundaries, including the spouse on the inside.
    for (const direction of [1, -1]) {
        for (const middle of [4, 6, 8]) {
            const xs = [2, 4, 6, 8, 0, 2, middle, 12, 14, 13];
            const slots = new Map(rows.flat().map((id, i) => [id, direction * xs[i]]));
            centerFamilyBranches(rows, families, slots, partners);
            const x = id => direction * slots.get(id);
            assert.equal(x("parentB"), 8);
            const center = (x("parentA") + x("parentB")) / 2;
            assert.equal(x("last"), Math.max(center + 1, x("middle") + 4));
            assert.equal(x("last"), x("partner") + 2);
            assert.equal(x("grandchild"), x("partner") + 1);
        }
    }
});

test("an intervening in-law does not pin an empty gap inside a ranked sibling group", () => {
    const rows = [
        ["parent", "partner", "a", "b", "c", "d", "other", "otherPartner"],
        ["first", "second", "inLaw", "spouse", "third", "last"]
    ];
    const families = [
        { parents: ["parent", "partner"], children: ["first", "second", "third", "last"] },
        { parents: ["other", "otherPartner"], children: ["inLaw", "spouse"] }
    ];
    const partners = [["parent", "partner"], ["other", "otherPartner"], ["spouse", "third"]]
        .map(([a, b]) => relativeEdge(a, b, "partner"));
    // Exact centering would leave the first two siblings far from the others.
    const xs = [0, 2, 4, 6, 8, 10, 12, 14, -16, -14, 12, 14, 16, 18];
    for (const direction of [1, -1]) {
        const slots = new Map(rows.flat().map((id, i) => [id, direction * xs[i]]));
        centerFamilyBranches(rows, families, slots, partners);
        const ordered = rows.map(row => direction === 1 ? row : row.slice().reverse());
        checkLayout({ rows: ordered, slots, branches: { families } });
        assert.equal(direction * (slots.get("inLaw") - slots.get("second")), 10);
        assert.equal(direction * (slots.get("third") - slots.get("spouse")), 2);
    }
});

test("room for cousins stays outside the parents when the children fill the middle", () => {
    const groups = [
        ["祖父", "视角父亲", "父方手足"], ["外祖父", "母亲", "大姨"],
        ["视角父亲", "视角人物", "小妹"], ["母亲", "视角人物", "小妹"],
        ["父方手足", "堂哥", "堂姐"], ["大姨", "表姐", "表哥"]
    ];
    const data = familyFixture({ groups, couples: [["视角父亲", "母亲"]], women: ["大姨", "小妹", "堂姐", "表姐"] });
    const family = graph(validate(data));
    for (const steps of [2, 3]) {
        const { rows, focusRow, slots } = family.layoutTree("视角人物", steps);
        const distance = (a, b) => slots.get(b) - slots.get(a);
        assert.deepEqual(rows[focusRow - 1], ["父方手足", "视角父亲", "母亲", "大姨"]);
        const sideGap = steps === 3 ? 3 : 2;
        assert.ok(Math.abs(distance("父方手足", "视角父亲") - sideGap) < 0.0001);
        assert.ok(Math.abs(distance("母亲", "大姨") - sideGap) < 0.0001);
        const children = rows[focusRow].filter(id => id === "视角人物" || id === "小妹");
        assert.ok(Math.abs(distance("视角父亲", children[0])) < 0.0001);
        assert.ok(Math.abs(distance("母亲", children[1])) < 0.0001);
        for (const row of rows) {
            for (let i = 1; i < row.length; i++) assert.ok(distance(row[i - 1], row[i]) >= 2 - 0.0001);
        }
    }
});

test("an in-law between cousins follows their spouse while both generations of siblings close up", () => {
    const sisters = ["mother", "aunt", "youngest"];
    const siblings = ["older", "grandpa", "younger", "last"];
    const data = familyFixture({
        couples: [["father", "mother"], ["uncle", "aunt"], ["inLaw", "cousin"], ["husband", "youngest"],
            ["grandpa", "grandma"], ["other", "wife"], ["ancestor", "partner"]],
        groups: [["ancestor", ...siblings], ["partner", ...siblings], ["grandpa", ...sisters], ["grandma", ...sisters],
            ["father", "self"], ["mother", "self"], ["uncle", "cousin"], ["aunt", "cousin"],
            ["youngest", "child"], ["husband", "child"], ["other", "brother", "father"], ["wife", "brother", "father"]],
        ranks: { older: 1, grandpa: 2, younger: 3, last: 4, mother: 1, aunt: 2, youngest: 3, brother: 1, father: 2 }
    });
    for (const relations of [data.relations, data.relations.slice().reverse()]) {
        const family = graph(validate({ ...data, relations }));
        for (const focus of ["self", "father", "mother"]) {
            const layout = family.layoutTree(focus);
            checkLayout(layout);
            const { slots } = layout;
            for (const [a, b] of [["mother", "uncle"], ["self", "inLaw"], ["older", "grandpa"], ["grandpa", "grandma"],
                ["inLaw", "cousin"], ["father", "mother"], ["uncle", "aunt"]]) {
                assert.ok(Math.abs(slots.get(b) - slots.get(a) - 2) < 0.0001, focus + ": " + a + " / " + b);
            }
            assert.ok(slots.get("older") - slots.get("wife") > 2.5);
        }
    }
});

test("packing sibling households stops at the first occupied slot below in either direction", () => {
    const rows = [["a", "b", "c", "d"], ["left", "leftPartner", "rightPartner", "right"]];
    const families = [
        { parents: ["a", "b"], children: ["left"] },
        { parents: ["c", "d"], children: ["right"] }
    ];
    const partners = [["a", "b"], ["c", "d"], ["left", "leftPartner"], ["rightPartner", "right"]]
        .map(([a, b]) => relativeEdge(a, b, "partner"));
    // The siblings' parents are outside the display range. One spouse
    // separates the siblings, and two spouses fill the gap between cousins.
    const areSiblings = (a, b) => (a === "b" && b === "d") || (a === "d" && b === "b");
    for (const direction of [1, -1]) {
        const xs = [0, 2, 8, 10, 1, 3, 7, 9];
        const slots = new Map(rows.flat().map((id, i) => [id, direction * xs[i]]));
        centerFamilyBranches(rows, families, slots, partners, { areSiblings });
        const distance = (a, b) => direction * (slots.get(b) - slots.get(a));
        assert.equal(distance("b", "c"), 4);
        assert.equal(distance("leftPartner", "rightPartner"), 2);
        for (const { from, to } of partners) assert.equal(distance(from, to), 2);
    }
});

test("spouses on the inside edges of two sibling groups close first and keep their child centered", () => {
    const rows = [["p", "q", "other", "r", "s"], ["left", "a", "b", "right"], ["child"]];
    const families = [
        { parents: ["p", "q"], children: ["left", "a"] },
        { parents: ["r", "s"], children: ["b", "right"] },
        { parents: ["a", "b"], children: ["child"] }
    ];
    const partners = [["a", "b"], ["p", "q"], ["r", "s"]].map(([a, b]) => relativeEdge(a, b, "partner"));
    const xs = [0.5, 2.5, 4.5, 6.5, 8.5, 0, 3, 6, 9, 4.5];
    const slots = new Map(rows.flat().map((id, i) => [id, xs[i]]));
    centerFamilyBranches(rows, families, slots, partners);
    checkLayout({ rows, slots, branches: { families } });
    assert.ok(Math.abs(slots.get("b") - slots.get("a") - 2) < 0.0001);
    assert.ok(Math.abs(slots.get("child") - 4.5) < 0.0001);
});

test("a local sibling move cannot widen a marriage across another spouse", () => {
    const rows = [["a", "b", "c", "d"], ["first", "x", "y", "z", "last"]];
    const families = [{ parents: ["a"], children: ["first"] }, { parents: ["d"], children: ["last"] }];
    const partners = [relativeEdge("a", "b", "partner"), relativeEdge("a", "c", "partner")];
    // The full row of children pins a and d. Moving c alone would
    // close the sibling gap by increasing the distance from a.
    const xs = [0, 2, 4, 8, 0, 2, 4, 6, 8];
    const slots = new Map(rows.flat().map((id, i) => [id, xs[i]]));
    const areSiblings = (left, right) => left === "c" && right === "d";
    centerFamilyBranches(rows, families, slots, partners, { areSiblings });
    assert.equal(slots.get("c") - slots.get("a"), 4);
    checkLayout({ rows, slots, branches: { families } });
});

function checkCoordinatedSpacing(pinned) {
    const rows = [["root"], ["branch", "between", "parent"], ["a", "left", "right"],
        ["first", "second", "last", "only"]];
    const families = [
        { parents: ["root"], children: rows[1] },
        { parents: ["branch"], children: ["a"] },
        { parents: ["parent"], children: ["left", "right"] },
        { parents: ["a"], children: ["first", "second", "last"] },
        { parents: ["right"], children: ["only"] }
    ];
    // Moving either child alone would push the parent into the next
    // household or open a new gap in the packed row above.
    const xs = [2, 0, 2, 4, 0, 2.7, 5.3, -2.7, -0.7, 2.7, 5.3];
    if (pinned) {
        // The outer grandchildren must stay three card pitches apart.
        // This leaves exactly half a pitch between "a" and "second".
        rows.push(["grandchild", "neighbor", "peer", "cousin"]);
        families.push({ parents: ["second"], children: ["grandchild"] },
            { parents: ["only"], children: ["cousin"] });
        xs.push(-0.7, 1.3, 3.3, 5.3);
    }
    for (const direction of [1, -1]) {
        const slots = new Map(rows.flat().map((id, i) => [id, direction * xs[i]]));
        centerFamilyBranches(rows, families, slots);
        const ordered = rows.map(row => direction === 1 ? row : row.slice().reverse());
        checkLayout({ rows: ordered, slots, branches: { families } });
        const x = id => direction * slots.get(id);
        assert.ok(Math.abs(x("right") - x("left") - 2) < 0.0001);
        assert.ok(Math.abs(x("parent") - x("branch") - 4) < 0.0001);
        assert.ok(Math.abs(x("a") - x("second") - (pinned ? 1 : 0)) < 0.0001);
        assert.ok(Math.abs(x("last") - x("first") - 4) < 0.0001);
    }
}

test("closing a sibling gap can translate the packed row above and recenter a neighboring branch", () => {
    checkCoordinatedSpacing(false);
});

test("a packed row of grandchildren limits recentering without reopening the sibling gap", () => {
    checkCoordinatedSpacing(true);
});

test("a parent follows the midpoint when only one of two children can move", () => {
    const rows = [["parent"], ["other", "leaf", "sibling"], ["otherChild", "a", "b", "child"]];
    const families = [
        { parents: ["parent"], children: ["sibling", "leaf"] },
        { parents: ["other"], children: ["otherChild"] },
        { parents: ["sibling"], children: ["child"] }
    ];
    // Both ends of the packed bottom row must stay under their own parents.
    // Mirror the family to test a free sibling on either side.
    for (const direction of [1, -1]) {
        const xs = [4, 0, 2, 6, 0, 2, 4, 6];
        const slots = new Map(rows.flat().map((id, i) => [id, direction * xs[i]]));
        const expected = new Map(slots);
        expected.set("leaf", direction * 4);
        expected.set("parent", direction * 5);
        centerFamilyBranches(rows, families, slots);
        assert.deepEqual(slots, expected);
    }
});

test("a free collateral child can follow its parent while a neighboring pair of siblings closes up", () => {
    const rows = [["outer", "parent", "middle", "other"], ["leaf", "sibling", "otherChild"], ["branch"]];
    const families = [
        { parents: ["parent"], children: ["leaf", "sibling"] },
        { parents: ["other"], children: ["otherChild"] },
        { parents: ["sibling"], children: ["branch"] }
    ];
    for (const direction of [1, -1]) {
        const xs = [0, 2, 4, 6, 0, 4, 6, 4];
        const slots = new Map(rows.flat().map((id, i) => [id, direction * xs[i]]));
        centerFamilyBranches(rows, families, slots);
        assert.equal(Math.abs(slots.get("sibling") - slots.get("leaf")), 2);
        assert.equal(slots.get("parent"), (slots.get("sibling") + slots.get("leaf")) / 2);
        assert.equal(slots.get("other"), slots.get("otherChild"));
        assert.equal(slots.get("sibling"), slots.get("branch"));
    }
});

test("two children separated by another branch can close up to the half-pitch inset on either side", () => {
    const rows = [["father", "mother", "neighbor", "other"], ["first", "middle", "last"], ["descendant"]];
    const families = [
        { parents: ["father", "mother"], children: ["first", "last"] },
        { parents: ["other"], children: ["middle"] },
        { parents: ["first"], children: ["descendant"] }
    ];
    const partners = [relativeEdge("father", "mother", "partner")];
    // The independent middle card pins the last child. Exact centering
    // would leave the first child three card pitches farther out.
    const xs = [0, 2, 4, 6, -6, 6, 8, -6];
    for (const direction of [1, -1]) {
        const slots = new Map(rows.flat().map((id, i) => [id, direction * xs[i]]));
        centerFamilyBranches(rows, families, slots, partners);
        const ordered = rows.map(row => direction === 1 ? row : row.slice().reverse());
        checkLayout({ rows: ordered, slots, branches: { families } });
        const x = id => direction * slots.get(id);
        const center = (x("father") + x("mother")) / 2;
        assert.ok(Math.abs(center - x("first") - 1) < 0.0001);
        assert.ok(Math.abs(x("last") - x("first") - 8) < 0.0001);
        assert.ok(Math.abs(x("mother") - x("father") - 2) < 0.0001);
    }
});

test("a pinned parent keeps half a card pitch to the outer child in larger families", () => {
    const partners = [relativeEdge("first", "inLaw", "partner")];
    for (const count of [3, 4]) {
        const siblings = count === 3 ? ["middle"] : ["middle", "next"];
        const upper = count === 3 ? ["other", "a", "parent"] : ["other", "a", "b", "parent"];
        const rows = [upper, ["first", "inLaw", ...siblings, "last"]];
        const families = [
            { parents: ["other"], children: ["inLaw"] },
            { parents: ["parent"], children: ["first", ...siblings, "last"] }
        ];
        // The other branch and the packed upper row pin the parent.
        // The last child is free to move until the inset is exhausted.
        const xs = count === 3 ? [2, 4, 6, 0, 2, 4, 12] : [2, 4, 6, 8, 0, 2, 4, 6, 16];
        for (const direction of [1, -1]) {
            const slots = new Map(rows.flat().map((id, i) => [id, direction * xs[i]]));
            centerFamilyBranches(rows, families, slots, partners);
            assert.equal(direction * (slots.get("last") - slots.get("parent")), 1);
            assert.equal(direction * (slots.get("inLaw") - slots.get("first")), 2);
        }
    }
});

test("two children stay together under the midpoint even when the grandparents need more room", () => {
    const rows = [["a", "b", "c", "d"], ["father", "mother"], ["left", "right"]];
    const slots = new Map([["a", 0], ["b", 2], ["c", 4], ["d", 6],
        ["father", 1], ["mother", 5], ["left", 2], ["right", 4]]);
    const families = [
        { parents: ["a", "b"], children: ["father"] },
        { parents: ["c", "d"], children: ["mother"] },
        { parents: ["mother", "father"], children: ["right", "left"] }
    ];
    centerFamilyBranches(rows, families, slots, [relativeEdge("father", "mother", "partner")]);
    checkLayout({ rows, slots, branches: { families } });
    assert.ok(Math.abs(slots.get("right") - slots.get("left") - 2) < 0.0001);
    assert.ok(slots.get("mother") - slots.get("father") >= 4 - 0.0001);
    assert.ok(Math.abs(slots.get("father") - (slots.get("a") + slots.get("b")) / 2) < 0.0001);
    assert.ok(Math.abs(slots.get("mother") - (slots.get("c") + slots.get("d")) / 2) < 0.0001);
    assert.ok(slots.get("c") - slots.get("b") >= 2 - 0.0001);
});

test("an unanchored spouse can close a gap within the outer children in either direction", () => {
    const rows = [["p", "q", "r", "s", "t"], ["father", "mother", "other"], ["first", "last"]];
    const families = [
        { parents: ["p"], children: ["father"] }, { parents: ["t"], children: ["other"] },
        { parents: ["father", "mother"], children: ["first", "last"] }
    ];
    const partners = [relativeEdge("father", "mother", "partner")];
    for (const direction of [1, -1]) {
        const xs = [0, 2, 4, 6, 8, 0, 4, 8, -2, 6];
        const slots = new Map(rows.flat().map((id, i) => [id, direction * xs[i]]));
        centerFamilyBranches(rows, families, slots, partners);
        const x = id => direction * slots.get(id);
        assert.equal(x("father"), x("p"));
        assert.equal(x("mother") - x("father"), 2);
        assert.equal(x("other"), x("t"));
        assert.ok(Math.abs(x("first") + x("last") - x("father") - x("mother")) < 0.0001);
    }
});

test("a marriage leaves enough space for both sets of parents above their only children", () => {
    const rows = [["a", "b", "c", "d"], ["son", "daughter"]];
    const slots = new Map([["a", 0], ["b", 2], ["c", 4], ["d", 6], ["son", 1], ["daughter", 5]]);
    const families = [
        { parents: ["a", "b"], children: ["son"] },
        { parents: ["c", "d"], children: ["daughter"] }
    ];
    const baseline = [...slots.values()];
    centerFamilyBranches(rows, families, slots, [relativeEdge("son", "daughter", "partner")]);
    for (const [i, value] of [...slots.values()].entries()) assert.ok(Math.abs(value - baseline[i]) < 0.0001);
});

function example() {
    const data = emptyFamily();
    data.people.push({ id: "self", name: "小林", gender: "", year: "", note: "" });
    for (const [id, gender, year] of [
        ["mother", "female", "1980"], ["grandma", "female", "1950"], ["aunt", "female", "1955"],
        ["cousin", "male", ""], ["partner", "", ""], ["unknown", "", ""]
    ]) data.people.push({ ...data.people[0], id, name: "同名", gender, year });
    data.relations = [
        relativeEdge("self", "mother", "parent"), relativeEdge("mother", "grandma", "parent"),
        relativeEdge("grandma", "aunt", "sibling"), relativeEdge("aunt", "cousin", "child"),
        relativeEdge("cousin", "partner", "partner")
    ];
    return data;
}

test("remote kin paths retain each person, role and direction across generations and marriage", () => {
    const family = graph(validate(example()));
    assert.deepEqual(family.generations("self", 1).rows.flat(), ["mother"]);
    const path = family.path("self", "partner");
    assert.deepEqual(path.map(s => s.id), ["mother", "grandma", "aunt", "cousin", "partner"]);
    assert.deepEqual(path.map(s => family.term(s.from, s)), ["母亲", "母亲", "妹妹", "儿子", "妻子"]);
    assert.equal(family.term("aunt", family.path("aunt", "grandma")[0]), "姐姐");
    assert.equal(family.path("unknown", "self"), null);
    assert.deepEqual(family.path("self", "self"), []);
});

test("generation rows include every reached relative on ancestral and collateral lines", () => {
    const data = example();
    for (const id of ["great", "child", "grandchild", "greatGrandchild", "peer"]) {
        data.people.push({ ...data.people[0], id });
    }
    data.relations.push(
        relativeEdge("grandma", "great", "parent"), relativeEdge("self", "child", "child"),
        relativeEdge("child", "grandchild", "child"), relativeEdge("grandchild", "greatGrandchild", "child"),
        relativeEdge("partner", "peer", "child")
    );
    const family = graph(validate(data));
    const view = family.generations("self");
    const { slots } = family.layoutTree("self", 3);
    assert.equal(slots.get("self"), slots.get("mother"));
    assert.deepEqual(family.neighbors("self").map(person => person.id).sort(), ["child", "mother"]);
    assert.deepEqual(view.rows.map(row => row.slice().sort()), [
        ["great"], ["aunt", "grandma"], ["cousin", "mother", "partner"], ["peer"], ["child"], ["grandchild"], ["greatGrandchild"]
    ]);
    assert.equal(view.describe("aunt"), "姨外祖母");
    const moved = family.generations("grandma");
    assert.ok(moved.rows[moved.focusRow - 1].includes("great"));
    assert.ok(moved.rows[moved.focusRow].includes("aunt"));
    assert.ok(moved.rows[moved.focusRow + 2].includes("self"));
    assert.deepEqual(family.generations("unknown").rows, [[], [], []]);
    for (const steps of [0, 1, 2]) {
        const limited = family.generations("self", steps);
        assert.equal(limited.rows.length - limited.focusRow - 1, steps);
    }
});

test("shared parents yield one sibling link without guessing age or extending siblinghood transitively", () => {
    const data = example();
    data.relations.push(relativeEdge("mother", "unknown", "child"));
    const family = graph(validate(data));
    assert.equal(family.path("self", "unknown").length, 1);
    assert.equal(family.term("self", family.path("self", "unknown")[0]), "兄弟姐妹");
    data.relations.push(relativeEdge("self", "unknown", "sibling"));
    assert.equal(graph(validate(data)).neighbors("self").filter(n => n.id === "unknown").length, 1);
    data.relations.push(relativeEdge("unknown", "partner", "sibling"));
    assert.equal(graph(validate(data)).path("self", "partner").length, 2);
});

test("invalid imports reject ancestry cycles, dangling links, duplicate pairs, IDs and unknown formats", () => {
    for (const change of [
        d => d.relations.push(relativeEdge("self", "grandma", "child")),
        d => d.relations.push(relativeEdge("self", "missing", "parent")),
        d => d.relations.push(relativeEdge("partner", "cousin", "partner")),
        d => d.relations.push(relativeEdge("self", "self", "sibling")),
        d => d.people.push(d.people[0]),
        d => { d.version = 4; }
    ]) {
        const data = example();
        change(data);
        assert.throws(() => validate(data));
    }
});

test("birth dates preserve known precision and reject impossible calendar dates", () => {
    const data = example();
    const p = data.people[0];
    assert.equal(birthLabel(validate(data).people[0]), "");
    for (const [year, month, day, label] of [
        ["2000", undefined, undefined, "2000年生"], ["2000", "02", "", "2000年2月生"],
        ["2000", "02", "29", "2000年2月29日生"], ["", "09", "", "9月生"],
        ["", "", "31", "31日生"], ["", "02", "29", "2月29日生"], ["1990", "", "17", "1990年17日生"]
    ]) {
        Object.assign(p, { year, month, day });
        assert.equal(birthLabel(validate(JSON.parse(JSON.stringify(data))).people[0]), label);
    }
    for (const [year, month, day] of [["1900", "2", "29"], ["", "2", "30"], ["2024", "4", "31"], ["", "", "32"], ["", "", "0"], ["", "13", ""]]) {
        Object.assign(p, { year, month, day });
        assert.throws(() => validate(data));
    }
});

test("a family has no required viewpoint and a legacy family keeps its relationships without custom names", () => {
    assert.deepEqual(validate(emptyFamily()).people, []);
    const family = example();
    const legacy = { version: 1, selfId: "self", people: family.people, relations: family.relations };
    legacy.people[0].name = "我";
    legacy.people[1].alias = "阿妈";
    const migrated = validate(legacy);
    assert.equal(migrated.people[0].name, "待补姓名");
    assert.equal(legacy.people[0].name, "我");
    assert.equal(Object.hasOwn(migrated, "selfId"), false);
    assert.equal(Object.hasOwn(migrated, "formsOfAddress"), false);
    assert.equal(Object.hasOwn(migrated.people[1], "alias"), false);
    const oldBackup = { ...family, version: 2, formsOfAddress: [{ from: "self", to: "mother", label: "阿妈" }] };
    assert.deepEqual(validate(oldBackup), { ...migrated, people: migrated.people.map(p => p.id === "self" ? { ...p, name: "我" } : p) });
    assert.deepEqual(migrated.relations, legacy.relations);
    assert.deepEqual(validate(JSON.parse(JSON.stringify(migrated))), migrated);
    assert.deepEqual(validate({ ...legacy, people: [legacy.people[0]], relations: [] }), emptyFamily());
});

test("same-year siblings use only the month and day known for both people", () => {
    const data = example();
    const grandma = data.people.find(p => p.id === "grandma");
    const aunt = data.people.find(p => p.id === "aunt");
    Object.assign(grandma, { month: "2", day: "12" });
    Object.assign(aunt, { year: grandma.year, month: "02", day: "8" });
    const family = graph(validate(data));
    const step = family.path(grandma.id, aunt.id)[0];
    assert.equal(family.term(grandma.id, step), "姐姐");
    aunt.day = "";
    assert.equal(family.term(grandma.id, step), "姐姐/妹妹");
});

test("cousin names use both parental branches and the ages of the cousins themselves", () => {
    const data = emptyFamily();
    for (const [id, gender, year] of [["me", "female", "2001"], ["father", "male", "1970"], ["uncle", "male", "1975"],
        ["grandpa", "male", "1945"], ["cousin", "male", "1999"]]) {
        data.people.push({ id, gender, year, name: id, note: "" });
    }
    data.relations = [["grandpa", "father"], ["grandpa", "uncle"], ["father", "me"], ["uncle", "cousin"]]
        .map(([from, to]) => ({ type: "parent", from, to }));
    const family = graph(validate(data));
    const name = (from, to) => family.generations(from).describe(to);
    assert.equal(name("me", "cousin"), "堂哥");
    assert.equal(name("cousin", "me"), "堂妹");
    assert.equal(name("me", "uncle"), "叔叔");
    assert.equal(name("me", "grandpa"), "爷爷");
    assert.equal(name("grandpa", "me"), "孙女");
    data.people.find(p => p.id === "uncle").gender = "female";
    assert.equal(name("me", "uncle"), "姑妈");
    assert.equal(name("me", "cousin"), "表哥");
    data.people.find(p => p.id === "father").gender = "female";
    assert.equal(name("me", "grandpa"), "外公");
    data.people.find(p => p.id === "uncle").gender = "male";
    assert.equal(name("me", "uncle"), "舅舅");
    data.people.find(p => p.id === "cousin").year = "";
    assert.equal(name("me", "cousin"), "表哥/表弟");
    assert.equal(family.describePath(family.path("me", "cousin")), name("me", "cousin"));
});

test("shared parents produce one branch, while unknown and hidden parents do not create new parent links", () => {
    const edges = [["p", "a"], ["p", "b"], ["q", "a"], ["q", "b"], ["p", "c"]]
        .map(([from, to]) => ({ type: "parent", from, to }));
    edges.push({ type: "sibling", from: "a", to: "b" }, { type: "sibling", from: "c", to: "d" });
    const shown = treeBranches(edges, ["p", "q", "a", "b", "c", "d"]);
    assert.deepEqual(shown.families, [
        { parents: ["p", "q"], children: ["a", "b"] }, { parents: ["p"], children: ["c"] }
    ]);
    assert.deepEqual(shown.siblings, [{ children: ["c", "d"], label: "手足，共同父辈待补" }]);
    const hidden = treeBranches(edges, ["a", "b", "c"]);
    assert.equal(hidden.families.length, 0);
    assert.ok(hidden.siblings.some(group => group.children.includes("a") && group.children.includes("b")));
});

test("shared parent selections add only the confirmed child links and can be submitted again", () => {
    const seed = [relativeEdge("a", "p", "parent"), relativeEdge("a", "q", "parent")];
    const saved = linkRelatives(seed, "a", "b", "sibling", ["p"]);
    assert.deepEqual(saved, [...seed, relativeEdge("b", "p", "parent")]);
    assert.deepEqual(linkRelatives(saved, "a", "b", "sibling", ["p"]), saved);
    assert.equal(seed.length, 2);
    const unknown = linkRelatives([], "a", "b", "sibling");
    const later = linkRelatives(unknown, "a", "p", "parent", ["b"]);
    assert.deepEqual(later, [...unknown, relativeEdge("a", "p", "parent"), relativeEdge("b", "p", "parent")]);
});

test("both grandfathers' siblings have direct titles in the tree and the relationship query", () => {
    const data = emptyFamily();
    data.people = [
        ["me", ""], ["parent", "male"], ["grandpa", "male", "2"], ["elder", "male", "1"],
        ["younger", "male", "3"], ["sister", "female"], ["brother", "male"], ["unknown", ""], ["great", ""]
    ].map(([id, gender, birthOrder]) => ({ id, name: id, gender, birthOrder, note: "" }));
    data.relations = [
        relativeEdge("me", "parent", "parent"), relativeEdge("parent", "grandpa", "parent"),
        ...["elder", "younger", "brother", "unknown"].map(id => relativeEdge("grandpa", id, "sibling")),
        ...["grandpa", "sister"].map(id => relativeEdge("great", id, "child"))
    ];
    for (const [gender, older, younger, sister, unknown] of [
        ["male", "伯祖父", "叔祖父", "姑祖母", "爷爷的兄弟姐妹"],
        ["female", "伯外祖父", "叔外祖父", "姑外祖母", "外公的兄弟姐妹"]
    ]) {
        data.people.find(p => p.id === "parent").gender = gender;
        const family = graph(validate(data));
        const view = family.generations("me", 3);
        for (const [id, expected] of Object.entries({ elder: older, younger, sister, brother: older + "/" + younger, unknown })) {
            assert.equal(view.describe(id), expected);
            assert.equal(family.describePath(family.path("me", id)), expected);
        }
    }
});

test("older backups with only pairwise comparisons still infer order transitively in both viewpoints without adding records", () => {
    const data = emptyFamily();
    data.people = ["大姨", "母亲", "三姨", "小姨"].map(id => ({ id, name: id, gender: "female", note: "" }));
    const [a, b, c, d] = data.people.map(p => p.id);
    data.relations = [[a,b], [b,c], [c,d]].map(([from, to]) => ({ from, to, type: "sibling", elder: from }));
    const family = graph(validate(data));
    assert.equal(family.generations(a, 1).describe(d), "妹妹");
    assert.equal(family.generations(d, 1).describe(a), "姐姐");
    assert.equal(family.path(a, d).length, 1);
    assert.equal(family.neighbors(a).filter(s => s.id === d).length, 1);
    assert.equal(data.relations.length, 3);
    const changed = graph({ ...data, relations: data.relations.slice(1) });
    assert.equal(changed.path(a, d), null);
    const fork = graph({ ...data, relations: [data.relations[0], { from: c, to: b, type: "sibling", elder: c }] });
    assert.equal(fork.path(a, c).length, 2);
});

test("rank chains across different known parents do not join two half-sibling families", () => {
    const data = emptyFamily();
    data.people = ["a","b","c","p","q"].map(id => ({ id, name: id, gender: "female", note: "" }));
    data.relations = linkRelatives([], "a", "b", "sibling", ["p"]);
    data.relations = linkRelatives(data.relations, "b", "c", "sibling", ["q"]);
    assert.equal(graph(validate(data)).path("a", "c").length, 2);
});

test("optional sibling numbers order a connected family and give reciprocal titles", () => {
    const data = emptyFamily();
    const ids = ["大姨", "母亲", "三姨", "小舅", "其他人"];
    data.people = ids.map(id => ({ id, name: id, gender: id === "小舅" ? "male" : "female", note: "" }));
    data.relations = [1, 2, 3].map(i => relativeEdge(ids[0], ids[i], "sibling"));
    assert.deepEqual(new Set(graph(data).siblingGroup("三姨")), new Set(ids.slice(0, 4)));
    data.people.forEach((p, i) => { p.birthOrder = String(i === 4 ? 1 : i + 1); });
    const family = graph(validate(JSON.parse(JSON.stringify(data))));
    assert.deepEqual(family.coupleBlocks(["小舅", "其他人", "三姨", "大姨", "母亲"]).flat(),
        ["大姨", "其他人", "母亲", "三姨", "小舅"]);
    assert.equal(family.generations("母亲", 1).describe("小舅"), "弟弟");
    assert.equal(family.generations("小舅", 1).describe("母亲"), "姐姐");
    assert.equal(family.path("母亲", "其他人"), null);
    data.relations[0].elder = "母亲"; // Legacy comparison disagrees with the current sequence.
    assert.equal(graph(data).generations("大姨").describe("母亲"), "妹妹");
    data.people[1].birthOrder = "";
    assert.equal(graph(data).generations("大姨").describe("母亲"), "姐姐");
    data.people[0].year = "1970";
    data.people[1].year = "1972";
    assert.equal(graph(data).generations("大姨").describe("母亲"), "妹妹");
    for (const invalid of ["0", "-1", "1.5", "abc", [1]]) {
        data.people[0].birthOrder = invalid;
        assert.throws(() => validate(data), /手足序号/);
    }
});

test("both spouses' branches keep their own side, and shared descendants stay in the middle", () => {
    const data = emptyFamily();
    data.people = ["wife", "brother", "father", "husband", "sister", "child", "grandchild", "a", "b"]
        .map(id => ({ id, name: id, gender: id === "wife" ? "female" : "", note: "" }));
    data.relations = [
        relativeEdge("wife", "husband", "partner"), relativeEdge("husband", "sister", "sibling"),
        relativeEdge("father", "wife", "child"), relativeEdge("father", "brother", "child"),
        relativeEdge("wife", "child", "child"), relativeEdge("husband", "child", "child"),
        relativeEdge("child", "grandchild", "child"), relativeEdge("b", "a", "partner")
    ];
    const family = graph(validate(data));
    const [couple] = family.coupleBlocks(["wife", "husband"]);
    assert.deepEqual(couple, ["husband", "wife"]);
    assert.deepEqual(family.coupleBlocks(["wife"]), [["wife"]]);
    // The shared father can be outside the current display distance.
    const sides = family.familySides(couple, new Set(data.people.filter(p => p.id !== "father").map(p => p.id)));
    assert.equal(sides.get("brother"), 1);
    assert.equal(sides.get("sister"), -1);
    assert.equal(sides.get("child"), 0);
    assert.equal(sides.get("grandchild"), 0);
    assert.deepEqual(family.coupleBlocks(["a", "b"]), family.coupleBlocks(["b", "a"]));
});

test("kinship paths use direct titles and group longer descriptions", () => {
    function title(genders, roles, years = []) {
        const data = emptyFamily();
        data.people = genders.map((gender, i) => ({ id: String(i), name: String(i), note: "", gender, year: years[i] || "" }));
        data.relations = roles.map((role, i) => relativeEdge(String(i), String(i + 1), role));
        const family = graph(validate(data));
        const last = String(roles.length);
        return family.describePath(family.path("0", last));
    }
    assert.throws(() => title(["male", "male"], ["partner"]), /夫妻关系/);
    for (const [genders, roles, expected, years] of [
        [["female","female","male","male"], ["sibling","child","parent"], "外甥的父亲", ["1982","1980"]],
        [["female","male","male","female"], ["sibling","child","parent"], "侄子的母亲", ["1980","1982"]],
        [["female","male",""], ["child","partner"], "儿媳"],
        [["male","female","male"], ["child","partner"], "女婿"],
        [["male",""], ["partner"], "妻子"],
        [["female",""], ["partner"], "丈夫"],
        [["",""], ["partner"], "配偶"],
        [["male","","female"], ["partner","parent"], "岳母"],
        [["female","male","female"], ["partner","parent"], "婆婆"],
        [["male","female","male"], ["partner","parent"], "岳父"],
        [["female","male","female","male"], ["child","partner","parent"], "亲家公"],
        [["male","female","male"], ["sibling","partner"], "姐夫", ["1998","1993"]],
        [["male","female","male","female"], ["parent","sibling","partner"], "舅妈"],
        [["male","male","male","female"], ["parent","sibling","partner"], "婶婶", ["1998","1970","1972"]],
        [["male","male","male"], ["parent","sibling"], "伯父/叔叔"],
        [["male","male","male","female"], ["parent","sibling","partner"], "伯母/婶婶"],
        [["female","male","male","female"], ["partner","sibling","partner"], "妯娌"],
        [["male","female","female","male"], ["partner","sibling","partner"], "连襟"],
        [["female","female","male","female"], ["sibling","child","partner"], "外甥媳"],
        [["male","male","male","female","male"], ["parent","sibling","child","partner"], "堂姐夫", ["1996","","","1991"]],
        [["male","male","male","female"], ["parent","parent","parent"], "曾祖母"],
        [["male","female","male","male"], ["parent","parent","parent"], "外曾祖父"],
        [["female","female","male","female"], ["parent","parent","parent"], "外曾祖母"],
        [["","female","male",""], ["parent","parent","parent"], "外曾祖父/外曾祖母"],
        [["","male","female","male"], ["parent","parent","sibling"], "舅祖父"],
        [["","male","male","male","male"], ["parent","parent","parent","parent"], "高祖父"],
        [["","male","male","male","female"], ["parent","parent","parent","parent"], "高祖母"],
        [["","male","male","male","male"], ["child","child","child","child"], "玄孙"],
        [["","male","male","male","female"], ["child","child","child","child"], "玄孙女"],
        [["","male","male","male","male"], ["parent","sibling","child","child"], "堂侄"],
        [["","female","male","male","female"], ["parent","sibling","child","child"], "表侄女"],
        [["","male","male","female","male"], ["parent","sibling","child","child"], "堂外甥"],
        [["","male","female","female","female"], ["parent","sibling","child","child"], "表外甥女"],
        [["","male","male","male","male"], ["parent","parent","sibling","child"], "堂伯父", ["2000","1970","","","1968"]],
        [["","male","female","male","male"], ["parent","parent","sibling","child"], "表叔父", ["2000","1970","","","1972"]],
        [["","male","male","male","male"], ["parent","parent","sibling","child"], "堂伯父/堂叔父"],
        [["","female","male","male","male"], ["parent","parent","sibling","child"], "堂舅"],
        [["","","male","male","male"], ["parent","sibling","child","child"], "（堂亲/表亲）的儿子"],
        [["","female","female","male","male"], ["sibling","child","parent","parent"], "外甥女的爷爷"],
        [["","male","male","male","male","male"], ["parent","parent","parent","parent","sibling"], "高祖父的兄弟"],
        [["","male","male","male","male","male"], ["parent","parent","parent","parent","sibling"], "高祖父的哥哥", ["","","","","1910","1908"]],
        [["","male","male","male","male","male"], ["parent","parent","parent","parent","sibling"], "高祖父的弟弟", ["","","","","1910","1912"]],
        [["","male","male","male","male","female"], ["parent","parent","parent","parent","sibling"], "高祖父的姐妹"],
        [["","male","male","male","male",""], ["parent","parent","parent","parent","sibling"], "高祖父的兄弟姐妹"],
        [["","male","male","male","female","male"], ["parent","parent","parent","parent","sibling"], "高祖母的兄弟"],
        [["","male","male","male","male","male","male","male"],
            ["parent","parent","parent","parent","sibling","child","child"], "高祖父的侄孙"],
        [["","male","male","male","male","female","male","male"],
            ["parent","parent","parent","parent","sibling","child","child"], "曾祖父的表侄"],
        [["","male","male","female"], ["sibling","child","child"], "侄孙女"]
    ]) assert.equal(title(genders, roles, years), expected);
});

test("collateral households follow their own sibling when another sister is in focus", () => {
    const sisters = ["first", "second", "focus", "last"];
    const ids = ["brother", "father", "first", "last", "husband", "focus", "second"];
    const data = emptyFamily();
    data.people = [...ids, "child"].map(id => ({
        id, name: id, note: "", gender: sisters.includes(id) || id === "child" ? "female" : "male",
        birthOrder: sisters.includes(id) ? String(sisters.indexOf(id) + 1) : ""
    }));
    data.relations = [
        ...sisters.slice(1).map(s => relativeEdge("first", s, "sibling")),
        relativeEdge("second", "husband", "partner"), relativeEdge("husband", "brother", "sibling"),
        relativeEdge("last", "child", "child"), relativeEdge("father", "child", "child")
    ];
    const family = graph(validate(data));
    for (const row of [ids, ids.slice().reverse()]) {
        const layout = family.householdBranches(family.coupleBlocks(row), new Set(sisters)).flatMap(branch => branch.members);
        assert.deepEqual(layout, ["first", "brother", "husband", "second", "focus", "father", "last"]);
    }
    assert.equal(family.generations("focus", 3).describe("father"), "外甥女的父亲");
    assert.deepEqual(family.path("focus", "father").map(step => step.role), ["sibling", "child", "parent"]);
    assert.equal(family.neighbors("last").some(n => n.id === "father"), false);
    data.relations.push(relativeEdge("last", "father", "partner"));
    assert.equal(graph(validate(data)).generations("focus", 3).describe("father"), "妹夫");
});

test("direct-line couples at different depths keep ranked sibling households on their outer sides", () => {
    const ranks = { grandpa: 1, gBrother: 2, gSister: 3, grandma: 3, oldest: 1, youngest: 2 };
    const data = familyFixture({
        groups: [["gpParent", "gSister", "grandpa", "gBrother"], ["gmParent", "youngest", "grandma", "oldest"],
            ["grandpa", "father"], ["grandma", "father"], ["father", "child"], ["mother", "child"]],
        couples: [["gBrother", "auntByMarriage"], ["grandpa", "grandma"], ["father", "mother"]],
        ranks, women: ["gSister", "oldest"]
    });
    for (const relations of [data.relations, data.relations.slice().reverse()]) {
        const family = graph(validate({ ...data, relations }));
        for (const focus of ["grandpa", "grandma", "father", "child"]) {
            const { rows } = family.layoutTree(focus);
            assert.deepEqual(rows.find(row => row.includes("grandpa")),
                ["gBrother", "auntByMarriage", "gSister", "grandpa", "grandma", "oldest", "youngest"]);
        }
    }
});
