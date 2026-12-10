// Tasas service worker: app shell cached for offline; rates.json network-first with cached fallback.
// Every cache lookup and the page load itself are time-boxed, so a stalled cache or network
// can never leave the app stuck on its splash screen.
const VERSION = 'tasas-v8';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png'];

const timeout = (p, ms) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('timeout')), ms);
  p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); });
});
const fromCache = req => timeout(caches.match(req, { ignoreSearch: true }), 1500).catch(() => undefined);
const toCache = (key, res) => caches.open(VERSION).then(c => c.put(key, res)).catch(() => {});
// Fetch and keep a copy. The clone is taken before the response is handed to the page.
const fetchAndStore = (req, key, init) => fetch(req, init).then(r => {
  if (r.ok && !r.redirected) toCache(key || req, r.clone());
  return r;
});

self.addEventListener('install', e => {
  // A failed pre-cache must not block this version from replacing a broken one.
  e.waitUntil(timeout(caches.open(VERSION).then(c => c.addAll(SHELL)), 15000).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(timeout(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))), 5000).catch(() => {}).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // third-party APIs: let the page handle failures itself

  if (url.pathname.endsWith('/rates.json')) {
    // network-first, fall back to last cached copy
    e.respondWith(fetchAndStore(e.request, './rates.json', { cache: 'no-store' })
      .catch(() => fromCache('./rates.json').then(c => c || new Response('{}', { status: 503, headers: { 'Content-Type': 'application/json' } }))));
    return;
  }

  if (e.request.mode === 'navigate') {
    // the page: network for up to 3 s, then the cached copy, then whatever the network finally gives
    const net = fetchAndStore(e.request);
    net.catch(() => {});
    e.respondWith(timeout(net, 3000).then(r => r.ok ? r : fromCache(e.request).then(c => c || r))
      .catch(() => fromCache(e.request).then(c => c || fromCache('./index.html')).then(c => c || net)));
    return;
  }

  // icons and manifest: cached copy right away, refreshed in the background
  e.respondWith(fromCache(e.request).then(cached => {
    const net = fetchAndStore(e.request);
    if (!cached) return net;
    net.catch(() => {});
    return cached;
  }));
});
