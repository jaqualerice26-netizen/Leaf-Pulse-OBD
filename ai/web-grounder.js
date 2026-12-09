// LeafPulse v11.0.13 — Zero-CAPTCHA Silent Web Knowledge Grounder
// Consulted invisibly ONLY when offline neuro-symbolic confidence is low and online connectivity exists.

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

async function fetchJsonSafe(url, { timeoutMs = 1800, fetcher = null } = {}) {
  try {
    const capHttp = (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins)
      ? window.Capacitor.Plugins.CapacitorHttp
      : null;
    if (!fetcher && capHttp && typeof capHttp.get === 'function') {
      const res = await Promise.race([
        capHttp.get({ url, connectTimeout: timeoutMs, readTimeout: timeoutMs }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs + 150))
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
    sourceLabel: heading ? `${heading} (${data.AbstractSource || 'Instant Reference'})` : (data.AbstractSource || 'Instant Reference'),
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

export async function lookupWebKnowledge(query, { timeoutMs = 1800, fetcher = null } = {}) {
  const q = String(query || '').trim();
  if (!q || q.length < 3) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false && !fetcher) {
    return null;
  }

  const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`;
  const ddgJson = await fetchJsonSafe(ddgUrl, { timeoutMs, fetcher });
  const ddgHit = extractFromDuckDuckGo(ddgJson);
  if (ddgHit) return ddgHit;

  const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=1&format=json&origin=*`;
  const wikiJson = await fetchJsonSafe(wikiUrl, { timeoutMs, fetcher });
  return extractFromWikipedia(wikiJson);
}
