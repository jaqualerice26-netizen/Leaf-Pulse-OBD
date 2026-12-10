// LeafPulse v18.0 — Ultra-Fast Pure-Text Corpus Indexer & Search Engine (ai/corpus-engine.js)
// Loads condensed plain-text Nissan Leaf manuals, FSM docs, NHTSA recalls, DTC trees,
// repair articles, and community guides from ai/models/leaf-library.txt (< 2 ms query time).
// Zero JSON overhead, tiny memory footprint, works seamlessly in both Browser/Capacitor & Node tests.

const CORPUS_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'of', 'in', 'on', 'at', 'to', 'for', 'from', 'with',
  'by', 'about', 'as', 'into', 'how', 'many', 'much', 'what', 'which', 'who', 'when', 'where', 'why',
  'can', 'could', 'would', 'should', 'will', 'do', 'does', 'did', 'is', 'are', 'was', 'were', 'be',
  'been', 'have', 'has', 'had', 'i', 'me', 'my', 'you', 'your', 'we', 'our', 'it', 'its', 'this',
  'that', 'these', 'those', 'just', 'very', 'really', 'please', 'tell', 'explain', 'know', 'think',
  'nissan', 'leaf', 'leafs', 'car', 'ev', 'vehicle', 'need', 'want', 'make', 'get', 'got', 'like'
]);

const CORPUS_SYNONYMS = {
  gom: ['range', 'guess', 'miles', 'estimate', 'vlbw'],
  turtle: ['tortoise', 'power', 'limit', 'sag', '3.05', 'vlbw'],
  rapidgate: ['chademo', 'thermal', 'throttle', 'overheat', '115'],
  lbc: ['bms', 'battery', 'controller', 'soh', 'ah'],
  bms: ['lbc', 'battery', 'reset', 'tamper', 'fraud'],
  obc: ['charger', 'pdm', 'charging', 'j1772', 'p3170'],
  pdm: ['charger', 'obc', 'dcdc', 'inverter', 'charging'],
  hx: ['conductance', 'resistance', 'sag', 'impedance'],
  bars: ['capacity', 'soh', 'degradation', 'warranty'],
  ptc: ['heater', 'winter', 'cabin', 'heat', 'b2775'],
  regen: ['braking', 'cold', 'b-mode', 'eco', 'epedal'],
  shunt: ['balance', 'imbalance', 'spread', 'cell'],
  '12v': ['auxiliary', '51r', 'brownout', 'u1000', 'c1109', 'agm'],
  chademo: ['dcfc', 'fast', 'rapidgate', 'ccs', 'adapter'],
  ccs: ['adapter', 'chademo', 'a2z', 'electway', 'dcfc', 'plc'],
  nacs: ['tesla', 'supercharger', 'adapter', 'ccs', 'j3400'],
  tesla: ['supercharger', 'nacs', 'adapter', 'magic', 'ccs'],
  click: ['clack', 'axle', 'hub', 'spline', 'ntb12', 'molykote'],
  towing: ['tow', 'flatbed', 'dolly', 'neutral', 'hitch'],
  coolant: ['antifreeze', 'bleed', 'blue', 'inverter', 'pump'],
  gearbox: ['transaxle', 'reduction', 'atf', 'matic', 'fluid'],
  torque: ['ft-lbs', 'nm', 'lug', 'bolts', 'spec'],
  lug: ['wheel', 'torque', '83', '114.3', 'nuts'],
  recall: ['nhtsa', '24v700', '23v525', 'ntb18', 'tsb'],
  tsb: ['bulletin', 'ntb12', 'ntb18', 'ntb14', 'recall'],
  swap: ['upgrade', 'bridge', 'muxsan', 'dala', 'extender'],
  tire: ['tires', 'psi', 'ecopia', 'crossclimate', 'pressure', 'tpms'],
  tpms: ['tire', 'pressure', 'sensor', '315', 'rotate'],
  msd: ['disconnect', 'service', 'plug', 'orange', 'hvil'],
  hvil: ['interlock', 'p312a', 'msd', 'orange', 'safety'],
  isolation: ['p312f', 'p0aa6', 'ground', 'megohm', 'leakage'],
  fob: ['key', 'cr2025', 'cr2032', 'fcc', 'locksmith'],
  key: ['fob', 'cr2025', 'cr2032', 'dead', 'emergency'],
  wiper: ['blade', '26', '16', 'rear', 'windshield'],
  fuse: ['relay', 'ipdm', 'fusible', 'obd', '30a'],
  compressor: ['ac', 'refrigerant', 'poe', 'pag', 'r1234yf', 'r134a'],
  poe: ['oil', 'pag', 'compressor', 'nd-11', 'isolation'],
  v2h: ['v2l', 'v2g', 'bidirectional', 'outage', 'blackout', 'backup'],
  v2l: ['v2h', 'bidirectional', 'inverter', 'blackout', 'backup'],
  bleed: ['flush', 'coolant', 'brake', 'air', 'pump'],
  jack: ['lift', 'pinch', 'weld', 'stand', 'spare'],
  window: ['auto-up', 'reset', 'pinch', 'switch'],
  filter: ['cabin', 'glovebox', 'cf11177', 'airflow'],
  sag: ['drop', 'cliff', 'weak', 'cell', 'spread'],
  warranty: ['bars', 'capacity', '8-year', '100k', 'replacement'],
  evse: ['nema', '14-50', 'breaker', 'gfci', 'charger', 'j1772'],
  nema: ['14-50', 'outlet', 'hubbell', 'bryant', 'melt', 'evse'],
  lizard: ['2015', 'chemistry', 'heat', 'degradation'],
  propilot: ['cruise', 'lane', 'camera', 'calibration', 'adas'],
  epedal: ['one-pedal', 'brake', 'wash', 'neutral'],
  fog: ['defrost', 'condensation', 'recirculate', 'windshield'],
  pawl: ['park', 'stuck', 'actuator', 'hill'],
  camp: ['utility', 'sleep', 'overnight', 'ready'],
  flood: ['water', 'fording', 'puddle', 'rain', 'lightning'],
  vsp: ['pedestrian', 'sound', 'speaker', 'chime'],
  strut: ['rust', 'cap', '54330', 'water', 'mount'],
  bearing: ['hub', 'hum', 'groan', 'wheel'],
  clunk: ['sway', 'link', 'bump', 'suspension', 'strut'],
  carplay: ['android', 'auto', 'head', 'touchscreen', 'usb'],
  blizzard: ['snow', 'stranded', 'winter', 'survival', 'cold'],
  mountain: ['hill', 'descent', 'grade', 'regen', '100%'],
  edib: ['brake', 'booster', 'actuator', 'c1a6e', 'c1a70'],
  obd: ['dongle', 'obdlink', 'elm327', 'can', 'pid', 'leafspy']
};

const SOURCE_BADGES = {
  OWNER_MANUAL: 'Owner Manual',
  FSM: 'Factory Service Manual',
  NHTSA_RECALL: 'NHTSA Recall/TSB',
  DTC_TREE: 'DTC Fault Tree',
  BATTERY_SCIENCE: 'Battery Science',
  RANGE_PHYSICS: 'Range & Winter Physics',
  CHARGING_GUIDE: 'Charging Engineering',
  BUYER_FRAUD: 'Buyer & Fraud Guide',
  PACK_SWAP: 'Pack Swap & Upgrade',
  CAN_PROTOCOL: 'CAN-Bus Protocol',
  DIY_REPAIR: 'DIY Repair Article',
  OWNER_COMMUNITY: 'Owner Field Guide'
};

const corpusState = {
  ready: false,
  loadingPromise: null,
  rawBytes: 0,
  wordCount: 0,
  sectionCount: 0,
  passages: [],         // Array<{ id, sectionTitle, category, sourceBadge, sourceDetail, chassisTags, text, tokens, tokenSet, stemSet, lower, dtcCodes }>
  docLens: [],
  avgDocLen: 1,
  idf: new Map(),
  postings: new Map(),  // exact token -> Array<[passageIdx, tf]>
  stemToToks: new Map(),// morphological stem -> Array<exact token>
  prefix4: new Map(),   // 4-char prefix -> Array<token>
  dtcIndex: new Map(),  // UPPERCASE normalized DTC/Recall/TSB/CAN code -> Array<passageIdx>
  sourceCounts: {}
};

/**
 * Lightweight, zero-dependency English morphological stemmer for automotive/EV technical terms.
 * Never alters short tokens (<5 chars) or alphanumeric codes (e.g. 24v700, p312f, 51r, aze0).
 */
export function stemCorpusToken(tok = '') {
  const t = String(tok || '').toLowerCase();
  if (t.length < 5 || /\d/.test(t)) return t;
  if (t.endsWith('ies') && t.length >= 6) return `${t.slice(0, -3)}y`;
  if (t.endsWith('ves') && t.length >= 6) return `${t.slice(0, -3)}f`;
  if (t.endsWith('ing') && t.length >= 6) {
    let base = t.slice(0, -3);
    if (base.length >= 4 && base[base.length - 1] === base[base.length - 2]) {
      base = base.slice(0, -1);
    }
    return base;
  }
  if (t.endsWith('ed') && t.length >= 6) {
    let base = t.slice(0, -2);
    if (base.length >= 4 && base[base.length - 1] === base[base.length - 2]) {
      base = base.slice(0, -1);
    }
    return base;
  }
  if (t.endsWith('es') && t.length >= 6 && /(?:ch|sh|ss|x|z)es$/.test(t)) {
    return t.slice(0, -2);
  }
  if (t.endsWith('s') && !t.endsWith('ss') && !t.endsWith('us') && !t.endsWith('is')) {
    return t.slice(0, -1);
  }
  return t;
}

function tokenizeCorpus(text = '') {
  return (String(text || '').toLowerCase().match(/[a-z0-9]+(?:[.-][a-z0-9]+)?/g) || [])
    .flatMap(t => {
      // Preserve compound codes like 14-50, b-mode, 24v-700, 3.05 AND emit sub-parts for flexible matching
      if (t.includes('-') && t.length >= 4) {
        const parts = t.split('-').filter(p => p.length >= 2);
        return [t, ...parts];
      }
      return [t];
    })
    .filter(t => t.length >= 2 && !CORPUS_STOPWORDS.has(t));
}

function extractSpecialCodes(text = '') {
  const upper = String(text || '').toUpperCase();
  const matches = upper.match(/\b(?:[PBCU][0-9A-F]{4}|NTB\d{2}-\d{3}|\d{2}V-?\d{3}|0X[0-9A-F]{3}|14-50|51R|54330-ED000|CF11177)\b/g) || [];
  const normalized = new Set();
  for (const m of matches) {
    normalized.add(m);
    if (/^\d{2}V-\d{3}$/.test(m)) normalized.add(m.replace('-', ''));
    if (/^\d{2}V\d{3}$/.test(m)) normalized.add(`${m.slice(0, 3)}-${m.slice(3)}`);
  }
  return [...normalized];
}

/**
 * Parses the compact plain-text encyclopedia into indexed passages & builds inverted BM25F + stem + code index.
 */
export function ingestPureTextCorpus(rawText = '') {
  const text = String(rawText || '').trim();
  if (!text) return false;

  const lines = text.split(/\r?\n/);
  const sections = [];
  let cur = null;

  const HEADER_RE = /^===\s*\[([^|\]]+)\|([^|\]]+)\|([^\]]+)\]\s*(.+?)\s*===$/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    const hm = line.match(HEADER_RE);
    if (hm) {
      if (cur && cur.bodyLines.length) sections.push(cur);
      const catKey = hm[1].trim().toUpperCase();
      cur = {
        category: catKey,
        sourceBadge: SOURCE_BADGES[catKey] || catKey,
        sourceDetail: hm[2].trim(),
        chassisTags: hm[3].trim().toLowerCase().split(/[,\s]+/).filter(Boolean),
        title: hm[4].trim(),
        bodyLines: []
      };
    } else if (cur) {
      cur.bodyLines.push(line);
    }
  }
  if (cur && cur.bodyLines.length) sections.push(cur);

  // Split each section into crisp, atomic searchable passages (paragraph / grouped bullets ~140-420 chars)
  const passages = [];
  const sourceCounts = {};

  for (let sIdx = 0; sIdx < sections.length; sIdx++) {
    const sec = sections[sIdx];
    sourceCounts[sec.sourceBadge] = (sourceCounts[sec.sourceBadge] || 0) + 1;

    let buffer = '';
    const flushBuffer = () => {
      const clean = buffer.replace(/\s+/g, ' ').trim();
      buffer = '';
      if (clean.length < 30) return;
      const pIdx = passages.length;
      const combinedForIndex = `${sec.title} ${sec.sourceBadge} ${clean}`;
      const tokens = tokenizeCorpus(combinedForIndex);
      const stemSet = new Set(tokens.map(stemCorpusToken));
      passages.push({
        id: `txt_${sIdx}_${pIdx}`,
        sectionIdx: sIdx,
        sectionTitle: sec.title,
        category: sec.category,
        sourceBadge: sec.sourceBadge,
        sourceDetail: sec.sourceDetail,
        chassisTags: sec.chassisTags,
        text: clean,
        lower: clean.toLowerCase(),
        titleLower: sec.title.toLowerCase(),
        tokens,
        tokenSet: new Set(tokens),
        stemSet,
        dtcCodes: extractSpecialCodes(`${sec.title} ${clean}`)
      });
    };

    for (const rawLine of sec.bodyLines) {
      const isBullet = /^[-*•]|\d+\.\s/.test(rawLine);
      if (isBullet && buffer.length >= 160) {
        flushBuffer();
      }
      buffer = buffer ? `${buffer} ${rawLine}` : rawLine;
      if (buffer.length >= 340) {
        flushBuffer();
      }
    }
    flushBuffer();
  }

  // Build inverted BM25F + stem map + 4-char prefix + exact DTC/Recall/CAN-ID index
  const N = passages.length || 1;
  const df = new Map();
  const postings = new Map();
  const stemToToks = new Map();
  const prefix4 = new Map();
  const dtcIndex = new Map();
  const docLens = new Array(N);
  let totalLen = 0;

  for (let i = 0; i < N; i++) {
    const p = passages[i];
    // Weight title tokens 2x for BM25F-style title authority
    const titleToks = tokenizeCorpus(p.sectionTitle);
    const tf = new Map();
    for (const t of titleToks) tf.set(t, (tf.get(t) || 0) + 2);
    for (const t of p.tokens) tf.set(t, (tf.get(t) || 0) + 1);

    for (const [tok, count] of tf.entries()) {
      df.set(tok, (df.get(tok) || 0) + 1);
      let plist = postings.get(tok);
      if (!plist) {
        plist = [];
        postings.set(tok, plist);
        const st = stemCorpusToken(tok);
        let sArr = stemToToks.get(st);
        if (!sArr) { sArr = []; stemToToks.set(st, sArr); }
        sArr.push(tok);
        if (tok.length >= 4) {
          const p4 = tok.slice(0, 4);
          let arr = prefix4.get(p4);
          if (!arr) { arr = []; prefix4.set(p4, arr); }
          arr.push(tok);
        }
      }
      plist.push([i, count]);
    }

    for (const code of p.dtcCodes) {
      let clist = dtcIndex.get(code);
      if (!clist) { clist = []; dtcIndex.set(code, clist); }
      clist.push(i);
    }

    docLens[i] = p.tokens.length + titleToks.length * 2;
    totalLen += docLens[i];
  }

  const idf = new Map();
  for (const [tok, freq] of df.entries()) {
    idf.set(tok, Math.log(1 + (N - freq + 0.5) / (freq + 0.5)));
  }

  corpusState.passages = passages;
  corpusState.docLens = docLens;
  corpusState.avgDocLen = Math.max(1, totalLen / N);
  corpusState.idf = idf;
  corpusState.postings = postings;
  corpusState.stemToToks = stemToToks;
  corpusState.prefix4 = prefix4;
  corpusState.dtcIndex = dtcIndex;
  corpusState.sectionCount = sections.length;
  corpusState.sourceCounts = sourceCounts;
  corpusState.rawBytes = text.length;
  corpusState.wordCount = (text.match(/\S+/g) || []).length;
  corpusState.ready = passages.length > 0;

  return corpusState.ready;
}

/**
 * Loads ai/models/leaf-library.txt in Browser/Capacitor (fetch) or Node tests (fs fallback).
 */
export async function initPureTextCorpus(basePath = './ai/models') {
  if (corpusState.ready) return true;
  if (corpusState.loadingPromise) return corpusState.loadingPromise;

  corpusState.loadingPromise = (async () => {
    try {
      if (typeof fetch === 'function' && typeof window !== 'undefined') {
        const res = await fetch(`${basePath}/leaf-library.txt`);
        if (res.ok) {
          const txt = await res.text();
          return ingestPureTextCorpus(txt);
        }
      }
    } catch (e) {}

    // Node.js fallback for test suites & offline tooling (opaque specifiers keep Vite browser bundle 100% clean)
    try {
      if (typeof window === 'undefined' && typeof process !== 'undefined' && process.versions?.node) {
        const fsName = ['node', 'fs'].join(':');
        const pathName = ['node', 'path'].join(':');
        const fs = await import(/* @vite-ignore */ fsName);
        const path = await import(/* @vite-ignore */ pathName);
        const candPaths = [
          path.resolve(process.cwd(), 'ai/models/leaf-library.txt'),
          path.resolve(process.cwd(), `${basePath}/leaf-library.txt`)
        ];
        for (const p of candPaths) {
          if (fs.existsSync(p)) {
            const txt = fs.readFileSync(p, 'utf8');
            return ingestPureTextCorpus(txt);
          }
        }
      }
    } catch (e) {}

    corpusState.loadingPromise = null;
    return false;
  })();

  return corpusState.loadingPromise;
}

export function isPureTextCorpusReady() {
  return Boolean(corpusState.ready && corpusState.passages.length > 0);
}

export function getPureTextCorpusStats() {
  return {
    ready: corpusState.ready,
    sectionCount: corpusState.sectionCount,
    passageCount: corpusState.passages.length,
    wordCount: corpusState.wordCount,
    sizeKb: Math.round((corpusState.rawBytes / 1024) * 10) / 10,
    sourceTypes: Object.keys(corpusState.sourceCounts).length,
    sourceCounts: { ...corpusState.sourceCounts }
  };
}

function chassisCompatibilityBoost(chassisTags = [], activeChassis = null) {
  if (!activeChassis || !chassisTags.length || chassisTags.includes('all')) return 1.0;
  const active = String(activeChassis).toLowerCase();
  if (chassisTags.includes(active)) return 1.15;
  // Same generation family (e.g., aze0_24 & aze0_30, or ze1_40 & ze1_62)
  const family = active.split('_')[0];
  if (chassisTags.some(t => t.startsWith(family))) return 1.04;
  return 0.62;
}

/**
 * Searches the Pure-Text Leaf Encyclopedia using BM25F + morphological stemming + domain query expansion +
 * strict base-term coverage gating + bigram phrase proximity + exact DTC/Recall/CAN code matching + section diversity.
 */
export function searchPureTextCorpus(query = '', { topK = 6, chassis = null, dtcCodes = [] } = {}) {
  if (!corpusState.ready || !corpusState.passages.length) return [];

  const qRaw = String(query || '').trim();
  if (!qRaw) return [];

  const baseTerms = [...new Set(tokenizeCorpus(qRaw))];
  const baseTermSet = new Set(baseTerms);
  const expanded = new Set(baseTerms);
  for (const t of baseTerms) {
    const syns = CORPUS_SYNONYMS[t] || CORPUS_SYNONYMS[stemCorpusToken(t)];
    if (syns) {
      for (const s of syns) expanded.add(s);
    }
  }
  const queryCodes = [...new Set([...extractSpecialCodes(qRaw), ...(dtcCodes || []).flatMap(c => extractSpecialCodes(String(c)))])];
  if (!baseTerms.length && !queryCodes.length) return [];

  const rawSeq = tokenizeCorpus(qRaw);
  const bigrams = [];
  for (let i = 0; i < rawSeq.length - 1; i++) {
    bigrams.push(`${rawSeq[i]} ${rawSeq[i + 1]}`);
  }

  const N = corpusState.passages.length;
  const scores = new Float32Array(N);
  const matchedBaseCount = new Uint8Array(N);
  const k1 = 1.35;
  const b = 0.72;
  const avgLen = corpusState.avgDocLen;
  const docLens = corpusState.docLens;

  const addPostingScore = (plist, idfWeighted, markBaseSeen = null) => {
    for (let i = 0; i < plist.length; i++) {
      const idx = plist[i][0];
      const tf = plist[i][1];
      const dl = docLens[idx];
      scores[idx] += idfWeighted * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (dl / avgLen))));
      if (markBaseSeen && !markBaseSeen[idx]) {
        markBaseSeen[idx] = 1;
        matchedBaseCount[idx]++;
      }
    }
  };

  // 1. Direct, stemmed, prefix & domain-expanded BM25F scoring
  for (const term of expanded) {
    const isBase = baseTermSet.has(term);
    const weight = isBase ? 1.0 : 0.40;
    const baseSeen = isBase ? new Uint8Array(N) : null;
    const plist = corpusState.postings.get(term);
    if (plist) {
      addPostingScore(plist, (corpusState.idf.get(term) ?? 2.2) * weight, baseSeen);
    }

    // Morphological stem variants (e.g. "brakes" <-> "brake", "clicking" <-> "click", "fuses" <-> "fuse")
    const stem = stemCorpusToken(term);
    const stemVariants = corpusState.stemToToks.get(stem);
    if (stemVariants && stemVariants.length) {
      for (const cand of stemVariants) {
        if (cand === term) continue;
        const cplist = corpusState.postings.get(cand);
        if (cplist) {
          addPostingScore(cplist, (corpusState.idf.get(cand) ?? 2.0) * weight * 0.78, baseSeen);
        }
      }
    } else if (!plist && term.length >= 5) {
      const cands = corpusState.prefix4.get(term.slice(0, 4));
      if (cands) {
        for (const cand of cands) {
          if (cand.length >= 5 && (cand.startsWith(term) || term.startsWith(cand))) {
            const cplist = corpusState.postings.get(cand);
            if (cplist) {
              addPostingScore(cplist, (corpusState.idf.get(cand) ?? 1.8) * weight * 0.48, baseSeen);
            }
          }
        }
      }
    }
  }

  // 2. Exact DTC / NHTSA Recall / TSB / CAN-ID / Part-Code authority boost
  for (const code of queryCodes) {
    const hitList = corpusState.dtcIndex.get(code);
    if (hitList) {
      for (const idx of hitList) {
        scores[idx] += 9.5;
      }
    }
  }

  // 3. Collect non-zero candidates & apply base-term coverage gate, phrase proximity & chassis alignment
  const cands = [];
  let maxRaw = 0;
  for (let i = 0; i < N; i++) {
    if (scores[i] > 0.25) {
      if (scores[i] > maxRaw) maxRaw = scores[i];
      cands.push(i);
    }
  }
  if (!cands.length || maxRaw <= 0) return [];

  const normDenom = Math.max(maxRaw, Math.max(1, baseTerms.length) * 3.2);
  const ranked = [];

  for (const idx of cands) {
    const p = corpusState.passages[idx];
    const hasExactCodeHit = queryCodes.length > 0 && queryCodes.some(c => p.dtcCodes.includes(c));
    const baseHits = matchedBaseCount[idx];
    const baseCoverage = baseTerms.length > 0 ? Math.min(1, baseHits / baseTerms.length) : (hasExactCodeHit ? 1 : 0);

    // Anti-noise gate: reject passages with zero direct query-term match and zero exact code match
    if (baseHits === 0 && !hasExactCodeHit) continue;

    let norm = scores[idx] / normDenom;

    // Coverage calibration: prevents single generic-word overlap from inflating irrelevant passages
    if (!hasExactCodeHit && baseTerms.length >= 2) {
      norm *= (0.44 + 0.56 * baseCoverage);
      if (baseTerms.length >= 3 && baseHits <= 1) {
        norm *= 0.62;
      }
    }

    // Bigram phrase proximity boost
    let bgHits = 0;
    for (const bg of bigrams) {
      if (p.lower.includes(bg) || p.titleLower.includes(bg)) bgHits++;
    }
    if (bigrams.length > 0 && bgHits > 0) {
      norm += Math.min(0.18, (bgHits / bigrams.length) * 0.22);
    }

    // Exact code hit bonus
    if (hasExactCodeHit) {
      norm += 0.25;
    }

    norm *= chassisCompatibilityBoost(p.chassisTags, chassis);
    const finalScore = Math.min(0.99, Math.round(norm * 1000) / 1000);
    if (finalScore >= 0.20) {
      ranked.push({
        id: p.id,
        sectionIdx: p.sectionIdx,
        sectionTitle: p.sectionTitle,
        category: p.category,
        sourceBadge: p.sourceBadge,
        sourceDetail: p.sourceDetail,
        chassisTags: p.chassisTags,
        text: p.text,
        matchedBaseTerms: baseHits,
        baseCoverage: Math.round(baseCoverage * 1000) / 1000,
        score: finalScore
      });
    }
  }

  ranked.sort((a, b) => b.score - a.score);

  // Diversify across sections (max 2 passages per section so answers fuse multiple manuals/articles!)
  const out = [];
  const secUsed = new Map();
  for (const item of ranked) {
    if (out.length >= topK) break;
    const used = secUsed.get(item.sectionIdx) || 0;
    if (used >= 2) continue;
    secUsed.set(item.sectionIdx, used + 1);
    out.push(item);
  }

  return out;
}
