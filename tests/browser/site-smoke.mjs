import assert from "node:assert/strict";
import { evaluate, startSiteBrowser, waitFor } from "./helpers/harness.mjs";

const browser = await startSiteBrowser("/index.html");
const { client, pageUrl, runtimeErrors } = browser;

async function visit(path, ready) {
    await client.send("Page.navigate", { url: new URL(path, pageUrl).href });
    await waitFor(client, ready, `${path} did not become ready`);
}

try {
    await visit("/tools/text-diff/index.html", "typeof window.TextDiffCore === 'object'");
    await evaluate(client, String.raw`
        document.querySelector('#oldText').value = '你好世界\nunchanged';
        document.querySelector('#newText').value = '你好朋友\nunchanged';
        document.querySelector('#newText').dispatchEvent(new Event('input'));
    `);
    await waitFor(client, "document.querySelectorAll('.diff-inline-change').length > 0", "Live diff did not render");
    assert.equal(await evaluate(client, "getComputedStyle(document.querySelector('.diff-add')).backgroundColor"), "rgb(233, 247, 239)");
    assert.equal(await evaluate(client, "getComputedStyle(document.querySelector('.line-editor')).display"), "grid");
    await evaluate(client, `
        document.querySelector('#oldText').dispatchEvent(new Event('input'));
        document.querySelector('#clearButton').click();
    `);
    await new Promise(resolve => setTimeout(resolve, 450));
    assert.equal(await evaluate(client, "document.querySelector('#resultPanel').hidden"), true);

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

    await visit("/tools/password-generator/index.html", "document.querySelector('#passwordOutput')?.textContent.length > 0");
    assert.equal(await evaluate(client, "document.querySelector('#passwordOutput').textContent.length"),
        await evaluate(client, "Number(document.querySelector('#passwordLength').value)"));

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

    await visit("/tools/random-groups/index.html", "typeof window.ToolRandom === 'object'");
    await evaluate(client, String.raw`
        document.querySelector('#names').value = '甲\n乙\n丙\n丁\n戊';
        document.querySelector('#numGroups').value = '2';
        document.querySelector('#groupForm').dispatchEvent(new Event('submit', { cancelable: true }));
    `);
    assert.deepEqual(await evaluate(client, "Array.from(document.querySelectorAll('.group-list'), e => e.children.length)"), [3, 2]);
    assert.equal(await evaluate(client, "new Set(Array.from(document.querySelectorAll('.group-list li'), e => e.textContent)).size"), 5);

    for (const game of ["snake", "tetris"]) {
        await visit(`/games/${game}/index.html`, "typeof gameState === 'string'");
        await evaluate(client, "document.querySelector('#startButton').click()");
        assert.equal(await evaluate(client, "gameState"), "playing");
        await evaluate(client, "document.querySelector('#pauseButton').click()");
        assert.equal(await evaluate(client, "gameState"), "paused");
    }

    await visit("/notes/index.html", "document.querySelector('.note-search')?.hidden === false");
    for (const [query, slug] of [["ART", "art-runtime"], ["JVM", "jvm-hotspot"], ["LLVM", "llvm-compiler"]]) {
        await evaluate(client, `
            document.querySelector('#note-search-input').value = ${JSON.stringify(query)};
            document.querySelector('#note-search-input').dispatchEvent(new Event('input'));
        `);
        await waitFor(client, `document.querySelector('#note-search-results a')?.getAttribute('href') === './${slug}/index.html'`, `${query} search did not lead to its article`);
        await visit(`/notes/${slug}/index.html`, "document.querySelector('#note-title') !== null");
        assert.ok((await evaluate(client, "document.querySelector('#note-title').textContent")).startsWith(query));
        assert.ok((await evaluate(client, "document.querySelectorAll('.note-toc a').length")) > 3);
        await visit("/notes/index.html", "document.querySelector('.note-search')?.hidden === false");
    }

    assert.deepEqual(runtimeErrors, []);
    console.log("Site browser smoke tests passed");
} finally {
    await browser.close();
}
