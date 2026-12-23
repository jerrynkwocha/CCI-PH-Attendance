// App-shell cache: the app opens instantly and works offline. Apps Script calls are never cached here.
const C = 'att-shell-v34', SHELL = ['./', 'index.html', 'store.js', 'records.js', 'dashboard.js', 'settings.js', 'followup.js', 'self.html', 'qr.js', 'season.js', 'config.js', 'manifest.json', 'icon-192.png', 'icon-512.png', 'logo.png', 'inter.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request).then(m => {
    const net = fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); } return r; }) // a failed or missing file is never saved
      .catch(() => m || (e.request.mode === 'navigate' && (u.pathname === '/' || u.pathname.endsWith('/index.html')) ? caches.match('index.html') : Response.error())); // only the home page falls back to the saved app
    return m || net;
  }));
});
