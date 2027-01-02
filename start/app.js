(() => {
    "use strict";
    const core = window.StartCore;
    const byId = id => document.getElementById(id);
    const query = byId("query");
    const shortcuts = byId("shortcuts");
    const finishShortcuts = byId("finish-shortcuts");
    const siteEditor = byId("site-editor");
    const siteName = byId("site-name");
    const siteError = byId("site-error");
    const add = byId("add");
    const editor = byId("editor");
    const engineMenu = byId("engine-menu");
    const engineList = byId("engine-list");
    const address = byId("address");
    const name = byId("name");
    const pattern = byId("pattern");
    const alias = byId("alias");
    const error = byId("error");
    const renderIcons = setupStartIcons();
    const tiles = new WeakMap();
    let editingEngine;
    let editingSite;

    const { settings, persist } = setupStartSettings(renderSites, positionSiteEditor, () => {
        setManaging(true);
        (shortcuts.querySelector(".site-link") || add).focus({ preventScroll: true });
        shortcuts.scrollIntoView({ block: "nearest" });
    }, updateNetwork);

    const copyIp = byId("copy-ip");
    const refreshNetwork = byId("refresh-network");
    let lookup;
    async function updateNetwork() {
        lookup?.abort();
        if (!settings.layout.showNetwork) {
            copyIp.textContent = refreshNetwork.textContent = "";
            return;
        }
        lookup = new AbortController();
        const { signal } = lookup;
        try {
            const response = await fetch("https://www.i5p.com/api/myip", {
                credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
                signal: AbortSignal.any([signal, AbortSignal.timeout(6000)])
            });
            const { code, data } = await response.json();
            if (!response.ok || code !== 0 || !data?.ip) throw new Error();
            const { ip, country, province, city, isp } = data;
            const places = [country !== "中国" && country, province, city].filter(Boolean);
            const region = [...new Set(places)].join(" ") || country;
            copyIp.textContent = ip;
            refreshNetwork.textContent = [region, isp].filter(Boolean).join(" · ");
        } catch {
            if (!signal.aborted) copyIp.textContent = refreshNetwork.textContent = "";
        }
    }
    refreshNetwork.onclick = updateNetwork;
    copyIp.onclick = async () => {
        try {
            await navigator.clipboard.writeText(copyIp.textContent);
            byId("move-status").textContent = "已复制公网 IP";
            copyIp.classList.add("copied");
            setTimeout(() => copyIp.classList.remove("copied"), 1200);
        } catch {
            window.getSelection().selectAllChildren(copyIp);
        }
    };
    updateNetwork();

    function refreshLinks(config = settings) {
        const { provider, text } = core.resolveQuery(config, query.value);
        byId("engine-name").textContent = provider?.name ?? "添加引擎";
        byId("submit").title = provider ? "使用 " + provider.name + " 搜索" : "添加搜索引擎";
        byId("clear").hidden = !query.value;
        shortcuts.querySelectorAll("a").forEach((link, i) => {
            const site = config.sites[i];
            link.href = core.destination(site, text, config.engine);
            link.title = link.href === site.address ? site.name + " · " + site.address : "搜索 " + site.name;
        });
    }

    byId("search").addEventListener("submit", event => {
        event.preventDefault();
        const { provider, text } = core.resolveQuery(settings, query.value);
        if (!provider) return editEngine();
        if (!text) return query.focus();
        window.open(core.destination(provider, text), "_blank", "noopener,noreferrer");
    });
    query.addEventListener("input", () => refreshLinks());
    byId("clear").onclick = () => {
        query.value = "";
        refreshLinks();
        query.focus();
    };

    function move(list, from, to) {
        if (to < 0 || to >= list.length) return;
        const [item] = list.splice(from, 1);
        list.splice(to, 0, item);
        const site = list === settings.sites;
        persist(site ? { sites: list } : { engines: list });

        // Move just this node so the other rows can finish sliding in place.
        if (site) closeSiteEditor();
        const rows = (site ? shortcuts : engineList).children;
        const row = rows[from];
        if (from < to) rows[to].after(row);
        else rows[to].before(row);
        row.querySelector(site ? ".site-link" : ".grip").focus({ preventScroll: site });
        byId("move-status").textContent = item.name + " 已移至第 " + (to + 1) + " 位。";
    }

    function setManaging(managing) {
        closeSiteEditor();
        shortcuts.classList.toggle("managing", managing);
        finishShortcuts.hidden = !managing;
        byId("move-status").textContent = managing ? "点击图标编辑，拖动图标排序" : "已退出快捷方式管理";
    }
    enableSorting(shortcuts, {
        row: ".tile", handle: ".site-link", touch: ".icon",
        longPress: () => setManaging(true),
        move: (from, to) => move(settings.sites, from, to)
    });
    enableSorting(engineList, {
        row: ".engine-row", handle: ".grip, .choose-engine", touch: ".grip", vertical: true,
        move: (from, to) => move(settings.engines, from, to)
    });

    function tile(site) {
        // Preserve loaded icons across edits and cancelled imports.
        if (tiles.has(site)) return tiles.get(site);
        const wrapper = byId("site-tile").content.firstElementChild.cloneNode(true);
        const link = wrapper.querySelector(".site-link");
        const actions = wrapper.querySelector(".edit-site");
        link.querySelector(".caption").textContent = site.name;
        link.querySelector(".icon").textContent = Array.from(site.name)[0].toUpperCase();
        actions.title = "编辑 " + site.name;
        actions.setAttribute("aria-label", actions.title);
        actions.onclick = () => toggleSiteEditor(actions, site);
        link.onclick = event => {
            if (finishShortcuts.hidden) return;
            event.preventDefault();
            event.stopPropagation();
            toggleSiteEditor(actions, site);
        };
        link.oncontextmenu = event => {
            event.preventDefault();
            if (event.pointerType !== "touch" && !event.sourceCapabilities?.firesTouchEvents) actions.click();
        };
        tiles.set(site, wrapper);
        return wrapper;
    }

    function renderSites(config = settings) {
        closeSiteEditor();
        shortcuts.replaceChildren(...config.sites.map(tile), add, siteEditor);
        refreshLinks(config);
        // Only saved shortcuts may access the network or the browser icon cache.
        if (config === settings) renderIcons(config.sites, shortcuts);
    }

    function saveSites() {
        persist({ sites: settings.sites });
        renderSites();
    }

    function positionSiteEditor() {
        if (!editingSite) return;
        const { trigger } = editingSite;
        // Measuring a wider form at its old left offset can expand the mobile viewport and reset scrolling.
        siteEditor.style.left = "0px";
        const grid = shortcuts.getBoundingClientRect();
        const rect = trigger.getBoundingClientRect();
        const anchor = trigger === add ? add.querySelector(".icon").getBoundingClientRect() : rect;
        const center = anchor.left + anchor.width / 2;
        // Use the space beyond the grid before moving the form left of its pencil.
        const right = Math.max(grid.right, document.documentElement.clientWidth - 12);
        const room = trigger === add ? grid.width : right - rect.left;
        siteEditor.style.setProperty("--room", room + "px");
        const width = siteEditor.offsetWidth;
        const left = trigger === add
            ? Math.max(grid.left, Math.min(center - width / 2, grid.right - width))
            : Math.min(rect.left, right - width);
        const height = siteEditor.offsetHeight;
        // Prefer opening downwards. Near the bottom, avoid scrolling the grid to fit the form.
        const above = rect.bottom + height + 16 > document.documentElement.clientHeight && rect.top >= height + 16;
        const top = above ? rect.top - height - 8 : rect.bottom + 8;
        siteEditor.classList.toggle("opens-above", above);
        siteEditor.style.left = left - grid.left + "px";
        siteEditor.style.top = top - grid.top + "px";
        siteEditor.style.setProperty("--pointer-x", center - left + "px");
        siteEditor.style.setProperty("--origin-y", anchor.top + anchor.height / 2 - top + "px");
    }

    function closeSiteEditor(restoreFocus = false) {
        if (!editingSite) return;
        const { trigger } = editingSite;
        editingSite = null;
        trigger.setAttribute("aria-expanded", "false");
        siteEditor.hidden = true;
        if (restoreFocus) trigger.focus({ preventScroll: true });
    }

    function toggleSiteEditor(trigger, data) {
        const wasOpen = editingSite?.trigger === trigger;
        closeSiteEditor();
        if (wasOpen) return;
        const presets = data ? [] : core.missingPresets(settings.sites);
        editingSite = { trigger, data, presets };
        trigger.setAttribute("aria-expanded", "true");
        siteName.value = data?.name || "";
        address.value = data?.address || "";
        siteError.textContent = "";
        byId("remove").hidden = !data;
        byId("add-presets").hidden = !presets.length;
        siteEditor.setAttribute("aria-label", data ? "编辑快捷方式 " + data.name : "添加网站");
        siteEditor.hidden = false;
        positionSiteEditor();
        (data ? siteName : address).focus({ preventScroll: true });
        if (data) siteName.select();
        siteEditor.scrollIntoView({ block: "nearest" });
    }

    add.onclick = () => toggleSiteEditor(add);
    byId("cancel-site").onclick = () => closeSiteEditor(true);
    document.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        if (editingSite) closeSiteEditor(true);
        else if (!finishShortcuts.hidden) setManaging(false);
    });
    document.addEventListener("click", event => {
        // Both Done and a tap outside the shortcuts end management.
        if (event.target.closest("#site-editor, .edit-site, #add")) return;
        if (!finishShortcuts.hidden) setManaging(false);
        else closeSiteEditor();
    });
    siteEditor.onsubmit = event => {
        event.preventDefault();
        const { data } = editingSite;
        let site;
        try {
            site = core.site({ name: siteName.value, address: address.value });
            if (settings.sites.some(item => item !== data && item.address === site.address)) {
                throw new Error("已添加过这个网址。");
            }
        } catch (err) {
            siteError.textContent = err.message;
            positionSiteEditor();
            address.focus();
            return siteEditor.scrollIntoView({ block: "nearest" });
        }
        if (data) settings.sites[settings.sites.indexOf(data)] = site;
        else settings.sites.push(site);
        saveSites();
        tiles.get(site).querySelector(".edit-site").focus({ preventScroll: true });
    };
    byId("remove").onclick = () => {
        const site = editingSite.data;
        if (!confirm("删除「" + site.name + "」快捷方式？")) return;
        const index = settings.sites.indexOf(site);
        settings.sites.splice(index, 1);
        saveSites();
        (shortcuts.children[index].querySelector(".edit-site") || add).focus();
    };
    byId("add-presets").onclick = () => {
        settings.sites.push(...editingSite.presets);
        saveSites();
        add.focus({ preventScroll: true });
    };

    function saveEngine(previous, next) {
        const preferred = settings.engine;
        core.replaceEngine(settings, previous, next);
        const changes = { engines: settings.engines };
        if (settings.engine !== preferred) changes.engine = settings.engine;
        persist(changes);
        refreshLinks();
    }

    function positionEngines() {
        const rect = byId("search").getBoundingClientRect();
        const above = rect.top > innerHeight - rect.bottom;
        const space = above ? rect.top : innerHeight - rect.bottom;
        engineMenu.style.right = Math.max(8, innerWidth - rect.right) + "px";
        engineMenu.style.top = above ? "auto" : rect.bottom + 8 + "px";
        engineMenu.style.bottom = above ? innerHeight - rect.top + 8 + "px" : "auto";
        engineMenu.style.maxHeight = Math.max(100, space - 16) + "px";
    }

    function focusEngine() {
        (engineList.querySelector('[aria-pressed="true"]') || byId("add-engine")).focus();
    }

    function listEngines() {
        const rows = [];
        for (const item of settings.engines) {
            const label = item.name;
            const row = byId("engine-row").content.firstElementChild.cloneNode(true);
            const select = row.querySelector(".choose-engine");
            const grip = row.querySelector(".grip");
            const modify = row.querySelector(".modify-engine");
            const remove = row.querySelector(".remove-engine");
            select.querySelector("span").textContent = label;
            const shortcut = select.querySelector("kbd");
            shortcut.hidden = !item.alias;
            shortcut.textContent = item.alias;
            select.title = item.alias ? label + " · " + item.alias : label;
            select.setAttribute("aria-pressed", item === settings.engine);
            grip.title = "拖动排序，或按 Alt + ↑ / ↓";
            grip.setAttribute("aria-label", "移动 " + label);
            modify.title = "编辑 " + label;
            remove.title = "删除 " + label;
            modify.setAttribute("aria-label", modify.title);
            remove.setAttribute("aria-label", remove.title);
            select.onclick = () => {
                settings.engine = item;
                persist({ engine: item });
                refreshLinks();
                engineMenu.hidePopover();
                if (matchMedia("(pointer: fine)").matches) query.focus();
            };
            modify.onclick = () => editEngine(item);
            remove.onclick = () => {
                if (!confirm("删除搜索引擎「" + label + "」？")) return;
                saveEngine(item, null);
                listEngines();
                focusEngine();
            };
            rows.push(row);
        }
        engineList.replaceChildren(...rows);
    }

    engineMenu.addEventListener("beforetoggle", event => {
        if (event.newState === "open") {
            listEngines();
            positionEngines();
        }
    });
    engineMenu.addEventListener("toggle", event => {
        if (event.newState === "open") focusEngine();
    });
    window.addEventListener("resize", () => {
        if (engineMenu.matches(":popover-open")) positionEngines();
    });
    window.addEventListener("scroll", () => engineMenu.hidePopover());
    byId("add-engine").onclick = () => editEngine();

    function editEngine(data) {
        editingEngine = data;
        engineMenu.hidePopover();
        byId("editor-title").textContent = data ? "编辑搜索引擎" : "添加搜索引擎";
        name.value = data?.name || "";
        alias.value = data?.alias || "";
        pattern.value = data?.pattern || "";
        error.textContent = "";
        byId("save-editor").textContent = data ? "保存" : "保存并设为默认";
        editor.showModal();
        name.focus();
    }

    editor.onclose = () => {
        if (!editor.open) engineMenu.showPopover();
    };
    byId("edit-form").onsubmit = event => {
        event.preventDefault();
        try {
            const item = core.engine({ name: name.value, pattern: pattern.value, alias: alias.value });
            saveEngine(editingEngine, item);
        } catch (err) {
            error.textContent = err.message;
            return;
        }
        editor.close();
    };

    editor.querySelectorAll(".close").forEach(button => {
        button.onclick = () => editor.close();
    });
    renderSites();
    shortcuts.removeAttribute("aria-busy");
    if (matchMedia("(pointer: fine)").matches) query.focus();
})();
