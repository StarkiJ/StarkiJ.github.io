(() => {
    "use strict";

    const { maps, mapPicker, pacePicker, rules, Match, preferences } = NodeWars;
    const $ = id => document.getElementById(id);
    const settings = preferences.read();
    const sideCount = $("sideCount");
    const aiPace = $("aiPace");
    const mapDialog = $("mapDialog");
    const confirmRestart = $("confirmRestart");
    const lanDialog = $("lanDialog");
    const speed = $("speed");
    const resume = $("resume");
    const spectate = $("spectate");
    const pauseButton = $("pause");
    const clock = NodeWars.clock.create(step, render);
    let ui, mapData, match, game;
    let activeHash = "";
    let linkedMap;
    let resumeAfterDialog = false;

    function remember(values) {
        Object.assign(settings, values);
        preferences.save(settings);
    }

    function submit(command) {
        const checked = match.submit(ui.side, command);
        if (checked.army) {
            const { from, to, troops } = checked.army;
            ui.notice = { text: `${from} → ${to}　已派出 ${troops} 兵`,
                until: match.state.tick + rules.HZ * 1.5 * clock.speed };
        }
        if (checked.order) clock.start();
        return checked;
    }

    function step() {
        return game.receive(match.state, match.step(), clock.speed);
    }

    function render(fraction) {
        game.render(fraction);
        if (ui.result) (spectate.hidden ? resume : spectate).focus();
    }

    function showSpeed() {
        speed.textContent = clock.speed + "×";
        speed.setAttribute("aria-pressed", clock.speed === 2);
        speed.setAttribute("aria-label", `对局倍速，当前 ${clock.speed} 倍`);
    }
    speed.onclick = () => {
        if (ui.result || ui.paused) return;
        clock.toggle();
        showSpeed();
    };

    function loadMap(data, preferred = settings.side) {
        clock.reset();
        game?.close();
        const map = data === mapData ? match.map : maps.build(graphlib, data);
        mapData = data;
        const side = rules.selectSide(data, preferred);
        ui = { side, canManage: true, paused: document.hidden, spectator: false, mode: settings.ratio };
        match = new Match(map, { players: [side], pace: settings.pace, commandInterval: settings.commandInterval });
        game = NodeWars.game.create(map, ui, submit, ratio => remember({ ratio }));
        $("mapInfo").textContent = `${map.nodes.length} 点 · ${sideCount.value} 方` + (map.config ? ` · 种子 ${map.config.seed}` : "");
        const sideName = NodeWars.feedback.colors[ui.side];
        $("chooseMap").setAttribute("aria-label", "选择地图与阵营，当前为" + map.name + "，" + sideName);
        $("currentSide").className = ui.side;
        $("currentSide").textContent = sideName;
        showSpeed();
        game.receive(match.state);
        game.draw();
    }

    function restart() {
        if (!sideCount.hidden && match.state.sides.length !== Number(sideCount.value)) {
            const map = maps.getPreset(mapData.id, Number(sideCount.value));
            remember({ map, side: rules.selectSide(map, ui.side) });
            return loadMap(map);
        }
        loadMap(mapData, ui.side);
    }

    function pause(value) {
        if (ui.result || ui.paused === value) return;
        game.clear();
        ui.paused = value;
        if (value) clock.stop();
        else if (match.started) clock.start();
        game.draw();
    }

    function openDialog(dialog) {
        resumeAfterDialog = !ui.paused;
        pause(true);
        dialog.returnValue = "";
        dialog.showModal();
    }

    function showPace() {
        const { strategy, command, first, interval } = pacePicker.describe(settings);
        aiPace.querySelector("span").textContent = strategy;
        aiPace.title = `对局设置 · 全局指令间隔${command} · 电脑${strategy}，等待 ${first}，决策间隔 ${interval}`;
        aiPace.setAttribute("aria-label", aiPace.title);
    }

    aiPace.onclick = () => {
        const hint = ui.result && !rules.canSpectate(match.state, ui.side)
            ? "设置将在下一局生效。"
            : match.state.tick > match.pace.first
                ? "修改电脑决策间隔后，从恢复对局时重新计时。开局等待从下一局生效。"
                : "首次派兵或设线后开始计时。决策间隔为 0 时，电脑每步决策，仍受全局冷却限制。";
        pacePicker.prepare(settings, hint);
        openDialog($("paceDialog"));
    };
    showPace();

    pauseButton.onclick = () => {
        pause(!ui.paused);
        if (ui.paused) resume.focus();
    };
    resume.onclick = () => {
        if (ui.result) restart();
        else pause(false);
        pauseButton.focus();
    };
    spectate.onclick = () => {
        if (ui.result !== "defeat" || !rules.canSpectate(match.state, ui.side)) return;
        game.spectate();
        clock.start();
        pauseButton.focus();
    };
    function requestRestart() {
        if (ui.result || !match.started) return restart();
        const mode = sideCount.hidden ? match.state.sides.length + " 方" : sideCount.selectedOptions[0].textContent;
        $("restartHint").textContent = `当前对局将结束。重新开始「${mapData.name}」${mode}，各方初始兵力为 30。`;
        openDialog(confirmRestart);
    }
    function showMapDialog() {
        const running = !ui.result && match.started;
        $("mapHint").textContent = running ? "开始新对局会结束当前对战" : "阵营旁的字母是出生点";
        openDialog(mapDialog);
    }
    $("chooseMap").onclick = $("otherMap").onclick = () => {
        mapPicker.prepare(mapData, ui.side);
        showMapDialog();
    };
    $("restart").onclick = requestRestart;
    sideCount.onchange = requestRestart;
    $("help").onclick = () => openDialog($("instructions"));
    const address = $("lanAddress");
    const download = $("lanDownload");
    if (new URLSearchParams(location.search).has("solo")) {
        download.href = "./";
        download.target = "_blank";
        download.textContent = "打开本机联机大厅";
        download.previousElementSibling.textContent = "服务器已经运行，可以直接进入大厅。";
    } else if (location.protocol === "file:") {
        const local = download.cloneNode();
        local.removeAttribute("id");
        local.href = "../../server/node-wars/dist/NodeWarsServer.exe";
        local.textContent = "使用本地构建的 EXE";
        download.after(local);
    }
    $("lanEntry").onclick = () => openDialog(lanDialog);
    $("mapLanEntry").onclick = () => lanDialog.showModal();
    $("lanClose").onclick = () => lanDialog.close();
    address.oninput = () => address.setCustomValidity("");
    $("lanJoin").onsubmit = event => {
        event.preventDefault();
        // Navigate to the host's copy so an HTTPS page never opens an insecure WebSocket.
        const text = address.value.trim();
        try {
            const url = new URL(/^https?:\/\//i.test(text) ? text : "http://" + text);
            const room = url.searchParams.get("room");
            if (!/^(localhost|(?:\d{1,3}\.){3}\d{1,3})$/.test(url.hostname) ||
                url.username || url.password || !["/", "/games/node-wars/"].includes(url.pathname) ||
                url.port === "0" || (room && !/^\d{6}$/.test(room))) throw Error();
            if (!url.port && !/^https?:\/\//i.test(text)) url.port = "3000";
            window.open(url.origin + "/" + (room ? "?room=" + room : ""), "_blank", "noopener,noreferrer");
        } catch {
            address.setCustomValidity("请输入房主提供的 IPv4 地址和端口，或完整邀请链接");
            address.reportValidity();
        }
    };
    for (const dialog of document.querySelectorAll("dialog")) {
        dialog.onclose = () => {
            if (dialog.returnValue === "apply") {
                remember(pacePicker.choice());
                match.configure(settings);
                showPace();
            }
            if (dialog.returnValue === "restart") return restart();
            if (dialog === mapDialog) {
                const selected = mapPicker.choice();
                const fromLink = selected === linkedMap;
                linkedMap = null;
                if (dialog.returnValue === "play") {
                    const side = mapPicker.side();
                    if (!fromLink) remember({ map: selected, side });
                    loadMap(selected, side);
                    activeHash = selected.config ? "#" + new URLSearchParams(selected.config) : "";
                    mapPicker.setHash(activeHash);
                    $("chooseMap").focus();
                    return;
                }
                mapPicker.setHash(activeHash);
            }
            if (dialog === confirmRestart) sideCount.value = match.state.sides.length;
            if (!mapDialog.open && resumeAfterDialog && !document.hidden) pause(false);
        };
    }
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
            resumeAfterDialog = false;
            pause(true);
        } else if (ui.paused && !document.querySelector("dialog[open]")) resume.focus();
    });
    const initial = mapPicker.restore(settings.map, settings.side);
    loadMap(initial ?? settings.map);
    if (initial) activeHash = location.hash;
    else showMapDialog();
    // Opening a bookmark on the same page can change only the fragment.
    window.addEventListener("hashchange", () => {
        if (document.querySelector("dialog[open]")) return mapPicker.setHash(activeHash);
        const data = mapPicker.restore(settings.map, settings.side);
        if (!data || (!ui.result && match.started)) {
            linkedMap = data;
            return showMapDialog();
        }
        activeHash = location.hash;
        loadMap(data);
    });
})();
