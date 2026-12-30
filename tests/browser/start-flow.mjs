import assert from "node:assert/strict";
import { evaluate, waitFor } from "./helpers/harness.mjs";
import { captureDownload } from "./helpers/probes.mjs";

async function checkShortcutGrid(client, columns, size) {
    const grid = await evaluate(client, `(() => {
        const rects = selector => Array.from(document.querySelectorAll(selector), el => el.getBoundingClientRect());
        const tiles = rects("#shortcuts .tile");
        const icons = rects("#shortcuts .icon");
        const buttons = rects(".edit-site");
        return {
            firstRow: icons.filter(icon => icon.top === icons[0].top).length,
            fullSize: icons.every(icon => icon.width === ${size} && icon.height === ${size}),
            aligned: icons.every((icon, i) => Math.abs(icon.left - icons[i % ${columns}].left) < 1),
            beside: buttons.length === icons.length - 1 && buttons.every((button, i) =>
                button.width >= 24 && button.height >= 24 &&
                button.left >= icons[i].right - 1 && button.right <= tiles[i].right + 1 &&
                Math.abs(button.top - icons[i].top) < 1),
            fits: document.documentElement.scrollWidth <= innerWidth
        };
    })()`);
    assert.deepEqual(grid, { firstRow: columns, fullSize: true, aligned: true, beside: true, fits: true });
}

async function dragItem(client, from, to, touch = false, selector = ".site-link .icon") {
    const points = await evaluate(client, `Array.from(document.querySelectorAll(${JSON.stringify(selector)}), el => {
        const rect = el.getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })`);
    if (touch) {
        await client.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
        try {
            for (const [type, touchPoints] of [
                ["touchStart", [points[from]]], ["touchMove", [points[to]]], ["touchEnd", []]
            ]) {
                await client.send("Input.dispatchTouchEvent", { type, touchPoints });
            }
        } finally {
            await client.send("Emulation.setTouchEmulationEnabled", { enabled: false });
        }
    } else {
        for (const [type, point] of [
            ["mousePressed", points[from]], ["mouseMoved", points[to]], ["mouseReleased", points[to]]
        ]) {
            await client.send("Input.dispatchMouseEvent", {
                type, ...point, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1
            });
        }
    }
}

async function importConfig(text) {
    const input = document.querySelector("#backup-file");
    const files = new DataTransfer();
    files.items.add(new File([text], "settings.json", { type: "application/json" }));
    input.files = files.files;
    await input.onchange();
    return document.querySelector("#status").textContent;
}

async function checkEnginePicker(client, js) {
    const names = () => js("Array.from(document.querySelectorAll('.choose-engine span'), el => el.textContent)");
    const current = () => js("document.querySelector('#engine-name').textContent");
    const waitForList = () => waitFor(client, "document.querySelector('#engine-menu:popover-open')", "Engine list did not open");
    await js("document.querySelector('#clear').click(); document.querySelector('#edit-engine').click()");
    await waitForList();
    assert.deepEqual(await names(), ["Google", "必应", "百度", "测试"]);
    assert.equal(await js("document.querySelector('.engine-row:last-child kbd').textContent"), "ex");
    await dragItem(client, 3, 0, false, ".grip");
    assert.deepEqual(await names(), ["测试", "Google", "必应", "百度"]);
    assert.equal(await current(), "Google");
    await dragItem(client, 2, 1, true, ".grip");
    assert.deepEqual(await names(), ["测试", "必应", "Google", "百度"]);
    await js(`
        document.querySelector("#add-engine").click();
        document.querySelector("#name").value = "Bing";
        document.querySelector("#pattern").value = "cn.bing.com/search?form=QBLH&q=%s";
        document.querySelector("#save-editor").click();
    `);
    assert.match(await js("document.querySelector('#error').textContent"), /必应/);
    await js(`
        document.querySelector("#name").value = "我的搜索";
        document.querySelector("#pattern").value = "find.example/search?q=%s";
        document.querySelector("#alias").value = "EX";
        document.querySelector("#save-editor").click();
    `);
    assert.match(await js("document.querySelector('#error').textContent"), /快捷指令/);
    await js(`
        document.querySelector("#alias").value = "";
        document.querySelector("#save-editor").click();
    `);
    await waitForList();
    assert.equal(await current(), "我的搜索");
    await js(`
        document.querySelector(".engine-row:last-child .modify-engine").click();
        document.querySelector("#name").value = "文献";
        document.querySelector("#save-editor").click();
    `);
    await waitForList();
    assert.equal(await current(), "文献");
    await js(`
        document.querySelectorAll(".modify-engine")[1].click();
        document.querySelector("#name").value = "Bing";
        document.querySelector("#alias").value = "BI";
        document.querySelector("#save-editor").click();
    `);
    await waitForList();
    assert.equal(await current(), "文献");
    assert.deepEqual(await names(), ["测试", "Bing", "Google", "百度", "文献"]);
    await js(`(() => {
        const old = window.confirm;
        window.confirm = () => true;
        document.querySelectorAll(".remove-engine")[3].click();
        window.confirm = old;
        document.querySelector(".choose-engine").click();
    })()`);
    assert.equal(await current(), "测试");
    assert.equal(await js("!!document.querySelector('#engine-menu:popover-open')"), false);
    await js(`
        document.querySelector("#query").value = "bi hello";
        document.querySelector("#query").dispatchEvent(new Event("input"));
        document.querySelector("#search").requestSubmit();
    `);
    assert.equal(await js("window.opened[0]"), "https://www.bing.com/search?q=hello");
    await js("document.querySelector('#clear').click()");
    assert.deepEqual(await js("JSON.parse(localStorage.getItem('starki.start.v1')).engines.map(item => item.name)"),
        ["测试", "Bing", "Google", "文献"]);
}

async function resize(client, width, height, columns) {
    const mobile = width <= 620;
    await client.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    const mode = mobile ? "手机布局" : "电脑布局";
    await waitFor(client, `document.querySelector('#layout-mode').textContent.includes('${mode}')`, "Layout did not switch");
    if (columns) {
        await waitFor(client, `document.querySelector('#shortcuts').style.getPropertyValue('--count') === '${columns}'`,
            "Grid did not settle at " + width + "px");
    }
}

async function setNumber(js, id, value) {
    return js(`(() => {
        const input = document.getElementById(${JSON.stringify(id)});
        input.focus();
        input.value = ${JSON.stringify(value)};
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.blur();
        return input.valueAsNumber;
    })()`);
}

async function checkSettings(client, js, names) {
    const saved = () => js("JSON.parse(localStorage.getItem('starki.start.v1'))");
    const click = selector => js(`document.querySelector('${selector}').click()`);
    const restore = text => js(`(${importConfig})(${JSON.stringify(text)})`);
    const download = () => js(`(${captureDownload})('#export')`);
    const visibleFields = () => js(`Array.from(document.querySelectorAll('#layout input'))
        .filter(input => input.type !== "checkbox" && input.getClientRects().length)
        .map(input => [input.name, input.valueAsNumber])`);
    const original = await saved();
    await click("#settings");
    await click("#extension-help");
    assert.equal(await js(`(() => {
        const manager = document.querySelector("#manager");
        const guide = document.querySelector("#extension-guide").getBoundingClientRect();
        return !!manager.querySelector("a[download][href$='.zip']") && manager.scrollWidth <= manager.clientWidth &&
            guide.height > 0 && guide.bottom <= manager.querySelector(".actions").getBoundingClientRect().top;
    })()`), true);
    await click("#manager .close");
    assert.equal(await js("document.querySelector('dialog[open]')"), null);
    await click("#settings");
    assert.equal(await js("document.querySelector('#extension-guide').hidden"), true);
    assert.deepEqual(await visibleFields(), [["mobileSize", 50], ["mobileColumns", 3], ["mobileLabelSize", 13]]);
    await setNumber(js, "icon-size", 44);
    await setNumber(js, "label-size", 15);

    // Changing screen size switches controls without discarding the other layout's draft.
    await resize(client, 1024, 768);
    const desktopDefaults = [["width", 690], ["size", 50], ["columns", 8], ["labelSize", 14]];
    assert.deepEqual(await visibleFields(), desktopDefaults);
    const positions = () => js("['column-count', 'label-size', 'save-settings'].map(id => document.getElementById(id).getBoundingClientRect().top)");
    const before = await positions();
    for (const [id, value, expected] of [
        ["column-count", "", 8], ["column-count", 0, 1], ["column-count", 99, 8],
        ["label-size", 1, 10], ["label-size", 99, 20], ["label-size", 15.6, 16]
    ]) {
        assert.equal(await setNumber(js, id, value), expected);
        assert.deepEqual(await positions(), before, "Clamping a value moved other fields");
    }
    await click("#reset-layout");
    assert.deepEqual(await visibleFields(), desktopDefaults);
    await setNumber(js, "icon-size", 56);
    await setNumber(js, "label-size", 18);
    assert.equal(await js("document.querySelector('.site-link .icon').offsetWidth"), 56);

    await resize(client, 320, 650, 4);
    assert.deepEqual(await visibleFields(), [["mobileSize", 44], ["mobileColumns", 4], ["mobileLabelSize", 15]]);
    assert.equal(await js("getComputedStyle(document.querySelector('.site-link .caption')).fontSize"), "15px");
    await setNumber(js, "column-count", 2);
    await js(`document.querySelector("#query").value = "don't export"`);
    await click("[name=showNames]");
    await click("[name=showTitle]");
    assert.equal(await js("document.querySelector('h1').hidden"), true);
    assert.deepEqual(await saved(), original);
    assert.deepEqual(JSON.parse((await download()).text).layout, original.layout);
    await click("#preview");
    assert.equal(await js("document.querySelector('#layout').getClientRects().length"), 0);
    await click("#preview");
    await click("#save-settings");

    const afterSave = await saved();
    await click("#settings");
    const backup = await download();
    assert.match(backup.name, /^起始页-\d{4}-\d{2}-\d{2}\.json$/);
    assert.ok(!backup.text.includes("don't export"));
    const data = JSON.parse(backup.text);
    assert.deepEqual(data.layout, { ...original.layout, mobileColumns: 2, size: 56, mobileSize: 44,
        labelSize: 18, mobileLabelSize: 15, showNames: false, showTitle: false });
    assert.deepEqual(data.engines.map(item => item.alias), ["ex", "bi", "", ""]);

    // An unchanged import should close without a save prompt.
    await restore(backup.text);
    await click("#manager .close");
    assert.equal(await js("document.querySelector('dialog[open]')"), null);
    await click("#settings");

    // Exercise each dismissal path once, including continuing an unsaved edit.
    await click("#reset-layout");
    await click("#cancel-settings");
    assert.equal(await js("document.querySelector('h1').hidden && !document.querySelector('dialog[open]')"), true);
    await click("#settings");
    await click("#reset-layout");
    await click("#manager .close");
    assert.equal(await js("document.querySelector('#confirm-settings').open"), true);
    await click("#confirm-settings .close");
    assert.equal(await js("document.querySelector('#manager').open && !document.querySelector('h1').hidden"), true);
    for (const type of ["keyDown", "keyUp"]) {
        await client.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    }
    await waitFor(client, "document.querySelector('#confirm-settings').open", "Unsaved settings prompt missing");
    await click("#discard-settings");
    assert.deepEqual(await saved(), afterSave);

    await click("#settings");
    assert.match(await restore("{"), /导入失败/);
    data.sites.reverse();
    data.sites[0].address = "https://preview-only.example/";
    data.engine = data.engines.find(item => item.name === "Google");
    data.layout.showTitle = true;
    assert.match(await restore(JSON.stringify(data)), /预览/);
    assert.deepEqual(await names(), ["无图", "测试"]);
    assert.equal(await js("document.querySelector('#engine-name').textContent"), "Google");
    assert.deepEqual(await saved(), afterSave);
    await click("#manager .close");
    await click("#discard-settings");
    assert.equal(await js("document.querySelector('#engine-name').textContent"), "测试");
    assert.deepEqual(await names(), ["测试", "无图"]);

    await click("#settings");
    await click("#reset-layout");
    await click("#manager .close");
    await click("#confirm-save");
    const reset = await saved();
    assert.deepEqual(reset.layout, { ...original.layout, size: 56, labelSize: 18 });
    await click("#settings");
    assert.match(await restore(backup.text), /预览/);
    assert.deepEqual(await saved(), reset);
    assert.equal(await js("document.querySelector('h1').hidden && document.querySelector('#shortcuts').classList.contains('icons-only')"), true);
    await click("#save-settings");
    assert.deepEqual(await saved(), afterSave);
}

async function checkShortcutEditor(client, js) {
    const tilePositions = () => js("Array.from(document.querySelectorAll('.tile'), tile => [tile.offsetLeft, tile.offsetTop])");
    const openShortcutEditor = async i => {
        const before = await tilePositions();
        await js(`document.querySelectorAll('.edit-site')[${i}].click()`);
        await js("Promise.all(document.querySelector('#site-editor').getAnimations().map(animation => animation.finished)).then(() => true)");
        assert.deepEqual(await tilePositions(), before, "Opening the editor moved the shortcuts");
        return js(`(() => {
            const editor = document.querySelector("#site-editor");
            const panel = editor.getBoundingClientRect();
            const pencil = document.querySelector(".edit-site[aria-expanded=true]").getBoundingClientRect();
            const arrow = getComputedStyle(editor, "::before");
            const tip = panel.left + editor.clientLeft + parseFloat(arrow.left) + parseFloat(arrow.width) / 2 + parseFloat(arrow.borderLeftWidth);
            return {
                fits: panel.left >= 0 && panel.right <= document.documentElement.clientWidth &&
                    panel.top >= 0 && panel.bottom <= innerHeight && editor.scrollWidth <= editor.clientWidth,
                anchored: Math.abs(tip - pencil.left - pencil.width / 2) < 1 && Math.abs(panel.top - pencil.bottom - 8) < 1,
                floating: !document.querySelector("dialog[open]") &&
                    editor.contains(document.elementFromPoint(panel.left + 60, panel.top + 90)),
                shift: pencil.left - panel.left
            };
        })()`);
    };
    for (const i of [0, 7]) {
        const panel = await openShortcutEditor(i);
        assert.ok(panel.fits && panel.anchored && panel.floating);
        assert.ok(Math.abs(panel.shift) < 1, "The form should start at the pencil's left edge even beyond the grid");
    }
    await js("document.querySelectorAll('.edit-site')[7].click()");
    assert.equal(await js("document.querySelector('#site-editor').hidden"), true);
    await resize(client, 375, 740, 4);
    const mobilePositions = await tilePositions();
    const firstPanel = await openShortcutEditor(0);
    const lastPanel = await openShortcutEditor(3);
    assert.ok(firstPanel.fits && firstPanel.anchored && Math.abs(firstPanel.shift) < 5);
    assert.ok(lastPanel.fits && lastPanel.anchored && lastPanel.shift > 0, "The form should shift left at the viewport edge");
    await js("document.querySelector('#add').click()");
    assert.deepEqual(await tilePositions(), mobilePositions);
    const mobilePanel = await js(`(() => {
        const panel = document.querySelector("#site-editor").getBoundingClientRect();
        const add = document.querySelector("#add").getBoundingClientRect();
        return { visible: panel.top > 0 && add.bottom <= innerHeight, above: panel.bottom < add.top, scrollY };
    })()`);
    assert.deepEqual(mobilePanel, { visible: true, above: true, scrollY: 0 });
    await js("document.querySelector('#cancel-site').click()");
    await resize(client, 1440, 1000);
}

async function checkResponsiveGrid(client, js) {
    const click = id => js(`document.getElementById('${id}').click()`);
    const checkRange = async (max, value) => {
        const fields = await js(`[document.querySelector('#column-hint').textContent,
            document.querySelector('#column-count').max, document.querySelector('#column-count').valueAsNumber]`);
        assert.deepEqual(fields, [`1–${max} 个`, String(max), value]);
    };
    await click("settings");
    assert.equal(await setNumber(js, "column-count", 10), 4);
    await setNumber(js, "icon-size", 64);
    await checkRange(3, 3);
    await click("save-settings");
    await checkShortcutGrid(client, 3, 64);

    // A wider window raises the limit without restoring rejected input.
    await resize(client, 615, 720);
    await click("settings");
    await checkRange(5, 3);
    await click("cancel-settings");
    await resize(client, 1200, 800);
    await click("settings");
    await checkRange(8, 8);
    await setNumber(js, "icon-size", 36);
    await checkRange(10, 8);
    assert.equal(await setNumber(js, "column-count", 17), 10);
    await checkShortcutGrid(client, 10, 36);
    await setNumber(js, "icon-size", 50);
    await checkRange(8, 8);
    await setNumber(js, "bar-width", 960);
    await checkRange(12, 8);
    await setNumber(js, "column-count", 12);
    await checkShortcutGrid(client, 12, 50);
    await resize(client, 800, 720, 9);
    await checkRange(9, 9);
    await resize(client, 1200, 800, 12);
    await setNumber(js, "bar-width", 480);
    await checkRange(6, 6);
    await setNumber(js, "icon-size", 64);
    await checkRange(4, 4);
    await click("save-settings");
    assert.equal(await js("JSON.parse(localStorage.getItem('starki.start.v1')).layout.columns"), 4);
    await checkShortcutGrid(client, 4, 64);
}

export async function runStartPage(client, visit) {
    // Exercise image decoding, fallback paths and failure without contacting external sites.
    const requests = [];
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="15"/></svg>';
    client.on("Fetch.requestPaused", async ({ request, requestId }) => {
        const { hostname, pathname } = new URL(request.url);
        requests.push({ url: request.url, referrer: request.headers.Referer });
        const ok = !hostname.endsWith(".example") || hostname === "first.example" ||
            (hostname === "second.example" && pathname === "/favicon.svg");
        await client.send("Fetch.fulfillRequest", {
            requestId, responseCode: 200,
            responseHeaders: [{ name: "Content-Type", value: ok ? "image/svg+xml" : "text/plain" }],
            body: Buffer.from(ok ? svg : "no icon").toString("base64")
        });
    });
    await client.send("Fetch.enable", { patterns: [{ urlPattern: "https://*/*", resourceType: "Image" }] });
    const js = expression => evaluate(client, expression);
    const names = () => js("Array.from(document.querySelectorAll('.site-link .caption'), el => el.textContent)");
    const add = (address, name) => js(`(() => {
        document.querySelector('#add').click();
        document.querySelector('#address').value = ${JSON.stringify(address)};
        document.querySelector('#site-name').value = ${JSON.stringify(name)};
        document.querySelector('#site-editor').requestSubmit();
    })()`);
    try {
        await visit("/index.html", "document.querySelector('.home-shell')");
        await js("document.querySelector('#about .start-link').click()");
        await waitFor(client, "document.querySelector('#engine-name')?.textContent === 'Google'", "Start link failed");
        const presets = await names();
        assert.equal(presets.length, 11);
        await waitFor(client, "document.querySelectorAll('#shortcuts img').length === 11", "Preset icons did not load");
        await checkShortcutGrid(client, 8, 50);
        await checkShortcutEditor(client, js);
        // Simulate an existing profile that deliberately has no sites.
        await js(`
            const empty = StartCore.initialSettings();
            empty.sites = [];
            empty.engines.length = 3;
            localStorage.setItem("starki.start.v1", JSON.stringify(empty));
            window.beforeStartReload = true;
        `);
        await client.send("Page.reload");
        await waitFor(client, "!window.beforeStartReload && document.querySelector('#engine-name')?.textContent === 'Google'",
            "Saved profile did not reload");
        assert.deepEqual(await names(), []);
        await add("first.example/page?x=1", "测试");
        await add("second.example", "备选");
        await add("missing.example", "无图");
        await js("document.querySelector('#edit-engine').click()");
        assert.equal(await js("document.querySelectorAll('.choose-engine').length"), 3);
        await js(`
            document.querySelector("#add-engine").click();
            document.querySelector("#name").value = "测试";
            document.querySelector("#pattern").value = "first.example/search?q=%s";
            document.querySelector("#alias").value = "ex";
            document.querySelector("#save-editor").click();
        `);
        await waitFor(client, "document.querySelector('#engine-menu:popover-open')", "Added engine did not appear");
        await js("document.querySelector('.choose-engine').click()");
        await waitFor(client, "document.querySelectorAll('#shortcuts img').length === 2", "Icon fallback failed");
        await waitFor(client, "performance.getEntriesByName('https://missing.example/favicon.png').length > 0",
            "Missing icon did not reach the last fallback");
        assert.equal(await js("document.querySelectorAll('.site-link .icon')[2].textContent"), "无");
        assert.ok(requests.some(({ url }) => url === "https://first.example/favicon.ico"));
        assert.ok(requests.some(({ url }) => url === "https://second.example/favicon.svg"));
        assert.ok(requests.every(({ url, referrer }) => !referrer && !url.includes("?")));
        assert.equal(await js("document.querySelector('#shortcuts a').href"), "https://first.example/page?x=1");
        await js(`
            window.open = (...args) => { window.opened = args; };
            document.querySelector("#query").value = "ex C++ & 你好";
            document.querySelector("#query").dispatchEvent(new Event("input"));
            document.querySelector("#search").requestSubmit();
        `);
        assert.deepEqual(await js("window.opened"), [
            "https://first.example/search?q=" + encodeURIComponent("C++ & 你好"), "_blank", "noopener,noreferrer"
        ]);
        assert.equal(await js("new URL(document.querySelectorAll('#shortcuts a')[1].href).searchParams.get('q')"),
            "site:second.example C++ & 你好");
        await checkEnginePicker(client, js);
        await dragItem(client, 0, 1);
        assert.deepEqual(await names(), ["备选", "测试", "无图"]);
        await js("document.querySelector('.edit-site').click()");
        assert.deepEqual(await js(`Array.from(document.querySelectorAll("#site-editor:not([hidden]) input"))
            .filter(input => input.getClientRects().length).map(input => [input.id, input.value])`),
            [["site-name", "备选"], ["address", "https://second.example/"]]);
        assert.equal(await js("document.activeElement.id"), "site-name");
        await js(`
            document.querySelector("#site-name").value = "已改名";
            document.querySelector("#address").value = "second.example/new";
            document.querySelector("#site-editor").requestSubmit();
            window.beforeStartReload = true;
        `);
        assert.equal(requests.filter(({ url }) => url === "https://missing.example/favicon.ico").length, 1);
        await client.send("Page.reload");
        await waitFor(client, "!window.beforeStartReload && document.querySelector('#engine-name')?.textContent === '测试'", "Search settings did not persist");
        assert.deepEqual(await names(), ["已改名", "测试", "无图"]);
        assert.equal(await js("document.querySelector('#shortcuts a').href"), "https://second.example/new");
        await js(`
            document.querySelector("#shortcuts a").dispatchEvent(new MouseEvent("contextmenu"));
            window.confirm = () => false;
            document.querySelector("#remove").click();
        `);
        assert.equal(await js("!document.querySelector('#site-editor').hidden && !document.querySelector('#remove').hidden"), true);
        assert.deepEqual(await names(), ["已改名", "测试", "无图"]);
        await js("window.confirm = () => true; document.querySelector('#remove').click()");
        assert.equal(await js("document.querySelector('#site-editor').hidden"), true);
        assert.deepEqual(await names(), ["测试", "无图"]);
        await resize(client, 320, 650, 3);
        await dragItem(client, 0, 1, true);
        assert.deepEqual(await names(), ["无图", "测试"]);
        await js("document.querySelector('.edit-site').click(); document.querySelector('#site-name').value = '未保存'");
        await js("document.querySelector('#cancel-site').click()");
        assert.deepEqual(await names(), ["无图", "测试"]);
        await js("document.querySelector('.site-link').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', altKey: true, bubbles: true}))");
        assert.deepEqual(await names(), ["测试", "无图"]);
        await add("javascript:alert(1)", "无效");
        assert.equal(await js("document.querySelector('#remove').hidden"), true);
        assert.equal(await js('!document.querySelector("#site-editor").hidden && !!document.querySelector("#site-error").textContent'), true);
        assert.equal(await js("document.querySelector('#site-editor').scrollWidth <= document.querySelector('#site-editor').clientWidth"), true);
        await js("document.querySelector('#cancel-site').click()");
        await js("document.querySelector('h1 a').click()");
        await waitFor(client, "location.pathname === '/index.html' && document.querySelector('.home-shell')", "Home link failed");
        await visit("/start/", "document.querySelector('#engine-name')?.textContent === '测试'");
        assert.deepEqual(await names(), ["测试", "无图"]);
        await waitFor(client, "document.querySelector('#shortcuts img') && performance.getEntriesByName('https://missing.example/favicon.png').length > 0",
            "Direct start page did not finish loading icons");
        await checkSettings(client, js, names);
        assert.ok(!requests.some(({ url }) => url.startsWith("https://preview-only.example/")));
        await js(`
            document.querySelector("#add").click();
            document.querySelector("#add-presets").click();
        `);
        assert.deepEqual(await names(), ["测试", "无图", ...presets]);
        assert.equal(await js("JSON.parse(localStorage.getItem('starki.start.v1')).engines.length"), 4);
        await js("document.querySelector('#add').click()");
        assert.equal(await js("document.querySelector('#add-presets').hidden"), true);
        await js("document.querySelector('#cancel-site').click()");
        await waitFor(client, "document.querySelectorAll('#shortcuts img').length === 12",
            "Restored icons did not load");
        await checkResponsiveGrid(client, js);
    } finally {
        await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
        await client.send("Fetch.disable");
    }
}
