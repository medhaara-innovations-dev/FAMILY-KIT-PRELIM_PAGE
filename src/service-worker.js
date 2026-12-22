/* CACHE and ASSETS are supplied by Vite for each production build. */
const offlinePage = "/offline.html";
const staticPaths = new Set(ASSETS);
const appRoutePatterns = APP_ROUTES.map(path => new RegExp('^' + path.replace(/:[\w]+/g, '[^/]+') + '/?$'));

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([offlinePage, ...ASSETS])));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith("familykit-shell-") && key !== CACHE)
      .map((key) => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "familykit-activate-update") event.waitUntil(self.skipWaiting());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      if (appRoutePatterns.some(pattern => pattern.test(url.pathname))) {
        // Every route loads the same current shell, even if the CDN still has an older route-specific HTML file.
        try {
          const shell = await fetch('/index.html', { cache: 'no-store' });
          if (shell.ok && shell.headers.get('content-type')?.includes('text/html')) return shell;
        } catch { /* Retry the requested route before showing the offline page. */ }
      }
      return fetch(request, { cache: 'no-store' });
    })().catch(async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(offlinePage)) || Response.error();
    }));
  } else if (staticPaths.has(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(async (cache) =>
      (await cache.match(request)) || fetch(request)
    ));
  }
});
