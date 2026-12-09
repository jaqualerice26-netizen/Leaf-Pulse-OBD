// LeafPulse v11.0.14 — Live Multi-Source Online Brain (DDG + Wikipedia + NHTSA Recalls) & 10 MB Learned Cache
// Native CapacitorHttp bypasses WebView CORS; automatically connects/probes when internet is available.

export const MAX_LEARNED_CACHE_BYTES = 10 * 1024 * 1024; // 10 MB dedicated storage budget
const CACHE_STORAGE_KEY = 'lp_web_knowledge_cache_v1';

const onlineState = {
  status: 'offline', // 'offline' | 'checking' | 'online'
  providers: { ddg: false, wiki: false, nhtsa: false },
  lastCheckedMs: 0,
  latencyMs: null,
  lastError: null,
  autoReconnect: true
};

const stateListeners = new Set();
let autoListenersBound = false;
let activeProbePromise = null;

function notifyOnlineState() {
  const snap = getOnlineBrainState();
  for (const fn of stateListeners) {
    try { fn(snap); } catch (e) {}
  }
}

export function getOnlineBrainState() {
  return {
    ...onlineState,
    providers: { ...onlineState.providers }
  };
}

export function subscribeOnlineState(fn) {
  if (typeof fn !== 'function') return () => {};
  stateListeners.add(fn);
  try { fn(getOnlineBrainState()); } catch (e) {}
  return () => stateListeners.delete(fn);
}

function cleanText(raw = '') {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[\d+\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSentences(text = '') {
  const cleaned = cleanText(text);
  if (!cleaned) return [];
  const parts = cleaned.match(/[^.!?]+[.!?]?/g) || [cleaned];
  return parts.map(s => s.trim()).filter(s => s.length >= 12);
}

async function fetchJsonSafe(url, { timeoutMs = 2400, fetcher = null } = {}) {
  try {
    const capHttp = (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins)
      ? window.Capacitor.Plugins.CapacitorHttp
      : null;
    if (!fetcher && capHttp && typeof capHttp.get === 'function') {
      const res = await Promise.race([
        capHttp.get({ url, connectTimeout: timeoutMs, readTimeout: timeoutMs }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs + 200))
      ]);
      if (res && res.status >= 200 && res.status < 300) {
        return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
      }
      return null;
    }

    const doFetch = fetcher || (typeof fetch === 'function' ? fetch : null);
    if (!doFetch) return null;

    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await doFetch(url, ctrl ? { signal: ctrl.signal } : {});
      if (!res || !res.ok) return null;
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch (e) {
    return null;
  }
}

// --- 10 MB Learned Online Knowledge Cache (persisted across sessions + synced to native Vault) ---
function readCacheMap() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function writeCacheMap(map) {
  try {
    if (typeof localStorage === 'undefined') return;
    let entries = Object.entries(map);
    let json = JSON.stringify(map);
    // Evict oldest entries if cache approaches 10 MB ceiling (reserve ~2.5 MB localStorage headroom if browser-constrained)
    const hardCap = (typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.())
      ? MAX_LEARNED_CACHE_BYTES
      : Math.min(MAX_LEARNED_CACHE_BYTES, 4 * 1024 * 1024);
    while (json.length > hardCap && entries.length > 1) {
      entries.sort((a, b) => (a[1]?.ts || 0) - (b[1]?.ts || 0));
      entries.shift();
      const trimmed = Object.fromEntries(entries);
      json = JSON.stringify(trimmed);
      map = trimmed;
    }
    localStorage.setItem(CACHE_STORAGE_KEY, json);
    const vault = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.VaultStorage) || null;
    if (vault && typeof vault.put === 'function') {
      vault.put({ compartment: 'reflections', key: 'learned_web_kb', value: json }).catch(() => {});
    }
  } catch (e) {}
}

export function getLearnedCacheStats() {
  const map = readCacheMap();
  let bytes = 0;
  let count = 0;
  try {
    const raw = typeof localStorage !== 'undefined' ? (localStorage.getItem(CACHE_STORAGE_KEY) || '') : '';
    bytes = raw.length;
    count = Object.keys(map).length;
  } catch (e) {}
  return {
    bytes,
    mb: Math.round((bytes / (1024 * 1024)) * 100) / 100,
    maxMb: 10.0,
    entryCount: count
  };
}

function getCachedKnowledge(normKey) {
  const map = readCacheMap();
  const hit = map[normKey];
  if (!hit || !hit.headline) return null;
  // Expire cached entries after 14 days
  if (Date.now() - (hit.ts || 0) > 14 * 86400 * 1000) return null;
  return { ...hit, fromCache: true };
}

function saveCachedKnowledge(normKey, val) {
  if (!normKey || !val || !val.headline) return;
  const map = readCacheMap();
  map[normKey] = {
    headline: val.headline,
    bullets: Array.isArray(val.bullets) ? val.bullets.slice(0, 3) : [],
    sourceLabel: val.sourceLabel || 'Online Reference',
    sourceUrl: val.sourceUrl || null,
    isWebGrounded: true,
    ts: Date.now()
  };
  writeCacheMap(map);
}

export function extractFromDuckDuckGo(data) {
  if (!data || typeof data !== 'object') return null;
  const raw = cleanText(data.Answer || data.AbstractText || data.Definition || '');
  if (!raw || raw.length < 16) return null;
  const sents = splitSentences(raw);
  const headline = (sents[0] || raw).slice(0, 220);
  const bullets = sents.slice(1, 3).map(s => s.slice(0, 180));
  const heading = cleanText(data.Heading || data.AbstractSource || 'Reference');
  return {
    headline,
    bullets,
    sourceLabel: heading ? `${heading} (${data.AbstractSource || 'DuckDuckGo'})` : (data.AbstractSource || 'DuckDuckGo'),
    sourceUrl: data.AbstractURL || data.DefinitionURL || null,
    isWebGrounded: true
  };
}

export function extractFromWikipedia(data) {
  const pages = data?.query?.pages;
  if (!pages || typeof pages !== 'object') return null;
  const pageList = Object.values(pages).filter(p => p && p.extract && cleanText(p.extract).length >= 20);
  if (!pageList.length) return null;
  pageList.sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
  const top = pageList[0];
  const sents = splitSentences(top.extract);
  if (!sents.length) return null;
  const headline = sents[0].slice(0, 220);
  const bullets = sents.slice(1, 3).map(s => s.slice(0, 180));
  const titleSlug = encodeURIComponent(String(top.title || '').replace(/\s+/g, '_'));
  return {
    headline,
    bullets,
    sourceLabel: `Wikipedia · ${top.title || 'Article'}`,
    sourceUrl: top.title ? `https://en.wikipedia.org/wiki/${titleSlug}` : null,
    isWebGrounded: true
  };
}

export function extractFromNhtsaRecalls(data, year) {
  const results = Array.isArray(data?.results) ? data.results : [];
  if (!results.length) return null;
  const top = results[0];
  const camp = top.NHTSACampaignNumber || 'Recall';
  const comp = cleanText(top.Component || 'Safety System').slice(0, 70);
  const sum = splitSentences(top.Summary || top.Consequence || '');
  const rem = splitSentences(top.Remedy || '');
  const bullets = [];
  if (sum[0]) bullets.push(sum[0].slice(0, 180));
  if (rem[0]) bullets.push(`Remedy: ${rem[0].slice(0, 165)}`);
  if (results.length > 1) {
    bullets.push(`Total NHTSA recalls found for ${year} Nissan Leaf: ${results.length} (${results.map(r => r.NHTSACampaignNumber).filter(Boolean).slice(0, 3).join(', ')}).`);
  }
  return {
    headline: `NHTSA ${year} Nissan Leaf ${camp}: ${comp}.`,
    bullets: bullets.slice(0, 3),
    sourceLabel: `NHTSA ODI (${camp})`,
    sourceUrl: `https://www.nhtsa.gov/recalls?nhtsaId=${encodeURIComponent(camp)}`,
    isWebGrounded: true
  };
}

export async function probeOnlineSources({ force = false, timeoutMs = 2400, fetcher = null } = {}) {
  const now = Date.now();
  if (!force && activeProbePromise) return activeProbePromise;
  if (!force && onlineState.lastCheckedMs > 0 && (now - onlineState.lastCheckedMs) < 45000 && onlineState.status === 'online') {
    return getOnlineBrainState();
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false && !fetcher) {
    onlineState.status = 'offline';
    onlineState.providers = { ddg: false, wiki: false, nhtsa: false };
    onlineState.lastCheckedMs = now;
    onlineState.latencyMs = null;
    onlineState.lastError = 'No network interface';
    notifyOnlineState();
    return getOnlineBrainState();
  }

  onlineState.status = 'checking';
  onlineState.lastError = null;
  notifyOnlineState();

  activeProbePromise = (async () => {
    const t0 = Date.now();
    const [ddgRes, wikiRes] = await Promise.all([
      fetchJsonSafe('https://api.duckduckgo.com/?q=Nissan+Leaf&format=json&no_html=1&skip_disambig=1', { timeoutMs, fetcher }),
      fetchJsonSafe('https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=Nissan+Leaf&srlimit=1&format=json&origin=*', { timeoutMs, fetcher })
    ]);
    const ddgOk = Boolean(ddgRes && typeof ddgRes === 'object');
    const wikiOk = Boolean(wikiRes && wikiRes.query);
    onlineState.providers = {
      ddg: ddgOk,
      wiki: wikiOk,
      nhtsa: ddgOk || wikiOk
    };
    onlineState.lastCheckedMs = Date.now();
    onlineState.latencyMs = Date.now() - t0;
    onlineState.status = (ddgOk || wikiOk) ? 'online' : 'offline';
    if (onlineState.status === 'offline') {
      onlineState.lastError = 'Sources unreachable';
    }
    notifyOnlineState();
    activeProbePromise = null;
    return getOnlineBrainState();
  })();

  return activeProbePromise;
}

export function initOnlineAutoConnect() {
  if (autoListenersBound) return;
  autoListenersBound = true;
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', () => {
      probeOnlineSources({ force: true }).catch(() => {});
    });
    window.addEventListener('offline', () => {
      onlineState.status = 'offline';
      onlineState.providers = { ddg: false, wiki: false, nhtsa: false };
      onlineState.lastCheckedMs = Date.now();
      onlineState.lastError = 'Device offline';
      notifyOnlineState();
    });
  }
  if (typeof navigator !== 'undefined' && navigator.connection && typeof navigator.connection.addEventListener === 'function') {
    navigator.connection.addEventListener('change', () => {
      probeOnlineSources({ force: true }).catch(() => {});
    });
  }
  probeOnlineSources({ force: true }).catch(() => {});
}

export async function lookupWebKnowledge(query, { timeoutMs = 2400, fetcher = null, vehicleYear = null } = {}) {
  const q = String(query || '').trim();
  if (!q || q.length < 3) return null;
  const normKey = q.toLowerCase().replace(/\s+/g, ' ');

  if (typeof navigator !== 'undefined' && navigator.onLine === false && !fetcher) {
    const cached = getCachedKnowledge(normKey);
    return cached;
  }

  const t0 = Date.now();
  let hit = null;

  // Live NHTSA Recall check when asking about recalls / TSBs for a Leaf model year
  if (/\b(recall|nhtsa|tsb|campaign|safety|24v|25v|26v)\b/i.test(q)) {
    const yr = (q.match(/\b(201[1-9]|202[0-6])\b/) || [])[1] || vehicleYear || 2018;
    const nhtsaUrl = `https://api.nhtsa.gov/recalls/recallsByVehicle?make=nissan&model=leaf&modelYear=${yr}`;
    const nhtsaJson = await fetchJsonSafe(nhtsaUrl, { timeoutMs, fetcher });
    hit = extractFromNhtsaRecalls(nhtsaJson, yr);
    if (hit) onlineState.providers.nhtsa = true;
  }

  if (!hit) {
    const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`;
    const ddgJson = await fetchJsonSafe(ddgUrl, { timeoutMs, fetcher });
    hit = extractFromDuckDuckGo(ddgJson);
    if (ddgJson) onlineState.providers.ddg = true;
  }

  if (!hit) {
    const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=1&format=json&origin=*`;
    const wikiJson = await fetchJsonSafe(wikiUrl, { timeoutMs, fetcher });
    hit = extractFromWikipedia(wikiJson);
    if (wikiJson?.query) onlineState.providers.wiki = true;
  }

  if (hit) {
    onlineState.status = 'online';
    onlineState.lastCheckedMs = Date.now();
    onlineState.latencyMs = Date.now() - t0;
    notifyOnlineState();
    saveCachedKnowledge(normKey, hit);
    return hit;
  }

  // Fallback to 10 MB learned offline cache if internet hiccuped
  const cached = getCachedKnowledge(normKey);
  if (cached) return cached;
  return null;
}
