// Keep _favicon inside the extension. Only relay requests from visible shortcut elements.
document.addEventListener("starki-icon-request", event => {
    const badge = event.target;
    if (!badge.matches?.("#shortcuts .site-link .icon") || !badge.isConnected) return;
    const origin = badge.dataset.origin;
    if (!origin) return;
    event.preventDefault();
    const reply = data => badge.dispatchEvent(new CustomEvent("starki-icon-result", { detail: data || "" }));
    chrome.runtime.sendMessage({ type: "shortcut-icon", origin }).then(reply, () => reply(""));
});
