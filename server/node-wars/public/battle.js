(() => {
    "use strict";

    const { renderer, input, rules, maps, feedback } = NodeWars;
    const byId = id => document.getElementById(id);

    // A LAN client only interpolates the server's snapshots. It never advances a local clock or AI.
    function create(room, side, send) {
        const map = maps.build(graphlib, room.map);
        const view = renderer.create(map, side);
        const ui = { mode: 50, side };
        let state, frame, received, opening, starts;
        const controls = input.connect(map, ui, () => state, submit, draw, view, () => {});
        byId("chooseMap").disabled = byId("aiPace").disabled = true;
        byId("aiPace").querySelector("span").textContent = "战况";
        byId("restart").textContent = "退出";
        byId("restart").onclick = () => {
            const dialog = byId("exitPrompt");
            dialog.returnValue = "";
            dialog.showModal();
        };
        byId("exitPrompt").onclose = () => {
            if (byId("exitPrompt").returnValue === "leave") send({ type: "leave" });
        };
        function submit(from, to, action) {
            if (state.result || state.spectator) return false;
            const wait = rules.commandWait(state, side);
            if (wait && action !== "stop") {
                ui.retryAt = state.tick + wait;
                return false;
            }
            const order = { side, tick: state.tick, action, from, to, ratio: ui.mode };
            if (action === "send") {
                if (!rules.dispatch(state, map, order)) return false;
            } else {
                ui.message = rules.supplyError(state, map, order);
                if (ui.message) return false;
            }
            return send({ type: "order", from, to, action, ratio: ui.mode });
        }

        function animate() {
            if (!state) return;
            const now = performance.now();
            const fraction = state.tick && !state.result ? Math.min(3, (now - received) * rules.HZ / 1000) : 0;
            view.animate(state, fraction);
            if (!state.tick) {
                const count = Math.max(0, Math.ceil((starts - now) / 1000));
                const text = count ? count + " 秒开战" : "开战";
                if (byId("phase").textContent !== text) byId("phase").textContent = text;
            }
        }

        function loop() {
            animate();
            if (!state.result) frame = requestAnimationFrame(loop);
        }

        function draw() {
            if (!state) return;
            view.update(state, ui);
            if (state.result) result();
            animate();
        }

        function status(players) {
            const host = players.find(p => p.host);
            const offline = players.filter(p => !p.online);
            byId("mapInfo").textContent = feedback.colors[side] + " · " + room.id;
            byId("connection").textContent = offline.length ? offline.map(p => feedback.colors[p.side]).join("、") + " 掉线" : "联机对战";
            byId("resume").onclick = () => send({ type: host.side === side ? "rematch" : "leave" });
            byId("resume").dataset.host = String(host.side === side);
            if (state?.result) result();
        }

        function result() {
            byId("resume").textContent = byId("resume").dataset.host === "true" ? "返回房间" : "退出房间";
            if (state.result !== "draw") {
                byId("headline").textContent = state.result === side ? "胜利" : "失败";
                byId("resultDetail").textContent = feedback.colors[state.result] + "占领全图";
            }
        }

        function resize() {
            controls.clear();
            view.layout();
            draw();
        }

        function update(data) {
            const first = !state;
            received = performance.now();
            starts = received + data.remaining;
            state = data.state;
            state.peak = data.peaks[side];
            state.defeatTick = data.defeats[side];
            state.spectator = !!state.defeatTick;
            if (state.result || (ui.selected && state.nodes[ui.selected].owner !== side)) controls.clear();
            if (ui.notice && state.tick >= ui.notice.until) ui.notice = null;
            if (!state.tick) ui.notice = { text: opening ?? "倒计时内可预选首令，开战时同时执行", until: 1 };
            for (const e of data.events) {
                if (e.type === "reject" && e.order.side === side) ui.notice = { text: e.error, until: state.tick + 30 };
                if (e.side === side && ["supply", "stop"].includes(e.type)) {
                    ui.notice = { text: e.type === "stop" ? e.from + " 已停派" : e.from + " → " + e.to + " 持续派兵", until: state.tick + 40 };
                }
            }
            view.report(state, data.events, 1);
            draw();
            if (first) loop();
        }

        window.addEventListener("resize", resize);
        return {
            update, status,
            opening(order) {
                opening = "首令已选 " + order.from + " → " + order.to + "，可重新选择";
                ui.notice = { text: opening, until: 1 };
                draw();
            },
            close() {
                cancelAnimationFrame(frame);
                window.removeEventListener("resize", resize);
                controls.clear();
                byId("exitPrompt").close();
                d3.select(window).on(".nodeWars", null);
                d3.select("#board").selectAll("*").remove();
            }
        };
    }

    NodeWars.battle = { create };
})();
