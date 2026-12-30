import assert from "node:assert/strict";
import { evaluate, startSiteBrowser, waitFor } from "./helpers/harness.mjs";
import { captureDownload } from "./helpers/probes.mjs";
import { runNodeWars } from "./node-wars-flow.mjs";
import { runStartPage } from "./start-flow.mjs";
import { checkStartExtension } from "./start-extension.mjs";

const browser = await startSiteBrowser("/index.html");
const { client, pageUrl, runtimeErrors } = browser;

async function visit(path, ready) {
    await client.send("Page.navigate", { url: new URL(path, pageUrl).href });
    await waitFor(client, ready, `${path} did not become ready`);
}

try {
    // Headless Edge can leave the test tab in the background and skip focus events.
    await client.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await visit("/index.html", "document.querySelector('.home-shell') && document.readyState === 'complete'");
    assert.equal(await evaluate(client, `document.querySelector('#notes, .site-nav a[href*="notes"]') === null`), true);
    assert.equal(await evaluate(client, `Array.from(document.scripts).some(script => script.src.includes("StarkiJ.notes"))`), false);

    const nodeWarsLink = `#games a[href="./games/node-wars/index.html"]`;
    assert.equal(await evaluate(client, `document.querySelector('${nodeWarsLink} h3')?.textContent`), "节点战争");
    await evaluate(client, `document.querySelector('${nodeWarsLink}').click()`);
    await runNodeWars(client);
    await evaluate(client, "toMenu.click(); document.querySelector('#mainMenu a').click()");
    await waitFor(client, `location.hash === '#games' && document.querySelector('${nodeWarsLink}')`, "Did not return to the games section");

    await visit("/tools/text-diff/index.html", "typeof window.TextDiffCore === 'object'");
    const readStats = side => evaluate(client, `Array.from(document.querySelectorAll('#${side}TextStats dd'), e => Number(e.textContent))`);
    const emptyStats = [0, 0, 0, 0, 0];
    await evaluate(client, String.raw`
        document.querySelector('#oldText').value = '你好👩‍💻 A1\n\n23';
        document.querySelector('#oldText').dispatchEvent(new Event('input'));
    `);
    await new Promise(resolve => setTimeout(resolve, 450));
    assert.deepEqual(await readStats("old"), [4, 10, 7, 3, 2]);
    assert.deepEqual(await readStats("new"), emptyStats);
    assert.equal(await evaluate(client, "document.querySelector('#resultPanel').hidden"), true);
    await evaluate(client, "document.querySelector('#swapButton').click()");
    assert.deepEqual(await readStats("old"), emptyStats);
    assert.deepEqual(await readStats("new"), [4, 10, 7, 3, 2]);
    await evaluate(client, "document.querySelector('#diffForm').requestSubmit()");
    assert.equal(await evaluate(client, "document.querySelectorAll('.diff-add').length"), 3);
    await evaluate(client, String.raw`
        document.querySelector('#oldText').value = '你好世界\nunchanged';
        document.querySelector('#oldText').dispatchEvent(new Event('input'));
        document.querySelector('#newText').value = '你好朋友\nunchanged';
        document.querySelector('#newText').dispatchEvent(new Event('input'));
    `);
    await waitFor(client, "document.querySelectorAll('.diff-inline-change').length > 0", "Live diff did not render");
    assert.equal(await evaluate(client, "getComputedStyle(document.querySelector('.diff-add')).backgroundColor"), "rgb(233, 247, 239)");
    assert.equal(await evaluate(client, "getComputedStyle(document.querySelector('.line-editor')).display"), "grid");
    assert.deepEqual(await readStats("old"), [5, 14, 13, 2, 1]);
    await evaluate(client, `
        document.querySelector('#newText').value = '大'.repeat(12001);
        document.querySelector('#newText').dispatchEvent(new Event('input'));
    `);
    assert.deepEqual(await readStats("new"), [12001, 12001, 12001, 1, 1]);
    assert.equal(await evaluate(client, "document.querySelector('#resultPanel').hidden"), true);
    await evaluate(client, `
        document.querySelector('#newText').value = '改';
        document.querySelector('#newText').dispatchEvent(new Event('input'));
        document.querySelector('#clearButton').click();
    `);
    await new Promise(resolve => setTimeout(resolve, 450));
    assert.equal(await evaluate(client, "document.querySelector('#resultPanel').hidden"), true);
    assert.deepEqual(await readStats("old"), emptyStats);
    assert.deepEqual(await readStats("new"), emptyStats);
    assert.equal(await evaluate(client, "document.activeElement.id"), "oldText");

    await visit("/tools/family-atlas/", "document.querySelector('#count')?.textContent === '0 人'");
    await evaluate(client, `
        for (const name of ["甲", "乙"]) {
            document.getElementById("add-person").click();
            document.getElementById("person-name").value = name;
            document.getElementById("person-form").requestSubmit();
        }
        const range = document.getElementById("tree-range");
        range.value = "0";
        range.dispatchEvent(new Event("input"));
        const search = document.getElementById("search");
        search.value = "甲";
        search.dispatchEvent(new Event("input"));
        document.getElementById("show-query").click();
        for (const [id, name] of [["origin", "甲"], ["destination", "乙"]]) {
            document.getElementById(id).focus();
            Array.from(document.getElementById(id + "-list").children).find(item => item.textContent === name).click();
        }
        window.beforeAtlasReload = true;
    `);
    await client.send("Page.reload");
    await waitFor(client, "!window.beforeAtlasReload && document.querySelector('#count')?.textContent === '2 人'", "Family atlas did not reload");
    assert.deepEqual(await evaluate(client, `[
        document.getElementById("show-query").getAttribute("aria-pressed"),
        ...["origin", "destination", "viewpoint", "tree-range", "search"].map(id => document.getElementById(id).value),
        document.querySelectorAll("#roster button").length
    ]`), ["true", "甲", "乙", "乙", "0", "甲", 1]);

    const backup = await evaluate(client, `(${captureDownload})('#export')`);
    assert.match(backup.name, /^亲属关系簿-\d{4}-\d{2}-\d{2}\.json$/);
    assert.equal(backup.attached, false);
    assert.deepEqual(JSON.parse(backup.text).people.map(person => person.name), ["甲", "乙"]);

    await visit("/games/gobang/index.html", "typeof window.GobangAI === 'object' && document.querySelector('#gameStatus').textContent.length > 0");
    for (const difficulty of ["normal", "medium", "hard"]) {
        await evaluate(client, `
            var select = document.querySelector('#difficulty');
            select.value = ${JSON.stringify(difficulty)};
            select.dispatchEvent(new Event('change'));
            document.querySelector('#c1').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
        `);
        await waitFor(client, "moveCount === 2 && isHumanTurn", `${difficulty} AI did not complete its turn`);
        assert.equal(await evaluate(client, "board[7][7]"), 1);
    }
    await evaluate(client, `
        var color = document.querySelector('#pieceColor');
        color.value = 'white';
        color.dispatchEvent(new Event('change'));
    `);
    await waitFor(client, "moveCount === 1 && isHumanTurn", "Computer did not start when the human chose white");

    await visit("/tools/random-number/index.html", "typeof window.ToolRandom === 'object'");
    await evaluate(client, `
        document.querySelector('#minValue').value = '1';
        document.querySelector('#maxValue').value = '10';
        document.querySelector('#count').value = '10';
        document.querySelector('#allowDuplicates').value = 'false';
        document.querySelector('#randomNumberForm').dispatchEvent(new Event('submit', { cancelable: true }));
    `);
    assert.deepEqual(await evaluate(client, "Array.from(document.querySelectorAll('#randomNumberContainer .chip'), e => Number(e.textContent)).sort((a,b) => a-b)"),
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    assert.deepEqual(await evaluate(client, `(() => {
        const submit = count => {
            document.querySelector("#count").value = count;
            document.querySelector("#randomNumberForm").requestSubmit();
            return [document.querySelector("#resultPanel").classList.contains("is-error"),
                document.querySelectorAll("#randomNumberContainer .chip").length];
        };
        return [submit(11), submit(1)];
    })()`), [[true, 0], [false, 1]]);

    await visit("/tools/random-groups/index.html", "typeof window.ToolRandom === 'object'");
    await evaluate(client, String.raw`
        document.querySelector('#names').value = '甲\n乙\n丙\n丁\n戊';
        document.querySelector('#numGroups').value = '2';
        document.querySelector('#groupForm').dispatchEvent(new Event('submit', { cancelable: true }));
    `);
    assert.deepEqual(await evaluate(client, "Array.from(document.querySelectorAll('.group-list'), e => e.children.length)"), [3, 2]);
    assert.equal(await evaluate(client, "new Set(Array.from(document.querySelectorAll('.group-list li'), e => e.textContent)).size"), 5);

    for (const name of ["snake", "tetris"]) {
        await visit(`/games/${name}/index.html`, `document.querySelector('#${name}Board') && typeof game === 'object'`);
        const state = () => evaluate(client, "[game.state, document.querySelector('#boardMessage').hidden]");
        assert.deepEqual(await state(), ["idle", false]);
        const [x, y] = await evaluate(client, `(() => {
            const { left, top } = document.querySelector('.board-stage').getBoundingClientRect();
            return [left + 60, top + 60];
        })()`);
        const mouse = (type, dx = 0, dy = 0) => client.send("Input.dispatchMouseEvent",
            { type, x: x + dx, y: y + dy, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
        await mouse("mousePressed");
        await mouse("mouseReleased");
        assert.deepEqual(await state(), ["playing", true]);
        await evaluate(client, "document.querySelector('#pauseButton').click()");
        assert.deepEqual(await state(), ["paused", false]);
        await mouse("mousePressed");
        await mouse("mouseMoved", 0, 45);
        await mouse("mouseReleased", 0, 45);
        assert.deepEqual(await state(), ["playing", true]);
        assert.equal(await evaluate(client, name === "snake" ?
            "pendingDirection === DIRECTIONS.down" : "score > 0"), true);
        await evaluate(client, `document.addEventListener("pointerdown", event => {
            window.lastPointerId = event.pointerId;
        }, { once: true })`);
        await mouse("mousePressed");
        await evaluate(client, `
            document.querySelector(".board-stage").dispatchEvent(new PointerEvent("pointercancel", { pointerId: window.lastPointerId }));
        `);
        assert.equal(await evaluate(client, "!!document.querySelector('.is-gesturing')"), false);
        await mouse("mouseReleased");
        await evaluate(client, `
            Object.defineProperty(document, "hidden", { value: true, configurable: true });
            document.dispatchEvent(new Event("visibilitychange"));
            delete document.hidden;
        `);
        assert.deepEqual(await state(), ["paused", false]);
        await evaluate(client, "document.querySelector('#startButton').click()");
        assert.deepEqual(await state(), ["playing", true]);
        assert.equal(await evaluate(client, "score"), 0);
    }

    await runStartPage(client, visit);
    assert.deepEqual(runtimeErrors, []);
} finally {
    await browser.close();
}

await checkStartExtension();
console.log("Site browser smoke tests passed");
