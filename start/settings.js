// The main page uses the saved settings. Keep previews separate until the user confirms.
function setupStartSettings(renderSites, positionSiteEditor, manageShortcuts, updateNetwork) {
    "use strict";
    const core = window.StartCore;
    const byId = id => document.getElementById(id);
    const main = document.querySelector("main");
    const title = main.querySelector("h1");
    const search = byId("search");
    const shortcuts = byId("shortcuts");
    const manager = byId("manager");
    const layout = byId("layout");
    // Keep stable references when the controls switch to their mobile preference names.
    const fields = Object.fromEntries(Array.from(layout.querySelectorAll("input[name]"), input => [input.name, input]));
    const switches = layout.querySelectorAll("input[type=checkbox]");
    const numbers = new Map(Array.from(layout.querySelectorAll("input[type=range]"),
        slider => [slider, slider.parentElement.querySelector("input[type=number]")]));
    const status = byId("status");
    const extensionHelp = byId("extension-help");
    const extensionGuide = byId("extension-guide");
    const confirmation = byId("confirm-settings");
    const mobile = matchMedia("(max-width: 620px)");
    const settings = startProfile;
    let draft;
    let importing;
    let manageAfterClose = false;

    const landscape = setupStartLandscape(mobile);
    const series = byId("theme-series");
    const themes = byId("themes");
    themes.onchange = event => {
        draft.theme = event.target.value;
        landscape.setTheme(draft.theme);
    };

    function showSeries(name) {
        for (const button of series.children) button.setAttribute("aria-pressed", button.value === name);
        for (const option of themes.children) {
            const input = option.querySelector("input");
            option.hidden = input.name !== name;
            input.checked = !option.hidden && input.value === draft.theme;
            if (!option.hidden) landscape.drawPreview(option.querySelector("canvas"), input.value);
        }
    }

    function renderThemes() {
        const template = byId("theme-option").content.firstElementChild;
        for (const [name, group] of Object.entries(core.themeSeries)) {
            const button = document.createElement("button");
            button.value = button.textContent = name;
            button.onclick = () => showSeries(name);
            series.append(button);
            for (const [id, title] of Object.entries(group)) {
                const option = template.cloneNode(true);
                // A hidden radio in another series must not take this group's Tab stop.
                const input = option.querySelector("input");
                input.name = name;
                input.value = id;
                option.querySelector("span").textContent = title;
                themes.append(option);
            }
        }
    }

    function persist(changes) {
        const key = core.storageKeys.settings;
        let profile = settings;
        // Keep unrelated edits made in other tabs. Imports replace the entire profile.
        if (changes) {
            try {
                const latest = core.readSettings(localStorage.getItem(key));
                profile = { ...latest, ...changes, layout: { ...latest.layout, ...changes.layout } };
            } catch {
                // A valid save can replace an unreadable profile.
            }
        }
        try {
            localStorage.setItem(key, JSON.stringify(profile));
            byId("notice").textContent = "";
        } catch {
            byId("notice").textContent = "浏览器无法保存设置，本次更改仅在当前页面有效。";
        }
    }

    function selectMode() {
        if (document.activeElement?.matches("#layout input[type=number]")) document.activeElement.blur();
        for (const [key, input] of Object.entries(fields)) {
            if (input.type === "checkbox") continue;
            const separate = mobile.matches && input !== fields.width;
            input.name = separate ? "mobile" + key[0].toUpperCase() + key.slice(1) : key;
            const range = core.layoutRanges[input.name];
            Object.assign(input, range);
            Object.assign(numbers.get(input), range);
        }
    }

    let space;
    function measureLayout({ showTitle, showNames }) {
        title.hidden = !showTitle;
        const page = main.getBoundingClientRect();
        const viewport = document.documentElement.clientHeight;
        const bar = search.getBoundingClientRect();
        const center = bar.top + bar.height / 2;
        const above = (showTitle ? title : byId("settings")).getBoundingClientRect().bottom;
        const gap = parseFloat(getComputedStyle(shortcuts).marginTop);
        const tile = getComputedStyle(byId("add"));
        return {
            width: page.width,
            // Leave the same clearance on both sides of the waterline.
            height: 2 * (Math.min(center - above, page.top + viewport - center) - gap),
            padding: parseFloat(tile.paddingLeft) + parseFloat(tile.paddingRight),
            lineHeight: parseFloat(tile.lineHeight) / parseFloat(tile.fontSize),
            room: viewport - parseFloat(tile.paddingTop) - parseFloat(tile.paddingBottom)
                - (showNames ? parseFloat(tile.rowGap) : 0)
        };
    }

    function updateField(input, max, value) {
        const number = numbers.get(input);
        input.max = number.max = max;
        if (input.valueAsNumber !== value) input.value = value;
        // Leave partial numbers intact until the user finishes typing.
        if (number !== document.activeElement) number.value = value;
        const unit = input === fields.columns ? " 列" : " px";
        number.title = input.min + "–" + max + unit;
        input.setAttribute("aria-valuetext", value + unit);
        if (input !== fields.columns) document.documentElement.style.setProperty("--" + input.id, value + "px");
    }

    function applyLayout(editing) {
        const options = (draft || settings).layout;
        if (!editing || editing.type === "checkbox") {
            space = measureLayout(options);
            for (const input of switches) input.checked = options[input.name];
            byId("network").hidden = !options.showNetwork;
            fields.labelSize.disabled = numbers.get(fields.labelSize).disabled = !options.showNames;
            shortcuts.classList.toggle("icons-only", !options.showNames);
        }

        // Only user input writes to the draft. Always fit the original preference.
        let adjusted = false;
        function fit(input, limit) {
            const { min, step = 1 } = core.layoutRanges[input.name];
            const max = Math.max(min, Math.floor(limit / step) * step);
            const preferred = options[input.name];
            const value = Math.min(preferred, max);
            if (value !== preferred) adjusted = true;
            updateField(input, max, value);
            return value;
        }

        const width = mobile.matches ? space.width : fit(fields.width, space.width);
        fit(fields.height, space.height);
        const caption = options.showNames ? core.layoutRanges.labelSize.min * space.lineHeight : 0;
        const size = fit(fields.size, Math.min(core.maxIconSize(width), space.room - caption));
        const { capacity, button, pencil } = core.gridMetrics(width, size);
        const count = fit(fields.columns, capacity);
        // Leave room for one full-width character and the ellipsis.
        fit(fields.labelSize, Math.min((width / count - space.padding) / 2, (space.room - size) / space.lineHeight));

        const mode = mobile.matches ? "手机布局" : "电脑布局";
        byId("layout-mode").textContent = adjusted ? mode + " · 数值已临时调整" : "当前为" + mode + "设置";
        shortcuts.style.setProperty("--count", count);
        shortcuts.style.setProperty("--edit-size", button + "px");
        shortcuts.style.setProperty("--pencil-size", pencil + "px");
        positionSiteEditor();
    }

    selectMode();
    mobile.addEventListener("change", selectMode);
    applyLayout();

    let pending;
    function scheduleLayout() {
        pending ??= requestAnimationFrame(() => {
            pending = null;
            applyLayout();
        });
    }
    window.addEventListener("resize", scheduleLayout);
    new ResizeObserver(([entry]) => {
        if (entry.contentRect.width !== space.width) scheduleLayout();
    }).observe(main);

    function beginDraft(backup) {
        importing = !!backup;
        draft = backup || { ...settings, layout: { ...settings.layout } };
        showSeries(themes.querySelector(`input[value="${draft.theme}"]`).name);
        landscape.setTheme(draft.theme);
        if (importing) renderSites(draft);
        applyLayout();
        const saveLabel = importing ? "保存并替换" : "保存";
        byId("save-settings").textContent = saveLabel;
        byId("confirm-save").textContent = saveLabel;
        byId("confirm-title").textContent = importing ? "用备份替换当前配置吗？" : "保存本次更改吗？";
        status.textContent = importing ? "正在预览备份中的 " + draft.sites.length + " 个网站。保存后将替换当前配置。" : "";
    }

    function previewPage(show) {
        manager.classList.toggle("previewing", show);
        byId("preview").textContent = show ? "返回设置" : "查看效果";
    }
    byId("preview").onclick = () => previewPage(!manager.classList.contains("previewing"));
    function updateOption(input) {
        draft.layout[input.name] = input.type === "checkbox" ? input.checked : input.valueAsNumber;
        applyLayout(input);
    }
    for (const input of Object.values(fields)) input.oninput = () => updateOption(input);
    for (const [slider, number] of numbers) {
        number.oninput = () => {
            if (!number.value) return;
            slider.value = number.value; // Let the slider clamp and snap to its step.
            updateOption(slider);
        };
        number.onfocus = () => number.select();
        number.onblur = () => { number.value = slider.value; };
        number.onkeydown = event => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            number.blur();
        };
    }
    byId("reset-layout").onclick = () => {
        for (const input of Object.values(fields)) {
            if (mobile.matches && input.name === "width") continue;
            draft.layout[input.name] = core.defaultLayout[input.name];
        }
        applyLayout();
    };
    layout.onsubmit = event => {
        event.preventDefault();
        finishSettings(true);
    };

    function changesSince(original, edited) {
        return Object.fromEntries(Object.entries(edited).filter(([key, value]) =>
            value !== original[key] && JSON.stringify(value) !== JSON.stringify(original[key])));
    }

    function finishSettings(save) {
        if (save) {
            const changes = importing ? null : changesSince(settings, draft);
            if (changes?.layout) changes.layout = changesSince(settings.layout, draft.layout);
            const networkChanged = draft.layout.showNetwork !== settings.layout.showNetwork;
            Object.assign(settings, draft);
            persist(changes);
            if (networkChanged) updateNetwork();
        }
        draft = null;
        confirmation.close();
        manager.close();
        if (importing) renderSites();
        if (!save) {
            landscape.setTheme(settings.theme);
            applyLayout();
        }
    }

    function requestClose() {
        if (!Object.keys(changesSince(settings, draft)).length) return finishSettings(false);
        if (!manager.open) manager.showModal();
        confirmation.showModal();
    }
    manager.oncancel = event => {
        if (!event.cancelable) return;
        event.preventDefault();
        requestClose();
    };
    manager.onclick = event => {
        if (event.target !== manager) return;
        const rect = manager.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) requestClose();
    };
    byId("confirm-save").onclick = () => layout.requestSubmit();
    byId("discard-settings").onclick = byId("cancel-settings").onclick = () => finishSettings(false);

    byId("export").onclick = () => {
        try {
            downloadJsonBackup("起始页配置", core.exportBackup(settings));
            status.textContent = "已导出上次保存的配置。";
        } catch (err) {
            status.textContent = "导出失败。" + err.message;
        }
        status.scrollIntoView({ block: "nearest" });
    };
    const fileInput = byId("backup-file");
    byId("import").onclick = () => fileInput.click();
    fileInput.onchange = async () => {
        const file = fileInput.files[0];
        const session = draft;
        if (!file || !session) return;
        fileInput.value = "";
        let imported, failure;
        try {
            imported = core.importBackup(await file.text());
        } catch (err) {
            failure = err instanceof SyntaxError ? "文件不是有效的 JSON。" : err.message;
        }
        if (!manager.open || draft !== session) return;
        if (imported) beginDraft(imported);
        else status.textContent = "导入失败。" + failure;
        status.scrollIntoView({ block: "nearest" });
    };

    function showExtensionGuide(show) {
        extensionGuide.hidden = !show;
        extensionHelp.setAttribute("aria-expanded", show);
        if (show) byId("extension").scrollIntoView({ block: "nearest" });
    }
    extensionHelp.onclick = () => showExtensionGuide(extensionGuide.hidden);
    byId("settings").onclick = () => {
        manageAfterClose = false;
        if (!themes.childElementCount) renderThemes();
        beginDraft();
        showExtensionGuide(false);
        previewPage(false);
        manager.showModal();
        manager.scrollTop = 0;
    };
    manager.onclose = () => {
        // Some browser back/Escape actions send a non-cancelable dialog close.
        if (manager.open) return;
        if (draft) requestClose();
        else if (manageAfterClose) manageShortcuts();
    };
    byId("manage-shortcuts").onclick = () => {
        manageAfterClose = true;
        requestClose();
    };
    confirmation.onclose = () => {
        if (manager.open) manageAfterClose = false;
    };
    manager.querySelector(".close").onclick = requestClose;
    confirmation.querySelector(".close").onclick = () => confirmation.close();

    return { settings, persist };
}
