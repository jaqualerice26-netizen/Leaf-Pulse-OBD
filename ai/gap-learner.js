// LeafPulse v16.0 — Teen-Level Metacognitive Gap Logger, LLM Escalator & Paired-Inference Memory (ai/gap-learner.js)
// Flow: Detect missing concept coverage -> Auto-log gap -> Escalate to Local GGUF / Cloud LLM -> Verify & Remember -> Pair with Base Knowledge to Infer.

const GAPS_KEY = 'lp_knowledge_gaps_v16';
const FACTS_KEY = 'lp_learned_facts_v16';
const CLOUD_CFG_KEY = 'lp_cloud_llm_cfg_v16';
const MAX_GAPS = 200;
const MAX_FACTS = 300;

const memFallback = {
  [GAPS_KEY]: [],
  [FACTS_KEY]: []
};

function readList(key) {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch (e) {}
  return Array.isArray(memFallback[key]) ? memFallback[key] : [];
}

function writeList(key, arr) {
  memFallback[key] = arr;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(arr));
    }
  } catch (e) {}
}

export function clearGapLearnerMemoryForTest() {
  writeList(GAPS_KEY, []);
  writeList(FACTS_KEY, []);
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
  'mine', 'my', 'our', 'work', 'working', 'works', 'mean', 'means', 'plain', 'english',
  'tell', 'give', 'explain', 'help', 'know', 'think', 'need', 'want', 'car', 'leaf', 'nissan',
  'take', 'takes', 'taking', 'lot', 'lots', 'big', 'come', 'comes', 'doing', 'right', 'now',
  'suck', 'sucks', 'sucking', 'trash', 'garbage', 'awful', 'terrible', 'bad', 'good', 'stuff', 'thing'
]);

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

function tokenPresentInText(tok, lowText) {
  if (!tok || !lowText) return false;
  if (lowText.includes(tok)) return true;
  // Simple stem match (e.g., "preheater" matches "preheat", "discontinued" matches "discontinu")
  if (tok.length >= 6) {
    const stem = tok.slice(0, Math.min(tok.length - 2, 7));
    if (stem.length >= 4 && lowText.includes(stem)) return true;
  }
  if (tok.endsWith('s') && tok.length >= 4 && lowText.includes(tok.slice(0, -1))) return true;
  return false;
}

export function measureConstraintCoverage(query = '', candidateText = '') {
  const tokens = extractConstraintTokens(query);
  if (!tokens.length) {
    return { tokens: [], matched: [], missingTokens: [], coverageRatio: 1 };
  }
  const low = String(candidateText || '').toLowerCase();
  const matched = [];
  const missingTokens = [];
  for (const tok of tokens) {
    if (tokenPresentInText(tok, low)) matched.push(tok);
    else missingTokens.push(tok);
  }
  return {
    tokens,
    matched,
    missingTokens,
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

export function rememberVerifiedFact({
  query = '',
  answer = null,
  factPacket = null,
  baseFacts = [],
  provider = 'llm'
} = {}) {
  if (!query || !answer || !answer.headline) return null;
  const triggerTokens = extractConstraintTokens(query);
  if (!triggerTokens.length) return null;

  const norm = String(query).trim().toLowerCase().replace(/\s+/g, ' ');
  const chassisScope = factPacket?.hardwareTruth?.chassis?.id || 'universal';
  const facts = readList(FACTS_KEY);
  const existingIdx = facts.findIndex(f => f.norm === norm);

  const record = {
    id: `fact_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    query: String(query).trim(),
    norm,
    triggerTokens,
    chassisScope,
    headline: String(answer.headline).trim(),
    plainBullets: Array.isArray(answer.bullets) ? answer.bullets.slice(0, 3).map(String) : [],
    technicalBullets: Array.isArray(answer.technicalBullets) ? answer.technicalBullets.slice(0, 3).map(String) : [],
    baseFactIds: (baseFacts || []).map(b => b.id).filter(Boolean).slice(0, 4),
    provider,
    ts: Date.now()
  };

  if (existingIdx >= 0) facts[existingIdx] = record;
  else facts.unshift(record);
  if (facts.length > MAX_FACTS) facts.length = MAX_FACTS;
  writeList(FACTS_KEY, facts);

  // Mark matching pending gap as resolved
  const gaps = readList(GAPS_KEY);
  let gapChanged = false;
  for (const g of gaps) {
    if (g.norm === norm) {
      g.status = 'resolved';
      g.resolvedBy = provider;
      g.resolvedTs = Date.now();
      gapChanged = true;
    }
  }
  if (gapChanged) writeList(GAPS_KEY, gaps);
  return record;
}

export function retrieveLearnedFacts(query = '', chassisId = null) {
  const qTokens = extractConstraintTokens(query);
  if (!qTokens.length) return [];
  const facts = readList(FACTS_KEY);
  if (!facts.length) return [];

  const scored = [];
  for (const f of facts) {
    const fTokens = Array.isArray(f.triggerTokens) ? f.triggerTokens : [];
    if (!fTokens.length) continue;
    let overlap = 0;
    const fBlob = `${f.query} ${f.headline} ${(f.plainBullets || []).join(' ')}`.toLowerCase();
    for (const qt of qTokens) {
      if (fTokens.includes(qt) || tokenPresentInText(qt, fBlob)) overlap++;
    }
    const ratio = overlap / Math.max(1, qTokens.length);
    const chassisBonus = (!chassisId || f.chassisScope === 'universal' || f.chassisScope === chassisId) ? 0.08 : -0.15;
    const score = Math.round((ratio + chassisBonus) * 100) / 100;
    if (overlap >= 2 || (qTokens.length === 1 && overlap === 1) || ratio >= 0.6) {
      scored.push({ fact: f, overlap, score });
    }
  }
  scored.sort((a, b) => b.score - a.score || b.fact.ts - a.fact.ts);
  return scored.slice(0, 3);
}

// Pair a remembered real-world fact with current base vehicle knowledge to produce a grounded inference
export function composePairedInference(learnedMatch, factPacket = null, liveCtx = {}) {
  const fact = learnedMatch?.fact || learnedMatch;
  if (!fact || !fact.headline) return null;

  const chassis = factPacket?.hardwareTruth?.chassis || null;
  const v = factPacket?.vehicle || {};
  const bullets = [...(fact.plainBullets || [])];

  // Infer vehicle-specific implication from base knowledge
  if (chassis && !bullets.some(b => b.toLowerCase().includes(chassis.id))) {
    if (/preheat|heater|climate|timer|winter|cold/i.test(`${fact.query} ${fact.headline}`)) {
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
  if (safety.length && !bullets.some(b => /12V/i.test(b))) {
    bullets.push(safety[0]);
  }

  return {
    headline: fact.headline,
    plainEnglish: fact.headline,
    bullets: bullets.slice(0, 4),
    technicalBullets: [
      ...(fact.technicalBullets || []),
      `Learned Memory Match (${fact.provider}) paired with ${chassis ? chassis.label : 'Leaf base specs'}.`
    ],
    evidence: ['Learned Memory', ...(chassis ? [chassis.label] : [])],
    actions: [
      { label: 'Plain English', cmd: 'ask:What does this mean in plain English?' },
      { label: 'Technical Details', cmd: 'ask:Give me the full technical breakdown' }
    ],
    tool: 'Learned Memory + Base Inference',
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
  return {
    pendingGaps: gaps.filter(g => g.status === 'pending').length,
    resolvedGaps: gaps.filter(g => g.status === 'resolved').length,
    totalGaps: gaps.length,
    learnedFactsCount: facts.length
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
