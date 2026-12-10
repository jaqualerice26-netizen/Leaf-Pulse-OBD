import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modelsDir = path.join(root, 'ai', 'models');

console.log('=== LeafMind Max Core (v10.2.0) Neural & Symbolic Verification Suite ===');

// 1. SHA-256 Checksums, Single-File blink-8M & Hard Size Budgets (<= 16 MB total, <= 10 MB per file)
const manifest = JSON.parse(fs.readFileSync(path.join(modelsDir, 'manifest.json'), 'utf8'));
assert.equal(manifest.dim, 256, `Expected 256-dim blink-8M embeddings, got ${manifest.dim}`);
assert.equal(manifest.numShards, 1, `Expected 1 blink8m.int8.bin shard, got ${manifest.numShards}`);
assert.ok(manifest.cardCount >= 300, `Expected >= 300 cards, got ${manifest.cardCount}`);
assert.ok(manifest.intentPrototypeCount >= 160, `Expected >= 160 intent prototypes, got ${manifest.intentPrototypeCount}`);
assert.ok(manifest.quantDensity >= 0.78, `Expected >= 0.78 quant density, got ${manifest.quantDensity}`);
assert.ok(manifest.maxPairwiseCosine < 0.88, `Expected max pairwise cosine < 0.88, got ${manifest.maxPairwiseCosine}`);
assert.ok(manifest.int8CosineParityAvg >= 0.992, `Expected >= 0.992 int8 cosine parity, got ${manifest.int8CosineParityAvg}`);
assert.ok(manifest.totalBytes <= 16 * 1024 * 1024, `ai/models/ exceeds 16 MB (${manifest.totalBytes})`);

let actualTotal = 0;
for (const [fn, meta] of Object.entries(manifest.files)) {
  const fp = path.join(modelsDir, fn);
  assert.ok(fs.existsSync(fp), `Missing compiled artifact: ${fn}`);
  const buf = fs.readFileSync(fp);
  actualTotal += buf.length;
  assert.ok(buf.length <= 10 * 1024 * 1024, `Single file ${fn} exceeds 10 MB (${buf.length})`);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  assert.equal(sha, meta.sha256, `SHA-256 mismatch on ${fn}`);
}
assert.equal(actualTotal, manifest.totalBytes, 'Total bytes mismatch against manifest.json');
console.log(`1. Manifest, blink-8M & SHA-256 verified (${(actualTotal / (1024 * 1024)).toFixed(2)} MB, ${manifest.cardCount} cards, ${manifest.intentPrototypeCount} prototypes).`);

// 2. Zero-Fluff, Provenance & Pairwise Cosine Dedup Verification on kb-bundle.json
const bundle = JSON.parse(fs.readFileSync(path.join(modelsDir, 'kb-bundle.json'), 'utf8'));
assert.equal(bundle.cards.length, manifest.cardCount);
const kbVecBuf = fs.readFileSync(path.join(modelsDir, 'kb-vectors.int8.bin'));
const kbVecs = new Int8Array(kbVecBuf.buffer, kbVecBuf.byteOffset, kbVecBuf.byteLength);

const idSet = new Set();
const bannedRe = /\b(it is important to note|generally speaking|in conclusion|remember that|many owners find|many owners|as you can see|overall,|simply put|keep in mind|please note)\b/i;
const quantRe = /(\d|0x[0-9a-fA-F]+|\b[PCBU][0-9A-F]{4}\b|\b2[12][0-9A-F]{2}\b|\b\d{2}V-\d{3}\b|\bNTB\d{2}-\d{3}\b|\bkWh\b|\bmV\b|\bAh\b|\bSOH\b|\bHx\b|\bPSI\b|\bkm\/h\b|\bmph\b|\bWh\/mi\b)/;

let totalFacts = 0;
let quantFacts = 0;
for (const c of bundle.cards) {
  assert.ok(!idSet.has(c.id), `Duplicate card id: ${c.id}`);
  idSet.add(c.id);
  const blob = [c.title, c.gist, ...c.facts, ...c.actions].join(' ');
  assert.ok(!blob.includes('!'), `Exclamation mark in ${c.id}`);
  assert.ok(!bannedRe.test(blob), `Banned fluff phrase in ${c.id}`);
  assert.ok(c.gist.split(/\s+/).length <= 28, `gist > 28 words in ${c.id}`);
  assert.ok(c.facts.length >= 2 && c.facts.length <= 6, `facts count out of 2..6 in ${c.id}`);
  for (const f of c.facts) {
    totalFacts++;
    if (quantRe.test(f)) quantFacts++;
    assert.ok(f.split(/\s+/).length <= 26, `fact > 26 words in ${c.id}`);
  }
  assert.ok(c.actions.length >= 1 && c.actions.length <= 4, `actions count out of 1..4 in ${c.id}`);
  for (const a of c.actions) assert.ok(a.split(/\s+/).length <= 20, `action > 20 words in ${c.id}`);
  assert.ok(typeof c.triggers === 'object' && !Array.isArray(c.triggers), `triggers must be object in ${c.id}`);
  for (const sid of c.sourceIds) assert.ok(bundle.sources[sid], `Unresolved sourceId ${sid} in ${c.id}`);
}
const density = quantFacts / totalFacts;
assert.ok(density >= 0.78, `Quantitative density ${density} < 0.78`);

// Pairwise cosine dedup check (< 0.88)
const N = bundle.cards.length;
const dim = manifest.dim;
let maxCos = -1;
for (let i = 0; i < N; i++) {
  const b1 = i * dim;
  for (let j = i + 1; j < N; j++) {
    const b2 = j * dim;
    let dot = 0;
    for (let d = 0; d < dim; d++) dot += (kbVecs[b1 + d] / 127.0) * (kbVecs[b2 + d] / 127.0);
    if (dot > maxCos) maxCos = dot;
    assert.ok(dot < 0.88, `Duplicate pair >= 0.88: ${bundle.cards[i].id} ~ ${bundle.cards[j].id} (${dot.toFixed(3)})`);
  }
}
console.log(`2. Linter verified: ${N} cards, ${(density * 100).toFixed(1)}% quant density, 0 fluff, 0 dups (max cos ${maxCos.toFixed(4)}).`);

// 3. Hydrate Pure-JS 256-dim blink-8M Embedder & Run 25-Query Zero-Keyword-Overlap Retrieval Benchmark
const { hydrateEmbedderFromBuffers, embedText512, trimEmbedderMemory } = await import(path.join(root, 'ai/embedder.js'));
const { hybridRetrieve } = await import(path.join(root, 'ai/retriever.js'));

const vocabObj = JSON.parse(fs.readFileSync(path.join(modelsDir, 'vocab.json'), 'utf8'));
const scaleBuf = fs.readFileSync(path.join(modelsDir, 'blink8m_scales.f32.bin'));
const scales = new Float32Array(scaleBuf.buffer, scaleBuf.byteOffset, scaleBuf.byteLength / 4);
const intentBuf = fs.readFileSync(path.join(modelsDir, 'intent-prototypes.int8.bin'));
const intentVecs = new Int8Array(intentBuf.buffer, intentBuf.byteOffset, intentBuf.byteLength);
const shards = manifest.shards.map((s) => {
  const sb = fs.readFileSync(path.join(modelsDir, s.file));
  return new Int8Array(sb.buffer, sb.byteOffset, sb.byteLength);
});

hydrateEmbedderFromBuffers({ manifest, bundle, vocab: vocabObj, scales, shards, kbVecs, intentVecs, dim });

const zeroOverlapQueries = [
  ['cruising fast down the interstate drains battery miles quickly', ['physics']],
  ['ascending a tall mountain pass drains extra electricity', ['physics']],
  ['capturing kinetic energy coasting down a steep hill', ['physics']],
  ['driving through heavy rainstorm on wet pavement hurts distance', ['physics', 'range']],
  ['subfreezing january commute shrinks travel distance', ['thermal']],
  ['warming seat cushions uses tiny power compared to blowing hot air', ['thermal']],
  ['warming up interior while tethered to garage wall outlet', ['thermal']],
  ['freezing morning eliminates regenerative braking dots on dash', ['physics', 'thermal']],
  ['dashboard suddenly loses power and shows tortoise icon on incline', ['reserves']],
  ['one tired pouch drops voltage dramatically when flooring accelerator', ['reserves']],
  ['bleeding tiny milliamps across top charged cells overnight', ['reserves']],
  ['desert summer sunshine ages air cooled battery packs faster', ['degradation', 'thermal', 'generations']],
  ['plugging into high power fast stations multiple times daily accelerates wear', ['degradation']],
  ['leaving vehicle parked fully topped at 100 percent all summer', ['degradation']],
  ['federal safety notice for 2021 vehicles catching fire during quick charging', ['recalls']],
  ['clicking metallic sound from front wheel spline when taking off', ['recalls']],
  ['software bug on 2016 medium pack showing fake missing bars', ['recalls', 'generations']],
  ['ordinary household wall outlet trickle charging wastes power on overhead', ['charging']],
  ['second quick charge on summer highway trip crawls at twenty kilowatts', ['charging']],
  ['orange safety disconnect plug under rear seat not latched properly', ['dtc_hv']],
  ['high voltage leaking into metal chassis from air conditioning compressor', ['dtc_hv']],
  ['weak little lead acid battery under hood triggers bogus network errors', ['dtc_aux']],
  ['older 2011 model hides battery controller on separate diagnostic pins', ['can_hw']],
  ['unscrupulous dealer wiped battery computer to display twelve full bars', ['buyer']],
  ['repurposing retired electric car modules for home solar storage bank', ['swaps']]
];

// Warmup JIT & inverted index
for (let w = 0; w < 3; w++) hybridRetrieve('warmup battery range test cold winter sag', {}, { topK: 3 });

let hitCount = 0;
let maxLatencyMs = 0;
let totalLatencyMs = 0;
for (const [q, expectedCats] of zeroOverlapQueries) {
  const t0 = performance.now();
  const top3 = hybridRetrieve(q, {}, { topK: 3 });
  const elapsed = performance.now() - t0;
  totalLatencyMs += elapsed;
  if (elapsed > maxLatencyMs) maxLatencyMs = elapsed;
  if (top3.some(item => expectedCats.includes(item.card.category))) {
    hitCount++;
  }
}
const avgLatencyMs = totalLatencyMs / zeroOverlapQueries.length;
const hitRate = hitCount / zeroOverlapQueries.length;
assert.ok(hitRate >= 0.94, `25-query Top-3 Hit Rate ${(hitRate * 100).toFixed(1)}% < 94% (${hitCount}/25)`);
assert.ok(avgLatencyMs < 5.0, `Average query latency ${avgLatencyMs.toFixed(2)} ms >= 5 ms`);
assert.ok(maxLatencyMs < 15.0, `Peak query jitter ${maxLatencyMs.toFixed(2)} ms >= 15 ms`);
console.log(`3. 25-Query Zero-Keyword-Overlap Top-3 Hit Rate: ${hitCount}/25 (${(hitRate * 100).toFixed(1)}%), avg ${avgLatencyMs.toFixed(2)} ms, max ${maxLatencyMs.toFixed(2)} ms.`);

// 4. Online Micro-MLP Convergence (>= 50% MAE drop on 25 winter/hill trips + strict +/-0.35 clamp)
const {
  createPhysicsMlpWeights,
  forwardPhysicsMlp,
  predictPhysicsGuidedWhPerMi,
  trainPhysicsMlpHuber,
  simulateSpeedStepTable
} = await import(path.join(root, 'ai/physics-net.js'));

{
  const w = createPhysicsMlpWeights();
  // Trip 0 output must be 0 residual; extreme input spike must clamp strictly within [-0.35, +0.35]
  assert.equal(forwardPhysicsMlp(w, new Float32Array(14).fill(1.0)), 0, 'Trip 0 residual must equal 0.0');

  const synthTrips = Array.from({ length: 25 }, (_, idx) => {
    const speedMph = 48 + (idx % 5) * 3;
    const gradePct = 2.0 + (idx % 3) * 0.8;
    const tempF = 24 + (idx % 4) * 3;
    const hvacKw = 2.2;
    const physIn = { speedMph, gradePct, hvacKw, tempF };
    const base = predictPhysicsGuidedWhPerMi(null, physIn).baseWhPerMi;
    // True car burns +22% more than uncalibrated base physics due to winter tires & roof rack
    const actualWh = base * 1.22;
    return { physIn, actualWh };
  });

  const evalMae = (weights) => {
    let errSum = 0;
    for (const t of synthTrips) {
      const p = predictPhysicsGuidedWhPerMi(weights, t.physIn).predWhPerMi;
      errSum += Math.abs(p - t.actualWh);
    }
    return errSum / synthTrips.length;
  };

  const initialMae = evalMae(w);
  for (const t of synthTrips) {
    trainPhysicsMlpHuber(w, t.physIn, t.actualWh, { miles: 8.5, kwh: 3.1 });
  }
  const finalMae = evalMae(w);
  const maeDropRatio = (initialMae - finalMae) / initialMae;
  assert.ok(maeDropRatio >= 0.50, `Expected >= 50% Micro-MLP MAE drop, got ${(maeDropRatio * 100).toFixed(1)}% (${initialMae.toFixed(1)} -> ${finalMae.toFixed(1)} Wh/mi)`);

  // Verify strict +/-0.35 clamp even after aggressive weight push
  const extremeOut = forwardPhysicsMlp(w, new Float32Array(14).fill(500.0));
  assert.ok(extremeOut >= -0.35 && extremeOut <= 0.35, `Residual ${extremeOut} escaped +/-0.35 clamp`);

  // Speed step simulator monotonicity (45 mph arrives with higher SOC than 65 mph)
  const table = simulateSpeedStepTable({ distanceMi: 35, remainKwh: 15, healthCapKwh: 21.3, socPct: 75, weights: w });
  assert.equal(table.length, 3);
  assert.ok(table[0].arrivalSocPct > table[1].arrivalSocPct && table[1].arrivalSocPct > table[2].arrivalSocPct);
  console.log(`4. Micro-MLP convergence verified: MAE dropped ${(maeDropRatio * 100).toFixed(1)}% (${initialMae.toFixed(1)} -> ${finalMae.toFixed(1)} Wh/mi), +/-35% clamp intact.`);
}

// 5. Causal Diagnostic Graph Top-1 Accuracy Across 8 Edge Cases + Cell Anomaly Z-Score + VIN Ledger Slope
const { evaluateDiagnosticGraph } = await import(path.join(root, 'ai/diagnostic-graph.js'));
const { evaluateCellAnomalies } = await import(path.join(root, 'ai/cell-anomaly-net.js'));
const { computeSohSlopeVsGeotab, recordSessionSnapshotToLedger, clearMemoryLedgersForTest } = await import(path.join(root, 'ai/memory-store.js'));
const { askLeafMind } = await import(path.join(root, 'ai/brain.js'));

{
  const edgeCases = [
    [{ soh: 92, hx: 54, spread: 25 }, 'bms_reset_tamper'],
    [{ activeDtcs: ['P0AA6', 'P312F'], volt12V: 12.6 }, 'hv_isolation_fault_p312f'],
    [{ volt12V: 11.4, activeDtcs: ['U1000'] }, '12v_brownout_cascade'],
    [{ vMin: 3045, weakIdx: 29, spread: 95 }, 'turtle_imminent_low_vmin'],
    [{ activeDtcs: ['P31E7'], volt12V: 12.5 }, 'hv_interlock_p31e7'],
    [{ vehicleYear: 2021, soh: 89, hx: 88 }, 'recall_25v655'],
    [{ vehicleYear: 2026, soh: 99, hx: 99 }, 'recall_26v188'],
    [{ vehicleYear: 2014, frameLen: 53, ah: 112 }, 'pack_swap_ze1_in_aze0']
  ];

  for (const [ctx, expectedTopId] of edgeCases) {
    const res = evaluateDiagnosticGraph(ctx);
    assert.ok(res.length > 0, `Expected hypothesis for ${expectedTopId}`);
    assert.equal(res[0].id, expectedTopId, `Expected Top-1 ${expectedTopId}, got ${res[0].id}`);
  }

  // 96-Cell Z-score > 2.8 sigma & >= 3 session persistence
  clearMemoryLedgersForTest();
  const cells = new Array(96).fill(3850);
  cells[41] = 3785; // Cell #42 weak outlier (-65 mV)
  for (let s = 0; s < 3; s++) {
    const ca = evaluateCellAnomalies(cells, 65, {});
    recordSessionSnapshotToLedger('1N4AZ0CP9FC300111', {
      soh: 82 - s * 1.5,
      hx: 76,
      outlierCells: ca.outliers,
      vehicleYear: 2015,
      packId: 'aze0_24',
      now: Date.now() - (2 - s) * 180 * 24 * 3600 * 1000,
      forceNewSession: true
    });
  }
  const ledger = recordSessionSnapshotToLedger('1N4AZ0CP9FC300111', {});
  const finalAnom = evaluateCellAnomalies(cells, 65, ledger.weakCellCounts);
  assert.equal(finalAnom.outliers[0].cell, 42);
  assert.ok(finalAnom.outliers[0].zScore <= -2.8);
  assert.equal(finalAnom.persistentWeakCells[0].cell, 42);
  assert.ok(finalAnom.persistentWeakCells[0].sessionsFlagged >= 3);

  const slope = computeSohSlopeVsGeotab(ledger.sohHistory, 2015, 'aze0_24');
  assert.equal(slope.method, 'linear_regression');
  assert.ok(slope.lossPctPerYr > 2.5);

  // Zero-Fluff Synthesizer + Citations check + Low-Memory BM25 Fallback check
  const ans = askLeafMind('Can I make a 35 mile highway trip at 65 mph in 25F cold?', {
    snap: { soc: 62, soh: 79, hx: 74, remainKwh: 10.4, healthCapKwh: 16.8, milesSelected: 34, activeEff: 3.3, spread: 24, avgF: 25, spec: { id: 'aze0_24', reserveKwh: 1.15 } },
    vehicleVin: '1N4AZ0CP9FC300111'
  });
  assert.ok(ans.headline.length > 10 && !/hello|sure|here is/i.test(ans.headline));
  assert.ok(Array.isArray(ans.speedTable) && ans.speedTable.length === 3);
  assert.ok(ans.citations.length > 0, 'Expected resolved primary citations from sources.json');

  // Low-memory trim fallback to BM25 + triggers
  trimEmbedderMemory();
  const lowMemAns = askLeafMind('P0AA6 high voltage isolation fault', {});
  assert.equal(lowMemAns.mode, 'bm25_lowmem');
  assert.ok(lowMemAns.sources.length > 0);
  // Restore vector shards
  hydrateEmbedderFromBuffers({ manifest, bundle, vocab: vocabObj, scales, shards, kbVecs, intentVecs });

  console.log('5. Causal Graph (8/8 Top-1), 96-Cell Z-Score, VIN SOH Regression, Synthesizer & Low-Memory Fallback verified.');
}

console.log('ALL LEAFMIND MAX CORE (v10.2.0) TESTS PASSED!');
