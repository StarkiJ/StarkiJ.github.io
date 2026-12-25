(() => {
    "use strict";

    const $ = id => document.getElementById(id);
    const params = new URLSearchParams(location.search);
    const code = params.get("room");
    const key = "node-wars.lan.seat";
    let socket, seat, room, battle, retry = 0, noticeTimer, invited = /^\d{6}$/.test(code);
    const name = $("nickname");
    const number = $("roomNumber");
    const mapDialog = $("mapDialog");
    try {
        name.value = localStorage.getItem("node-wars.name") || "";
        const saved = JSON.parse(sessionStorage.getItem(key));
        if (saved?.id === code) seat = saved;
    } catch { /* Storage is optional. */ }
    if (!name.value) name.value = "玩家" + Math.floor(1000 + Math.random() * 9000);
    if (invited) number.value = code;
    for (let i = 0; i <= 20; i++) $("roomInterval").add(new Option(i ? i / 10 + " 秒" : "不限制", i / 10));
    $("playMap").textContent = "确认地图";
    $("replayHint").textContent = "所有玩家共用房主选择的地图和种子。";
    $("mapHint").textContent = "改图后需要重新准备";

    function notice(text) {
        clearTimeout(noticeTimer);
        $("lanMessage").textContent = text;
        $("lanMessage").hidden = !text;
        if (text) noticeTimer = setTimeout(() => { $("lanMessage").hidden = true; }, 4500);
    }

    function send(data) {
        if (socket.readyState !== WebSocket.OPEN) {
            notice("连接已断开，正在尝试恢复");
            return false;
        }
        socket.send(JSON.stringify(data));
        return true;
    }

    function enter(type, id) {
        if (!name.value.trim()) return name.focus();
        try { localStorage.setItem("node-wars.name", name.value); } catch { /* optional */ }
        send({ type, name: name.value, id });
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
        const count = qr.getModuleCount();
        const scale = 8;
        canvas.width = canvas.height = (count + 8) * scale;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#102d29";
        for (let y = 0; y < count; y++) {
            for (let x = 0; x < count; x++) {
                if (qr.isDark(y, x)) ctx.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
            }
        }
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
        NodeWars.mapPicker.prepare(room.map);
        mapDialog.returnValue = "";
        mapDialog.showModal();
    };
    mapDialog.onclose = () => {
        if (room && mapDialog.returnValue === "play") settings(NodeWars.mapPicker.choice());
    };
    function settings(data) {
        const map = data.config ? { id: "random", ...data.config } :
            { id: data.id, sideCount: Object.keys(data.spawns).length };
        send({ type: "settings", map, level: $("roomAI").value, interval: Number($("roomInterval").value) });
    }
    $("roomSides").onchange = () => settings(NodeWars.maps.getPreset(room.map.id, Number($("roomSides").value)));
    $("roomAI").onchange = $("roomInterval").onchange = () => settings(room.map);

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
        for (const id of ["roomMap", "roomAI", "roomInterval", "roomSides"]) $(id).disabled = !me.host;
        $("roomMap").textContent = room.map.name + (room.map.config ? " · " + room.map.config.seed : "");
        $("roomSides").hidden = room.map.id !== NodeWars.maps.firstMap.id;
        $("roomSides").value = sides.length;
        $("roomAI").value = room.level;
        $("roomInterval").value = room.interval;
        $("roster").replaceChildren();
        for (const side of sides) {
            const player = room.players.find(p => p.side === side);
            const li = document.createElement("li");
            li.className = side;
            const nickname = document.createElement("b");
            nickname.textContent = NodeWars.feedback.colors[side] + " · " + (player?.name ?? "空位") + (me.side === side ? "（你）" : "");
            const status = document.createElement("span");
            status.textContent = !player ? "电脑补位" : !player.online ? "等待重连" :
                player.host ? "房主" : player.ready ? "已准备" : "未准备";
            li.append(nickname, status);
            $("roster").append(li);
        }
        $("roomHint").textContent = "开局后空位由电脑接管。更改设置后需要重新准备。";
        $("ready").disabled = me.host && !ready;
        $("ready").textContent = me.host ? ready ? "开始对战" : "等待玩家准备" : me.ready ? "取消准备" : "准备";
        $("ready").onclick = () => send({ type: me.host ? "start" : "ready" });
    }

    function saveSeat(value) {
        seat = value;
        history.replaceState(null, "", location.pathname + (seat ? "?room=" + seat.id : ""));
        try {
            if (seat) sessionStorage.setItem(key, JSON.stringify(seat));
            else sessionStorage.removeItem(key);
        } catch { /* Reconnect in memory when storage is unavailable. */ }
    }

    function handle(data) {
        switch (data.type) {
        case "hello":
            retry = 0;
            document.body.classList.remove("offline");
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
                document.body.classList.add("playing");
                battle = NodeWars.battle.create(room, seat.side, send);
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
            lobby();
            notice(data.message);
            break;
        case "error":
            if (!room?.playing) lobby();
            notice(data.message);
            break;
        }
    }

    function connect() {
        const url = new URL("/ws", location.href);
        url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
        socket = new WebSocket(url);
        socket.onmessage = event => handle(JSON.parse(event.data));
        socket.onclose = () => {
            document.body.classList.add("offline");
            $("connection").textContent = "连接中断，正在重连…";
            setTimeout(connect, Math.min(4000, 300 * 2 ** retry++));
        };
    }

    document.title = "局域网联机 · 节点战争";
    connect();
})();
