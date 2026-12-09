// LeafPulse v14.0 — Deep Associative Hallucination & Repetitive Replay Synthesis Engine
// Continuously ingests quotes (Knowledge Vault, live Web Grounding, OBD observations, User teachings, Chat),
// runs repetitive Hebbian replay cycles ("dreaming") to discover & strengthen deep cross-quote connections,
// updates an online bilinear projection matrix via SGD, and synthesizes fluent multi-quote answers.

import { embedText512, getKnowledgeBundle } from './embedder.js';

const GRAPH_STORAGE_KEY = 'lp_hallucination_graph_v14';
const WEIGHTS_STORAGE_KEY = 'lp_hallucination_weights_v14';
const MAX_QUOTES = 1600;
const PROJ_DIM = 32; // Compressed 32-band online learned concept-bridge projection weights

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
  nodes: new Map(),      // id -> QuoteNode
  order: [],             // insertion order for bounded eviction of non-vault quotes
  edges: new Map(),      // id -> Map<neighborId, weight>
  replayCycles: 0,
  recentBridges: [],     // top learned cross-domain quote bridges for inspector & debugging
  bridgeBias: new Float32Array(PROJ_DIM), // SGD-learned concept alignment bias
  hydrated: false,
  bgTimer: null
};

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

// Fast 32-band projection signature (deterministic hash projection for cross-domain SGD alignment)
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
  if (idA === idB || weight <= 0.05) return;
  if (!engineState.edges.has(idA)) engineState.edges.set(idA, new Map());
  if (!engineState.edges.has(idB)) engineState.edges.set(idB, new Map());
  const mapA = engineState.edges.get(idA);
  const mapB = engineState.edges.get(idB);
  const prev = mapA.get(idB) || 0;
  const next = Math.min(0.99, prev + 0.32 * weight * (1 - prev));
  mapA.set(idB, next);
  mapB.set(idA, next);

  // Keep edge fanout bounded per node (top 14 strongest associative bridges)
  if (mapA.size > 14) {
    const sorted = [...mapA.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
    engineState.edges.set(idA, new Map(sorted));
  }
  if (mapB.size > 14) {
    const sorted = [...mapB.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
    engineState.edges.set(idB, new Map(sorted));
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
          hits: node.hits
        });
      }
    }
    const edges = [];
    for (const [a, nbrs] of engineState.edges.entries()) {
      for (const [b, w] of nbrs.entries()) {
        if (a < b && w >= 0.28) edges.push([a, b, Math.round(w * 1000) / 1000]);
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

  // Bound total nodes without deleting core knowledge vault anchors unnecessarily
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
    hits,
    createdAt: Date.now(),
    lastUsedAt: Date.now()
  };

  engineState.nodes.set(id, node);
  engineState.order.push(id);

  // Immediately attach lightweight initial bridges for newly learned quotes
  if (!role.startsWith('vault_') && engineState.nodes.size > 4) {
    wireNewNodeToMemory(node);
    if (!skipPersist) persistHallucinationMemory();
  }
  return node;
}

function scorePairAffinity(a, b) {
  const overlap = conceptOverlap(a.concepts, b.concepts);
  const sem = (a.vec && b.vec) ? Math.max(0, dotFloat32(a.vec, b.vec)) : overlap;
  // Block near-identical restatements (deduplication ceiling 0.88)
  if (sem >= 0.88 && overlap >= 0.72) return 0;
  // Learned bilinear SGD adjustment over shared concept bands
  let learnedBonus = 0;
  for (let i = 0; i < PROJ_DIM; i++) {
    learnedBonus += engineState.bridgeBias[i] * a.sig32[i] * b.sig32[i];
  }
  const comp = roleComplementBonus(a.role, b.role);
  return Math.max(0, 0.52 * sem + 0.28 * overlap + 0.14 * comp + 0.06 * Math.tanh(learnedBonus));
}

function wireNewNodeToMemory(newNode) {
  const candidates = [];
  for (const other of engineState.nodes.values()) {
    if (other.id === newNode.id) continue;
    const score = scorePairAffinity(newNode, other);
    if (score >= 0.30) candidates.push({ id: other.id, score });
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
        skipPersist: true
      });
    }
  }

  // Run an initial fast consolidation burst so vault cards have cross-category Hebbian edges right away
  if (engineState.edges.size < 20) {
    runRepetitiveReplay(48, { persist: false });
  }
}

// Re-embed vault nodes once blink-8M vectors finish loading asynchronously
export function upgradeNodeEmbeddings() {
  for (const node of engineState.nodes.values()) {
    if (!node.vec) {
      node.vec = embedText512(`${node.title ? `${node.title}: ` : ''}${node.text}`);
    }
  }
}

// Ingest web-grounded summaries & bullets cleanly into the Hallucination Replay Cortex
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

// Repetitive Hebbian Replay ("Dream / Hallucination Motion"): connects remembered quotes & updates SGD projection weights
export function runRepetitiveReplay(cycles = 48, { focusNodes = null, persist = true } = {}) {
  ensureVaultSeeded();
  const allNodes = [...engineState.nodes.values()];
  if (allNodes.length < 4) return { cyclesRun: 0, bridgesFormed: 0, nodeCount: allNodes.length };

  const pool = (focusNodes && focusNodes.length)
    ? focusNodes
    : allNodes.filter(n => !n.role.startsWith('vault_'));
  const seedPool = pool.length ? pool : allNodes;

  let bridgesFormed = 0;
  let cursor = engineState.replayCycles;

  for (let k = 0; k < cycles; k++) {
    const seed = seedPool[(cursor + k * 7) % seedPool.length];
    let bestPeer = null;
    let bestScore = 0;

    // Sample candidate window deterministically across the memory graph (O(1) bounded work per cycle!)
    const stride = Math.max(1, Math.floor(allNodes.length / 26));
    const offset = (cursor + k * 13) % stride;
    for (let idx = offset; idx < allNodes.length; idx += stride) {
      const cand = allNodes[idx];
      if (cand.id === seed.id) continue;
      // Encourage cross-domain / cross-source connections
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

      // Online contrastive SGD update on shared 32-band signature weights
      const lr = 0.035;
      for (let d = 0; d < PROJ_DIM; d++) {
        const coAct = seed.sig32[d] * bestPeer.sig32[d];
        if (coAct > 0) {
          engineState.bridgeBias[d] = Math.max(-1.5, Math.min(2.5, engineState.bridgeBias[d] + lr * (bestScore - 0.25) * coAct));
        }
      }

      if (bestScore >= 0.40 && engineState.recentBridges.length < 18) {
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

  engineState.replayCycles += cycles;
  if (persist) persistHallucinationMemory();
  return {
    cyclesRun: cycles,
    bridgesFormed,
    nodeCount: engineState.nodes.size,
    edgeCount: countUniqueEdges(),
    replayCycles: engineState.replayCycles
  };
}

function countUniqueEdges() {
  let sum = 0;
  for (const m of engineState.edges.values()) sum += m.size;
  return Math.floor(sum / 2);
}

// Reinforce connected quotes chosen in an actual user interaction (Hebbian LTP)
export function reinforceQuoteConnection(queryText, chosenNodes = []) {
  if (!chosenNodes || chosenNodes.length < 2) return;
  for (let i = 0; i < chosenNodes.length; i++) {
    chosenNodes[i].hits += 1;
    chosenNodes[i].lastUsedAt = Date.now();
    for (let j = i + 1; j < chosenNodes.length; j++) {
      addUndirectedEdge(chosenNodes[i].id, chosenNodes[j].id, 0.52);
    }
  }
  const qNode = ingestQuote(queryText, { role: 'user_query', domain: 'chat', sourceId: 'user_chat', skipPersist: true });
  if (qNode && chosenNodes[0]) {
    addUndirectedEdge(qNode.id, chosenNodes[0].id, 0.58);
  }
  persistHallucinationMemory();
}

// Connect & synthesize across remembered quotes using 3-hop spreading activation + live vehicle telemetry
export function synthesizeFromHallucinationEngine(query = '', liveCtx = {}, opts = {}) {
  ensureVaultSeeded();
  upgradeNodeEmbeddings();

  const qClean = String(query || '').trim();
  if (qClean.length < 5) return null;

  const qConcepts = tokenizeConcepts(qClean);
  if (!qConcepts.size) return null;

  const qVec = embedText512(qClean);
  const snap = liveCtx.snap || null;
  const v12 = liveCtx.volt12V ?? null;

  // Build context cues from live car telemetry (if connected)
  const carTokens = new Set();
  if (snap) {
    if (snap.soh !== null && snap.soh < 60) carTokens.add('degraded');
    if (snap.hx !== null && snap.soh !== null && snap.soh - snap.hx >= 18) carTokens.add('resistance');
    if (snap.spread !== null && snap.spread >= 45) carTokens.add('imbalance');
    if (snap.avgF !== null && snap.avgF <= 45) carTokens.add('cold');
    if (snap.avgF !== null && snap.avgF >= 95) carTokens.add('hot');
  }
  if (v12 !== null && v12 < 12.1) carTokens.add('12v');

  // Wave 1: Direct cue activation across ALL remembered quote nodes
  const activation = new Map();
  const directScore = new Map();
  let peakDirect = 0;
  let bestDirectNode = null;

  for (const node of engineState.nodes.values()) {
    // Skip raw echoed previous user questions so we don't parrot the user back
    if (node.role === 'user_query') continue;

    const cOv = conceptOverlap(qConcepts, node.concepts);
    const sem = (qVec && node.vec) ? Math.max(0, dotFloat32(qVec, node.vec)) : 0;
    const liveBoost = carTokens.size ? 0.08 * conceptOverlap(carTokens, node.concepts) : 0;
    const recencyBoost = (!node.role.startsWith('vault_') && cOv >= 0.18 && (Date.now() - node.createdAt) < 86400000) ? 0.16 : 0;
    const score = (qVec ? (0.50 * sem + 0.40 * cOv) : (0.85 * cOv)) + liveBoost + recencyBoost;

    if (score >= 0.22 && (cOv > 0 || sem >= 0.42)) {
      activation.set(node.id, score);
      directScore.set(node.id, score);
      if (score > peakDirect) {
        peakDirect = score;
        bestDirectNode = node;
      }
    }
  }

  // Strict honesty threshold: if NO remembered quote actually matches this question well, stay humble & let web/clarifier handle it
  const minThreshold = opts.minConfidence ?? 0.30;
  if (!bestDirectNode || peakDirect < minThreshold) {
    return null;
  }

  // Wave 2: 3-Pass Damped Repetitive Spreading Activation along learned Hebbian links (connecting related memories!)
  for (let hop = 0; hop < 3; hop++) {
    const hopDecay = 0.40 / (hop + 1);
    const nextDelta = new Map();
    const topActive = [...activation.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
    for (const [uId, uEnergy] of topActive) {
      const nbrs = engineState.edges.get(uId);
      if (!nbrs) continue;
      for (const [vId, w] of nbrs.entries()) {
        const vNode = engineState.nodes.get(vId);
        if (!vNode || vNode.role === 'user_query') continue;
        const vCov = conceptOverlap(qConcepts, vNode.concepts);
        const hopGain = uEnergy * w * hopDecay * (vCov > 0 ? 1.0 : 0.48);
        if (hopGain > 0.04) {
          nextDelta.set(vId, (nextDelta.get(vId) || 0) + hopGain);
        }
      }
    }
    for (const [id, d] of nextDelta.entries()) {
      const baseDirect = directScore.get(id) || 0;
      const capped = Math.min(baseDirect + 0.28, (activation.get(id) || 0) + d);
      activation.set(id, capped);
    }
  }

  // Select diverse, non-redundant trajectory of connected quotes (MMR across roles/domains)
  const ranked = [...activation.entries()]
    .map(([id, energy]) => ({ node: engineState.nodes.get(id), energy }))
    .filter(x => x.node)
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

  // Synthesize connected natural speech across the activated quotes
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

  // Reinforce this learned multi-quote path via Hebbian update
  reinforceQuoteConnection(qClean, selected.map(s => s.node));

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
