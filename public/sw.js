// Service worker de Tempo (scope /tempo/app/). Red primero con copia del shell para abrir sin conexión; nunca toca /tempo/api.
const CACHE = 'tempo-shell-v11';
const PIECES = ['w', 'b'].flatMap((c) => [...'KQRBNP'].map((p) => `assets/pieces/contorno/${c}${p}.svg`));
const SHELL = [
  './', 'index.html', 'app.js', 'board.js', 'home.js', 'i18n.js', 'style.css', 'manifest.webmanifest',
  ...PIECES, 'assets/icon-192.png', 'assets/icon-512.png', 'assets/mark.svg',
  'assets/fonts/dm-sans-latin.woff2', 'assets/fonts/dm-sans-latin-ext.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/tempo/api')) return;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok && url.search === '') {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
    }
    return res;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true }))
    ?? (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error())));
});
