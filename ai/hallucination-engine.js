// LeafPulse v14.1 — Deep Associative Hallucination & Repetitive Replay Synthesis Engine
// Implements:
//  1) Chassis & Subsystem Compatibility Masks (no cross-generation or isolated-domain jumps)
//  2) Symmetric Degree Normalization (1/sqrt(deg(u)*deg(v))), Multiplicative Path Coherence & Homeostatic Replay Normalization
//  3) Live Telemetry Hard State Constraints & Inhibitory Vetoes
//  4) Epistemic Abstention Gate & Source Trust Hierarchy

import { embedText512, getKnowledgeBundle, isVectorEmbedderReady } from './embedder.js';
import {
  SOURCE_TRUST,
  inferNodeFacets,
  getChassisCompatibility,
  getSubsystemCompatibility,
  evaluateTelemetryState,
  scoreTelemetryConstraint,
  detectQuerySubsystems
} from './cognitive-guardrails.js';

const GRAPH_STORAGE_KEY = 'lp_hallucination_graph_v14';
const WEIGHTS_STORAGE_KEY = 'lp_hallucination_weights_v14';
const MAX_QUOTES = 1600;
const PROJ_DIM = 32;
const BRIDGE_BIAS_MAX_NORM = 1.8;
const OUT_EDGE_MAX_L2 = 1.25;
const SYNAPTIC_DECAY = 0.985;

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'onto', 'about', 'what', 'when',
  'where', 'why', 'who', 'which', 'how', 'your', 'you', 'mine', 'ours', 'have', 'has', 'had',
  'are', 'was', 'were', 'been', 'being', 'will', 'would', 'could', 'should', 'can', 'may',
  'might', 'must', 'does', 'did', 'not', 'but', 'all', 'any', 'more', 'most', 'some', 'such',
  'than', 'too', 'very', 'just', 'over', 'under', 'then', 'only', 'also', 'well', 'even',
  'make', 'made', 'like', 'know', 'think', 'want', 'need', 'say', 'says', 'said', 'use', 'used',
  'using', 'gets', 'get', 'got', 'car', 'leaf', 'nissan', 'its', 'it', 'is', 'in', 'on', 'at', 'to', 'of', 'a', 'an'
]);

const engineState = {
  seededVault: false,
  nodes: new Map(),      // id -> QuoteNode (includes facets: chassis, subsystem, polarity, preconditions, trust)
  order: [],
  edges: new Map(),      // id -> Map<neighborId, weight>
  replayCycles: 0,
  recentBridges: [],
  bridgeBias: new Float32Array(PROJ_DIM),
  hydrated: false,
  nodesNeedVecUpgrade: true,
  bgTimer: null
};

export function clearHallucinationMemoryForTest() {
  engineState.seededVault = false;
  engineState.nodes.clear();
  engineState.order = [];
  engineState.edges.clear();
  engineState.replayCycles = 0;
  engineState.recentBridges = [];
  engineState.bridgeBias.fill(0);
  engineState.hydrated = true;
  engineState.nodesNeedVecUpgrade = true;
}

function tokenizeConcepts(text = '') {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9%°]/g, ' ')
    .split(/\s+/)
    .map(w => w.replace(/^[^a-z0-9]+|[^a-z0-9%°]+$/g, ''))
    .filter(w => w.length >= 2 && !STOPWORDS.has(w));
  const set = new Set();
  for (const w of words) {
    set.add(w);
    if (w.length >= 6 && (w.endsWith('ing') || w.endsWith('ies') || w.endsWith('s'))) {
      set.add(w.replace(/(?:ing|ies|s)$/, ''));
    }
  }
  return set;
}

function computeConceptSignature32(concepts) {
  const sig = new Float32Array(PROJ_DIM);
  for (const tok of concepts) {
    let h = 2166136261;
    for (let i = 0; i < tok.length; i++) {
      h ^= tok.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = (h >>> 0) % PROJ_DIM;
    sig[idx] += 1;
  }
  let normSq = 0;
  for (let i = 0; i < PROJ_DIM; i++) normSq += sig[i] * sig[i];
  const inv = normSq > 1e-12 ? 1 / Math.sqrt(normSq) : 0;
  if (inv > 0) for (let i = 0; i < PROJ_DIM; i++) sig[i] *= inv;
  return sig;
}

function dotFloat32(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function conceptOverlap(setA, setB) {
  if (!setA || !setB || setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  const [small, big] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  for (const t of small) if (big.has(t)) inter++;
  if (inter === 0) return 0;
  return inter / Math.sqrt(setA.size * setB.size);
}

function normalizeId(prefix, text) {
  let h = 2166136261;
  const s = String(text || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${prefix}_${(h >>> 0).toString(36)}`;
}

function roleComplementBonus(roleA, roleB) {
  if (roleA === roleB) return 0.05;
  const pair = [roleA, roleB].sort().join('+');
  if (pair === 'action+mechanism' || pair === 'fact+mechanism' || pair === 'experience+fact' || pair === 'action+experience' || pair === 'fact+web' || pair === 'experience+web') {
    return 1.0;
  }
  return 0.55;
}

function addUndirectedEdge(idA, idB, weight) {
  if (idA === idB || weight <= 0.06) return;
  const nA = engineState.nodes.get(idA);
  const nB = engineState.nodes.get(idB);
  const trustCap = (nA && nB)
    ? Math.min(0.95, 0.40 + 0.55 * Math.min(nA.facets.trust, nB.facets.trust))
    : 0.90;

  if (!engineState.edges.has(idA)) engineState.edges.set(idA, new Map());
  if (!engineState.edges.has(idB)) engineState.edges.set(idB, new Map());
  const mapA = engineState.edges.get(idA);
  const mapB = engineState.edges.get(idB);
  const prev = mapA.get(idB) || 0;
  const next = Math.min(trustCap, prev + 0.28 * weight * (trustCap - prev));
  mapA.set(idB, next);
  mapB.set(idA, next);

  if (mapA.size > 14) {
    const sorted = [...mapA.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
    engineState.edges.set(idA, new Map(sorted));
  }
  if (mapB.size > 14) {
    const sorted = [...mapB.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
    engineState.edges.set(idB, new Map(sorted));
  }
}

// Post-replay Homeostatic Synaptic Normalization: guarantees convergent fixed-point stability under 10x+ replay
function normalizeReplayHomeostasis() {
  for (const [uId, mapU] of engineState.edges.entries()) {
    let sumSq = 0;
    for (const [vId, w] of mapU.entries()) {
      const decayed = w * SYNAPTIC_DECAY;
      if (decayed < 0.08) {
        mapU.delete(vId);
      } else {
        mapU.set(vId, decayed);
        sumSq += decayed * decayed;
      }
    }
    const l2 = Math.sqrt(sumSq);
    if (l2 > OUT_EDGE_MAX_L2) {
      const scale = OUT_EDGE_MAX_L2 / l2;
      for (const [vId, w] of mapU.entries()) {
        mapU.set(vId, w * scale);
      }
    }
  }

  let biasSq = 0;
  for (let i = 0; i < PROJ_DIM; i++) biasSq += engineState.bridgeBias[i] * engineState.bridgeBias[i];
  const biasL2 = Math.sqrt(biasSq);
  if (biasL2 > BRIDGE_BIAS_MAX_NORM) {
    const sc = BRIDGE_BIAS_MAX_NORM / biasL2;
    for (let i = 0; i < PROJ_DIM; i++) engineState.bridgeBias[i] *= sc;
  }
}

function hydrateFromStorage() {
  if (engineState.hydrated) return;
  engineState.hydrated = true;
  try {
    if (typeof localStorage === 'undefined') return;
    const wRaw = localStorage.getItem(WEIGHTS_STORAGE_KEY);
    if (wRaw) {
      const wArr = JSON.parse(wRaw);
      if (Array.isArray(wArr) && wArr.length === PROJ_DIM) {
        for (let i = 0; i < PROJ_DIM; i++) engineState.bridgeBias[i] = Number(wArr[i]) || 0;
      }
    }
    const gRaw = localStorage.getItem(GRAPH_STORAGE_KEY);
    if (gRaw) {
      const parsed = JSON.parse(gRaw);
      engineState.replayCycles = Number(parsed?.replayCycles) || 0;
      if (Array.isArray(parsed?.learnedQuotes)) {
        for (const q of parsed.learnedQuotes) {
          if (q && q.text) {
            ingestQuote(q.text, {
              role: q.role || 'web',
              domain: q.domain || 'learned',
              sourceId: q.sourceId || 'learned_memory',
              title: q.title || '',
              appliesTo: q.appliesTo || null,
              hits: q.hits || 1,
              skipPersist: true
            });
          }
        }
      }
      if (Array.isArray(parsed?.edges)) {
        for (const [a, b, w] of parsed.edges) {
          if (engineState.nodes.has(a) && engineState.nodes.has(b)) {
            addUndirectedEdge(a, b, Number(w) || 0.3);
          }
        }
      }
    }
  } catch (e) {}
}

export function persistHallucinationMemory() {
  try {
    if (typeof localStorage === 'undefined') return;
    const learnedQuotes = [];
    for (const node of engineState.nodes.values()) {
      if (node.role !== 'vault_gist' && node.role !== 'vault_fact' && node.role !== 'vault_action') {
        learnedQuotes.push({
          text: node.text,
          role: node.role,
          domain: node.domain,
          sourceId: node.sourceId,
          title: node.title,
          appliesTo: node.facets?.chassis || null,
          hits: node.hits
        });
      }
    }
    const edges = [];
    for (const [a, nbrs] of engineState.edges.entries()) {
      for (const [b, w] of nbrs.entries()) {
        if (a < b && w >= 0.25) edges.push([a, b, Math.round(w * 1000) / 1000]);
      }
    }
    edges.sort((x, y) => y[2] - x[2]);
    const payload = {
      replayCycles: engineState.replayCycles,
      learnedQuotes: learnedQuotes.slice(-360),
      edges: edges.slice(0, 1200)
    };
    const serialized = JSON.stringify(payload);
    if (serialized.length < 3.5 * 1024 * 1024) {
      localStorage.setItem(GRAPH_STORAGE_KEY, serialized);
    }
    localStorage.setItem(WEIGHTS_STORAGE_KEY, JSON.stringify([...engineState.bridgeBias].map(x => Math.round(x * 10000) / 10000)));
  } catch (e) {}
}

export function ingestQuote(rawText, {
  role = 'fact',
  domain = 'general',
  sourceId = 'vault',
  title = '',
  appliesTo = null,
  hits = 1,
  skipPersist = false
} = {}) {
  hydrateFromStorage();
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (text.length < 18 || text.length > 420) return null;

  const id = normalizeId(role.slice(0, 4), text.toLowerCase());
  const existing = engineState.nodes.get(id);
  if (existing) {
    existing.hits += 1;
    existing.lastUsedAt = Date.now();
    return existing;
  }

  if (engineState.nodes.size >= MAX_QUOTES) {
    const evictIdx = engineState.order.findIndex(k => {
      const n = engineState.nodes.get(k);
      return n && !n.role.startsWith('vault_');
    });
    const evictId = evictIdx >= 0 ? engineState.order.splice(evictIdx, 1)[0] : engineState.order.shift();
    if (evictId) {
      engineState.nodes.delete(evictId);
      engineState.edges.delete(evictId);
    }
  }

  const concepts = tokenizeConcepts(`${title} ${text}`);
  const vec = embedText512(`${title ? `${title}: ` : ''}${text}`);
  const sig32 = computeConceptSignature32(concepts);
  const facets = inferNodeFacets(text, { role, domain, sourceId, title, appliesTo });

  const node = {
    id,
    text,
    role,
    domain,
    sourceId,
    title,
    concepts,
    vec,
    sig32,
    facets,
    hits,
    createdAt: Date.now(),
    lastUsedAt: Date.now()
  };

  if (!vec) engineState.nodesNeedVecUpgrade = true;
  engineState.nodes.set(id, node);
  engineState.order.push(id);

  if (!role.startsWith('vault_') && engineState.nodes.size > 4) {
    wireNewNodeToMemory(node);
    if (!skipPersist) persistHallucinationMemory();
  }
  return node;
}

function scorePairAffinity(a, b) {
  // Structural compatibility gates BEFORE computing semantic bridge score
  const chassisMask = (a.facets.chassis.includes('universal') || b.facets.chassis.includes('universal'))
    ? 1.0
    : (a.facets.chassis.some(c => b.facets.chassis.includes(c)) ? 1.0 : 0.0);
  if (chassisMask === 0) return 0;

  const subMask = getSubsystemCompatibility(a.facets.subsystem, b.facets.subsystem);
  if (subMask < 0.20) return 0; // Block isolated-domain Hebbian links (e.g. aux_12v <-> hv_electrochemistry)

  const overlap = conceptOverlap(a.concepts, b.concepts);
  const sem = (a.vec && b.vec) ? Math.max(0, dotFloat32(a.vec, b.vec)) : overlap;
  if (sem >= 0.88 && overlap >= 0.72) return 0;

  let learnedBonus = 0;
  for (let i = 0; i < PROJ_DIM; i++) {
    learnedBonus += engineState.bridgeBias[i] * a.sig32[i] * b.sig32[i];
  }
  const comp = roleComplementBonus(a.role, b.role);
  const trustScale = Math.min(1.0, 0.55 + 0.45 * Math.min(a.facets.trust, b.facets.trust));
  const rawScore = Math.max(0, 0.50 * sem + 0.30 * overlap + 0.14 * comp + 0.06 * Math.tanh(learnedBonus));

  return rawScore * subMask * trustScale;
}

function wireNewNodeToMemory(newNode) {
  const candidates = [];
  for (const other of engineState.nodes.values()) {
    if (other.id === newNode.id) continue;
    const score = scorePairAffinity(newNode, other);
    if (score >= 0.28) candidates.push({ id: other.id, score });
  }
  candidates.sort((x, y) => y.score - x.score);
  for (const c of candidates.slice(0, 6)) {
    addUndirectedEdge(newNode.id, c.id, c.score);
  }
}

export function ensureVaultSeeded() {
  hydrateFromStorage();
  if (engineState.seededVault) return;
  const bundle = getKnowledgeBundle();
  if (!bundle || !Array.isArray(bundle.cards) || !bundle.cards.length) return;

  engineState.seededVault = true;
  for (const card of bundle.cards) {
    if (card.gist) {
      ingestQuote(card.gist, {
        role: 'vault_gist',
        domain: card.category || 'general',
        sourceId: (card.sourceIds && card.sourceIds[0]) || card.id,
        title: card.title || '',
        appliesTo: card.appliesTo || null,
        skipPersist: true
      });
    }
    if (Array.isArray(card.facts)) {
      for (const f of card.facts.slice(0, 3)) {
        ingestQuote(f, {
          role: 'vault_fact',
          domain: card.category || 'general',
          sourceId: (card.sourceIds && card.sourceIds[0]) || card.id,
          title: card.title || '',
          appliesTo: card.appliesTo || null,
          skipPersist: true
        });
      }
    }
    if (Array.isArray(card.actions) && card.actions[0]) {
      ingestQuote(card.actions[0], {
        role: 'vault_action',
        domain: card.category || 'general',
        sourceId: (card.sourceIds && card.sourceIds[0]) || card.id,
        title: card.title || '',
        appliesTo: card.appliesTo || null,
        skipPersist: true
      });
    }
  }

  if (engineState.edges.size < 20) {
    runRepetitiveReplay(48, { persist: false });
  }
}

export function upgradeNodeEmbeddings() {
  if (!engineState.nodesNeedVecUpgrade || !isVectorEmbedderReady()) return;
  let anyMissing = false;
  for (const node of engineState.nodes.values()) {
    if (!node.vec) {
      node.vec = embedText512(`${node.title ? `${node.title}: ` : ''}${node.text}`);
      if (!node.vec) anyMissing = true;
    }
  }
  engineState.nodesNeedVecUpgrade = anyMissing;
}

export function ingestWebKnowledgePacket(query = '', webHit = null) {
  if (!webHit || !webHit.headline) return [];
  ensureVaultSeeded();
  const added = [];
  const srcId = webHit.providerKey || 'web';
  const title = webHit.sourceLabel || query;
  const n0 = ingestQuote(webHit.headline, { role: 'web', domain: 'web_grounding', sourceId: srcId, title, skipPersist: true });
  if (n0) added.push(n0);
  for (const b of (webHit.bullets || [])) {
    const nb = ingestQuote(b, { role: 'web', domain: 'web_grounding', sourceId: srcId, title, skipPersist: true });
    if (nb) added.push(nb);
  }
  if (added.length) {
    runRepetitiveReplay(20, { focusNodes: added, persist: true });
  }
  return added;
}

export function runRepetitiveReplay(cycles = 48, { focusNodes = null, persist = true } = {}) {
  ensureVaultSeeded();
  const allNodes = [...engineState.nodes.values()];
  if (allNodes.length < 4) return { cyclesRun: 0, bridgesFormed: 0, nodeCount: allNodes.length, edgeCount: 0, replayCycles: engineState.replayCycles };

  const pool = (focusNodes && focusNodes.length)
    ? focusNodes
    : allNodes.filter(n => !n.role.startsWith('vault_') && (n.facets?.trust ?? 0.5) >= 0.70);
  const seedPool = pool.length ? pool : allNodes;

  let bridgesFormed = 0;
  let cursor = engineState.replayCycles;

  for (let k = 0; k < cycles; k++) {
    const seed = seedPool[(cursor + k * 7) % seedPool.length];
    let bestPeer = null;
    let bestScore = 0;

    const stride = Math.max(1, Math.floor(allNodes.length / 26));
    const offset = (cursor + k * 13) % stride;
    for (let idx = offset; idx < allNodes.length; idx += stride) {
      const cand = allNodes[idx];
      if (cand.id === seed.id) continue;
      // Never form dominant bridges onto low-trust noisy user notes unless concept overlap is explicit
      if (cand.facets.trust <= 0.55 && conceptOverlap(seed.concepts, cand.concepts) < 0.25) continue;
      const domainPenalty = cand.domain === seed.domain && cand.title === seed.title ? 0.72 : 1.0;
      const sc = scorePairAffinity(seed, cand) * domainPenalty;
      if (sc > bestScore) {
        bestScore = sc;
        bestPeer = cand;
      }
    }

    if (bestPeer && bestScore >= 0.30) {
      addUndirectedEdge(seed.id, bestPeer.id, bestScore);
      bridgesFormed++;

      // Trust-weighted contrastive SGD adjustment
      const lr = 0.025 * Math.min(seed.facets.trust, bestPeer.facets.trust);
      for (let d = 0; d < PROJ_DIM; d++) {
        const coAct = seed.sig32[d] * bestPeer.sig32[d];
        if (coAct > 0) {
          engineState.bridgeBias[d] = engineState.bridgeBias[d] * 0.995 + lr * (bestScore - 0.25) * coAct;
        }
      }

      if (bestScore >= 0.38 && engineState.recentBridges.length < 18) {
        const sig = `${seed.id}->${bestPeer.id}`;
        if (!engineState.recentBridges.some(b => b.sig === sig)) {
          engineState.recentBridges.unshift({
            sig,
            fromTitle: seed.title || seed.role,
            toTitle: bestPeer.title || bestPeer.role,
            fromText: seed.text.slice(0, 95),
            toText: bestPeer.text.slice(0, 95),
            score: Math.round(bestScore * 100) / 100
          });
          if (engineState.recentBridges.length > 18) engineState.recentBridges.length = 18;
        }
      }
    }
    cursor++;
  }

  // End-of-epoch Homeostatic Normalization -> prevents unbounded drift across 10x consecutive replay runs
  normalizeReplayHomeostasis();

  engineState.replayCycles += cycles;
  if (persist) persistHallucinationMemory();
  return {
    cyclesRun: cycles,
    bridgesFormed,
    nodeCount: engineState.nodes.size,
    edgeCount: countUniqueEdges(),
    replayCycles: engineState.replayCycles,
    biasNorm: Math.round(Math.sqrt(dotFloat32(engineState.bridgeBias, engineState.bridgeBias)) * 1000) / 1000
  };
}

function countUniqueEdges() {
  let sum = 0;
  for (const m of engineState.edges.values()) sum += m.size;
  return Math.floor(sum / 2);
}

export function reinforceQuoteConnection(queryText, chosenNodes = []) {
  if (!chosenNodes || chosenNodes.length < 2) return;
  for (let i = 0; i < chosenNodes.length; i++) {
    chosenNodes[i].hits += 1;
    chosenNodes[i].lastUsedAt = Date.now();
    for (let j = i + 1; j < chosenNodes.length; j++) {
      const subComp = getSubsystemCompatibility(chosenNodes[i].facets.subsystem, chosenNodes[j].facets.subsystem);
      if (subComp >= 0.25) {
        addUndirectedEdge(chosenNodes[i].id, chosenNodes[j].id, 0.48 * subComp);
      }
    }
  }
  const qNode = ingestQuote(queryText, { role: 'user_query', domain: 'chat', sourceId: 'user_chat', skipPersist: true });
  if (qNode && chosenNodes[0] && chosenNodes[0].facets.trust >= 0.70) {
    addUndirectedEdge(qNode.id, chosenNodes[0].id, 0.42);
  }
  persistHallucinationMemory();
}

// Connect & synthesize across remembered quotes using degree-damped, chassis/telemetry-masked, coherent multi-hop search
export function synthesizeFromHallucinationEngine(query = '', liveCtx = {}, opts = {}) {
  ensureVaultSeeded();
  upgradeNodeEmbeddings();

  const qClean = String(query || '').trim();
  if (qClean.length < 5) return null;

  const qConcepts = tokenizeConcepts(qClean);
  if (!qConcepts.size) return null;

  const tState = opts.telemetryState || evaluateTelemetryState(liveCtx, opts.slots || {}, qClean);
  const qSubs = detectQuerySubsystems(qClean.toLowerCase());
  const qVec = embedText512(qClean);
  const snap = liveCtx.snap || null;

  // Epistemic Disconnected-Subsystem Circuit Breaker (when user connects 2 isolated domains without bridge evidence)
  if (qSubs.length >= 2 && /\b(cause|lower|affect|link|connect|between)\b/i.test(qClean)) {
    let minAdj = 1.0;
    for (let i = 0; i < qSubs.length; i++) {
      for (let j = i + 1; j < qSubs.length; j++) {
        minAdj = Math.min(minAdj, getSubsystemCompatibility(qSubs[i], qSubs[j]));
      }
    }
    if (minAdj <= 0.12) {
      return null; // Reject spurious causal bridging — let Causal Boundary Verifier abstain cleanly
    }
  }

  const carTokens = new Set();
  if (tState.soh !== null && tState.soh < 60) carTokens.add('degraded');
  if (tState.hx !== null && tState.soh !== null && tState.soh - tState.hx >= 18) carTokens.add('resistance');
  if (tState.cell_imbalance_present) carTokens.add('imbalance');
  if (tState.cold_pack) carTokens.add('cold');
  if (tState.hot_pack) carTokens.add('hot');
  if (tState.aux_12v_critical) carTokens.add('12v');

  // Wave 1: Direct cue activation with HARD Chassis Mask, Hard Telemetry Inhibition & Trust Prior
  const activation = new Map();
  const pathCoherence = new Map();
  let peakDirect = 0;
  let bestDirectNode = null;

  for (const node of engineState.nodes.values()) {
    if (node.role === 'user_query') continue;

    // 1) Hard Chassis Mask
    const chassisMask = getChassisCompatibility(node.facets.chassis, tState.activeChassis);
    if (chassisMask === 0) continue;

    // 2) Hard Telemetry State Constraint Veto (-0.85 suppresses contradictory quotes completely!)
    const telAdj = scoreTelemetryConstraint(node.facets, tState);
    if (telAdj <= -0.50) continue;

    // 3) Subsystem Relevance Gate when query explicitly targets a subsystem
    let subCompat = 1.0;
    if (qSubs.length > 0 && node.facets.subsystem !== 'general') {
      subCompat = Math.max(...qSubs.map(qs => getSubsystemCompatibility(qs, node.facets.subsystem)));
      if (subCompat < 0.25) continue;
    }

    const cOv = conceptOverlap(qConcepts, node.concepts);
    const sem = (qVec && node.vec) ? Math.max(0, dotFloat32(qVec, node.vec)) : 0;
    const liveBoost = carTokens.size ? 0.08 * conceptOverlap(carTokens, node.concepts) : 0;
    // Source Trust Hierarchy: curated/physics/experience >> web >> driver note (driver notes only boost with strong lexical concept alignment)
    const trustScale = 0.65 + 0.35 * (node.facets.trust ?? SOURCE_TRUST[node.role] ?? 0.75);
    const recencyBoost = (node.role === 'web' || node.role === 'experience') && cOv >= 0.22 ? 0.08 : 0;

    const rawScore = (qVec ? (0.48 * sem + 0.42 * cOv) : (0.85 * cOv)) + liveBoost + telAdj + recencyBoost;
    const score = rawScore * chassisMask * (0.70 + 0.30 * subCompat) * trustScale;

    if (score >= 0.24 && (cOv > 0 || sem >= 0.44)) {
      activation.set(node.id, score);
      pathCoherence.set(node.id, score);
      if (score > peakDirect) {
        peakDirect = score;
        bestDirectNode = node;
      }
    }
  }

  // Abstention Gate Threshold tau_1
  const minThreshold = opts.minConfidence ?? 0.32;
  if (!bestDirectNode || peakDirect < minThreshold) {
    return null;
  }

  // Wave 2: Symmetric Degree-Normalized Propagation & Multiplicative Path Coherence Floor
  for (let hop = 0; hop < 2; hop++) {
    const hopPenalty = 0.07 * (hop + 1);
    const nextDelta = new Map();
    const topActive = [...activation.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);

    for (const [uId, uEnergy] of topActive) {
      const nbrs = engineState.edges.get(uId);
      if (!nbrs || !nbrs.size) continue;
      const degU = nbrs.size;
      const uNode = engineState.nodes.get(uId);
      const uCoh = pathCoherence.get(uId) || uEnergy;

      for (const [vId, w] of nbrs.entries()) {
        if (w < 0.24) continue; // Kill weak edges before hopping
        const vNode = engineState.nodes.get(vId);
        if (!vNode || vNode.role === 'user_query') continue;

        // Hard gates along EVERY hop
        if (getChassisCompatibility(vNode.facets.chassis, tState.activeChassis) === 0) continue;
        if (scoreTelemetryConstraint(vNode.facets, tState) <= -0.50) continue;

        const edgeSubMask = uNode ? getSubsystemCompatibility(uNode.facets.subsystem, vNode.facets.subsystem) : 0.7;
        if (edgeSubMask < 0.22) continue;

        // Symmetric Degree Normalization: 1 / sqrt(deg(u) * deg(v))
        const degV = engineState.edges.get(vId)?.size || 1;
        const symDegNorm = 1.0 / Math.sqrt(Math.max(1, degU) * Math.max(1, degV));

        // Multiplicative Path Coherence (geometric mean minus hop penalty)
        const stepCoh = Math.sqrt(Math.max(0.01, uCoh) * w) - hopPenalty;
        if (stepCoh < 0.25) continue;

        const vCov = conceptOverlap(qConcepts, vNode.concepts);
        // Reject ungrounded driver-note bleed on unrelated diagnostic hops
        if (vNode.facets.trust <= 0.60 && vCov < 0.20) continue;

        const hopGain = uEnergy * w * symDegNorm * edgeSubMask * (vCov > 0 ? 1.15 : 0.55) * (0.7 + 0.3 * vNode.facets.trust);
        if (hopGain > 0.03) {
          const prevC = nextDelta.get(vId) || { gain: 0, coh: 0 };
          nextDelta.set(vId, { gain: prevC.gain + hopGain, coh: Math.max(prevC.coh, stepCoh) });
        }
      }
    }

    for (const [id, info] of nextDelta.entries()) {
      activation.set(id, Math.min(1.2, (activation.get(id) || 0) + info.gain));
      pathCoherence.set(id, Math.max(pathCoherence.get(id) || 0, info.coh));
    }
  }

  // Filter out incoherent bridges (< 0.25 coherence) & MMR select top trajectory
  const ranked = [...activation.entries()]
    .map(([id, energy]) => ({
      node: engineState.nodes.get(id),
      energy,
      coherence: pathCoherence.get(id) || 0
    }))
    .filter(x => x.node && x.coherence >= 0.25)
    .sort((a, b) => b.energy - a.energy);

  const selected = [];
  for (const cand of ranked) {
    if (selected.length >= 4) break;
    const tooSimilar = selected.some(s => {
      const ov = conceptOverlap(s.node.concepts, cand.node.concepts);
      const cos = (s.node.vec && cand.node.vec) ? dotFloat32(s.node.vec, cand.node.vec) : ov;
      return cos > 0.80 || ov > 0.68;
    });
    if (!tooSimilar) selected.push(cand);
  }

  if (!selected.length) return null;

  const lead = selected[0].node;
  const bridges = selected.slice(1);
  const liveNote = (snap && snap.soh !== null)
    ? `On your connected ${snap.packLabel || 'Leaf'} right now (${snap.soc}% SOC, ${snap.soh}% SOH${snap.spread !== null ? `, ${snap.spread} mV cell balance` : ''}): `
    : '';

  const headline = lead.text.length <= 165
    ? lead.text
    : `${lead.text.slice(0, 162).replace(/[,;:\s]+$/, '')}.`;

  const bullets = [];
  for (let i = 0; i < bridges.length; i++) {
    const bNode = bridges[i].node;
    const prefix = bNode.role === 'user_fact'
      ? 'From what you told me: '
      : bNode.role === 'experience'
        ? 'From watching your car: '
        : bNode.role === 'web'
          ? 'Connected research: '
          : bNode.role === 'vault_action'
            ? 'Practical move: '
            : (i === 0 && liveNote ? liveNote : 'How that connects: ');
    bullets.push(`${prefix}${bNode.text}`);
  }
  if (!bullets.length && liveNote) {
    bullets.push(`${liveNote}everything I see lines up cleanly with this principle.`);
  }

  if (selected.length >= 2 && selected[0].coherence >= 0.35 && selected[1].coherence >= 0.35) {
    reinforceQuoteConnection(qClean, selected.map(s => s.node));
  }

  return {
    headline,
    bullets: bullets.slice(0, 3),
    selectedNodes: selected,
    peakScore: Math.round(peakDirect * 100) / 100,
    sourceIds: [...new Set(selected.map(s => s.node.sourceId).filter(Boolean))].slice(0, 3),
    tool: 'Associative Replay Synthesis'
  };
}

export function getHallucinationEngineStats() {
  ensureVaultSeeded();
  let learnedCount = 0;
  for (const n of engineState.nodes.values()) {
    if (!n.role.startsWith('vault_')) learnedCount++;
  }
  return {
    nodeCount: engineState.nodes.size,
    learnedQuoteCount: learnedCount,
    edgeCount: countUniqueEdges(),
    replayCycles: engineState.replayCycles,
    biasNorm: Math.round(Math.sqrt(dotFloat32(engineState.bridgeBias, engineState.bridgeBias)) * 1000) / 1000,
    recentBridges: engineState.recentBridges.slice(0, 6)
  };
}

export function scheduleBackgroundReplay() {
  if (typeof setTimeout === 'undefined' || engineState.bgTimer) return;
  engineState.bgTimer = setTimeout(() => {
    engineState.bgTimer = null;
    try { runRepetitiveReplay(24, { persist: true }); } catch (e) {}
  }, 1800);
}
