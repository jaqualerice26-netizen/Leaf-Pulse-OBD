// LeafPulse v13.0 — Multi-Source Epistemic Web Grounder (Grokipedia, Free Dictionary, Crossref, PubMed, NHTSA, DDG; Wikipedia last-resort only)
// Supports native CapacitorHttp (zero CORS) + 15 MB persistent learned cache inside the 200 MB envelope.

import { clipClean, isPlainEnglishRepairQuery } from './psych-narrator.js';

export const MAX_LEARNED_CACHE_BYTES = 15 * 1024 * 1024;
const CACHE_STORAGE_KEY = 'lp_web_knowledge_cache_v2';

const onlineState = {
  status: 'offline', // 'offline' | 'checking' | 'online'
  providers: { grok: false, dict: false, science: false, pubmed: false, ddg: false, nhtsa: false, wiki: false },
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
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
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
  return merged.filter(s => s.length >= 16 && !/^this is a list of\b/i.test(s) && !/^\)?\s*none of the following lists\b/i.test(s));
}

const WEB_STOPWORDS = new Set([
  'how', 'many', 'much', 'what', 'when', 'where', 'why', 'who', 'which', 'whom', 'whose',
  'do', 'does', 'did', 'done', 'are', 'is', 'was', 'were', 'be', 'been', 'being', 'will',
  'would', 'could', 'should', 'can', 'may', 'might', 'must', 'think', 'know', 'tell', 'say',
  'the', 'and', 'for', 'with', 'from', 'into', 'onto', 'about', 'that', 'this', 'these',
  'those', 'there', 'their', 'your', 'you', 'mine', 'ours', 'have', 'has', 'had', 'get',
  'got', 'last', 'long', 'make', 'made', 'good', 'best', 'real', 'very', 'just', 'like',
  'years', 'year', 'time', 'days', 'more', 'most', 'some', 'any', 'define', 'definition', 'meaning'
]);

export function isWebResultRelevant(query = '', hit = null) {
  if (!hit || !hit.headline) return false;
  const hay = `${hit.sourceLabel || ''} ${hit.headline || ''} ${(hit.bullets || []).join(' ')}`.toLowerCase();
  const qLower = String(query || '').toLowerCase();

  // Reject unrelated pop-culture / entertainment stubs when query is not asking about entertainment
  const asksEntertainment = /\b(song|album|music|band|singer|rapper|vtuber|twitch|youtuber|streamer|movie|film|anime|manga|actor|actress|game|football|basketball)\b/.test(qLower);
  if (!asksEntertainment && /\b(debut studio album|girl group|boy band|vtuber|twitch streamer|record label|billboard|discography|filmography|television series|video game|manga series|pop, r&b)\b/.test(hay)) {
    return false;
  }

  const tokens = qLower
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !WEB_STOPWORDS.has(w));

  if (!tokens.length) return false;
  const matched = tokens.filter(t => hay.includes(t) || (t.length >= 5 && hay.includes(t.slice(0, t.length - 1))));
  // Require at least 1 strong content overlap for 1-2 keyword queries, or >= 1 domain/content match overall
  if (matched.length === 0) return false;
  // If user specifically mentioned battery/ev/leaf/car, require at least one automotive/technical/topic keyword OR strong title match
  if (tokens.length >= 2 && matched.length === 1 && /\b(nissan|leaf)\b/.test(matched[0]) && tokens.some(t => !['nissan', 'leaf', 'car'].includes(t))) {
    // Only matched generic "Nissan Leaf" prefix, none of the actual topic words
    const restMatched = tokens.filter(t => !['nissan', 'leaf', 'car'].includes(t) && hay.includes(t));
    if (restMatched.length === 0) return false;
  }
  return true;
}

async function fetchRawSafe(url, { timeoutMs = 2600, fetcher = null, asText = false } = {}) {
  try {
    const capHttp = (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins)
      ? window.Capacitor.Plugins.CapacitorHttp
      : null;
    if (!fetcher && capHttp && typeof capHttp.get === 'function') {
      const res = await Promise.race([
        capHttp.get({ url, connectTimeout: timeoutMs, readTimeout: timeoutMs }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs + 250))
      ]);
      if (res && res.status >= 200 && res.status < 300) {
        if (asText) return typeof res.data === 'string' ? res.data : JSON.stringify(res.data || '');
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
      return asText ? await res.text() : await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch (e) {
    return null;
  }
}

// --- 15 MB Learned Knowledge Cache ---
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
      vault.put({ compartment: 'reflections', key: 'learned_web_kb_v2', value: json }).catch(() => {});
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
    maxMb: 15.0,
    entryCount: count
  };
}

function getCachedKnowledge(normKey) {
  const map = readCacheMap();
  const hit = map[normKey];
  if (!hit || !hit.headline) return null;
  if (Date.now() - (hit.ts || 0) > 14 * 86400 * 1000) return null;
  return { ...hit, fromCache: true };
}

function saveCachedKnowledge(normKey, val) {
  if (!normKey || !val || !val.headline) return;
  const map = readCacheMap();
  map[normKey] = {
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
    .replace(/^(what\s+(?:is|are)\s+(?:a|an|the)?|define\s+|explain\s+|meaning\s+of\s+|tell\s+me\s+about\s+)/i, '')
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

// Demoted tertiary Wikipedia fallback (blocks "This is a list of..." boilerplate)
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

export async function probeOnlineSources({ force = false, timeoutMs = 2600, fetcher = null } = {}) {
  const now = Date.now();
  if (!force && activeProbePromise) return activeProbePromise;
  if (!force && onlineState.lastCheckedMs > 0 && (now - onlineState.lastCheckedMs) < 45000 && onlineState.status === 'online') {
    return getOnlineBrainState();
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false && !fetcher) {
    onlineState.status = 'offline';
    onlineState.providers = { grok: false, dict: false, science: false, pubmed: false, ddg: false, nhtsa: false, wiki: false };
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
    const [grokRes, dictRes, ddgRes, pubRes] = await Promise.all([
      fetchRawSafe('https://www.spaceless.com/grokipedia/page/Nissan_Leaf', { timeoutMs, fetcher }),
      fetchRawSafe('https://api.dictionaryapi.dev/api/v2/entries/en/integrity', { timeoutMs, fetcher }),
      fetchRawSafe('https://api.duckduckgo.com/?q=Nissan+Leaf&format=json&no_html=1&skip_disambig=1', { timeoutMs, fetcher }),
      fetchRawSafe('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=lithium&retmode=json&retmax=1', { timeoutMs, fetcher })
    ]);
    const grokOk = Boolean(grokRes && grokRes.content_text);
    const dictOk = Boolean(Array.isArray(dictRes) && dictRes.length);
    const ddgOk = Boolean(ddgRes && typeof ddgRes === 'object');
    const pubOk = Boolean(pubRes && pubRes.esearchresult);
    onlineState.providers = {
      grok: grokOk,
      dict: dictOk,
      science: true,
      pubmed: pubOk,
      ddg: ddgOk,
      nhtsa: grokOk || ddgOk,
      wiki: false
    };
    onlineState.lastCheckedMs = Date.now();
    onlineState.latencyMs = Date.now() - t0;
    onlineState.status = (grokOk || dictOk || ddgOk || pubOk) ? 'online' : 'offline';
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
      onlineState.providers = { grok: false, dict: false, science: false, pubmed: false, ddg: false, nhtsa: false, wiki: false };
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

export async function lookupWebKnowledge(query, { timeoutMs = 2600, fetcher = null, vehicleYear = null, domainHint = 'general' } = {}) {
  const q = String(query || '').trim();
  if (!q || q.length < 3 || isPlainEnglishRepairQuery(q)) return null;
  const normKey = `${domainHint}:${q.toLowerCase().replace(/\s+/g, ' ')}`;

  if (typeof navigator !== 'undefined' && navigator.onLine === false && !fetcher) {
    return getCachedKnowledge(normKey);
  }

  const t0 = Date.now();
  let hit = null;

  // Tier 1A: Exact word/concept definition -> Free Dictionary API first (NEVER Wikipedia)
  const singleWord = extractSingleDefineWord(q);
  if (singleWord) {
    const dictJson = await fetchRawSafe(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(singleWord)}`, { timeoutMs, fetcher });
    hit = extractFromDictionary(dictJson);
    if (hit) onlineState.providers.dict = true;
  }

  // Tier 2B: Psychological / Physiological questions -> PubMed NIH Research
  if (!hit && (domainHint === 'bio_psych' || /\b(sleep|fatigue|drowsy|stress|anxiety|cortisol|hydration|caffeine|circadian|microsleep|psychology|physiology|focus|reaction time)\b/i.test(q))) {
    const searchJson = await fetchRawSafe(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${encodeURIComponent(q)}&retmode=json&retmax=1`, { timeoutMs, fetcher });
    const id = searchJson?.esearchresult?.idlist?.[0];
    if (id) {
      const sumJson = await fetchRawSafe(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${encodeURIComponent(id)}&retmode=json`, { timeoutMs, fetcher });
      hit = extractFromPubMed(sumJson);
      if (hit) onlineState.providers.pubmed = true;
    }
  }

  // Tier 2C: Automotive Safety / Recall
  if (!hit && /\b(recall|nhtsa|tsb|campaign|safety|24v|25v|26v)\b/i.test(q)) {
    const yr = (q.match(/\b(201[1-9]|202[0-6])\b/) || [])[1] || vehicleYear || 2018;
    const nhtsaJson = await fetchRawSafe(`https://api.nhtsa.gov/recalls/recallsByVehicle?make=nissan&model=leaf&modelYear=${yr}`, { timeoutMs, fetcher });
    hit = extractFromNhtsaRecalls(nhtsaJson, yr);
    if (hit) onlineState.providers.nhtsa = true;
  }

  // Tier 1B: Grokipedia Primary Encyclopedia (Structured wrapper -> Direct Grokipedia HTML fallback)
  if (!hit) {
    const slug = extractSubjectSlug(q);
    if (slug) {
      const grokJson = await fetchRawSafe(`https://www.spaceless.com/grokipedia/page/${encodeURIComponent(slug)}`, { timeoutMs, fetcher });
      let cand = extractFromGrokipediaJson(grokJson);
      if (!cand) {
        const grokUrl = `https://grokipedia.com/page/${encodeURIComponent(slug)}`;
        const grokHtml = await fetchRawSafe(grokUrl, { timeoutMs, fetcher, asText: true });
        cand = extractFromGrokipediaHtml(grokHtml, grokUrl);
      }
      if (cand && isWebResultRelevant(q, cand)) {
        hit = cand;
        onlineState.providers.grok = true;
      }
    }
  }

  // Tier 2A: Crossref Peer-Reviewed Engineering/Science (when technical/science terms appear)
  if (!hit && /\b(thermal|runaway|lithium|electrolyte|chemistry|oxide|impedance|anode|cathode|aerodynamic|physics|battery)\b/i.test(q)) {
    const crJson = await fetchRawSafe(`https://api.crossref.org/works?query=${encodeURIComponent(q)}&rows=1`, { timeoutMs, fetcher });
    const cand = extractFromCrossref(crJson);
    if (cand && isWebResultRelevant(q, cand)) {
      hit = cand;
      onlineState.providers.science = true;
    }
  }

  // Tier 3: DuckDuckGo Instant Answer
  if (!hit) {
    const ddgJson = await fetchRawSafe(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`, { timeoutMs, fetcher });
    const cand = extractFromDuckDuckGo(ddgJson);
    if (cand && isWebResultRelevant(q, cand)) {
      hit = cand;
      onlineState.providers.ddg = true;
    }
  }

  // Tier 4: Wikipedia STRICTLY as Last-Resort Tiebreaker (never prime source, filters "List of..." & irrelevant stubs)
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
    saveCachedKnowledge(normKey, hit);
    return hit;
  }

  return getCachedKnowledge(normKey);
}
