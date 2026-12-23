const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { createDocument } = require("../helpers/dom.js");

function board(storageKey, localStorage) {
    const document = createDocument();
    document.addEventListener = () => {};
    const source = fs.readFileSync(require.resolve("../../games/shared/board.js"), "utf8");
    const create = vm.runInNewContext(source + "\ncreateBoardGame", { document, localStorage });
    return { game: create({ storageKey }), best: document.getElementById("bestScore") };
}

test("canvas games keep independent records and never lower a saved score", () => {
    const records = new Map([["snake", "12"]]);
    const storage = { getItem: key => records.get(key), setItem: (key, value) => records.set(key, value) };
    const snake = board("snake", storage);
    const blocks = board("tetris", storage);
    assert.equal(snake.best.textContent, 12);
    assert.equal(blocks.best.textContent, 0);
    snake.game.record(4);
    blocks.game.record(26);
    assert.deepEqual([...records], [["snake", "12"], ["tetris", "26"]]);
});

test("blocked storage leaves the session record usable", () => {
    const blocked = () => { throw new Error("blocked"); };
    const { game, best } = board("local", { getItem: blocked, setItem: blocked });
    game.record(5);
    game.record(3);
    assert.equal(best.textContent, 5);
});
