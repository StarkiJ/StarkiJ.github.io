// The main page uses the saved settings. Keep previews separate until the user confirms.
function setupStartSettings(renderSites, positionSiteEditor) {
    "use strict";
    const core = window.StartCore;
    const byId = id => document.getElementById(id);
    const storageKey = "starki.start.v1";
    const shortcuts = byId("shortcuts");
    const manager = byId("manager");
    const layout = byId("layout");
    const layoutInputs = layout.querySelectorAll("input");
    const columnCount = byId("column-count");
    const labelSize = byId("label-size");
    const iconSize = byId("icon-size");
    const columnHint = byId("column-hint");
    const status = byId("status");
    const extensionHelp = byId("extension-help");
    const extensionGuide = byId("extension-guide");
    const confirmation = byId("confirm-settings");
    const mobile = matchMedia("(max-width: 620px)");
    let settings;
    let draft;

    try {
        settings = core.readSettings(localStorage.getItem(storageKey));
    } catch {
        settings = core.initialSettings();
        byId("notice").textContent = "无法读取本地设置，已使用初始配置。";
    }

    function persist() {
        try {
            localStorage.setItem(storageKey, JSON.stringify(settings));
            byId("notice").textContent = "";
        } catch {
            byId("notice").textContent = "浏览器无法保存设置，本次更改仅在当前页面有效。";
        }
    }

    function showLayoutMode() {
        byId("layout-mode").textContent = mobile.matches ? "当前为手机布局设置" : "当前为电脑布局设置";
        columnCount.name = mobile.matches ? "mobileColumns" : "columns";
        labelSize.name = mobile.matches ? "mobileLabelSize" : "labelSize";
        iconSize.name = mobile.matches ? "mobileSize" : "size";
        for (const input of layoutInputs) {
            if (input.type !== "checkbox") Object.assign(input, core.layoutRanges[input.name]);
        }
        byId("label-hint").textContent = labelSize.min + "–" + labelSize.max + " px";
        syncControls((draft || settings).layout);
    }
    mobile.addEventListener("change", showLayoutMode);
    showLayoutMode();
    new ResizeObserver(fitGrid).observe(shortcuts);

    function fitGrid() {
        const current = (draft || settings).layout;
        const { capacity, button, pencil } = core.gridMetrics(shortcuts.getBoundingClientRect().width, current[iconSize.name]);
        const count = Math.min(current[columnCount.name], capacity);
        columnCount.max = capacity;
        columnCount.value = count;
        const hint = columnCount.min + "–" + capacity + " 个";
        if (columnHint.textContent !== hint) columnHint.textContent = hint;
        shortcuts.style.setProperty("--count", count);
        shortcuts.style.setProperty("--edit-size", button + "px");
        shortcuts.style.setProperty("--pencil-size", pencil + "px");
        positionSiteEditor();
    }

    function applyLayout(options) {
        const { width, showNames, showTitle } = options;
        const size = options[iconSize.name];
        const style = document.documentElement.style;
        style.setProperty("--bar-width", width + "px");
        style.setProperty("--icon-size", size + "px");
        style.setProperty("--label-size", options[labelSize.name] + "px");
        shortcuts.classList.toggle("icons-only", !showNames);
        document.querySelector("h1").hidden = !showTitle;
        byId("width-value").textContent = width + " px";
        byId("size-value").textContent = size + " px";
        fitGrid();
    }

    function syncControls(options = draft.layout) {
        for (const input of layoutInputs) {
            if (input === columnCount) continue;
            const value = options[input.name];
            if (input.type === "checkbox") input.checked = value;
            else input.value = value;
        }
        applyLayout(options);
    }

    function beginDraft(imported) {
        draft = imported || { ...settings, layout: { ...settings.layout } };
        if (imported) renderSites(draft);
        syncControls();
        const saveLabel = imported ? "保存并替换" : "保存";
        byId("save-settings").textContent = saveLabel;
        byId("confirm-save").textContent = saveLabel;
        byId("confirm-title").textContent = imported ? "用备份替换当前配置吗？" : "保存本次更改吗？";
        status.textContent = imported ? "正在预览备份中的 " + draft.sites.length + " 个网站。保存后将替换当前配置。" : "";
    }

    function previewPage(show) {
        manager.classList.toggle("previewing", show);
        byId("preview").textContent = show ? "返回设置" : "查看效果";
    }
    byId("preview").onclick = () => previewPage(!manager.classList.contains("previewing"));
    layout.oninput = event => {
        const input = event.target;
        let value = input.type === "checkbox" ? input.checked : input.valueAsNumber;
        if (input.type === "number") {
            if (!Number.isFinite(value)) return;
            const bounded = Math.max(Number(input.min), Math.min(Number(input.max), Math.round(value)));
            // Keep a leading digit editable while entering a two-digit font size.
            if (value > Number(input.max) || value <= 0) input.value = bounded;
            value = bounded;
        }
        draft.layout[input.name] = value;
        applyLayout(draft.layout);
        // Preserve the preferred count on window resize, but clamp it after a slider edit.
        if (input.name === "width" || input === iconSize) draft.layout[columnCount.name] = columnCount.valueAsNumber;
    };
    layout.addEventListener("focusout", event => {
        const input = event.target;
        if (draft && input.type === "number") input.value = Math.min(draft.layout[input.name], Number(input.max));
    });
    byId("reset-layout").onclick = () => {
        for (const input of layoutInputs) {
            if (mobile.matches && input.name === "width") continue;
            draft.layout[input.name] = core.defaultLayout[input.name];
        }
        syncControls();
    };
    layout.onsubmit = event => {
        event.preventDefault();
        finishSettings(true);
    };

    function finishSettings(save) {
        const importing = draft.sites !== settings.sites;
        if (save) {
            Object.assign(settings, draft);
            persist();
        }
        draft = null;
        manager.close();
        if (importing) renderSites();
        if (!save) applyLayout(settings.layout);
    }

    function requestClose() {
        const importing = draft.sites !== settings.sites;
        // Local edits share the saved lists. Only a file import can change them.
        const unchanged = importing
            ? JSON.stringify(draft) === JSON.stringify(settings)
            : Object.keys(draft.layout).every(key => draft.layout[key] === settings.layout[key]);
        if (unchanged) return finishSettings(false);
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
    byId("confirm-save").onclick = () => {
        confirmation.close();
        layout.requestSubmit();
    };
    byId("discard-settings").onclick = () => {
        confirmation.close();
        finishSettings(false);
    };
    byId("cancel-settings").onclick = () => finishSettings(false);

    byId("export").onclick = () => {
        try {
            const blob = new Blob([core.exportBackup(settings)], { type: "application/json" });
            downloadBlob(blob, "起始页-" + new Date().toISOString().slice(0, 10) + ".json", 1000);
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
        beginDraft();
        showExtensionGuide(false);
        previewPage(false);
        manager.showModal();
        manager.scrollTop = 0;
    };
    manager.onclose = () => {
        // Some browser back/Escape actions send a non-cancelable dialog close.
        if (draft && !manager.open) requestClose();
    };
    manager.querySelector(".close").onclick = requestClose;
    confirmation.querySelector(".close").onclick = () => confirmation.close();

    return { settings, persist };
}
