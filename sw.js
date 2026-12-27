// Service worker: cache-first app shell for offline play.
// Bump CACHE_VERSION on each release; old caches are dropped on activate.
const CACHE_VERSION = 'hyper-maruo-v7';
const SHELL = [
  '.', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/main.js', 'js/levels.js', 'js/save.js', 'js/audio.js', 'js/tuning.js', 'js/art.js', 'js/systems.js', 'js/voice.js', 'js/v4.js', 'js/voice-manifest.js', 'js/bgm.js', 'js/bgm-manifest.js',
  'js/vendor/addons/geometries/RoundedBoxGeometry.js',
  'js/vendor/addons/utils/BufferGeometryUtils.js',
  'js/vendor/three.module.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png', 'icons/favicon-64.png',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE_VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit =>
      hit || fetch(e.request).then(res => {
        const copy = res.clone();
        caches.open(CACHE_VERSION).then(c => c.put(e.request, copy));
        return res;
      }).catch(() => caches.match('index.html'))));
});
