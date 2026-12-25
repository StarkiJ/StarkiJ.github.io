import assert from "node:assert/strict";
import { delay, evaluate, waitFor } from "./helpers/harness.mjs";
import libraries from "../helpers/node-wars-libraries.js";
import recorded from "../helpers/node-wars-replays.js";
import { manualFrames, runRelease } from "./node-wars-release.mjs";

export function gameControls(client) {
    const read = expression => evaluate(client, expression);
    const wait = condition => waitFor(client, condition, "Node Wars timed out: " + condition);
    const initial = `document.querySelector('#phase').textContent === '待出兵' &&
        document.querySelector('#timer').textContent === '00:00' &&
        document.querySelectorAll('.point.neutral').length === 5 &&
        document.querySelector('[data-node=A].blue .troops')?.textContent === '30' &&
        document.querySelector('[data-node=G].orange .troops')?.textContent === '30' &&
        document.querySelector('#ratios [aria-pressed=true]').textContent === '50%' &&
        !document.querySelector('.army, .supply-line, .point.selected, dialog[open]')`;

    const metrics = (width, height) => client.send("Emulation.setDeviceMetricsOverride", {
        width, height, deviceScaleFactor: 1, mobile: width < 1000
    });

    async function checkPhoneLayout(width, height) {
        const layout = await read(`(async () => {
            await document.fonts.ready;
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const rect = selector => document.querySelector(selector).getBoundingClientRect();
            return {
                width: innerWidth, height: innerHeight, contentWidth: document.documentElement.scrollWidth,
                restartBottom: rect('#restart').bottom, scrollY,
                sections: Object.fromEntries(['.site-header', '.game-heading', '.stats', '.map-toolbar', '#board', '.orders']
                    .map(selector => [selector, rect(selector).height]))
            };
        })()`);
        assert.ok(layout.width === width && layout.height === height &&
            layout.contentWidth <= width && layout.restartBottom <= height,
            `Node Wars layout at ${width} × ${height}: ${JSON.stringify(layout)}`);
    }

    async function center(selector) {
        return read(`(() => {
            const rect = document.querySelector('${selector}').getBoundingClientRect();
            return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        })()`);
    }

    const dispatchMouse = (type, point) => client.send("Input.dispatchMouseEvent", {
        type, ...point, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1
    });

    async function mouse(from, to) {
        const start = await center(`[data-node=${from}]`);
        const end = to ? await center(`[data-node=${to}]`) : start;
        await dispatchMouse("mousePressed", start);
        if (to) await dispatchMouse("mouseMoved", end);
        await dispatchMouse("mouseReleased", end);
    }

    async function touch(selector, cancel = false, drift = 0) {
        const point = await center(selector);
        await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
        if (drift) {
            await client.send("Input.dispatchTouchEvent", {
                type: "touchMove", touchPoints: [{ ...point, x: point.x + drift }]
            });
        }
        await client.send("Input.dispatchTouchEvent", { type: cancel ? "touchCancel" : "touchEnd", touchPoints: [] });
    }

    // A resize can update the SVG viewBox before Edge has painted the mobile controls.
    // Check the actual hit target across frames, including nested labels and icons.
    async function touchDialog(button, dialog) {
        const inspect = `(() => {
            const target = document.querySelector('${button}');
            const rect = target.getBoundingClientRect();
            const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
            const hit = document.elementFromPoint(x, y);
            return { x, y, ready: !document.hidden && !target.disabled && target.contains(hit),
                hit: hit?.closest('button')?.id || hit?.id || hit?.tagName,
                viewport: [innerWidth, innerHeight], open: document.querySelector('dialog[open]')?.id };
        })()`;
        try {
            await waitFor(client, `(async () => {
                await document.fonts.ready;
                const before = ${inspect};
                if (!before.ready) return false;
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const after = ${inspect};
                return after.ready && before.x === after.x && before.y === after.y;
            })()`, `Node Wars could not hit ${button} after resize`);
            await read(`window.dialogTap = {};
                for (const type of ['pointerdown', 'click']) {
                    document.addEventListener(type, event => {
                        window.dialogTap[type] = event.target.closest('button')?.id || event.target.tagName;
                    }, { capture: true, once: true });
                }`);
            await touch(button);
            await wait(`document.querySelector('${dialog}').open`);
            await read("delete window.dialogTap");
        } catch (error) {
            const details = await read(`({ ...${inspect}, events: window.dialogTap })`).catch(() => null);
            error.message = `Touch ${button} → ${dialog} ${JSON.stringify(details)}\n${error.message}`;
            throw error;
        }
    }

    async function key(key, shift = false) {
        const code = { Tab: 9, Enter: 13, Escape: 27, " ": 32 }[key] ?? key.charCodeAt(0);
        const event = { key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 };
        const text = key === "Enter" ? "\r" : key.length === 1 ? key : "";
        await client.send("Input.dispatchKeyEvent", { type: "keyDown", ...event, text });
        await client.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    }

    return { client, read, wait, initial, center, dispatchMouse, mouse, touch, touchDialog, metrics, checkPhoneLayout, key };
}

export async function runNodeWars(client) {
    const controls = gameControls(client);
    const { read, wait, initial, center, dispatchMouse, mouse, touch, touchDialog, metrics, key } = controls;
    const restart = () => read("document.querySelector('#restart').click(); document.querySelector('#confirmRestart .primary').click()");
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
    // Only the supply-line fixtures override the AI. The three-way battle uses live decisions.
    const simulate = (orders = null) => read(`(${manualFrames})(${JSON.stringify(orders)})`);
    const finishSimulation = () => read("window.finishSimulation()");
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
    const strategyHint = "document.querySelector('#strategyHint').textContent";
    await wait(initial);
    assert.equal(await read(paceLabel), "普通");
    await checkForces(2);
    assert.deepEqual(await read(`(${libraries.probe})(d3, graphlib)`), libraries.expected);
    assert.deepEqual(await read(`[document.querySelectorAll('.route').length,
        NodeWars.maps.build(graphlib).distance('G', 'A')]`), [10, 216]);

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
    await simulate(recorded.supply);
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
    await finishSimulation();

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

    for (let i = 0; i < 3; i++) {
        await read("document.querySelector('#restart').click()");
        await wait("document.querySelector('#confirmRestart').open");
        await read("document.querySelector('#confirmRestart .primary').click()");
        await wait(initial);
        if (i === 0) {
            const a = await center("[data-node=A]");
            const b = await center("[data-node=B]");
            // Release just outside the hit circle, inside the drag snap radius.
            const near = { x: b.x - 60, y: b.y };
            await dispatchMouse("mousePressed", a);
            await dispatchMouse("mouseMoved", { x: (a.x + b.x) / 2, y: a.y });
            await wait("document.querySelector('.aim.visible:not(.snapped)')");
            await dispatchMouse("mouseMoved", near);
            await wait("document.querySelector('[data-node=B].aimed') && document.querySelector('.aim.snapped')");
            await key("Escape");
            await dispatchMouse("mouseReleased", near);
            await wait(initial);
            await dispatchMouse("mousePressed", a);
            await dispatchMouse("mouseMoved", near);
            await dispatchMouse("mouseReleased", near);
            assert.match(await read("document.querySelector('#hint').textContent"), /A → B.*15 兵/);
        } else {
            await mouse("A", "B");
        }
        await wait("document.querySelector('.army.blue')?.textContent === '15'");
    }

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
        await delay(150);
        assert.equal(await read("document.querySelector('#timer').textContent"), "00:00");
        assert.equal(await read("document.querySelector('.army.blue')?.textContent"), "15");
        assert.equal(await read("document.querySelector('.army.orange')?.textContent"), "15");
        await wait("document.querySelectorAll('.army.orange').length === 2");
        assert.equal(await read("document.querySelector('#timer').textContent"), "00:01");
        await wait("document.querySelector('#timer').textContent === '00:02'");
        assert.deepEqual(await read(`[document.querySelector('[data-node=A] .troops').textContent,
            document.querySelector('[data-node=B].blue .troops').textContent,
            document.querySelector('[data-node=G] .troops').textContent,
            document.querySelector('[data-node=E]').classList.contains('orange')]`), ["17", "15", "9", true]);
    } finally {
        await client.send("Target.closeTarget", { targetId });
        await client.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    }

    await read("document.querySelector('#aiPace').click()");
    await wait("document.querySelector('#paceDialog').open && document.querySelector('#phase').textContent === '已暂停'");
    assert.deepEqual(await read("Array.from(document.querySelectorAll('[data-pace]'), el => el.dataset.pace)"),
        ["easy", "normal", "hard"]);
    const normalHint = await read(strategyHint);
    assert.match(normalHint, /救援.*集火/);
    assert.deepEqual(await read(paceValues), ["0.2 秒", "0 秒", "1 秒"]);
    const frozen = await read("document.querySelector('#board').innerHTML");
    const first = await center("#firstDelay");
    const interval = await center("#aiInterval");
    interval.x += await read("document.querySelector('#aiInterval').getBoundingClientRect().width * 0.095");
    for (const point of [first, interval]) {
        await dispatchMouse("mousePressed", point);
        await dispatchMouse("mouseReleased", point);
    }
    assert.deepEqual(await read(paceValues), ["0.2 秒", "2.5 秒", "3 秒"]);
    await delay(1100);
    assert.equal(await read("document.querySelector('#board').innerHTML"), frozen);
    await read("document.querySelector('#paceDialog .primary').click()");
    await wait("document.querySelector('#phase').textContent === '对战中'");
    assert.equal(await read(paceLabel), "普通");
    await wait("!document.querySelector('.army.orange')");
    await wait("document.querySelector('[data-node=E].orange') && document.querySelector('.army.orange')");
    assert.equal(await read("document.querySelector('#timer').textContent"), "00:05");

    await read("document.querySelector('#pause').click()");
    await wait("document.querySelector('#phase').textContent === '已暂停'");
    await read("document.querySelector('#aiPace').click(); document.querySelector('[data-pace=hard]').click()");
    assert.match(await read(strategyHint), /持续派兵/);
    assert.deepEqual(await read(paceValues), ["0.2 秒", "2.5 秒", "3 秒"]);
    await read("document.querySelector('#paceDialog [value=cancel]').click()");
    await wait("!document.querySelector('dialog[open]') && document.querySelector('#phase').textContent === '已暂停'");
    assert.equal(await read(paceLabel), "普通");
    await restart();
    await wait(initial);
    await metrics(390, 844);
    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    try {
        await wait("document.querySelector('#board').viewBox.baseVal.height === 646");
        await controls.checkPhoneLayout(390, 844);
        await checkForces(2);
        await touchDialog("#aiPace", "#paceDialog");
        assert.equal(await read(strategyHint), normalHint);
        assert.deepEqual(await read(paceValues), ["0.2 秒", "2.5 秒", "3 秒"]);
        await touch("[data-pace=easy]");
        await wait("document.querySelector('[data-pace=easy]').getAttribute('aria-pressed') === 'true'");
        assert.match(await read(strategyHint), /中立节点/);
        assert.deepEqual(await read(paceValues), ["0.2 秒", "2.5 秒", "3 秒"]);
        await touch("[data-pace=hard]");
        await wait("document.querySelector('[data-pace=hard]').getAttribute('aria-pressed') === 'true'");
        assert.match(await read(strategyHint), /持续派兵/);
        assert.deepEqual(await read(paceValues), ["0.2 秒", "2.5 秒", "3 秒"]);
        await touch("#firstDelay + button");
        await wait("firstDelay.value === '2.6'");
        await touch("button:has(+ #aiInterval)");
        await wait("aiInterval.value === '2.9'");
        assert.deepEqual(await read(paceValues), ["0.2 秒", "2.6 秒", "2.9 秒"]);
        await read("for (const input of [firstDelay, aiInterval]) { input.value = 1; input.dispatchEvent(new Event('input')); }");
        assert.deepEqual(await read(paceValues), ["0.2 秒", "1 秒", "1 秒"]);
        assert.ok(await read("!!document.querySelector('[data-pace=hard][aria-pressed=true]')"));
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
        await wait("document.querySelector('.army.orange')?.textContent === '15'");
        assert.equal(await read("document.querySelector('#timer').textContent"), "00:01");
        await wait("document.querySelectorAll('.army.orange').length === 2");
        assert.equal(await read("document.querySelector('#timer').textContent"), "00:02");
        await touch("#supply");
        await wait(supplyArmed + " && !document.querySelector('.selected')");
        await touch("[data-node=A]");
        await wait("document.querySelector('[data-node=A].selected')");
        assert.deepEqual(await read("Array.from(document.querySelectorAll('.target'), el => el.dataset.node)"), ["B", "C"]);
        await touch("[data-node=D]");
        await wait("document.querySelector('#hint').textContent === '只能派往直接相连的节点'");
        await touch("[data-node=C]");
        await wait("document.querySelector('.supply-line[data-from=A][data-to=C]')");
        await wait(supplyArmed);
        await touch("[data-node=C]");
        await touch("[data-node=A]");
        await wait("document.querySelector('#hint').textContent === '派兵路线会形成循环'");
        assert.equal(await read("document.querySelectorAll('.supply-line.blue').length"), 1);
        await key("Escape");
        await wait(supplyArmed);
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

    const changeSides = count => read(`document.querySelector('#sideCount').value = '${count}';
        document.querySelector('#sideCount').dispatchEvent(new Event('change'))`);
    await changeSides(3);
    await wait("document.querySelector('[data-node=D].purple') && document.querySelectorAll('.sides h2').length === 3");
    await checkForces(3);
    await read("aiPace.click(); document.querySelector('[data-pace=normal]').click(); aiInterval.value = 2; paceDialog.querySelector('.primary').click()");
    await wait(paceLabel + " === '普通' && document.querySelector('#phase').textContent === '待出兵'");
    await simulate();
    await mouse("A", "B");
    await key("4");
    await advanceUntil("document.querySelector('[data-node=B].blue') && document.querySelector('.army.purple')?.textContent === '23'");
    await mouse("B", "D");
    await advanceUntil("document.querySelector('.army.purple')?.textContent === '8' && !document.querySelector('.army.blue')");
    assert.match(await read("document.querySelector('.army.purple').getAttribute('aria-label')"), /8 兵/);
    await advanceUntil("document.querySelector('[data-node=B].purple')");
    await changeSides(4);
    await read("document.querySelector('#confirmRestart [value=cancel]').click()");
    await wait("document.querySelector('#sideCount').value === '3' && document.querySelector('#phase').textContent === '对战中'");
    await changeSides(4);
    await read("document.querySelector('#confirmRestart .primary').click()");
    const fourReady = `document.querySelector('#phase').textContent === '待出兵' &&
        document.querySelector('[data-node=B].purple') && document.querySelector('[data-node=F].rose') &&
        document.querySelectorAll('#forces [data-stat=troops]').length === 4 &&
        !document.querySelector('.supply-line, .army, .eliminated')`;
    await wait(fourReady);
    await checkForces(4);
    await finishSimulation();
    await simulate(recorded.four);
    await key("2");
    await mouse("A", "C");
    await advanceUntil("document.querySelectorAll('.army:not(.blue)').length === 3");
    await advanceUntil("document.querySelector('[data-node=C].blue')");
    await mouse("A");
    await selectSupply();
    await mouse("C");
    await advanceUntil("document.querySelector('.supply-line[data-from=A][data-to=C]')");
    await advanceUntil("document.querySelectorAll('.army.blue').length === 2");
    await advanceUntil("document.querySelector('[data-node=A].purple') && !document.querySelector('.supply-line')");
    assert.match(await read("document.querySelector('#hint').textContent"), /起点失守.*A → C/);
    assert.ok(await read("!!document.querySelector('.army.blue')"));
    await advanceUntil("document.querySelector('.sides .rose.eliminated') && document.querySelector('.army.purple')");
    assert.equal(await read("document.querySelector('#phase').textContent"), "对战中");
    await restart();
    await wait(fourReady);
    await finishSimulation();
    for (const [width, height] of [[320, 640], [375, 667]]) {
        await metrics(width, height);
        await wait("document.querySelector('#board').viewBox.baseVal.height === 646");
        await checkForces(4);
        await controls.checkPhoneLayout(width, height);
        if (width === 320) {
            await read("document.body.style.fontFamily = 'monospace'");
            try { await controls.checkPhoneLayout(width, height); }
            finally { await read("document.body.style.removeProperty('font-family')"); }
        }
    }
    await metrics(1440, 1000);
    await changeSides(2);
    await wait(initial);
    await checkForces(2);
    await runMapPicker(controls);
    await runRelease(controls);
}

async function runMapPicker({ client, read, wait, mouse, touch, touchDialog, metrics, checkPhoneLayout, initial }) {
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
    async function restart(snapshot) {
        await wait("document.querySelector('.army.blue')?.textContent === '15'");
        await click("#restart");
        await click("#confirmRestart .primary");
        await wait(ready);
        assert.deepEqual(await read(board), snapshot);
    }
    for (const [id, name, count, sides] of [
        ["first-encounter", "初次交锋", 7, 2], ["two-fronts", "双线战场", 12, 2],
        ["chokepoint", "咽喉要道", 17, 2], ["ring", "环形战争", 18, 3],
        ["triad", "三足鼎立", 25, 3], ["four-corners", "四方混战", 36, 4]
    ]) {
        await click("#chooseMap");
        await click(`[data-map=${id}]`);
        await click("#playMap");
        await wait(ready + ` && document.querySelector('#mapName').textContent === '${name}'`);
        assert.deepEqual(await read(`[document.querySelectorAll('.point').length,
            document.querySelectorAll('.point.neutral').length, document.querySelectorAll('#ratios button').length,
            ...Array.from(document.querySelectorAll('[data-stat=troops]'), t => Number(t.textContent))]`),
            [count, count - sides, 4, ...Array(sides).fill(30)]);
        const snapshot = await read(board);
        await mouse("A", "B");
        await restart(snapshot);
    }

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
    const hash = "#version=1&seed=42&nodeCount=50&sideCount=4&density=dense";
    await wait(ready + ` && location.hash === '${hash}'`);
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
    assert.equal(await read("location.hash"), hash);
    await restart(randomBoard);
    await read("window.beforeMapReload = true");
    await client.send("Page.reload");
    await wait("!window.beforeMapReload && document.querySelectorAll('.point').length === 50");
    assert.deepEqual(await read(board), randomBoard);

    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    try {
        for (const [width, height] of [[320, 640], [375, 667], [390, 844]]) {
            await metrics(width, height);
            await wait(`document.querySelector('#board').viewBox.baseVal.height === ${height > 760 ? 790 : 646}`);
            await checkPhoneLayout(width, height);
            const reachable = await read(`Array.from(document.querySelectorAll('.point')).every(node => {
                const r = node.querySelector('.hit').getBoundingClientRect();
                return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.point') === node;
            })`);
            assert.ok(reachable, `Dense map hit targets at ${width} × ${height}`);
        }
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

    await read(`location.hash = '${hash.replace("version=1", "version=2")}'`);
    await wait("document.querySelector('#mapDialog').open && document.querySelector('#playMap').disabled");
    assert.match(await read("document.querySelector('#mapError').textContent"), /版本/);
    await click("#mapDialog [value=cancel]");
    await wait(ready + " && !location.hash && document.querySelectorAll('.point').length === 36");

    // In this layout a road used to clip the edge of an unrelated hit area.
    await read("location.hash = '#version=1&seed=1&nodeCount=13&sideCount=4&density=dense'");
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
