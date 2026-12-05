const test = require("node:test");
const assert = require("node:assert/strict");
const { emptyFamily, relativeEdge, linkRelatives, missingParentLinks, graph, validate, birthLabel, treeBranches, centerFamilyBranches, orderBranchLanes } = require("../../tools/family-atlas/core.js");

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
    for (const { parents, children } of families) {
        const center = (slots.get(parents[0]) + slots.get(parents.at(-1))) / 2;
        assert.ok(Math.abs(center - (slots.get(children[0]) + slots.get(children.at(-1))) / 2) < 0.0001);
    }
    assert.ok(slots.get("祖母") - slots.get("祖父") > originalWidth);
});

test("a child and a parent see compact sibling households with centered child branches", () => {
    const data = emptyFamily();
    const families = [
        ["祖父", "视角父亲", "父方手足"], ["祖母", "视角父亲", "父方手足"], ["外祖父", "母亲", "大姨", "小姨"],
        ["视角父亲", "视角人物"], ["母亲", "视角人物"], ["祖母的父亲", "祖母", "姑婆"],
        ["小姨", "表兄", "表妹"], ["小姨配偶", "表兄", "表妹"]
    ];
    const couples = [["视角父亲", "母亲"], ["大姨配偶", "大姨"]];
    data.relations = families.flatMap(([parent, ...children]) => children.map(id => relativeEdge(parent, id, "child")));
    data.relations.push(...couples.map(([a, b]) => relativeEdge(a, b, "partner")));
    const women = new Set(["祖母", "母亲", "大姨", "小姨", "姑婆", "表妹"]);
    data.people = [...new Set([...families, ...couples].flat())].map(id => ({ id, name: id, gender: women.has(id) ? "female" : "male", note: "" }));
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

test("parents widen only as needed between the paternal and maternal sibling households", () => {
    const data = emptyFamily();
    const groups = [
        ["祖父", "视角父亲", "父方手足"], ["外祖父", "母亲", "大姨"],
        ["视角父亲", "视角人物", "小妹"], ["母亲", "视角人物", "小妹"],
        ["父方手足", "堂哥", "堂姐"], ["大姨", "表姐", "表哥"]
    ];
    const women = new Set(["母亲", "大姨", "小妹", "堂姐", "表姐"]);
    data.people = [...new Set(groups.flat())].map(id => ({ id, name: id, gender: women.has(id) ? "female" : "male", note: "" }));
    data.relations = groups.flatMap(([parent, ...children]) => children.map(id => relativeEdge(parent, id, "child")));
    data.relations.push(relativeEdge("视角父亲", "母亲", "partner"));
    const family = graph(validate(data));
    for (const steps of [2, 3]) {
        const { rows, focusRow, slots } = family.layoutTree("视角人物", steps);
        const distance = (a, b) => slots.get(b) - slots.get(a);
        assert.deepEqual(rows[focusRow - 1], ["父方手足", "视角父亲", "母亲", "大姨"]);
        assert.ok(Math.abs(distance("父方手足", "视角父亲") - 2) < 0.0001);
        assert.ok(Math.abs(distance("母亲", "大姨") - 2) < 0.0001);
        // At three steps another pair of children is visible on each side.
        // They require one extra card and gutter across the central marriage.
        assert.ok(Math.abs(distance("视角父亲", "母亲") - (steps === 3 ? 4 : 2)) < 0.0001);
        assert.ok(Math.abs(slots.get("视角父亲") + slots.get("母亲") - slots.get("视角人物") - slots.get("小妹")) < 0.0001);
        for (const row of rows) {
            for (let i = 1; i < row.length; i++) assert.ok(distance(row[i - 1], row[i]) >= 2 - 0.0001);
        }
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
    const women = new Set(["grandma", "gSister", "oldest", "auntByMarriage", "mother"]);
    const ids = [...Object.keys(ranks), "auntByMarriage", "father", "mother", "child", "gpParent", "gmParent"];
    const people = ids.map(id => ({ id, name: id, gender: women.has(id) ? "female" : "male",
        birthOrder: ranks[id], note: "" }));
    const relations = [
        ...["gSister", "grandpa", "gBrother"].map(id => relativeEdge("gpParent", id, "child")),
        ...["youngest", "grandma", "oldest"].map(id => relativeEdge("gmParent", id, "child")),
        relativeEdge("gBrother", "auntByMarriage", "partner"), relativeEdge("grandpa", "grandma", "partner"),
        ...["grandpa", "grandma"].map(id => relativeEdge(id, "father", "child")),
        relativeEdge("father", "mother", "partner"), ...["father", "mother"].map(id => relativeEdge(id, "child", "child"))
    ];
    for (const edges of [relations, relations.slice().reverse()]) {
        const family = graph(validate({ ...emptyFamily(), people, relations: edges }));
        for (const focus of ["grandpa", "grandma", "father", "child"]) {
            const { rows } = family.layoutTree(focus);
            assert.deepEqual(rows.find(row => row.includes("grandpa")),
                ["gBrother", "auntByMarriage", "gSister", "grandpa", "grandma", "oldest", "youngest"]);
        }
    }
});
