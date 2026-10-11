const { test } = require("node:test");
const assert = require("node:assert/strict");

const kinds = { overview: "基础综述", topic: "深入专题", practice: "实现练习" };

test("topic groups preserve editorial order across article kinds; other categories retain kind grouping", async () => {
    const { noteGroups } = await import("../../scripts/lib/note-groups.mjs");
    const notes = [{ slug: "intro", kind: "overview" }, { slug: "detail", kind: "topic" }];
    assert.deepEqual(noteGroups({ notes }, kinds).map(group => group.notes.map(note => note.slug)), [["intro"], ["detail"]]);
    const grouped = noteGroups({ notes, groups: [{ title: "同一主题", notes: ["detail", "intro"] }] }, kinds);
    assert.equal(grouped[0].title, "同一主题");
    assert.deepEqual(grouped[0].notes.map(note => note.slug), ["detail", "intro"]);
});

test("topic grouping rejects omissions, duplicates and references to other categories", async () => {
    const { noteGroups } = await import("../../scripts/lib/note-groups.mjs");
    const category = { id: "example", notes: [{ slug: "one" }, { slug: "two" }] };
    for (const slugs of [["one"], ["one", "one"], ["one", "elsewhere"]]) {
        assert.throws(() => noteGroups({ ...category, groups: [{ title: "主题", notes: slugs }] }, kinds));
    }
    assert.throws(() => noteGroups({ ...category, groups: [{ title: "空组", notes: [] }] }, kinds));
});
