import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  buildVerificationMasterPrompt,
  parseGoogleAiVerifyResponse,
  buildExpandMasterPrompt,
  parseGoogleAiExpandResponse
} from './ai/master-prompts.js';
import { mountBillingRoutes } from './server-billing.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '32kb' }));

// Allow real downloaded Capacitor Android/iOS apps (https://localhost / capacitor://localhost) and PWAs to call /api/*
function isAllowedBillingOrigin(origin, req) {
  if (!origin) return true;
  if (/^(?:https?|capacitor):\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin)) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim().toLowerCase();
  try {
    const u = new URL(origin);
    if (host && u.host.toLowerCase() === host) return true;
    if (u.protocol === 'https:' && (u.hostname.endsWith('.run.app') || u.hostname.endsWith('.web.app') || u.hostname.endsWith('.firebaseapp.com'))) {
      return true;
    }
  } catch {}
  return false;
}

app.use('/api', (req, res, next) => {
  const isBilling = req.path.startsWith('/billing');
  const origin = String(req.headers.origin || '').trim();
  if (isBilling) {
    if (origin && isAllowedBillingOrigin(origin, req)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
});

mountBillingRoutes(app);

let geminiClient = null;
let hydrogenRateLimitedUntil = 0;

const verifyResponseSchema = {
  type: Type.OBJECT,
  properties: {
    appropriate: { type: Type.BOOLEAN },
    reason: { type: Type.STRING },
    headline: { type: Type.STRING },
    bullets: {
      type: Type.ARRAY,
      items: { type: Type.STRING }
    }
  },
  required: ['appropriate', 'reason']
};

const expandResponseSchema = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    bullets: {
      type: Type.ARRAY,
      items: { type: Type.STRING }
    },
    hasMore: { type: Type.BOOLEAN }
  },
  required: ['bullets']
};

function getGeminiClient() {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
    });
  }
  return geminiClient;
}


const staticOpts = {
  dotfiles: 'ignore',
  etag: true,
  lastModified: true,
  setHeaders(res, filePath) {
    if (/\.(?:html|js|mjs|css)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
};

// Serve web asset directories
app.use('/js', express.static(path.join(__dirname, 'js'), staticOpts));
app.use('/ai', express.static(path.join(__dirname, 'ai'), staticOpts));
app.use('/assets', express.static(path.join(__dirname, 'assets'), staticOpts));
app.use('/showcase', express.static(path.join(__dirname, 'public-site'), staticOpts));

// Serve root web entry files
const rootFiles = new Set([
  'index.html',
  'privacy.html',
  'styles.css',
  'styles-motion.css',
  'manifest.json',
  'sw.js',
  'icon-192.png',
  'icon-512.png',
]);

function decodeEntities(raw = '') {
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

function splitCleanSentences(text = '') {
  const cleaned = decodeEntities(text);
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
  return merged.filter(s => s.length >= 20 && !/^(?:cookie|privacy|terms|sign in|skip to|accessibility|feedback|people also ask|all results|images|videos|news|maps|shopping|more)\b/i.test(s));
}

function clipText(raw = '', maxLen = 210) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s || s.length <= maxLen) return s;
  const cut = s.slice(0, maxLen);
  const idx = cut.lastIndexOf(' ');
  return `${(idx > 30 ? cut.slice(0, idx) : cut).replace(/[,;:\-]+$/, '')}…`;
}

function buildGrokipediaSlug(query = '') {
  const cleaned = String(query || '')
    .replace(/^(what\s+(?:is|are|does)\s+(?:a|an|the)?|define\s+|explain\s+|meaning\s+of\s+|tell\s+me\s+about\s+|slang\s+(?:term\s+)?|who\s+(?:is|was|invented|discovered)\s+)/i, '')
    .replace(/\s+(?:mean|slang|in\s+ev\s+terms|in\s+cars?)$/i, '')
    .replace(/[?!."']+$/g, '')
    .trim();
  if (!cleaned) return '';
  const words = cleaned.split(/\s+/).filter(Boolean).slice(0, 5);
  return [words[0].charAt(0).toUpperCase() + words[0].slice(1), ...words.slice(1)].join('_');
}

async function fetchUrlWithTimeout(url, { timeoutMs = 1900, asJson = false, headers = {} } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        ...headers
      }
    });
    if (!res.ok) return null;
    return asJson ? await res.json() : await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parseGoogleSearchHtml(html = '') {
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
      const txt = decodeEntities(m[1]);
      if (txt.length >= 20 && !/^(?:Missing:|Must include:|Did you mean:|Showing results for|Search instead for|People also ask)/i.test(txt)) {
        snippets.push(txt);
      }
    }
  }
  const titleM = stripped.match(/<div[^>]+class="[^"]*BNeawe\s+vvjwJb[^"]*"[^>]*>([\s\S]{4,140}?)<\/div>/i)
    || stripped.match(/<h3[^>]*>([\s\S]{4,140}?)<\/h3>/i);
  const linkM = stripped.match(/href="\/url\?q=(https:\/\/[^"&]+)&/i)
    || stripped.match(/href="(https:\/\/(?!www\.google\.com|accounts\.google\.com|support\.google\.com\/websearch)[^"]+)"/i);

  const sents = splitCleanSentences(snippets.join(' '));
  if (!sents.length) return null;
  let sourceUrl = null;
  if (linkM?.[1]) {
    try {
      const candidateUrl = decodeURIComponent(linkM[1]);
      if (/^https?:\/\//i.test(candidateUrl)) sourceUrl = candidateUrl;
    } catch {}
  }
  const topTitle = titleM ? decodeEntities(titleM[1]).slice(0, 72) : 'Google Search';
  return {
    headline: clipText(sents[0], 215),
    bullets: sents.slice(1, 3).map(s => clipText(s, 185)),
    sourceLabel: `Google · ${topTitle || 'Search'}`,
    sourceUrl,
    providerKey: 'google',
    isWebGrounded: true
  };
}

const GENERIC_SERVER_TOKENS = new Set([
  'nissan', 'leaf', 'car', 'vehicle', 'ev', 'electric',
  'clean', 'cleans', 'cleaning', 'wash', 'washing', 'wipe', 'remove', 'fix',
  'use', 'using', 'put', 'keep', 'best', 'type', 'kind', 'replace', 'install',
  'check', 'safe', 'damage', 'change', 'buy', 'cost', 'worth', 'good', 'bad',
  'work', 'working', 'get', 'make', 'need', 'want', 'help', 'should', 'would'
]);

function tokenMatchesHay(tok = '', hay = '') {
  if (!tok || !hay) return false;
  if (hay.includes(tok)) return true;
  if (tok.endsWith('ies') && tok.length >= 6 && hay.includes(`${tok.slice(0, -3)}y`)) return true;
  if (tok.endsWith('ing') && tok.length >= 6 && hay.includes(tok.slice(0, -3))) return true;
  if (tok.endsWith('es') && tok.length >= 5 && hay.includes(tok.slice(0, -2))) return true;
  if (tok.endsWith('s') && tok.length >= 4 && !tok.endsWith('ss') && hay.includes(tok.slice(0, -1))) return true;
  return false;
}

function isServerHitRelevant(query = '', hit = null) {
  if (!hit || !hit.headline) return false;
  const qLower = String(query || '').toLowerCase();
  const hay = `${hit.sourceLabel || ''} ${hit.headline || ''} ${(hit.bullets || []).join(' ')}`.toLowerCase();
  const stop = new Set(['what', 'when', 'where', 'why', 'who', 'which', 'how', 'does', 'did', 'the', 'and', 'for', 'with', 'about', 'from', 'into', 'are', 'was', 'were', 'can', 'will', 'mean', 'define', 'explain']);
  const toks = qLower.replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(t => t.length >= 3 && !stop.has(t));
  if (!toks.length) return false;

  const distinctiveToks = toks.filter(t => !GENERIC_SERVER_TOKENS.has(t));
  if (distinctiveToks.length > 0) {
    return distinctiveToks.some(t => tokenMatchesHay(t, hay));
  }
  return toks.some(t => tokenMatchesHay(t, hay));
}

const WIKI_USER_AGENT = 'LeafPulseOBD/21.0 (mailto:jaricepeak@gmail.com)';

function extractTopicSlugs(query = '') {
  const q = String(query || '').trim();
  const slugs = [];
  const primary = buildGrokipediaSlug(q);
  if (primary) slugs.push(primary);

  const low = q.toLowerCase();
  const isCareOrDetailing = /\b(carpet|carpets|upholstery|stain|odor|smell|floor\s*mat|mats|leather|windshield|paint|wax|shampoo|vacuum|wash|detailing)\b/.test(low);
  if (!isCareOrDetailing && /\b(nissan\s+leaf|leaf\b|ze0|aze0|ze1|rapidgate|lizard\s+battery)\b/.test(low) && !slugs.includes('Nissan_Leaf')) {
    slugs.push('Nissan_Leaf');
  }
  if (/\bchademo\b/.test(low) && !slugs.includes('CHAdeMO')) slugs.push('CHAdeMO');
  if (/\bheat\s+pump\b/.test(low) && !slugs.includes('Heat_pump')) slugs.push('Heat_pump');
  if (/\bhypermil/i.test(low) && !slugs.includes('Hypermiling')) slugs.push('Hypermiling');
  if (/\blithium[\s-]?ion\b/.test(low) && !slugs.includes('Lithium-ion_battery')) slugs.push('Lithium-ion_battery');
  if (/\bsolid[\s-]?state\b/.test(low) && !slugs.includes('Solid-state_battery')) slugs.push('Solid-state_battery');
  if (/\bregenerative\s+brak/i.test(low) && !slugs.includes('Regenerative_braking')) slugs.push('Regenerative_braking');
  return slugs.slice(0, 2);
}

function selectRelevantSentences(sents = [], query = '') {
  if (!sents.length) return [];
  const stop = new Set(['what', 'when', 'where', 'why', 'who', 'which', 'how', 'does', 'did', 'the', 'and', 'for', 'with', 'about', 'from', 'into', 'are', 'was', 'were', 'can', 'will', 'mean', 'define', 'explain', 'nissan', 'leaf', 'have', 'has']);
  const toks = String(query || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(t => t.length >= 3 && !stop.has(t));
  if (!toks.length) return sents.slice(0, 3);
  const scored = sents.map((s, idx) => {
    const low = s.toLowerCase();
    let hits = 0;
    for (const t of toks) {
      if (low.includes(t) || (t.length >= 5 && low.includes(t.slice(0, -1)))) hits++;
    }
    return { s, hits, idx };
  });
  scored.sort((a, b) => b.hits - a.hits || a.idx - b.idx);
  if (scored[0].hits > 0) {
    return scored.slice(0, 3).map(x => x.s);
  }
  return sents.slice(0, 3);
}

function parseGrokipediaPayload(json = null, html = '', slug = '', query = '') {
  if (json && typeof json === 'object' && json.content_text) {
    const sents = splitCleanSentences(json.content_text);
    if (sents.length) {
      const picked = selectRelevantSentences(sents, query);
      const safeUrl = (json.url && /^https?:\/\//i.test(json.url))
        ? json.url
        : (json.slug ? `https://grokipedia.com/page/${encodeURIComponent(json.slug)}` : null);
      return {
        headline: clipText(picked[0], 215),
        bullets: picked.slice(1, 3).map(s => clipText(s, 185)),
        sourceLabel: `Grokipedia · ${json.title || 'Article'}`,
        sourceUrl: safeUrl,
        providerKey: 'grok',
        isWebGrounded: true
      };
    }
  }
  if (html && typeof html === 'string' && html.length >= 200) {
    const titleM = html.match(/<title>(.*?)<\/title>/i);
    const title = decodeEntities((titleM?.[1] || '').replace(/\s*[—-]\s*Grokipedia.*$/i, '')) || 'Grokipedia';
    const stripped = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
    const blocks = [];
    const re = /<(?:p|span|div)[^>]*>([^<]{70,500})<\/(?:p|span|div)>/gi;
    let m;
    while ((m = re.exec(stripped)) !== null && blocks.length < 6) {
      const txt = decodeEntities(m[1]);
      if (txt.length >= 70 && !/terms of service|privacy policy|suggest edit|contents|cookie/i.test(txt)) {
        blocks.push(txt);
      }
    }
    const metaM = html.match(/<meta[^>]+(?:name|property)=["']description["'][^>]+content=["']([^"']{40,400})["']/i);
    const sents = splitCleanSentences(blocks.length ? blocks.join(' ') : (metaM?.[1] || ''));
    if (sents.length) {
      const picked = selectRelevantSentences(sents, query);
      return {
        headline: clipText(picked[0], 215),
        bullets: picked.slice(1, 3).map(s => clipText(s, 185)),
        sourceLabel: `Grokipedia · ${title}`,
        sourceUrl: slug ? `https://grokipedia.com/page/${encodeURIComponent(slug)}` : null,
        providerKey: 'grok',
        isWebGrounded: true
      };
    }
  }
  return null;
}

function parseDuckDuckGoJson(data) {
  if (!data || typeof data !== 'object') return null;
  const raw = decodeEntities(data.Answer || data.AbstractText || data.Definition || '');
  if (!raw || raw.length < 20) return null;
  const sents = splitCleanSentences(raw);
  if (!sents.length) return null;
  const heading = decodeEntities(data.Heading || data.AbstractSource || 'DuckDuckGo');
  const candidateUrl = data.AbstractURL || data.DefinitionURL || null;
  const safeUrl = candidateUrl && /^https?:\/\//i.test(candidateUrl) ? candidateUrl : null;
  return {
    headline: clipText(sents[0], 215),
    bullets: sents.slice(1, 3).map(s => clipText(s, 185)),
    sourceLabel: `Web · ${heading}`,
    sourceUrl: safeUrl,
    providerKey: 'ddg',
    isWebGrounded: true
  };
}

function parseWikiSearchJson(data, query = '') {
  const results = Array.isArray(data?.query?.search) ? data.query.search : [];
  if (!results.length) return null;
  const cleanItems = results
    .filter(r => r && r.title && r.snippet && !/^list of\b/i.test(r.title))
    .map(r => ({
      title: decodeEntities(r.title),
      snippet: decodeEntities(r.snippet)
    }))
    .filter(r => r.snippet.length >= 25);
  if (!cleanItems.length) return null;
  const top = cleanItems[0];
  const sents = splitCleanSentences(cleanItems.map(i => i.snippet).join('. '));
  const picked = selectRelevantSentences(sents.length ? sents : [top.snippet], query);
  const slug = encodeURIComponent(top.title.replace(/\s+/g, '_'));
  return {
    headline: clipText(picked[0] || top.snippet, 215),
    bullets: picked.slice(1, 3).map(s => clipText(s, 185)),
    sourceLabel: `Reference · ${top.title}`,
    sourceUrl: `https://en.wikipedia.org/wiki/${slug}`,
    providerKey: 'wiki',
    isWebGrounded: true
  };
}

function parseGoogleNewsRss(xml = '') {
  if (!xml || typeof xml !== 'string' || !xml.includes('<item>')) return null;
  const items = [...xml.matchAll(/<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>/gi)].slice(0, 3);
  if (!items.length) return null;
  const titles = items.map(m => decodeEntities(m[1])).filter(t => t.length >= 18);
  if (!titles.length) return null;
  const rawLink = decodeEntities(items[0][2] || '');
  const safeUrl = /^https?:\/\//i.test(rawLink) ? rawLink : null;
  return {
    headline: clipText(titles[0], 215),
    bullets: titles.slice(1, 3).map(t => clipText(t, 185)),
    sourceLabel: 'Google News · Live Web',
    sourceUrl: safeUrl,
    providerKey: 'google',
    isWebGrounded: true
  };
}

app.get('/api/web-ground', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const rawQ = typeof req.query.q === 'string' ? req.query.q : '';
  const query = rawQ.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
  if (query.length < 3) {
    return res.status(400).json({ ok: false, error: 'Query too short', hit: null });
  }

  const mode = req.query.mode === 'verify' ? 'verify' : (req.query.mode === 'slang' ? 'slang' : 'default');
  const preferGrok = req.query.prefer === 'grok' || mode === 'slang';
  const slugs = extractTopicSlugs(query);
  const slug = slugs[0] || '';
  const fallbackSlug = slugs[1] || '';

  const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}&hl=en&gbv=1&num=5`;
  const gNewsUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
  const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=3&format=json`;
  const grokJsonUrl = slug ? `https://www.spaceless.com/grokipedia/page/${encodeURIComponent(slug)}?extract_refs=false` : null;
  const grokFallbackUrl = fallbackSlug ? `https://www.spaceless.com/grokipedia/page/${encodeURIComponent(fallbackSlug)}?extract_refs=false` : null;
  const grokHtmlUrl = slug ? `https://grokipedia.com/page/${encodeURIComponent(slug)}` : null;

  if (mode === 'verify') {
    const [googleRes, grokPrimaryRes, grokAltRes, wikiRes, ddgRes, gNewsRes] = await Promise.allSettled([
      fetchUrlWithTimeout(googleUrl, { timeoutMs: 1300 }),
      grokJsonUrl ? fetchUrlWithTimeout(grokJsonUrl, { timeoutMs: 1400, asJson: true }) : Promise.resolve(null),
      grokFallbackUrl ? fetchUrlWithTimeout(grokFallbackUrl, { timeoutMs: 1400, asJson: true }) : Promise.resolve(null),
      fetchUrlWithTimeout(wikiUrl, { timeoutMs: 1400, asJson: true, headers: { 'User-Agent': WIKI_USER_AGENT } }),
      fetchUrlWithTimeout(ddgUrl, { timeoutMs: 1200, asJson: true }),
      /\b(recall|nhtsa|2024|2025|2026|fire|stop drive|campaign|latest)\b/i.test(query)
        ? fetchUrlWithTimeout(gNewsUrl, { timeoutMs: 1200 })
        : Promise.resolve(null)
    ]);

    const rawGoogle = parseGoogleSearchHtml(googleRes.status === 'fulfilled' ? googleRes.value : '');
    const rawGrok1 = parseGrokipediaPayload(grokPrimaryRes.status === 'fulfilled' ? grokPrimaryRes.value : null, '', slug, query);
    const rawGrok2 = parseGrokipediaPayload(grokAltRes.status === 'fulfilled' ? grokAltRes.value : null, '', fallbackSlug, query);
    const rawWiki = parseWikiSearchJson(wikiRes.status === 'fulfilled' ? wikiRes.value : null, query);
    const rawDdg = parseDuckDuckGoJson(ddgRes.status === 'fulfilled' ? ddgRes.value : null);
    const rawGNews = parseGoogleNewsRss(gNewsRes.status === 'fulfilled' ? gNewsRes.value : '');

    const googleHit = isServerHitRelevant(query, rawGoogle) ? rawGoogle : null;
    const grokHit = (isServerHitRelevant(query, rawGrok1) ? rawGrok1 : null) || (isServerHitRelevant(query, rawGrok2) ? rawGrok2 : null);
    const ddgHit = isServerHitRelevant(query, rawDdg) ? rawDdg : null;
    const wikiHit = isServerHitRelevant(query, rawWiki) ? rawWiki : null;
    const gNewsHit = isServerHitRelevant(query, rawGNews) ? rawGNews : null;

    const hit = googleHit || grokHit || gNewsHit || ddgHit || wikiHit || null;
    return res.json({
      ok: Boolean(hit),
      hit,
      mode: 'verify',
      providers: {
        google: Boolean(googleHit || gNewsHit),
        grok: Boolean(grokHit),
        ddg: Boolean(ddgHit),
        wiki: Boolean(wikiHit)
      }
    });
  }

  if (preferGrok && slug) {
    const [grokJsonRes, grokHtmlRes] = await Promise.allSettled([
      fetchUrlWithTimeout(grokJsonUrl, { timeoutMs: 1200, asJson: true }),
      fetchUrlWithTimeout(grokHtmlUrl, { timeoutMs: 1200 })
    ]);
    const rawGrok = parseGrokipediaPayload(
      grokJsonRes.status === 'fulfilled' ? grokJsonRes.value : null,
      grokHtmlRes.status === 'fulfilled' ? grokHtmlRes.value : '',
      slug,
      query
    );
    const grokHit = isServerHitRelevant(query, rawGrok) ? rawGrok : null;
    if (grokHit) {
      return res.json({ ok: true, hit: grokHit, mode, providers: { google: false, grok: true } });
    }
    const [googleHtml, wikiData] = await Promise.all([
      fetchUrlWithTimeout(googleUrl, { timeoutMs: 1100 }),
      fetchUrlWithTimeout(wikiUrl, { timeoutMs: 1100, asJson: true, headers: { 'User-Agent': WIKI_USER_AGENT } })
    ]);
    const rawGoogle = parseGoogleSearchHtml(googleHtml || '');
    const rawWiki = parseWikiSearchJson(wikiData, query);
    const googleHit = isServerHitRelevant(query, rawGoogle) ? rawGoogle : null;
    const wikiHit = isServerHitRelevant(query, rawWiki) ? rawWiki : null;
    const hit = googleHit || wikiHit || null;
    return res.json({ ok: Boolean(hit), hit, mode, providers: { google: Boolean(googleHit), grok: false, wiki: Boolean(wikiHit) } });
  }

  const [googleRes, grokJsonRes, grokAltRes, grokHtmlRes, wikiRes, ddgRes] = await Promise.allSettled([
    fetchUrlWithTimeout(googleUrl, { timeoutMs: 1800 }),
    grokJsonUrl ? fetchUrlWithTimeout(grokJsonUrl, { timeoutMs: 1800, asJson: true }) : Promise.resolve(null),
    grokFallbackUrl ? fetchUrlWithTimeout(grokFallbackUrl, { timeoutMs: 1800, asJson: true }) : Promise.resolve(null),
    grokHtmlUrl ? fetchUrlWithTimeout(grokHtmlUrl, { timeoutMs: 1800 }) : Promise.resolve(null),
    fetchUrlWithTimeout(wikiUrl, { timeoutMs: 1600, asJson: true, headers: { 'User-Agent': WIKI_USER_AGENT } }),
    fetchUrlWithTimeout(ddgUrl, { timeoutMs: 1500, asJson: true })
  ]);

  const rawGrok1 = parseGrokipediaPayload(
    grokJsonRes.status === 'fulfilled' ? grokJsonRes.value : null,
    grokHtmlRes.status === 'fulfilled' ? grokHtmlRes.value : '',
    slug,
    query
  );
  const rawGrok2 = parseGrokipediaPayload(grokAltRes.status === 'fulfilled' ? grokAltRes.value : null, '', fallbackSlug, query);
  const rawGoogle = parseGoogleSearchHtml(googleRes.status === 'fulfilled' ? googleRes.value : '');
  const rawDdg = parseDuckDuckGoJson(ddgRes.status === 'fulfilled' ? ddgRes.value : null);
  const rawWiki = parseWikiSearchJson(wikiRes.status === 'fulfilled' ? wikiRes.value : null, query);

  const grokHit = (isServerHitRelevant(query, rawGrok1) ? rawGrok1 : null) || (isServerHitRelevant(query, rawGrok2) ? rawGrok2 : null);
  const googleHit = isServerHitRelevant(query, rawGoogle) ? rawGoogle : null;
  const ddgHit = isServerHitRelevant(query, rawDdg) ? rawDdg : null;
  const wikiHit = isServerHitRelevant(query, rawWiki) ? rawWiki : null;
  const hit = grokHit || googleHit || ddgHit || wikiHit || null;
  return res.json({
    ok: Boolean(hit),
    hit,
    mode,
    providers: { google: Boolean(googleHit), grok: Boolean(grokHit), ddg: Boolean(ddgHit), wiki: Boolean(wikiHit), googleAi: Boolean(getGeminiClient()) }
  });
});

app.get('/api/verify-status', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const available = Boolean(getGeminiClient());
  return res.json({
    ok: true,
    googleAiAvailable: available,
    model: 'gemini-3.5-flash-lite',
    fallbackModel: 'gemini-4-hydrogen',
    capabilities: {
      gemini4Hydrogen: available,
      googleSearchGrounding: available,
      structuredJsonSchema: true
    }
  });
});

app.post('/api/verify-answer', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const t0 = Date.now();
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const query = String(body.query || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);

  if (query.length < 2) {
    return res.status(400).json({ ok: false, error: 'Query too short' });
  }

  const draftHeadline = String(body.draftHeadline || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
  const draftBullets = Array.isArray(body.draftBullets)
    ? body.draftBullets.slice(0, 4).map(b => String(b || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 260)).filter(Boolean)
    : [];
  const vehicleContext = String(body.vehicleContext || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  const isPersonalTelemetry = Boolean(body.isPersonalTelemetry);
  const hasLiveTelemetry = body.hasLiveTelemetry !== undefined && body.hasLiveTelemetry !== null
    ? Boolean(body.hasLiveTelemetry)
    : null;
  const isIdk = Boolean(body.isIdk);
  const psychState = String(body.psychState || 'standard').slice(0, 32);

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      ok: false,
      googleAiAvailable: false,
      error: 'Google AI server verification key is not configured.'
    });
  }

  const { questionType, promptMeta, draftHadNoAnswer, systemInstruction, userPrompt } = buildVerificationMasterPrompt({
    query,
    draftHeadline,
    draftBullets,
    vehicleContext,
    isPersonalTelemetry,
    hasLiveTelemetry,
    isIdk,
    psychState
  });

  const needsLiveWebSearch = /\b(recall|nhtsa|tsb|bulletin|2025|2026|2027|latest|current|today|news|tax\s*credit|incentive|stop\s*drive|campaign|firmware|software\s*update|nacs|chademo\s*adapter|supercharger|price)\b/i.test(query);

  function withTimeout(promise, ms) {
    let timer = null;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`Google AI attempt timed out after ${ms}ms`);
          err.status = 504;
          reject(err);
        }, ms);
      })
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  function isAcceptedParsed(parsedAttempt) {
    if (!parsedAttempt) return false;
    // Hard safety net: never let Google AI approve an offline/no-data/IDK placeholder as a real answer
    if (draftHadNoAnswer && parsedAttempt.appropriate === true) return false;
    return true;
  }

  async function callGeminiVerify() {
    const hydrogenAvailable = Date.now() >= hydrogenRateLimitedUntil;
    if (needsLiveWebSearch && hydrogenAvailable) {
      try {
        const searchResp = await withTimeout(
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: userPrompt,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              tools: [{ googleSearch: {} }]
            }
          }),
          6000
        );
        const searchParsed = parseGoogleAiVerifyResponse(searchResp.text || '', questionType);
        if (isAcceptedParsed(searchParsed)) return { response: searchResp, parsed: searchParsed };
      } catch (searchErr) {
        const sc = Number(searchErr?.status || searchErr?.code || 0);
        if (sc === 429) hydrogenRateLimitedUntil = Date.now() + 10 * 60 * 1000;
        if (sc !== 429 && sc !== 400 && sc !== 403 && sc !== 503 && sc !== 504) throw searchErr;
      }
    }

    // Fast resilient path: retry gemini-3.5-flash-lite with structured JSON schema & progressive backoff
    // so transient 503 spikes recover without falling into daily-quota-limited gemini-4-hydrogen.
    const directRetryPrompt = `${userPrompt}\n\nIMPORTANT OVERRIDE: The offline assistant had NO ANSWER (it only showed an offline/no-data fallback). You MUST return {"appropriate":false,"reason":"offline_no_answer_resolved","headline":"...","bullets":["...","..."]} directly answering the user's question with practical Nissan Leaf guidance.`;
    const liteConfig = {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: verifyResponseSchema
    };
    const attempts = [
      { model: 'gemini-3.5-flash-lite', timeoutMs: 5000, delayMs: 0, prompt: userPrompt, config: liteConfig },
      { model: 'gemini-3.5-flash-lite', timeoutMs: 5000, delayMs: 250, prompt: draftHadNoAnswer ? directRetryPrompt : userPrompt, config: liteConfig },
      { model: 'gemini-3.5-flash-lite', timeoutMs: 5500, delayMs: 500, prompt: draftHadNoAnswer ? directRetryPrompt : userPrompt, config: liteConfig },
      { model: 'gemini-3.5-flash-lite', timeoutMs: 6000, delayMs: 900, prompt: draftHadNoAnswer ? directRetryPrompt : userPrompt, config: liteConfig }
    ];
    if (Date.now() >= hydrogenRateLimitedUntil) {
      attempts.push({
        model: 'gemini-4-hydrogen',
        timeoutMs: 8500,
        delayMs: 300,
        prompt: draftHadNoAnswer ? directRetryPrompt : userPrompt,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: verifyResponseSchema
        }
      });
    }

    let lastErr = null;
    for (let i = 0; i < attempts.length; i++) {
      if (attempts[i].delayMs > 0) {
        await new Promise(r => setTimeout(r, attempts[i].delayMs));
      }
      if (attempts[i].model === 'gemini-4-hydrogen' && Date.now() < hydrogenRateLimitedUntil) {
        continue;
      }
      try {
        const resp = await withTimeout(
          ai.models.generateContent({
            model: attempts[i].model,
            contents: attempts[i].prompt,
            config: attempts[i].config
          }),
          attempts[i].timeoutMs
        );
        const parsedAttempt = parseGoogleAiVerifyResponse(resp.text || '', questionType);
        if (isAcceptedParsed(parsedAttempt)) {
          return { response: resp, parsed: parsedAttempt };
        }
        lastErr = new Error(
          parsedAttempt?.appropriate && draftHadNoAnswer
            ? 'Google AI approved an offline/no-data placeholder instead of answering directly'
            : 'Unparseable verification JSON from Google AI'
        );
      } catch (err) {
        lastErr = err;
        const code = Number(err?.status || err?.code || 0);
        if (attempts[i].model === 'gemini-4-hydrogen' && code === 429) {
          hydrogenRateLimitedUntil = Date.now() + 10 * 60 * 1000;
        }
        if ((code !== 429 && code !== 503 && code !== 504) && i === attempts.length - 1) throw err;
      }
    }
    throw lastErr || new Error('Google AI verification failed');
  }

  try {
    const { response, parsed } = await callGeminiVerify();
    if (!parsed) {
      return res.status(502).json({
        ok: false,
        googleAiAvailable: true,
        error: 'Unparseable verification response from Google AI.'
      });
    }

    const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
    let firstSourceUrl = null;
    let firstSourceTitle = null;
    if (Array.isArray(rawChunks)) {
      for (const ch of rawChunks) {
        const uri = ch?.web?.uri;
        if (typeof uri === 'string' && /^https?:\/\//i.test(uri)) {
          firstSourceUrl = uri;
          firstSourceTitle = typeof ch?.web?.title === 'string' ? ch.web.title.slice(0, 72) : null;
          break;
        }
      }
    }

    const elapsedMs = Math.max(1, Date.now() - t0);
    const correctionHit = parsed.appropriate
      ? null
      : {
          headline: parsed.headline,
          bullets: parsed.bullets.length ? parsed.bullets : [`Verified via Google AI (${promptMeta.label}).`],
          sourceLabel: firstSourceTitle ? `Google AI · ${firstSourceTitle}` : `Google AI · ${promptMeta.label}`,
          sourceUrl: firstSourceUrl,
          providerKey: 'google_ai',
          questionType: parsed.questionType,
          questionTypeLabel: parsed.questionTypeLabel,
          offlineBucket: parsed.offlineBucket,
          wasTruncated: Boolean(parsed.wasTruncated),
          isWebGrounded: true
        };

    return res.json({
      ok: true,
      googleAiAvailable: true,
      providerKey: 'google_ai',
      providerLabel: 'Google AI',
      questionType: parsed.questionType,
      questionTypeLabel: parsed.questionTypeLabel,
      offlineBucket: parsed.offlineBucket,
      appropriate: parsed.appropriate,
      reason: parsed.reason,
      wasTruncated: Boolean(parsed.wasTruncated),
      elapsedMs,
      correctionHit
    });
  } catch (err) {
    const rawMsg = String(err?.message || err || 'unknown').replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted]').slice(0, 260);
    const errStatus = Number(err?.status || err?.code || 0) || null;
    console.error('[verify-answer] Google AI error:', errStatus, rawMsg);
    return res.status(errStatus === 429 ? 429 : 502).json({
      ok: false,
      googleAiAvailable: true,
      upstreamStatus: errStatus,
      error: errStatus === 429
        ? 'Google AI rate limit reached. Try again shortly or check quota in Settings > Secrets.'
        : 'Google AI verification request failed.'
    });
  }
});

app.post('/api/expand-answer', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const t0 = Date.now();
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const query = String(body.query || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);

  if (query.length < 2) {
    return res.status(400).json({ ok: false, error: 'Query too short' });
  }

  const currentHeadline = String(body.currentHeadline || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
  const currentBullets = Array.isArray(body.currentBullets)
    ? body.currentBullets.slice(0, 12).map(b => String(b || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 420)).filter(Boolean)
    : [];
  const vehicleContext = String(body.vehicleContext || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
  const mode = body.mode === 'expand' ? 'expand' : 'continue';

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      ok: false,
      googleAiAvailable: false,
      error: 'Google AI server key is not configured.'
    });
  }

  const { systemInstruction, userPrompt } = buildExpandMasterPrompt({
    query,
    currentHeadline,
    currentBullets,
    vehicleContext,
    mode
  });

  function withTimeout(promise, ms) {
    let timer = null;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`Google AI expand timed out after ${ms}ms`);
          err.status = 504;
          reject(err);
        }, ms);
      })
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  const liteConfig = {
    systemInstruction,
    responseMimeType: 'application/json',
    responseSchema: expandResponseSchema
  };
  const attempts = [
    { model: 'gemini-3.5-flash-lite', timeoutMs: 6000, delayMs: 0, config: liteConfig },
    { model: 'gemini-3.5-flash-lite', timeoutMs: 6500, delayMs: 300, config: liteConfig },
    { model: 'gemini-3.5-flash-lite', timeoutMs: 7000, delayMs: 700, config: liteConfig }
  ];
  if (Date.now() >= hydrogenRateLimitedUntil) {
    attempts.push({
      model: 'gemini-4-hydrogen',
      timeoutMs: 9000,
      delayMs: 300,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: expandResponseSchema
      }
    });
  }

  let lastErr = null;
  for (let i = 0; i < attempts.length; i++) {
    if (attempts[i].delayMs > 0) await new Promise(r => setTimeout(r, attempts[i].delayMs));
    if (attempts[i].model === 'gemini-4-hydrogen' && Date.now() < hydrogenRateLimitedUntil) continue;
    try {
      const resp = await withTimeout(
        ai.models.generateContent({
          model: attempts[i].model,
          contents: userPrompt,
          config: attempts[i].config
        }),
        attempts[i].timeoutMs
      );
      const parsed = parseGoogleAiExpandResponse(resp.text || '');
      if (parsed && parsed.bullets.length > 0) {
        return res.json({
          ok: true,
          googleAiAvailable: true,
          providerLabel: 'Google AI',
          summary: parsed.summary,
          bullets: parsed.bullets,
          hasMore: parsed.hasMore,
          elapsedMs: Math.max(1, Date.now() - t0)
        });
      }
      lastErr = new Error('Unparseable expand response from Google AI');
    } catch (err) {
      lastErr = err;
      const code = Number(err?.status || err?.code || 0);
      if (attempts[i].model === 'gemini-4-hydrogen' && code === 429) {
        hydrogenRateLimitedUntil = Date.now() + 10 * 60 * 1000;
      }
      if ((code !== 429 && code !== 503 && code !== 504) && i === attempts.length - 1) break;
    }
  }

  const errStatus = Number(lastErr?.status || lastErr?.code || 0) || null;
  return res.status(errStatus === 429 ? 429 : 502).json({
    ok: false,
    googleAiAvailable: true,
    upstreamStatus: errStatus,
    error: 'Could not expand response right now.'
  });
});


app.get('/', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/:file', (req, res, next) => {
  const file = req.params.file;
  if (rootFiles.has(file)) {
    if (/\.(?:html|js|mjs|css)$/i.test(file)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
    return res.sendFile(path.join(__dirname, file));
  }
  return next();
});

app.use((_req, res) => {
  res.status(404).send('Not found');
});

app.listen(PORT, HOST, () => {
  console.log(`LeafPulse OBD web server listening on http://${HOST}:${PORT}`);
});
