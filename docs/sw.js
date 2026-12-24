/* SoulCap service worker.
 * Offline is not a nice-to-have here — techniques and the help screen must work
 * with no connection at all. Everything needed for that is precached.
 *
 * Paths are relative so they resolve against the SW scope, which works both on
 * GitHub Pages (/SoulCap/) and when served from a local directory.
 *
 * Bump CACHE on every asset change or users get a stale build.
 */
var CACHE = 'soulcap-v844';

var ASSETS = [
  './',
  'index.html',
  'VERSION.json',
  'brand.css',
  'cap-motion-tokens.css',
  'app.css',
  'lantern.css',
  'lantern-home.js',
  'suggest.js',
  'data-review.js',
  'vendor/fonts/nunito-latin-wght-normal.woff2',
  'vendor/fonts/nunito-latin-ext-wght-normal.woff2',
  'brand-palette.js',
  'data.js',
  'app.js',
  'technique-scenes.js',
  'technique-scenes.css',
  'feelings-wheel.js',
  'feelings-wheel.css',
  'vendor/gsap.min.js',
  'vendor/breath-orb.js',
  'vendor/local-lock.js',
  'vendor/cap-foundation.css',
  'modules/route-calm.js',
  'modules/route-me.js',
  'data/skills.json',
  'data/articles.json',
  'data/experiences.json',
  'data/screeners.json',
  'data/stories.json',
  'data/distortions.json',
  'data/domain-meta.json',
  'data/approach-packs.json',
  'privacy.html',
  'manifest.json',
  'icons/mark.svg',
  'icons/favicon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-192.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon-180.png'
];

// Every file gets three tries, a little apart, so one dropped request on a weak connection does not cost offline use.
async function saveAll(cache, urls) {
  let left = urls;
  for (let n = 0; left.length && n < 3; n += 1) {
    if (n) await new Promise((done) => setTimeout(done, n * 1500));
    const tried = await Promise.allSettled(left.map((u) => cache.add(u)));
    left = left.filter((_, i) => tried[i].status === 'rejected');
  }
  if (left.length) console.warn('Not saved for offline use:', left.join(', '));
}

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE)
      .then(function (c) {
        return saveAll(c, ASSETS); /* a missing file must not abort the whole install */
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navigations: network first so updates land, cache as the offline floor.
  if (req.mode === 'navigate') {
    var scopePath = new URL(self.registration.scope).pathname;
    var shellNavigation = url.pathname === scopePath || url.pathname === scopePath + 'index.html';
    e.respondWith(
      fetch(req)
        .then(function (res) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(shellNavigation ? 'index.html' : req, copy); });
          return res;
        })
        .catch(function () { return caches.match(shellNavigation ? 'index.html' : req); })
    );
    return;
  }

  // Everything else cache-first — assets are versioned by the cache name.
  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      });
    })
  );
});
