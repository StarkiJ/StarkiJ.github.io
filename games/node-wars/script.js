(() => {
    "use strict";

    const { maps, rules, engine, ai, renderer, input } = NodeWars;
    const map = maps.build(graphlib);
    const view = renderer.create(map);
    const ui = { selected: null, target: null, drag: null, sent: null, ratio: 50, paused: false, message: "" };
    const pending = [];
    const controls = input.connect(map, ui, () => state, submit, draw, view);
    const instructions = document.getElementById("instructions");
    const confirmRestart = document.getElementById("confirmRestart");
    const stepMs = 1000 / rules.HZ;
    let state;
    let frame;
    let lastTime;
    let elapsed;
    let resumeAfterDialog = false;

    function draw() {
        view.update(state, ui);
        view.animate(state, elapsed / stepMs);
    }

    function submit(from, to) {
        const order = {
            action: "send", side: "blue", ratio: ui.ratio, from, to,
            tick: state.tick, sequence: pending.length
        };
        const army = rules.dispatch(state, map, order);
        if (ui.paused || !army || pending.some(item => item.from === from)) return false;
        pending.push(order);
        ui.sent = army;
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
            const orders = [...pending, ...ai.decide(state, map)];
            const events = engine.step(state, map, orders);
            if (ui.sent && state.tick - ui.sent.start >= rules.HZ * 1.5) {
                ui.sent = null;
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

    function restart() {
        stop();
        controls.clear();
        pending.length = 0;
        state = engine.create(map);
        ui.sent = null;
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

    document.getElementById("pause").onclick = () => pause(!ui.paused);
    document.getElementById("resume").onclick = () => state.result ? restart() : pause(false);
    document.getElementById("restart").onclick = () => {
        if (state.result || (!state.tick && !pending.length)) restart();
        else openDialog(confirmRestart);
    };
    document.getElementById("help").onclick = () => openDialog(instructions);
    window.matchMedia("(max-width: 640px)").addEventListener("change", () => {
        if (ui.drag) controls.clear();
        view.layout();
        draw();
    });
    for (const dialog of [instructions, confirmRestart]) {
        dialog.onclose = () => {
            if (dialog.returnValue === "restart") restart();
            else if (resumeAfterDialog && !document.hidden) pause(false);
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
