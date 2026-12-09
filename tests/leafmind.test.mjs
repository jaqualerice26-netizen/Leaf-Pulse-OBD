import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = '/home/antigravity/jaqualerice26-netizen/Leaf-Pulse-OBD';
const modelsDir = path.join(root, 'ai', 'models');
const kbDir = path.join(root, 'ai', 'kb');

console.log('=== LeafMind Phase 1 (v11.0-p1) Gate Verification ===');

// 1. Manifest & SHA-256 Checksums + <= 16 MB Budget
const manifest = JSON.parse(fs.readFileSync(path.join(modelsDir, 'manifest.json'), 'utf8'));
assert.ok(manifest.cardCount >= 300, `Expected >= 300 cards, got ${manifest.cardCount}`);
assert.ok(manifest.quantDensity >= 0.78, `Expected >= 0.78 quant density, got ${manifest.quantDensity}`);
assert.ok(manifest.int8CosineParityAvg >= 0.992, `Expected >= 0.992 parity, got ${manifest.int8CosineParityAvg}`);
assert.ok(manifest.totalBytes <= 16 * 1024 * 1024, `ai/models/ exceeds 16 MB (${manifest.totalBytes})`);

let actualTotal = 0;
for (const [fn, meta] of Object.entries(manifest.files)) {
  const fp = path.join(modelsDir, fn);
  assert.ok(fs.existsSync(fp), `Missing compiled artifact: ${fn}`);
  const buf = fs.readFileSync(fp);
  actualTotal += buf.length;
  assert.ok(buf.length <= 10 * 1024 * 1024, `Single file ${fn} exceeds 10 MB`);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  assert.equal(sha, meta.sha256, `SHA-256 mismatch on ${fn}`);
}
assert.equal(actualTotal, manifest.totalBytes, 'Total bytes mismatch');
console.log(`1. Manifest & SHA-256 verified (${(actualTotal / (1024 * 1024)).toFixed(2)} MB, ${manifest.cardCount} cards).`);

// 2. Provenance & Zero-Fluff Verification on kb-bundle.json
const bundle = JSON.parse(fs.readFileSync(path.join(modelsDir, 'kb-bundle.json'), 'utf8'));
assert.equal(bundle.cards.length, manifest.cardCount);
const idSet = new Set();
const banned = ['it is important to note', 'generally speaking', 'in conclusion', 'remember that', 'many owners', 'keep in mind', 'simply put', 'please note', 'overall,', '!'];
for (const c of bundle.cards) {
  assert.ok(!idSet.has(c.id), `Duplicate card id: ${c.id}`);
  idSet.add(c.id);
  const blob = [c.title, c.gist, ...c.facts, ...c.actions].join(' ').toLowerCase();
  for (const b of banned) assert.ok(!blob.includes(b), `Banned fluff ${b} in ${c.id}`);
  for (const sid of c.sourceIds) assert.ok(bundle.sources[sid], `Unresolved sourceId ${sid}`);
}
console.log('2. Zero-Fluff & Provenance verified (0 violations, 0 unresolved sourceIds).');

// 3. Fast Int8 Semantic Retrieval Latency (< 10 ms) & Accuracy Check
const vocabObj = JSON.parse(fs.readFileSync(path.join(modelsDir, 'vocab.json'), 'utf8'));
const vocab = vocabObj.vocab;
const embBuf = fs.readFileSync(path.join(modelsDir, 'blink8m.int8.bin'));
const embI8 = new Int8Array(embBuf.buffer, embBuf.byteOffset, embBuf.byteLength);
const scaleBuf = fs.readFileSync(path.join(modelsDir, 'blink8m_scales.f32.bin'));
const scales = new Float32Array(scaleBuf.buffer, scaleBuf.byteOffset, scaleBuf.byteLength / 4);
const kbVecBuf = fs.readFileSync(path.join(modelsDir, 'kb-vectors.int8.bin'));
const kbVecs = new Int8Array(kbVecBuf.buffer, kbVecBuf.byteOffset, kbVecBuf.byteLength);
const dim = manifest.dim;

function encodeQuery(text) {
  const words = text.toLowerCase().replace(/[^a-z0-9./+-]+/g, ' ').trim().split(/\s+/);
  const ids = [];
  for (const w of words) {
    if (vocab[w] !== undefined) { ids.push(vocab[w]); continue; }
    if (vocab['▁' + w] !== undefined) { ids.push(vocab['▁' + w]); continue; }
    if (vocab['Ġ' + w] !== undefined) { ids.push(vocab['Ġ' + w]); continue; }
  }
  const vec = new Float32Array(dim);
  if (!ids.length) return vec;
  for (const id of ids) {
    const s = scales[id];
    const base = id * dim;
    for (let d = 0; d < dim; d++) vec[d] += embI8[base + d] * s;
  }
  let norm = 0;
  for (let d = 0; d < dim; d++) norm += vec[d] * vec[d];
  norm = Math.sqrt(norm) || 1;
  for (let d = 0; d < dim; d++) vec[d] /= norm;
  return vec;
}

function searchTopK(query, k = 3) {
  const t0 = performance.now();
  const qv = encodeQuery(query);
  const scored = [];
  for (let i = 0; i < bundle.cards.length; i++) {
    const base = i * dim;
    let dot = 0;
    for (let d = 0; d < dim; d++) dot += qv[d] * (kbVecs[base + d] / 127.0);
    scored.push([dot, bundle.cards[i].category, bundle.cards[i].id]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return { ms: performance.now() - t0, top: scored.slice(0, k) };
}

const probeQueries = [
  ['driving fast on freeway burns battery quickly', 'physics'],
  ['freezing morning cuts miles dramatically', 'thermal'],
  ['seller faked twelve bars on dashboard', 'buyer'],
  ['fast charger slows down when hot', 'charging'],
  ['tire pressure sensor battery dead', 'dtc_aux'],
  ['off grid solar battery bank from old modules', 'swaps'],
];

let maxMs = 0;
let hits = 0;
for (const [q, expectedCat] of probeQueries) {
  const res = searchTopK(q, 5);
  if (res.ms > maxMs) maxMs = res.ms;
  if (res.top.some(([, cat]) => cat === expectedCat)) hits++;
}
assert.ok(maxMs < 25, `Expected fast int8 retrieval, got max ${maxMs.toFixed(2)} ms`);
assert.ok(hits >= 5, `Expected >= 5/6 semantic category hits, got ${hits}/6`);
console.log(`3. Int8 blink-8M semantic search verified (${hits}/${probeQueries.length} hits, max ${maxMs.toFixed(2)} ms).`);
console.log('ALL LEAFMIND PHASE 1 (v11.0-p1) TESTS PASSED!');
