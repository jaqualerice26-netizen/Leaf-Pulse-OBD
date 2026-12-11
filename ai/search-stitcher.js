// LeafPulse v20.0 — Google-Style Multi-Document Passage Ranking & Evidence Stitcher (ai/search-stitcher.js)
// Searches BOTH the 434-card Vector Vault AND the Multi-MB Pure-Text Encyclopedia without dumping whole cards.
// Pipeline:
//   1. Compound Question Decomposition + Domain Query Expansion & Bigram Extraction
//   2. Sub-Card Atomic Passage Decomposition (splits gist, facts[], actions[] into ranked passages)
//   3. Passage Scoring (IDF-like term coverage + phrase proximity + quantitative density + RRF authority)
//   4. MMR Cross-Document Deduplication (suppresses overlapping facts across multiple cards/manuals)
//   5. Coaching-Depth-Aware Evidence Stitching (crisp fused summary + multi-source evidence bullets)

import { searchPureTextCorpus, isPureTextCorpusReady, stemCorpusToken } from './corpus-engine.js';

const SEARCH_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'of', 'in', 'on', 'at', 'to', 'for', 'from', 'with',
  'by', 'about', 'as', 'into', 'how', 'many', 'much', 'what', 'which', 'who', 'when', 'where', 'why',
  'can', 'could', 'would', 'should', 'will', 'do', 'does', 'did', 'is', 'are', 'was', 'were', 'be',
  'been', 'have', 'has', 'had', 'i', 'me', 'my', 'you', 'your', 'we', 'our', 'it', 'its', 'this',
  'that', 'these', 'those', 'just', 'very', 'really', 'please', 'tell', 'explain', 'know', 'think',
  'nissan', 'leaf', 'leafs', 'car', 'ev', 'vehicle',
  'take', 'takes', 'taking', 'lot', 'lots', 'big', 'come', 'comes', 'doing', 'right', 'now',
  'suck', 'sucks', 'sucking', 'trash', 'garbage', 'awful', 'terrible', 'bad', 'good', 'stuff', 'thing',
  'need', 'want', 'make', 'get', 'got', 'like'
]);

const DOMAIN_EXPANSIONS = {
  gom: ['range', 'guess', 'miles', 'estimate'],
  turtle: ['power', 'limit', '3.05', 'sag', 'lbw'],
  rapidgate: ['chademo', 'thermal', 'throttle', 'hot', '115'],
  lbc: ['bms', 'battery', 'controller', 'soh'],
  bms: ['lbc', 'battery', 'reset', 'tamper'],
  obc: ['charger', 'pdm', 'charging', 'j1772'],
  pdm: ['charger', 'obc', 'dcdc', 'inverter'],
  hx: ['conductance', 'resistance', 'sag', 'impedance'],
  bars: ['capacity', 'soh', 'degradation'],
  ptc: ['heater', 'winter', 'cabin', 'heat', 'b2775'],
  heater: ['ptc', 'heat', 'warm', 'lukewarm', 'coolant', 'fuse', 'b2775', 'eco', 'kw'],
  heating: ['ptc', 'heater', 'warm', 'heat', 'kw'],
  lukewarm: ['heater', 'ptc', 'coolant', 'eco', 'blend'],
  energy: ['kw', 'kwh', 'power', 'draw', 'watts', 'range'],
  regen: ['braking', 'cold', 'bubbles', 'eco', 'epedal'],
  shunt: ['balance', 'imbalance', 'spread', 'cell'],
  '12v': ['auxiliary', '51r', 'brownout', 'u1000', 'c1109', 'agm'],
  chademo: ['dcfc', 'fast', 'rapidgate', 'charging', 'ccs'],
  ccs: ['adapter', 'chademo', 'a2z', 'electway', 'plc'],
  nacs: ['tesla', 'supercharger', 'adapter', 'ccs'],
  lug: ['wheel', 'torque', '83', '114.3'],
  spare: ['tire', 'inflator', 'sealant', 'compressor', 'donut', 'altima', 'jack', 'tools', 'cubby'],
  tools: ['jack', 'lug', 'wrench', 'inflator', 'sealant', 'compressor', 'tow', 'hook', 'spare', 'cubby'],
  msd: ['disconnect', 'service', 'plug', 'orange', 'hvil'],
  isolation: ['p312f', 'p0aa6', 'ground', 'leakage'],
  v2h: ['v2l', 'bidirectional', 'outage', 'blackout', 'backup'],
  nema: ['14-50', 'outlet', 'hubbell', 'bryant', 'evse'],
  poe: ['oil', 'pag', 'compressor', 'nd-11', 'isolation'],
  click: ['clack', 'axle', 'hub', 'spline', 'molykote', 'ntb12'],
  gearbox: ['reduction', 'atf', 'matic', 'fluid'],
  fob: ['key', 'cr2025', 'cr2032', 'fcc'],
  tpms: ['tire', 'pressure', 'sensor', '315'],
  window: ['auto-up', 'reset', 'pinch'],
  strut: ['rust', 'cap', '54330', 'mount']
};

function tokenizeClean(text = '') {
  return (String(text || '').toLowerCase().match(/[a-z0-9]+(?:[.-][a-z0-9]+)?/g) || [])
    .flatMap(t => (t.includes('-') && t.length >= 4 ? [t, ...t.split('-').filter(p => p.length >= 2)] : [t]))
    .filter(t => t.length >= 2 && !SEARCH_STOPWORDS.has(t));
}

export function splitCompoundQuery(query = '') {
  const clean = String(query || '').trim();
  if (clean.length < 18) return [];
  let parts = clean
    .split(/\s+(?:and also|and then|plus|as well as)\s+|\s*[,;?!]\s+(?:and\s+)?|\s+and\s+/i)
    .map(p => p.trim())
    .filter(Boolean);
  // Also split natural run-on dual questions lacking punctuation (e.g. "Where are my tire changing tools does my car come with a spare")
  if (parts.length < 2) {
    parts = clean
      .split(/\s+(?=(?:does\s+(?:my|the|a|it)|do\s+(?:leafs|they|nissan)|is\s+(?:there|my|it)|are\s+there|can\s+(?:i|you)|where\s+(?:is|are)|what\s+(?:is|are)|how\s+(?:do|long|much))\b)/i)
      .map(p => p.trim())
      .filter(Boolean);
  }
  if (parts.length < 2) return [];
  const validParts = parts.filter(p => tokenizeClean(p).length >= 2);
  return validParts.length >= 2 ? validParts.slice(0, 3) : [];
}

export function expandSearchTerms(query = '') {
  const base = tokenizeClean(query);
  const expanded = new Set(base);
  for (const t of base) {
    const syns = DOMAIN_EXPANSIONS[t] || DOMAIN_EXPANSIONS[stemCorpusToken(t)];
    if (syns) {
      for (const s of syns) expanded.add(s);
    }
  }
  const bigrams = [];
  for (let i = 0; i < base.length - 1; i++) {
    bigrams.push(`${base[i]} ${base[i + 1]}`);
  }
  return {
    baseTerms: [...new Set(base)],
    expandedTerms: [...expanded],
    bigrams
  };
}

function splitIntoAtomicSentences(text = '') {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+(?=[A-Z0-9(~])/)
    .map(s => s.trim())
    .filter(s => s.length >= 18);
}

function tokenJaccard(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter++;
  }
  return inter / (setA.size + setB.size - inter);
}

function inferQueryNeed(ql = '') {
  if (/\b(how do i|how to|fix|solve|prevent|avoid|should i|what to do|improve|extend|save|tip|tips|reset|replace|change|bleed|jack|lift)\b/.test(ql)) {
    return 'action';
  }
  if (/\b(why|cause|happen|how does|work|difference|vs|versus|compare)\b/.test(ql)) {
    return 'mechanism';
  }
  if (/\b(how much|how many|how long|what voltage|what temp|spec|specs|torque|capacity|size|kwh|kw|mv|ah|psi|ft-lb|nm)\b/.test(ql)) {
    return 'metric';
  }
  return 'general';
}

function scoreAtomicPassage(passage, { ql = '', baseTerms, expandedTerms, bigrams, queryNeed, parentAuthority, rrfAuthority = 0, coachingMode = 'coach' }) {
  const lower = passage.text.toLowerCase();
  const titleLower = String(passage.cardTitle || '').toLowerCase();
  const pTokens = tokenizeClean(lower);
  const pSet = new Set(pTokens);
  const pStemSet = new Set(pTokens.map(stemCorpusToken));
  const titleTokens = tokenizeClean(titleLower);
  const titleStemSet = new Set(titleTokens.map(stemCorpusToken));
  if (!pSet.size) return { score: 0, tokenSet: pSet, directHits: 0, directCoverage: 0 };

  let directHits = 0;
  let titleHits = 0;
  for (const bt of baseTerms) {
    const btStem = stemCorpusToken(bt);
    const bodyMatch = pSet.has(bt)
      || pStemSet.has(btStem)
      || lower.includes(bt)
      || (bt.length >= 5 && pTokens.some(pt => pt.startsWith(bt.slice(0, 5))));
    if (bodyMatch) {
      directHits++;
    } else if (titleStemSet.has(btStem) || titleLower.includes(bt)) {
      titleHits++;
    }
  }
  let expandedHits = 0;
  for (const et of expandedTerms) {
    const etStem = stemCorpusToken(et);
    if (pSet.has(et) || pStemSet.has(etStem) || lower.includes(et)) expandedHits++;
  }

  let bigramHits = 0;
  for (const bg of bigrams) {
    if (lower.includes(bg) || titleLower.includes(bg)) bigramHits++;
  }

  const effectiveHits = directHits + titleHits * 0.45;
  const coverage = baseTerms.length > 0 ? Math.min(1, effectiveHits / baseTerms.length) : 0;
  const directCoverage = baseTerms.length > 0 ? (directHits / baseTerms.length) : 0;
  const expandedCov = expandedTerms.length > 0 ? (expandedHits / expandedTerms.length) : 0;
  const bigramBoost = bigrams.length > 0 ? Math.min(0.22, (bigramHits / bigrams.length) * 0.25) : 0;

  // Quantitative density (concrete numbers, voltages, percentages, temperatures, torques, model years)
  const quantMatches = (passage.text.match(/\b\d+(?:\.\d+)?(?:\s*(?:%|v|mv|kw|kwh|w|a|ah|mph|mi|°f|°c|deg|min|hr|hrs|years?|yr|bars?|psi|mω|ft-lbs?|nm|mm|qt|l|ohm|mohm))?\b/gi) || []).length;
  const quantBoost = Math.min(0.14, quantMatches * (coachingMode === 'master' ? 0.045 : 0.035));

  // Role alignment with query intent & coaching depth
  let roleBoost = 0;
  if (queryNeed === 'action' && passage.role === 'action') roleBoost = 0.16;
  else if (queryNeed === 'mechanism' && (passage.role === 'gist' || passage.role === 'fact')) roleBoost = 0.10;
  else if (queryNeed === 'metric' && quantMatches >= 2) roleBoost = 0.12;
  else if (passage.role === 'gist') roleBoost = 0.06;

  if (coachingMode === 'quick' && passage.role === 'action') roleBoost += 0.04;
  if (coachingMode === 'master' && quantMatches >= 2) roleBoost += 0.04;

  // Prefer crisp, information-dense passages over overly verbose boilerplate
  const lenPenalty = passage.text.length > (coachingMode === 'master' ? 280 : 240) ? -0.06 : 0;

  // Semantic polarity alignment: keep "energy draw / uses power" queries off broken "0.0 kW / ice-cold" repair guides
  let intentDelta = 0;
  const asksEnergyDraw = /\b(energy|power|draw|drain|kwh|watts|range)\b/.test(ql) && !/\b(cold|ice|lukewarm|no heat|broken|suck|weak|dead|fuse|blown|0\.0)\b/.test(ql);
  if (asksEnergyDraw) {
    if (/\b(0\.0\s*kw|ice-cold|blown\s*\d+a|b2775|dead\s+ptc|fuse|no cabin heat|cold air|coolant pump buzz)\b/.test(lower)) intentDelta -= 0.58;
    if (/\b(consume|consumes|pull|pulls|draw|draws|save|saving|saves|efficiency|energy|drain|1\.8|2\.0-4\.5|seat\s+heater|pre-?heat)\b/.test(lower)) intentDelta += 0.18;
  }

  let score =
    0.40 * coverage +
    0.15 * expandedCov +
    0.22 * Math.min(1, parentAuthority) +
    0.09 * Math.min(1, rrfAuthority) +
    bigramBoost +
    quantBoost +
    roleBoost +
    lenPenalty +
    intentDelta;

  // Anti-chimera precision penalty: passages with ZERO direct query-term match in body cannot dominate multi-term queries
  if (baseTerms.length >= 2 && directHits === 0) {
    score *= 0.58;
  }

  return {
    score: Math.max(0, Math.round(score * 1000) / 1000),
    tokenSet: pSet,
    directHits,
    directCoverage: Math.round(directCoverage * 1000) / 1000
  };
}

export function cleanPassageText(text = '') {
  let out = String(text || '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-*•]\s*/g, '')
    // If passage is a "Q: ...? A: ..." or "Question: ... -> Answer: ..." pair, drop the question and surface the factual answer!
    .replace(/^(?:Question:\s*["“][^"”]+["”]\s*(?:->|→)?\s*(?:Answer:\s*)?)/i, '')
    .replace(/^(?:Q:\s*[^?]+\?\s*(?:A:\s*)?)/i, '')
    .replace(/^A:\s*/i, '')
    .replace(/(?:^|\s)[-*•]?\s*Reference Tags:\s*[^.!?\n]+[.!?]?/gi, '')
    .replace(/^(?:Direct Companion Answer|Engineering Fact|Recommended Action|Complete Step-By-Step Instructions|Regional Field Strategy|Specification & Field Guidance|Cargo Space & Compact Spare Tire Fact|Quick Companion Fact|Symptom\/Scenario|Cost & Labor Estimate|Diagnostic Cross-Check & Resolution|LeafPulse Diagnostic & Fix Path|Crucial Diagnostic Check Before Replacing|Factory Tire Kit Location|Regional Ownership Note|Diagnostic Coaching|Range & Companion Notes|Reference Tags|Note|Tip|Fact|Action|Summary|Companion Verdict):\s*/i, '')
    .replace(/\s*-\s+(?:Recommended Action|Engineering Fact|Direct Companion Answer|Crucial Diagnostic Check Before Replacing|Reference Tags):\s*/gi, ' ')
    .replace(/\s+-\s+(?=[A-Z0-9])/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Strip stray leading Q: even without trailing '?'
  if (/^Q:\s+/i.test(out)) {
    out = out.replace(/^Q:\s+/i, '').trim();
  }
  return out;
}

function ensureSentenceEnd(text = '') {
  const t = cleanPassageText(text);
  if (!t) return '';
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

/**
 * Multi-Document Google-Style Passage Extraction & Evidence Stitcher (v20.0).
 * Fuses BOTH the 434-card Vector Vault AND the Multi-MB Pure-Text Leaf Encyclopedia
 * via Compound Sub-Query Fusion + RRF + MMR deduplication + strict Anti-Chimera Coherence Gating.
 */
export function stitchSearchEvidence(query = '', hits = [], { maxNuggets = 6, maxBullets = 3, chassis = null, dtcCodes = [], coachingMode = 'coach' } = {}) {
  const safeHits = Array.isArray(hits) ? hits : [];
  const resolvedBulletsCap = coachingMode === 'quick' ? Math.min(maxBullets, 2) : (coachingMode === 'master' ? Math.max(maxBullets, 4) : maxBullets);

  let corpusHits = isPureTextCorpusReady()
    ? searchPureTextCorpus(query, { topK: 8, chassis, dtcCodes, coachingMode })
    : [];

  // Compound question decomposition: retrieve dedicated passages for each sub-clause so multi-part questions answer both halves cleanly
  const subClauses = isPureTextCorpusReady() ? splitCompoundQuery(query) : [];
  if (subClauses.length >= 2) {
    const seenIds = new Set(corpusHits.map(c => c.id));
    for (const subQ of subClauses) {
      const subRes = searchPureTextCorpus(subQ, { topK: 4, chassis, dtcCodes, coachingMode });
      for (const sr of subRes) {
        if (!seenIds.has(sr.id)) {
          seenIds.add(sr.id);
          corpusHits.push({ ...sr, subClauseQuery: subQ });
        }
      }
    }
    corpusHits.sort((a, b) => b.score - a.score);
  }

  if (!safeHits.length && !corpusHits.length) {
    return {
      nuggets: [],
      stitchedHeadline: '',
      stitchedBullets: [],
      evidenceLines: [],
      contributingCardIds: [],
      contributingSources: [],
      subClauses,
      topPassageScore: 0,
      primaryDirectCoverage: 0,
      vaultCardCount: 0,
      corpusPassageCount: 0,
      chimeraBlocked: false
    };
  }

  const ql = String(query || '').toLowerCase().trim();
  const { baseTerms, expandedTerms, bigrams } = expandSearchTerms(ql);
  const queryNeed = inferQueryNeed(ql);

  const rawPassages = [];
  const K_RRF = 30;
  const maxRrfUnit = 1 / (K_RRF + 1);

  // 1) Decompose top 6 Vector Vault cards into atomic passages
  const topCards = safeHits.slice(0, 6);
  for (let rank = 0; rank < topCards.length; rank++) {
    const h = topCards[rank];
    const card = h?.card;
    if (!card) continue;
    const parentAuthority = Number(h.score || 0);
    const rrfAuthority = (1 / (K_RRF + rank + 1)) / maxRrfUnit;

    for (const s of splitIntoAtomicSentences(card.gist || '')) {
      rawPassages.push({
        cardId: card.id,
        cardTitle: card.title,
        category: card.category || 'Vault',
        sourceBadge: card.category || 'Vault',
        origin: 'vault',
        role: 'gist',
        rank,
        parentAuthority,
        rrfAuthority,
        text: cleanPassageText(s)
      });
    }
    for (const f of (card.facts || [])) {
      const cleaned = cleanPassageText(f);
      if (cleaned.length >= 16) {
        rawPassages.push({
          cardId: card.id,
          cardTitle: card.title,
          category: card.category || 'Vault',
          sourceBadge: card.category || 'Vault',
          origin: 'vault',
          role: 'fact',
          rank,
          parentAuthority,
          rrfAuthority,
          text: cleaned
        });
      }
    }
    for (const a of (card.actions || [])) {
      const cleaned = cleanPassageText(a);
      if (cleaned.length >= 16) {
        rawPassages.push({
          cardId: card.id,
          cardTitle: card.title,
          category: card.category || 'Vault',
          sourceBadge: card.category || 'Vault',
          origin: 'vault',
          role: 'action',
          rank,
          parentAuthority,
          rrfAuthority,
          text: cleaned
        });
      }
    }
  }

  // 2) Decompose top Pure-Text Encyclopedia passages (Owner Manuals, FSM, NHTSA Recalls, DTC Trees, DIY Articles)
  for (let rank = 0; rank < corpusHits.length; rank++) {
    const ch = corpusHits[rank];
    const sents = splitIntoAtomicSentences(cleanPassageText(ch.text || ''));
    const items = sents.length ? sents : [cleanPassageText(ch.text || '')];
    const rrfAuthority = (1 / (K_RRF + rank + 1)) / maxRrfUnit;
    for (const s of items) {
      const cleaned = cleanPassageText(s);
      if (cleaned.length < 18) continue;
      // Skip bare FAQ questions so they are never promoted to headlines or bullets
      if (/^(?:q:\s*)?(?:why|how|what|when|where|do|does|can|is|are|should|could)\b[^.]{4,140}\?$/i.test(cleaned)) {
        continue;
      }
      rawPassages.push({
        cardId: ch.id,
        cardTitle: ch.sectionTitle,
        category: ch.sourceBadge,
        sourceBadge: ch.sourceBadge,
        origin: 'corpus',
        role: /^(fix|check|verify|always|never|replace|remove|torque|unplug|test|press|drop|slow|stop|use|raise|disconnect|install|turn)\b/i.test(cleaned) ? 'action' : 'fact',
        rank,
        parentAuthority: Math.min(1, Number(ch.score || 0) * 1.04),
        rrfAuthority,
        text: cleaned
      });
    }
  }

  // Score every atomic passage independently
  const scored = rawPassages.map(p => {
    const res = scoreAtomicPassage(p, {
      ql,
      baseTerms,
      expandedTerms,
      bigrams,
      queryNeed,
      parentAuthority: p.parentAuthority,
      rrfAuthority: p.rrfAuthority,
      coachingMode
    });
    return { ...p, ...res };
  }).filter(p => p.score >= 0.16);

  scored.sort((a, b) => b.score - a.score);

  // MMR Cross-Document Deduplication (spreads evidence across distinct docs & source types)
  const selected = [];
  const perCardCount = new Map();
  const totalDocs = topCards.length + corpusHits.length;
  for (const cand of scored) {
    if (selected.length >= maxNuggets) break;
    const cardUsed = perCardCount.get(cand.cardId) || 0;
    const perCardCap = (cand.score >= 0.48 && cand.directHits >= 1) ? 3 : 2;
    if (cardUsed >= perCardCap && totalDocs > 1) continue;

    let redundant = false;
    for (const prev of selected) {
      const jac = tokenJaccard(cand.tokenSet, prev.tokenSet);
      if (jac >= 0.40 || prev.text.toLowerCase().includes(cand.text.toLowerCase()) || cand.text.toLowerCase().includes(prev.text.toLowerCase())) {
        redundant = true;
        break;
      }
    }
    if (redundant) continue;

    selected.push(cand);
    perCardCount.set(cand.cardId, cardUsed + 1);
  }

  if (!selected.length) {
    return {
      nuggets: [],
      stitchedHeadline: '',
      stitchedBullets: [],
      evidenceLines: [],
      contributingCardIds: [],
      contributingSources: [],
      subClauses,
      topPassageScore: 0,
      primaryDirectCoverage: 0,
      vaultCardCount: topCards.length,
      corpusPassageCount: corpusHits.length,
      chimeraBlocked: false
    };
  }

  // Anti-Chimera Coherence Gate:
  // Never promote a bare question sentence to primary headline; pick best declarative fact/gist first.
  const primary = selected.find(n => !/\?$/.test(n.text)) || selected[0];
  const minSecondaryScore = Math.max(0.42, primary.score * 0.74);
  const headlineCharCap = coachingMode === 'quick' ? 205 : (coachingMode === 'master' ? 270 : 240);
  const rawSecondaryCand = selected.find(n =>
    n.text !== primary.text &&
    n.cardId !== primary.cardId &&
    n.role !== 'action' &&
    !/\?$/.test(n.text) &&
    (primary.text.length + n.text.length) <= headlineCharCap
  );
  const secondary = rawSecondaryCand && rawSecondaryCand.score >= minSecondaryScore && (baseTerms.length === 0 || rawSecondaryCand.directHits >= 1)
    ? rawSecondaryCand
    : null;
  const chimeraBlocked = Boolean(rawSecondaryCand && !secondary);

  const stitchedHeadline = secondary
    ? `${ensureSentenceEnd(primary.text)} ${ensureSentenceEnd(secondary.text)}`
    : ensureSentenceEnd(primary.text);

  const usedInHeadline = new Set([primary.text, ...(secondary ? [secondary.text] : [])]);

  // Topic-drift filter on secondary bullets: require meaningful passage score AND direct query grounding
  // (prevents "When Turtle triggers, turn off climate heater..." or "$180 TPMS swap" hijacking heater/spare answers).
  const minBulletScore = Math.max(0.24, primary.score * 0.50);
  const remaining = selected.filter(n =>
    !usedInHeadline.has(n.text) &&
    n.score >= minBulletScore &&
    (baseTerms.length === 0 || n.directHits >= 1 || n.cardId === primary.cardId)
  );
  if (queryNeed === 'action' || coachingMode === 'quick') {
    remaining.sort((a, b) => (b.role === 'action' ? 1 : 0) - (a.role === 'action' ? 1 : 0) || b.score - a.score);
  }
  const stitchedBullets = remaining.slice(0, resolvedBulletsCap).map(n => ensureSentenceEnd(n.text));

  // Source-attributed evidence nuggets
  const evidenceLines = selected.slice(0, 6).map(n => {
    const tag = n.sourceBadge || (n.role === 'action' ? 'Action' : 'Fact');
    const clipped = n.text.length > 165 ? `${n.text.slice(0, 162).replace(/\s+\S*$/, '')}...` : n.text;
    return `- [${tag}] ${clipped}`;
  });

  return {
    nuggets: selected.map(n => ({
      cardId: n.cardId,
      cardTitle: n.cardTitle,
      sourceBadge: n.sourceBadge,
      origin: n.origin,
      role: n.role,
      score: n.score,
      directHits: n.directHits,
      directCoverage: n.directCoverage,
      text: ensureSentenceEnd(n.text)
    })),
    stitchedHeadline,
    stitchedBullets,
    evidenceLines,
    contributingCardIds: [...new Set(selected.map(n => n.cardId))],
    contributingSources: [...new Set(selected.map(n => n.sourceBadge).filter(Boolean))],
    subClauses,
    topPassageScore: selected[0].score,
    primaryDirectCoverage: selected[0].directCoverage || 0,
    vaultCardCount: topCards.length,
    corpusPassageCount: corpusHits.length,
    chimeraBlocked
  };
}
