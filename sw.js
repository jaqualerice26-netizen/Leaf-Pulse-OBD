const CACHE = 'leafpulse-v116';

const PRECACHE_URLS = [
  './',
  './index.html',
  './styles.css',
  './styles-motion.css',
  './manifest.json',
  './icon-192.png',
  './js/state.js',
  './js/learn.js',
  './js/ble-transport.js',
  './js/decoders.js',
  './js/diagnostics.js',
  './js/abrp.js',
  './js/trip.js',
  './js/reports.js',
  './js/ui.js',
  './js/motion-engine.js',
  './js/stage-fx.js',
  './js/num-roller.js',
  './ai/grade-fusion.js',
  './ai/temporal-encoder.js',
  './ai/cfc-liquid.js',
  './ai/physics-net.js',
  './ai/sag-horizon-net.js',
  './ai/conformal-risk.js',
  './ai/electrochem-lab.js',
  './ai/hdc-memory.js',
  './ai/shadow-engine.js',
  './ai/route-memory.js',
  './ai/system1.js',
  './ai/memory-store.js',
  './ai/sleep-consolidator.js',
  './ai/brain.js',
  './ai/copilot-engine.js',
  './ai/models-registry.js',
  './ai/models/manifest.json'
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(PRECACHE_URLS)).catch(() => {})
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const reqUrl = new URL(e.request.url);
  if (reqUrl.origin !== self.location.origin) return;

  const isAppShell = reqUrl.pathname.endsWith('/')
    || /\.(html|js|css|mjs)$/i.test(reqUrl.pathname)
    || reqUrl.pathname.endsWith('manifest.json');

  if (isAppShell) {
    // Network-first for HTML/JS/CSS/manifest so code updates take effect immediately, with offline cache fallback
    e.respondWith(
      fetch(e.request).then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, clone)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match(e.request))
    );
    return;
  }

  // Cache-first for heavy immutable artifacts (.bin, .png, .webp, vocab.json, kb-bundle.json)
  e.respondWith(
    caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res && res.status === 200) {
        const clone = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, clone)).catch(() => {});
      }
      return res;
    }))
  );
});
