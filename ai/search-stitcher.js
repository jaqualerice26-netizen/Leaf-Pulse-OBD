// LeafPulse v17.0 — Google-Style Multi-Document Passage Ranking & Evidence Stitcher (ai/search-stitcher.js)
// Treats the 434-card Knowledge Vault strictly as an indexed search corpus — NEVER dumps whole cards.
// Pipeline:
//   1. Domain Query Expansion & Bigram Extraction (Information Retrieval query understanding)
//   2. Sub-Card Atomic Passage Decomposition (splits gist, facts[], actions[] into ranked passages)
//   3. Passage Scoring (IDF-like term coverage + phrase proximity + quantitative density + RRF authority)
//   4. MMR Cross-Document Deduplication (suppresses overlapping facts across multiple cards)
//   5. Query-Focused Evidence Stitching (natural fused summary + compact Qwen evidence nuggets)

import { searchPureTextCorpus, isPureTextCorpusReady, stemCorpusToken } from './corpus-engine.js';

const SEARCH_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'of', 'in', 'on', 'at', 'to', 'for', 'from', 'with',
  'by', 'about', 'as', 'into', 'how', 'many', 'much', 'what', 'which', 'who', 'when', 'where', 'why',
  'can', 'could', 'would', 'should', 'will', 'do', 'does', 'did', 'is', 'are', 'was', 'were', 'be',
  'been', 'have', 'has', 'had', 'i', 'me', 'my', 'you', 'your', 'we', 'our', 'it', 'its', 'this',
  'that', 'these', 'those', 'just', 'very', 'really', 'please', 'tell', 'explain', 'know', 'think',
  'nissan', 'leaf', 'leafs', 'car', 'ev', 'vehicle'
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
  regen: ['braking', 'cold', 'bubbles', 'eco', 'epedal'],
  shunt: ['balance', 'imbalance', 'spread', 'cell'],
  '12v': ['auxiliary', '51r', 'brownout', 'u1000', 'c1109', 'agm'],
  chademo: ['dcfc', 'fast', 'rapidgate', 'charging', 'ccs'],
  ccs: ['adapter', 'chademo', 'a2z', 'electway', 'plc'],
  nacs: ['tesla', 'supercharger', 'adapter', 'ccs'],
  lug: ['wheel', 'torque', '83', '114.3'],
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

function scoreAtomicPassage(passage, { baseTerms, expandedTerms, bigrams, queryNeed, parentAuthority, rrfAuthority = 0 }) {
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
  const quantBoost = Math.min(0.14, quantMatches * 0.035);

  // Role alignment with query intent
  let roleBoost = 0;
  if (queryNeed === 'action' && passage.role === 'action') roleBoost = 0.16;
  else if (queryNeed === 'mechanism' && (passage.role === 'gist' || passage.role === 'fact')) roleBoost = 0.10;
  else if (queryNeed === 'metric' && quantMatches >= 2) roleBoost = 0.12;
  else if (passage.role === 'gist') roleBoost = 0.06;

  // Prefer crisp, information-dense passages over overly verbose boilerplate
  const lenPenalty = passage.text.length > 240 ? -0.06 : 0;

  let score =
    0.40 * coverage +
    0.15 * expandedCov +
    0.22 * Math.min(1, parentAuthority) +
    0.09 * Math.min(1, rrfAuthority) +
    bigramBoost +
    quantBoost +
    roleBoost +
    lenPenalty;

  // Anti-chimera precision penalty: passages with ZERO direct query-term matches in body cannot dominate multi-term queries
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

function cleanPassageText(text = '') {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:[-*•]\s*)+/, '')
    .replace(/^(?:note|tip|fact|action):\s*/i, '')
    .trim();
}

function ensureSentenceEnd(text = '') {
  const t = cleanPassageText(text);
  if (!t) return '';
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

/**
 * Multi-Document Google-Style Passage Extraction & Evidence Stitcher (v19.0).
 * Fuses BOTH the 434-card Vector Vault AND the Pure-Text Nissan Leaf Manual/Article Encyclopedia
 * via Reciprocal Rank Fusion (RRF) + MMR deduplication + strict Anti-Chimera Headline Coherence Gating.
 */
export function stitchSearchEvidence(query = '', hits = [], { maxNuggets = 6, maxBullets = 3, chassis = null, dtcCodes = [] } = {}) {
  const safeHits = Array.isArray(hits) ? hits : [];
  const corpusHits = isPureTextCorpusReady()
    ? searchPureTextCorpus(query, { topK: 8, chassis, dtcCodes })
    : [];

  if (!safeHits.length && !corpusHits.length) {
    return {
      nuggets: [],
      stitchedHeadline: '',
      stitchedBullets: [],
      compactQwenLines: [],
      contributingCardIds: [],
      contributingSources: [],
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
    const sents = splitIntoAtomicSentences(ch.text || '');
    const items = sents.length ? sents : [cleanPassageText(ch.text || '')];
    const rrfAuthority = (1 / (K_RRF + rank + 1)) / maxRrfUnit;
    for (const s of items) {
      const cleaned = cleanPassageText(s);
      if (cleaned.length < 18) continue;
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
      baseTerms,
      expandedTerms,
      bigrams,
      queryNeed,
      parentAuthority: p.parentAuthority,
      rrfAuthority: p.rrfAuthority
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
    if (cardUsed >= 2 && totalDocs > 1) continue;

    let redundant = false;
    for (const prev of selected) {
      const jac = tokenJaccard(cand.tokenSet, prev.tokenSet);
      if (jac >= 0.48 || prev.text.toLowerCase().includes(cand.text.toLowerCase()) || cand.text.toLowerCase().includes(prev.text.toLowerCase())) {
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
      compactQwenLines: [],
      contributingCardIds: [],
      contributingSources: [],
      topPassageScore: 0,
      primaryDirectCoverage: 0,
      vaultCardCount: topCards.length,
      corpusPassageCount: corpusHits.length,
      chimeraBlocked: false
    };
  }

  // Anti-Chimera Coherence Gate:
  // Only fuse a secondary sentence into stitchedHeadline if it is genuinely high-scoring AND
  // shares direct query relevance (never graft a weak/unrelated passage onto a precise fact!).
  const primary = selected[0];
  const minSecondaryScore = Math.max(0.42, primary.score * 0.74);
  const rawSecondaryCand = selected.find(n => n.cardId !== primary.cardId && n.role !== 'action' && (primary.text.length + n.text.length) <= 235);
  const secondary = rawSecondaryCand && rawSecondaryCand.score >= minSecondaryScore && (baseTerms.length === 0 || rawSecondaryCand.directHits >= 1)
    ? rawSecondaryCand
    : null;
  const chimeraBlocked = Boolean(rawSecondaryCand && !secondary);

  const stitchedHeadline = secondary
    ? `${ensureSentenceEnd(primary.text)} ${ensureSentenceEnd(secondary.text)}`
    : ensureSentenceEnd(primary.text);

  const usedInHeadline = new Set([primary.text, ...(secondary ? [secondary.text] : [])]);

  const remaining = selected.filter(n => !usedInHeadline.has(n.text));
  if (queryNeed === 'action') {
    remaining.sort((a, b) => (b.role === 'action' ? 1 : 0) - (a.role === 'action' ? 1 : 0) || b.score - a.score);
  }
  const stitchedBullets = remaining.slice(0, maxBullets).map(n => ensureSentenceEnd(n.text));

  // Ultra-compact source-attributed evidence lines for Qwen (keeps prefill tokens tight & fast!)
  const compactQwenLines = selected.slice(0, 6).map(n => {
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
    compactQwenLines,
    contributingCardIds: [...new Set(selected.map(n => n.cardId))],
    contributingSources: [...new Set(selected.map(n => n.sourceBadge).filter(Boolean))],
    topPassageScore: selected[0].score,
    primaryDirectCoverage: selected[0].directCoverage || 0,
    vaultCardCount: topCards.length,
    corpusPassageCount: corpusHits.length,
    chimeraBlocked
  };
}
