/* C PLUS TV service worker: pages & data network-first, static files cache-first, offline fallback */
const V = 'cplus-v3', CORE = ['./', 'index.html', 'assets/css/style.css', 'assets/js/app.js', 'assets/js/live.js', 'assets/img/logo.png', 'assets/img/icon-192.png', 'manifest.json', 'data/site.json', 'data/news.json'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url); if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.endsWith('admin.html') || u.pathname.includes('/admin')) return;
  const net1st = r.mode === 'navigate' || u.pathname.includes('/data/') || u.pathname.endsWith('.html');
  if (net1st) { e.respondWith(fetch(r).then(res => { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)); return res; }).catch(() => caches.match(r, { ignoreSearch: true }).then(m => m || caches.match('index.html')))); return; }
  e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => { if (res.ok && res.type === 'basic') { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)); } return res; })));
});
