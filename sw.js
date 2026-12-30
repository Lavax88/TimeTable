const CACHE_NAME = 'timetable-cache-v78';
const RUNTIME_CDN_CACHE = 'timetable-cdn-v1';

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

function isCacheableResponse(response) {
  return Boolean(response && response.status === 200 && (response.type === 'basic' || response.type === 'cors'));
}

function isImmutableCdnRequest(url) {
  if (url.hostname === 'fonts.gstatic.com') return true;
  if (url.hostname === 'esm.sh') {
    return /^\/(?:@[^/]+\/)?[^/@]+@\d+\.\d+\.\d+(?:[-+][^/]+)?\//.test(url.pathname);
  }
  return false;
}

function isSwrCdnRequest(url) {
  return url.hostname === 'fonts.googleapis.com' || url.hostname === 'esm.sh';
}

function fetchAndCache(cacheName, request) {
  return fetch(request).then(response => {
    if (isCacheableResponse(response)) {
      const clone = response.clone();
      caches.open(cacheName).then(cache => cache.put(request, clone));
    }
    return response;
  });
}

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

  // Cache-first for immutable pinned @m3e/web modules and font binaries
  if (isImmutableCdnRequest(url)) {
    event.respondWith(
      caches.open(RUNTIME_CDN_CACHE).then(cache =>
        cache.match(event.request).then(cached => cached || fetchAndCache(RUNTIME_CDN_CACHE, event.request))
      )
    );
    return;
  }

  // Stale-while-revalidate for Google Fonts CSS and semver esm.sh shims
  if (isSwrCdnRequest(url)) {
    event.respondWith(
      caches.open(RUNTIME_CDN_CACHE).then(cache =>
        cache.match(event.request).then(cached => {
          const networkPromise = fetchAndCache(RUNTIME_CDN_CACHE, event.request);
          if (cached) {
            event.waitUntil(networkPromise.catch(() => {}));
            return cached;
          }
          return networkPromise;
        })
      )
    );
    return;
  }

  // Network-first for local app assets so deploys take effect immediately
  event.respondWith(
    fetchAndCache(CACHE_NAME, event.request)
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});

self.addEventListener('activate', event => {
  const cacheWhitelist = [CACHE_NAME, RUNTIME_CDN_CACHE];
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
