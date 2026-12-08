// Offline-Fähigkeit: erst Netz (damit neue Pläne vom Manager sofort ankommen), sonst Zwischenspeicher.
const CACHE = 'manager-v3';
const KERN = ['./', 'index.html', 'app.css', 'manifest.webmanifest', 'icons/icon.svg',
  'js/app.js', 'js/chat.js', 'js/planer.js', 'js/zeit.js', 'js/icons.js', 'js/speicher.js',
  'daten/einstellungen.json', 'daten/stundenplan.json', 'daten/ferien.json', 'daten/aufgaben.json',
  'daten/pruefungen.json', 'daten/routinen.json', 'daten/termine.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(KERN)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok) { const k = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, k)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
