// Serve stored cross-origin images only to <img>. Never proxy requests or intercept navigation.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

const prefix = new URL("icon-cache/", self.registration.scope).href;
self.addEventListener("fetch", event => {
    const { request } = event;
    if (request.destination !== "image" || request.mode !== "no-cors" || !request.url.startsWith(prefix)) return;
    event.respondWith(caches.match(request, { cacheName: "starki.start.images" })
        .then(response => response || Response.error()));
});
