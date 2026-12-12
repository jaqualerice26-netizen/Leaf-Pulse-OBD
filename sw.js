const CACHE = 'leafpulse-v219';

const PRECACHE_URLS = [
  './',
  './index.html',
  './privacy.html',
  './styles.css',
  './styles-motion.css',
  './manifest.json',
  './icon-192.png',
  './assets/v11/leaf-ze0-3q.webp',
  './assets/v11/leaf-ze0-side.webp',
  './assets/v11/chassis-top-ze0.webp',
  './assets/v11/component-obd-dongle.webp',
  './assets/v11/badge-bms-verified.webp',
  './assets/v11/badge-bms-warning.webp',
  './assets/v11/pack-cutaway-iso.webp',
  './assets/v11/wheel-alloy-spin.webp',
  './assets/v11/component-cell-module-macro.webp',
  './assets/v21/studio-leaf-3q.jpg',
  './assets/v21/studio-leaf-top.jpg',
  './assets/v21/face-glance.jpg',
  './assets/v21/face-studio.jpg',
  './assets/v21/face-pro.jpg',
  './assets/v21/face-lab.jpg',
  './assets/themes/obsidian_pulse.webp',
  './assets/themes/nismo_carbon.webp',
  './assets/themes/midnight_cobalt.webp',
  './assets/themes/solar_desert.webp',
  './assets/themes/sakura_neon.webp',
  './assets/themes/lab_monochrome.webp',
  './assets/themes/holiday_winter_frost.webp',
  './assets/themes/holiday_lunar_spark.webp',
  './assets/themes/holiday_spring_sakura.webp',
  './assets/themes/holiday_summer_solstice.webp',
  './assets/themes/holiday_harvest_ember.webp',
  './js/types.js',
  './js/state.js',
  './js/themes.js',
  './js/pro-billing.js',
  './js/learn.js',
  './js/ble-transport.js',
  './js/ble-watchdog.js',
  './js/decoders.js',
  './js/diagnostics.js',
  './js/abrp.js',
  './js/trip.js',
  './js/trip-memory.js',
  './js/reports.js',
  './js/vehicle-controls.js',
  './js/service-pro.js',
  './js/ui-vc-studio.js',
  './js/ui-themes-pro.js',
  './js/ui-service-tpms.js',
  './js/ui-trip.js',
  './js/ui.js',
  './js/motion-engine.js',
  './js/stage-fx.js',
  './js/num-roller.js',
  './ai/embedder.js',
  './ai/corpus-engine.js',
  './ai/search-stitcher.js',
  './ai/intent-router.js',
  './ai/retriever.js',
  './ai/cell-anomaly-net.js',
  './ai/diagnostic-graph.js',
  './ai/synthesizer.js',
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
  './ai/consciousness.js',
  './ai/decision-cortex.js',
  './ai/moral-compass.js',
  './ai/bio-psych.js',
  './ai/experiential-learner.js',
  './ai/humanizer.js',
  './ai/reasoner.js',
  './ai/brain.js',
  './ai/tools.js',
  './ai/web-grounder.js',
  './ai/cognitive-guardrails.js',
  './ai/hallucination-engine.js',
  './ai/copilot-engine.js',
  './ai/psych-narrator.js',
  './ai/micro-swarm.js',
  './ai/gap-learner.js',
  './ai/self-critic.js',
  './ai/master-prompts.js',
  './ai/models/manifest.json',
  './ai/models/kb-bundle.json',
  './ai/models/kb-vectors.int8.bin',
  './ai/models/intent-prototypes.int8.bin',
  './ai/models/leaf-library.txt',
  './ai/models/preloaded-learned-cache.json'
];

// Heavy immutable neural weights, vocab & studio WebPs: cache-first lazy caching on first fetch
const LAZY_IMMUTABLE_MODEL_RE = /(?:\/ai\/models\/(?:vocab\.json|blink8m_scales\.f32\.bin|blink8m\.int8\.bin|emb_scales\.f32\.bin|emb_0[0-3]\.int8\.bin)|\/assets\/v11\/[^/]+\.webp|\/assets\/v21\/[^/]+\.jpg)$/;

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then((c) =>
      Promise.allSettled(PRECACHE_URLS.map((u) => c.add(u)))
    ).catch(() => {})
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
  if (reqUrl.pathname.startsWith('/api/')) return;

  // Cache-first lazy strategy for sharded 32M embeddings & vocab
  if (LAZY_IMMUTABLE_MODEL_RE.test(reqUrl.pathname)) {
    e.respondWith(
      caches.match(e.request).then((cached) => {
        if (cached) return cached;
        return fetch(e.request).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  const isAppShell = e.request.mode === 'navigate'
    || reqUrl.pathname.endsWith('.html')
    || reqUrl.pathname.endsWith('.js')
    || reqUrl.pathname.endsWith('.css')
    || reqUrl.pathname.endsWith('manifest.json');

  if (isAppShell) {
    e.respondWith(
      fetch(e.request).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match(e.request))
    );
    return;
  }

  e.respondWith(
    caches.match(e.request).then((cached) => {
      if (cached) return cached;
      return fetch(e.request).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
