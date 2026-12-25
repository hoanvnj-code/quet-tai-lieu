// Giữ app trong máy để mở được khi không có mạng. e58fb901ad đổi mỗi lần dựng lại nên bản mới tự thay bản cũ.
const V = 'quet-e58fb901ad';
const CORE = ['./', 'index.html', 'app.js', 'core.js', 'kho.js', 'worker.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
  'inter-latin-wght-normal.woff2', 'inter-vietnamese-wght-normal.woff2', 'inter-latin-ext-wght-normal.woff2', 'inter-tight-latin-700-normal.woff2', 'inter-tight-vietnamese-700-normal.woff2'];
const LATER = ['heic-to.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('quet-') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())
    .then(() => { caches.open(V).then(c => LATER.forEach(u => c.add(u).catch(() => {}))); }));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? 'index.html' : e.request;
  e.respondWith(caches.open(V).then(c => c.match(key, { ignoreSearch: true })).then(hit => hit || fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(V).then(c => c.put(e.request, copy)); }
    return r;
  })));
});
