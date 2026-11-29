/* Voice Studio service worker.
   The app page and its files are always fetched from the network with the browser cache bypassed, so a
   new version replaces the old one by itself. The cache below is only used when there is no network
   (to open the app offline). Google API and font requests are not touched.
   The page registers this file as "sw.js?v=<APP_VERSION>", so every release installs a fresh worker. */
const CACHE = "voice-studio";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const key = url.origin + url.pathname;                     // ?v= / ?check= copies share one offline entry
    try {
      const res = await fetch(url.href, { cache: "no-store", credentials: "same-origin" });
      if (res.ok && !res.redirected && !url.searchParams.has("check")) { const c = await caches.open(CACHE); await c.put(key, res.clone()); }
      return res;
    } catch (err) {
      const hit = await caches.match(key);
      if (hit) return hit;
      throw err;
    }
  })());
});
