const CACHE_PREFIX = 'meah-bayom-shell-';
const CACHE_NAME = CACHE_PREFIX + 'v11';
const SHELL_ASSETS = [
  '/',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL_ASSETS);
    // Vite names the entry script and stylesheet by content hash. On the first
    // visit they have already loaded before this worker starts controlling pages.
    const html = await (await cache.match('/')).text();
    const entries = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)];
    await cache.addAll(entries.map(match => match[1]));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const navigation = request.mode === 'navigate';
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (!navigation && !url.pathname.startsWith('/assets/') && !SHELL_ASSETS.includes(url.pathname + url.search)) return;

  // Never cache API responses, player data or navigation query parameters.
  const key = navigation ? '/' : request;
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok && (!navigation || response.headers.get('content-type')?.includes('text/html'))) {
        try {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(key, response.clone());
        } catch { /* A storage error must not block a successful online load. */ }
      }
      return response;
    } catch {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(key)) || Response.error();
    }
  })());
});

self.addEventListener('push', (event) => {
  let data = { title: 'מאה ביום', body: 'המשחק היומי מחכה לך!', url: '/' };
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        data = { ...data, ...parsed };
      }
    }
  } catch {
    // Fallback to default notification copy
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      dir: 'rtl',
      lang: 'he',
      tag: 'daily-reminder',
      data: { url: data.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
