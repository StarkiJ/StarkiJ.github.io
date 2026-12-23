const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createDocument } = require("../helpers/dom.js");
const TextDiffCore = require("../../tools/text-diff/core.js");

function loadDiff() {
    const document = createDocument();
    const element = id => document.getElementById(id);
    element("oldText").value = "before\nsame";
    element("newText").value = "after\nsame";
    const navigator = {};
    const context = vm.createContext({ document, navigator, Event, window: { TextDiffCore, setTimeout, clearTimeout } });
    for (const file of ["shared/result-panel.js", "text-diff/script.js"]) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, "../../tools", file), "utf8"), context);
    }
    return { element, navigator, dispatch: (id, type) => element(id).dispatchEvent(new Event(type)) };
}

for (const failure of ["unavailable", "rejected"]) {
    test(`text-diff: ${failure} clipboard preserves output and permits retry`, async () => {
        const { element, navigator, dispatch } = loadDiff();
        await dispatch("diffForm", "submit");
        const ids = ["diffOutput", "diffStats", "oldHighlightLayer", "newHighlightLayer", "oldTextStats", "newTextStats"];
        const before = ids.map(id => [...element(id).children]);
        if (failure === "rejected") navigator.clipboard = { writeText: async () => { throw new Error("Denied"); } };
        await dispatch("copyButton", "click");
        assert.match(element("resultCopy").textContent, /手动选中/);
        ids.forEach((id, i) => assert.deepEqual(element(id).children, before[i]));
        let copied;
        navigator.clipboard = { writeText: async value => { copied = value; } };
        await dispatch("copyButton", "click");
        assert.equal(copied, "-before\n+after\n same");
        assert.equal(element("copyButton").textContent, "已复制");
        assert.equal(element("resultPanel").classList.has("is-error"), false);
        assert.doesNotMatch(element("resultCopy").textContent, /失败|手动/);
    });
}

test("text-diff: invalid input clears the previous result", async () => {
    const { element, dispatch } = loadDiff();
    await dispatch("diffForm", "submit");
    element("oldText").value = element("newText").value = "";
    await dispatch("diffForm", "submit");
    assert.equal(element("diffOutput").children.length, 0);
    assert.equal(element("diffStats").children.length, 0);
    await dispatch("copyButton", "click");
    assert.match(element("resultCopy").textContent, /请先生成/);
});
