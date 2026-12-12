// LeafPulse v20.4 — Dual-Tier Metacognitive Gap Logger & Preloaded Learned Cache (ai/gap-learner.js)
// Direct User Tier: 3,000 personal learned facts + 2,000 knowledge gaps (10x scaled, IndexedDB + VaultStorage backed).
// Bundled Preloaded Tier: Read-only 550+ multi-era Google AI verified answers stored separately so user slots stay 100% free.

const GAPS_KEY = 'lp_knowledge_gaps_v16';
const FACTS_KEY = 'lp_learned_facts_v16';
const CLOUD_CFG_KEY = 'lp_cloud_llm_cfg_v16';
export const MAX_GAPS = 2000;
export const MAX_FACTS = 3000;

const IDB_NAME = 'lp_gap_learner_db_v1';
const IDB_STORE = 'kv';

const memFallback = {
  [GAPS_KEY]: [],
  [FACTS_KEY]: []
};

let preloadedFacts = [];
let preloadedNormMap = new Map();

function rebuildPreloadedIndex(items = []) {
  preloadedFacts = Array.isArray(items) ? items.map(it => ({ ...it, preloaded: true })) : [];
  preloadedNormMap = new Map();
  for (const it of preloadedFacts) {
    const n = it.norm || String(it.query || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (n) preloadedNormMap.set(n, it);
  }
}

function openGapIdb() {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        try {
          if (!req.result.objectStoreNames.contains(IDB_STORE)) {
            req.result.createObjectStore(IDB_STORE);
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

async function idbGetGapKey(key) {
  const db = await openGapIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutGapKey(key, val) {
  const db = await openGapIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(val, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function initGapLearnerStorage() {
  for (const key of [FACTS_KEY, GAPS_KEY]) {
    const idbVal = await idbGetGapKey(key);
    if (Array.isArray(idbVal) && idbVal.length > 0) {
      memFallback[key] = idbVal;
      continue;
    }
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            memFallback[key] = parsed;
            await idbPutGapKey(key, parsed);
          }
        }
      }
    } catch {}
  }
  return true;
}

export async function initPreloadedLearnedCache(basePath = './ai/models') {
  try {
    let data = null;
    if (typeof window === 'undefined' && typeof process !== 'undefined' && process.versions?.node) {
      const fs = await import('node:fs');
      const pathMod = await import('node:path');
      const filePath = pathMod.default.join(basePath, 'preloaded-learned-cache.json');
      if (fs.default.existsSync(filePath)) {
        data = JSON.parse(fs.default.readFileSync(filePath, 'utf8'));
      }
    } else if (typeof fetch === 'function') {
      const cleanBase = String(basePath || './ai/models').replace(/\/+$/, '');
      const res = await fetch(`${cleanBase}/preloaded-learned-cache.json`);
      if (res && res.ok) {
        data = await res.json();
      }
    }
    if (data && Array.isArray(data.items)) {
      rebuildPreloadedIndex(data.items);
      return preloadedFacts.length;
    }
  } catch (e) {}
  return preloadedFacts.length;
}

export function setPreloadedLearnedFactsForTest(items = []) {
  rebuildPreloadedIndex(items);
}

export function getPreloadedLearnedFactsCount() {
  return preloadedFacts.length;
}

function readList(key) {
  if (Array.isArray(memFallback[key]) && memFallback[key].length > 0) {
    return memFallback[key];
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      if (!raw) return Array.isArray(memFallback[key]) ? memFallback[key] : [];
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memFallback[key] = parsed;
        return parsed;
      }
    }
  } catch (e) {}
  return Array.isArray(memFallback[key]) ? memFallback[key] : [];
}

function writeList(key, arr) {
  const clean = Array.isArray(arr) ? arr : [];
  memFallback[key] = clean;
  try {
    if (typeof localStorage !== 'undefined') {
      const json = JSON.stringify(clean);
      if (json.length <= 3 * 1024 * 1024) {
        localStorage.setItem(key, json);
      }
    }
  } catch (e) {}
  idbPutGapKey(key, clean).catch(() => {});
  try {
    const vault = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.VaultStorage) || null;
    if (vault && typeof vault.put === 'function') {
      vault.put({ compartment: 'reflections', key, value: JSON.stringify(clean) }).catch(() => {});
    }
  } catch (e) {}
}

export function clearGapLearnerMemoryForTest({ preservePreloaded = false } = {}) {
  memFallback[GAPS_KEY] = [];
  memFallback[FACTS_KEY] = [];
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(GAPS_KEY);
      localStorage.removeItem(FACTS_KEY);
    }
  } catch (e) {}
  idbPutGapKey(GAPS_KEY, []).catch(() => {});
  idbPutGapKey(FACTS_KEY, []).catch(() => {});
  if (!preservePreloaded) {
    preloadedFacts = [];
    preloadedNormMap.clear();
  }
}

const SHORT_KEEP = new Set([
  'ac', 'dc', 'ev', 'l1', 'l2', 'l3', 'hx', 'r0', '12v', 'hv',
  'app', 'ptc', 'obd', 'bms', 'soh', 'soc', 'can', 'dtc', 'gom', 'ze0', 'ze1', '2g', '3g'
]);

const STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'your', 'with', 'this', 'that', 'from',
  'they', 'have', 'has', 'had', 'what', 'when', 'where', 'which', 'who', 'why', 'how',
  'can', 'could', 'would', 'should', 'does', 'doesn', 'don', 'did', 'didn', 'won', 'isn',
  'about', 'into', 'like', 'just', 'very', 'much', 'many', 'more', 'most', 'some', 'any',
  'because', 'since', 'really', 'still', 'also', 'then', 'than', 'them', 'there', 'their',
  'mine', 'my', 'our', 'work', 'working', 'works', 'worked', 'mean', 'means', 'plain', 'english',
  'tell', 'give', 'explain', 'help', 'know', 'think', 'need', 'want', 'car', 'leaf', 'nissan',
  'take', 'takes', 'taking', 'lot', 'lots', 'big', 'come', 'comes', 'doing', 'done', 'right', 'now',
  'suck', 'sucks', 'sucking', 'trash', 'garbage', 'awful', 'terrible', 'bad', 'good', 'stuff', 'thing',
  'all', 'everything', 'anything', 'nothing', 'something', 'everyone', 'someone',
  'ok', 'okay', 'fine', 'well', 'great', 'nice', 'cool', 'sure', 'yeah', 'yep', 'nope', 'yes',
  'hey', 'hello', 'hi', 'bye', 'please', 'thanks', 'thank', 'thx', 'sorry', 'here',
  'today', 'tonight', 'tomorrow', 'yesterday', 'ready', 'looks', 'look', 'looking',
  'seem', 'seems', 'feel', 'feels', 'feeling', 'going', 'getting', 'got', 'get',
  'making', 'made', 'make', 'being', 'been', 'every', 'each', 'other', 'another',
  'same', 'such', 'only', 'even', 'ever', 'never', 'always', 'usually', 'actually',
  'basically', 'literally', 'pretty', 'quite', 'little', 'bit', 'alright', 'worry'
]);

const NON_FACTUAL_CONVERSATIONAL_TOOLS = new Set([
  'Human Partner Voice',
  'Situational Check-In',
  'Offline Status Check',
  'Companion Briefing',
  'Companion Coach',
  'Conscious Reset',
  'Intent Clarification',
  'Experiential Memory',
  'Plain-English Translator',
  'Technical Breakdown'
]);

const PURE_CONVERSATIONAL_RE = /^(?:(?:hey|hi|hello|yo|sup|good\s+(?:morning|afternoon|evening|night)|morning|thanks?|thank\s*you|thx|ty|cheers|cool|nice|awesome|perfect|great|sweet|ok|okay|alright|got\s+it|sounds?\s+good|makes?\s+sense|no\s+worries|never\s+mind|nevermind|all\s+good|we\s+good|are\s+we\s+good|everything\s+(?:good|ok|okay|alright|fine)|is\s+everything\s+(?:good|ok|okay|alright|fine)|you\s+good|doing\s+(?:good|ok|okay|well)|how\s+are\s+(?:you|we)(?:\s+(?:doing|looking))?(?:\s+right\s+now)?|how'?s\s+it\s+(?:going|looking)|what'?s\s+up|should\s+i\s+worry(?:\s+about\s+(?:anything|it|that))?|am\s+i\s+(?:ok|okay)|who\s+are\s+you|what\s+are\s+you|what'?s\s+your\s+name|tell\s+me\s+about\s+yourself|what|huh|why|more|explain\s+more|and|then|so|what\s+now|now\s+what|what\s+about\s+now|ok(?:ay)?\s+what\s+about\s+now|fix\s+it|what\s+to\s+do|what\s+should\s+i\s+do|that(?:'s| is)\s+not\s+what\s+i\s+asked|not\s+what\s+i\s+(?:asked|meant))[\s,!?.]*)+$/i;

export function extractConstraintTokens(query = '') {
  const cleaned = String(query || '')
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ');
  const raw = cleaned.split(/\s+/).filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const tok of raw) {
    if (STOPWORDS.has(tok)) continue;
    if (tok.length < 3 && !SHORT_KEEP.has(tok)) continue;
    if (seen.has(tok)) continue;
    seen.add(tok);
    out.push(tok);
  }
  return out;
}

export function isConversationalOrLowSignalQuery(query = '') {
  const q = String(query || '').trim();
  if (!q || q.length < 2) return true;
  if (PURE_CONVERSATIONAL_RE.test(q)) return true;
  return extractConstraintTokens(q).length === 0;
}

function extractTextWords(lowText = '') {
  const s = String(lowText || '').toLowerCase();
  if (!s) return [];
  const raw = s.split(/[^a-z0-9]+/).filter(Boolean);
  const joined = s.replace(/([a-z0-9])-([a-z0-9])/g, '$1$2').split(/[^a-z0-9]+/).filter(Boolean);
  return joined.length === raw.length ? raw : [...new Set([...raw, ...joined])];
}

function wordMatchesToken(tok, w) {
  if (!tok || !w) return false;
  if (w === tok) return true;
  const tokClean = tok.includes('-') ? tok.replace(/-/g, '') : tok;
  if (w === tokClean) return true;
  if (tok.endsWith('ies') && tok.length >= 6 && w === `${tok.slice(0, -3)}y`) return true;
  if (tok.endsWith('ing') && tok.length >= 6 && (w === tok.slice(0, -3) || w === `${tok.slice(0, -3)}e`)) return true;
  if (tok.endsWith('ed') && tok.length >= 6 && (w === tok.slice(0, -2) || w === tok.slice(0, -1))) return true;
  if (tok.endsWith('es') && tok.length >= 5 && (w === tok.slice(0, -2) || w === tok.slice(0, -1))) return true;
  if (tok.endsWith('s') && tok.length >= 4 && !tok.endsWith('ss') && w === tok.slice(0, -1)) return true;
  if (tok.length >= 4) {
    if (w === `${tok}s` || w === `${tok}es` || w === `${tok}ed` || w === `${tok}ing`) return true;
    if (tok.endsWith('y') && w === `${tok.slice(0, -1)}ies`) return true;
  }
  if (tok.length >= 6 && w.length >= 5) {
    const stem = tok.slice(0, Math.min(tok.length - 2, 6));
    if (stem.length >= 4 && w.startsWith(stem)) return true;
  }
  return false;
}

function tokenPresentInText(tok, lowText, cachedWords = null) {
  if (!tok || !lowText) return false;
  const words = cachedWords || extractTextWords(lowText);
  return words.some(w => wordMatchesToken(tok, w));
}

const GENERIC_ACTION_OR_MODIFIER_TOKENS = new Set([
  'clean', 'cleans', 'cleaning', 'cleaned', 'wash', 'washing', 'wipe', 'wiping',
  'remove', 'removing', 'fix', 'fixing', 'use', 'using', 'used', 'put', 'putting',
  'keep', 'keeping', 'best', 'type', 'types', 'kind', 'kinds', 'replace', 'replacing',
  'install', 'installing', 'check', 'checking', 'safe', 'safely', 'damage', 'damaging',
  'change', 'changing', 'buy', 'buying', 'cost', 'costs', 'worth', 'make', 'making',
  'start', 'started', 'starting', 'stop', 'stopped', 'stopping', 'run', 'running',
  'turn', 'open', 'close', 'get', 'getting', 'broken', 'broke', 'fail', 'failed', 'failing',
  'issue', 'issues', 'problem', 'problems', 'trouble', 'wrong', 'weird', 'strange',
  'often', 'sometimes', 'cause', 'causes', 'caused', 'better', 'worst',
  'last', 'long', 'fast', 'slow', 'high', 'low', 'new', 'old', 'real', 'true',
  'way', 'ways', 'method', 'methods', 'product', 'products', 'cleaner', 'fluid', 'part', 'parts'
]);

export function measureConstraintCoverage(query = '', candidateText = '') {
  const tokens = extractConstraintTokens(query);
  if (!tokens.length) {
    return {
      tokens: [],
      matched: [],
      missingTokens: [],
      subjectTokens: [],
      missingSubjectTokens: [],
      coverageRatio: 1
    };
  }
  const low = String(candidateText || '').toLowerCase();
  const cachedWords = extractTextWords(low);
  const matched = [];
  const missingTokens = [];
  const subjectTokens = [];
  const missingSubjectTokens = [];
  for (const tok of tokens) {
    const isSubject = !GENERIC_ACTION_OR_MODIFIER_TOKENS.has(tok);
    if (isSubject) subjectTokens.push(tok);
    if (tokenPresentInText(tok, low, cachedWords)) {
      matched.push(tok);
    } else {
      missingTokens.push(tok);
      if (isSubject) missingSubjectTokens.push(tok);
    }
  }
  return {
    tokens,
    matched,
    missingTokens,
    subjectTokens,
    missingSubjectTokens,
    coverageRatio: Math.round((matched.length / tokens.length) * 100) / 100
  };
}

export function logKnowledgeGap({
  query = '',
  priorTurn = '',
  missingTokens = [],
  chassisId = 'ze0_24',
  reason = 'low_coverage'
} = {}) {
  const q = String(query || '').trim();
  if (!q) return null;
  const norm = q.toLowerCase().replace(/\s+/g, ' ');
  const gaps = readList(GAPS_KEY);
  const existing = gaps.find(g => g.norm === norm);
  if (existing) {
    existing.count = (existing.count || 1) + 1;
    existing.lastSeenTs = Date.now();
    existing.missingTokens = [...new Set([...(existing.missingTokens || []), ...missingTokens])];
    writeList(GAPS_KEY, gaps);
    return existing;
  }
  const entry = {
    id: `gap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    query: q,
    norm,
    priorTurn: String(priorTurn || '').slice(0, 180),
    missingTokens: [...new Set(missingTokens)],
    chassisId,
    reason,
    status: 'pending',
    count: 1,
    ts: Date.now(),
    lastSeenTs: Date.now()
  };
  gaps.unshift(entry);
  if (gaps.length > MAX_GAPS) gaps.length = MAX_GAPS;
  writeList(GAPS_KEY, gaps);
  return entry;
}

export function classifyKnowledgeCategory(query = '', headline = '', provider = '') {
  if (provider === 'google_verify') return 'self_corrections';
  if (provider === 'grok_slang') return 'slang_terminology';
  const txt = `${query} ${headline}`.toLowerCase();
  if (provider === 'nhtsa' || /\b(recall|nhtsa|tsb|24v-?\d+|25v-?\d+|fire hazard|campaign)\b/.test(txt)) {
    return 'safety_recall';
  }
  if (/\b(thermal runaway|thermoelectric|seebeck|lithium|electrolyte|cathode|anode|impedance|sei|dendrite|plating|arrhenius|cell chemistry|volt\w*|amp\w*|watt\w*|joule|thermodynamic\w*)\b/.test(txt)) {
    return 'electrochemistry';
  }
  if (/\b(dtc|p0\w+|p3\w+|u1000|c1109|12v|weak cell|sag|ptc|heater|chademo|rapidgate|brake|axle|molykote|brownout)\b/.test(txt)) {
    return 'ev_diagnostics';
  }
  if (/\b(nissan|leaf|ze0|aze0|ze1|kwh|spare tire|e-?pedal|heat pump|lbc|obc|pdm)\b/.test(txt)) {
    return 'leaf_specs';
  }
  return 'general_reference';
}

function sortFactsCatalog(facts = []) {
  return [...facts].sort((a, b) => {
    const catCmp = String(a.category || '').localeCompare(String(b.category || ''));
    if (catCmp !== 0) return catCmp;
    const topicCmp = String(a.topicBucket || '').localeCompare(String(b.topicBucket || ''));
    if (topicCmp !== 0) return topicCmp;
    return ((b.hits || 1) - (a.hits || 1)) || ((b.ts || 0) - (a.ts || 0));
  });
}

function tokenSetJaccard(a = [], b = []) {
  if (!a.length || !b.length) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let inter = 0;
  for (const t of setA) if (setB.has(t)) inter++;
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

export function rememberVerifiedFact({
  query = '',
  answer = null,
  factPacket = null,
  baseFacts = [],
  provider = 'llm',
  questionType = null,
  questionTypeLabel = null,
  topicBucket = null,
  sourceLabel = null,
  existingId = null,
  forceUpdate = false
} = {}) {
  if (!query || !answer || !answer.headline) return null;
  if (isConversationalOrLowSignalQuery(query)) return null;
  if (answer.isHumanized || NON_FACTUAL_CONVERSATIONAL_TOOLS.has(answer.tool)) return null;
  const triggerTokens = extractConstraintTokens(query);
  if (!triggerTokens.length) return null;
  const subjectTokens = triggerTokens.filter(t => !GENERIC_ACTION_OR_MODIFIER_TOKENS.has(t));

  const norm = String(query).trim().toLowerCase().replace(/\s+/g, ' ');
  const exactNorm = normalizeQueryExact(query);
  const chassisScope = factPacket?.hardwareTruth?.chassis?.id || 'universal';
  const facts = readList(FACTS_KEY);
  const newHeadlineNorm = normalizeQueryExact(answer.headline);
  const category = classifyKnowledgeCategory(query, answer.headline, provider);

  let existingIdx = existingId ? facts.findIndex(f => f.id === existingId) : -1;
  if (existingIdx < 0) {
    existingIdx = facts.findIndex(f =>
      f.norm === norm ||
      normalizeQueryExact(f.query) === exactNorm ||
      (
        (f.category === category || f.savedVerified) &&
        Array.isArray(f.triggerTokens) &&
        tokenSetJaccard(f.triggerTokens, triggerTokens) >= 0.85
      ) ||
      (newHeadlineNorm.length >= 24 && normalizeQueryExact(f.headline) === newHeadlineNorm)
    );
  }

  const incomingBullets = Array.isArray(answer.bullets) ? answer.bullets.slice(0, 8).map(String) : [];
  if (existingIdx >= 0 && !forceUpdate) {
    const existing = facts[existingIdx];
    const existingBullets = Array.isArray(existing.plainBullets) ? existing.plainBullets : [];
    const sameHeadline = normalizeQueryExact(existing.headline) === newHeadlineNorm;
    const hasMoreDetail = incomingBullets.length > existingBullets.length;
    // Already labeled & saved as a verified article/answer — prevent redundant double-save!
    if (existing.savedVerified && !hasMoreDetail && (sameHeadline || existing.provider === provider)) {
      return { ...existing, skippedDuplicate: true };
    }
  }

  const prevHits = existingIdx >= 0 ? (facts[existingIdx].hits || 1) : 0;
  const resolvedTopicBucket = topicBucket || answer.offlineBucket || classifyKnowledgeCategory(query, answer.headline, '');
  const isVerifiedProvider = ['google_verify', 'google', 'grok_slang', 'nhtsa', 'cloud_llm', 'offline_helper'].includes(provider);

  const record = {
    id: existingIdx >= 0 ? facts[existingIdx].id : `fact_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    query: existingIdx >= 0 && forceUpdate ? (facts[existingIdx].query || String(query).trim()) : String(query).trim(),
    norm: existingIdx >= 0 && forceUpdate ? (facts[existingIdx].norm || norm) : norm,
    category,
    questionType: questionType || answer.questionType || (existingIdx >= 0 ? facts[existingIdx].questionType : null),
    questionTypeLabel: questionTypeLabel || answer.verifyQuestionType || (existingIdx >= 0 ? facts[existingIdx].questionTypeLabel : null),
    sourceLabel: sourceLabel || (existingIdx >= 0 ? facts[existingIdx].sourceLabel : null),
    topicBucket: resolvedTopicBucket,
    triggerTokens,
    subjectTokens,
    chassisScope,
    headline: String(answer.headline).trim(),
    plainBullets: incomingBullets,
    technicalBullets: Array.isArray(answer.technicalBullets) ? answer.technicalBullets.slice(0, 4).map(String) : [],
    baseFactIds: (baseFacts || []).map(b => b.id).filter(Boolean).slice(0, 4),
    provider,
    savedVerified: isVerifiedProvider || Boolean(existingIdx >= 0 && facts[existingIdx].savedVerified),
    savedArticleTag: 'lp_verified_saved_v1',
    hits: prevHits + 1,
    ts: Date.now(),
    lastUsedTs: Date.now()
  };

  if (existingIdx >= 0) facts[existingIdx] = record;
  else facts.unshift(record);
  const sorted = sortFactsCatalog(facts).slice(0, MAX_FACTS);
  writeList(FACTS_KEY, sorted);

  // Mark matching pending gap as resolved (punctuation-insensitive match)
  const gaps = readList(GAPS_KEY);
  let gapChanged = false;
  for (const g of gaps) {
    if (g.norm === norm || normalizeQueryExact(g.query) === exactNorm) {
      g.status = 'resolved';
      g.resolvedBy = provider;
      g.resolvedTs = Date.now();
      gapChanged = true;
    }
  }
  if (gapChanged) writeList(GAPS_KEY, gaps);
  return record;
}

const PRELOAD_WEAK_TOKENS = new Set([
  '2011', '2012', '2013', '2014', '2015', '2016', '2017', '2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026',
  'ze0', 'aze0', 'ze1', 'plus', 'front', 'rear', 'side', 'left', 'right', 'top', 'bottom', 'inside', 'outside', 'under', 'over',
  'hood', 'battery', 'pack', 'ev', 'electric', 'vehicle', 'charge', 'charging', 'charger', 'drive', 'driving',
  'dash', 'dashboard', 'light', 'lights', 'warning', 'mode', 'system', 'brand', 'model', 'year', 'years',
  'size', 'cost', 'price', 'problem', 'issue', 'cause', 'causes', 'status', 'health', 'check', 'show', 'showing'
]);

function normalizeQueryExact(q = '') {
  return String(q || '').trim().toLowerCase().replace(/[?!.]+$/g, '').replace(/\s+/g, ' ').trim();
}

export function retrieveLearnedFacts(query = '', chassisId = null, { includePreloaded = true } = {}) {
  if (isConversationalOrLowSignalQuery(query)) return [];
  const qNorm = String(query || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const qExact = normalizeQueryExact(query);
  const qTokens = extractConstraintTokens(query);
  if (!qTokens.length) return [];

  const userFacts = readList(FACTS_KEY).filter(f => f && !isConversationalOrLowSignalQuery(f.query || ''));
  const exactPreload = includePreloaded && qNorm
    ? (preloadedNormMap.get(qNorm) || preloadedNormMap.get(`${qExact}?`) || preloadedNormMap.get(qExact))
    : null;
  // Fast path: exact match on preloaded cache when no user override exists for the same norm/tokens
  if (exactPreload && userFacts.length === 0) {
    return [{ fact: exactPreload, overlap: Math.max(1, qTokens.length), score: 1.15 }];
  }

  const combined = includePreloaded && preloadedFacts.length
    ? [...userFacts, ...preloadedFacts]
    : userFacts;
  if (!combined.length) return [];

  const qLower = String(query || '').toLowerCase();
  const asksAboutPersonalCar = /\b(my\s+(?:battery|car|leaf|pack|12v|cell|heater)|on my leaf)\b/i.test(qLower);
  const asksPersonalLiveStatus = /\b(what(?:'?s| is)\s+my|how(?:'?s| is)\s+my|how\s+are\s+we|right\s+now|can\s+i\s+make\s+it|reach\s+home|should\s+i\s+worry)\b/i.test(qLower)
    && !/\b(201\d|202\d|ze0|aze0|ze1|clean|wash|wax|carpet|mat|stain)\b/i.test(qLower);
  const asksGlossaryDef = /\b(mean|means|meaning|stand\s+for|define|definition|what\s+(?:is|are)\s+(?:a|an|the)?|refer\s+to|nickname|slang|acronym)\b/i.test(qLower);

  const qSubjects = qTokens.filter(t => !GENERIC_ACTION_OR_MODIFIER_TOKENS.has(t));
  const qDistinctive = qSubjects.filter(t => !PRELOAD_WEAK_TOKENS.has(t));

  const scored = [];
  for (const f of combined) {
    const isPreloaded = Boolean(f.preloaded);
    const fNorm = f.norm || String(f.query || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const fExact = normalizeQueryExact(f.query || fNorm);
    const userPriorityBonus = isPreloaded ? 0 : 0.12;

    if ((qNorm && fNorm && qNorm === fNorm) || (qExact && fExact && qExact === fExact)) {
      scored.push({
        fact: f,
        overlap: Math.max(1, qTokens.length),
        score: Math.round((1.15 + userPriorityBonus) * 100) / 100
      });
      continue;
    }

    const rawFTokens = Array.isArray(f.triggerTokens) ? f.triggerTokens : [];
    const fTokens = isPreloaded ? rawFTokens : rawFTokens.filter(t => !STOPWORDS.has(t));
    if (!fTokens.length || !qTokens.length) continue;

    if (isPreloaded) {
      if (asksPersonalLiveStatus) continue;
      if (f.questionType === 'slang_terminology' && !asksGlossaryDef) continue;

      const fQueryOnly = String(f.query || '').toLowerCase();
      const fQueryWords = extractTextWords(fQueryOnly);
      let triggerOverlap = 0;
      let subjectOverlap = 0;
      let distinctiveOverlap = 0;
      for (const qt of qTokens) {
        const hit = fTokens.some(ft => ft === qt || wordMatchesToken(qt, ft) || wordMatchesToken(ft, qt)) ||
          tokenPresentInText(qt, fQueryOnly, fQueryWords);
        if (hit) {
          triggerOverlap++;
          if (!GENERIC_ACTION_OR_MODIFIER_TOKENS.has(qt)) {
            subjectOverlap++;
            if (!PRELOAD_WEAK_TOKENS.has(qt)) distinctiveOverlap++;
          }
        }
      }
      if (triggerOverlap === 0 || subjectOverlap === 0) continue;
      if (qDistinctive.length > 0) {
        const distRatio = distinctiveOverlap / qDistinctive.length;
        if (qDistinctive.length <= 2 && distinctiveOverlap < qDistinctive.length) continue;
        if (qDistinctive.length >= 3 && distRatio < 0.85) continue;
      } else if (subjectOverlap < qSubjects.length) {
        continue;
      }

      const qRatio = triggerOverlap / Math.max(1, qTokens.length);
      const fRatio = triggerOverlap / Math.max(1, fTokens.length);
      const symRatio = (qRatio + fRatio) / 2;
      const chassisBonus = (!chassisId || f.chassisScope === 'universal' || f.chassisScope === chassisId) ? 0.06 : -0.18;
      if ((triggerOverlap >= 2 && qRatio >= 0.72 && symRatio >= 0.7) || (qTokens.length === 1 && fTokens.length === 1 && triggerOverlap === 1)) {
        const score = Math.round((symRatio + chassisBonus) * 100) / 100;
        scored.push({ fact: f, overlap: triggerOverlap, score });
      }
      continue;
    }

    const isWebFact = ['google', 'grok', 'dict', 'pubmed', 'science', 'ddg', 'wiki'].includes(f.provider);
    if (asksAboutPersonalCar && isWebFact && !/\b(leaf|nissan|ze0|aze0|ze1)\b/i.test(`${f.query} ${f.headline}`)) {
      continue;
    }

    // Match ONLY against the saved question's clean trigger/subject tokens (never loose substring checks on answer prose!)
    let triggerOverlap = 0;
    let subjectOverlap = 0;
    let strongSubjectOverlap = 0;
    const fQueryOnly = String(f.query || '').toLowerCase();
    const fQueryWords = extractTextWords(fQueryOnly);
    const fDistinctive = (Array.isArray(f.subjectTokens) && f.subjectTokens.length
      ? f.subjectTokens
      : fTokens.filter(t => !GENERIC_ACTION_OR_MODIFIER_TOKENS.has(t))
    ).filter(t => !PRELOAD_WEAK_TOKENS.has(t));

    for (const qt of qTokens) {
      const hit = fTokens.some(ft => ft === qt || wordMatchesToken(qt, ft) || wordMatchesToken(ft, qt)) ||
        tokenPresentInText(qt, fQueryOnly, fQueryWords);
      if (hit) {
        triggerOverlap++;
        if (!GENERIC_ACTION_OR_MODIFIER_TOKENS.has(qt)) {
          subjectOverlap++;
          if (!PRELOAD_WEAK_TOKENS.has(qt)) strongSubjectOverlap++;
        }
      }
    }
    if (triggerOverlap === 0) continue;
    if (qSubjects.length > 0 && subjectOverlap === 0) continue;
    if (qDistinctive.length > 0 && strongSubjectOverlap === 0) continue;
    if (fDistinctive.length > 0 && strongSubjectOverlap === 0 && qTokens.length <= 3) continue;

    // Symmetrical coverage against both the query tokens and the remembered fact's trigger tokens
    const qRatio = triggerOverlap / Math.max(1, qTokens.length);
    const fRatio = triggerOverlap / Math.max(1, fTokens.length);
    const symRatio = (qRatio + fRatio) / 2;
    const subjRatio = qSubjects.length > 0 ? (subjectOverlap / qSubjects.length) : 1;
    const chassisBonus = (!chassisId || f.chassisScope === 'universal' || f.chassisScope === chassisId) ? 0.08 : -0.15;
    const correctionBonus = f.category === 'self_corrections' ? 0.25 : (f.category === 'slang_terminology' ? 0.12 : 0);
    const score = Math.round((symRatio + chassisBonus + correctionBonus + userPriorityBonus) * 100) / 100;
    const minRatio = f.category === 'self_corrections' ? 0.50 : 0.54;
    if (
      (triggerOverlap >= 2 && symRatio >= minRatio && subjRatio >= 0.6 && fRatio >= 0.4) ||
      (qTokens.length === 1 && fTokens.length === 1 && triggerOverlap === 1) ||
      (f.category === 'self_corrections' && strongSubjectOverlap >= 1 && subjRatio >= 0.75 && qRatio >= 0.55 && fRatio >= 0.45)
    ) {
      scored.push({ fact: f, overlap: triggerOverlap, score });
    }
  }
  scored.sort((a, b) =>
    b.score - a.score ||
    ((a.fact.preloaded ? 1 : 0) - (b.fact.preloaded ? 1 : 0)) ||
    (b.fact.hits || 1) - (a.fact.hits || 1) ||
    (b.fact.ts || 0) - (a.fact.ts || 0)
  );
  return scored.slice(0, 3);
}

export function getSortedLearnedCatalog({ includePreloaded = false } = {}) {
  const userFacts = sortFactsCatalog(readList(FACTS_KEY));
  const combined = includePreloaded && preloadedFacts.length
    ? sortFactsCatalog([...userFacts, ...preloadedFacts])
    : userFacts;
  const grouped = {};
  for (const f of combined) {
    const cat = f.category || 'general_reference';
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push(f);
  }
  return {
    total: combined.length,
    userTotal: userFacts.length,
    preloadedTotal: preloadedFacts.length,
    maxUserFacts: MAX_FACTS,
    categories: grouped,
    items: combined
  };
}

const LEARNED_TOPIC_LABELS = {
  self_corrections: 'Verified Fix',
  slang_terminology: 'EV Glossary',
  safety_recall: 'Safety & Recall',
  electrochemistry: 'Battery Science',
  ev_diagnostics: 'EV Diagnostics',
  leaf_specs: 'Leaf Specs',
  general_reference: 'General Leaf'
};

const PROVIDER_DISPLAY_LABELS = {
  google_verify: 'Google AI',
  google: 'Google',
  grok_slang: 'Grok Glossary',
  grok: 'Grok',
  nhtsa: 'NHTSA',
  cloud_llm: 'Cloud Helper',
  offline_helper: 'Offline Helper'
};

function factToVaultCard(f, idx = 0) {
  const isPreloaded = Boolean(f.preloaded);
  const topicKey = f.topicBucket || f.category || 'general_reference';
  const prettyTopic = f.questionTypeLabel || LEARNED_TOPIC_LABELS[topicKey] || LEARNED_TOPIC_LABELS[f.category] || 'Learned';
  const provLabel = PROVIDER_DISPLAY_LABELS[f.provider] || (f.provider ? String(f.provider) : 'Google AI');
  const sourceIds = [
    isPreloaded ? 'Preloaded Offline' : 'Learned Memory',
    provLabel
  ];
  if (f.chassisScope && f.chassisScope !== 'universal') {
    sourceIds.push(String(f.chassisScope).toUpperCase());
  }
  return {
    id: f.id || `${isPreloaded ? 'preloaded' : 'learned'}_${idx}`,
    title: f.query || f.headline || 'Learned Leaf Fact',
    category: isPreloaded ? `Preloaded · ${prettyTopic}` : `Learned · ${prettyTopic}`,
    tier: isPreloaded ? 'preloaded_learned' : 'user_learned',
    rawCategory: f.category || 'general_reference',
    topicBucket: topicKey,
    questionType: f.questionType || null,
    questionTypeLabel: f.questionTypeLabel || null,
    gist: f.headline || '',
    facts: Array.isArray(f.plainBullets) && f.plainBullets.length
      ? f.plainBullets.slice(0, 6)
      : (Array.isArray(f.technicalBullets) ? f.technicalBullets.slice(0, 2) : []),
    sourceIds,
    provider: provLabel,
    query: f.query || '',
    hits: f.hits || 1,
    ts: f.ts || 0,
    preloaded: isPreloaded
  };
}

export function getLearnedVaultCards({ includeUser = true, includePreloaded = true } = {}) {
  const out = [];
  if (includeUser) {
    const userFacts = [...readList(FACTS_KEY)].sort((a, b) => (b.ts || 0) - (a.ts || 0) || (b.hits || 1) - (a.hits || 1));
    for (let i = 0; i < userFacts.length; i++) {
      out.push(factToVaultCard(userFacts[i], i));
    }
  }
  if (includePreloaded && preloadedFacts.length) {
    for (let i = 0; i < preloadedFacts.length; i++) {
      out.push(factToVaultCard(preloadedFacts[i], i));
    }
  }
  return out;
}

// Pair a remembered real-world fact with current base vehicle knowledge to produce a grounded inference
export function composePairedInference(learnedMatch, factPacket = null, liveCtx = {}) {
  const fact = learnedMatch?.fact || learnedMatch;
  if (!fact || !fact.headline) return null;

  const chassis = factPacket?.hardwareTruth?.chassis || null;
  const v = factPacket?.vehicle || {};
  const bullets = [...(fact.plainBullets || [])];

  // Infer vehicle-specific implication from base knowledge only when Leaf/EV-relevant
  const combinedFactText = `${fact.query} ${fact.headline}`.toLowerCase();
  const isGeneralWebFact = ['google', 'grok', 'dict', 'pubmed', 'science', 'ddg', 'wiki'].includes(fact.provider);
  const touchesLeafEv = /\b(leaf|nissan|ze0|aze0|ze1|chademo|lbc|pd[mu]|soh|hx|preheat|heater|climate|timer|winter|cold)\b/i.test(combinedFactText);
  if (chassis && !bullets.some(b => b.toLowerCase().includes(chassis.id)) && (!isGeneralWebFact || touchesLeafEv)) {
    if (/preheat|heater|climate|timer|winter|cold/i.test(combinedFactText)) {
      bullets.push(
        `Paired with your ${chassis.label}: ${chassis.cabinHeater} — running it while plugged in uses wall power instead of draining your driving range.`
      );
    } else if (v.soh !== null && v.soh !== undefined && v.sohSource !== 'missing') {
      const srcNote = v.sohSource === 'last_session' ? ' (from your last saved scan)' : '';
      bullets.push(
        `For your ${chassis.label} at ${v.soh}% battery health${srcNote}: combining this fix with smooth driving keeps usable miles predictable.`
      );
    }
  }

  const safety = factPacket?.safetyInterrupts || [];
  if ((!isGeneralWebFact || touchesLeafEv) && safety.length && !bullets.some(b => /12V/i.test(b))) {
    bullets.push(safety[0]);
  }

  const isAlreadyVerifiedSaved = Boolean(
    fact.preloaded ||
    fact.savedVerified ||
    fact.savedArticleTag === 'lp_verified_saved_v1' ||
    fact.provider === 'google_verify' ||
    fact.category === 'self_corrections'
  );
  return {
    headline: fact.headline,
    plainEnglish: fact.headline,
    bullets: bullets.slice(0, 8),
    technicalBullets: [
      ...(fact.technicalBullets || []),
      `Learned Memory Match (${fact.provider}) paired with ${chassis ? chassis.label : 'Leaf base specs'}.`
    ],
    evidence: [fact.preloaded ? 'Preloaded Verified' : 'Saved Verified', ...(chassis ? [chassis.label] : [])],
    actions: [
      { label: 'Plain English', cmd: 'ask:What does this mean in plain English?' },
      { label: 'Technical Details', cmd: 'ask:Give me the full technical breakdown' }
    ],
    tool: 'Learned Memory + Base Inference',
    isSavedLearnedAnswer: true,
    savedFactId: fact.id || null,
    savedVerified: isAlreadyVerifiedSaved,
    savedArticleTag: fact.savedArticleTag || 'lp_verified_saved_v1',
    verifyStatus: isAlreadyVerifiedSaved ? 'saved_verified' : null,
    verifyProvider: fact.preloaded ? 'Preloaded Cache' : (PROVIDER_DISPLAY_LABELS[fact.provider] || 'Saved Memory'),
    verifyQuestionType: fact.questionTypeLabel || null,
    questionType: fact.questionType || null,
    offlineBucket: fact.topicBucket || null,
    webVerified: isAlreadyVerifiedSaved,
    lowConfidence: false,
    needsWebGrounding: false
  };
}

async function tryOptionalCloudLlmHelper(promptPayload) {
  try {
    if (typeof localStorage === 'undefined' || typeof fetch !== 'function') return null;
    const raw = localStorage.getItem(CLOUD_CFG_KEY);
    if (!raw) return null;
    const cfg = JSON.parse(raw);
    if (!cfg || !cfg.endpoint || !cfg.apiKey) return null;

    const res = await fetch(cfg.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${cfg.apiKey}`
      },
      body: JSON.stringify({
        model: cfg.model || 'llama-3.1-8b-instant',
        temperature: 0.3,
        max_tokens: 260,
        messages: [
          {
            role: 'system',
            content: 'You are LeafMind’s senior EV technician helper. Answer in clear, plain everyday English (2–3 short bullets) grounded ONLY in accurate Nissan Leaf facts. If you genuinely do not know, reply exactly: IDK.'
          },
          { role: 'user', content: promptPayload }
        ]
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const txt = data?.choices?.[0]?.message?.content?.trim();
    if (!txt || /^idk\b/i.test(txt)) return null;
    const lines = txt.split(/\n+/).map(l => l.replace(/^[-*•]\s*/, '').trim()).filter(Boolean);
    return {
      headline: lines[0],
      bullets: lines.slice(1, 4),
      technicalBullets: [`Verified via Cloud LLM helper (${cfg.model || 'API'}).`],
      tool: 'LLM Escalation (Cloud)',
      lowConfidence: false,
      needsWebGrounding: false
    };
  } catch (e) {
    return null;
  }
}

export async function escalateGapToLlm({
  query = '',
  priorTurn = '',
  factPacket = null,
  baseFacts = [],
  llmGenerateFn = null,
  onlineLlmFn = null
} = {}) {
  const chassis = factPacket?.hardwareTruth?.chassis || { label: 'Nissan Leaf' };
  const baseSummary = (baseFacts || [])
    .slice(0, 3)
    .map(f => `- ${f.title || f.id}: ${f.gist || f.text || ''}`)
    .join('\n');

  const helpPrompt = [
    `Driver question: "${query}"`,
    priorTurn ? `Previous turn context: "${priorTurn}"` : '',
    `Vehicle: ${chassis.label} (${chassis.cabinHeater || 'EV'}, ${chassis.cooling || 'air-cooled'})`,
    baseSummary ? `Known base Leaf facts:\n${baseSummary}` : '',
    'Give a direct, plain-English practical workaround/answer and connect it to the base facts above. Never invent sensor numbers. If unknowable, say IDK.'
  ].filter(Boolean).join('\n');

  // 1) Try optional offline helper callback first
  if (typeof llmGenerateFn === 'function') {
    try {
      const localRes = await llmGenerateFn({
        query: helpPrompt,
        factPacket,
        psychState: 'diagnostic',
        critiqueFeedback: 'Escalated knowledge gap: address every constraint in the user question clearly in plain English.'
      });
      if (localRes && localRes.headline && !/^idk\b/i.test(localRes.headline)) {
        return { resolved: true, answer: localRes, provider: 'offline_helper' };
      }
    } catch (e) {}
  }

  // 2) Try injected or user-configured Cloud LLM helper
  const cloudFn = typeof onlineLlmFn === 'function' ? onlineLlmFn : tryOptionalCloudLlmHelper;
  try {
    const cloudRes = await cloudFn(helpPrompt, { query, factPacket, baseFacts });
    if (cloudRes && cloudRes.headline && !/^idk\b/i.test(cloudRes.headline)) {
      return { resolved: true, answer: cloudRes, provider: 'cloud_llm' };
    }
  } catch (e) {}

  return { resolved: false, answer: null, provider: null };
}

export function getGapLearnerStats() {
  const gaps = readList(GAPS_KEY);
  const facts = readList(FACTS_KEY);
  let userBytes = 0;
  let preloadedBytes = 0;
  try {
    userBytes = (facts.length ? JSON.stringify(facts).length : 0) + (gaps.length ? JSON.stringify(gaps).length : 0);
    preloadedBytes = preloadedFacts.length ? JSON.stringify(preloadedFacts).length : 0;
  } catch (e) {}
  return {
    pendingGaps: gaps.filter(g => g.status === 'pending').length,
    resolvedGaps: gaps.filter(g => g.status === 'resolved').length,
    totalGaps: gaps.length,
    maxUserGaps: MAX_GAPS,
    learnedFactsCount: facts.length,
    userFactsCount: facts.length,
    maxUserFacts: MAX_FACTS,
    preloadedFactsCount: preloadedFacts.length,
    selfCorrectionsCount: facts.filter(f => f.category === 'self_corrections').length,
    slangTermsCount: facts.filter(f => f.category === 'slang_terminology').length,
    userBytes,
    preloadedBytes,
    totalBytes: userBytes + preloadedBytes
  };
}

export function getLoggedGaps() {
  return readList(GAPS_KEY);
}

export function exportLearnedFactsAsSftJsonl() {
  const facts = readList(FACTS_KEY);
  return facts.map(f => JSON.stringify({
    messages: [
      {
        role: 'system',
        content: 'You are LeafMind, a warm, plain-English Nissan Leaf co-pilot. Answer accurately without jargon.'
      },
      { role: 'user', content: f.query },
      { role: 'assistant', content: [f.headline, ...(f.plainBullets || []).map(b => `- ${b}`)].join('\n') }
    ],
    meta: { source: 'gap_learner', provider: f.provider, chassisScope: f.chassisScope }
  })).join('\n');
}
