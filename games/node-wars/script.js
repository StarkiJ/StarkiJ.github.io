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
    const presets = paceDialog.querySelectorAll("[data-pace]");
    const firstDelay = document.getElementById("firstDelay");
    const aiInterval = document.getElementById("aiInterval");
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
        if (action === "send") {
            order.ratio = ui.mode;
            const army = rules.dispatch(state, map, order);
            if (!army || pending.some(item => item.action === "send" && item.from === from)) return false;
            notify(`${from} → ${to}　已派出 ${army.troops} 兵`);
        } else {
            const error = rules.supplyError(state, map, order);
            if (error) {
                ui.message = error;
                return false;
            }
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
            if (event.type === "supply") notify(`${event.from} → ${event.to}　持续派兵，双击 ${event.from} 停止`, 2);
            if (event.type === "stop") notify(`${event.from} 已停止持续派兵`);
            if (event.type === "reject") notify(event.error);
        }
        if (view.report(state, events, clock.speed)) changed = true;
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
        state = engine.create(map);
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

    function readPace() {
        return preferences.pace(firstDelay.valueAsNumber, aiInterval.valueAsNumber);
    }

    function matchesPreset(button, value) {
        const preset = ai.paces[button.dataset.pace];
        return preset.first === value.first && preset.interval === value.interval;
    }

    function previewPace() {
        const value = readPace();
        for (const input of [firstDelay, aiInterval]) {
            const seconds = input.value + " 秒";
            paceDialog.querySelector(`output[for="${input.id}"]`).value = seconds;
            input.setAttribute("aria-valuetext", seconds);
        }
        for (const button of presets) button.setAttribute("aria-pressed", matchesPreset(button, value));
    }

    function fillPace(value) {
        firstDelay.value = value.first / rules.HZ;
        aiInterval.value = value.interval / rules.HZ;
        previewPace();
    }

    function showPace() {
        const { pace } = settings;
        const name = [...presets].find(button => matchesPreset(button, pace))?.textContent ?? "自定义";
        aiPace.querySelector("span").textContent = name;
        aiPace.title = `调整电脑难度与速度（${name}）· 开局等待 ${pace.first / rules.HZ} 秒，行动间隔 ${pace.interval / rules.HZ} 秒`;
        aiPace.setAttribute("aria-label", aiPace.title);
    }

    for (const button of presets) button.onclick = () => fillPace(ai.paces[button.dataset.pace]);
    paceDialog.oninput = previewPace;
    aiPace.onclick = () => {
        fillPace(settings.pace);
        document.getElementById("paceHint").textContent = state.result && !rules.canSpectate(state)
            ? "设置将在下一局生效。"
            : state.tick > schedule.first
                ? "修改间隔后，从恢复对局时重新计时。开局等待从下一局生效。"
                : "从你首次派兵或设好路线起计时。每台电脑每次最多派一批兵。";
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
                remember({ pace: readPace() });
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
