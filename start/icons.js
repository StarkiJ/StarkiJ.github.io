// One image and one refresh deadline per saved origin, shared by all of its shortcuts.
function setupStartIcons() {
    "use strict";
    const day = 24 * 60 * 60 * 1000;
    const retry = 15 * 60 * 1000;
    const prefix = StartCore.storageKeys.icon;
    const active = new Map();
    const png = "data:image/png;base64,";
    const maxPng = png.length + 4 * Math.ceil(32768 / 3);
    const isPng = src => typeof src === "string" && src.length <= maxPng && src.startsWith(png);
    const isStored = src => typeof src === "string" && /^icon-cache\/[a-f0-9-]{36}$/.test(src);
    let cachePromise;
    const images = () => cachePromise ??= openImages().catch(() => null);

    // Only a worker can replay opaque responses to <img>. file: uses the direct loader.
    async function openImages() {
        if (location.protocol === "file:" || !navigator.serviceWorker || !window.caches) return null;
        const registration = await navigator.serviceWorker.register("icon-worker.js");
        if (!navigator.serviceWorker.controller) {
            await waitForEvent(navigator.serviceWorker, "controllerchange", 2500);
        }
        if (!registration.active || registration.active !== navigator.serviceWorker.controller) return null;
        return caches.open("starki.start.images");
    }

    async function discard(src) {
        if (!isStored(src)) return;
        const cache = await images();
        if (cache) await cache.delete(src).catch(() => {});
    }

    function read(origin) {
        try {
            const record = JSON.parse(localStorage.getItem(prefix + origin));
            if (record && (!record.src || isPng(record.src) || isStored(record.src)) &&
                Number.isFinite(record.next) && record.next <= Date.now() + day) return record;
        } catch {
            // Blocked storage or an invalid record only affects this cache hit.
        }
        return {};
    }

    function save(origin, record) {
        const old = read(origin);
        try {
            if (record) localStorage.setItem(prefix + origin, JSON.stringify(record));
            else localStorage.removeItem(prefix + origin);
            if (old.src !== record?.src) discard(old.src);
        } catch {
            if (old.src !== record?.src) discard(record?.src);
        }
    }

    async function load(src, signal) {
        signal?.throwIfAborted();
        const img = new Image();
        img.alt = "";
        img.draggable = false;
        img.referrerPolicy = "no-referrer";
        const stop = () => img.removeAttribute("src");
        signal?.addEventListener("abort", stop);
        img.src = src;
        try {
            await img.decode();
            return img;
        } finally {
            signal?.removeEventListener("abort", stop);
        }
    }

    function waitForEvent(target, type, timeout, request) {
        return new Promise(resolve => {
            const finish = event => {
                clearTimeout(timer);
                target.removeEventListener(type, finish);
                resolve(event?.detail);
            };
            const timer = setTimeout(finish, timeout);
            target.addEventListener(type, finish);
            // Only an installed extension cancels the request. Other pages skip the wait.
            if (request && target.dispatchEvent(request)) finish();
        });
    }

    async function remoteImage(url, signal, direct) {
        // A site may allow displaying an image while blocking access to its pixels.
        const displayOnly = async () => ({ img: await load(url, signal) });
        if (direct) return displayOnly();
        const cache = await images();
        const response = await fetch(url, {
            mode: cache ? "no-cors" : "cors", credentials: "omit", referrerPolicy: "no-referrer",
            cache: "no-cache", signal
        }).catch(() => null);
        if (!response) return cache ? null : displayOnly();
        if (cache) {
            const src = "icon-cache/" + crypto.randomUUID();
            try {
                await cache.put(src, response);
            } catch {
                return displayOnly();
            }
            // An opaque response might be an HTML error. Only keep decodable images.
            const img = await load(src, signal).catch(() => null);
            if (!img) discard(src);
            return img && { img, src };
        }
        if (!response.ok) return null;
        const blob = URL.createObjectURL(await response.blob());
        try {
            const img = await load(blob, signal);
            const canvas = document.createElement("canvas");
            const scale = Math.min(1, 64 / Math.max(img.naturalWidth, img.naturalHeight));
            canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
            canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
            const src = canvas.toDataURL();
            return { src, img: await load(src, signal) };
        } finally {
            URL.revokeObjectURL(blob);
        }
    }

    function display(entry, img) {
        entry.img = img;
        entry.badges.forEach((badge, i) => {
            if (badge.firstChild?.src !== img.src) badge.replaceChildren(i ? img.cloneNode() : img);
        });
    }

    async function fromSite(entry, preferred, direct) {
        const urls = StartCore.iconUrls(entry.origin);
        const order = [...urls.keys()];
        if (order.includes(preferred)) order.unshift(...order.splice(preferred, 1));
        // All candidates and retries share one deadline, including non-CORS fallbacks.
        const signal = AbortSignal.timeout(5000);
        for (const index of order) {
            if (signal.aborted || !entry.badges.length || !navigator.onLine) break;
            const result = await remoteImage(urls[index], signal, direct && index === preferred).catch(() => null);
            if (result) return { ...result, index };
        }
        return null;
    }

    async function fromBrowser(badge) {
        const request = new Event("starki-icon-request", { bubbles: true, cancelable: true });
        const src = await waitForEvent(badge, "starki-icon-result", 800, request);
        const img = isPng(src) && await load(src).catch(() => null);
        return img && { img, src, browser: true };
    }

    async function refresh(entry) {
        if (entry.running || entry.next > Date.now() || !entry.badges[0]?.isConnected) return;
        entry.running = true;
        const record = read(entry.origin);
        let fresh = record.next > Date.now();
        if (record.src && entry.img?.getAttribute("src") !== record.src) {
            const ready = !isStored(record.src) || await images();
            const img = ready && await load(record.src).catch(() => null);
            if (img) display(entry, img);
            else fresh = false;
        }
        if (!entry.badges.length) return;

        // With no readable bytes, a fresh file: hit still needs the browser HTTP cache.
        const direct = fresh && !entry.img && Number.isInteger(record.index);
        const needsSite = !fresh || direct;
        let result = fresh && record.browser ? null : await fromBrowser(entry.badges[0]);
        if (!result && needsSite) result = await fromSite(entry, record.index, direct);
        if (!entry.badges.length) return discard(result?.src);

        entry.running = false;
        entry.next = record.next;
        if (result) {
            const { img, ...data } = result;
            display(entry, img);
            if (!direct || data.src || data.index !== record.index) {
                entry.next = Date.now() + day;
                save(entry.origin, { ...data, next: entry.next });
            }
        } else if (needsSite && navigator.onLine) {
            entry.next = Date.now() + retry;
            save(entry.origin, { ...(record.src ? record : {}), next: entry.next });
        }
        clearTimeout(entry.timer);
        if (entry.next > Date.now()) {
            entry.timer = setTimeout(() => { if (!document.hidden) refresh(entry); }, entry.next - Date.now());
        }
    }

    function resume() {
        if (!document.hidden) active.forEach(refresh);
    }
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);

    return function renderIcons(sites, shortcuts) {
        const badges = shortcuts.querySelectorAll(".site-link .icon");
        for (const entry of active.values()) entry.badges = [];
        sites.forEach(({ address }, i) => {
            const origin = new URL(address).origin;
            badges[i].dataset.origin = origin;
            if (!active.has(origin)) active.set(origin, { origin, badges: [] });
            active.get(origin).badges.push(badges[i]);
        });
        for (const [origin, entry] of active) {
            if (!entry.badges.length) {
                clearTimeout(entry.timer);
                active.delete(origin);
                save(origin, null);
            } else {
                if (entry.img) display(entry, entry.img);
                refresh(entry);
            }
        }
    };
}
