(() => {
    "use strict";

    const { maps, mapPicker, rules, engine, ai, renderer, input, preferences } = NodeWars;
    const settings = preferences.read();
    const ui = { selected: null, target: null, drag: null, notice: null,
        mode: settings.ratio, paused: false, message: "" };
    const pending = [];
    const sideCount = document.getElementById("sideCount");
    const aiPace = document.getElementById("aiPace");
    const paceDialog = document.getElementById("paceDialog");
    const strategies = paceDialog.querySelectorAll("[data-pace]");
    const commandInterval = timingControl("commandInterval");
    const firstDelay = timingControl("firstDelay");
    const aiInterval = timingControl("aiInterval");
    const mapDialog = document.getElementById("mapDialog");
    const instructions = document.getElementById("instructions");
    const confirmRestart = document.getElementById("confirmRestart");
    const speed = document.getElementById("speed");
    const resume = document.getElementById("resume");
    const spectate = document.getElementById("spectate");
    const pauseButton = document.getElementById("pause");
    const clock = NodeWars.clock.create(step, render);
    let mapData;
    let map;
    let view;
    let controls;
    let state;
    let activeHash = "";
    let linkedMap;
    let schedule;
    let changed;
    let resumeAfterDialog = false;

    function remember(values) {
        Object.assign(settings, values);
        preferences.save(settings);
    }

    function draw() {
        view.update(state, ui);
        view.animate(state, clock.fraction);
    }

    function notify(text, seconds = 1.5) {
        ui.notice = { text, until: state.tick + rules.HZ * seconds * clock.speed };
    }

    function submit(from, to, action) {
        const order = {
            action, side: "blue", from, to,
            tick: state.tick, sequence: pending.length
        };
        if (ui.paused || state.result || state.spectator) return false;
        let army;
        if (action === "send") {
            order.ratio = ui.mode;
            army = rules.dispatch(state, map, order);
            if (!army) return false;
        } else {
            const error = rules.supplyError(state, map, order);
            if (error) {
                ui.message = error;
                return false;
            }
            if (action === "supply" && state.nodes[from].supply?.to === to) return true;
        }
        if (action !== "stop" && state.commandTicks) {
            // Accepted player orders wait for the next simulation step, even within one frame.
            const wait = pending.some(item => item.action !== "stop") ? state.commandTicks : rules.commandWait(state, "blue");
            if (wait) {
                ui.retryAt = state.tick + wait;
                return false;
            }
        }
        if (army) {
            if (pending.some(item => item.action === "send" && item.from === from)) return false;
            notify(`${from} → ${to}　已派出 ${army.troops} 兵`);
        }
        pending.push(order);
        clock.start();
        return true;
    }

    function step() {
        const orders = [...pending, ...ai.decide(state, map, schedule)];
        const events = engine.step(state, map, orders);
        pending.length = 0;
        for (const event of events) {
            if (event.type === "supply" && event.side === "blue") notify(`${event.from} → ${event.to}　持续派兵，双击 ${event.from} 停止`, 2);
            if (event.type === "stop" && event.side === "blue") notify(`${event.from} 已停止持续派兵`);
            if (event.type === "reject" && event.order.side === "blue") notify(event.error);
        }
        if (view.report(state, events, clock.speed)) changed = true;
        if (ui.retryAt && (ui.retryAt - state.tick) % (rules.HZ / 10) === 0) {
            if (state.tick >= ui.retryAt) ui.retryAt = null;
            changed = true;
        }
        if (ui.notice && state.tick >= ui.notice.until) {
            ui.notice = null;
            changed = true;
        }
        if (events.length || state.tick % rules.HZ === 0) changed = true;
        if (state.result || (ui.selected && state.nodes[ui.selected].owner !== "blue")) controls.clear();
        return state.result;
    }

    function render(fraction) {
        if (changed) view.update(state, ui);
        changed = false;
        view.animate(state, fraction);
        if (state.result) (spectate.hidden ? resume : spectate).focus();
    }

    function showSpeed() {
        speed.textContent = clock.speed + "×";
        speed.setAttribute("aria-pressed", clock.speed === 2);
        speed.setAttribute("aria-label", `对局倍速，当前 ${clock.speed} 倍`);
    }
    speed.onclick = () => {
        if (state.result || ui.paused) return;
        clock.toggle();
        showSpeed();
    };

    function loadMap(data) {
        clock.stop();
        controls?.clear();
        mapData = data;
        map = maps.build(graphlib, data);
        sideCount.hidden = map.id !== maps.firstMap.id;
        sideCount.value = Object.keys(map.spawns).length;
        const info = document.getElementById("mapInfo");
        info.hidden = !sideCount.hidden;
        info.textContent = `${map.nodes.length} 点 · ${sideCount.value} 方` + (map.config ? ` · 种子 ${map.config.seed}` : "");
        document.getElementById("chooseMap").setAttribute("aria-label", "选择地图，当前为" + map.name);
        view = renderer.create(map);
        controls = input.connect(map, ui, () => state, submit, draw, view, ratio => remember({ ratio }));
        restart();
    }

    function restart() {
        clock.reset();
        showSpeed();
        controls.clear();
        view.viewport.reset();
        pending.length = 0;
        if (map.id === maps.firstMap.id && Object.keys(map.spawns).length !== Number(sideCount.value)) {
            mapData = maps.getPreset(map.id, Number(sideCount.value));
            map.spawns = mapData.spawns;
            remember({ map: mapData });
        }
        state = engine.create(map, undefined, false, settings.commandInterval);
        schedule = settings.pace;
        ui.notice = null;
        changed = false;
        ui.paused = document.hidden;
        ui.mode = settings.ratio;
        draw();
    }

    function pause(value) {
        if (state.result || ui.paused === value) return;
        controls.clear();
        ui.paused = value;
        if (value) clock.stop();
        else if (state.tick || pending.length) clock.start();
        draw();
    }

    function openDialog(dialog) {
        resumeAfterDialog = !ui.paused;
        pause(true);
        dialog.returnValue = "";
        dialog.showModal();
    }

    function secondsText(seconds, id) {
        return seconds === 0 && id === "commandInterval" ? "不限制" : seconds + " 秒";
    }

    function timingControl(id) {
        const input = document.getElementById(id);
        const label = input.labels[0];
        const row = input.parentElement;
        row.append(document.getElementById("timingControl").content.cloneNode(true));
        const output = row.querySelector("output");
        const [minus, plus] = row.querySelectorAll("button");
        const [low, high] = row.querySelectorAll("span");
        const { min, max, step, seconds } = preferences.timings[id];
        minus.after(input);
        Object.assign(input, { min, max, step });
        output.setAttribute("for", id);
        low.textContent = secondsText(min, id);
        high.textContent = secondsText(max, id);
        minus.setAttribute("aria-label", `${label.textContent}减少 ${secondsText(step)}`);
        plus.setAttribute("aria-label", `${label.textContent}增加 ${secondsText(step)}`);

        function update() {
            const value = input.valueAsNumber;
            output.value = secondsText(value, id);
            input.setAttribute("aria-valuetext", output.value);
            minus.disabled = value <= min;
            plus.disabled = value >= max;
        }
        input.oninput = update;
        minus.onclick = () => { input.stepDown(); update(); };
        plus.onclick = () => { input.stepUp(); update(); };
        return {
            get value() { return seconds(input.valueAsNumber); },
            set value(value) { input.valueAsNumber = seconds(value); update(); }
        };
    }

    function readPace() {
        const selected = paceDialog.querySelector("[data-pace][aria-pressed=true]");
        return preferences.pace(firstDelay.value, aiInterval.value, selected.dataset.pace);
    }

    function selectStrategy(level) {
        for (const button of strategies) {
            const selected = button.dataset.pace === level;
            button.setAttribute("aria-pressed", selected);
            if (selected) document.getElementById("strategyHint").textContent = button.dataset.hint;
        }
    }

    function showPace() {
        const { pace } = settings;
        const name = [...strategies].find(button => button.dataset.pace === pace.level).textContent;
        aiPace.querySelector("span").textContent = name;
        aiPace.title = `对局设置 · 全局指令间隔${secondsText(settings.commandInterval, "commandInterval")} · 电脑${name}，` +
            `等待 ${secondsText(pace.first / rules.HZ)}，决策间隔 ${secondsText(pace.interval / rules.HZ)}`;
        aiPace.setAttribute("aria-label", aiPace.title);
    }

    for (const button of strategies) button.onclick = () => selectStrategy(button.dataset.pace);
    aiPace.onclick = () => {
        commandInterval.value = settings.commandInterval;
        firstDelay.value = settings.pace.first / rules.HZ;
        aiInterval.value = settings.pace.interval / rules.HZ;
        selectStrategy(settings.pace.level);
        document.getElementById("paceHint").textContent = state.result && !rules.canSpectate(state)
            ? "设置将在下一局生效。"
            : state.tick > schedule.first
                ? "修改电脑决策间隔后，从恢复对局时重新计时。开局等待从下一局生效。"
                : "首次派兵或设线后开始计时。决策间隔为 0 时，电脑每步决策，仍受全局冷却限制。";
        openDialog(paceDialog);
    };
    showPace();

    pauseButton.onclick = () => {
        pause(!ui.paused);
        if (ui.paused) resume.focus();
    };
    resume.onclick = () => {
        if (state.result) restart();
        else pause(false);
        pauseButton.focus();
    };
    spectate.onclick = () => {
        if (!engine.spectate(state)) return;
        ui.notice = null;
        view.viewport.reset();
        draw();
        clock.start();
        pauseButton.focus();
    };
    function requestRestart() {
        if (state.result || (!state.tick && !pending.length)) return restart();
        const mode = sideCount.hidden ? state.sides.length + " 方" : sideCount.selectedOptions[0].textContent;
        document.getElementById("restartHint").textContent = `当前对局将结束。重新开始「${map.name}」${mode}，各方初始兵力为 30。`;
        openDialog(confirmRestart);
    }
    function showMapDialog() {
        const running = !state.result && (state.tick || pending.length);
        document.getElementById("mapHint").textContent = running ? "开始新对局会结束当前对战" : "蓝点是你的出生点";
        openDialog(mapDialog);
    }
    function chooseMap() {
        mapPicker.prepare(mapData);
        showMapDialog();
    }
    document.getElementById("chooseMap").onclick = chooseMap;
    document.getElementById("otherMap").onclick = chooseMap;
    document.getElementById("restart").onclick = requestRestart;
    sideCount.onchange = requestRestart;
    document.getElementById("help").onclick = () => openDialog(instructions);
    const lanDialog = document.getElementById("lanDialog");
    const address = document.getElementById("lanAddress");
    const download = document.getElementById("lanDownload");
    if (document.body.hasAttribute("data-hosted")) {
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
    document.getElementById("lanEntry").onclick = () => openDialog(lanDialog);
    document.getElementById("mapLanEntry").onclick = () => lanDialog.showModal();
    document.getElementById("lanClose").onclick = () => lanDialog.close();
    lanDialog.onclose = () => {
        if (!mapDialog.open && resumeAfterDialog && !document.hidden) pause(false);
    };
    address.oninput = () => address.setCustomValidity("");
    document.getElementById("lanJoin").onsubmit = event => {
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
    function relayout() {
        controls.clear();
        view.layout();
        const focused = document.activeElement.dataset.node;
        if (focused) view.reveal(focused);
        draw();
    }
    window.addEventListener("resize", relayout);
    for (const dialog of [instructions, confirmRestart, paceDialog, mapDialog]) {
        dialog.onclose = () => {
            if (dialog.returnValue === "apply") {
                remember({ pace: readPace(), commandInterval: commandInterval.value });
                engine.setCommandInterval(state, settings.commandInterval);
                if (schedule.level === "hard" && settings.pace.level !== "hard") {
                    for (const side of state.sides) {
                        if (side !== "blue") pending.push(...ai.stopSupplies(state, side));
                    }
                }
                schedule = ai.reschedule(schedule, settings.pace, state.tick);
                showPace();
            }
            if (dialog.returnValue === "restart") return restart();
            if (dialog === mapDialog) {
                const selected = mapPicker.choice();
                const fromLink = selected === linkedMap;
                linkedMap = null;
                if (dialog.returnValue === "play") {
                    if (!fromLink) remember({ map: selected });
                    loadMap(selected);
                    activeHash = map.config ? "#" + new URLSearchParams(map.config) : "";
                    mapPicker.setHash(activeHash);
                    document.getElementById("chooseMap").focus();
                    return;
                }
                mapPicker.setHash(activeHash);
            }
            if (dialog === confirmRestart) sideCount.value = state.sides.length;
            if (resumeAfterDialog && !document.hidden) pause(false);
        };
    }
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
            resumeAfterDialog = false;
            pause(true);
        } else if (ui.paused && !document.querySelector("dialog[open]")) resume.focus();
    });
    const initial = mapPicker.restore(settings.map);
    loadMap(initial ?? settings.map);
    if (initial) activeHash = location.hash;
    if (!initial) showMapDialog();
    // Opening a bookmark on the same page can change only the fragment.
    window.addEventListener("hashchange", () => {
        if (document.querySelector("dialog[open]")) return mapPicker.setHash(activeHash);
        const data = mapPicker.restore(settings.map);
        if (!data || (!state.result && (state.tick || pending.length))) {
            linkedMap = data;
            return showMapDialog();
        }
        activeHash = location.hash;
        loadMap(data);
    });
})();
