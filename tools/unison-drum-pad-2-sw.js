/* Unison drum pad, second page: the offline copy (2-2026-12-11). Registered by
   tools/unison-drum-pad-2-2026-12-11.html with a scope that covers only that
   page. It answers only for that page and its engine file, and only from what
   "Save for offline" stored; everything else goes to the network untouched. */
const CACHE = "unison-drum-pad-dp2";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  const isPage = /\/tools\/unison-drum-pad-2-2026-12-11\.html$/.test(p);
  const isAsset = p.indexOf("/tools/unison-drum-pad-2-2026-12-11/") > -1;
  if (!isPage && !isAsset) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(p);
    if (!hit) return fetch(req);
    if (isAsset) return hit;
    // the page: the network first (4 s), then the saved copy
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch(req, { signal: ctl.signal });
      clearTimeout(t);
      return r.ok ? r : hit;
    } catch (err) { return hit; }
  })());
});
