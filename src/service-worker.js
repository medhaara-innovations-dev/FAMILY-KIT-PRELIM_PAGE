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
  )).then(async () => {
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  }));
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "familykit-activate-update") event.waitUntil(self.skipWaiting());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // Update navigation must reach the hosting layer directly, including its cookies.
    if (url.searchParams.has('_fk_update')) return;
    event.respondWith((async () => {
      // Preserve navigation mode so Amplify selects the active deployment and
      // updates its deployment cookie for subsequent script and style requests.
      const response = await event.preloadResponse || await fetch(request, { cache: 'no-store' });
      if (response.status === 404 && appRoutePatterns.some(pattern => pattern.test(url.pathname))) {
        const shell = await fetch('/index.html', { cache: 'no-store', credentials: 'omit' });
        if (shell.ok && shell.headers.get('content-type')?.includes('text/html')) return shell;
      }
      return response;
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
