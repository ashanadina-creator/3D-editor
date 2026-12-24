const CACHE_PREFIX = 'zeliya3d-shell-';
const CACHE_NAME = CACHE_PREFIX + 'v1';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const base = self.registration.scope;
    await cache.addAll([
      base,
      new URL('manifest.webmanifest', base).href,
      new URL('zeliya3d-icon.svg', base).href
    ]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Always check the network for the app document so deployments are picked up.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(self.registration.scope, response.clone());
        return response;
      } catch {
        return (await cache.match(request)) ||
          (await cache.match(self.registration.scope)) ||
          Response.error();
      }
    })());
    return;
  }

  // Cache only versioned build assets and the small PWA shell files.
  const isBuildAsset = url.pathname.includes('/assets/');
  const isPwaAsset = url.pathname.endsWith('/manifest.webmanifest') ||
    url.pathname.endsWith('/zeliya3d-icon.svg');
  if (!isBuildAsset && !isPwaAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch {
      return cached || Response.error();
    }
  })());
});
