// Network first for the app shell, cache as fallback so the app opens with no signal.
// Google API calls are never cached.
const CACHE = 'choo-v32';
const SHELL = ['./', 'index.html', 'styles.css?v=32', 'config.js?v=32', 'js/app.js?v=32', 'js/core.js?v=32', 'js/store.js?v=32', 'js/google.js?v=32', 'js/demo.js?v=32', 'manifest.webmanifest', 'icons/icon-180.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});
