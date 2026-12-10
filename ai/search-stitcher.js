// LeafPulse v17.0 — Google-Style Multi-Document Passage Ranking & Evidence Stitcher (ai/search-stitcher.js)
// Treats the 434-card Knowledge Vault strictly as an indexed search corpus — NEVER dumps whole cards.
// Pipeline:
//   1. Domain Query Expansion & Bigram Extraction (Information Retrieval query understanding)
//   2. Sub-Card Atomic Passage Decomposition (splits gist, facts[], actions[] into ranked passages)
//   3. Passage Scoring (IDF-like term coverage + phrase proximity + quantitative density + RRF authority)
//   4. MMR Cross-Document Deduplication (suppresses overlapping facts across multiple cards)
//   5. Query-Focused Evidence Stitching (natural fused summary + compact Qwen evidence nuggets)

import { searchPureTextCorpus, isPureTextCorpusReady } from './corpus-engine.js';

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
  hx: ['conductance', 'resistance', 'sag', 'impedance'],
  bars: ['capacity', 'soh', 'degradation'],
  ptc: ['heater', 'winter', 'cabin', 'heat'],
  regen: ['braking', 'cold', 'bubbles', 'eco'],
  shunt: ['balance', 'imbalance', 'spread', 'cell'],
  '12v': ['auxiliary', '51r', 'brownout', 'u1000', 'agm'],
  chademo: ['dcfc', 'fast', 'rapidgate', 'charging']
};

function tokenizeClean(text = '') {
  return (String(text || '').toLowerCase().match(/[a-z0-9]+(?:\.[0-9]+)?/g) || [])
    .filter(t => t.length >= 2 && !SEARCH_STOPWORDS.has(t));
}

export function expandSearchTerms(query = '') {
  const base = tokenizeClean(query);
  const expanded = new Set(base);
  for (const t of base) {
    const syns = DOMAIN_EXPANSIONS[t];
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
  if (/\b(how do i|how to|fix|solve|prevent|avoid|should i|what to do|improve|extend|save|tip|tips)\b/.test(ql)) {
    return 'action';
  }
  if (/\b(why|cause|happen|how does|work|difference|vs|versus|compare)\b/.test(ql)) {
    return 'mechanism';
  }
  if (/\b(how much|how many|how long|what voltage|what temp|spec|specs|kwh|kw|mv|ah|psi)\b/.test(ql)) {
    return 'metric';
  }
  return 'general';
}

function scoreAtomicPassage(passage, { baseTerms, expandedTerms, bigrams, queryNeed, parentAuthority }) {
  const lower = passage.text.toLowerCase();
  const pTokens = tokenizeClean(lower);
  const pSet = new Set(pTokens);
  if (!pSet.size) return { score: 0, tokenSet: pSet, directHits: 0 };

  let directHits = 0;
  for (const bt of baseTerms) {
    if (pSet.has(bt) || lower.includes(bt) || (bt.length >= 5 && pTokens.some(pt => pt.startsWith(bt.slice(0, 5))))) {
      directHits++;
    }
  }
  let expandedHits = 0;
  for (const et of expandedTerms) {
    if (pSet.has(et) || lower.includes(et)) expandedHits++;
  }

  let bigramHits = 0;
  for (const bg of bigrams) {
    if (lower.includes(bg)) bigramHits++;
  }

  const coverage = baseTerms.length > 0 ? (directHits / baseTerms.length) : 0;
  const expandedCov = expandedTerms.length > 0 ? (expandedHits / expandedTerms.length) : 0;
  const bigramBoost = bigrams.length > 0 ? Math.min(0.22, (bigramHits / bigrams.length) * 0.25) : 0;

  // Quantitative density (concrete numbers, voltages, percentages, temperatures, model years)
  const quantMatches = (passage.text.match(/\b\d+(?:\.\d+)?(?:\s*(?:%|v|mv|kw|kwh|w|a|ah|mph|mi|°f|°c|min|hr|hrs|years?|yr|bars?|psi|mω))?\b/gi) || []).length;
  const quantBoost = Math.min(0.14, quantMatches * 0.035);

  // Role alignment with query intent
  let roleBoost = 0;
  if (queryNeed === 'action' && passage.role === 'action') roleBoost = 0.16;
  else if (queryNeed === 'mechanism' && (passage.role === 'gist' || passage.role === 'fact')) roleBoost = 0.10;
  else if (queryNeed === 'metric' && quantMatches >= 2) roleBoost = 0.12;
  else if (passage.role === 'gist') roleBoost = 0.06;

  // Prefer crisp, information-dense passages over overly verbose boilerplate
  const lenPenalty = passage.text.length > 230 ? -0.06 : 0;

  const score =
    0.42 * coverage +
    0.16 * expandedCov +
    0.26 * Math.min(1, parentAuthority) +
    bigramBoost +
    quantBoost +
    roleBoost +
    lenPenalty;

  return {
    score: Math.max(0, Math.round(score * 1000) / 1000),
    tokenSet: pSet,
    directHits
  };
}

function cleanPassageText(text = '') {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:note|tip|fact|action):\s*/i, '')
    .trim();
}

function ensureSentenceEnd(text = '') {
  const t = cleanPassageText(text);
  if (!t) return '';
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

/**
 * Multi-Document Google-Style Passage Extraction & Evidence Stitching (v18.0).
 * Fuses BOTH the 434-card Vector Vault AND the Pure-Text Nissan Leaf Manual/Article Encyclopedia.
 * Never returns a whole card verbatim; extracts, ranks, deduplicates, and weaves atomic facts.
 */
export function stitchSearchEvidence(query = '', hits = [], { maxNuggets = 6, maxBullets = 3, chassis = null, dtcCodes = [] } = {}) {
  const safeHits = Array.isArray(hits) ? hits : [];
  const corpusHits = isPureTextCorpusReady()
    ? searchPureTextCorpus(query, { topK: 6, chassis, dtcCodes })
    : [];

  if (!safeHits.length && !corpusHits.length) {
    return {
      nuggets: [],
      stitchedHeadline: '',
      stitchedBullets: [],
      compactQwenLines: [],
      contributingCardIds: [],
      contributingSources: [],
      topPassageScore: 0
    };
  }

  const ql = String(query || '').toLowerCase().trim();
  const { baseTerms, expandedTerms, bigrams } = expandSearchTerms(ql);
  const queryNeed = inferQueryNeed(ql);

  const rawPassages = [];

  // 1) Decompose top 6 Vector Vault cards into atomic passages
  const topCards = safeHits.slice(0, 6);
  for (let rank = 0; rank < topCards.length; rank++) {
    const h = topCards[rank];
    const card = h?.card;
    if (!card) continue;
    const parentAuthority = Number(h.score || 0);

    for (const s of splitIntoAtomicSentences(card.gist || '')) {
      rawPassages.push({
        cardId: card.id,
        cardTitle: card.title,
        category: card.category || 'Vault',
        sourceBadge: card.category || 'Vault',
        role: 'gist',
        rank,
        parentAuthority,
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
          role: 'fact',
          rank,
          parentAuthority,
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
          role: 'action',
          rank,
          parentAuthority,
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
    for (const s of items) {
      const cleaned = cleanPassageText(s);
      if (cleaned.length < 18) continue;
      rawPassages.push({
        cardId: ch.id,
        cardTitle: ch.sectionTitle,
        category: ch.sourceBadge,
        sourceBadge: ch.sourceBadge,
        role: /^(fix|check|verify|always|never|replace|remove|torque|unplug|test|press|drop|slow|stop|use)\b/i.test(cleaned) ? 'action' : 'fact',
        rank,
        parentAuthority: Math.min(1, Number(ch.score || 0) * 1.04),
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
      parentAuthority: p.parentAuthority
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
      topPassageScore: 0
    };
  }

  // Weave a natural Google-AI-Overview-style stitched headline from the top 1-2 distinct facts
  const primary = selected[0];
  const secondary = selected.find(n => n.cardId !== primary.cardId && n.role !== 'action' && (primary.text.length + n.text.length) <= 235);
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
      role: n.role,
      score: n.score,
      text: ensureSentenceEnd(n.text)
    })),
    stitchedHeadline,
    stitchedBullets,
    compactQwenLines,
    contributingCardIds: [...new Set(selected.map(n => n.cardId))],
    contributingSources: [...new Set(selected.map(n => n.sourceBadge).filter(Boolean))],
    topPassageScore: selected[0].score
  };
}
