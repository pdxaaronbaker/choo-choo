// Network first for the app shell, cache as fallback so the app opens with no signal.
// Google API calls are never cached.
const CACHE = 'choo-v21';
const SHELL = ['./', 'index.html', 'styles.css?v=21', 'config.js?v=21', 'js/app.js?v=21', 'js/core.js?v=21', 'js/store.js?v=21', 'js/google.js?v=21', 'js/demo.js?v=21', 'manifest.webmanifest', 'icons/icon-180.png'];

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
