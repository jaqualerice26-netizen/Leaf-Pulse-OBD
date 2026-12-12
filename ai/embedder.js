// LeafPulse v10.2.0 — LeafMind Max Core: Pure-JS WordPiece + Sharded Int8 512-Dim Encoder (< 1 ms)
// Zero ONNX/WASM/PyTorch runtime. Supports 4-shard lazy loading & low-memory BM25 fallback.

import { initPureTextCorpus, getPureTextCorpusStats } from './corpus-engine.js';

const WORD_RE = /[a-z0-9]+/g;

const state = {
  ready: false,
  vectorReady: false,
  lowMemoryMode: false,
  loadingPromise: null,
  manifest: null,
  bundle: null,
  vocab: null,
  scales: null,
  shards: [], // Array<Int8Array>
  rowsPerShard: 30000,
  vocabSize: 30000,
  dim: 256,
  kbVecs: null, // Int8Array (cardCount * dim)
  intentVecs: null // Int8Array (protoCount * dim)
};

const VOICE_FIX_RE = /(?:lethal|state\s+of\s+help|cha\s*demo|leaf\s*spy|\d+\s+percent)/;
const WP_VOICE_RE = /(?:lethal|state\s+of\s+help)/;
const vocabWordCache = new WeakMap();

export function normalizeVoiceQuery(raw) {
  const lower = String(raw || '').toLowerCase();
  if (!VOICE_FIX_RE.test(lower)) return lower.trim();
  return lower
    .replace(/\bnissan\s+lethal\b/g, 'nissan leaf')
    .replace(/\blethal\b/g, 'leaf')
    .replace(/\bstate\s+of\s+help\b/g, 'state of health')
    .replace(/\bcha\s*demo\b/g, 'chademo')
    .replace(/\bleaf\s*spy\b/g, 'leafspy')
    .replace(/\b(\d+)\s+percent\b/g, '$1%')
    .trim();
}

export function isDeviceLowMemory() {
  try {
    if (typeof navigator !== 'undefined' && Number(navigator.deviceMemory) > 0 && Number(navigator.deviceMemory) <= 2) {
      return true;
    }
  } catch (e) {}
  return false;
}

export function isKnowledgeBundleReady() {
  return Boolean(state.ready && state.bundle && Array.isArray(state.bundle.cards));
}

export function isVectorEmbedderReady() {
  return Boolean(
    state.vectorReady &&
    !state.lowMemoryMode &&
    state.vocab &&
    state.scales &&
    state.shards.length > 0 &&
    state.kbVecs
  );
}

export function getEmbedderStatus() {
  const pureTextCorpus = getPureTextCorpusStats();
  return {
    ready: state.ready,
    vectorReady: isVectorEmbedderReady(),
    lowMemoryMode: state.lowMemoryMode,
    modelRepo: state.manifest?.modelRepo || 'minishlab/blink-8M',
    modelRevision: state.manifest?.modelRevision?.slice(0, 12) || 'main',
    dim: state.dim,
    vocabSize: state.vocabSize,
    shardCount: state.shards.length,
    cardCount: state.bundle?.cards?.length || 0,
    intentPrototypeCount: state.bundle?.intentPrototypes?.length || 0,
    pureTextCorpus
  };
}

export function trimEmbedderMemory() {
  state.shards = [];
  state.scales = null;
  state.vocab = null;
  state.vectorReady = false;
  state.lowMemoryMode = true;
}

export async function initEmbedder(basePath = './ai/models', opts = {}) {
  if (state.ready && (state.vectorReady || state.lowMemoryMode)) {
    initPureTextCorpus(basePath).catch(() => {});
    return true;
  }
  if (state.loadingPromise) return state.loadingPromise;

  state.loadingPromise = (async () => {
    try {
      const forceLowMem = Boolean(opts.lowMemory || isDeviceLowMemory());
      const [manifestRes, bundleRes, kbVecRes, intentVecRes] = await Promise.all([
        fetch(`${basePath}/manifest.json`),
        fetch(`${basePath}/kb-bundle.json`),
        fetch(`${basePath}/kb-vectors.int8.bin`),
        fetch(`${basePath}/intent-prototypes.int8.bin`),
        initPureTextCorpus(basePath).catch(() => false)
      ]);

      if (manifestRes.ok) {
        state.manifest = await manifestRes.json();
        state.dim = state.manifest.dim || 256;
        state.vocabSize = state.manifest.vocabSize || 30000;
        state.rowsPerShard = state.manifest.rowsPerShard || state.vocabSize;
      }
      if (bundleRes.ok) state.bundle = await bundleRes.json();
      if (kbVecRes.ok) state.kbVecs = new Int8Array(await kbVecRes.arrayBuffer());
      if (intentVecRes.ok) state.intentVecs = new Int8Array(await intentVecRes.arrayBuffer());

      state.ready = Boolean(state.bundle);

      if (forceLowMem) {
        state.lowMemoryMode = true;
        state.vectorReady = false;
        return state.ready;
      }

      const shardFiles = state.manifest?.shards?.map(s => s.file) || ['blink8m.int8.bin'];
      const scaleFile = state.manifest?.files?.['blink8m_scales.f32.bin']
        ? 'blink8m_scales.f32.bin'
        : (state.manifest?.files?.['emb_scales.f32.bin'] ? 'emb_scales.f32.bin' : 'blink8m_scales.f32.bin');

      const [vocabRes, scaleRes, ...shardResponses] = await Promise.all([
        fetch(`${basePath}/vocab.json`),
        fetch(`${basePath}/${scaleFile}`),
        ...shardFiles.map(fn => fetch(`${basePath}/${fn}`))
      ]);

      if (vocabRes.ok && scaleRes.ok && shardResponses.every(r => r.ok)) {
        const vObj = await vocabRes.json();
        state.vocab = vObj.vocab || vObj;
        state.scales = new Float32Array(await scaleRes.arrayBuffer());
        const loadedShards = [];
        for (const r of shardResponses) {
          loadedShards.push(new Int8Array(await r.arrayBuffer()));
        }
        state.shards = loadedShards;
        if (!state.manifest) {
          state.vocabSize = state.scales.length;
          state.rowsPerShard = Math.ceil(state.vocabSize / Math.max(1, loadedShards.length));
        }
        state.lowMemoryMode = false;
        state.vectorReady = true;
      }
    } catch (e) {
      // Graceful fallback to lexical/BM25 if offline before cache warm
    } finally {
      if (!state.ready) state.loadingPromise = null;
    }
    return state.ready;
  })();

  return state.loadingPromise;
}

export function hydrateEmbedderFromBuffers({
  manifest = null,
  bundle = null,
  vocab = null,
  scales = null,
  shards = null,
  embI8 = null,
  kbVecs = null,
  intentVecs = null,
  dim = null,
  lowMemory = false
} = {}) {
  state.loadingPromise = null;
  state.manifest = manifest;
  state.bundle = bundle;
  state.vocab = vocab ? (vocab.vocab || vocab) : null;
  state.scales = scales || null;
  state.kbVecs = kbVecs || null;
  state.intentVecs = intentVecs || null;
  state.dim = dim || manifest?.dim || (scales && embI8 ? Math.floor(embI8.length / scales.length) : 512);

  if (Array.isArray(shards) && shards.length > 0) {
    state.shards = shards;
    state.vocabSize = manifest?.vocabSize || (scales ? scales.length : 0);
    state.rowsPerShard = manifest?.rowsPerShard || Math.floor(shards[0].length / state.dim);
  } else if (embI8 instanceof Int8Array && scales) {
    state.shards = [embI8];
    state.vocabSize = scales.length;
    state.rowsPerShard = scales.length;
  } else {
    state.shards = [];
  }

  state.lowMemoryMode = Boolean(lowMemory);
  state.ready = Boolean(bundle);
  state.vectorReady = Boolean(!lowMemory && state.vocab && state.scales && state.shards.length > 0);
}

export function getKnowledgeBundle() {
  return state.bundle;
}

export function getPrecomputedKbVectors() {
  return { kbVecs: state.kbVecs, dim: state.dim };
}

export function getPrecomputedIntentVectors() {
  return {
    intentVecs: state.intentVecs,
    prototypes: state.bundle?.intentPrototypes || [],
    dim: state.dim
  };
}

export function tokenizeWordPiece(text, customVocab = null) {
  const vocab = customVocab || state.vocab;
  if (!vocab) return [];
  let cleaned = String(text || '').toLowerCase();
  if (WP_VOICE_RE.test(cleaned)) {
    cleaned = cleaned
      .replace(/\bnissan\s+lethal\b/g, 'nissan leaf')
      .replace(/\blethal\b/g, 'leaf')
      .replace(/\bstate\s+of\s+help\b/g, 'state of health');
  }
  const words = cleaned.match(WORD_RE);
  if (!words) return [];

  let wCache = vocabWordCache.get(vocab);
  if (!wCache) {
    wCache = new Map();
    vocabWordCache.set(vocab, wCache);
  }

  const unkId = vocab['[UNK]'];
  const ids = [];
  for (let wIdx = 0; wIdx < words.length; wIdx++) {
    const word = words[wIdx];
    const cached = wCache.get(word);
    if (cached !== undefined) {
      if (typeof cached === 'number') {
        ids.push(cached);
      } else {
        for (let i = 0; i < cached.length; i++) ids.push(cached[i]);
      }
      continue;
    }

    const direct = vocab[word];
    if (direct !== undefined) {
      if (wCache.size < 2048) wCache.set(word, direct);
      ids.push(direct);
      continue;
    }
    const spDirect = vocab['▁' + word] ?? vocab['Ġ' + word];
    if (spDirect !== undefined) {
      if (wCache.size < 2048) wCache.set(word, spDirect);
      ids.push(spDirect);
      continue;
    }
    // Greedy WordPiece ##subword match (1:1 parity with scripts/build-leafmind.py)
    let start = 0;
    let failed = false;
    const subIds = [];
    while (start < word.length) {
      let end = word.length;
      let matched = null;
      while (end > start) {
        const sub = word.slice(start, end);
        const cand = start === 0 ? sub : ('##' + sub);
        if (vocab[cand] !== undefined) {
          matched = vocab[cand];
          break;
        }
        end--;
      }
      if (matched === null) {
        failed = true;
        break;
      }
      subIds.push(matched);
      start = end;
    }
    if (!failed && subIds.length > 0) {
      if (wCache.size < 2048) wCache.set(word, subIds);
      for (let i = 0; i < subIds.length; i++) ids.push(subIds[i]);
    } else if (unkId !== undefined) {
      if (wCache.size < 2048) wCache.set(word, unkId);
      ids.push(unkId);
    }
  }
  return ids;
}

export function embedText512(text) {
  if (!state.vectorReady || state.lowMemoryMode || !state.vocab || !state.scales || !state.shards.length) {
    return null;
  }
  const ids = tokenizeWordPiece(text);
  if (!ids.length) return null;

  const dim = state.dim;
  const maxId = state.scales.length;
  const rowsPerShard = state.rowsPerShard;
  const vec = new Float32Array(dim);
  let validCount = 0;

  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (id < 0 || id >= maxId) continue;
    const shardIdx = Math.floor(id / rowsPerShard);
    const shard = state.shards[shardIdx];
    if (!shard) continue;
    const localBase = (id - shardIdx * rowsPerShard) * dim;
    if (localBase + dim > shard.length) continue;
    const scale = state.scales[id];
    for (let d = 0; d < dim; d++) {
      vec[d] += shard[localBase + d] * scale;
    }
    validCount++;
  }

  if (validCount === 0) return null;
  let normSq = 0;
  for (let d = 0; d < dim; d++) normSq += vec[d] * vec[d];
  const invNorm = normSq > 1e-18 ? 1.0 / Math.sqrt(normSq) : 0;
  if (invNorm === 0) return null;
  for (let d = 0; d < dim; d++) vec[d] *= invNorm;
  return vec;
}
