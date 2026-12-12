// LeafPulse v20.4 — Fast Google AI + Epistemic Web Grounder & 150 MB IndexedDB Retention Cache
// Features 150 MB persistent user learned cache (10x scaled via IndexedDB + Capacitor VaultStorage) with fuzzy token+stem recall.

import { clipClean, isPlainEnglishRepairQuery } from './psych-narrator.js';
import { isNoAnswerOfflineDraft } from './master-prompts.js';
import { isConversationalOrLowSignalQuery } from './gap-learner.js';

export const MAX_LEARNED_CACHE_BYTES = 150 * 1024 * 1024;
export const DEFAULT_CLOUD_API_ORIGIN = 'https://ais-pre-wuiq4b4drtln5lvydn5jul-747009300878.us-west2.run.app';
const CACHE_STORAGE_KEY = 'lp_web_knowledge_cache_v2';
const WEB_IDB_NAME = 'lp_learned_cache_db_v1';
const WEB_IDB_STORE = 'kv';
const CACHE_TTL_MS = 14 * 86400 * 1000;

let memCacheMap = {};
const verifyMemoMap = new Map();
const VERIFY_MEMO_TTL_MS = 24 * 3600 * 1000;

function isNativeCapacitorRuntime() {
  try {
    return typeof window !== 'undefined' && Boolean(
      window.Capacitor &&
      typeof window.Capacitor.isNativePlatform === 'function' &&
      window.Capacitor.isNativePlatform()
    );
  } catch {
    return false;
  }
}

export function getCloudAiApiBase(fetcher = null) {
  if (fetcher || typeof window === 'undefined') return '';
  try {
    const customWin = typeof window.LEAFPULSE_API_BASE === 'string' ? window.LEAFPULSE_API_BASE.trim() : '';
    const customLs = typeof localStorage !== 'undefined' ? String(localStorage.getItem('lp_ai_api_base') || '').trim() : '';
    const explicit = customWin || customLs;
    if (explicit && /^https?:\/\//i.test(explicit)) {
      return explicit.replace(/\/+$/, '');
    }
    const proto = String(window.location?.protocol || '');
    const host = String(window.location?.hostname || '').toLowerCase();
    const port = String(window.location?.port || '');
    const isStaticHost = /(?:^|\.)(?:github\.io|pages\.dev|netlify\.app|vercel\.app)$/.test(host);
    const isCapLocalhost = host === 'localhost' && !port;
    if (isNativeCapacitorRuntime() || !/^https?:$/i.test(proto) || isStaticHost || isCapLocalhost) {
      return DEFAULT_CLOUD_API_ORIGIN;
    }
  } catch {}
  return '';
}

export function resolveAiApiUrl(endpointPath, fetcher = null) {
  const base = getCloudAiApiBase(fetcher);
  return base ? `${base}${endpointPath}` : endpointPath;
}

export function clearVerifyMemoForTest() {
  verifyMemoMap.clear();
}

const onlineState = {
  status: 'offline', // 'offline' | 'checking' | 'online'
  providers: { googleAi: false, google: false, grok: false, dict: false, science: false, pubmed: false, ddg: false, nhtsa: false, wiki: false },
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
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSentences(text = '') {
  const cleaned = cleanText(text);
  if (!cleaned) return [];
  const rawParts = cleaned.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
  const merged = [];
  for (const part of rawParts) {
    const prev = merged.length ? merged[merged.length - 1] : '';
    if (prev && /(?:^|\s)(?:[A-Z]|(?:[A-Z]\.){1,3}[A-Z]|Dr|Mr|Mrs|Ms|Prof|Sr|Jr|vs|etc|Fig|No|Inc|Corp|St|Jan|Feb|Mar|Apr|Aug|Sept|Oct|Nov|Dec)\.$/.test(prev)) {
      merged[merged.length - 1] = `${prev} ${part}`;
    } else {
      merged.push(part);
    }
  }
  return merged.filter(s =>
    s.length >= 16 &&
    !/^this is a list of\b/i.test(s) &&
    !/^\)?\s*none of the following lists\b/i.test(s) &&
    !/^(?:cookie|privacy|terms|sign in|skip to|accessibility|feedback|people also ask)\b/i.test(s)
  );
}

const WEB_STOPWORDS = new Set([
  'how', 'many', 'much', 'what', 'when', 'where', 'why', 'who', 'which', 'whom', 'whose',
  'do', 'does', 'did', 'done', 'are', 'is', 'was', 'were', 'be', 'been', 'being', 'will',
  'would', 'could', 'should', 'can', 'may', 'might', 'must', 'think', 'know', 'tell', 'say',
  'the', 'and', 'for', 'with', 'from', 'into', 'onto', 'about', 'that', 'this', 'these',
  'those', 'there', 'their', 'your', 'you', 'mine', 'ours', 'have', 'has', 'had', 'get',
  'got', 'last', 'long', 'make', 'made', 'good', 'best', 'real', 'very', 'just', 'like',
  'years', 'year', 'time', 'days', 'more', 'most', 'some', 'any', 'define', 'definition', 'meaning',
  'invented', 'discovered', 'created', 'mean', 'explain'
]);

function stemWebToken(tok = '') {
  const t = String(tok || '').toLowerCase();
  if (t.length < 5 || /\d/.test(t)) return t;
  if (t.endsWith('ies') && t.length >= 6) return `${t.slice(0, -3)}y`;
  if (t.endsWith('ing') && t.length >= 6) return t.slice(0, -3);
  if (t.endsWith('ed') && t.length >= 6) return t.slice(0, -2);
  if (t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  return t;
}

function tokenizeWebQuery(query = '') {
  return String(query || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !WEB_STOPWORDS.has(w));
}

const GENERIC_WEB_TOKENS = new Set([
  'nissan', 'leaf', 'car', 'vehicle', 'ev', 'electric',
  'clean', 'cleans', 'cleaning', 'cleaned', 'wash', 'washing', 'wipe', 'remove',
  'fix', 'use', 'using', 'put', 'keep', 'best', 'type', 'kind', 'replace',
  'install', 'check', 'safe', 'damage', 'change', 'buy', 'cost', 'worth',
  'good', 'bad', 'work', 'working', 'get', 'make', 'need', 'want', 'help',
  'fluid', 'part', 'parts', 'product', 'products', 'cleaner'
]);

export function isWebResultRelevant(query = '', hit = null) {
  if (!hit || !hit.headline) return false;
  const hay = `${hit.sourceLabel || ''} ${hit.headline || ''} ${(hit.bullets || []).join(' ')}`.toLowerCase();
  const qLower = String(query || '').toLowerCase();

  const asksEntertainment = /\b(song|album|music|band|singer|rapper|vtuber|twitch|youtuber|streamer|movie|film|anime|manga|actor|actress|game|football|basketball)\b/.test(qLower);
  if (!asksEntertainment && /\b(debut studio album|girl group|boy band|vtuber|twitch streamer|record label|billboard|discography|filmography|television series|video game|manga series|pop, r&b)\b/.test(hay)) {
    return false;
  }

  const tokens = tokenizeWebQuery(qLower);
  if (!tokens.length) return false;
  const matchesTok = (t) => hay.includes(t) || hay.includes(stemWebToken(t)) || (t.length >= 5 && hay.includes(t.slice(0, t.length - 1)));
  const matched = tokens.filter(matchesTok);
  if (matched.length === 0) return false;

  const distinctiveTokens = tokens.filter(t => !GENERIC_WEB_TOKENS.has(t));
  if (distinctiveTokens.length > 0 && !distinctiveTokens.some(matchesTok)) {
    return false;
  }
  return true;
}

async function fetchRawSafe(url, { timeoutMs = 2200, fetcher = null, asText = false, onError = null } = {}) {
  try {
    const capHttp = (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins)
      ? window.Capacitor.Plugins.CapacitorHttp
      : null;
    const capGetFn = capHttp
      ? (typeof capHttp.get === 'function'
        ? (opts) => capHttp.get(opts)
        : (typeof capHttp.request === 'function' ? (opts) => capHttp.request({ ...opts, method: 'GET' }) : null))
      : null;
    if (!fetcher && capGetFn && /^https?:/i.test(url)) {
      try {
        const res = await Promise.race([
          capGetFn({
            url,
            headers: { 'Accept': asText ? 'text/html,text/plain,*/*' : 'application/json' },
            connectTimeout: timeoutMs,
            readTimeout: timeoutMs
          }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs + 250))
        ]);
        if (res && res.status >= 200 && res.status < 300) {
          if (asText) return typeof res.data === 'string' ? res.data : JSON.stringify(res.data || '');
          return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
        }
        if (onError && res?.status) onError(`HTTP ${res.status}`);
        return null;
      } catch (capErr) {
        if (String(capErr?.message || '') === 'timeout') {
          if (onError) onError('timeout');
          return null;
        }
        // Fall through to fetch() if CapacitorHttp throws a plugin/serialization error
      }
    }

    const doFetch = fetcher || (typeof fetch === 'function' ? fetch : null);
    if (!doFetch) return null;

    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await doFetch(url, ctrl ? { signal: ctrl.signal } : {});
      if (!res || !res.ok) {
        if (onError && res?.status) onError(`HTTP ${res.status}`);
        return null;
      }
      return asText ? await res.text() : await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch (e) {
    if (onError) onError(e?.name === 'AbortError' ? 'timeout' : (e?.message || 'network_error'));
    return null;
  }
}

async function postJsonSafe(url, payload, { timeoutMs = 16000, fetcher = null, onError = null } = {}) {
  try {
    const capHttp = (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins)
      ? window.Capacitor.Plugins.CapacitorHttp
      : null;
    const capPostFn = capHttp
      ? (typeof capHttp.post === 'function'
        ? (opts) => capHttp.post(opts)
        : (typeof capHttp.request === 'function' ? (opts) => capHttp.request({ ...opts, method: 'POST' }) : null))
      : null;
    if (!fetcher && capPostFn && /^https?:/i.test(url)) {
      try {
        const res = await Promise.race([
          capPostFn({
            url,
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            data: payload || {},
            connectTimeout: timeoutMs,
            readTimeout: timeoutMs
          }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs + 300))
        ]);
        if (res && res.status >= 200 && res.status < 300) {
          return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
        }
        if (onError && res?.status) onError(`HTTP ${res.status}`);
        return null;
      } catch (capErr) {
        if (String(capErr?.message || '') === 'timeout') {
          if (onError) onError('timeout');
          return null;
        }
        // Fall through to fetch() if CapacitorHttp throws a plugin/serialization error
      }
    }

    const doFetch = fetcher || (typeof fetch === 'function' ? fetch : null);
    if (!doFetch) return null;
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await doFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(payload || {}),
        ...(ctrl ? { signal: ctrl.signal } : {})
      });
      if (!res || !res.ok) {
        if (onError && res?.status) onError(`HTTP ${res.status}`);
        return null;
      }
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch (e) {
    if (onError) onError(e?.name === 'AbortError' ? 'timeout' : (e?.message || 'network_error'));
    return null;
  }
}

// --- 150 MB Learned Knowledge Cache (Dual Memory + IndexedDB + localStorage + Capacitor Vault) ---
function openWebCacheIdb() {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(WEB_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        try {
          if (!req.result.objectStoreNames.contains(WEB_IDB_STORE)) {
            req.result.createObjectStore(WEB_IDB_STORE);
          }
        } catch {}
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetWebCache() {
  const db = await openWebCacheIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(WEB_IDB_STORE, 'readonly');
      const req = tx.objectStore(WEB_IDB_STORE).get(CACHE_STORAGE_KEY);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutWebCache(map) {
  const db = await openWebCacheIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(WEB_IDB_STORE, 'readwrite');
      tx.objectStore(WEB_IDB_STORE).put(map, CACHE_STORAGE_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function initWebKnowledgeCache() {
  const idbMap = await idbGetWebCache();
  if (idbMap && typeof idbMap === 'object' && !Array.isArray(idbMap)) {
    memCacheMap = idbMap;
    return true;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CACHE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          memCacheMap = parsed;
          await idbPutWebCache(parsed);
        }
      }
    }
  } catch {}
  return true;
}

function readCacheMap() {
  if (memCacheMap && Object.keys(memCacheMap).length > 0) {
    return memCacheMap;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CACHE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          memCacheMap = parsed;
          return parsed;
        }
      }
    }
  } catch (e) {}
  return memCacheMap;
}

function writeCacheMap(map) {
  memCacheMap = map && typeof map === 'object' ? map : {};
  try {
    let entries = Object.entries(memCacheMap);
    let json = JSON.stringify(memCacheMap);
    const hasIdb = typeof indexedDB !== 'undefined';
    const isNative = typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());
    const hardCap = (isNative || hasIdb || typeof window === 'undefined')
      ? MAX_LEARNED_CACHE_BYTES
      : Math.min(MAX_LEARNED_CACHE_BYTES, 4 * 1024 * 1024);
    while (json.length > hardCap && entries.length > 1) {
      entries.sort((a, b) => (a[1]?.ts || 0) - (b[1]?.ts || 0));
      entries.shift();
      memCacheMap = Object.fromEntries(entries);
      json = JSON.stringify(memCacheMap);
    }
    if (typeof localStorage !== 'undefined' && json.length <= 3 * 1024 * 1024) {
      localStorage.setItem(CACHE_STORAGE_KEY, json);
    }
    idbPutWebCache(memCacheMap).catch(() => {});
    const vault = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.VaultStorage) || null;
    if (vault && typeof vault.put === 'function') {
      vault.put({ compartment: 'reflections', key: 'learned_web_kb_v2', value: json }).catch(() => {});
    }
  } catch (e) {}
}

export function clearWebCacheForTest() {
  memCacheMap = {};
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(CACHE_STORAGE_KEY);
  } catch (e) {}
  idbPutWebCache({}).catch(() => {});
}

export function getLearnedCacheStats() {
  const map = readCacheMap();
  let bytes = 0;
  let count = 0;
  try {
    const raw = JSON.stringify(map);
    bytes = raw === '{}' ? 0 : raw.length;
    count = Object.keys(map).length;
  } catch (e) {}
  return {
    bytes,
    maxBytes: MAX_LEARNED_CACHE_BYTES,
    mb: Math.round((bytes / (1024 * 1024)) * 100) / 100,
    maxMb: 150.0,
    entryCount: count
  };
}

function getCachedKnowledge(normKey) {
  const map = readCacheMap();
  const hit = map[normKey];
  if (!hit || !hit.headline) return null;
  if (Date.now() - (hit.ts || 0) > CACHE_TTL_MS) return null;
  return { ...hit, fromCache: true };
}

export function searchCachedWebKnowledge(query = '', domainHint = 'general') {
  const q = String(query || '').trim();
  if (!q || isConversationalOrLowSignalQuery(q)) return null;
  const normKey = `${domainHint}:${q.toLowerCase().replace(/\s+/g, ' ')}`;
  const exact = getCachedKnowledge(normKey);
  if (exact) return { ...exact, cacheMatchScore: 1.0 };

  const qTokens = tokenizeWebQuery(q);
  if (!qTokens.length) return null;
  const qStems = new Set(qTokens.map(stemWebToken));
  const map = readCacheMap();
  const now = Date.now();

  let best = null;
  let bestScore = 0;
  for (const [k, entry] of Object.entries(map)) {
    if (!entry || !entry.headline || now - (entry.ts || 0) > CACHE_TTL_MS) continue;
    if (entry.query && isConversationalOrLowSignalQuery(entry.query)) continue;
    if (!isWebResultRelevant(q, entry)) continue;
    const hayText = `${entry.query || k} ${entry.headline} ${(entry.bullets || []).join(' ')}`;
    const eTokens = tokenizeWebQuery(hayText);
    const eStems = new Set(eTokens.map(stemWebToken));

    let hits = 0;
    for (const qs of qStems) {
      if (eStems.has(qs)) hits++;
    }
    const overlap = hits / Math.max(1, qStems.size);
    if (overlap >= 0.55 && (hits >= 2 || qStems.size === 1)) {
      if (overlap > bestScore) {
        bestScore = overlap;
        best = { ...entry, fromCache: true, cacheMatchScore: Math.round(overlap * 100) / 100 };
      }
    }
  }
  return best;
}

function saveCachedKnowledge(normKey, val, rawQuery = '') {
  if (!normKey || !val || !val.headline) return;
  if (rawQuery && isConversationalOrLowSignalQuery(rawQuery)) return;
  const map = readCacheMap();
  map[normKey] = {
    query: String(rawQuery || '').trim(),
    headline: val.headline,
    bullets: Array.isArray(val.bullets) ? val.bullets.slice(0, 3) : [],
    sourceLabel: val.sourceLabel || 'Verified Reference',
    sourceUrl: val.sourceUrl || null,
    providerKey: val.providerKey || 'web',
    isWebGrounded: true,
    ts: Date.now()
  };
  writeCacheMap(map);
}

export function extractSubjectSlug(query = '') {
  const cleaned = String(query || '')
    .replace(/^(what\s+(?:is|are)\s+(?:a|an|the)?|define\s+|explain\s+|meaning\s+of\s+|tell\s+me\s+about\s+|who\s+(?:is|was|invented|discovered)\s+)/i, '')
    .replace(/[?!.]+$/g, '')
    .trim();
  if (!cleaned) return '';
  const words = cleaned.split(/\s+/).filter(Boolean).slice(0, 5);
  const first = words[0].charAt(0).toUpperCase() + words[0].slice(1);
  return [first, ...words.slice(1)].join('_');
}

export function extractSingleDefineWord(query = '') {
  const m = String(query || '').trim().match(/^(?:define|what\s+does|what\s+is\s+(?:a|an|the)?|meaning\s+of)\s+([a-zA-Z-]{3,28})\b\??$/i);
  return m ? m[1].toLowerCase() : null;
}

// --- Authority Parsers ---
export function extractFromGoogleHtml(html = '', url = null) {
  if (!html || typeof html !== 'string' || html.length < 80) return null;
  if (/unusual traffic from your computer|detected unusual traffic|enable javascript/i.test(html) && !/BNeawe|VwiC3b|Z0LcW/i.test(html)) {
    return null;
  }
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');

  const snippets = [];
  const patterns = [
    /<div[^>]+class="[^"]*(?:Z0LcW|hgKElc|BNeawe\s+iBp4i|BNeawe\s+s3v9rd|VwiC3b)[^"]*"[^>]*>([\s\S]{15,900}?)<\/div>/gi,
    /<span[^>]+class="[^"]*(?:hgKElc|aCOpRe|st)[^"]*"[^>]*>([\s\S]{25,900}?)<\/span>/gi
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(stripped)) !== null && snippets.length < 6) {
      const txt = cleanText(m[1]);
      if (txt.length >= 20 && !/^(?:Missing:|Must include:|Did you mean:|Showing results for|Search instead for|People also ask)/i.test(txt)) {
        snippets.push(txt);
      }
    }
  }
  const titleM = stripped.match(/<div[^>]+class="[^"]*BNeawe\s+vvjwJb[^"]*"[^>]*>([\s\S]{4,140}?)<\/div>/i)
    || stripped.match(/<h3[^>]*>([\s\S]{4,140}?)<\/h3>/i);
  const linkM = stripped.match(/href="\/url\?q=(https:\/\/[^"&]+)&/i)
    || stripped.match(/href="(https:\/\/(?!www\.google\.com|accounts\.google\.com)[^"]+)"/i);

  const sents = splitSentences(snippets.join(' '));
  if (!sents.length) return null;
  let sourceUrl = url;
  if (linkM?.[1]) {
    try {
      const cand = decodeURIComponent(linkM[1]);
      if (/^https?:\/\//i.test(cand)) sourceUrl = cand;
    } catch (e) {}
  }
  const topTitle = titleM ? cleanText(titleM[1]).slice(0, 72) : 'Search';
  return {
    headline: clipClean(sents[0], 220),
    bullets: sents.slice(1, 3).map(s => clipClean(s, 185)),
    sourceLabel: `Google · ${topTitle || 'Search'}`,
    sourceUrl,
    providerKey: 'google',
    isWebGrounded: true
  };
}

export function extractFromGrokipediaJson(data) {
  if (!data || typeof data !== 'object' || !data.content_text) return null;
  const sents = splitSentences(data.content_text);
  if (!sents.length) return null;
  const headline = clipClean(sents[0], 220);
  const bullets = sents.slice(1, 3).map(s => clipClean(s, 185));
  return {
    headline,
    bullets,
    sourceLabel: `Grokipedia · ${data.title || 'Article'}`,
    sourceUrl: data.url || (data.slug ? `https://grokipedia.com/page/${encodeURIComponent(data.slug)}` : null),
    providerKey: 'grok',
    isWebGrounded: true
  };
}

export function extractFromGrokipediaHtml(html = '', url = null) {
  if (!html || typeof html !== 'string' || html.length < 200) return null;
  const titleM = html.match(/<title>(.*?)<\/title>/i);
  const title = cleanText((titleM?.[1] || '').replace(/\s*[—-]\s*Grokipedia.*$/i, '')) || 'Grokipedia';
  const stripped = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const blocks = [];
  const re = /<(?:p|span|div)[^>]*>([^<]{70,500})<\/(?:p|span|div)>/gi;
  let m;
  while ((m = re.exec(stripped)) !== null && blocks.length < 6) {
    const txt = cleanText(m[1]);
    if (txt.length >= 70 && !/terms of service|privacy policy|suggest edit|contents|cookie/i.test(txt)) {
      blocks.push(txt);
    }
  }
  const metaM = html.match(/<meta[^>]+(?:name|property)=["']description["'][^>]+content=["']([^"']{40,400})["']/i);
  const combined = blocks.length ? blocks.join(' ') : cleanText(metaM?.[1] || '');
  const sents = splitSentences(combined);
  if (!sents.length) return null;
  return {
    headline: clipClean(sents[0], 220),
    bullets: sents.slice(1, 3).map(s => clipClean(s, 185)),
    sourceLabel: `Grokipedia · ${title}`,
    sourceUrl: url,
    providerKey: 'grok',
    isWebGrounded: true
  };
}

export function extractFromDictionary(data) {
  if (!Array.isArray(data) || !data.length || !data[0]?.meanings?.length) return null;
  const entry = data[0];
  const meaning = entry.meanings[0];
  const def = meaning.definitions?.[0];
  if (!def || !def.definition) return null;
  const wordTitle = entry.word || 'Term';
  const pos = meaning.partOfSpeech ? ` (${meaning.partOfSpeech})` : '';
  const bullets = [];
  if (def.example) bullets.push(`Example: "${cleanText(def.example).slice(0, 175)}"`);
  const secondMeaning = entry.meanings[1]?.definitions?.[0]?.definition || meaning.definitions[1]?.definition;
  if (secondMeaning) bullets.push(`Secondary sense: ${cleanText(secondMeaning).slice(0, 175)}`);
  return {
    headline: `${wordTitle}${pos}: ${cleanText(def.definition).slice(0, 195)}`,
    bullets: bullets.slice(0, 2),
    sourceLabel: `Dictionary · ${wordTitle}`,
    sourceUrl: entry.sourceUrls?.[0] || `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(wordTitle)}`,
    providerKey: 'dict',
    isWebGrounded: true
  };
}

export function extractFromCrossref(data) {
  const items = data?.message?.items;
  if (!Array.isArray(items) || !items.length) return null;
  const top = items[0];
  const title = cleanText(Array.isArray(top.title) ? top.title[0] : (top.title || ''));
  if (!title) return null;
  const journal = cleanText(Array.isArray(top['container-title']) ? top['container-title'][0] : '') || 'Peer-Reviewed Journal';
  const yr = top.published?.['date-parts']?.[0]?.[0] || top.created?.['date-parts']?.[0]?.[0] || '';
  const abstractTxt = cleanText(top.abstract || '');
  const sents = splitSentences(abstractTxt);
  const bullets = [
    `Published in ${journal}${yr ? ` (${yr})` : ''}${top.DOI ? ` · DOI ${top.DOI}` : ''}.`,
    ...(sents[0] ? [clipClean(sents[0], 185)] : [])
  ];
  return {
    headline: `${title}.`,
    bullets: bullets.slice(0, 3),
    sourceLabel: `Crossref · ${journal}`,
    sourceUrl: top.DOI ? `https://doi.org/${encodeURIComponent(top.DOI)}` : null,
    providerKey: 'science',
    isWebGrounded: true
  };
}

export function extractFromPubMed(summaryData) {
  const uids = summaryData?.result?.uids;
  if (!Array.isArray(uids) || !uids.length) return null;
  const doc = summaryData.result[uids[0]];
  if (!doc || !doc.title) return null;
  const title = cleanText(doc.title).replace(/\.$/, '');
  const source = cleanText(doc.source || 'NIH / PubMed');
  const pubdate = cleanText(doc.pubdate || '');
  return {
    headline: `${title} (${source}${pubdate ? `, ${pubdate}` : ''}).`,
    bullets: [
      `Indexed biomedical/psychological literature (PMID ${uids[0]}).`
    ],
    sourceLabel: `PubMed · ${source}`,
    sourceUrl: `https://pubmed.ncbi.nlm.nih.gov/${uids[0]}/`,
    providerKey: 'pubmed',
    isWebGrounded: true
  };
}

export function extractFromDuckDuckGo(data) {
  if (!data || typeof data !== 'object') return null;
  const raw = cleanText(data.Answer || data.AbstractText || data.Definition || '');
  if (!raw || raw.length < 16) return null;
  const sents = splitSentences(raw);
  if (!sents.length) return null;
  const heading = cleanText(data.Heading || data.AbstractSource || 'Reference');
  return {
    headline: clipClean(sents[0], 220),
    bullets: sents.slice(1, 3).map(s => clipClean(s, 185)),
    sourceLabel: heading ? `${heading} (${data.AbstractSource || 'DuckDuckGo'})` : (data.AbstractSource || 'DuckDuckGo'),
    sourceUrl: data.AbstractURL || data.DefinitionURL || null,
    providerKey: 'ddg',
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
    providerKey: 'nhtsa',
    isWebGrounded: true
  };
}

export function extractFromWikipediaFallback(data) {
  const pages = data?.query?.pages;
  if (!pages || typeof pages !== 'object') return null;
  const pageList = Object.values(pages).filter(p => {
    if (!p || !p.extract) return false;
    const t = String(p.title || '');
    if (/^list of\b/i.test(t)) return false;
    return splitSentences(p.extract).length > 0;
  });
  if (!pageList.length) return null;
  pageList.sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
  const top = pageList[0];
  const sents = splitSentences(top.extract);
  if (!sents.length) return null;
  const titleSlug = encodeURIComponent(String(top.title || '').replace(/\s+/g, '_'));
  return {
    headline: clipClean(sents[0], 220),
    bullets: sents.slice(1, 3).map(s => clipClean(s, 185)),
    sourceLabel: `Wikipedia (Fallback) · ${top.title || 'Article'}`,
    sourceUrl: top.title ? `https://en.wikipedia.org/wiki/${titleSlug}` : null,
    providerKey: 'wiki',
    isWebGrounded: true
  };
}

function isWebProxyAvailable(fetcher = null) {
  if (fetcher || typeof window === 'undefined') return false;
  if (isNativeCapacitorRuntime()) return Boolean(getCloudAiApiBase(null));
  return /^https?:$/i.test(window.location?.protocol || '') || Boolean(getCloudAiApiBase(null));
}

export async function probeOnlineSources({ force = false, timeoutMs = 2200, fetcher = null } = {}) {
  const now = Date.now();
  if (!force && activeProbePromise) return activeProbePromise;
  if (!force && onlineState.lastCheckedMs > 0 && (now - onlineState.lastCheckedMs) < 45000 && onlineState.status === 'online') {
    return getOnlineBrainState();
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false && !fetcher) {
    onlineState.status = 'offline';
    onlineState.providers = { googleAi: false, google: false, grok: false, dict: false, science: false, pubmed: false, ddg: false, nhtsa: false, wiki: false };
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
    const useProxy = isWebProxyAvailable(fetcher);
    const isNative = isNativeCapacitorRuntime();

    let proxyErr = null;
    if (useProxy) {
      const statusUrl = resolveAiApiUrl('/api/verify-status', fetcher);
      const statusTimeout = isNative ? Math.max(timeoutMs, 5000) : Math.min(timeoutMs, 1800);
      let aiStatus = await fetchRawSafe(statusUrl, {
        timeoutMs: statusTimeout,
        onError: (msg) => { proxyErr = msg; }
      });
      if (!aiStatus && isNative) {
        aiStatus = await fetchRawSafe(statusUrl, {
          timeoutMs: statusTimeout + 1500,
          onError: (msg) => { proxyErr = msg; }
        });
      }
      const googleAiReady = Boolean(aiStatus?.ok && aiStatus.googleAiAvailable);
      if (googleAiReady || aiStatus?.ok || !isNative) {
        onlineState.providers = {
          googleAi: googleAiReady,
          google: googleAiReady,
          grok: false,
          dict: false,
          science: false,
          pubmed: false,
          ddg: false,
          nhtsa: googleAiReady,
          wiki: false
        };
        onlineState.lastCheckedMs = Date.now();
        onlineState.latencyMs = Math.max(1, Date.now() - t0);
        onlineState.status = googleAiReady ? 'online' : 'offline';
        onlineState.lastError = googleAiReady
          ? null
          : (aiStatus?.ok
            ? 'Google AI key not configured on server'
            : (proxyErr ? `Google AI server unreachable (${proxyErr})` : 'Google AI server unreachable'));
        notifyOnlineState();
        activeProbePromise = null;
        return getOnlineBrainState();
      }
      if (!proxyErr && aiStatus?.ok && !aiStatus.googleAiAvailable) {
        proxyErr = 'Google AI key missing on cloud server';
      }
      // On native Capacitor, if cloud backend isn't reachable yet, fall through to direct public providers so online still works
    }

    const [proxyRes, googleHtmlRes, grokRes, dictRes, ddgRes, pubRes] = await Promise.all([
      useProxy ? fetchRawSafe(resolveAiApiUrl('/api/web-ground?q=Nissan+Leaf', fetcher), { timeoutMs: isNative ? Math.max(timeoutMs, 4000) : timeoutMs }) : Promise.resolve(null),
      !useProxy ? fetchRawSafe('https://www.google.com/search?q=Nissan+Leaf&hl=en&gbv=1', { timeoutMs, fetcher, asText: true }) : Promise.resolve(null),
      fetchRawSafe('https://www.spaceless.com/grokipedia/page/Nissan_Leaf', { timeoutMs, fetcher }),
      fetchRawSafe('https://api.dictionaryapi.dev/api/v2/entries/en/integrity', { timeoutMs, fetcher }),
      fetchRawSafe('https://api.duckduckgo.com/?q=Nissan+Leaf&format=json&no_html=1&skip_disambig=1', { timeoutMs, fetcher }),
      fetchRawSafe('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=lithium&retmode=json&retmax=1', { timeoutMs, fetcher })
    ]);

    const googleAiOk = Boolean(proxyRes?.providers?.googleAi);
    const googleOk = Boolean(googleAiOk || proxyRes?.providers?.google || extractFromGoogleHtml(googleHtmlRes));
    const grokOk = Boolean(proxyRes?.providers?.grok || (grokRes && grokRes.content_text));
    const dictOk = Boolean(Array.isArray(dictRes) && dictRes.length);
    const ddgOk = Boolean(ddgRes && typeof ddgRes === 'object');
    const pubOk = Boolean(pubRes && pubRes.esearchresult);
    onlineState.providers = {
      googleAi: googleAiOk,
      google: googleOk,
      grok: grokOk,
      dict: dictOk,
      science: true,
      pubmed: pubOk,
      ddg: ddgOk,
      nhtsa: googleOk || grokOk || ddgOk,
      wiki: false
    };
    onlineState.lastCheckedMs = Date.now();
    onlineState.latencyMs = Date.now() - t0;
    onlineState.status = (googleAiOk || googleOk || grokOk || dictOk || ddgOk || pubOk) ? 'online' : 'offline';
    if (onlineState.status === 'offline') onlineState.lastError = 'Sources unreachable';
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
    window.addEventListener('online', () => { probeOnlineSources({ force: true }).catch(() => {}); });
    window.addEventListener('offline', () => {
      onlineState.status = 'offline';
      onlineState.providers = { googleAi: false, google: false, grok: false, dict: false, science: false, pubmed: false, ddg: false, nhtsa: false, wiki: false };
      onlineState.lastCheckedMs = Date.now();
      onlineState.lastError = 'Device offline';
      notifyOnlineState();
    });
  }
  if (typeof navigator !== 'undefined' && navigator.connection && typeof navigator.connection.addEventListener === 'function') {
    navigator.connection.addEventListener('change', () => { probeOnlineSources({ force: true }).catch(() => {}); });
  }
  probeOnlineSources({ force: true }).catch(() => {});
}

export async function lookupWebKnowledge(query, { timeoutMs = 2400, fetcher = null, vehicleYear = null, domainHint = 'general' } = {}) {
  const q = String(query || '').trim();
  if (!q || q.length < 3 || isPlainEnglishRepairQuery(q)) return null;
  const normKey = `${domainHint}:${q.toLowerCase().replace(/\s+/g, ' ')}`;

  if (typeof navigator !== 'undefined' && navigator.onLine === false && !fetcher) {
    return searchCachedWebKnowledge(q, domainHint);
  }

  // Instant <1ms cache recall when not explicitly testing a custom fetcher
  if (!fetcher) {
    const cachedFast = searchCachedWebKnowledge(q, domainHint);
    if (cachedFast) return cachedFast;
  }

  const t0 = Date.now();
  let hit = null;

  // Tier 1A: Exact formal English word definition -> Free Dictionary API (defer slang to Grokipedia first)
  const singleWord = extractSingleDefineWord(q);
  const isSlangWord = EV_SLANG_PATTERNS.some(re => re.test(q));
  if (singleWord && !isSlangWord) {
    const dictJson = await fetchRawSafe(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(singleWord)}`, { timeoutMs, fetcher });
    hit = extractFromDictionary(dictJson);
    if (hit) onlineState.providers.dict = true;
  }

  // Tier 1B: Psychological / Physiological questions -> PubMed NIH Research
  if (!hit && (domainHint === 'bio_psych' || /\b(sleep|fatigue|drowsy|stress|anxiety|cortisol|hydration|caffeine|circadian|microsleep|psychology|physiology|focus|reaction time)\b/i.test(q))) {
    const searchJson = await fetchRawSafe(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${encodeURIComponent(q)}&retmode=json&retmax=1`, { timeoutMs, fetcher });
    const id = searchJson?.esearchresult?.idlist?.[0];
    if (id) {
      const sumJson = await fetchRawSafe(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${encodeURIComponent(id)}&retmode=json`, { timeoutMs, fetcher });
      hit = extractFromPubMed(sumJson);
      if (hit) onlineState.providers.pubmed = true;
    }
  }

  // Tier 1C: Automotive Safety / Recall -> NHTSA Official ODI
  if (!hit && /\b(recall|nhtsa|tsb|campaign|safety|24v|25v|26v)\b/i.test(q)) {
    const yr = (q.match(/\b(201[1-9]|202[0-6])\b/) || [])[1] || vehicleYear || 2018;
    const nhtsaJson = await fetchRawSafe(`https://api.nhtsa.gov/recalls/recallsByVehicle?make=nissan&model=leaf&modelYear=${yr}`, { timeoutMs, fetcher });
    hit = extractFromNhtsaRecalls(nhtsaJson, yr);
    if (hit) onlineState.providers.nhtsa = true;
  }

  // Tier 2 (Primary Fast Engine): Parallel Google + Grokipedia Race (via /api/web-ground or direct CapacitorHttp/fetcher)
  if (!hit) {
    if (isWebProxyAvailable(fetcher)) {
      const proxyRes = await fetchRawSafe(resolveAiApiUrl(`/api/web-ground?q=${encodeURIComponent(q)}`, fetcher), { timeoutMs });
      const cand = proxyRes?.hit || null;
      if (cand && isWebResultRelevant(q, cand)) {
        hit = cand;
        if (cand.providerKey === 'google') onlineState.providers.google = true;
        if (cand.providerKey === 'grok') onlineState.providers.grok = true;
      }
    }

    if (!hit) {
      const slug = extractSubjectSlug(q);
      const grokPromise = slug
        ? (async () => {
            const grokJson = await fetchRawSafe(`https://www.spaceless.com/grokipedia/page/${encodeURIComponent(slug)}`, { timeoutMs, fetcher });
            const parsedJson = extractFromGrokipediaJson(grokJson);
            if (parsedJson && isWebResultRelevant(q, parsedJson)) return parsedJson;
            const grokUrl = `https://grokipedia.com/page/${encodeURIComponent(slug)}`;
            const grokHtml = await fetchRawSafe(grokUrl, { timeoutMs, fetcher, asText: true });
            const parsedHtml = extractFromGrokipediaHtml(grokHtml, grokUrl);
            return (parsedHtml && isWebResultRelevant(q, parsedHtml)) ? parsedHtml : null;
          })()
        : Promise.resolve(null);

      const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(q)}&hl=en&gbv=1&num=5`;
      const googlePromise = fetchRawSafe(googleUrl, { timeoutMs, fetcher, asText: true })
        .then(html => {
          const parsed = extractFromGoogleHtml(html, googleUrl);
          return (parsed && isWebResultRelevant(q, parsed)) ? parsed : null;
        });

      const [grokSettled, googleSettled] = await Promise.allSettled([grokPromise, googlePromise]);
      const grokCand = grokSettled.status === 'fulfilled' ? grokSettled.value : null;
      const googleCand = googleSettled.status === 'fulfilled' ? googleSettled.value : null;

      if (grokCand) {
        hit = grokCand;
        onlineState.providers.grok = true;
      }
      if (googleCand) {
        onlineState.providers.google = true;
        if (!hit) hit = googleCand;
      }
    }
  }

  // Tier 3: Crossref Peer-Reviewed Engineering/Science fallback
  if (!hit && /\b(thermal|runaway|lithium|electrolyte|chemistry|oxide|impedance|anode|cathode|aerodynamic|physics|battery)\b/i.test(q)) {
    const crJson = await fetchRawSafe(`https://api.crossref.org/works?query=${encodeURIComponent(q)}&rows=1`, { timeoutMs, fetcher });
    const cand = extractFromCrossref(crJson);
    if (cand && isWebResultRelevant(q, cand)) {
      hit = cand;
      onlineState.providers.science = true;
    }
  }

  // Tier 4: DuckDuckGo Instant Answer fallback
  if (!hit) {
    const ddgJson = await fetchRawSafe(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`, { timeoutMs, fetcher });
    const cand = extractFromDuckDuckGo(ddgJson);
    if (cand && isWebResultRelevant(q, cand)) {
      hit = cand;
      onlineState.providers.ddg = true;
    }
  }

  // Tier 5: Wikipedia STRICTLY as Last-Resort Tiebreaker (never prime source, filters "List of..." & irrelevant stubs)
  const EV_OR_TECH_TOPIC_RE = /\b(nissan|leaf|ze0|aze0|ze1|chademo|j1772|evse|lithium|battery|anode|cathode|electrolyte|inverter|regenerative|kilowatt|voltage|impedance|soh|bms|thermocouple)\b/i;
  if (!hit && EV_OR_TECH_TOPIC_RE.test(q)) {
    const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=2&format=json&origin=*`;
    const wikiJson = await fetchRawSafe(wikiUrl, { timeoutMs, fetcher });
    const cand = extractFromWikipediaFallback(wikiJson);
    if (cand && isWebResultRelevant(q, cand)) {
      hit = cand;
      onlineState.providers.wiki = true;
    }
  }

  if (hit) {
    onlineState.status = 'online';
    onlineState.lastCheckedMs = Date.now();
    onlineState.latencyMs = Date.now() - t0;
    notifyOnlineState();
    saveCachedKnowledge(normKey, hit, q);
    return hit;
  }

  return searchCachedWebKnowledge(q, domainHint);
}

// --- Grokipedia-First Unfamiliar Word & EV Slang Disambiguator ---
const KNOWN_EV_AND_COMMON_TOKENS = new Set([
  'nissan', 'leaf', 'battery', 'pack', 'cell', 'cells', 'volt', 'voltage', 'volts', 'amps', 'ampere',
  'watt', 'watts', 'kwh', 'range', 'mile', 'miles', 'speed', 'charge', 'charging', 'charger', 'fast',
  'quick', 'slow', 'level', 'heater', 'heat', 'pump', 'cold', 'winter', 'summer', 'temp', 'temperature',
  'soh', 'soc', 'ah', 'hx', 'dtc', 'dtcs', 'code', 'codes', 'fault', 'error', 'brake', 'brakes',
  'regen', 'motor', 'inverter', 'converter', 'relay', 'fuse', 'cable', 'port', 'plug', 'chademo',
  'j1772', 'ccs', 'tire', 'tires', 'wheel', 'axle', 'drive', 'driving', 'trip', 'route', 'hill',
  'grade', 'elevation', 'power', 'energy', 'efficiency', 'health', 'life', 'years', 'year', 'month',
  'months', 'recall', 'safety', 'warranty', 'reset', 'tamper', 'bms', 'lbc', 'vcm', 'obc', 'pdm',
  'ze0', 'aze0', 'ze1', 'spread', 'sag', 'weak', 'balance', 'balancing', 'thermal', 'cooling',
  'liquid', 'air', 'garage', 'overnight', 'preheat', 'climate', 'timer', 'defrost', 'seats',
  'lights', 'hazard', 'lock', 'locks', 'door', 'doors', 'window', 'windows', 'mirror', 'wiper',
  'clean', 'plain', 'english', 'breakdown', 'technical', 'help', 'check', 'explain', 'define',
  'meaning', 'means', 'slang', 'term', 'word', 'phrase', 'about', 'hello', 'thanks', 'today'
]);

const EV_SLANG_PATTERNS = [
  /\b(hypermil(?:e|ing|er)|iceing|ic['’]?d|vampire\s+drain|phantom\s+drain|turtle\s*(?:mode|creep(?:ing)?)?|bricked|rapidgate|gom|guess-?o-?meter|granny\s*charger|yo-?yo(?:ing)?|range\s+anxiety|one-?pedal|cobalt-?free|solid-?state)\b/i
];

export function extractSlangOrTerm(query = '') {
  const q = String(query || '').trim();
  for (const re of EV_SLANG_PATTERNS) {
    const m = q.match(re);
    if (m && m[1]) return m[1].toLowerCase().replace(/\s+/g, ' ').trim();
  }
  const explicit = q.match(/^(?:what\s+(?:does|is|are)\s+(?:the\s+(?:slang|term)\s+)?(?:a|an|the)?|meaning\s+of|define|slang(?:\s+term)?(?:\s+for)?)\s+["']?([a-z0-9][a-z0-9\s-]{2,32})["']?(?:\s+(?:mean|slang|in\s+ev\s+terms))?\??$/i);
  if (explicit && explicit[1]) {
    return explicit[1].trim().toLowerCase();
  }
  return null;
}

export function detectUnfamiliarTerms(query = '', { extraKnownVocab = null } = {}) {
  const q = String(query || '').trim();
  if (!q || isPlainEnglishRepairQuery(q)) return [];
  const slangPhrase = extractSlangOrTerm(q);
  const candidates = [];
  if (slangPhrase && !KNOWN_EV_AND_COMMON_TOKENS.has(slangPhrase)) {
    candidates.push(slangPhrase);
  }
  const tokens = tokenizeWebQuery(q);
  for (const tok of tokens) {
    const stem = stemWebToken(tok);
    if (KNOWN_EV_AND_COMMON_TOKENS.has(tok) || KNOWN_EV_AND_COMMON_TOKENS.has(stem)) continue;
    if (extraKnownVocab && (extraKnownVocab.has(tok) || extraKnownVocab.has(stem))) continue;
    if (tok.length >= 5 && !/^\d+$/.test(tok) && !candidates.includes(tok)) {
      candidates.push(tok);
    }
  }
  return candidates.slice(0, 3);
}

export async function disambiguateWordWithGrokipedia(termOrQuery = '', { timeoutMs = 1100, fetcher = null } = {}) {
  const term = extractSlangOrTerm(termOrQuery) || String(termOrQuery || '').replace(/[?!."']+$/g, '').trim().toLowerCase();
  if (!term || term.length < 3) return null;

  if (!fetcher) {
    const cached = searchCachedWebKnowledge(term, 'slang_term');
    if (cached && cached.headline) {
      return { term, hit: cached, fromCache: true };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false && !fetcher) {
    return null;
  }

  let hit = null;

  // 1) Web proxy mode=slang&prefer=grok when running in browser without test fetcher
  if (isWebProxyAvailable(fetcher)) {
    const proxyRes = await fetchRawSafe(resolveAiApiUrl(`/api/web-ground?q=${encodeURIComponent(term)}&mode=slang&prefer=grok`, fetcher), { timeoutMs });
    if (proxyRes?.hit && isWebResultRelevant(term, proxyRes.hit)) {
      hit = proxyRes.hit;
    }
  }

  // 2) Grokipedia FIRST (spaceless JSON + grokipedia.com HTML)
  if (!hit) {
    const slug = extractSubjectSlug(term);
    if (slug) {
      const grokJson = await fetchRawSafe(`https://www.spaceless.com/grokipedia/page/${encodeURIComponent(slug)}`, { timeoutMs, fetcher });
      const parsedJson = extractFromGrokipediaJson(grokJson);
      if (parsedJson && isWebResultRelevant(term, parsedJson)) {
        hit = parsedJson;
      } else {
        const grokUrl = `https://grokipedia.com/page/${encodeURIComponent(slug)}`;
        const grokHtml = await fetchRawSafe(grokUrl, { timeoutMs, fetcher, asText: true });
        const parsedHtml = extractFromGrokipediaHtml(grokHtml, grokUrl);
        if (parsedHtml && isWebResultRelevant(term, parsedHtml)) {
          hit = parsedHtml;
        }
      }
    }
    if (hit) onlineState.providers.grok = true;
  }

  // 3) Free Dictionary fallback ONLY if Grokipedia missed & single-word term
  if (!hit && /^[a-z-]{3,28}$/i.test(term)) {
    const dictJson = await fetchRawSafe(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(term)}`, { timeoutMs, fetcher });
    const parsedDict = extractFromDictionary(dictJson);
    if (parsedDict && isWebResultRelevant(term, parsedDict)) {
      hit = parsedDict;
      onlineState.providers.dict = true;
    }
  }

  // 4) Google Search last fallback for slang phrasing
  if (!hit) {
    const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(`${term} meaning`)}&hl=en&gbv=1&num=4`;
    const gHtml = await fetchRawSafe(googleUrl, { timeoutMs, fetcher, asText: true });
    const parsedG = extractFromGoogleHtml(gHtml, googleUrl);
    if (parsedG && isWebResultRelevant(term, parsedG)) {
      hit = parsedG;
      onlineState.providers.google = true;
    }
  }

  if (!hit) return null;
  saveCachedKnowledge(`slang_term:${term}`, hit, `what is ${term}`);
  return { term, hit, fromCache: false };
}

// --- Async Google Factual Verification (Skip Live Car Math, Log ONLY When Wrong) ---
const LIVE_CAR_MATH_TOOLS = new Set([
  'SOC / Range Estimator',
  'Smart Arrival Range',
  'Weather Range',
  'Degradation Model',
  'Cell Balance Diagnostic',
  'Live Telemetry Diagnostic',
  'BMS Fraud & Tamper Audit',
  '12V Aux Battery Watch',
  'Pack Longevity Estimator',
  'Calculator',
  'Unit Converter',
  'Physio-Psych Care',
  'Psych & Calm Co-Pilot',
  'Experiential Memory',
  'Intent Clarification',
  'Plain-English Translator',
  'Technical Breakdown'
]);

const SKIP_PSYCH_STATES = new Set(['repair', 'deep_dive', 'checkin', 'memory_log', 'crisis', 'frustration']);

export function isPersonalTelemetryQuery(rawQuery = '', ans = null, { hasLiveTelemetry = null } = {}) {
  const qLower = String(rawQuery || '').toLowerCase();
  const toolName = ans?.tool || ans?.proof?.tool || '';
  const asksGeneralSpec = /\b(does (?:a|the) (?:20\d{2}|ze0|aze0|ze1|nissan|leaf)|which year|what year|what chemistry|did nissan|recall|nhtsa|thermal runaway|chademo|heat pump|e-?pedal|standard on|equipped with|horsepower|top speed)\b/i.test(qLower);
  if (asksGeneralSpec) return false;
  const asksCareOrGeneralHowTo = /\b(clean|cleaning|wash|washing|detail|detailing|carpet|carpets|floor\s*mat|mats|upholstery|stain|stains|odor|smell|leather|paint|wax|polish|shampoo|vacuum|wiper|wipers|cabin\s*filter|headlight|bulb|fuse|what\s+do\s+i\s+use|how\s+do\s+i\s+(?:clean|wash|wax|replace|change|remove)|what\s+(?:does|do)\s+.+\s+mean|define\s+|meaning\s+of\s+)\b/i.test(qLower);
  if (asksCareOrGeneralHowTo) return false;
  if (hasLiveTelemetry === false && ans?.headline && isNoAnswerOfflineDraft(ans.headline, { isIdk: ans.critic?.verdict === 'IDK_LOGGED', isPersonalTelemetry: false, hasLiveTelemetry: false })) {
    return false;
  }
  if (LIVE_CAR_MATH_TOOLS.has(toolName)) return true;
  if (/\b(right now|can i make it|reach home|how are we doing|should i worry|at \d+\s*(?:mph|%))\b/i.test(qLower)) return true;
  const mentionsMyVehicle = /\bmy\s+(?:car|leaf|pack|battery|soh|soc|hx|12v|cell|cells|range|tires?|tpms|commute|trip|nissan\s+leaf)\b/i.test(qLower);
  const asksLiveMeasurement = /\b(soh|soc|hx|bars|health|status|spread|sag|voltage|12v|cell|cells|range|miles|tpms|psi|pressure|fault|dtc|code|codes|temp|temperature|charge\s*level|how\s+much\s+(?:charge|range|battery)|how\s+is\s+my)\b/i.test(qLower);
  return Boolean(mentionsMyVehicle && asksLiveMeasurement);
}

const NON_VERIFY_CONVERSATIONAL_TOOLS = new Set([
  'Human Partner Voice',
  'Situational Check-In',
  'Offline Status Check',
  'Companion Briefing',
  'Companion Coach',
  'Conscious Reset',
  'Intent Clarification',
  'Experiential Memory'
]);

export function shouldVerifyFactualAnswer(rawQuery = '', ans = null, liveCtx = {}, { allowWeb = false, usedWebPhase2 = false, psychState = 'standard', allowOnline = false, forceVerify = false } = {}) {
  if (!allowWeb || !ans || !ans.headline) return false;
  if (psychState === 'repair' || isPlainEnglishRepairQuery(rawQuery)) return false;
  if (!forceVerify && (SKIP_PSYCH_STATES.has(psychState) || ans.isHumanized || NON_VERIFY_CONVERSATIONAL_TOOLS.has(ans.tool) || isConversationalOrLowSignalQuery(rawQuery))) {
    return false;
  }
  if (ans.tool === 'Intent Clarification') return false;
  // Already internally labeled as a verified saved/preloaded article — skip redundant online re-check & prevent double-saving
  const asksLiveBreaking = /\b(recall|nhtsa|latest|today|2025|2026|current|news|stop\s*drive|campaign)\b/i.test(String(rawQuery || ''));
  if (
    !forceVerify &&
    !asksLiveBreaking &&
    (ans.isSavedLearnedAnswer || ans.savedVerified || ans.savedArticleTag === 'lp_verified_saved_v1' || ans.verifyStatus === 'saved_verified')
  ) {
    return false;
  }
  if (usedWebPhase2 && !allowOnline && !forceVerify) return false;
  return String(rawQuery || '').trim().length >= 2;
}

export function buildGoogleVerifyQuery(rawQuery = '', ans = null) {
  const raw = String(rawQuery || '').trim();
  const cleaned = raw
    .replace(/\b(in my car|on my leaf|can you tell me|please|right now)\b/gi, ' ')
    .replace(/[?!.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (isPersonalTelemetryQuery(raw, ans)) {
    const low = raw.toLowerCase();
    if (/\b(soh|health|degrad|life|last|bars|hx)\b/.test(low)) return 'Nissan Leaf battery state of health degradation';
    if (/\b(12v|aux|u1000|brownout)\b/.test(low)) return 'Nissan Leaf 12V auxiliary battery diagnostics';
    if (/\b(cell|spread|sag|weak|balance)\b/.test(low)) return 'Nissan Leaf battery cell voltage balance weak module';
    if (/\b(tamper|reset|fraud|bms)\b/.test(low)) return 'Nissan Leaf BMS reset battery health audit';
    if (/\b(charge|charging|chademo|rapidgate|fast)\b/.test(low)) return 'Nissan Leaf CHAdeMO DC fast charging speed';
    if (/\b(miles|range|make it|reach|mph|trip|winter|cold|heat)\b/.test(low)) return 'Nissan Leaf real world driving range efficiency';
    return 'Nissan Leaf electric vehicle battery diagnostics';
  }

  if (/^(hi|hello|hey|thanks|thank you|good morning|good night|ok|cool|how are we doing)\b/i.test(cleaned)) {
    return 'Nissan Leaf electric vehicle';
  }

  const needsLeafCtx = /\b(heat pump|e-?pedal|chademo|rapidgate|ze0|aze0|ze1|bms|hx|lbc|lizard battery|24 kwh|30 kwh|40 kwh|62 kwh)\b/i.test(cleaned)
    && !/\b(nissan|leaf)\b/i.test(cleaned);
  return (needsLeafCtx ? `Nissan Leaf ${cleaned}` : cleaned).slice(0, 140);
}

function extractUnitNumbers(text = '') {
  const out = [];
  const re = /(\d+(?:\.\d+)?)\s*(kwh|kw|km|mi|miles|v|volts|mph|%|c|°c|f|°f)\b/gi;
  let m;
  while ((m = re.exec(String(text || ''))) !== null) {
    const val = parseFloat(m[1]);
    let unit = m[2].toLowerCase().replace(/^°/, '');
    if (unit === 'miles') unit = 'mi';
    if (unit === 'volts') unit = 'v';
    if (Number.isFinite(val)) out.push({ val, unit });
  }
  return out;
}

function detectSentencePolarity(text = '') {
  const low = ` ${String(text || '').toLowerCase()} `;
  const neg = /\b(no,|does not|doesn't|did not|didn't|do not|don't|never|cannot|can't|not equipped|not supported|no heat pump|no e-pedal|lacks|without|unsafe|do not charge|recalled)\b/.test(low);
  const pos = /\b(yes,|does have|is equipped|includes|standard on|came standard|is supported|safe to|recommended|available on)\b/.test(low);
  if (neg && !pos) return 'negative';
  if (pos && !neg) return 'positive';
  return 'neutral';
}

export function compareDraftVsGoogleTruth(rawQuery = '', draftAns = null, googleHit = null, { isPersonalTelemetry = false } = {}) {
  if (!draftAns || !draftAns.headline || !googleHit || !googleHit.headline) {
    return { appropriate: true, reason: 'no_google_hit' };
  }

  const verifyQ = buildGoogleVerifyQuery(rawQuery, draftAns);
  if (!isWebResultRelevant(verifyQ, googleHit) && !isWebResultRelevant(rawQuery, googleHit)) {
    return { appropriate: true, reason: 'irrelevant_google_hit' };
  }

  const draftText = `${draftAns.headline} ${(draftAns.bullets || []).join(' ')}`;
  const googleText = `${googleHit.headline} ${(googleHit.bullets || []).join(' ')}`;

  // 1) Explicit correction signal (real snippets or test assertions)
  const explicitMatch = googleText.match(/^(?:INCORRECT|NOT APPROPRIATE|WRONG|FALSE|CONTRADICTION)\s*[:\-–]\s*(.+)$/i)
    || googleText.match(/\b(?:INCORRECT|NOT APPROPRIATE|CONTRADICTS|ACTUALLY)\s*[:\-]\s*(.+)$/i);
  if (explicitMatch && explicitMatch[1]) {
    const cleanCorr = clipClean(explicitMatch[1].trim(), 215);
    return {
      appropriate: false,
      reason: 'explicit_correction',
      correctionHit: {
        ...googleHit,
        headline: cleanCorr,
        bullets: googleHit.bullets?.length ? googleHit.bullets : [`Verified online (${googleHit.sourceLabel || 'Web'})`]
      }
    };
  }

  // 2) Safety / recall mismatch (draft says safe/none, online source warns of active recall or hazard)
  const draftClaimsSafeOrNoRecall = /\b(no recalls?|no active recalls?|zero recalls?|safe to fast charge|completely safe|not a hazard)\b/i.test(draftText);
  const googleWarnsRecallOrHazard = /\b(nhtsa\s+campaign|\d{2}v-?\d{3}|safety recall|recalled for|fire risk|thermal runaway|stop drive|do not fast charge|level 3 restriction)\b/i.test(googleText);
  if (draftClaimsSafeOrNoRecall && googleWarnsRecallOrHazard) {
    return { appropriate: false, reason: 'safety_recall_mismatch', correctionHit: googleHit };
  }

  // 2.5) Off-topic or IDK draft when verified online answer directly covers the user's subject
  const draftIsIdk = draftAns.critic?.verdict === 'IDK_LOGGED' || /i don'?t have the full answer/i.test(draftAns.headline);
  if (draftIsIdk) {
    return { appropriate: false, reason: 'idk_draft_resolved', correctionHit: googleHit };
  }
  if (!isPersonalTelemetry) {
    const qTokens = tokenizeWebQuery(rawQuery);
    const distinctive = qTokens.filter(t => !GENERIC_WEB_TOKENS.has(t));
    if (distinctive.length > 0) {
      const lowDraft = draftText.toLowerCase();
      const lowGoogle = googleText.toLowerCase();
      const draftHasSubject = distinctive.some(t => lowDraft.includes(t) || lowDraft.includes(stemWebToken(t)));
      const googleHasSubject = distinctive.some(t => lowGoogle.includes(t) || lowGoogle.includes(stemWebToken(t)));
      if (!draftHasSubject && googleHasSubject) {
        return { appropriate: false, reason: 'off_topic_draft', correctionHit: googleHit };
      }
    }
  }

  // Protect live/saved CAN sensor readings from being overwritten by generic web averages or phrasing differences
  if (isPersonalTelemetry) {
    return { appropriate: true, reason: 'verified_telemetry_grounded', googleHit };
  }

  // 3) Polarity flip on matching entities
  const qPolAsked = /^(does|did|do|is|are|was|were|can|will|should|has|have)\b/i.test(String(rawQuery || '').trim());
  const dPol = detectSentencePolarity(draftAns.headline);
  const gPol = detectSentencePolarity(googleHit.headline);
  if (qPolAsked && dPol !== 'neutral' && gPol !== 'neutral' && dPol !== gPol) {
    return { appropriate: false, reason: 'polarity_contradiction', correctionHit: googleHit };
  }

  // 4) Sharp numeric unit discrepancy on quantitative spec questions
  const draftNums = extractUnitNumbers(draftAns.headline);
  const googleNums = extractUnitNumbers(googleHit.headline);
  for (const dn of draftNums) {
    const sameUnit = googleNums.filter(gn => gn.unit === dn.unit);
    if (sameUnit.length > 0 && dn.val > 0) {
      const closest = sameUnit.reduce((a, b) => (Math.abs(a.val - dn.val) < Math.abs(b.val - dn.val) ? a : b));
      const relDiff = Math.abs(closest.val - dn.val) / Math.max(1, closest.val);
      if (relDiff >= 0.35 && Math.abs(closest.val - dn.val) >= 5) {
        return { appropriate: false, reason: 'numeric_spec_mismatch', correctionHit: googleHit };
      }
    }
  }

  return { appropriate: true, reason: 'verified_appropriate', googleHit };
}

export async function verifyAnswerWithGoogle(
  rawQuery = '',
  draftAns = null,
  {
    timeoutMs = 24000,
    fetcher = null,
    vehicleContext = '',
    hasLiveTelemetry = null,
    psychState = 'standard',
    useAiVerifyEndpoint = false
  } = {}
) {
  const t0 = Date.now();
  if (!rawQuery || !draftAns || !draftAns.headline) {
    return { appropriate: true, reason: 'missing_draft', verifiedOnline: false, elapsedMs: 0 };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false && !fetcher) {
    return { appropriate: true, reason: 'offline', verifiedOnline: false, elapsedMs: 0 };
  }

  const inferredLive = hasLiveTelemetry !== null
    ? Boolean(hasLiveTelemetry)
    : /\bobd\s+connected\b/i.test(String(vehicleContext || ''));
  const personalTelemetry = isPersonalTelemetryQuery(rawQuery, draftAns, { hasLiveTelemetry: inferredLive });
  const isIdk = isNoAnswerOfflineDraft(draftAns.headline, {
    isIdk: draftAns.critic?.verdict === 'IDK_LOGGED',
    isPersonalTelemetry: personalTelemetry,
    hasLiveTelemetry: inferredLive
  });
  const verifyQ = buildGoogleVerifyQuery(rawQuery, draftAns);
  const memoKey = `${String(rawQuery).trim().toLowerCase()}::${draftAns.headline.slice(0, 72).toLowerCase()}`;
  const memoHit = !fetcher ? verifyMemoMap.get(memoKey) : null;
  if (memoHit && (Date.now() - memoHit.ts) < VERIFY_MEMO_TTL_MS) {
    return { ...memoHit.result, elapsedMs: Math.max(1, Date.now() - t0), fromMemo: true };
  }

  // Primary Unified Brain: Server-side Google AI (@google/genai + Google Search + Question-Type Master Prompts)
  if (isWebProxyAvailable(fetcher) || useAiVerifyEndpoint) {
    const reqPayload = {
      query: rawQuery,
      draftHeadline: draftAns.headline,
      draftBullets: Array.isArray(draftAns.bullets) ? draftAns.bullets.slice(0, 4) : [],
      vehicleContext,
      isPersonalTelemetry: personalTelemetry,
      hasLiveTelemetry: inferredLive,
      isIdk,
      psychState
    };
    const verifyUrl = resolveAiApiUrl('/api/verify-answer', useAiVerifyEndpoint ? fetcher : null);
    const postOpts = { timeoutMs, fetcher: useAiVerifyEndpoint ? fetcher : null };
    let aiRes = await postJsonSafe(verifyUrl, reqPayload, postOpts);
    if ((!aiRes || !aiRes.ok) && (!fetcher || useAiVerifyEndpoint)) {
      await new Promise(r => setTimeout(r, 450));
      aiRes = await postJsonSafe(verifyUrl, reqPayload, postOpts);
    }

    if (aiRes && aiRes.ok) {
      onlineState.providers.googleAi = true;
      onlineState.providers.google = true;
      onlineState.status = 'online';
      onlineState.lastCheckedMs = Date.now();
      notifyOnlineState();

      const aiVerdict = {
        appropriate: Boolean(aiRes.appropriate),
        reason: aiRes.reason || (aiRes.appropriate ? 'verified_appropriate' : 'ai_correction'),
        verifiedOnline: true,
        providerLabel: aiRes.providerLabel || 'Google AI',
        questionType: aiRes.questionType || null,
        questionTypeLabel: aiRes.questionTypeLabel || null,
        offlineBucket: aiRes.offlineBucket || null,
        wasTruncated: Boolean(aiRes.wasTruncated || aiRes.correctionHit?.wasTruncated),
        correctionHit: aiRes.correctionHit || null,
        elapsedMs: aiRes.elapsedMs || Math.max(1, Date.now() - t0)
      };

      if (!fetcher) {
        verifyMemoMap.set(memoKey, { ts: Date.now(), result: aiVerdict });
        if (verifyMemoMap.size > 150) {
          const oldestKey = verifyMemoMap.keys().next().value;
          if (oldestKey) verifyMemoMap.delete(oldestKey);
        }
      }
      return aiVerdict;
    }

    // In browser mode, don't mask unavailable Google AI; on native Capacitor, fall through to direct public grounding
    if (!isNativeCapacitorRuntime()) {
      return {
        appropriate: true,
        reason: 'google_ai_unavailable',
        verifiedOnline: false,
        providerLabel: 'Google AI',
        elapsedMs: Math.max(1, Date.now() - t0)
      };
    }
  }

  // Fallback path (used in custom fetcher tests or native offline-capable builds when cloud Google AI is unreachable)
  let verifyHit = null;
  if (isWebProxyAvailable(fetcher) && !isNativeCapacitorRuntime()) {
    const proxyRes = await fetchRawSafe(resolveAiApiUrl(`/api/web-ground?q=${encodeURIComponent(verifyQ)}&mode=verify`, fetcher), { timeoutMs: Math.min(timeoutMs, 2200) });
    if (proxyRes?.hit && isWebResultRelevant(rawQuery, proxyRes.hit)) verifyHit = proxyRes.hit;
  }

  if (!verifyHit) {
    const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(verifyQ)}&hl=en&gbv=1&num=5`;
    const html = await fetchRawSafe(googleUrl, { timeoutMs: Math.min(timeoutMs, 2200), fetcher, asText: true });
    verifyHit = extractFromGoogleHtml(html, googleUrl);
  }

  if (verifyHit) {
    if (verifyHit.providerKey === 'google') onlineState.providers.google = true;
    if (verifyHit.providerKey === 'grok') onlineState.providers.grok = true;
    onlineState.status = 'online';
    onlineState.lastCheckedMs = Date.now();
    notifyOnlineState();
  }

  const verdict = compareDraftVsGoogleTruth(rawQuery, draftAns, verifyHit, { isPersonalTelemetry: personalTelemetry });
  const providerNameMap = {
    google_ai: 'Google AI',
    google: 'Google',
    grok: 'Grokipedia',
    ddg: 'Web Search',
    wiki: 'Web Reference'
  };
  const enriched = {
    ...verdict,
    verifiedOnline: Boolean(verifyHit),
    providerLabel: verifyHit ? (providerNameMap[verifyHit.providerKey] || verifyHit.sourceLabel || 'Online') : 'Online',
    elapsedMs: Math.max(1, Date.now() - t0)
  };
  if (!fetcher && verifyHit) {
    verifyMemoMap.set(memoKey, { ts: Date.now(), result: enriched });
    if (verifyMemoMap.size > 150) {
      const oldestKey = verifyMemoMap.keys().next().value;
      if (oldestKey) verifyMemoMap.delete(oldestKey);
    }
  }
  return enriched;
}

export async function expandAnswerWithGoogle(
  rawQuery = '',
  currentAns = null,
  {
    timeoutMs = 22000,
    fetcher = null,
    vehicleContext = '',
    mode = 'continue'
  } = {}
) {
  const t0 = Date.now();
  const q = String(rawQuery || '').trim();
  if (!q || !currentAns) {
    return { ok: false, bullets: [], hasMore: false, elapsedMs: 0 };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false && !fetcher) {
    return { ok: false, reason: 'offline', bullets: [], hasMore: false, elapsedMs: 0 };
  }
  const canUseEndpoint = Boolean(fetcher) || isWebProxyAvailable(null);
  if (!canUseEndpoint) {
    return { ok: false, reason: 'no_endpoint', bullets: [], hasMore: false, elapsedMs: 0 };
  }

  const payload = {
    query: q,
    currentHeadline: String(currentAns.headline || '').slice(0, 500),
    currentBullets: Array.isArray(currentAns.bullets) ? currentAns.bullets.slice(0, 12).map(String) : [],
    vehicleContext: String(vehicleContext || '').slice(0, 180),
    mode: mode === 'expand' ? 'expand' : 'continue'
  };

  const expandUrl = resolveAiApiUrl('/api/expand-answer', fetcher);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, 400));
    const data = await postJsonSafe(expandUrl, payload, { timeoutMs: Math.min(timeoutMs, 18000), fetcher });
    if (data && data.ok && Array.isArray(data.bullets) && data.bullets.length > 0) {
      return {
        ok: true,
        providerLabel: data.providerLabel || 'Google AI',
        summary: data.summary || '',
        bullets: data.bullets,
        hasMore: Boolean(data.hasMore),
        elapsedMs: data.elapsedMs || Math.max(1, Date.now() - t0)
      };
    }
  }
  return { ok: false, reason: 'unavailable', bullets: [], hasMore: false, elapsedMs: Math.max(1, Date.now() - t0) };
}


