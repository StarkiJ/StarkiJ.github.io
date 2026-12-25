(() => {
    "use strict";

    const { rules, input, renderer } = NodeWars;
    const $ = id => document.getElementById(id);

    // A client owns its perspective and controls. Both clocks feed the same board.
    function create(map, ui, submit, rememberRatio) {
        const view = renderer.create(map, ui);
        const controls = input.connect(map, ui, submit, draw, view, rememberRatio);
        let dirty = true;
        let fraction = 0;
        for (const id of ["pause", "speed", "lanEntry", "help", "currentSide"]) $(id).hidden = !ui.canManage;
        $("chooseMap").disabled = $("aiPace").disabled = !ui.canManage;
        $("sideCount").hidden = !ui.canManage || map.id !== NodeWars.maps.firstMap.id;
        $("sideCount").value = Object.keys(map.spawns).length;
        $("mapInfo").hidden = !$("sideCount").hidden;

        function receive(state, events = [], speed = 1) {
            ui.state = state;
            ui.result = rules.playerResult(state, ui.spectator ? null : ui.side);
            if (ui.result || (ui.selected && state.nodes[ui.selected].owner !== ui.side)) controls.clear();
            if (view.report(state, events, speed) || state.tick % rules.HZ === 0 || ui.result) dirty = true;
            if (ui.retryAt && (state.tick >= ui.retryAt || state.tick % (rules.HZ / 10) === 0)) {
                if (state.tick >= ui.retryAt) ui.retryAt = null;
                dirty = true;
            }
            return ui.result;
        }

        function render(value) {
            fraction = value;
            if (dirty) view.update(ui.state);
            dirty = false;
            view.animate(ui.state, fraction);
        }

        function draw(value = fraction) {
            dirty = true;
            render(value);
        }

        function resize() {
            controls.clear();
            view.layout();
            const focused = document.activeElement.dataset.node;
            if (focused) view.reveal(focused);
            draw();
        }

        window.addEventListener("resize", resize);
        return {
            receive, render, draw, clear: controls.clear,
            spectate() {
                ui.spectator = true;
                ui.notice = null;
                view.viewport.reset();
                receive(ui.state);
                draw(0);
            },
            close() {
                window.removeEventListener("resize", resize);
                controls.clear();
                d3.select(window).on(".nodeWars", null);
                d3.select("#board").selectAll("*").remove();
            }
        };
    }

    NodeWars.game = { create };
})();
