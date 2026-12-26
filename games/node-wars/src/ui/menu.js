(() => {
    "use strict";

    const { mapPicker, pacePicker } = NodeWars;
    const $ = id => document.getElementById(id);
    const mapDialog = $("mapDialog");
    const paceDialog = $("paceDialog");

    // Keep the draft independent of saved settings until the player starts a match.
    let setup;
    const selectStrategy = pacePicker.strategyButtons("#setupStrategy", level => {
        setup.pace.level = level;
    });

    function setSetup({ pace, commandInterval }) {
        setup = { pace: { ...pace }, commandInterval };
        selectStrategy(pace.level);
    }

    const address = $("lanAddress");
    const hosted = location.protocol !== "file:" && new URLSearchParams(location.search).has("solo");
    if (hosted) document.querySelector("#mainMenu a").textContent = "← 返回大厅";
    $("lanEntry").onclick = () => $("lanDialog").showModal();
    function openLobby(origin) {
        const url = new URL("/", origin);
        url.searchParams.set("setup", JSON.stringify({
            ...setup, map: NodeWars.generator.recipe(mapPicker.choice()), side: mapPicker.side()
        }));
        window.open(url.href, "_blank", "noopener,noreferrer");
    }
    $("inviteFriends").onclick = () => hosted ? openLobby(location.origin) : $("hostDialog").showModal();
    $("openLobby").onsubmit = event => {
        event.preventDefault();
        openLobby("http://127.0.0.1:" + $("hostPort").valueAsNumber);
    };
    address.oninput = () => address.setCustomValidity("");
    $("lanJoin").onsubmit = event => {
        event.preventDefault();
        // Navigate to the host's copy so an HTTPS page never opens an insecure WebSocket.
        const text = address.value.trim();
        try {
            const hasProtocol = /^https?:\/\//i.test(text);
            const url = new URL(hasProtocol ? text : "http://" + text);
            const room = url.searchParams.get("room");
            if (!/^(localhost|(?:\d{1,3}\.){3}\d{1,3})$/.test(url.hostname) ||
                url.username || url.password || !["/", "/games/node-wars/"].includes(url.pathname) ||
                url.port === "0" || (room && !/^\d{6}$/.test(room))) throw Error();
            if (!url.port && !hasProtocol) url.port = "3000";
            window.open(url.origin + "/" + (room ? "?room=" + room : ""), "_blank", "noopener,noreferrer");
        } catch {
            address.setCustomValidity("请输入房主提供的 IPv4 地址和端口，或完整邀请链接");
            address.reportValidity();
        }
    };

    function connect({ settings, current, openDialog, start }) {
        $("menuHelp").onclick = $("help").onclick = () => {
            openDialog($("instructions"));
            $("instructions").querySelector(".guide-body").scrollTop = 0;
        };
        $("setupSettings").onclick = () => {
            pacePicker.prepare(setup, "开始对战才会保存这些设置。邀请朋友时也会带入房间。");
            openDialog(paceDialog, action => {
                if (action === "apply") setSetup(pacePicker.choice());
            });
        };

        function prepare(fromLink = false) {
            const { map, side, running } = current();
            if (fromLink) {
                const params = new URLSearchParams(location.hash.slice(1));
                mapPicker.prepare(settings.map, settings.side, params.has("seed") ? Object.fromEntries(params) : null);
            } else {
                mapPicker.prepare(map ?? settings.map, side ?? settings.side);
            }
            const linkedMap = fromLink && mapPicker.choice();
            setSetup(settings);
            $("mapHint").textContent = running ? "开始新对局会结束当前对战" : "空位由电脑补齐";
            openDialog(mapDialog, action => {
                if (action !== "play") return mapPicker.setHash(map);
                const selected = mapPicker.choice();
                const player = mapPicker.side();
                start(selected, player, setup, selected === linkedMap);
                mapPicker.setHash(selected);
                $("chooseMap").focus();
            });
        }

        $("startGame").onclick = $("chooseMap").onclick = $("otherMap").onclick = () => prepare();
        if (location.hash) prepare(true);
        window.addEventListener("hashchange", () => {
            if (document.querySelector("dialog[open]")) return mapPicker.setHash(current().map);
            prepare(true);
        });
    }

    NodeWars.menu = { connect };
})();
