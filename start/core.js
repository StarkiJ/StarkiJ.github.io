(function (root) {
    "use strict";

    const configVersion = 3;
    const storageKeys = Object.freeze({
        settings: "starki.start.settings", lastTheme: "starki.start.lastTheme", icon: "starki.start.icon:"
    });
    // Key order controls the picker. Winter variants share the morning slot.
    const themeSeries = Object.freeze({
        山水: {
            forest: { title: "青山晨雾", hour: 6, winterTheme: "snow" },
            autumn: { title: "秋山落日", hour: 15 },
            dusk: { title: "暮色山岚", hour: 18 },
            night: { title: "月夜松林", hour: 21 },
            snow: { title: "雪山冬晨" }
        },
        海岸: {
            sail: { title: "晴海白帆", hour: 6, winterTheme: "coastSnow" },
            sunset: { title: "落日归帆", hour: 15 },
            coastDusk: { title: "暮海初灯", hour: 18 },
            lighthouse: { title: "月海灯塔", hour: 21 },
            coastSnow: { title: "雪岸听潮" }
        },
        城市: {
            riverside: { title: "江城晨光", hour: 6, winterTheme: "citySnow" },
            afterglow: { title: "长桥晚照", hour: 15 },
            cityDusk: { title: "华灯初上", hour: 18 },
            neon: { title: "霓虹夜航", hour: 21 },
            citySnow: { title: "江城初雪" }
        },
        极简: {
            mint: { title: "薄荷青绿", hour: 6 },
            skyBlue: { title: "晴空浅蓝", hour: 9 },
            minimal: { title: "云雾浅灰", hour: 12 },
            apricot: { title: "奶油杏黄", hour: 15 },
            sakura: { title: "樱花浅粉", hour: 18 },
            graphite: { title: "石墨深灰", hour: 21 }
        }
    });
    const seriesNames = Object.freeze(Object.keys(themeSeries));
    const themeIds = Object.freeze(Object.values(themeSeries).flatMap(Object.keys));
    const defaultTheme = "forest";

    function themeSchedule(series, now = new Date()) {
        const winter = now.getMonth() === 11 || now.getMonth() < 2;
        const slots = [];
        for (const [theme, { hour, winterTheme = theme }] of Object.entries(themeSeries[series])) {
            if (hour !== undefined) slots.push([hour, winter ? winterTheme : theme]);
        }
        slots.sort(([a], [b]) => a - b);
        // Before the first slot, index -1 selects last night's theme.
        const index = slots.findLastIndex(([hour]) => hour <= now.getHours());
        const next = new Date(now);
        next.setHours(slots[index + 1]?.[0] ?? slots[0][0] + 24, 0, 0, 0);
        return { series, theme: slots.at(index)[1], next };
    }

    function resolveTheme({ themeMode, theme, randomThemes, syncSeries }, { current, exclude, now = new Date() } = {}) {
        if (themeMode === "fixed") return { theme };
        const sync = themeMode === "sync";
        if (sync && syncSeries.includes(current?.series)) return themeSchedule(current.series, now);
        if (!sync && randomThemes.includes(current?.theme)) return { theme: current.theme };

        // Exclude the previous picture, even when choosing among time-based series.
        const options = sync ? syncSeries.map(name => themeSchedule(name, now)) : randomThemes.map(theme => ({ theme }));
        const choices = options.length > 1 ? options.filter(item => item.theme !== exclude) : options;
        return choices[Math.floor(Math.random() * choices.length)];
    }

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

    const presetSites = [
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

    // A saved list, even an empty one, belongs to the user.
    function initialSettings() {
        return validateSettings({ version: configVersion });
    }

    function missingPresets(sites) {
        return presetSites.map(site).filter(preset => !sites.some(item =>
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

    // Keep query keys and filters (e.g. title vs author), ignoring only known metadata.
    function engineKey(pattern) {
        const url = new URL(pattern);
        const host = url.host.replace(/^www\./, "").replace(/^(cn|global)\.bing\.com$/, "bing.com");
        const path = url.pathname.replace(/\/+$/, "") || (host === "bing.com" ? "/search" : "");
        url.searchParams.sort();
        const query = [...url.searchParams].filter(([key, value]) => {
            const metadata = /^utm_/i.test(key) || (host === "bing.com" && /^(form|setlang)$/i.test(key));
            return !metadata || value.includes("{q}");
        });
        return JSON.stringify([host, path, query, url.hash]);
    }

    function indexEngines(engines) {
        const byAddress = new Map(), aliases = new Map(), names = new Set();
        for (const item of engines) {
            const key = engineKey(item.pattern);
            const name = item.name.toLowerCase();
            if (byAddress.has(key)) throw new Error("该搜索地址已由「" + byAddress.get(key).name + "」使用。");
            if (aliases.has(item.alias)) throw new Error("快捷指令「" + item.alias + "」已由「" + aliases.get(item.alias) + "」使用。");
            if (names.has(name)) throw new Error("已有同名搜索引擎，请换一个名称。");
            byAddress.set(key, item);
            if (item.alias) aliases.set(item.alias, item.name);
            names.add(name);
        }
        return byAddress;
    }

    function replaceEngine(settings, previous, next) {
        const list = settings.engines;
        if (next) indexEngines([...list.filter(item => item !== previous), next]);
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

    function layoutSettings(layout) {
        const result = { ...defaultLayout };
        for (const [key, { min, step = 1 }] of Object.entries(layoutRanges)) {
            const value = layout?.[key];
            if (typeof value !== "number") continue;
            const snapped = Math.round(value / step) * step;
            if (Number.isSafeInteger(snapped)) result[key] = Math.max(min, snapped);
        }
        for (const key of ["showNames", "showTitle", "showNetwork"]) {
            if (typeof layout?.[key] === "boolean") result[key] = layout[key];
        }
        return result;
    }

    function readProviders({ engines = presetEngines, engine: preferred }) {
        if (!Array.isArray(engines)) throw new Error("搜索引擎列表无效。");
        const list = engines.map(engine);
        const byAddress = indexEngines(list);
        let selected;
        if (preferred?.pattern) {
            try {
                selected = byAddress.get(engineKey(searchPattern(preferred.pattern)));
            } catch {
                // Only the saved address identifies the preferred engine. A stale one is optional.
            }
        }
        return { engine: selected ?? list[0], engines: list };
    }

    function readSites(records = presetSites) {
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

    function readSelection(choices, value) {
        const selected = Array.isArray(value) ? choices.filter(item => value.includes(item)) : [];
        return selected.length ? selected : [...choices];
    }

    function validateSettings(data) {
        if (data?.version !== configVersion) throw new Error("不支持该配置版本。");
        const theme = themeIds.includes(data.theme) ? data.theme : defaultTheme;
        const themeMode = ["random", "sync"].includes(data.themeMode) ? data.themeMode : "fixed";
        return {
            version: configVersion, ...readProviders(data), sites: readSites(data.sites),
            theme, themeMode,
            randomThemes: readSelection(themeIds, data.randomThemes),
            syncSeries: readSelection(seriesNames, data.syncSeries),
            layout: layoutSettings(data.layout)
        };
    }

    function readSettings(value) {
        return value == null ? initialSettings() : validateSettings(JSON.parse(value));
    }

    function exportBackup({ version, engine, engines, sites, theme, themeMode, randomThemes, syncSeries, layout }) {
        return JSON.stringify({
            type: "starki.start", version, engine, engines, sites, theme, themeMode, randomThemes, syncSeries, layout
        }, null, 2);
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
        storageKeys, themeSeries, seriesNames, themeIds, themeSchedule, resolveTheme, initialSettings, missingPresets, readSettings,
        site, engine, destination, resolveQuery, iconUrls,
        defaultLayout, gridMetrics, maxIconSize, layoutRanges, replaceEngine, exportBackup, importBackup
    };
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.StartCore = api;
})(globalThis);
