// LeafPulse v10.2.0 — LeafMind Max Core: Hybrid Ranker (0.55 Cosine + 0.25 BM25 + 0.20 Telemetry Trigger) + MMR

import {
  normalizeVoiceQuery,
  getKnowledgeBundle,
  getPrecomputedKbVectors,
  embedText512
} from './embedder.js';
import {
  resolveActiveChassis,
  inferNodeFacets,
  getChassisCompatibility,
  getSubsystemCompatibility,
  detectQuerySubsystems,
  evaluateTelemetryState,
  scoreTelemetryConstraint
} from './cognitive-guardrails.js';

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'of', 'in', 'on', 'at', 'to', 'for', 'from', 'with',
  'by', 'about', 'as', 'into', 'how', 'many', 'much', 'what', 'which', 'who', 'when', 'where', 'why',
  'can', 'could', 'would', 'should', 'will', 'do', 'does', 'did', 'is', 'are', 'was', 'were', 'be',
  'been', 'have', 'has', 'had', 'i', 'me', 'my', 'you', 'your', 'we', 'our', 'it', 'its', 'this',
  'that', 'these', 'those', 'expect', 'get', 'got', 'give', 'tell', 'please', 'nissan', 'leaf', 'car', 'ev'
]);

const INV_127 = 1.0 / 127.0;
const INV_127_SQ = 1.0 / (127.0 * 127.0);

const bm25Cache = {
  bundleRef: null,
  docLens: new Int32Array(0),
  avgDocLen: 1,
  idf: new Map(),
  postings: new Map(), // token -> Array<[docIdx, tf]>
  prefix4: new Map(),  // 4-char prefix -> Array<token>
  rawScratch: new Float32Array(0),
  qvScaledScratch: new Float32Array(0)
};

export function extractQueryTokens(text) {
  const raw = normalizeVoiceQuery(text).match(/[a-z0-9]+/g) || [];
  const filtered = raw.filter(t => t.length >= 2 && !STOPWORDS.has(t));
  return filtered.length ? filtered : raw;
}

export function ensureBm25Index(bundle) {
  if (!bundle || !Array.isArray(bundle.cards)) return;
  if (bm25Cache.bundleRef === bundle) return;

  const cards = bundle.cards;
  const N = cards.length || 1;
  const df = new Map();
  const postings = new Map();
  const prefix4 = new Map();
  const docLens = new Int32Array(N);
  let totalLen = 0;

  for (let i = 0; i < N; i++) {
    const c = cards[i];
    if (!c._facets) {
      c._facets = inferNodeFacets(`${c.gist || ''} ${(c.facts || []).join(' ')}`, {
        title: c.title,
        appliesTo: c.appliesTo,
        role: 'curated_kb'
      });
    }
    if (c._headLower === undefined) {
      c._headLower = `${c.title || ''} ${c.gist || ''}`.toLowerCase();
    }
    const head = `${c.title} ${(c.keywords || []).join(' ')} ${c.title}`;
    const body = `${c.gist} ${(c.facts || []).join(' ')} ${(c.actions || []).join(' ')}`;
    const toks = (`${head} ${body}`).toLowerCase().match(/[a-z0-9]+/g) || [];
    const tf = new Map();
    for (let j = 0; j < toks.length; j++) {
      const tok = toks[j];
      if (tok.length < 2 || STOPWORDS.has(tok)) continue;
      tf.set(tok, (tf.get(tok) || 0) + 1);
    }
    for (const [tok, count] of tf.entries()) {
      df.set(tok, (df.get(tok) || 0) + 1);
      let plist = postings.get(tok);
      if (!plist) {
        plist = [];
        postings.set(tok, plist);
        if (tok.length >= 4) {
          const p4 = tok.slice(0, 4);
          let arr = prefix4.get(p4);
          if (!arr) { arr = []; prefix4.set(p4, arr); }
          arr.push(tok);
        }
      }
      plist.push([i, count]);
    }
    docLens[i] = toks.length;
    totalLen += toks.length;
  }

  const idf = new Map();
  for (const [tok, freq] of df.entries()) {
    idf.set(tok, Math.log(1 + (N - freq + 0.5) / (freq + 0.5)));
  }

  bm25Cache.bundleRef = bundle;
  bm25Cache.docLens = docLens;
  bm25Cache.avgDocLen = Math.max(1, totalLen / N);
  bm25Cache.idf = idf;
  bm25Cache.postings = postings;
  bm25Cache.prefix4 = prefix4;
  if (bm25Cache.rawScratch.length < N) {
    bm25Cache.rawScratch = new Float32Array(N);
  }
}

function computeBm25Scores(qTokens, cardCount) {
  let raw = bm25Cache.rawScratch;
  if (raw.length < cardCount) {
    raw = bm25Cache.rawScratch = new Float32Array(cardCount);
  } else {
    raw.fill(0, 0, cardCount);
  }
  if (!qTokens.length) return raw;
  const k1 = 1.4;
  const b = 0.72;
  const avgLen = bm25Cache.avgDocLen;
  const docLens = bm25Cache.docLens;
  const k1OneMinusB = k1 * (1 - b);
  const k1BOverAvg = (k1 * b) / avgLen;
  const k1Plus1 = k1 + 1;

  for (let q = 0; q < qTokens.length; q++) {
    const qt = qTokens[q];
    const exactList = bm25Cache.postings.get(qt);
    if (exactList) {
      const idf = bm25Cache.idf.get(qt) ?? 2.2;
      for (let p = 0; p < exactList.length; p++) {
        const docIdx = exactList[p][0];
        const tf = exactList[p][1];
        raw[docIdx] += idf * ((tf * k1Plus1) / (tf + k1OneMinusB + k1BOverAvg * docLens[docIdx]));
      }
    } else if (qt.length >= 5) {
      const candidates = bm25Cache.prefix4.get(qt.slice(0, 4));
      if (candidates) {
        for (let c = 0; c < candidates.length; c++) {
          const candTok = candidates[c];
          if ((candTok.length >= 5) && (candTok.startsWith(qt) || qt.startsWith(candTok))) {
            const plist = bm25Cache.postings.get(candTok);
            const idf = (bm25Cache.idf.get(candTok) ?? 2.0) * 0.45;
            for (let p = 0; p < plist.length; p++) {
              const docIdx = plist[p][0];
              const tf = plist[p][1];
              raw[docIdx] += idf * ((tf * k1Plus1) / (tf + k1OneMinusB + k1BOverAvg * docLens[docIdx]));
            }
          }
        }
      }
    }
  }

  let maxScore = 0;
  for (let i = 0; i < cardCount; i++) {
    if (raw[i] > maxScore) maxScore = raw[i];
  }
  const denom = Math.max(maxScore, qTokens.length * 3.0);
  if (denom > 0 && maxScore > 0) {
    const inv = 1.0 / denom;
    for (let i = 0; i < cardCount; i++) raw[i] *= inv;
  }
  return raw;
}

export function computeTelemetryTriggerBoost(card, liveCtx = {}, tState = null) {
  const snap = liveCtx.snap || null;
  const dtcs = liveCtx.activeDtcs || [];
  const frameLen = liveCtx.lastFrameLen || snap?.rawLen || null;
  const activePackId = snap?.spec?.id || liveCtx.packId || null;
  const ambF = tState?.tempF ?? liveCtx.ambientF ?? snap?.avgF ?? null;
  const soh = tState?.soh ?? snap?.soh ?? null;
  const spread = Math.max(snap?.spread || 0, liveCtx.vehicleStats?.peakSpread || 0);

  if (!snap && !dtcs.length && ambF === null) return 0;

  let boost = 0;
  const trig = card.triggers && typeof card.triggers === 'object' && !Array.isArray(card.triggers)
    ? card.triggers
    : null;

  if (activePackId && Array.isArray(card.appliesTo)) {
    if (card.appliesTo.includes(activePackId)) boost += 0.25;
    else if (!card.appliesTo.includes('all')) boost -= 0.15;
  }
  if (trig) {
    if (trig.frameLen && frameLen && trig.frameLen === frameLen) boost += 0.30;
    if (trig.maxAmbientF !== null && trig.maxAmbientF !== undefined && ambF !== null && ambF <= trig.maxAmbientF) {
      boost += 0.45;
    }
    if (trig.minAmbientF !== null && trig.minAmbientF !== undefined && ambF !== null && ambF >= trig.minAmbientF) {
      boost += 0.45;
    }
    if (trig.maxSoh !== null && trig.maxSoh !== undefined && soh !== null && soh <= trig.maxSoh) {
      boost += 0.35;
    }
    if (trig.minSpreadMv !== null && trig.minSpreadMv !== undefined && spread >= trig.minSpreadMv) {
      boost += 0.45;
    }
    if (Array.isArray(trig.dtcPrefixes) && trig.dtcPrefixes.length > 0 && dtcs.length > 0) {
      let matched = false;
      for (let i = 0; i < dtcs.length && !matched; i++) {
        const ac = String(dtcs[i].code || '').toUpperCase();
        for (let j = 0; j < trig.dtcPrefixes.length; j++) {
          if (ac.startsWith(trig.dtcPrefixes[j])) { matched = true; break; }
        }
      }
      if (matched) boost += 0.85;
    }
  }

  return Math.max(0, Math.min(1, boost));
}

function cardPairCosine(i, j, kbVecs, dim) {
  if (!kbVecs) return 0;
  const b1 = i * dim;
  const b2 = j * dim;
  if (b1 + dim > kbVecs.length || b2 + dim > kbVecs.length) return 0;
  let dot = 0;
  for (let d = 0; d < dim; d++) {
    dot += kbVecs[b1 + d] * kbVecs[b2 + d];
  }
  return dot * INV_127_SQ;
}

export function hybridRetrieve(query, liveCtx = {}, { topK = 4, lambda = 0.78, queryVec = null, slots = {} } = {}) {
  const bundle = getKnowledgeBundle();
  if (!bundle || !Array.isArray(bundle.cards) || !bundle.cards.length) return [];

  const cards = bundle.cards;
  ensureBm25Index(bundle);

  const rawTokens = extractQueryTokens(query);
  const qlLower = String(query || '').toLowerCase();
  const bm25Scores = computeBm25Scores(rawTokens, cards.length);
  const qv = queryVec || embedText512(query);
  const { kbVecs, dim } = getPrecomputedKbVectors();
  const hasVec = Boolean(qv && kbVecs && qv.length === dim && kbVecs.length >= cards.length * dim);
  const hasLive = Boolean(liveCtx.snap || (liveCtx.activeDtcs && liveCtx.activeDtcs.length > 0));

  let qvScaled = null;
  if (hasVec) {
    if (bm25Cache.qvScaledScratch.length < dim) {
      bm25Cache.qvScaledScratch = new Float32Array(dim);
    }
    qvScaled = bm25Cache.qvScaledScratch;
    for (let d = 0; d < dim; d++) qvScaled[d] = qv[d] * INV_127;
  }

  const activeChassis = resolveActiveChassis(liveCtx, slots);
  const tState = evaluateTelemetryState(liveCtx, slots, query);
  const qSubs = detectQuerySubsystems(qlLower);
  const isCrossGenCompare = /\b(compare|difference|vs|versus|swap|upgrade|other year|all models)\b/i.test(query);

  // Extract adjacent query bigrams for Google-style phrase proximity boosting
  const qBigrams = [];
  for (let i = 0; i < rawTokens.length - 1; i++) {
    qBigrams.push(`${rawTokens[i]} ${rawTokens[i + 1]}`);
  }

  const candidates = [];
  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    const facets = card._facets || (card._facets = inferNodeFacets(`${card.gist || ''} ${(card.facts || []).join(' ')}`, {
      title: card.title,
      appliesTo: card.appliesTo,
      role: 'curated_kb'
    }));

    if (activeChassis && !isCrossGenCompare) {
      if (getChassisCompatibility(facets.chassis, activeChassis) === 0) continue;
    }

    if (hasLive || tState.tempF !== null) {
      const telAdj = scoreTelemetryConstraint(facets, tState);
      if (telAdj <= -0.50) continue; // Suppress state-contradictory cards (e.g. cell imbalance when spread < 30 mV)
    }

    let subScale = 1.0;
    if (qSubs.length > 0 && facets.subsystem !== 'general') {
      let maxAdj = 0;
      for (let s = 0; s < qSubs.length; s++) {
        const adj = getSubsystemCompatibility(qSubs[s], facets.subsystem);
        if (adj > maxAdj) maxAdj = adj;
      }
      subScale = maxAdj < 0.25 ? 0.35 : (0.72 + 0.28 * maxAdj);
    }

    let cos = 0;
    if (hasVec) {
      const base = i * dim;
      for (let d = 0; d < dim; d++) {
        cos += qvScaled[d] * kbVecs[base + d];
      }
    }
    const bm25 = bm25Scores[i];
    const trig = (hasLive || tState.tempF !== null) ? computeTelemetryTriggerBoost(card, liveCtx, tState) : 0;

    // Phrase proximity signal (Google bigram proximity boost on title + gist)
    let phraseBoost = 0;
    if (qBigrams.length > 0 && bm25 > 0.05) {
      const headLower = card._headLower ?? (card._headLower = `${card.title || ''} ${card.gist || ''}`.toLowerCase());
      for (let b = 0; b < qBigrams.length; b++) {
        if (headLower.includes(qBigrams[b])) phraseBoost += 0.04;
      }
      if (phraseBoost > 0.08) phraseBoost = 0.08;
    }

    let baseScore;
    if (hasVec && hasLive) {
      baseScore = 0.55 * Math.max(0, cos) + 0.25 * bm25 + 0.20 * trig;
    } else if (hasVec) {
      // Pure query mode without connected telemetry: redistribute 0.20 trigger weight proportionally
      baseScore = (0.55 / 0.80) * Math.max(0, cos) + (0.25 / 0.80) * bm25 + (tState.tempF !== null ? 0.12 * trig : 0);
    } else if (hasLive) {
      baseScore = 0.72 * bm25 + 0.28 * trig;
    } else {
      baseScore = bm25;
    }
    baseScore = (baseScore + phraseBoost) * subScale;

    candidates.push({
      idx: i,
      card,
      score: baseScore,
      cosine: Math.round(cos * 1000) / 1000,
      bm25: Math.round(bm25 * 1000) / 1000,
      triggerBoost: Math.round(trig * 1000) / 1000,
      _denseRank: 0,
      _sparseRank: 0
    });
  }

  // Reciprocal Rank Fusion (RRF, k = 60) bonus across dense & sparse rankings (Google hybrid search science)
  if (hasVec && candidates.length > 1) {
    const kRrf = 60;
    candidates.sort((a, b) => b.cosine - a.cosine);
    for (let r = 0; r < candidates.length; r++) candidates[r]._denseRank = r + 1;
    candidates.sort((a, b) => b.bm25 - a.bm25);
    for (let r = 0; r < candidates.length; r++) candidates[r]._sparseRank = r + 1;

    const maxRrf = (1 / (kRrf + 1)) * 2;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const rrf = (c.cosine > 0.15 ? 1 / (kRrf + c._denseRank) : 0) +
                  (c.bm25 > 0.05 ? 1 / (kRrf + c._sparseRank) : 0);
      const rrfNorm = rrf / maxRrf;
      c.rrf = Math.round(rrfNorm * 1000) / 1000;
      // Blend 85% calibrated score + 15% RRF consensus rank to reward multi-signal agreement
      c.score = c.score * 0.85 + rrfNorm * 0.15 * Math.max(0.25, c.score + 0.15);
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const minThreshold = hasVec ? 0.14 : 0.06;
  const maxPool = Math.min(24, candidates.length);
  const pool = [];
  for (let i = 0; i < maxPool; i++) {
    if (candidates[i].score > minThreshold) pool.push(candidates[i]);
  }
  if (!pool.length) return [];

  // Maximal Marginal Relevance (MMR, lambda = 0.78) diversification
  const selected = [];
  const used = new Set();
  while (selected.length < topK && selected.length < pool.length) {
    let bestItem = null;
    let bestMmr = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const cand = pool[i];
      if (used.has(cand.idx)) continue;
      let maxSimToSelected = 0;
      if (selected.length > 0 && hasVec) {
        for (let s = 0; s < selected.length; s++) {
          const sim = cardPairCosine(cand.idx, selected[s].idx, kbVecs, dim);
          if (sim > maxSimToSelected) maxSimToSelected = sim;
        }
      }
      const redun = Math.max(0, (maxSimToSelected - 0.45) / 0.55);
      const mmrScore = cand.score * (1.0 - (1.0 - lambda) * redun);
      if (mmrScore > bestMmr) {
        bestMmr = mmrScore;
        bestItem = cand;
      }
    }
    if (!bestItem) break;
    used.add(bestItem.idx);
    selected.push(bestItem);
  }

  return selected;
}
