import assert from "node:assert/strict";
import core from "../../start/core.js";
import { evaluate, waitFor } from "./helpers/harness.mjs";
import { downloadJson } from "./helpers/probes.mjs";

async function checkShortcutGrid(client, size) {
    const { columns, ...checks } = await evaluate(client, `(() => {
        const rects = selector => Array.from(document.querySelectorAll(selector), el => el.getBoundingClientRect());
        const tiles = rects("#shortcuts .tile");
        const icons = rects("#shortcuts .icon");
        const buttons = rects(".edit-site");
        const columns = document.querySelector("#column-count").valueAsNumber;
        return {
            columns,
            firstRow: icons.filter(icon => icon.top === icons[0].top).length === Math.min(columns, icons.length),
            fullSize: icons.every(icon => icon.width === ${size} && icon.height === ${size}),
            aligned: icons.every((icon, i) => Math.abs(icon.left - icons[i % columns].left) < 1),
            beside: buttons.length === icons.length - 1 && buttons.every((button, i) =>
                button.width >= 24 && button.height >= 24 &&
                button.left >= icons[i].right - 1 && button.right <= tiles[i].right + 1 &&
                Math.abs(button.top - icons[i].top) < 1),
            fits: document.documentElement.scrollWidth <= innerWidth && tiles.every(tile => tile.height <= innerHeight + 1)
                && rects("#shortcuts .caption").every((label, i) => label.width <= 1 ||
                    label.left >= tiles[i].left && label.right <= tiles[i].right)
        };
    })()`);
    assert.deepEqual(checks, { firstRow: true, fullSize: true, aligned: true, beside: true, fits: true });
    return columns;
}

function centers(client, selector = ".site-link .icon") {
    return evaluate(client, `Array.from(document.querySelectorAll(${JSON.stringify(selector)}), el => {
        const rect = el.getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })`);
}

async function withTouch(client, run) {
    const touch = (type, ...touchPoints) => client.send("Input.dispatchTouchEvent", { type, touchPoints });
    async function drag(from, to, hold) {
        await touch("touchStart", from);
        if (hold) await hold();
        await touch("touchMove", to);
        await touch("touchEnd");
    }
    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    try {
        await run(drag, touch);
    } finally {
        await client.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    }
}

function mouse(client, type, point) {
    return client.send("Input.dispatchMouseEvent", {
        type, ...point, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1
    });
}

async function pressKey(client, key, windowsVirtualKeyCode) {
    for (const type of ["keyDown", "keyUp"]) {
        await client.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode });
    }
}

function settleReorder(js) {
    return js(`Promise.all(document.getAnimations().filter(a => a.id === "reorder").map(a => a.finished)).then(() => true)`);
}

async function checkShortcutPreview(client, js, names) {
    const { saved } = settingsActions(client);
    const original = await names();
    const before = await saved();
    const icons = () => centers(client, "#shortcuts .icon");
    const points = await icons();
    const target = points.findIndex(point => point.y > points[0].y);
    await mouse(client, "mousePressed", points[1]);
    await mouse(client, "mouseMoved", points[target]);
    await settleReorder(js);
    assert.deepEqual(await icons(), [points[0], points[target], ...points.slice(1, target), ...points.slice(target + 1)],
        "Only the intervening sites should shift, including across rows");
    assert.deepEqual(await saved(), before, "Preview saved a new order");

    // Reverse past the origin, then release outside without a final pointermove.
    await mouse(client, "mouseMoved", points[0]);
    await settleReorder(js);
    assert.deepEqual(await icons(), [points[1], points[0], ...points.slice(2)]);
    await mouse(client, "mouseReleased", { x: points[0].x, y: points[0].y - 100 });
    await settleReorder(js);
    assert.deepEqual(await icons(), points);
    assert.deepEqual(await names(), original);

    await client.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    try {
        await mouse(client, "mousePressed", points[0]);
        await mouse(client, "mouseMoved", points.at(-1));
        assert.deepEqual(await icons(), [points.at(-1), ...points.slice(0, -2), points.at(-1)],
            "The add button should stay still and the last site should yield immediately");
        await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
        await mouse(client, "mouseReleased", points.at(-1));
        assert.deepEqual(await names(), original);
        assert.deepEqual(await saved(), before);
    } finally {
        await client.send("Emulation.setEmulatedMedia", { features: [] });
    }
}

async function checkTouchShortcuts(client, js, names) {
    const { click } = settingsActions(client);
    const pencils = visible => waitFor(client, `[...document.querySelectorAll('.edit-site')].every(el =>
        el.checkVisibility({ opacityProperty: true }) === ${visible})`, "Unexpected pencil visibility");
    await resize(client, 320, 560);
    await withTouch(client, async (drag, touch) => {
        const before = await names();
        const points = await centers(client);
        const [first, second] = points;
        await pencils(false);

        // A swipe over a shortcut should scroll without reordering.
        await touch("touchStart", first);
        await touch("touchMove", { x: first.x, y: first.y - 60 });
        await waitFor(client, "scrollY > 0", "A swipe over an icon blocked page scrolling");
        await touch("touchCancel");
        await js("scrollTo(0, 0)");
        assert.deepEqual(await names(), before);
        await pencils(false);

        await touch("touchStart", first);
        await pencils(true);
        await touch("touchEnd");
        assert.equal(await js("document.querySelector('#site-editor').hidden"), true, "Long press opened the editor");
        assert.deepEqual(await centers(client), points, "Showing pencils moved icons");
        await touch("touchStart", first);
        await touch("touchEnd");
        await waitFor(client, "!document.querySelector('#site-editor').hidden", "Tap did not edit the shortcut");
        await js("document.querySelector('#site-name').value = '未保存'");
        await click("#cancel-site");
        assert.deepEqual(await names(), before);
        await click("main");
        await pencils(false);

        // Start dragging during the hold, then drag back without another hold.
        await drag(first, second, () => pencils(true));
        assert.deepEqual(await names(), [before[1], before[0], ...before.slice(2)]);
        await drag(second, first);
        assert.deepEqual(await names(), before);
        await click("#finish-shortcuts");
        await pencils(false);
    });
}

async function importConfig(text) {
    const input = document.querySelector("#backup-file");
    const files = new DataTransfer();
    files.items.add(new File([text], "settings.json", { type: "application/json" }));
    input.files = files.files;
    await input.onchange();
    return document.querySelector("#status").textContent;
}

async function checkSearch(client, js, loadProfile) {
    const engines = [
        { name: "Google", pattern: "www.google.com/search?q={q}" },
        { name: "必应", pattern: "www.bing.com/search?q={q}" },
        { name: "百度", pattern: "www.baidu.com/s?wd={q}" },
        { name: "测试", pattern: "first.example/search?q=%s", alias: "ex" }
    ];
    await loadProfile({ sites: [{ address: "docs.example" }], engines, engine: engines[0] },
        "document.querySelector('#shortcuts a')");
    await js(`
        window.open = (...args) => { window.opened = args; };
        document.querySelector("#query").value = "ex C++ & 你好";
        document.querySelector("#query").dispatchEvent(new Event("input"));
        document.querySelector("#search").requestSubmit();
    `);
    assert.deepEqual(await js("window.opened"), [
        "https://first.example/search?q=" + encodeURIComponent("C++ & 你好"), "_blank", "noopener,noreferrer"
    ]);
    assert.equal(await js("new URL(document.querySelector('#shortcuts a').href).searchParams.get('q')"),
        "site:docs.example C++ & 你好");
    await checkEnginePicker(client, js);
}

async function checkEnginePicker(client, js) {
    const names = () => js("Array.from(document.querySelectorAll('.choose-engine span'), el => el.textContent)");
    const current = () => js("document.querySelector('#engine-name').textContent");
    const waitForList = () => waitFor(client, "document.querySelector('#engine-menu:popover-open')", "Engine list did not open");
    await js("document.querySelector('#clear').click(); document.querySelector('#edit-engine').click()");
    await waitForList();
    assert.deepEqual(await names(), ["Google", "必应", "百度", "测试"]);
    assert.equal(await js("document.querySelector('.engine-row:last-child kbd').textContent"), "ex");
    // A short viewport forces edge scrolling while the pointer stays still.
    await js(`document.querySelector('#engine-list').style.maxHeight =
        document.querySelector('.engine-row').offsetHeight * 2.5 + "px"`);
    const points = await centers(client, ".grip");
    await js("document.querySelector('#engine-list').scrollTop = document.querySelector('#engine-list').scrollHeight");
    const last = (await centers(client, ".grip"))[3];
    const edge = { x: last.x, y: points[0].y - 10 };
    await mouse(client, "mousePressed", last);
    await mouse(client, "mouseMoved", edge);
    await waitFor(client, "document.querySelector('#engine-list').scrollTop === 0", "Engine drag did not scroll up");
    await settleReorder(js);
    assert.deepEqual(await centers(client, ".grip"), [...points.slice(1), edge]);
    await mouse(client, "mouseReleased", edge);
    await settleReorder(js);
    await js("document.querySelector('#engine-list').style.maxHeight = ''");
    assert.deepEqual(await names(), ["测试", "Google", "必应", "百度"]);
    assert.equal(await current(), "Google");
    await withTouch(client, async drag => {
        const grips = await centers(client, ".grip");
        await drag(grips[2], grips[1]);
    });
    assert.deepEqual(await names(), ["测试", "必应", "Google", "百度"]);
    await js(`
        document.querySelector("#add-engine").click();
        document.querySelector("#name").value = "我的搜索";
        document.querySelector("#pattern").value = "find.example/search?q=%s";
        document.querySelector("#alias").value = "EX";
        document.querySelector("#save-editor").click();
    `);
    assert.match(await js("document.querySelector('#editor[open] #error').textContent"), /快捷指令/);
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
    const profile = await settingsActions(client).saved();
    assert.equal(profile.engine.name, "测试");
    assert.deepEqual(profile.engines.map(item => item.name), ["测试", "Bing", "Google", "文献"]);
}

async function resize(client, width, height) {
    const mobile = width <= 620;
    await client.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    // Let the resize handler apply the layout even when the viewport stays in the same mode.
    await evaluate(client, "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
}

async function setNumber(js, id, value) {
    return js(`(() => {
        const slider = document.getElementById(${JSON.stringify(id)});
        const input = slider.parentElement.querySelector("input[type=number]");
        input.focus();
        input.value = ${JSON.stringify(value)};
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.blur();
        if (input.value !== slider.value) throw new Error("Slider and number disagree: " + slider.id);
        return input.valueAsNumber;
    })()`);
}

async function checkSearchHeight(js, expected) {
    const bar = await js(`(() => {
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        const search = rect('#search');
        const header = document.querySelector('h1').hidden ? '#settings' : 'h1';
        return {
            height: search.height,
            output: document.querySelector('#bar-height + .slider-value input').valueAsNumber,
            fits: search.top > rect(header).bottom && ['#query', '#submit', '#edit-engine'].map(rect).every(r =>
                r.top >= search.top && r.bottom <= search.bottom && r.height >= 40)
        };
    })()`);
    if (expected !== undefined) assert.equal(bar.height, expected);
    assert.equal(bar.output, bar.height);
    assert.ok(bar.fits);
    return bar.height;
}

function settingsActions(client) {
    const js = expression => evaluate(client, expression);
    return {
        click: (...selectors) => js(`${JSON.stringify(selectors)}.forEach(selector => document.querySelector(selector).click())`),
        saved: () => js("JSON.parse(localStorage.getItem(StartCore.storageKeys.settings))"),
        restore: text => js(`(${importConfig})(${JSON.stringify(text)})`),
        download: () => downloadJson(client, "起始页配置")
    };
}

async function checkSettings(client, js, names, loadProfile) {
    await resize(client, 320, 650);
    await loadProfile({});
    const { click, saved, restore, download } = settingsActions(client);
    const activeTheme = () => js("document.documentElement.dataset.theme");
    const visibleFields = () => js(`Object.fromEntries(Array.from(document.querySelectorAll('#layout input[type=range]'))
        .filter(input => input.getClientRects().length)
        .map(input => [input.name, input.valueAsNumber]))`);
    const original = await saved();
    await click("#settings", "#extension-help");
    assert.equal(await js(`(() => {
        const manager = document.querySelector("#manager");
        const guide = document.querySelector("#extension-guide").getBoundingClientRect();
        return !!manager.querySelector("a[download][href$='.zip']") && manager.scrollWidth <= manager.clientWidth &&
            guide.height > 0 && guide.bottom <= manager.querySelector(".actions").getBoundingClientRect().top;
    })()`), true);
    await click("#manager .close");
    assert.equal(await js("document.querySelector('dialog[open]')"), null);

    // Browsing a series keeps the current theme. Only selecting a card changes the draft.
    const [series, group] = Object.entries(core.themeSeries).find(([, themes]) => !Object.hasOwn(themes, original.theme));
    const choices = Object.keys(group);
    const [theme] = choices;
    const tab = `#theme-series button[value="${series}"]`;
    const card = `#themes input[value="${theme}"]`;
    await click("#settings");
    await js("document.querySelector('#themes input:checked').focus()");
    await click(tab);
    assert.equal(await activeTheme(), original.theme);
    assert.deepEqual(await js(`[...document.querySelectorAll("#themes input")]
        .filter(input => input.checkVisibility()).map(input => input.value)`), choices);
    // Tab must still enter the cards after the previously focused radio is hidden.
    await js("document.querySelector('#theme-series button:last-child').focus()");
    await pressKey(client, "Tab", 9);
    assert.ok(await js("document.activeElement.matches('#themes input') && document.activeElement.checkVisibility()"));
    await click(card);
    assert.equal(await activeTheme(), theme);
    await click("#manager .close");
    assert.equal(await js("document.querySelector('#confirm-settings').open"), true);
    await click("#discard-settings");
    assert.equal(await activeTheme(), original.theme);

    await click("#settings", tab, card);
    assert.equal(await js("document.querySelector('#extension-guide').hidden"), true);
    const center = await centers(client, "#search");
    await setNumber(js, "bar-height", 48);
    assert.deepEqual(await centers(client, "#search"), center, "Changing search height shifted the bar");
    await setNumber(js, "icon-size", 44);
    const draftColumns = await setNumber(js, "column-count", 4);
    await setNumber(js, "label-size", 15);

    // Changing screen size switches controls without discarding the other layout's draft.
    await resize(client, 1024, 768);
    const { width, height, size, columns, labelSize } = original.layout;
    const desktopDefaults = { width, height, size, columns, labelSize };
    assert.deepEqual(await visibleFields(), desktopDefaults);
    assert.equal(await setNumber(js, "column-count", ""), columns);
    assert.equal(await setNumber(js, "label-size", 15.6), 16);
    assert.equal(await setNumber(js, "bar-width", 693), 690);
    await js(`document.querySelectorAll(".slider input[type=range]").forEach(slider => {
        slider.value = slider.min;
        slider.dispatchEvent(new Event("input", { bubbles: true }));
        const number = slider.parentElement.querySelector("input[type=number]");
        if (number.value !== slider.value || number.max !== slider.max)
            throw new Error("Number did not follow slider: " + slider.id);
    })`);
    await click("#reset-layout");
    assert.deepEqual(await visibleFields(), desktopDefaults);
    assert.equal(await setNumber(js, "bar-height", 85), 86);
    await setNumber(js, "icon-size", 56);
    await setNumber(js, "label-size", 18);

    await resize(client, 320, 650);
    assert.deepEqual(await visibleFields(), { mobileHeight: 48, mobileSize: 44, mobileColumns: draftColumns, mobileLabelSize: 15 });
    assert.equal(await js("getComputedStyle(document.querySelector('.site-link .caption')).fontSize"), "15px");
    assert.equal(await setNumber(js, "column-count", 1), 2);
    await js(`document.querySelector("#query").value = "don't export"`);
    await click("[name=showNames]", "[name=showTitle]", "[name=showNetwork]");
    assert.equal(await js("document.querySelector('h1').hidden"), true);
    assert.equal(await js("document.querySelector('#label-size').parentElement.querySelectorAll('input:disabled').length"), 2);
    assert.deepEqual(await saved(), original);
    assert.deepEqual(JSON.parse(await download()).layout, original.layout);
    await click("#preview");
    assert.equal(await js("document.querySelector('#layout').getClientRects().length"), 0);
    assert.equal(await activeTheme(), theme);
    // Browsing another series must not change which theme is saved or reopened.
    await click("#preview", "#theme-series button[aria-pressed=false]", "#save-settings");

    const afterSave = await saved();
    assert.equal(afterSave.theme, theme);
    await click("#settings");
    assert.equal(await js(`document.querySelector('${tab}').ariaPressed`), "true");
    assert.ok(await js(`document.querySelector('${card}:checked').checkVisibility()`));
    const backup = await download();
    assert.ok(!backup.includes("don't export"));
    const data = JSON.parse(backup);
    assert.deepEqual(data.layout, afterSave.layout);
    assert.deepEqual(data.engines, original.engines);

    // An unchanged import should close without a save prompt.
    await restore(backup);
    await click("#manager .close");
    assert.equal(await js("document.querySelector('dialog[open]')"), null);
    await click("#settings");

    // Exercise each dismissal path once, including continuing an unsaved edit.
    await click("#reset-layout", "#cancel-settings");
    await checkSearchHeight(js, afterSave.layout.mobileHeight);
    assert.equal(await js("document.querySelector('h1').hidden && !document.querySelector('dialog[open]')"), true);
    await click("#settings", "#reset-layout", "#manager .close");
    assert.equal(await js("document.querySelector('#confirm-settings').open"), true);
    await click("#confirm-settings .close");
    assert.equal(await js("document.querySelector('#manager').open && !document.querySelector('h1').hidden"), true);
    await pressKey(client, "Escape", 27);
    await waitFor(client, "document.querySelector('#confirm-settings').open", "Unsaved settings prompt missing");
    await click("#discard-settings");
    assert.deepEqual(await saved(), afterSave);

    await click("#settings");
    assert.match(await restore("{"), /导入失败/);
    data.sites.reverse();
    data.sites[0].address = "https://preview-only.example/";
    data.engine = data.engines.find(item => item.name !== original.engine.name);
    data.theme = original.theme;
    data.layout.showTitle = true;
    assert.match(await restore(JSON.stringify(data)), /预览/);
    assert.equal(await activeTheme(), data.theme);
    assert.deepEqual(await names(), data.sites.map(site => site.name));
    assert.equal(await js("document.querySelector('#engine-name').textContent"), data.engine.name);
    assert.deepEqual(await saved(), afterSave);
    await click("#manager .close", "#discard-settings");
    assert.equal(await activeTheme(), afterSave.theme);
    assert.equal(await js("document.querySelector('#engine-name').textContent"), original.engine.name);
    assert.deepEqual(await names(), original.sites.map(site => site.name));

    await click("#settings", "#reset-layout", "#manager .close", "#confirm-save");
    const reset = await saved();
    assert.deepEqual(reset.layout, { ...original.layout, height: 86, size: 56, labelSize: 18 });
    await click("#settings");
    assert.match(await restore(backup), /预览/);
    assert.deepEqual(await saved(), reset);
    assert.equal(await js("document.querySelector('h1').hidden && document.querySelector('#shortcuts').classList.contains('icons-only')"), true);
    await click("#save-settings");
    assert.deepEqual(await saved(), afterSave);
}

async function checkThemeModes(client, js, loadProfile, reload) {
    const ready = "document.querySelector('#shortcuts:not([aria-busy])')";
    await loadProfile({ sites: [], layout: { showNetwork: false } }, ready);
    const { click, saved } = settingsActions(client);
    const active = () => js("document.documentElement.dataset.theme");
    const fixed = await active();
    const random = "#theme-mode [value=random]";
    const coast = "#theme-series [value=海岸]";
    await click("#settings", random, "#clear-themes");
    assert.ok(await js("document.querySelector('#save-settings').disabled"));
    await click("#theme-mode [value=fixed]", "#manager .close");
    assert.equal(await js("document.querySelector('dialog[open]')"), null);
    await click("#settings", random, "#clear-themes", coast, "#select-series");
    await click("#theme-series [value=极简]", "#themes input[value=mint]");
    assert.ok(await js("document.querySelector('#select-series').indeterminate"));
    await click(coast);
    assert.ok(await js("document.querySelector('#select-series').checked"));
    await click("#select-series", "#preview");
    assert.equal(await active(), "mint");
    assert.ok(await js("document.querySelector('#shuffle-theme').hidden"));
    await click("#preview", "#theme-mode [value=sync]", "#clear-themes");
    await click("#sync-series input[value=城市]");
    const city = await active();
    assert.ok(Object.hasOwn(core.themeSeries.城市, city));
    await click("#sync-series input[value=海岸]", "#preview");
    assert.equal(await active(), city);
    await click("#shuffle-theme");
    assert.ok(Object.hasOwn(core.themeSeries.海岸, await active()));
    await click("#preview", random, "#save-settings");
    const profile = await saved();
    assert.equal(profile.theme, fixed);
    assert.deepEqual(profile.randomThemes, ["mint"]);
    assert.deepEqual(new Set(profile.syncSeries), new Set(["海岸", "城市"]));
    await click("#settings", "#theme-mode [value=fixed]");
    assert.equal(await active(), fixed);
    await click("#cancel-settings");
    assert.equal(await active(), "mint");

    // Two candidates make the no-repeat rule deterministic across reloads.
    await click("#settings", "#themes input[value=skyBlue]", "#save-settings");
    await reload(ready);
    assert.equal(await active(), "skyBlue");
    await reload(ready);
    assert.equal(await active(), "mint");

    // A layout edit must preserve another tab's settings and most recent draw.
    const otherTab = { ...await saved(), theme: "sail" };
    await js(`localStorage.setItem(StartCore.storageKeys.settings, JSON.stringify(${JSON.stringify(otherTab)}));
        localStorage.setItem(StartCore.storageKeys.lastTheme, "skyBlue")`);
    await click("#settings", "[name=showNames]", "#save-settings");
    assert.equal((await saved()).theme, "sail");
    assert.equal(await js("localStorage.getItem(StartCore.storageKeys.lastTheme)"), "skyBlue");
}

async function checkShortcutEditor(client, js) {
    const tilePositions = () => js("Array.from(document.querySelectorAll('.tile'), tile => [tile.offsetLeft, tile.offsetTop])");
    const openShortcutEditor = async i => {
        const before = await tilePositions();
        await js(`document.querySelectorAll('.edit-site')[${i}].click()`);
        await js("Promise.all(document.querySelector('#site-editor').getAnimations().map(animation => animation.finished)).then(() => true)");
        assert.deepEqual(await tilePositions(), before, "Opening the editor moved the shortcuts");
        const panel = await js(`(() => {
            const editor = document.querySelector("#site-editor");
            const panel = editor.getBoundingClientRect();
            const pencil = document.querySelector(".edit-site[aria-expanded=true]").getBoundingClientRect();
            return {
                fits: panel.left >= 0 && panel.right <= document.documentElement.clientWidth &&
                    panel.top >= 0 && panel.bottom <= innerHeight && editor.scrollWidth <= editor.clientWidth,
                anchored: panel.left <= pencil.left && panel.right >= pencil.right && panel.top >= pencil.bottom,
                floating: !document.querySelector("dialog[open]") &&
                    editor.contains(document.elementFromPoint(panel.left + panel.width / 2, panel.top + panel.height / 2))
            };
        })()`);
        assert.deepEqual(panel, { fits: true, anchored: true, floating: true });
    };
    const lastColumn = async () => await js("document.querySelector('#column-count').valueAsNumber") - 1;
    await openShortcutEditor(0);
    await openShortcutEditor(await lastColumn());
    await js("document.querySelector('.edit-site[aria-expanded=true]').click()");
    assert.equal(await js("document.querySelector('#site-editor').hidden"), true);
    await resize(client, 375, 740);
    const mobilePositions = await tilePositions();
    await openShortcutEditor(0);
    await openShortcutEditor(await lastColumn());
    // Opening the editor should not move the page once the add button is visible.
    const beforeAdd = await js("document.querySelector('#add').scrollIntoView({ block: 'nearest' }); scrollY");
    await js("document.querySelector('#add').click()");
    assert.deepEqual(await tilePositions(), mobilePositions);
    const mobilePanel = await js(`(() => {
        const panel = document.querySelector("#site-editor").getBoundingClientRect();
        const add = document.querySelector("#add").getBoundingClientRect();
        return { visible: panel.top > 0 && add.bottom <= innerHeight, above: panel.bottom < add.top, scrollY };
    })()`);
    assert.deepEqual(mobilePanel, { visible: true, above: true, scrollY: beforeAdd });
    await js("document.querySelector('#cancel-site').click(); scrollTo(0, 0)");
}

async function checkResponsiveGrid(client, js, reload) {
    const { click, restore, download } = settingsActions(client);
    await click("#settings");
    const largest = await setNumber(js, "icon-size", 9999);
    await checkShortcutGrid(client, largest);

    // Reducing space affects the preview but preserves the chosen column count.
    await resize(client, 1200, 800);
    await setNumber(js, "bar-width", 960);
    const preferred = await setNumber(js, "column-count", 12);
    assert.equal(await checkShortcutGrid(client, core.defaultLayout.size), preferred);
    await resize(client, 800, 720);
    assert.ok(await checkShortcutGrid(client, core.defaultLayout.size) < preferred);
    await click("#save-settings");

    // Import a large layout on a phone, then reload and restore the chosen dimensions.
    await resize(client, 320, 650);
    await click("#settings");
    const backup = JSON.parse(await download());
    assert.equal(backup.layout.columns, preferred);
    Object.assign(backup.layout, {
        width: 1500, height: 168, mobileHeight: 144, size: 400, columns: 3, labelSize: 60,
        mobileSize: 96, mobileColumns: 3, mobileLabelSize: 46, showNames: true, showTitle: true
    });
    assert.match(await restore(JSON.stringify(backup)), /预览/);
    assert.ok(await checkShortcutGrid(client, backup.layout.mobileSize) < backup.layout.mobileColumns);
    await click("#save-settings");
    await reload();
    assert.ok(await checkSearchHeight(js) < backup.layout.mobileHeight);
    await resize(client, 615, 720);
    await checkSearchHeight(js, backup.layout.mobileHeight);
    assert.equal(await checkShortcutGrid(client, backup.layout.mobileSize), backup.layout.mobileColumns);

    // The controls should match the rendered limits, independent of CSS spacing.
    await resize(client, 1100, 400);
    await click("#settings");
    assert.ok(await checkSearchHeight(js) < backup.layout.height);
    const size = await js("document.querySelector('.site-link .icon').offsetWidth");
    assert.ok(size < backup.layout.size);
    await checkShortcutGrid(client, size);
    assert.ok(await js(`(() => {
        const bar = document.querySelector('#search');
        const sizes = [bar.offsetWidth, bar.offsetHeight, document.querySelector('.site-link .icon').offsetWidth,
            parseFloat(getComputedStyle(document.querySelector('.caption')).fontSize)];
        return ['bar-width', 'bar-height', 'icon-size', 'label-size'].every((id, i) => {
            const field = document.getElementById(id);
            return field.valueAsNumber === sizes[i] && Number(field.max) === sizes[i];
        });
    })()`));
    await click("[name=showTitle]");
    await checkSearchHeight(js, backup.layout.height);
    await click("#save-settings", "#settings");
    assert.deepEqual(JSON.parse(await download()).layout, { ...backup.layout, showTitle: false });
    await resize(client, 1100, 800);
    await waitFor(client, `document.querySelector('.site-link .icon').offsetWidth === ${backup.layout.size}`,
        "Height-only resize did not restore icons");
    await resize(client, 1800, 1000);
    assert.equal(await checkShortcutGrid(client, backup.layout.size), backup.layout.columns);
    assert.deepEqual(await js(`[document.querySelector('#search').offsetWidth,
        getComputedStyle(document.querySelector('.caption')).fontSize]`), [backup.layout.width, backup.layout.labelSize + "px"]);
    await click("#manager .close");
    assert.equal(await js("document.querySelector('dialog[open]')"), null);
}

export async function runStartPage(client, visit) {
    // Exercise image decoding, fallback paths and failure without contacting external sites.
    const requests = [];
    const network = { ip: "192.0.2.1", city: "武汉", isp: "电信" };
    const { sites: defaults, engine } = core.initialSettings();
    const presets = defaults.map(site => site.name);
    const sample = "https://grid.example";
    const origins = new Set(defaults.map(site => new URL(site.address).origin));
    const svg = width => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="32"><circle cx="16" cy="16" r="15"/></svg>`;
    const startApp = Promise.withResolvers();
    let refresh;
    client.on("Fetch.requestPaused", async ({ request, requestId }) => {
        const { origin, hostname, pathname } = new URL(request.url);
        if (pathname === "/start/app.js") {
            await startApp.promise;
            return client.send("Fetch.continueRequest", { requestId });
        }
        if (pathname === "/api/myip") {
            return client.send("Fetch.fulfillRequest", {
                requestId, responseCode: 200, responseHeaders: [{ name: "Access-Control-Allow-Origin", value: "*" }],
                body: Buffer.from(JSON.stringify({ code: 0, data: network })).toString("base64")
            });
        }
        requests.push({ url: request.url, referrer: request.headers.Referer });
        let width = 32;
        if (refresh && origin === sample) width = await refresh;
        if (hostname === "missing.example" || (hostname === "second.example" && pathname !== "/favicon.svg")) width = 0;
        await client.send("Fetch.fulfillRequest", {
            requestId, responseCode: 200,
            responseHeaders: [
                { name: "Content-Type", value: width ? "image/svg+xml" : "text/plain" },
                { name: "Access-Control-Allow-Origin", value: "*" },
                { name: "Cache-Control", value: "no-store" }
            ],
            body: Buffer.from(width ? svg(width) : "no icon").toString("base64")
        });
    });
    const patterns = [{ urlPattern: "https://*/*" }, { urlPattern: "http://*/start/app.js" }];
    for (const origin of origins) if (origin.startsWith("http:")) patterns.push({ urlPattern: origin + "/*" });
    await client.send("Fetch.enable", { patterns });
    const js = expression => evaluate(client, expression);
    const names = () => js("Array.from(document.querySelectorAll('.site-link .caption'), el => el.textContent)");
    const loaded = count => `document.querySelectorAll('#shortcuts img').length === ${count} &&
        [...document.querySelectorAll('#shortcuts img')].every(img => img.naturalWidth > 0)`;
    const missCached = "JSON.parse(localStorage.getItem(StartCore.storageKeys.icon + 'https://missing.example'))?.next > Date.now()";
    const reload = async (ready = loaded(defaults.length)) => {
        await js("window.beforeStartReload = true");
        await client.send("Page.reload");
        await waitFor(client, "!window.beforeStartReload && " + ready, "Start page reload failed: " + ready);
    };
    const loadProfile = async (overrides, ready) => {
        const profile = { ...core.initialSettings(), ...overrides };
        await js(`localStorage.setItem(StartCore.storageKeys.settings, JSON.stringify(${JSON.stringify(profile)}))`);
        await reload(ready);
    };
    const add = (address, name) => js(`(() => {
        document.querySelector('#add').click();
        document.querySelector('#address').value = ${JSON.stringify(address)};
        document.querySelector('#site-name').value = ${JSON.stringify(name)};
        document.querySelector('#site-editor').requestSubmit();
    })()`);
    async function checkFirstVisit() {
        await visit("/index.html", "document.querySelector('.home-shell')");
        await js("document.querySelector('#about .start-link').click()");
        await waitFor(client, "document.querySelector('#add') && document.styleSheets.length", "Start markup missing");
        assert.ok(await js(`(() => {
            const icon = document.querySelector("#add .icon");
            return icon.offsetWidth > 0 && icon.offsetWidth === icon.offsetHeight && !icon.checkVisibility({ visibilityProperty: true });
        })()`), "The add button must stay square and hidden before initialization");
        startApp.resolve();
        await waitFor(client, "document.querySelector('#shortcuts:not([aria-busy])')", "Start link failed");
        assert.equal(await js("document.querySelector('#engine-name').textContent"), engine.name);
        assert.ok(await js("document.querySelector('#add .icon').checkVisibility({ visibilityProperty: true })"));
        assert.deepEqual(await names(), presets);
        await waitFor(client, loaded(defaults.length), "Presets did not use the ordinary web fallback");
        await waitFor(client, "document.querySelector('#network').checkVisibility()", "Network details did not appear");
        const details = await js("document.querySelector('#network').innerText");
        assert.ok(Object.values(network).every(value => details.includes(value)));
        assert.equal(requests.length, origins.size);
        requests.length = 0;
        await reload();
        assert.deepEqual(requests, [], "Fresh cached icons contacted external servers");
    }

    async function checkGrid() {
        // Use enough shortcuts for row wrapping and touch scrolling, all sharing one icon.
        requests.length = 0;
        const sites = Array.from({ length: 16 }, (_, i) => ({ name: "站点 " + i, address: sample + "/" + i }));
        const gridReady = loaded(sites.length);
        await loadProfile({ sites }, gridReady);
        assert.equal(requests.length, 1);
        // Age one icon. A failed background refresh must leave the old image usable.
        const sampleKey = core.storageKeys.icon + sample;
        const cached = `JSON.parse(localStorage.getItem("${sampleKey}"))`;
        const expire = async () => {
            await js(`localStorage.setItem("${sampleKey}", JSON.stringify({ ...${cached}, next: Date.now() - 1 }))`);
            await reload(gridReady);
        };
        const oldIcon = await js(cached + ".src");
        const blocked = Promise.withResolvers();
        refresh = blocked.promise;
        await expire();
        assert.equal(await js("document.querySelector('.site-link img').naturalWidth"), 32);
        blocked.resolve(0);
        await waitFor(client, cached + ".next > Date.now()", "Missing retry cooldown");
        assert.equal(await js(cached + ".src"), oldIcon);
        refresh = Promise.resolve(48);
        await expire();
        await waitFor(client, "document.querySelector('.site-link img').naturalWidth === 48", "Stale icon did not update");
        refresh = null;
        assert.equal(await checkShortcutGrid(client, core.defaultLayout.size), core.defaultLayout.columns);
        await checkShortcutPreview(client, js, names);
        await checkShortcutEditor(client, js);
        await checkTouchShortcuts(client, js, names);
        await checkResponsiveGrid(client, js, () => reload(gridReady));
    }

    async function checkShortcuts() {
        await loadProfile({ sites: [] }, "document.querySelector('#shortcuts:not([aria-busy])')");
        requests.length = 0;
        assert.deepEqual(await names(), []);
        await add("first.example/page?x=1", "测试");
        await add("second.example", "备选");
        await add("missing.example", "无图");
        await waitFor(client, loaded(2) + " && " + missCached, "Icon fallback failed");
        assert.equal(await js("document.querySelectorAll('.site-link .icon')[2].textContent"), "无");
        assert.ok(requests.every(({ url, referrer }) => !referrer && !url.includes("?")));
        assert.equal(await js("Object.keys(localStorage).some(key => key.startsWith(StartCore.storageKeys.icon) && key.includes('?'))"), false);
        assert.equal(await js("document.querySelector('#shortcuts a').href"), "https://first.example/page?x=1");
        const [first, second] = await centers(client);
        await mouse(client, "mousePressed", first);
        await mouse(client, "mouseMoved", second);
        await mouse(client, "mouseReleased", second);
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
        `);
        assert.deepEqual(requests.map(r => r.url).filter(url => url.startsWith("https://missing.example/")),
            core.iconUrls("missing.example"));
        const beforeReload = requests.length;
        await reload(loaded(2));
        assert.deepEqual(requests.slice(beforeReload), [], "Reload should use cached images and skip recent misses");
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
        assert.equal(await js("localStorage.getItem(StartCore.storageKeys.icon + 'https://second.example')"), null);
        assert.equal(await js("document.querySelector('#site-editor').hidden"), true);
        assert.deepEqual(await names(), ["测试", "无图"]);
        await resize(client, 320, 650);
        const { click, saved } = settingsActions(client);
        await click("#settings", "#manage-shortcuts");
        await waitFor(client, "!document.querySelector('#finish-shortcuts').hidden", "Shortcut management did not open");
        await withTouch(client, async drag => {
            const [first, second] = await centers(client);
            await drag(first, second);
        });
        await click("#finish-shortcuts");
        assert.deepEqual(await names(), ["无图", "测试"]);
        await js("document.querySelector('.site-link').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', altKey: true, bubbles: true}))");
        assert.deepEqual(await names(), ["测试", "无图"]);
        await add("javascript:alert(1)", "无效");
        assert.equal(await js("document.querySelector('#remove').hidden"), true);
        assert.equal(await js('!document.querySelector("#site-editor").hidden && !!document.querySelector("#site-error").textContent'), true);
        assert.equal(await js("document.querySelector('#site-editor').scrollWidth <= document.querySelector('#site-editor').clientWidth"), true);
        await js("document.querySelector('#cancel-site').click()");
        // An expired miss should be retried. A stored URL outside the candidate list must be ignored.
        await js(`
            localStorage.setItem(StartCore.storageKeys.icon + "https://missing.example", JSON.stringify({ next: Date.now() - 1 }));
            localStorage.setItem(StartCore.storageKeys.icon + "https://first.example",
                JSON.stringify({ src: "https://unexpected.example/", next: Date.now() + 50000 }));
            document.querySelector('h1 a').click();
        `);
        await waitFor(client, "location.pathname === '/index.html' && document.querySelector('.home-shell')", "Home link failed");
        await visit("/start/", "document.querySelector('#shortcuts:not([aria-busy])')");
        assert.deepEqual(await names(), ["测试", "无图"]);
        await waitFor(client, loaded(1) + " && " + missCached, "Direct start page did not finish loading icons");
        assert.ok(!requests.some(({ url }) => url.startsWith("https://unexpected.example/")));
        const beforePresets = await saved();
        await click("#add", "#add-presets");
        assert.deepEqual(await names(), ["测试", "无图", ...presets]);
        assert.deepEqual((await saved()).engines, beforePresets.engines);
        await js("document.querySelector('#add').click()");
        assert.equal(await js("document.querySelector('#add-presets').hidden"), true);
        await js("document.querySelector('#cancel-site').click()");
        await waitFor(client, loaded(presets.length + 1), "Restored icons did not load");
    }

    async function checkFilePage() {
        // file: has no service worker. CORS-enabled icons persist as small PNGs.
        const beforeFile = requests.length;
        await visit(new URL("../../start/index.html", import.meta.url).href, "location.protocol === 'file:' && " + loaded(defaults.length));
        await reload();
        assert.equal(requests.length, beforeFile + origins.size);
        assert.equal(await js("[...document.querySelectorAll('#shortcuts img')].every(img => img.src.startsWith('data:image/png;'))"), true);
        const beforeMiss = requests.length;
        await add("missing.example", "无图");
        await waitFor(client, missCached, "Missing file: fallback");
        assert.equal(requests.length - beforeMiss, core.iconUrls("missing.example").length, "Repeated a failed candidate");
        assert.equal(await js("[...document.querySelectorAll('.site-link .icon')].at(-1).textContent"), "无");
    }

    try {
        await checkFirstVisit();
        await checkGrid();
        await checkSearch(client, js, loadProfile);
        await checkShortcuts();
        await checkSettings(client, js, names, loadProfile);
        assert.ok(!requests.some(({ url }) => url.startsWith("https://preview-only.example/")));
        await checkThemeModes(client, js, loadProfile, reload);
        await checkFilePage();
    } finally {
        await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
        await client.send("Fetch.disable");
    }
}
