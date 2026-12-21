// Report Desk offline support: always try the network first (so updates arrive), fall back to the saved copy.
const CACHE = 'report-desk-v1';
const FILES = ['./', 'index.html', 'app.css', 'icon.svg', 'manifest.webmanifest', 'vendor/jszip.min.js',
  'js/1-util.js', 'js/2-styles.js', 'js/3-render.js', 'js/4-paginate.js', 'js/5-edit.js', 'js/6-main.js', 'js/7-chart.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(fetch(r).then(res => { const copy = res.clone(); if (res.ok) caches.open(CACHE).then(c => c.put(r, copy)); return res; }).catch(() => caches.match(r, { ignoreSearch: true })));
});
