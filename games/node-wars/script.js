(() => {
    "use strict";

    const { maps, mapPicker, rules, engine, ai, renderer, input } = NodeWars;
    const ui = { selected: null, target: null, drag: null, notice: null,
        mode: 50, paused: false, message: "" };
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
    const stepMs = 1000 / rules.HZ;
    let map;
    let view;
    let controls;
    let state;
    let pace = ai.paces.normal;
    let schedule;
    let frame;
    let lastTime;
    let elapsed;
    let resumeAfterDialog = false;

    function draw() {
        view.update(state, ui);
        view.animate(state, elapsed / stepMs);
    }

    function notify(text, seconds = 1.5) {
        ui.notice = { text, until: state.tick + rules.HZ * seconds };
    }

    function submit(from, to, action) {
        const order = {
            action, side: "blue", from, to,
            tick: state.tick, sequence: pending.length
        };
        if (ui.paused) return false;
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
        if (!frame) start();
        return true;
    }

    function start() {
        lastTime = performance.now();
        frame = requestAnimationFrame(loop);
    }

    function stop() {
        cancelAnimationFrame(frame);
        frame = null;
    }

    function loop(time) {
        elapsed += Math.max(0, time - lastTime);
        lastTime = time;
        let changed = false;
        while (elapsed >= stepMs && !state.result) {
            const orders = [...pending, ...ai.decide(state, map, schedule)];
            const events = engine.step(state, map, orders);
            const cuts = [];
            for (const event of events) {
                if (event.type === "cut") cuts.push(`${event.from} → ${event.to}`);
                if (event.type === "supply") notify(`${event.from} → ${event.to}　持续派兵，每秒留 1 兵`, 2);
                if (event.type === "stop") notify(`${event.from} 已停止持续派兵`);
                if (event.type === "reject") notify(event.error);
            }
            if (cuts.length) notify(`起点失守，派兵中断　${cuts.join("、")}`, 3);
            if (ui.notice && state.tick >= ui.notice.until) {
                ui.notice = null;
                changed = true;
            }
            pending.length = 0;
            elapsed -= stepMs;
            if (events.length || state.tick % rules.HZ === 0) changed = true;
        }
        if (state.result) {
            controls.clear();
            elapsed = 0;
            stop();
        } else {
            if (ui.selected && state.nodes[ui.selected].owner !== "blue") controls.clear();
            frame = requestAnimationFrame(loop);
        }
        if (changed) view.update(state, ui);
        view.animate(state, elapsed / stepMs);
    }

    function loadMap(data) {
        stop();
        controls?.clear();
        map = maps.build(graphlib, data);
        sideCount.hidden = map.id !== maps.firstMap.id;
        sideCount.value = Object.keys(map.spawns).length;
        const info = document.getElementById("mapInfo");
        info.hidden = !sideCount.hidden;
        info.textContent = `${map.nodes.length} 点 · ${sideCount.value} 方` + (map.config ? ` · 种子 ${map.config.seed}` : "");
        document.getElementById("chooseMap").setAttribute("aria-label", "选择地图，当前为" + map.name);
        view = renderer.create(map);
        controls = input.connect(map, ui, () => state, submit, draw, view);
        restart();
    }

    function restart() {
        stop();
        controls.clear();
        pending.length = 0;
        if (map.id === maps.firstMap.id) map.spawns = maps.starts[sideCount.value];
        state = engine.create(map);
        schedule = pace;
        ui.notice = null;
        elapsed = 0;
        ui.paused = document.hidden;
        ui.mode = 50;
        draw();
    }

    function pause(value) {
        if (state.result || ui.paused === value) return;
        controls.clear();
        ui.paused = value;
        if (value) stop();
        else if (state.tick || pending.length) start();
        draw();
    }

    function openDialog(dialog) {
        resumeAfterDialog = !ui.paused;
        pause(true);
        dialog.returnValue = "";
        dialog.showModal();
    }

    function readPace() {
        const first = firstDelay.valueAsNumber * rules.HZ;
        const interval = aiInterval.valueAsNumber * rules.HZ;
        return Object.values(ai.paces).find(p => p.first === first && p.interval === interval)
            ?? { first, interval, level: "normal" };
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
        const name = [...presets].find(button => matchesPreset(button, pace))?.textContent ?? "自定义";
        aiPace.querySelector("span").textContent = name;
        aiPace.title = `调整电脑难度与速度（${name}）· 开局等待 ${pace.first / rules.HZ} 秒，行动间隔 ${pace.interval / rules.HZ} 秒`;
        aiPace.setAttribute("aria-label", aiPace.title);
    }

    for (const button of presets) button.onclick = () => fillPace(ai.paces[button.dataset.pace]);
    paceDialog.oninput = previewPace;
    aiPace.onclick = () => {
        fillPace(pace);
        document.getElementById("paceHint").textContent = state.result
            ? "设置将在下一局生效。"
            : state.tick > schedule.first
                ? "修改间隔后，从继续对战时重新计时。开局等待从下一局生效。"
                : "从你首次派兵或设好路线起计时。每台电脑每次最多派一批兵。";
        openDialog(paceDialog);
    };
    showPace();

    document.getElementById("pause").onclick = () => pause(!ui.paused);
    document.getElementById("resume").onclick = () => state.result ? restart() : pause(false);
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
        mapPicker.prepare(map);
        showMapDialog();
    }
    document.getElementById("chooseMap").onclick = chooseMap;
    document.getElementById("otherMap").onclick = chooseMap;
    document.getElementById("restart").onclick = requestRestart;
    sideCount.onchange = requestRestart;
    document.getElementById("help").onclick = () => openDialog(instructions);
    function relayout() {
        if (ui.drag) controls.clear();
        view.layout();
        draw();
    }
    window.matchMedia("(max-width: 640px)").addEventListener("change", relayout);
    window.matchMedia("(max-height: 760px)").addEventListener("change", relayout);
    for (const dialog of [instructions, confirmRestart, paceDialog, mapDialog]) {
        dialog.onclose = () => {
            if (dialog.returnValue === "apply") {
                pace = readPace();
                schedule = ai.reschedule(schedule, pace, state.tick);
                showPace();
            }
            if (dialog.returnValue === "restart") return restart();
            if (dialog.returnValue === "play") {
                loadMap(mapPicker.choice());
                mapPicker.save(map);
                return;
            }
            if (dialog === mapDialog) mapPicker.save(map);
            if (dialog === confirmRestart) sideCount.value = state.sides.length;
            if (resumeAfterDialog && !document.hidden) pause(false);
        };
    }
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
            resumeAfterDialog = false;
            pause(true);
        }
    });
    const initial = mapPicker.restore();
    loadMap(initial ?? maps.firstMap);
    if (!initial) showMapDialog();
    // Opening a bookmark on the same page can change only the fragment.
    window.addEventListener("hashchange", () => {
        if (document.querySelector("dialog[open]")) return mapPicker.save(map);
        const data = mapPicker.restore();
        if (!data || (!state.result && (state.tick || pending.length))) return showMapDialog();
        loadMap(data);
    });
})();
