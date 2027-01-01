/* Keeps the page usable without a connection. The network comes first, so updates arrive at once. */
const CACHE = "bloom-world-events-1.0.0";
const FILES = ["index.html","app.webmanifest","icon.svg","shared/bloom-core.js","shared/bloom-ui.js","shared/bloom-ui.css","src/index.js","src/rules.js","src/feed.js","src/lib.js","src/kit.js","src/kit.css","src/page.js","src/page.css","src/timeline.json","src/data/market.json","src/data/news.json","src/data/status.json"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("bloom-world-events-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || /\/(v2|healthz)/.test(url.pathname)) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || (e.request.mode === "navigate" ? caches.match("index.html") : Response.error())));
});
