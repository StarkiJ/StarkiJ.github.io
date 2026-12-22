(() => {
    "use strict";

    const { maps, rules, engine, ai, renderer, input } = NodeWars;
    const map = maps.build(graphlib);
    const view = renderer.create(map);
    const ui = { selected: null, target: null, drag: null, supplying: false, notice: null,
        ratio: 50, paused: false, message: "" };
    const pending = [];
    const sideCount = document.getElementById("sideCount");
    const aiPace = document.getElementById("aiPace");
    const paceDialog = document.getElementById("paceDialog");
    const presets = paceDialog.querySelectorAll("[data-pace]");
    const firstDelay = document.getElementById("firstDelay");
    const aiInterval = document.getElementById("aiInterval");
    const controls = input.connect(map, ui, () => state, submit, draw, view);
    const instructions = document.getElementById("instructions");
    const confirmRestart = document.getElementById("confirmRestart");
    const stepMs = 1000 / rules.HZ;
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

    function submit(from, to, action = "send") {
        const order = {
            action, side: "blue", ratio: ui.ratio, from, to,
            tick: state.tick, sequence: pending.length
        };
        if (ui.paused) return false;
        if (action === "send") {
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
                if (event.type === "supply") notify(`${event.from} → ${event.to}　每秒输送，留守 1 兵`, 2);
                if (event.type === "stop") notify(`${event.from} 已停止输送`);
                if (event.type === "reject") notify(event.error);
            }
            if (cuts.length) notify(`补给中断　${cuts.join("、")}`, 3);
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
            if (ui.supplying && ui.target && state.nodes[ui.target].owner !== "blue") ui.target = null;
            frame = requestAnimationFrame(loop);
        }
        if (changed) view.update(state, ui);
        view.animate(state, elapsed / stepMs);
    }

    function restart() {
        stop();
        controls.clear();
        pending.length = 0;
        map.spawns = maps.starts[sideCount.value];
        state = engine.create(map);
        schedule = pace;
        ui.notice = null;
        elapsed = 0;
        ui.paused = document.hidden;
        ui.ratio = 50;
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
        return { first: firstDelay.valueAsNumber * rules.HZ, interval: aiInterval.valueAsNumber * rules.HZ };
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
        aiPace.title = `调整电脑操作速度（${name}）· 开局等待 ${pace.first / rules.HZ} 秒，行动间隔 ${pace.interval / rules.HZ} 秒`;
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
                : "从你首次派兵起计时。每台电脑每次最多派一批兵。";
        openDialog(paceDialog);
    };
    showPace();

    document.getElementById("pause").onclick = () => pause(!ui.paused);
    document.getElementById("resume").onclick = () => state.result ? restart() : pause(false);
    function requestRestart() {
        if (state.result || (!state.tick && !pending.length)) return restart();
        const mode = sideCount.selectedOptions[0].textContent;
        document.getElementById("restartHint").textContent = `当前对局将结束。重新开始「${mode}」，各方初始兵力为 30。`;
        openDialog(confirmRestart);
    }
    document.getElementById("restart").onclick = requestRestart;
    sideCount.onchange = requestRestart;
    document.getElementById("help").onclick = () => openDialog(instructions);
    window.matchMedia("(max-width: 640px)").addEventListener("change", () => {
        if (ui.drag) controls.clear();
        view.layout();
        draw();
    });
    for (const dialog of [instructions, confirmRestart, paceDialog]) {
        dialog.onclose = () => {
            if (dialog.returnValue === "apply") {
                pace = readPace();
                schedule = ai.reschedule(schedule, pace, state.tick);
                showPace();
            }
            if (dialog.returnValue === "restart") return restart();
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
    restart();
})();
