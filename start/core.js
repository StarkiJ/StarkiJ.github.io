(function (root) {
    "use strict";

    const configVersion = 3;
    const storageKeys = Object.freeze({ settings: "starki.start.settings", icon: "starki.start.icon:" });
    const themes = Object.freeze({
        forest: "青山晨雾", autumn: "秋山落日", snow: "雪山冬晨",
        dusk: "暮色山岚", night: "月夜松林", minimal: "纯净极简"
    });
    const defaultTheme = "forest";
    const defaultLayout = Object.freeze({
        width: 700, height: 60, mobileHeight: 60,
        columns: 8, mobileColumns: 5, size: 50, mobileSize: 44,
        labelSize: 14, mobileLabelSize: 12, showNames: true, showTitle: true, showNetwork: true
    });
    // Each column fits the full icon, the pencil's hit area and a gap before the next icon.
    function gridMetrics(width, size) {
        const pencil = Math.max(16, Math.min(24, Math.round(size * .4)));
        const gap = Math.round(size * .08);
        const button = Math.max(24, pencil + gap);
        const capacity = Math.floor(width / (size + button + gap));
        return { capacity, button, pencil };
    }
    // The edit target and gaps grow in discrete steps. Find the largest icon that
    // still fits the minimum column count using the same calculation as the rendered grid.
    function maxIconSize(width) {
        let low = 0, high = Math.floor(width);
        while (low < high) {
            const size = Math.ceil((low + high) / 2);
            if (gridMetrics(width, size).capacity >= columnCount.min) low = size;
            else high = size - 1;
        }
        return low;
    }
    // Stored preferences are independent of the window used to open a backup.
    const barHeight = { min: 48, step: 2 };
    const columnCount = { min: 2 };
    const iconSize = { min: 36 };
    const labelSize = { min: 10 };
    const layoutRanges = Object.freeze({
        width: { min: 360, step: 10 }, height: barHeight, mobileHeight: barHeight,
        columns: columnCount, mobileColumns: columnCount,
        size: iconSize, mobileSize: iconSize, labelSize, mobileLabelSize: labelSize
    });

    // The built-in site search URLs stay available when a user removes an engine.
    const nativeSearch = new Map([
        ["github.com", "https://github.com/search?q={q}"],
        ["leetcode.cn", "https://leetcode.cn/problemset/?search={q}"],
        ["www.youtube.com", "https://www.youtube.com/results?search_query={q}"],
        ["www.bilibili.com", "https://search.bilibili.com/all?keyword={q}"]
    ]);
    const presetEngines = [
        { name: "Bing", pattern: "https://www.bing.com/search?q={q}" },
        { name: "Google", pattern: "https://www.google.com/search?q={q}" },
        { name: "百度", pattern: "https://www.baidu.com/s?wd={q}" },
        { name: "YouTube", pattern: nativeSearch.get("www.youtube.com"), alias: "yt" },
        { name: "bilibili", pattern: nativeSearch.get("www.bilibili.com"), alias: "b" },
        { name: "GitHub", pattern: nativeSearch.get("github.com"), alias: "gh" },
        { name: "力扣", pattern: nativeSearch.get("leetcode.cn"), alias: "lc" }
    ];

    function presetSites() {
        return [
            { name: "Comsoft", address: "https://comsoftwhu.github.io/" },
            { name: "Li Qingan", address: "http://liqingan.cn/liqingan/" },
            { name: "智慧珞珈", address: "https://zhlj.whu.edu.cn/" },
            { name: "CS易办", address: "https://cseban.whu.edu.cn/eban/" },
            { name: "GitHub", address: "https://github.com/" },
            { name: "力扣", address: "https://leetcode.cn/" },
            { name: "QQ邮箱", address: "https://mail.qq.com/" },
            { name: "有道翻译", address: "https://fanyi.youdao.com/" },
            { name: "ChatGPT", address: "https://chatgpt.com/" },
            { name: "DeepSeek", address: "https://chat.deepseek.com/" },
            { name: "YouTube", address: "https://www.youtube.com/" },
            { name: "bilibili", address: "https://www.bilibili.com/" },
            { name: "OGS", address: "https://online-go.com/" }
        ];
    }

    // A saved list, even an empty one, belongs to the user.
    function initialSettings() {
        return validateSettings({ version: configVersion });
    }

    function missingPresets(sites) {
        return presetSites().map(site).filter(preset => !sites.some(item =>
            item.address === preset.address || item.name.toLowerCase() === preset.name.toLowerCase()
        ));
    }

    function webUrl(value) {
        let text = value.trim();
        if (!/^[a-z][a-z\d+.-]*:/i.test(text) || /^[\w.-]+:\d+(?:[/?#]|$)/.test(text)) {
            text = "https://" + text;
        }
        let url;
        try {
            url = new URL(text);
        } catch {
            throw new Error("请填写有效的网站地址。");
        }
        if (!/^https?:$/.test(url.protocol) || url.username || url.password || /[\r\n\t\\]/.test(text)) {
            throw new Error("请使用不含账号和密码的 HTTP 或 HTTPS 网址。");
        }
        return url;
    }

    function searchPattern(value) {
        // Normalize the URL without letting URL encode a path placeholder as %7Bq%7D.
        const token = "starki-query-placeholder";
        const pattern = value.trim().replaceAll("%s", "{q}");
        if (pattern.includes(token) || !pattern.includes("{q}")) {
            throw new Error("请在搜索模板里用 {q} 或 %s 代表关键词。");
        }
        const url = webUrl(pattern.replaceAll("{q}", token));
        if (url.origin.includes(token) || !url.href.includes(token)) {
            throw new Error("请将关键词放在域名之后的路径或参数里。");
        }
        return url.href.replaceAll(token, "{q}");
    }

    function engine(record) {
        const { name, pattern, alias = "" } = record ?? {};
        if (typeof name !== "string" || typeof pattern !== "string" || typeof alias !== "string") {
            throw new Error("搜索引擎配置无效。");
        }
        if (!name.trim()) throw new Error("请填写搜索引擎名称。");
        const shortcut = alias.trim().toLowerCase();
        if (/\s/.test(shortcut)) throw new Error("快捷指令中不能有空格。");
        return { name: name.trim(), pattern: searchPattern(pattern), alias: shortcut };
    }

    // Compare the search endpoint, ignoring display names, protocol and tracking parameters.
    // Keep scoped queries (e.g. "site:example.org {q}") distinct from a general search.
    function engineKey(item) {
        const url = new URL(item.pattern);
        const host = url.host.replace(/^www\./, "").replace(/^(cn|global)\.bing\.com$/, "bing.com");
        const path = url.pathname.replace(/\/+$/, "") || (host === "bing.com" ? "/search" : "");
        const query = [...url.searchParams.values()].filter(value => value.includes("{q}"));
        const hash = url.hash.includes("{q}") ? url.hash : "";
        return JSON.stringify([host, path, query, hash]);
    }

    function checkEngine(list, item, previous) {
        const others = list.filter(entry => entry !== previous);
        const key = engineKey(item);
        const duplicate = others.find(entry => engineKey(entry) === key);
        if (duplicate) throw new Error("该搜索地址已由「" + duplicate.name + "」使用。");
        const conflict = item.alias && others.find(entry => entry.alias === item.alias);
        if (conflict) throw new Error("快捷指令「" + item.alias + "」已由「" + conflict.name + "」使用。");
        if (item.name !== previous?.name && others.some(entry => entry.name.toLowerCase() === item.name.toLowerCase())) {
            throw new Error("已有同名搜索引擎，请换一个名称。");
        }
    }

    function engineChoices({ engines }) {
        const choices = new Map();
        for (const item of engines) {
            let key = item.name;
            if (choices.has(key)) {
                const host = new URL(item.pattern).hostname;
                key = item.name + "（" + host + "）";
                for (let i = 2; choices.has(key); i++) key = item.name + "（" + host + " · " + i + "）";
            }
            choices.set(key, item);
        }
        return choices;
    }

    function replaceEngine(settings, previous, next) {
        const list = settings.engines;
        if (next) checkEngine(list, next, previous);
        if (!previous) {
            list.push(next);
            settings.engine = next;
            return;
        }
        const index = list.indexOf(previous);
        if (next) list[index] = next;
        else list.splice(index, 1);
        if (previous === settings.engine) settings.engine = next || list[0];
    }

    function site({ name = "", address }) {
        const url = webUrl(address);
        return { name: name.trim() || url.hostname.replace(/^www\./, ""), address: url.href };
    }

    function layoutSettings(layout = {}) {
        if (!layout || typeof layout !== "object" || Array.isArray(layout)) throw new Error("布局配置无效。");
        const values = { ...defaultLayout, ...layout };
        const result = {};
        for (const [key, { min, step = 1 }] of Object.entries(layoutRanges)) {
            const n = values[key];
            if (!Number.isSafeInteger(n) || n < min || n % step) throw new Error("布局尺寸或列数无效。");
            result[key] = n;
        }
        for (const key of ["showNames", "showTitle", "showNetwork"]) {
            if (typeof values[key] !== "boolean") throw new Error("布局显示选项无效。");
            result[key] = values[key];
        }
        return result;
    }

    function readProviders({ engines = presetEngines, engine: preferred }) {
        if (!Array.isArray(engines)) throw new Error("搜索引擎列表无效。");
        const byAddress = new Map();
        const aliases = new Set();
        for (const record of engines) {
            const item = engine(record);
            const key = engineKey(item);
            if (byAddress.has(key)) throw new Error("搜索地址与「" + byAddress.get(key).name + "」重复。");
            if (item.alias && aliases.has(item.alias)) throw new Error("配置中有重复的快捷指令。");
            if (item.alias) aliases.add(item.alias);
            byAddress.set(key, item);
        }
        const list = Array.from(byAddress.values());
        const selected = preferred === undefined ? list[0] : byAddress.get(engineKey(engine(preferred)));
        if (list.length && !selected) throw new Error("默认搜索引擎不在引擎列表中。");
        return { engine: selected, engines: list };
    }

    function readSites(records = presetSites()) {
        if (!Array.isArray(records)) throw new Error("网站列表无效。");
        const addresses = new Set();
        return records.map((record, index) => {
            if (typeof record?.address !== "string" || (record.name !== undefined && typeof record.name !== "string")) {
                throw new Error("第 " + (index + 1) + " 个网站格式无效。");
            }
            const item = site(record);
            if (addresses.has(item.address)) throw new Error("配置中有重复的网址。");
            addresses.add(item.address);
            return item;
        });
    }

    function validateSettings(data) {
        if (data?.version !== configVersion) throw new Error("不支持该配置版本。");
        const theme = Object.keys(themes).includes(data.theme) ? data.theme : defaultTheme;
        return {
            version: configVersion, ...readProviders(data), sites: readSites(data.sites),
            theme, layout: layoutSettings(data.layout)
        };
    }

    function readSettings(value) {
        return value == null ? initialSettings() : validateSettings(JSON.parse(value));
    }

    function exportBackup(settings) {
        return JSON.stringify({ type: "starki.start", ...validateSettings(settings) }, null, 2);
    }

    function importBackup(text) {
        const data = JSON.parse(text);
        if (data?.type !== "starki.start") throw new Error("请选择起始页的 JSON 备份。");
        return validateSettings(data);
    }

    function destination(provider, input, fallback) {
        let text = input.trim();
        if (!text) return provider.address;
        const host = provider.address && new URL(provider.address).hostname;
        const pattern = provider.pattern || nativeSearch.get(host);
        if (!pattern && !fallback) return provider.address;
        if (!pattern) text = "site:" + host + " " + text;
        return (pattern || fallback.pattern).replaceAll("{q}", encodeURIComponent(text));
    }

    function resolveQuery({ engine, engines }, input) {
        const text = input.trim();
        const match = /^(\S+)\s+(.+)$/u.exec(text);
        const target = match && engines.find(item => item.alias === match[1].toLowerCase());
        return target ? { provider: target, text: match[2] } : { provider: engine, text };
    }

    function iconUrls(address) {
        const origin = webUrl(address).origin;
        return ["/favicon.ico", "/apple-touch-icon.png", "/favicon.svg", "/favicon.png"]
            .map(path => origin + path);
    }

    const api = {
        storageKeys, themes, initialSettings, missingPresets, readSettings, site, engine, destination, resolveQuery, iconUrls,
        defaultLayout, gridMetrics, maxIconSize, layoutRanges, engineChoices, replaceEngine, exportBackup, importBackup
    };
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.StartCore = api;
})(globalThis);
