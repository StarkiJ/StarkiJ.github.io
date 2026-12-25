(() => {
    "use strict";

    const { maps, mapPicker, pacePicker, rules, Match, preferences } = NodeWars;
    const $ = id => document.getElementById(id);
    const settings = preferences.read();
    const paceDialog = $("paceDialog");
    const aiPace = $("aiPace");
    const confirmRestart = $("confirmRestart");
    const speed = $("speed");
    const resume = $("resume");
    const spectate = $("spectate");
    const pauseButton = $("pause");
    const clock = NodeWars.clock.create(step, render);
    let ui, mapData, match, game;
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

    function loadMap(data, side) {
        document.body.classList.add("playing");
        clock.reset();
        game?.close();
        const map = data === mapData ? match.map : maps.build(graphlib, data);
        mapData = data;
        ui = { side, canManage: true, paused: document.hidden, spectator: false, mode: settings.ratio };
        match = new Match(map, { players: [side], pace: settings.pace, commandInterval: settings.commandInterval });
        game = NodeWars.game.create(map, ui, submit, ratio => remember({ ratio }));
        $("mapInfo").textContent = `${map.nodes.length} 点 · ${match.state.sides.length} 方` + (map.config ? ` · 种子 ${map.config.seed}` : "");
        const sideName = NodeWars.feedback.colors[ui.side];
        $("chooseMap").setAttribute("aria-label", "选择地图与阵营，当前为" + map.name + "，" + sideName);
        $("currentSide").className = ui.side;
        $("currentSide").textContent = sideName;
        showSpeed();
        game.receive(match.state);
        game.draw();
    }

    function backToMenu() {
        clock.reset();
        game.close();
        ui = game = match = mapData = null;
        mapPicker.setHash();
        document.body.classList.remove("playing");
        $("startGame").focus();
    }

    function pause(value) {
        if (!ui || ui.result || ui.paused === value) return;
        game.clear();
        ui.paused = value;
        if (value) clock.stop();
        else if (match.started) clock.start();
        game.draw();
    }

    function openDialog(dialog, onClose) {
        const nested = !!document.querySelector("dialog[open]");
        if (!nested) {
            resumeAfterDialog = ui && !ui.paused;
            pause(true);
        }
        dialog.returnValue = "";
        dialog.addEventListener("close", () => {
            onClose?.(dialog.returnValue);
            if (!nested && resumeAfterDialog && !document.hidden) pause(false);
        }, { once: true });
        dialog.showModal();
    }

    function showPace() {
        const { strategy, command, first, interval } = pacePicker.describe(settings);
        aiPace.querySelector("span").textContent = strategy;
        aiPace.title = `对局设置 · 全局指令间隔${command} · 电脑${strategy}，等待 ${first}，决策间隔 ${interval}`;
        aiPace.setAttribute("aria-label", aiPace.title);
    }

    $("menuSettings").onclick = aiPace.onclick = () => {
        const hint = !ui || (ui.result && !rules.canSpectate(match.state, ui.side))
            ? "设置将在下一局生效。"
            : match.state.tick > match.pace.first
                ? "修改电脑决策间隔后，从恢复对局时重新计时。开局等待从下一局生效。"
                : "首次派兵或设线后开始计时。决策间隔为 0 时，电脑每步决策，仍受全局冷却限制。";
        pacePicker.prepare(settings, hint);
        openDialog(paceDialog, action => {
            if (action !== "apply") return;
            remember(pacePicker.choice());
            match?.configure(settings);
            showPace();
        });
    };

    pauseButton.onclick = () => {
        pause(!ui.paused);
        if (ui.paused) resume.focus();
    };
    resume.onclick = () => {
        if (ui.result) loadMap(mapData, ui.side);
        else pause(false);
        pauseButton.focus();
    };
    spectate.onclick = () => {
        if (ui.result !== "defeat" || !rules.canSpectate(match.state, ui.side)) return;
        game.spectate();
        clock.start();
        pauseButton.focus();
    };
    function exitMatch(menu) {
        const finish = menu ? backToMenu : () => loadMap(mapData, ui.side);
        if (!match.started || ui.result) return finish();
        $("restartTitle").textContent = menu ? "返回主菜单？" : "重新开始对局？";
        $("restartHint").textContent = `当前「${mapData.name}」对局将结束，进度不会保留。`;
        const confirm = confirmRestart.querySelector(".primary");
        confirm.textContent = menu ? "返回主菜单" : "重新开始";
        openDialog(confirmRestart, action => {
            if (action === "confirm") finish();
        });
    }
    $("restart").onclick = () => exitMatch(false);
    $("toMenu").onclick = () => exitMatch(true);

    NodeWars.menu.connect({
        settings, openDialog,
        current: () => ({ map: mapData, side: ui?.side, running: match?.started && !ui.result }),
        start(map, side, setup, fromLink) {
            // Bookmarks override the map for one match without replacing the saved choice.
            remember(fromLink ? setup : { ...setup, map, side });
            showPace();
            loadMap(map, side);
        }
    });

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
            resumeAfterDialog = false;
            pause(true);
        } else if (ui?.paused && !document.querySelector("dialog[open]")) resume.focus();
    });
})();
