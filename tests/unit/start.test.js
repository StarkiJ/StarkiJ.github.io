const { test } = require("node:test");
const assert = require("node:assert/strict");
const { initialSettings, missingPresets, readSettings, site, engine, engineChoices, destination, resolveQuery, iconUrls,
    gridMetrics, exportBackup, importBackup, replaceEngine } =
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
    settings.sites.length = 0;
    assert.deepEqual(readSettings(JSON.stringify(settings)).sites, []);
    assert.equal(initialSettings().sites.length, 11);
});

test("adding missing presets supplies only icon names and addresses", () => {
    const existing = [
        site({ name: "My GitHub", address: "github.com", alias: "b" }),
        site({ name: "YouTube", address: "www.youtube.com/feed/subscriptions" })
    ];
    const additions = missingPresets(existing);
    assert.equal(additions.length, 9);
    assert.ok(additions.every(item => Object.keys(item).sort().join() === "address,name"));
    assert.deepEqual(missingPresets([...existing, ...additions]), []);
    assert.ok(!("alias" in existing[0]));
});

test("start page derives icon candidates from the origin only", () => {
    const entry = site({ address: "www.example.org:8443/path?private=1#part" });
    assert.equal(entry.name, "example.org");
    assert.deepEqual(iconUrls(entry.address), [
        "https://www.example.org:8443/favicon.ico",
        "https://www.example.org:8443/apple-touch-icon.png",
        "https://www.example.org:8443/favicon.svg",
        "https://www.example.org:8443/favicon.png"
    ]);
    assert.equal(destination(entry, "  "), entry.address);
});

test("Youdao and YouTube prefer larger icons and retain their root favicons as fallbacks", () => {
    for (const [name, host] of [["有道翻译", "ydlunacommon-cdn.nosdn.127.net"], ["YouTube", "www.gstatic.com"]]) {
        const { address } = initialSettings().sites.find(item => item.name === name);
        const [preferred, fallback] = iconUrls(address);
        assert.equal(new URL(preferred).hostname, host);
        assert.ok(preferred.endsWith(".png"));
        assert.equal(fallback, new URL("/favicon.ico", address).href);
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

test("only the current format is accepted for stored profiles and JSON backups", () => {
    const current = JSON.parse(exportBackup(initialSettings()));
    for (const version of [undefined, 1, 2, 4]) {
        const raw = JSON.stringify({ ...current, version });
        assert.throws(() => readSettings(raw), /版本/);
        assert.throws(() => importBackup(raw), /版本/);
    }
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

test("backups preserve site order, the selected engine and both layouts without the query", () => {
    const profile = initialSettings();
    profile.sites.reverse();
    profile.engine = profile.engines[1];
    Object.assign(profile.layout, {
        columns: 1, mobileColumns: 6, width: 800, size: 46, mobileSize: 58,
        labelSize: 20, mobileLabelSize: 10, showNames: false, showTitle: false
    });
    const backup = exportBackup({ ...profile, query: "private search" });
    assert.ok(!backup.includes("private search"));
    const restored = importBackup(backup);
    assert.deepEqual(restored, profile);
    assert.equal(restored.engine, restored.engines[1]);
});

test("grid capacity reserves the icon, pencil target and gap at each size", () => {
    assert.deepEqual([36, 50, 64].map(size => gridMetrics(690, size)), [
        { capacity: 10, pencil: 16, button: 24 },
        { capacity: 8, pencil: 20, button: 24 },
        { capacity: 7, pencil: 24, button: 29 }
    ]);
    const settings = initialSettings();
    Object.assign(settings.layout, { columns: 17, mobileColumns: 10, mobileSize: 64 });
    const { layout } = readSettings(JSON.stringify(settings));
    assert.deepEqual([layout.columns, layout.mobileColumns], [8, 5]);
});

test("start page rejects malformed, unrelated, incompatible and unsafe backups", () => {
    const good = JSON.parse(exportBackup(initialSettings()));
    const first = good.sites[0];
    for (const invalid of [
        null, {}, { type: "other" }, { engine: null }, { sites: {} },
        { engines: [] }, { engines: {} }, { engines: [null] }, { engines: [good.engine, good.engine] },
        { engines: [{ name: "x", pattern: "javascript:{q}" }] },
        { sites: [first, first] }, { sites: [{ address: "javascript:alert(1)" }] },
        { engines: [{ ...good.engine, alias: "GH" }, good.engines[3]] },
        { engines: [good.engine, { ...good.engine, name: "Another" }] },
        { engines: [{ ...good.engine, alias: 1 }] },
        { layout: { size: 0 } }, { layout: { mobileSize: 65 } }, { layout: { width: 685 } },
        { layout: { labelSize: 9 } }, { layout: { mobileLabelSize: 21 } },
        { layout: { columns: 5.5 } }, { layout: { mobileColumns: 11 } }, { layout: { showNames: "false" } }
    ]) {
        const data = invalid && Object.keys(invalid).length ? { ...good, ...invalid } : invalid;
        assert.throws(() => importBackup(JSON.stringify(data)));
    }
    assert.throws(() => importBackup("{"), SyntaxError);
});
