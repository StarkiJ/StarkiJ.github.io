const { test } = require("node:test");
const assert = require("node:assert/strict");
const { initialSettings, missingPresets, readSettings, site, engine, engineChoices, destination, resolveQuery, iconUrls,
    defaultLayout, gridMetrics, maxIconSize, exportBackup, importBackup, replaceEngine } =
    require("../../start/core.js");

test("new tab targets keep URL parameters and treat pasted filenames literally", async () => {
    const { parseTarget } = await import("../../start/extension/target.mjs");
    for (const url of ["https://example.org/?a=1#home", "http://localhost:8000/", "file:///D:/my%20page.html#top"]) {
        assert.equal(parseTarget(url).href, url);
    }
    assert.equal(parseTarget('"D:\\我的主页\\100% #1.html"').href,
        "file:///D:/" + encodeURIComponent("我的主页") + "/100%25%20%231.html");
    assert.equal(parseTarget("/home/me/start page.html").href, "file:///home/me/start%20page.html");
    for (const invalid of ["", "../index.html", "javascript:alert(1)", "file://server/share", "https://a:b@example.org"]) {
        assert.throws(() => parseTarget(invalid));
    }
});

test("start page seeds editable shortcuts once and preserves saved lists, including an empty one", () => {
    const settings = readSettings(null);
    assert.deepEqual(settings.sites.map(item => item.name), [
        "智慧珞珈", "CS易办", "GitHub", "力扣", "QQ邮箱", "有道翻译",
        "ChatGPT", "DeepSeek", "YouTube", "bilibili", "OGS"
    ]);
    assert.equal(settings.sites[0].address, "https://zhlj.whu.edu.cn/");
    assert.equal(settings.sites[1].address, "https://cseban.whu.edu.cn/eban/");
    assert.equal(settings.sites.at(-1).address, "https://online-go.com/");
    assert.equal(resolveQuery(settings, "gh test").provider.name, "GitHub");
    const original = settings.sites.slice();
    settings.sites.length = 0;
    assert.deepEqual(readSettings(JSON.stringify(settings)).sites, []);
    assert.deepEqual(initialSettings().sites, original);
});

test("adding missing presets supplies only icon names and addresses", () => {
    const existing = [
        site({ name: "My GitHub", address: "github.com", alias: "b" }),
        site({ name: "YouTube", address: "www.youtube.com/feed/subscriptions" })
    ];
    const additions = missingPresets(existing);
    assert.equal(additions.length, initialSettings().sites.length - existing.length);
    assert.ok(additions.every(item => Object.keys(item).sort().join() === "address,name"));
    assert.deepEqual(missingPresets([...existing, ...additions]), []);
    assert.ok(!("alias" in existing[0]));
});

test("presets and custom sites use the same icon paths without exposing page details", () => {
    const entry = site({ address: "www.example.org:8443/path?private=1#part" });
    assert.equal(entry.name, "example.org");
    assert.equal(destination(entry, "  "), entry.address);
    for (const { address } of [entry, ...initialSettings().sites]) {
        const { origin } = new URL(address);
        assert.deepEqual(iconUrls(address), ["/favicon.ico", "/apple-touch-icon.png", "/favicon.svg", "/favicon.png"]
            .map(path => origin + path));
    }
});

test("start page supports site filters, optional native search, and shortcut prefixes", () => {
    const settings = initialSettings();
    const basic = site({ address: "docs.example.org/start" });
    const native = engine({ name: "Example", pattern: "example.org/find/%s?q={q}", alias: "EX" });
    settings.engine = engine({ name: "Web", pattern: "search.example.org/?q=%s" });
    settings.engines = [settings.engine, native];
    settings.sites = [basic];
    const text = "C++ & 路径/#";
    const encoded = encodeURIComponent(text);
    assert.equal(destination(native, text), "https://example.org/find/" + encoded + "?q=" + encoded);
    assert.equal(destination(basic, text, settings.engine),
        "https://search.example.org/?q=" + encodeURIComponent("site:docs.example.org " + text));
    assert.deepEqual(resolveQuery(settings, "eX  " + text), { provider: native, text });
    assert.deepEqual(resolveQuery(settings, "ex"), { provider: settings.engine, text: "ex" });
    assert.equal(resolveQuery(settings, text).provider.name, "Web");
});

test("all engines accept optional aliases independently of website icons", () => {
    const settings = initialSettings();
    const links = structuredClone(settings.sites);
    const google = engine({ ...settings.engines[0], alias: " G " });
    replaceEngine(settings, settings.engines[0], google);
    const gitHub = engineChoices(settings).get("GitHub");
    replaceEngine(settings, gitHub, null);
    assert.deepEqual(settings.sites, links);
    assert.match(destination(links[2], "hello", google), /^https:\/\/github.com\/search/);
    assert.deepEqual(resolveQuery(settings, "gh hello"), { provider: google, text: "gh hello" });
    settings.sites.length = 0;
    settings.engine = settings.engines[1];
    assert.equal(resolveQuery(settings, "G hello").provider.name, "Google");
    const youtube = engineChoices(settings).get("YouTube");
    replaceEngine(settings, youtube, engine({ ...youtube, alias: "" }));
    assert.equal(resolveQuery(settings, "yt hello").text, "yt hello");
});

test("adding or editing an engine detects duplicate endpoints, names and shortcut commands", () => {
    const settings = initialSettings();
    const bing = settings.engines[1];
    for (const pattern of ["http://bing.com/search/?q=%s", "https://cn.bing.com/search?form=QBLH&q={q}",
        "www.bing.com/search?q={q}&setlang=en", "global.bing.com/search?q=%s", "www.bing.com/?q={q}"]) {
        const copy = engine({ name: "Bing", pattern });
        assert.throws(() => replaceEngine(settings, null, copy), /必应/);
    }
    assert.throws(() => replaceEngine(settings, settings.engines[2], bing), /必应/);
    const other = engine({ name: "图片", pattern: "www.bing.com/images/search?q={q}" });
    assert.throws(() => replaceEngine(settings, null, { ...other, name: "GOOGLE" }), /同名/);
    assert.throws(() => replaceEngine(settings, null, engine({ ...other, alias: "GH" })), /GitHub/);
    replaceEngine(settings, null, other);
    replaceEngine(settings, bing, engine({ ...bing, name: "Bing", alias: "bi" }));
    assert.equal(resolveQuery(settings, "bi test").provider.name, "Bing");
});

test("start page validates both edited and restored URLs", () => {
    for (const address of ["", "javascript:alert(1)", "file:///secret", "data:text/html,hello", "https://a:b@host"]) {
        assert.throws(() => site({ address }));
    }
    for (const pattern of ["example.org", "https://{q}.example.org/", "javascript:alert('{q}')"]) {
        assert.throws(() => engine({ name: "Search", pattern }));
    }
    assert.throws(() => engine({ name: "Example", pattern: "example.org/?q={q}", alias: "a b" }));
    assert.throws(() => engine({ name: "  ", pattern: "example.org/?q=%s" }), /名称/);
    assert.throws(() => readSettings(JSON.stringify({ ...initialSettings(), sites: [{ address: "file:///data" }] })));
});

test("backups and local storage preserve both layout preferences regardless of grid capacity", () => {
    const profile = initialSettings();
    profile.sites.reverse();
    profile.engine = profile.engines[1];
    Object.assign(profile.layout, {
        columns: 22, mobileColumns: 11, width: 1440, height: 120, mobileHeight: 76, size: 80, mobileSize: 72,
        labelSize: 32, mobileLabelSize: 22, showNames: false, showTitle: false
    });
    assert.equal(profile.version, 3);
    assert.deepEqual(readSettings(JSON.stringify(profile)), profile);
    const backup = exportBackup({ ...profile, query: "private search" });
    assert.ok(!backup.includes("private search"));
    const restored = importBackup(backup);
    assert.deepEqual(restored, profile);
    assert.equal(restored.engine, restored.engines[1]);

    const previous = JSON.parse(backup);
    delete previous.layout.height;
    delete previous.layout.mobileHeight;
    assert.deepEqual(importBackup(JSON.stringify(previous)).layout, { ...profile.layout, height: 70, mobileHeight: 60 });
});

test("grid capacity reserves the icon, pencil target and gap at each size", () => {
    for (const size of [36, defaultLayout.size, 64]) {
        const { capacity, pencil, button } = gridMetrics(defaultLayout.width, size);
        assert.ok(button >= 24 && pencil > 0 && pencil <= button);
        assert.ok(capacity >= 2 && capacity * (size + button) < defaultLayout.width);
    }
    for (const width of [294.375, 360, defaultLayout.width, 1400]) {
        const max = maxIconSize(width);
        assert.ok(gridMetrics(width, max).capacity >= 2);
        assert.ok(gridMetrics(width, max + 1).capacity < 2);
    }
});

test("start page rejects malformed, unrelated, incompatible and unsafe backups", () => {
    const good = JSON.parse(exportBackup(initialSettings()));
    const first = good.sites[0];
    for (const invalid of [
        null, {}, { type: "other" }, { version: good.version + 1 }, { engine: null }, { sites: {} },
        { engines: [] }, { engines: {} }, { engines: [null] }, { engines: [good.engine, good.engine] },
        { engines: [{ name: "x", pattern: "javascript:{q}" }] },
        { sites: [first, first] }, { sites: [{ address: "javascript:alert(1)" }] },
        { engines: [{ ...good.engine, alias: "GH" }, good.engines[3]] },
        { engines: [good.engine, { ...good.engine, name: "Another" }] },
        { engines: [{ ...good.engine, alias: 1 }] },
        { layout: { size: 35 } }, { layout: { mobileSize: "65" } }, { layout: { width: 350 } }, { layout: { width: 685 } },
        { layout: { height: 46 } }, { layout: { mobileHeight: 61 } },
        { layout: { labelSize: 9 } }, { layout: { mobileLabelSize: 1e20 } },
        { layout: { columns: 5.5 } }, { layout: { mobileColumns: 1 } }, { layout: { showNames: "false" } }
    ]) {
        const data = invalid && Object.keys(invalid).length ? { ...good, ...invalid } : invalid;
        assert.throws(() => importBackup(JSON.stringify(data)));
    }
    assert.throws(() => importBackup("{"), SyntaxError);
});
