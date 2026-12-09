// LeafPulse v11.0-p2 — Head 5: 10,048-Bit HDC Episodic Memory (Uint32Array(314), 1,256 bytes)
// Thermometer-coded level chains + XOR role binding + SWAR popcount32 Hamming search (< 0.5 ms over 400 episodes).

export const HDC_WORDS = 314;
export const HDC_BITS = HDC_WORDS * 32; // 10,048 bits

function xorshift32(seed) {
  let x = seed >>> 0 || 2463534242;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return x >>> 0;
  };
}

function makeRoleVec(seed) {
  const rng = xorshift32(seed);
  const v = new Uint32Array(HDC_WORDS);
  for (let i = 0; i < HDC_WORDS; i++) v[i] = rng();
  return v;
}

// 16-level thermometer chain: adjacent levels share ~93.75% of bits (smooth similarity)
function makeLevelChain(seed, levels = 16) {
  const rng = xorshift32(seed);
  const chain = [new Uint32Array(HDC_WORDS)];
  for (let i = 0; i < HDC_WORDS; i++) chain[0][i] = rng();
  const flipsPerStep = Math.floor(HDC_BITS / levels);
  for (let l = 1; l < levels; l++) {
    const next = chain[l - 1].slice();
    for (let f = 0; f < flipsPerStep; f++) {
      const bitIdx = ((l - 1) * flipsPerStep + f) % HDC_BITS;
      next[bitIdx >>> 5] ^= (1 << (bitIdx & 31));
    }
    chain.push(next);
  }
  return chain;
}

const ROLES = {
  tempF: makeRoleVec(0x1011),
  speedMph: makeRoleVec(0x2022),
  gradePct: makeRoleVec(0x3033),
  soc: makeRoleVec(0x4044),
  spread: makeRoleVec(0x5055)
};

const LEVELS = {
  tempF: makeLevelChain(0xA011, 16),
  speedMph: makeLevelChain(0xB022, 16),
  gradePct: makeLevelChain(0xC033, 16),
  soc: makeLevelChain(0xD044, 16),
  spread: makeLevelChain(0xE055, 16)
};

export function popcount32(x) {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24;
}

export function hammingSimilarity(a, b) {
  let diff = 0;
  for (let i = 0; i < HDC_WORDS; i++) {
    diff += popcount32(a[i] ^ b[i]);
  }
  return 1.0 - (diff / HDC_BITS);
}

function quantizeLevel(val, lo, hi, levels = 16) {
  const norm = Math.max(0, Math.min(0.999, (val - lo) / Math.max(1e-6, hi - lo)));
  return Math.floor(norm * levels);
}

export function encodeEpisodeHv(obs) {
  const bound = [];
  const add = (key, val, lo, hi) => {
    if (val === null || val === undefined || !Number.isFinite(val)) return;
    const lvl = LEVELS[key][quantizeLevel(val, lo, hi)];
    const role = ROLES[key];
    const tmp = new Uint32Array(HDC_WORDS);
    for (let i = 0; i < HDC_WORDS; i++) tmp[i] = lvl[i] ^ role[i];
    bound.push(tmp);
  };
  add('tempF', obs.tempF, 0, 110);
  add('speedMph', obs.speedMph, 0, 80);
  add('gradePct', obs.gradePct, -12, 12);
  add('soc', obs.soc, 0, 100);
  add('spread', obs.spread, 0, 160);

  const out = new Uint32Array(HDC_WORDS);
  const k = bound.length;
  if (!k) return out;
  if (k === 1) { out.set(bound[0]); return out; }
  if (k === 2) {
    for (let w = 0; w < HDC_WORDS; w++) out[w] = (bound[0][w] | bound[1][w]) >>> 0;
    return out;
  }
  if (k === 3) {
    const a = bound[0], b = bound[1], c = bound[2];
    for (let w = 0; w < HDC_WORDS; w++) out[w] = ((a[w] & b[w]) | (b[w] & c[w]) | (a[w] & c[w])) >>> 0;
    return out;
  }
  // Word-parallel ripple adder for k = 4 or 5 (3-bit vertical counter across 32 bits simultaneously)
  for (let w = 0; w < HDC_WORDS; w++) {
    let s0 = 0, s1 = 0, s2 = 0;
    for (let i = 0; i < k; i++) {
      const x = bound[i][w];
      const c0 = s0 & x;
      s0 ^= x;
      const c1 = s1 & c0;
      s1 ^= c0;
      s2 |= c1;
    }
    // Majority for k=5 is count >= 3: s2 | (s1 & s0); for k=4 is count >= 2: s2 | s1
    out[w] = (k === 5 ? (s2 | (s1 & s0)) : (s2 | s1)) >>> 0;
  }
  return out;
}

export function createHdcMemory(maxEpisodes = 400) {
  return { maxEpisodes, episodes: [] };
}

export function addHdcEpisode(mem, obs, meta = {}) {
  const hv = encodeEpisodeHv(obs);
  mem.episodes.push({ hv, meta, ts: Date.now() });
  if (mem.episodes.length > mem.maxEpisodes) mem.episodes.shift();
  return hv;
}

export function queryHdcAnalogues(mem, obs, topK = 3) {
  const qv = encodeEpisodeHv(obs);
  if (!mem.episodes.length) return { novelty: 1.0, analogues: [] };
  const scored = [];
  for (let i = 0; i < mem.episodes.length; i++) {
    const sim = hammingSimilarity(qv, mem.episodes[i].hv);
    scored.push({ sim, meta: mem.episodes[i].meta });
  }
  scored.sort((a, b) => b.sim - a.sim);
  const top = scored.slice(0, topK);
  const bestSim = top[0] ? top[0].sim : 0.5;
  // Random orthogonal vectors have sim ~0.50; exact match = 1.0
  const novelty = Math.round(Math.max(0, Math.min(1, (1.0 - bestSim) * 2.0)) * 100) / 100;
  return { novelty, analogues: top };
}
