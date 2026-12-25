(() => {
    "use strict";

    const { rules, maps, feedback } = NodeWars;
    const $ = id => document.getElementById(id);

    function connect(handle, notice) {
        let socket, retry = 0;
        const url = new URL("/ws", location.href);
        url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
        function open() {
            socket = new WebSocket(url);
            socket.onmessage = event => {
                retry = 0;
                handle(JSON.parse(event.data));
            };
            socket.onclose = () => {
                document.body.classList.add("offline");
                $("createRoom").disabled = true;
                $("connection").textContent = "连接中断，正在重连…";
                setTimeout(open, Math.min(4000, 300 * 2 ** retry++));
            };
        }
        open();
        return data => {
            if (socket.readyState !== WebSocket.OPEN) {
                notice("连接已断开，正在尝试恢复");
                return false;
            }
            socket.send(JSON.stringify(data));
            return true;
        };
    }

    function play(room, side, send) {
        const map = maps.build(graphlib, room.map);
        const ui = { side, mode: 50, canManage: false };
        const game = NodeWars.game.create(map, ui, submit);
        let frame, received, starts;
        const dialog = $("exitPrompt");
        $("restart").textContent = "退出";
        $("restart").onclick = () => { dialog.returnValue = ""; dialog.showModal(); };
        dialog.onclose = () => { if (dialog.returnValue === "leave") send({ type: "leave" }); };
        $("aiPace").querySelector("span").textContent = "战况";
        $("mapInfo").textContent = feedback.colors[side] + " · " + room.id;

        function submit(command) {
            const checked = rules.prepareOrder(ui.state, map, side, command);
            if (checked.order && !send({ type: "order", ...command })) return { error: "连接中断" };
            return checked;
        }

        function animate() {
            if (ui.result) return;
            const now = performance.now();
            if (ui.state.tick) game.render(Math.min(3, (now - received) * rules.HZ / 1000));
            else {
                const count = Math.max(0, Math.ceil((starts - now) / 1000));
                const text = count ? count + " 秒开战" : "开战";
                if ($("phase").textContent !== text) $("phase").textContent = text;
            }
            frame = requestAnimationFrame(animate);
        }

        return {
            status(players) {
                const host = players.some(p => p.host && p.side === side);
                const offline = players.filter(p => !p.online);
                $("connection").textContent = offline.length ? offline.map(p => feedback.colors[p.side]).join("、") + " 掉线" : "联机对战";
                $("resume").onclick = () => send({ type: host ? "rematch" : "leave" });
                ui.endAction = host ? "返回房间" : "退出房间";
                if (ui.result) game.draw();
            },
            update({ state, remaining, events }) {
                received = performance.now();
                starts = received + remaining;
                if (!state.tick) ui.notice ??= { text: "倒计时内可预选首令，开战时同时执行", until: 1 };
                ui.spectator = !state.result && Object.hasOwn(state.defeats, side);
                game.receive(state, events);
                game.draw(0);
                if (!frame) animate();
            },
            opening(order) {
                ui.notice = { text: "首令已选 " + order.from + " → " + order.to + "，可重新选择", until: 1 };
                game.draw();
            },
            close() {
                cancelAnimationFrame(frame);
                dialog.close();
                game.close();
            }
        };
    }

    NodeWars.remote = { connect, play };
})();
