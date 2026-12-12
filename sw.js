// Network first, so new questions and fixes show up right away; the cache is only a fallback
// for when the phone is offline.
const CACHE = "gmat-coach-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req.url.split("#")[0], copy));
        }
        return res;
      })
      .catch(() => caches.match(req.url.split("#")[0], { ignoreSearch: req.mode === "navigate" }))
  );
});
