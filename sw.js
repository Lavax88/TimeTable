const CACHE_NAME = 'timetable-cache-v66';

const urlsToCache = [
  './',
  './index.html',
  './data.json',
  './css/tokens.css',
  './css/base.css',
  './css/index.css',
  './css/features.css',
  './js/client-store.js',
  './js/schedule-engine.js',
  './js/attendance-engine.js',
  './js/swipe-navigator.js',
  './js/m3-shell.js',
  './js/timetable.js',
  './js/attendance.js',
  './js/features.js',
  './manifest.json',
  './logo.png'
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(urlsToCache))
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) {
    return;
  }

  // Network-first for local assets, @m3e/web CDN (esm.sh / jsdelivr), and Google Fonts
  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response && response.status === 200 && (response.type === 'basic' || response.type === 'cors')) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});

self.addEventListener('activate', event => {
  const cacheWhitelist = [CACHE_NAME];
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          if (cacheWhitelist.indexOf(cacheName) === -1) {
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});
