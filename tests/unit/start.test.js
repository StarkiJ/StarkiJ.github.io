const { test } = require("node:test");
const assert = require("node:assert/strict");
const { initialSettings, missingPresets, readSettings, site, engine, destination, resolveQuery, iconUrls,
    themeSchedule, defaultLayout, gridMetrics, maxIconSize, exportBackup, importBackup, replaceEngine } =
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

test("missing lists use presets and saved empty lists stay empty", () => {
    const settings = readSettings(null);
    assert.ok(settings.engines.length);
    assert.equal(settings.engine, settings.engines[0]);
    settings.sites.length = 0;
    settings.engines.length = 0;
    const restored = readSettings(JSON.stringify(settings));
    assert.deepEqual(restored.sites, []);
    assert.deepEqual(restored.engines, []);
    assert.equal(restored.engine, undefined);
    assert.ok(initialSettings().sites.length);
});

test("missing presets skip existing names and addresses", () => {
    const [first, second, ...rest] = initialSettings().sites;
    const existing = [
        site({ name: "Renamed", address: first.address }),
        site({ name: second.name, address: "other.example" })
    ];
    const additions = missingPresets(existing);
    assert.deepEqual(additions, rest);
    assert.deepEqual(missingPresets([...existing, ...additions]), []);
});

test("icon requests use only the site origin", () => {
    const entry = site({ address: "www.example.org:8443/path?private=1#part" });
    assert.equal(entry.name, "example.org");
    assert.equal(destination(entry, "  "), entry.address);
    assert.deepEqual(iconUrls(entry.address), iconUrls("https://www.example.org:8443/"));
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

function searchSettings() {
    const bing = engine({ name: "必应", pattern: "www.bing.com/search?q={q}" });
    const gitHub = engine({ name: "GitHub", pattern: "github.com/search?q={q}", alias: "gh" });
    return { engine: bing, engines: [bing, gitHub], sites: [site({ address: "github.com" })] };
}

test("all engines accept optional aliases independently of website icons", () => {
    const settings = searchSettings();
    const [, gitHub] = settings.engines;
    const web = engine({ ...settings.engine, alias: " BI " });
    replaceEngine(settings, settings.engine, web);
    settings.engine = gitHub;
    assert.equal(resolveQuery(settings, "BI hello").provider, web);
    replaceEngine(settings, gitHub, null);
    assert.match(destination(settings.sites[0], "hello", web), /^https:\/\/github.com\/search/);
    assert.deepEqual(resolveQuery(settings, "gh hello"), { provider: web, text: "gh hello" });
    replaceEngine(settings, web, engine({ ...web, alias: "" }));
    assert.equal(resolveQuery(settings, "bi hello").text, "bi hello");
});

test("adding or editing an engine detects duplicate endpoints, names and shortcut commands", () => {
    const settings = searchSettings();
    const [bing, gitHub] = settings.engines;
    for (const pattern of ["http://bing.com/search/?q=%s", "https://cn.bing.com/search?form=QBLH&q={q}",
        "www.bing.com/search?q={q}&setlang=en", "global.bing.com/search?q=%s", "www.bing.com/?q={q}"]) {
        const copy = engine({ name: "Bing", pattern });
        assert.throws(() => replaceEngine(settings, null, copy), /必应/);
    }
    assert.throws(() => replaceEngine(settings, gitHub, bing), /必应/);
    const other = engine({ name: "图片", pattern: "www.bing.com/images/search?q={q}" });
    assert.throws(() => replaceEngine(settings, null, { ...other, name: "GITHUB" }), /同名/);
    assert.throws(() => replaceEngine(settings, null, engine({ ...other, alias: "GH" })), /GitHub/);
    replaceEngine(settings, null, other);
    replaceEngine(settings, bing, engine({ ...bing, name: "Bing", alias: "bi" }));
    assert.equal(resolveQuery(settings, "bi test").provider.name, "Bing");
});

test("search engines preserve query keys and filters across edits and backups", () => {
    const settings = initialSettings();
    const add = (name, query) => replaceEngine(settings, null, engine({ name, pattern: "example.org/search?" + query }));
    add("标题", "title={q}&type=book");
    add("作者", "author={q}&type=book");
    add("论文", "author={q}&type=paper");
    assert.throws(() => add("重复", "type=paper&utm_source=home&author={q}"), /论文/);
    assert.deepEqual(importBackup(exportBackup(settings)), settings);
});

test("site and engine edits validate addresses and shortcuts", () => {
    for (const address of ["", "javascript:alert(1)", "file:///secret", "data:text/html,hello", "https://a:b@host"]) {
        assert.throws(() => site({ address }));
    }
    for (const pattern of ["example.org", "https://{q}.example.org/", "javascript:alert('{q}')"]) {
        assert.throws(() => engine({ name: "Search", pattern }));
    }
    assert.throws(() => engine({ name: "Example", pattern: "example.org/?q={q}", alias: "a b" }));
    assert.throws(() => engine({ name: "  ", pattern: "example.org/?q=%s" }), /名称/);
});

test("winter snow replaces the morning theme until sunset", () => {
    const night = themeSchedule("海岸", new Date(2026, 10, 30, 21));
    assert.equal(night.theme, "lighthouse");
    assert.deepEqual(night.next, new Date(2026, 11, 1, 6));
    const snow = themeSchedule("海岸", night.next);
    assert.equal(snow.theme, "coastSnow");
    assert.deepEqual(snow.next, new Date(2026, 11, 1, 15));
    assert.equal(themeSchedule("海岸", snow.next).theme, "sunset");
    assert.equal(themeSchedule("极简", night.next).theme, "mint");

    const at = hour => themeSchedule("城市", new Date(2027, 2, 1, hour)).theme;
    assert.deepEqual([5, 6, 15, 18, 21].map(at), ["neon", "riverside", "afterglow", "cityDusk", "neon"]);
});

test("backups and local storage preserve all theme preferences and both layouts", () => {
    const profile = initialSettings();
    profile.theme = "sail";
    profile.themeMode = "random";
    profile.randomThemes = ["forest", "skyBlue"];
    profile.syncSeries = ["海岸", "城市"];
    profile.sites.reverse();
    profile.engine = profile.engines[1];
    Object.assign(profile.layout, {
        columns: 22, mobileColumns: 11, width: 1440, height: 120, mobileHeight: 76, size: 80, mobileSize: 72,
        labelSize: 32, mobileLabelSize: 22, showNames: false, showTitle: false
    });
    assert.deepEqual(readSettings(JSON.stringify(profile)), profile);
    const backup = exportBackup({ ...profile, query: "private search" });
    assert.ok(!backup.includes("private search"));
    const restored = importBackup(backup);
    assert.deepEqual(restored, profile);
    assert.equal(restored.engine, restored.engines[1]);
});

test("invalid preferences recover independently without resetting the profile", () => {
    const profile = initialSettings();
    const defaultTheme = profile.theme;
    profile.engine = profile.engines.pop();
    profile.theme = "unknown";
    profile.layout = { width: 685, size: 35, labelSize: "bad", mobileHeight: 72, showTitle: "false", showNetwork: false };
    const restored = importBackup(exportBackup(profile));
    assert.equal(restored.engine, restored.engines[0]);
    assert.equal(restored.theme, defaultTheme);
    assert.deepEqual(restored.layout, { ...defaultLayout, width: 690, size: 36, mobileHeight: 72, showNetwork: false });
});

test("two grid columns need room for a gap beyond the icons and edit buttons", () => {
    for (const size of [36, defaultLayout.size, 64]) {
        const { pencil, button } = gridMetrics(defaultLayout.width, size);
        assert.ok(button >= 24 && pencil > 0 && pencil <= button);
        assert.equal(gridMetrics(2 * (size + button), size).capacity, 1);
    }
    for (const width of [320, defaultLayout.width]) {
        const max = maxIconSize(width);
        assert.equal(gridMetrics(width, max).capacity, 2);
        assert.equal(gridMetrics(width, max + 1).capacity, 1);
    }
});

test("start page rejects malformed, unrelated, incompatible and unsafe backups", () => {
    const good = JSON.parse(exportBackup(initialSettings()));
    const first = good.sites[0];
    for (const invalid of [
        { type: "other" }, { version: good.version + 1 }, { sites: {} }, { engines: {} },
        { engines: [{ name: "x", pattern: "javascript:{q}" }] },
        { sites: [first, first] }, { sites: [{ address: "javascript:alert(1)" }] },
        { engines: [{ ...good.engine, alias: "GH" }, engine({ name: "Other", pattern: "other.example/?q={q}", alias: "gh" })] },
        { engines: [good.engine, { ...good.engine, name: "Another" }] },
        { engines: [{ ...good.engine, alias: 1 }] }
    ]) {
        assert.throws(() => importBackup(JSON.stringify({ ...good, ...invalid })));
    }
    assert.throws(() => importBackup("{"), SyntaxError);
});
