(async () => {
    "use strict";

    // Classic scripts keep local games playable directly from a file URL.
    const remote = location.protocol !== "file:" && new URLSearchParams(location.search).has("lan");
    const sources = remote ? ["qr", "src/session/remote", "lobby"] :
        ["src/core/engine", "src/core/ai", "src/core/match", "src/preferences", "src/clock", "src/ui/menu", "src/session/local"];
    if (remote) {
        document.body.classList.add("lan");
        const style = document.createElement("link");
        style.rel = "stylesheet";
        style.href = "./lobby.css";
        document.head.append(style);
        const lobby = await fetch("./lobby.html");
        if (!lobby.ok) throw Error("无法加载大厅");
        document.body.insertAdjacentHTML("afterbegin", await lobby.text());
    }
    for (const source of sources) {
        const script = document.createElement("script");
        script.async = false;
        script.src = "./" + source + ".js";
        document.head.append(script);
    }
})().catch(() => {
    const message = document.createElement("p");
    message.textContent = "无法加载节点战争，请检查连接后刷新页面。";
    document.body.prepend(message);
});
