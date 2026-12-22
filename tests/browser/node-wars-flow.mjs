import assert from "node:assert/strict";
import { delay, evaluate, waitFor } from "./helpers/harness.mjs";
import libraries from "../helpers/node-wars-libraries.js";

export async function runNodeWars(client) {
    const read = expression => evaluate(client, expression);
    const wait = condition => waitFor(client, condition, "Node Wars timed out: " + condition);
    const initial = `document.querySelector('#phase').textContent === '待出兵' &&
        document.querySelector('#timer').textContent === '00:00' &&
        document.querySelectorAll('.point.neutral').length === 5 &&
        document.querySelector('[data-node=A].blue .troops')?.textContent === '30' &&
        document.querySelector('[data-node=G].orange .troops')?.textContent === '30' &&
        document.querySelector('#ratios [aria-pressed=true]').textContent === '50%' &&
        !document.querySelector('.army, .supply-line, .point.selected, dialog[open]')`;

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

    async function key(key) {
        await client.send("Input.dispatchKeyEvent", { type: "keyDown", key });
        await client.send("Input.dispatchKeyEvent", { type: "keyUp", key });
    }

    const paceLabel = "document.querySelector('#aiPace span').textContent";
    const paceValues = "Array.from(document.querySelectorAll('#paceDialog output'), el => el.value)";
    await wait(initial);
    assert.equal(await read(paceLabel), "普通");
    assert.deepEqual(await read(`(${libraries.probe})(d3, graphlib)`), libraries.expected);
    assert.deepEqual(await read(`[document.querySelectorAll('.route').length,
        NodeWars.maps.build(graphlib).distance('G', 'A')]`), [10, 216]);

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
        await read("document.querySelector('#resume').click()");
        await delay(150);
        assert.equal(await read("document.querySelector('#timer').textContent"), "00:00");
        assert.equal(await read("document.querySelector('.army.blue')?.textContent"), "15");
        await wait("document.querySelector('.army.orange')?.textContent === '15'");
        assert.equal(await read("document.querySelector('#timer').textContent"), "00:01");
        await wait("document.querySelector('#timer').textContent === '00:02'");
        assert.deepEqual(await read(`[document.querySelector('[data-node=A] .troops').textContent,
            document.querySelector('[data-node=B].blue .troops').textContent,
            document.querySelector('[data-node=G] .troops').textContent,
            document.querySelectorAll('.army.orange').length]`), ["17", "15", "17", 1]);
    } finally {
        await client.send("Target.closeTarget", { targetId });
        await client.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    }

    await read("document.querySelector('#aiPace').click()");
    await wait("document.querySelector('#paceDialog').open && document.querySelector('#phase').textContent === '已暂停'");
    assert.deepEqual(await read(paceValues), ["1 秒", "2 秒"]);
    const frozen = await read("document.querySelector('#board').innerHTML");
    const first = await center("#firstDelay");
    const interval = await center("#aiInterval");
    interval.x -= await read("document.querySelector('#aiInterval').getBoundingClientRect().width * 0.26");
    for (const point of [first, interval]) {
        await dispatchMouse("mousePressed", point);
        await dispatchMouse("mouseReleased", point);
    }
    assert.deepEqual(await read(paceValues), ["8 秒", "3 秒"]);
    await delay(1100);
    assert.equal(await read("document.querySelector('#board').innerHTML"), frozen);
    await read("document.querySelector('#paceDialog .primary').click()");
    await wait("document.querySelector('#phase').textContent === '对战中'");
    assert.equal(await read(paceLabel), "自定义");
    await wait("document.querySelector('[data-node=E].orange') && document.querySelector('.army.orange')");
    assert.equal(await read("document.querySelector('#timer').textContent"), "00:05");

    await read("document.querySelector('#pause').click()");
    await wait("document.querySelector('#phase').textContent === '已暂停'");
    await read("document.querySelector('#aiPace').click(); document.querySelector('[data-pace=normal]').click()");
    assert.deepEqual(await read(paceValues), ["1 秒", "2 秒"]);
    await read("document.querySelector('#paceDialog [value=cancel]').click()");
    await wait("!document.querySelector('dialog[open]') && document.querySelector('#phase').textContent === '已暂停'");
    assert.equal(await read(paceLabel), "自定义");
    await read("document.querySelector('#restart').click(); document.querySelector('#confirmRestart .primary').click()");
    await wait(initial);
    await client.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    try {
        await wait("document.querySelector('#board').viewBox.baseVal.height === 646");
        assert.equal(await read("document.documentElement.scrollWidth <= innerWidth"), true);
        assert.equal(await read("document.querySelector('#restart').getBoundingClientRect().bottom <= innerHeight"), true);
        await touch("#aiPace");
        await wait("document.querySelector('#paceDialog').open");
        assert.deepEqual(await read(paceValues), ["8 秒", "3 秒"]);
        await touch("[data-pace=easy]");
        await wait("document.querySelector('[data-pace=easy]').getAttribute('aria-pressed') === 'true'");
        assert.deepEqual(await read(paceValues), ["3 秒", "4 秒"]);
        await touch("[data-pace=hard]");
        await wait("document.querySelector('[data-pace=hard]').getAttribute('aria-pressed') === 'true'");
        assert.deepEqual(await read(paceValues), ["1 秒", "1 秒"]);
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
        await touch("[data-node=A]");
        await touch("#supply");
        await wait("document.querySelector('#supply[aria-pressed=true]')");
        assert.deepEqual(await read("Array.from(document.querySelectorAll('.target'), el => el.dataset.node)"), ["C"]);
        await touch("[data-node=B]");
        await wait("document.querySelector('#hint').textContent === '只能输送到相邻的己方节点'");
        await touch("[data-node=C]");
        await wait("document.querySelector('.supply-line[data-from=A][data-to=C]')");
        await touch("[data-node=C]");
        await touch("#supply");
        await touch("[data-node=A]");
        await wait("document.querySelector('#hint').textContent === '补给路线会形成循环'");
        assert.equal(await read("document.querySelectorAll('.supply-line').length"), 1);
        await key("Escape");
        await wait("document.querySelector('.army.blue') && document.querySelector('[data-node=A] .troops').textContent === '1'");
        await touch("[data-node=A]");
        await touch("#stopSupply");
        await wait("!document.querySelector('.supply-line')");
        assert.ok(await read("!!document.querySelector('.army.blue')"));
        await read("document.querySelector('#restart').click(); document.querySelector('#confirmRestart .primary').click()");
        await wait(initial);
        assert.equal(await read(paceLabel), "困难");
    } finally {
        await client.send("Emulation.setTouchEmulationEnabled", { enabled: false });
        await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    }

    const changeSides = count => read(`document.querySelector('#sideCount').value = '${count}';
        document.querySelector('#sideCount').dispatchEvent(new Event('change'))`);
    await changeSides(3);
    await wait("document.querySelector('[data-node=D].purple') && document.querySelectorAll('.sides h2').length === 3");
    await read("document.querySelector('#aiPace').click(); document.querySelector('[data-pace=normal]').click(); document.querySelector('#paceDialog .primary').click()");
    await wait(paceLabel + " === '普通' && document.querySelector('#phase').textContent === '待出兵'");
    await mouse("A", "B");
    await key("4");
    await wait("document.querySelector('[data-node=B].blue') && document.querySelector('.army.purple')?.textContent === '23'");
    await mouse("B", "D");
    await wait("document.querySelector('.army.purple')?.textContent === '8' && !document.querySelector('.army.blue')");
    assert.match(await read("document.querySelector('.army.purple').getAttribute('aria-label')"), /8 兵/);
    await wait("document.querySelector('[data-node=B].purple')");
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
    await mouse("A", "C");
    await wait("document.querySelectorAll('.army:not(.blue)').length === 3");
    await wait("document.querySelector('[data-node=C].blue')");
    await mouse("A");
    await read("document.querySelector('#supply').click()");
    await mouse("C");
    await wait("document.querySelector('.supply-line[data-from=A][data-to=C]')");
    await wait("document.querySelectorAll('.army.blue').length === 2");
    await wait("document.querySelector('[data-node=A].purple') && !document.querySelector('.supply-line')");
    assert.match(await read("document.querySelector('#hint').textContent"), /补给中断.*A → C/);
    assert.ok(await read("!!document.querySelector('.army.blue')"));
    await wait("document.querySelector('.sides .rose.eliminated') && document.querySelector('.army.purple')");
    assert.equal(await read("document.querySelector('#phase').textContent"), "对战中");
    await read("document.querySelector('#restart').click(); document.querySelector('#confirmRestart .primary').click()");
    await wait(fourReady);
    for (const [width, height] of [[320, 640], [375, 667]]) {
        await client.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
        await wait("document.querySelector('#board').viewBox.baseVal.height === 646");
        assert.ok(await read(`document.documentElement.scrollWidth <= innerWidth &&
            document.querySelector('#restart').getBoundingClientRect().bottom <= innerHeight`));
    }
    await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await changeSides(2);
    await wait(initial);
}
