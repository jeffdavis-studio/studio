/* Unison, six whole songs: the offline copy (2026-12-26). Registered by
   tools/unison-songcraft-round-1-2026-12-26.html with a scope that covers only
   that page and its song folder. It answers only for those, and only from what
   "Download for offline" saved; everything else goes to the network. A song
   is answered with the byte range the player asks for (206), so seeking works
   from the saved copy. */
const CACHE = "unison-songcraft-r1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  const isPage = /\/tools\/unison-songcraft-round-1-2026-12-26\.html$/.test(p);
  const isSong = p.indexOf("/tools/unison-songcraft-round-1-2026-12-26/") > -1;
  if (!isPage && !isSong) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(p);
    if (!hit) return fetch(req);
    if (isSong) {
      const range = req.headers.get("range");
      if (!range) return hit;
      const buf = await hit.clone().arrayBuffer(), n = buf.byteLength;
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let a = m && m[1] !== "" ? +m[1] : null, b = m && m[2] !== "" ? +m[2] : null;
      if (a == null && b != null) { a = Math.max(0, n - b); b = n - 1; }
      if (a == null) a = 0;
      if (b == null || b >= n) b = n - 1;
      if (a >= n || a > b) return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + n } });
      return new Response(buf.slice(a, b + 1), { status: 206, headers: {
        "Content-Type": hit.headers.get("Content-Type") || "audio/mp4",
        "Content-Range": "bytes " + a + "-" + b + "/" + n, "Content-Length": String(b - a + 1), "Accept-Ranges": "bytes" } });
    }
    // the page: the network first (4 s), then the saved copy
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch(req, { signal: ctl.signal });
      clearTimeout(t);
      return r.ok ? r : hit;
    } catch (err) { return hit; }
  })());
});
