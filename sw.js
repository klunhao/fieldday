/* Fieldday service worker: keeps the app shell so a meet opens with no signal.
   Pages: network first, the cached shell when offline (the app then shows its last snapshot from IndexedDB).
   Built assets (hashed names) and fonts: cache first. The API is never cached here. */
// Paths are under the scope it was registered at: "/" on its own domain, "/fieldday/" on GitHub Pages.
const CACHE = "fieldday-shell-v3";
const ROOT = new URL(self.registration.scope).pathname;
const SHELL = [ROOT, ROOT + "manifest.webmanifest", ROOT + "icon.svg", ROOT + "icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** After a fresh index.html, drop built assets it no longer uses. */
async function trim(cache, html) {
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path.startsWith(ROOT + "assets/") && !html.includes(path)) await cache.delete(req);
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.startsWith(ROOT + "api/")) return;

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then(async (res) => {
          if (res.ok) {
            const cache = await caches.open(CACHE);
            const html = await res.clone().text();
            await cache.put(ROOT, new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
            void trim(cache, html);
          }
          return res;
        })
        .catch(async () => (await caches.match(ROOT)) ?? Response.error()),
    );
    return;
  }

  const fonts = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if ((url.origin === location.origin && (url.pathname.startsWith(ROOT + "assets/") || SHELL.includes(url.pathname))) || fonts) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          (hit && !(hit.headers.get("content-type") ?? "").includes("text/html") ? hit : null) ??
          fetch(req).then(async (res) => {
            // A missing asset comes back as the app page (the SPA fallback): never keep that as a script.
            const html = (res.headers.get("content-type") ?? "").includes("text/html");
            if ((res.ok && !html) || res.type === "opaque") (await caches.open(CACHE)).put(req, res.clone());
            return res;
          }),
      ),
    );
  }
});
