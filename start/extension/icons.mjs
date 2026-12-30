import { parseTarget, readTarget } from "./target.mjs";

function pageKey(url) {
    url.hash = "";
    if (url.protocol !== "file:") url.pathname = url.pathname.replace(/\/index\.html$/, "/");
    return url.href;
}

async function favicon(origin) {
    const url = new URL(chrome.runtime.getURL("/_favicon/"));
    url.searchParams.set("pageUrl", origin + "/");
    url.searchParams.set("size", "64");
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) return "";
    const bytes = new Uint8Array(await response.arrayBuffer());
    // Edge can return PNG bytes without a Content-Type header.
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (bytes.length > 32768 || !signature.every((byte, i) => bytes[i] === byte)) return "";
    return btoa(String.fromCharCode(...bytes));
}

// Concurrent shortcuts share the same settings read, including while it is pending.
let target;
chrome.storage.local.onChanged.addListener(changes => {
    if (changes.target) target = undefined;
});

// Chromium returns a default image for an unknown site. Never save it as a real icon.
let defaultIcon;
async function lookup(origin, sender) {
    if (sender.frameId !== 0 || sender.id !== chrome.runtime.id || typeof origin !== "string") return "";
    const site = URL.parse(origin);
    if (!site || !["https:", "http:"].includes(site.protocol) || site.origin !== origin) return "";
    target ??= readTarget().then(value => pageKey(parseTarget(value))).catch(() => {
        target = undefined;
        return "";
    });
    if (pageKey(new URL(sender.url)) !== await target) return "";
    defaultIcon ??= favicon("https://starki-no-icon.invalid");
    const [image, empty] = await Promise.all([favicon(origin), defaultIcon]);
    return image && image !== empty ? "data:image/png;base64," + image : "";
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.type !== "shortcut-icon") return;
    lookup(message.origin, sender).then(reply, () => reply(""));
    return true;
});
