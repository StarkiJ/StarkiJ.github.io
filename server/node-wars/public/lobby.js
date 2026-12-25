(() => {
    "use strict";

    const $ = id => document.getElementById(id);
    const params = new URLSearchParams(location.search);
    const code = params.get("room");
    let setup;
    const key = "node-wars.lan.seat";
    let seat, room, battle, noticeTimer, invited = /^\d{6}$/.test(code);
    const name = $("nickname");
    const number = $("roomNumber");
    const mapDialog = $("mapDialog");
    const paceDialog = $("paceDialog");
    const { pacePicker, mapPicker } = NodeWars;
    const { colors } = NodeWars.feedback;
    try {
        name.value = localStorage.getItem("node-wars.name") || "";
        const saved = JSON.parse(sessionStorage.getItem(key));
        if (saved?.id === code) seat = saved;
    } catch { /* Storage is optional. */ }
    if (!name.value) name.value = "玩家" + Math.floor(1000 + Math.random() * 9000);
    if (invited) number.value = code;
    $("licenses").href = "/licenses.txt";
    $("playMap").textContent = "确认地图";
    if (!code && params.has("setup")) {
        try { setup = JSON.parse(params.get("setup")); }
        catch { notice("无法读取对局设置，请重新选择。"); }
        if (setup) $("createRoom").textContent = "按配置建房";
    }
    $("mapTitle").textContent = "选择地图";
    $("replayHint").textContent = "所有玩家共用房主选择的地图和种子。";
    $("mapHint").textContent = "改图后需要重新准备";

    function notice(text) {
        clearTimeout(noticeTimer);
        $("lanMessage").textContent = text;
        $("lanMessage").hidden = !text;
        if (text) noticeTimer = setTimeout(() => { $("lanMessage").hidden = true; }, 4500);
    }

    const send = NodeWars.remote.connect(handle, notice);

    function enter(type, id) {
        if (!name.value.trim()) return name.focus();
        try { localStorage.setItem("node-wars.name", name.value); } catch { /* optional */ }
        send({ type, name: name.value, id, setup: type === "create" ? setup : undefined });
    }

    function invite() {
        const origin = $("network").value;
        if (!origin) return;
        const url = origin + "/" + (room ? "?room=" + room.id : "");
        if ($("inviteAddress").value === url) return;
        $("inviteAddress").value = url;
        $("inviteTitle").textContent = room ? "邀请朋友加入房间" : "邀请朋友进入大厅";
        $("inviteHint").textContent = /^http:\/\/127\./.test(origin)
            ? "未检测到局域网地址。请连接局域网后重新启动服务器。"
            : "手机用相机扫码。电脑可直接打开邀请链接，也可以输入 " + new URL(origin).host +
                (room ? "，再选择房间 " + room.id + "。" : " 进入大厅。");
        const qr = qrcode(0, "M");
        qr.addData(url);
        qr.make();
        const canvas = $("inviteQR");
        const ctx = canvas.getContext("2d");
        const scale = 8;
        canvas.width = canvas.height = (qr.getModuleCount() + 8) * scale;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.translate(4 * scale, 4 * scale);
        qr.renderTo2dContext(ctx, scale);
    }

    $("copyInvite").onclick = async () => {
        const field = $("inviteAddress");
        try {
            await navigator.clipboard.writeText(field.value);
        } catch {
            field.select();
            let copied = false;
            try { copied = document.execCommand("copy"); } catch { /* Keep the selection. */ }
            if (!copied) return notice("链接已选中，请手动复制");
        }
        notice("邀请链接已复制");
    };
    $("inviteAddress").onclick = event => event.target.select();
    $("network").onchange = invite;
    $("createRoom").onclick = () => enter("create");
    $("joinRoom").onsubmit = event => { event.preventDefault(); enter("join", number.value); };
    $("leaveRoom").onclick = () => send({ type: "leave" });
    $("roomMap").onclick = () => {
        mapPicker.prepare(room.map);
        mapDialog.returnValue = "";
        mapDialog.showModal();
    };
    mapDialog.onclose = () => {
        if (room && mapDialog.returnValue === "play") changeMap(mapPicker.choice());
    };
    function changeMap(data) {
        send({ type: "map", map: NodeWars.generator.recipe(data) });
    }
    $("roomSides").onchange = () => changeMap(NodeWars.maps.getPreset(room.map.id, Number($("roomSides").value)));
    $("roomPace").onclick = () => {
        pacePicker.prepare(room, "开局等待从倒计时结束后起算。决策间隔为 0 时，电脑每步决策，仍受全局指令间隔限制。");
        paceDialog.showModal();
    };
    paceDialog.onclose = () => {
        if (room && paceDialog.returnValue === "apply") send({ type: "settings", ...pacePicker.choice() });
    };

    function list(rooms) {
        $("roomList").replaceChildren();
        if (!rooms.length) $("roomList").textContent = "暂无房间，创建一个邀请朋友吧。";
        for (const item of rooms) {
            const button = document.createElement("button");
            const status = item.playing ? "对战中" : item.count + " / " + item.capacity;
            button.textContent = item.id + " · " + item.host + " · " + item.map + "　" + status;
            button.disabled = item.playing || item.count >= item.capacity;
            button.onclick = () => enter("join", item.id);
            $("roomList").append(button);
        }
    }

    function showSwap(me) {
        const swap = room.swap;
        $("swapPanel").hidden = !swap;
        if (!swap) return;
        const requested = swap.from === me.side;
        const received = swap.to === me.side;
        $("swapMessage").textContent = received ? colors[swap.from] + "想与你交换阵营，是否同意？" :
            requested ? "已申请换位，等待" + colors[swap.to] + "同意。20 秒内有效。" :
                colors[swap.from] + "正在申请与" + colors[swap.to] + "换位。";
        $("swapAccept").hidden = !received;
        $("swapDecline").hidden = !requested && !received;
        $("swapDecline").textContent = requested ? "撤回申请" : "拒绝";
        $("swapAccept").onclick = () => send({ type: "swap", id: swap.id, accept: true });
        $("swapDecline").onclick = () => send({ type: "swap", id: swap.id, accept: false });
    }

    function lobby() {
        battle?.close();
        battle = null;
        document.body.classList.remove("playing");
        $("connection").textContent = "已连接";
        $("rooms").hidden = !!room;
        $("room").hidden = $("leaveRoom").hidden = !room;
        $("lobbyTitle").textContent = room ? "房间 " + room.id : "局域网大厅";
        invite();
        if (!room) return;
        const me = room.players.find(p => p.side === seat.side);
        const sides = Object.keys(room.map.spawns);
        const ready = room.players.every(p => p.ready && p.online);
        $("roomMap").disabled = $("roomSides").disabled = !me.host;
        $("roomPace").hidden = !me.host;
        $("roomMap").textContent = room.map.name + (room.map.config ? " · " + room.map.config.seed : "");
        $("roomSides").hidden = room.map.id !== NodeWars.maps.firstMap.id;
        $("roomSides").value = sides.length;
        const { strategy, command, first, interval } = pacePicker.describe(room);
        $("roomStrategy").textContent = strategy;
        $("roomCommand").textContent = command;
        $("roomFirst").textContent = first;
        $("roomInterval").textContent = interval;
        $("roster").replaceChildren();
        for (const side of sides) {
            const player = room.players.find(p => p.side === side);
            const li = document.createElement("li");
            li.className = side;
            const nickname = document.createElement("b");
            const label = colors[side] + " " + room.map.spawns[side];
            nickname.textContent = label + " · " + (me.side === side ? "你 · " : "") + (player?.name ?? "空位");
            nickname.title = nickname.textContent;
            const status = document.createElement("span");
            status.textContent = !player ? "电脑补位" : !player.online ? "等待重连" :
                player.host ? "房主" : player.ready ? "已准备" : "未准备";
            li.append(nickname, status);
            if (me.side !== side && (!player || player.online)) {
                const choose = document.createElement("button");
                choose.textContent = player ? "换位" : "选择";
                choose.setAttribute("aria-label", (player ? "申请换到" : "选择") + label);
                choose.disabled = !!room.swap;
                choose.onclick = () => send({ type: "side", side });
                li.append(choose);
            }
            $("roster").append(li);
        }
        showSwap(me);
        $("ready").disabled = !!room.swap || (me.host && !ready);
        $("ready").textContent = me.host ? ready ? "开始对战" : "等待玩家准备" : me.ready ? "取消准备" : "准备";
        $("ready").onclick = () => send({ type: me.host ? "start" : "ready" });
    }

    function saveSeat(value) {
        seat = value;
        setup = undefined;
        $("createRoom").textContent = "创建房间";
        history.replaceState(null, "", location.pathname + (seat ? "?room=" + seat.id + "&lan=1" : "?lan=1"));
        try {
            if (seat) sessionStorage.setItem(key, JSON.stringify(seat));
            else sessionStorage.removeItem(key);
        } catch { /* Reconnect in memory when storage is unavailable. */ }
    }

    function handle(data) {
        switch (data.type) {
        case "hello":
            document.body.classList.remove("offline");
            $("createRoom").disabled = false;
            $("connection").textContent = "已连接";
            const selected = $("network").value;
            $("network").replaceChildren(...data.origins.map(origin => new Option(origin, origin)));
            if (data.origins.includes(selected)) $("network").value = selected;
            $("chooseNetwork").hidden = data.origins.length < 2;
            invite();
            if (seat) send({ type: "resume", id: seat.id, token: seat.token });
            else if (invited) enter("join", code);
            invited = false;
            break;
        case "list": list(data.rooms); break;
        case "seat": saveSeat(data); break;
        case "room":
            room = data;
            if (!room.playing) lobby();
            else battle?.status(room.players);
            break;
        case "frame":
            if (!battle) {
                mapDialog.close();
                paceDialog.close();
                document.body.classList.add("playing");
                battle = NodeWars.remote.play(room, seat.side, send);
                battle.status(room.players);
                window.scrollTo(0, 0);
            }
            battle.update(data);
            break;
        case "opening": battle?.opening(data); break;
        case "left":
            saveSeat(null);
            room = null;
            mapDialog.close();
            paceDialog.close();
            lobby();
            notice(data.message);
            break;
        case "error":
            if (!room?.playing) lobby();
            notice(data.message);
            break;
        }
    }

    document.title = "局域网联机 · 节点战争";
})();
