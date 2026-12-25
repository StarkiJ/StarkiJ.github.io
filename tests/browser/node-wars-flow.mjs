import assert from "node:assert/strict";
import { delay } from "./helpers/harness.mjs";
import { dense, gameControls, manualFrames } from "./helpers/node-wars.mjs";
import { runRelease } from "./node-wars-release.mjs";

export async function runNodeWars(client) {
    const controls = gameControls(client);
    const { read, wait, initial, restart, center, dispatchMouse, mouse, touch, touchDialog, metrics, key } = controls;
    const paceLabel = "document.querySelector('#aiPace span').textContent";
    async function checkForces(count) {
        const rows = await read(`(() => {
            const panel = document.querySelector('#forces');
            const pace = panel.querySelector('#aiPace').getBoundingClientRect();
            const headings = [...panel.querySelectorAll('.sides h2')];
            return headings.map((heading, i) => {
                const row = heading.getBoundingClientRect();
                const cells = [...panel.querySelectorAll('.score')].map(col =>
                    col.querySelectorAll('[data-stat]')[i].getBoundingClientRect());
                return [heading.textContent, pace.bottom <= row.top, cells.every((cell, j) =>
                    cell.left >= (cells[j - 1] ?? row).right && cell.top < row.bottom && cell.bottom > row.top)];
            });
        })()`);
        assert.deepEqual(rows, ["我方", "橙方", "紫方", "红方"].slice(0, count).map(name => [name, true, true]));
    }
    async function advanceUntil(condition) {
        const reached = await read(`(() => {
            for (let ms = 0; ms < 10000; ms += 100) {
                frameBy(100);
                if (${condition}) return true;
            }
            return false;
        })()`);
        assert.ok(reached, "Node Wars replay did not reach " + condition);
    }
    const paceValues = "Array.from(document.querySelectorAll('#paceDialog output'), el => el.value)";
    await wait("!!document.querySelector('#startGame')?.onclick");
    await read("startGame.click(); playMap.click()");
    await wait(initial);
    assert.equal(await read(paceLabel), "普通");
    await checkForces(2);

    // Only one mode stays selected across node selection, cancellation and pause.
    const supplyReady = "document.querySelector('#supply:enabled[aria-pressed=false]')";
    const supplyArmed = "document.querySelector('#supply:enabled[aria-pressed=true]') && !document.querySelector('#ratios [aria-pressed=true]')";
    const selectSupply = () => read("document.querySelector('#supply').click()");
    await wait(supplyReady);
    await selectSupply();
    await wait(supplyArmed + " && !document.querySelector('.selected, .target')");
    assert.match(await read("document.querySelector('#hint').textContent"), /持续派兵.*请选择起点/);
    await selectSupply();
    await wait(supplyArmed);
    await mouse("G");
    await wait(supplyArmed + " && !document.querySelector('.selected')");
    await mouse("A");
    await wait(supplyArmed + " && document.querySelector('[data-node=A].selected') && document.querySelectorAll('.target').length === 2");
    await mouse("D");
    assert.equal(await read("document.querySelector('#hint').textContent"), "只能派往直接相连的节点");
    await key("Escape");
    await wait(supplyArmed + " && !document.querySelector('.selected, .army, .supply-line')");
    await read("document.querySelector('#pause').click()");
    assert.ok(await read("document.querySelector('#supply:disabled[aria-pressed=true]')"));
    await read("document.querySelector('#resume').click()");
    await wait(supplyArmed);
    await key("2");
    await wait(supplyReady + " && " + initial);

    // Start from a continuous order. Keep the mode through three links, including
    // a neutral target becoming hostile and an enemy target becoming friendly.
    await read(`(${manualFrames})(false)`);
    await mouse("A");
    await key("5");
    await wait(supplyArmed + " && document.querySelector('[data-node=A].selected')");
    await mouse("B");
    await advanceUntil("document.querySelector('.supply-line[data-from=A][data-to=B]:not(.attacking)')");
    assert.equal(await read("document.querySelectorAll('.army').length"), 0);
    await advanceUntil("document.querySelector('.army.blue')?.textContent === '30'");
    await advanceUntil("document.querySelector('[data-node=B].blue')");
    await mouse("B", "D");
    await advanceUntil(supplyArmed + " && document.querySelectorAll('.supply-line').length === 2");
    const lineColor = "getComputedStyle(document.querySelector('.supply-line[data-from=B] line')).stroke";
    const neutralColor = await read(lineColor);
    await read("game.nodes.D.owner = game.nodes.E.owner = 'orange'");
    await advanceUntil("document.querySelector('[data-node=D].orange') && document.querySelector('.supply-line.attacking[data-from=B]')");
    assert.notEqual(await read(lineColor), neutralColor);
    await advanceUntil("document.querySelector('[data-node=D].blue') && !document.querySelector('.supply-line.attacking')");
    assert.equal(await read(lineColor), neutralColor);
    await mouse("D", "E");
    await advanceUntil(supplyArmed + " && document.querySelectorAll('.supply-line').length === 3 && document.querySelector('.attacking[data-to=E]')");
    await mouse("D");
    await wait("!document.querySelector('#stopSupply').hidden");
    assert.match(await read("document.querySelector('#hint').textContent"), /D → E 持续派兵中/);
    await key("4");
    await wait(supplyReady + " && document.querySelector('[data-node=D].selected')");
    await read("frameBy(100)"); // Finish the six-tick interval after setting D → E.
    await mouse("C");
    await advanceUntil("document.querySelector('.army.blue[aria-label*=\"D 前往 C\"]')");
    assert.equal(await read("document.querySelectorAll('.supply-line').length"), 3);
    await key("5");
    // A single tap, even one followed by a pause, leaves the chain intact.
    await mouse("B");
    await read("pause.click(); resume.click()");
    await mouse("B");
    assert.match(await read("hint.textContent"), /B → D 持续派兵中，双击 B 停止/);
    await mouse("B");
    await read("frameBy(100)");
    assert.deepEqual(await read("[...document.querySelectorAll('.supply-line')].map(line => line.dataset.from)"), ["A", "D"]);
    await restart();
    await wait(supplyReady + " && document.querySelector('[data-ratio=\"100\"][aria-pressed=true]')");
    await key("2");
    await wait(initial);
    await read("window.finishSimulation()");

    await mouse("A");
    assert.deepEqual(await read("Array.from(document.querySelectorAll('#ratios small'), el => el.textContent)"),
        ["7兵", "15兵", "22兵", "30兵"]);
    await key("3");
    assert.equal(await read("document.querySelector('#preview').textContent"), "A · 派出 22 兵");
    await key("2");
    assert.deepEqual(await read(`[document.querySelector('#preview').textContent,
        ...Array.from(document.querySelectorAll('.target'), e => e.dataset.node)]`), ["A · 派出 15 兵", "B", "C"]);
    await mouse("D");
    assert.equal(await read("document.querySelector('#hint').textContent"), "只能派往直接相连的节点");
    assert.equal(await read("document.querySelector('.selected').dataset.node"), "A");
    await mouse("B");
    await wait("document.querySelector('.army.blue')?.textContent === '15'");

    // Real backgrounding requires disabling the site's focus-event workaround.
    await read("document.querySelector('#speed').click()");
    await client.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    const { targetId } = await client.send("Target.createTarget", { url: "about:blank" });
    try {
        await wait("document.hidden && document.querySelector('#phase').textContent === '已暂停'");
        const snapshot = `[document.querySelector('#timer').textContent,
            document.querySelector('#board').innerHTML, document.querySelector('#forces').innerHTML]`;
        const paused = await read(snapshot);
        await delay(2200);
        await client.send("Page.bringToFront");
        await wait("!document.hidden");
        assert.deepEqual(await read(snapshot), paused);
        assert.equal(await read("document.querySelector('#speed').textContent"), "2×");
        await read("document.querySelector('#resume').click()");
        await read("document.querySelector('#speed').click()");
        await wait("document.querySelector('[data-node=B].blue')");
    } finally {
        await client.send("Target.closeTarget", { targetId });
        await client.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    }

    await read("document.querySelector('#aiPace').click()");
    await wait("document.querySelector('#paceDialog').open && document.querySelector('#phase').textContent === '已暂停'");
    assert.deepEqual(await read(paceValues), ["0.2 秒", "0 秒", "1 秒"]);
    const first = await center("#firstDelay");
    const interval = await center("#aiInterval");
    interval.x += await read("document.querySelector('#aiInterval').getBoundingClientRect().width * 0.095");
    for (const point of [first, interval]) {
        await dispatchMouse("mousePressed", point);
        await dispatchMouse("mouseReleased", point);
    }
    assert.deepEqual(await read(paceValues), ["0.2 秒", "2.5 秒", "3 秒"]);
    await read("document.querySelector('#paceDialog .primary').click()");
    await wait("document.querySelector('#phase').textContent === '对战中'");
    assert.equal(await read(paceLabel), "普通");
    await read("document.querySelector('#pause').click()");
    await wait("document.querySelector('#phase').textContent === '已暂停'");
    await read("document.querySelector('#aiPace').click(); document.querySelector('#paceDialog [data-pace=hard]').click()");
    assert.deepEqual(await read(paceValues), ["0.2 秒", "2.5 秒", "3 秒"]);
    await read("resetPace.click()");
    assert.deepEqual(await read(paceValues), ["0.2 秒", "0 秒", "1 秒"]);
    await read("document.querySelector('#paceDialog [value=cancel]').click()");
    await wait("!document.querySelector('dialog[open]') && document.querySelector('#phase').textContent === '已暂停'");
    assert.equal(await read(paceLabel), "普通");
    await restart();
    await wait(initial);
    await metrics(390, 844);
    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    try {
        await wait("document.querySelector('#board').viewBox.baseVal.height === 646");
        await checkForces(2);
        await touchDialog("#aiPace", "#paceDialog");
        await touch("#paceDialog [data-pace=hard]");
        await wait("document.querySelector('#paceDialog [data-pace=hard]').getAttribute('aria-pressed') === 'true'");
        await touch("#firstDelay + button");
        await wait("firstDelay.value === '2.6'");
        await touch("button:has(+ #aiInterval)");
        await wait("aiInterval.value === '2.9'");
        assert.deepEqual(await read(paceValues), ["0.2 秒", "2.6 秒", "2.9 秒"]);
        await read("for (const input of [firstDelay, aiInterval]) { input.value = 1; input.dispatchEvent(new Event('input')); }");
        await touch("#paceDialog .primary");
        await wait(initial);
        assert.equal(await read(paceLabel), "困难");
        await touch("#ratios button:first-child");
        await wait("document.querySelector('#ratios button:first-child').getAttribute('aria-pressed') === 'true'");
        await touch("[data-node=A]", false, 9);
        await wait("document.querySelector('#preview').textContent === 'A · 派出 7 兵'");
        await touch("[data-node=C]", true);
        await wait("!document.querySelector('.selected, .army')");
        await touch("[data-node=A]");
        await touch("[data-node=C]");
        await wait("document.querySelector('.army.blue')?.textContent === '7'");
        assert.equal(await read("document.querySelector('[data-node=A] .troops').textContent"), "23");
        await wait("document.querySelector('[data-node=C].blue')");
        await touch("#supply");
        await wait(supplyArmed + " && !document.querySelector('.selected')");
        await touch("[data-node=A]");
        await touch("[data-node=C]");
        await wait("document.querySelector('.supply-line[data-from=A][data-to=C]')");
        await wait("document.querySelector('.army.blue') && document.querySelector('[data-node=A] .troops').textContent === '1'");
        await touch("[data-node=A]");
        await touch("#ratios button:first-child");
        await wait(supplyReady + " && document.querySelector('#ratios [data-ratio=\"25\"]:enabled[aria-pressed=true]')");
        assert.equal(await read("document.querySelectorAll('.supply-line.blue').length"), 1);
        await touch("#stopSupply");
        await wait("!document.querySelector('.supply-line.blue')");
        assert.ok(await read("!!document.querySelector('.army.blue')"));
        await restart();
        await wait("document.querySelector('#phase').textContent === '待出兵' && document.querySelector('#ratios button:first-child[aria-pressed=true]')");
        await key("2");
        await wait(initial);
        assert.equal(await read(paceLabel), "困难");
    } finally {
        await client.send("Emulation.setTouchEmulationEnabled", { enabled: false });
        await metrics(1440, 1000);
    }

    await controls.changeSides(3);
    await checkForces(3);
    await read("aiPace.click(); document.querySelector('#paceDialog [data-pace=normal]').click(); aiInterval.value = 2; paceDialog.querySelector('.primary').click()");
    await wait(paceLabel + " === '普通' && document.querySelector('#phase').textContent === '待出兵'");
    await mouse("A", "B");
    await wait("document.querySelector('.army.purple')");
    await controls.changeSides(4);
    await metrics(320, 640);
    await wait("board.viewBox.baseVal.height === 646");
    await checkForces(4);
    await read("document.body.style.fontFamily = 'monospace'");
    try { assert.ok(await read("document.documentElement.scrollWidth <= innerWidth && restart.getBoundingClientRect().bottom <= innerHeight")); }
    finally { await read("document.body.style.removeProperty('font-family')"); }
    await metrics(1440, 1000);
    await controls.changeSides(2);
    await wait(initial);
    await checkForces(2);
    await runMapPicker(controls);
    await runRelease(controls);
}

async function runMapPicker({ client, read, wait, mouse, touch, touchDialog, metrics, restart, initial }) {
    const click = selector => read(`document.querySelector('${selector}').click()`);
    const board = `[document.querySelector('#board').getAttribute('aria-label'),
        ...Array.from(document.querySelectorAll('.point'), p => [p.dataset.node, p.getAttribute('transform'),
            p.getAttribute('aria-label')]),
        ...Array.from(document.querySelectorAll('.route'), r => [r.getAttribute('transform'),
            r.querySelector('line').getAttribute('x2')])]`;
    const ready = `!document.querySelector('dialog[open], .army, .supply-line, .selected') &&
        document.querySelector('#phase').textContent === '待出兵' &&
        document.querySelector('#timer').textContent === '00:00' &&
        document.querySelector('#ratios [aria-pressed=true]').textContent === '50%'`;
    // Preset topology is covered by the map unit tests. Exercise the picker and bookmark here.
    await click("#chooseMap");
    await click("#randomMode");
    const input = (id, value) => read(`(() => {
        const element = document.getElementById('${id}');
        element.value = '${value}';
        element.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await input("mapSeed", -1);
    assert.ok(await read("document.querySelector('#playMap').disabled"));
    await input("mapSeed", 42);
    await input("nodeCount", 50);
    await input("randomSides", 4);
    await input("density", "dense");
    assert.equal(await read("document.querySelectorAll('#randomPreview circle').length"), 50);
    await click("#playMap");
    await wait(ready + ` && location.hash === '${dense}'`);
    assert.deepEqual(await read(`[document.querySelectorAll('.route').length,
        ...Array.from(document.querySelectorAll('.point:not(.neutral)'), p => p.dataset.node)]`),
        [95, "D", "T", "AR", "AX"]);
    const randomBoard = await read(board);
    await mouse("D", "B");
    await wait("document.querySelector('.army.blue')");
    await click("#chooseMap");
    await click("#rollSeed");
    await click("#mapDialog [value=cancel]");
    await wait("document.querySelector('#phase').textContent === '对战中'");
    assert.equal(await read("location.hash"), dense);
    await restart();
    assert.deepEqual(await read(board), randomBoard);
    await read("window.beforeMapReload = true");
    await client.send("Page.reload");
    await wait("!window.beforeMapReload && document.querySelector('#mapDialog')?.open");
    await click("#playMap");
    await wait(ready + " && document.querySelectorAll('.point').length === 50");
    assert.deepEqual(await read(board), randomBoard);

    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    try {
        await metrics(390, 844);
        await wait("board.viewBox.baseVal.height === 790");
        await touch("[data-node=D]");
        await touch("[data-node=B]");
        await wait("document.querySelector('.army.blue')?.textContent === '15'");
        await touchDialog("#chooseMap", "#mapDialog");
        await touch("#presetMode");
        await wait("!document.querySelector('#mapList').hidden");
        await touch("[data-map=ring]");
        await touch("#playMap");
        await wait(ready + " && document.querySelectorAll('.point').length === 18 && !location.hash");
    } finally {
        await client.send("Emulation.setTouchEmulationEnabled", { enabled: false });
        await metrics(1440, 1000);
    }

    // Limit the actual generator's area for one preview. The running map must survive failure.
    await click("#chooseMap");
    await read(`(() => {
        const { generator } = NodeWars;
        const original = generator.generate;
        generator.generate = (...args) => original(...args, { width: 1, height: 1 });
        try { document.querySelector('#randomMode').click(); }
        finally { generator.generate = original; }
    })()`);
    assert.match(await read("document.querySelector('#mapError').textContent"), /种子 42 尝试 8 次/);
    assert.equal(await read("document.querySelector('#mapSeed').value"), "42");
    assert.ok(await read("document.querySelector('#playMap').disabled && document.querySelectorAll('.point').length === 18"));
    await click("#fallback");
    await click("#playMap");
    await wait(ready + " && document.querySelectorAll('.point').length === 36 && document.querySelectorAll('.sides h2').length === 4");

    await read(`location.hash = '${dense.replace("version=1", "version=2")}'`);
    await wait("document.querySelector('#mapDialog').open && document.querySelector('#playMap').disabled");
    assert.match(await read("document.querySelector('#mapError').textContent"), /版本/);
    await click("#mapDialog [value=cancel]");
    await wait(ready + " && !location.hash && document.querySelectorAll('.point').length === 36");

    // In this layout a road used to clip the edge of an unrelated hit area.
    await read("location.hash = '#version=1&seed=1&nodeCount=13&sideCount=4&density=dense'");
    await wait("mapDialog.open");
    await click("#playMap");
    await wait(ready + " && document.querySelectorAll('.point').length === 13");
    assert.ok(await read(`Array.from(document.querySelectorAll('.road')).every(line => {
        const inverse = line.getScreenCTM().inverse();
        return Array.from(document.querySelectorAll('.hit')).every(circle => {
            const center = new DOMPoint().matrixTransform(circle.getScreenCTM()).matrixTransform(inverse);
            return center.x < .01 || center.x > line.x2.baseVal.value - .01 || Math.abs(center.y) > circle.r.baseVal.value;
        });
    })`));
    await click("#chooseMap");
    await click("#presetMode");
    await click("[data-map=first-encounter]");
    await click("#playMap");
    await wait(initial);
}
