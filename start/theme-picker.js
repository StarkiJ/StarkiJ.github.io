function setupStartThemePicker(mobile, settings) {
    "use strict";
    const core = window.StartCore;
    const byId = id => document.getElementById(id);
    const landscape = setupStartLandscape(mobile);
    const modes = byId("theme-mode");
    const series = byId("theme-series");
    const themes = byId("themes");
    const syncSeries = byId("sync-series");
    const selectSeries = byId("select-series");
    const themeStatus = byId("theme-status");
    const pools = {
        random: { key: "randomThemes", choices: core.themeIds },
        sync: { key: "syncSeries", choices: core.seriesNames }
    };
    let draft, pool, previousSelection, currentSeries;
    let pageTheme = startTheme;
    let previewTheme;
    let themeTimer;

    function updateSyncCards(now) {
        let next = Infinity;
        for (const card of syncSeries.children) {
            const input = card.querySelector("input");
            const name = input.value;
            const schedule = core.themeSchedule(name, now);
            input.checked = draft.syncSeries.includes(name);
            card.querySelector("small").textContent = core.themeSeries[name][schedule.theme].title;
            landscape.drawPreview(card.querySelector("canvas"), schedule.theme);
            next = Math.min(next, schedule.next);
        }
        return next;
    }

    function schedule(next) {
        clearTimeout(themeTimer);
        if (next) themeTimer = setTimeout(applyTheme, next - Date.now());
    }

    function commitTheme(choice, mode) {
        if (mode !== "fixed" && (mode !== settings.themeMode || choice.theme !== pageTheme.theme)) {
            const clockChange = mode === "sync" && choice.series === pageTheme.series;
            rememberTheme(choice.theme, clockChange ? pageTheme.theme : undefined);
        }
        pageTheme = choice;
    }

    function applyTheme(options = { current: draft ? previewTheme : pageTheme }) {
        const now = new Date();
        // When the picker is open, another series may change before the active one.
        const next = draft?.themeMode === "sync" ? updateSyncCards(now) : null;
        if (draft && pool && !draft[pool.key].length) return schedule(next);
        const choice = core.resolveTheme(draft || settings, { ...options, now });
        if (draft) previewTheme = choice;
        else commitTheme(choice, settings.themeMode);
        landscape.setTheme(choice.theme);
        schedule(next ?? choice.next);
    }

    function refreshClock() {
        if (!document.hidden && (draft || settings).themeMode === "sync") applyTheme();
    }
    document.addEventListener("visibilitychange", refreshClock);
    refreshClock();

    function renderThemes() {
        const template = byId("theme-option").content.firstElementChild;
        function addCard(grid, value, title) {
            const card = template.cloneNode(true);
            const input = card.querySelector("input");
            input.value = value;
            if (grid === syncSeries) {
                input.type = "checkbox";
                card.append(document.createElement("small"));
            }
            card.querySelector("span").textContent = title;
            grid.append(card);
            return input;
        }
        for (const [name, group] of Object.entries(core.themeSeries)) {
            const button = document.createElement("button");
            button.value = button.textContent = name;
            button.onclick = () => showSeries(name);
            series.append(button);
            addCard(syncSeries, name, name);
            for (const [id, { title }] of Object.entries(group)) {
                // Give each series its own radio group so hidden cards never take the Tab stop.
                addCard(themes, id, title).name = name;
            }
        }
    }

    function showSeries(name) {
        currentSeries = name;
        const random = draft.themeMode === "random";
        for (const button of series.children) {
            button.setAttribute("aria-pressed", button.value === name);
            const group = core.themeSeries[button.value];
            button.classList.toggle("has-selection", random && draft.randomThemes.some(id => Object.hasOwn(group, id)));
        }
        for (const card of themes.children) {
            const input = card.querySelector("input");
            card.hidden = input.name !== name;
            if (card.hidden) continue;
            input.type = random ? "checkbox" : "radio";
            input.checked = random ? draft.randomThemes.includes(input.value) : input.value === draft.theme;
            landscape.drawPreview(card.querySelector("canvas"), input.value);
        }
        if (random) {
            const ids = Object.keys(core.themeSeries[name]);
            const count = ids.filter(id => draft.randomThemes.includes(id)).length;
            selectSeries.checked = count === ids.length;
            selectSeries.indeterminate = count > 0 && count < ids.length;
        }
    }

    function updatePicker() {
        const count = pool && draft[pool.key].length;
        const empty = count === 0;
        const sync = draft.themeMode === "sync";
        themeStatus.textContent = pool ? `已选 ${count} ${sync ? "个系列" : "套"}` : "";
        themeStatus.classList.toggle("empty", empty);
        byId("select-all-themes").disabled = count === pool?.choices.length;
        byId("clear-themes").disabled = empty;
        byId("shuffle-theme").hidden = !(count > 1);
        byId("preview").disabled = byId("save-settings").disabled = byId("confirm-save").disabled = empty;
        if (!sync) showSeries(currentSeries);
        applyTheme();
    }

    function showThemeMode(mode) {
        draft.themeMode = mode;
        pool = pools[mode];
        previousSelection = pool && draft[pool.key];
        for (const button of modes.children) button.setAttribute("aria-pressed", button.value === mode);
        byId("appearance").dataset.mode = mode;
        themes.setAttribute("role", mode === "fixed" ? "radiogroup" : "group");
        if (mode === "fixed" || !currentSeries) {
            const id = mode === "fixed" ? draft.theme : previewTheme.theme;
            currentSeries = themes.querySelector(`input[value="${id}"]`).name;
        }
        updatePicker();
    }
    for (const button of modes.children) {
        button.onclick = () => {
            if (draft.themeMode === button.value) return;
            if (pool && !draft[pool.key].length) draft[pool.key] = previousSelection;
            showThemeMode(button.value);
        };
    }

    function selectThemes(checked, items = pool.choices) {
        const { key, choices } = pool;
        draft[key] = choices.filter(id => items.includes(id) ? checked : draft[key].includes(id));
        updatePicker();
    }
    selectSeries.onchange = () => selectThemes(selectSeries.checked, Object.keys(core.themeSeries[currentSeries]));
    byId("select-all-themes").onclick = () => selectThemes(true);
    byId("clear-themes").onclick = () => selectThemes(false);
    themes.onchange = syncSeries.onchange = ({ target }) => {
        if (pool) return selectThemes(target.checked, [target.value]);
        draft.theme = target.value;
        applyTheme();
    };

    byId("shuffle-theme").onclick = () => applyTheme({ exclude: previewTheme.theme });

    function begin(profile, importing) {
        if (!themes.childElementCount) renderThemes();
        draft = profile;
        previewTheme = importing ? core.resolveTheme(draft) : pageTheme;
        currentSeries = null;
        showThemeMode(draft.themeMode);
    }

    function finish(save) {
        if (save) {
            commitTheme(previewTheme, draft.themeMode);
            schedule(pageTheme.next);
        }
        draft = null;
        if (!save) applyTheme();
    }

    return { begin, finish };
}
