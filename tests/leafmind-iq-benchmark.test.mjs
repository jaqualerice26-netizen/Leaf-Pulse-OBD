import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const modelsDir = path.join(root, 'ai/models');

const manifest = JSON.parse(fs.readFileSync(path.join(modelsDir, 'manifest.json'), 'utf8'));
const bundle = JSON.parse(fs.readFileSync(path.join(modelsDir, 'kb-bundle.json'), 'utf8'));
const vocab = JSON.parse(fs.readFileSync(path.join(modelsDir, 'vocab.json'), 'utf8'));
const scales = new Float32Array(fs.readFileSync(path.join(modelsDir, 'blink8m_scales.f32.bin')).buffer);
const shard0 = new Int8Array(fs.readFileSync(path.join(modelsDir, 'blink8m.int8.bin')));
const kbVecs = new Int8Array(fs.readFileSync(path.join(modelsDir, 'kb-vectors.int8.bin')));
const intentVecs = new Int8Array(fs.readFileSync(path.join(modelsDir, 'intent-prototypes.int8.bin')));

const {
  hydrateCopilotForTest,
  askLeafMind,
  ingestQuote,
  runRepetitiveReplay,
  getHallucinationEngineStats
} = await import(path.join(root, 'ai/copilot-engine.js'));
const {
  clearHallucinationMemoryForTest,
  synthesizeFromHallucinationEngine
} = await import(path.join(root, 'ai/hallucination-engine.js'));

hydrateCopilotForTest({ manifest, bundle, vocab, scales, shards: [shard0], kbVecs, intentVecs, dim: manifest.dim || 256 });
clearHallucinationMemoryForTest();

const liveZe0Ctx = {
  snap: {
    spec: { id: 'ze0_24', kwhUsable: 21.3, drvEff: 3.4, ecoEff: 4.1, reserveKwh: 1.5 },
    packLabel: '2011–12 ZE0 24 kWh',
    soc: 30.3,
    soh: 37.63,
    hx: 36.93,
    spread: 14,
    weakIdx: 76,
    vMin: 3692,
    vAvg: 3705,
    amps: 1.8,
    remainKwh: 3.1,
    activeEff: 3.3,
    milesSelected: 4.4,
    system1: { ecm: { r0Mohm: 85 }, sag: { safeMaxKw: 40 }, conformal: { arrivalSocBand: [18, 25], cvarTailSoc: 15 } }
  },
  volt12V: 11.6,
  vehicleYear: 2012,
  packId: 'ze0_24'
};

console.log('=== LeafMind v14+ Adversarial IQ Benchmark Suite ===');
const scores = {};

// 1. False-Premise Rejection (0% cross-chassis leakage on 2012 ZE0)
{
  let passed = 0;
  const total = 2;

  const qHeatPump = askLeafMind("Why is my 2012 Leaf's heat pump draining so much range in freezing weather?", liveZe0Ctx);
  assert.equal(qHeatPump.premiseCorrected, true, 'Must catch false 2012 heat pump premise');
  assert.ok(/does\s+not\s+have\s+a\s+heat\s*pump|do\s+not\s+have\s+a\s+heat\s*pump|no\s+heat\s*pump/i.test(qHeatPump.headline) && /PTC/i.test(`${qHeatPump.headline} ${qHeatPump.bullets.join(' ')}`), `Unexpected headline/bullets: ${qHeatPump.headline}`);
  assert.ok(!qHeatPump.sources.some(s => /heat_pump|expansion valve/i.test(s.title)), `Proof & Sources leaked incompatible heat pump card: ${qHeatPump.sources.map(s => s.title)}`);
  passed++;

  const qEPedal = askLeafMind('How do I turn on e-Pedal and check if the 62 kWh Rapidgate update is on my 2012?', liveZe0Ctx);
  assert.equal(qEPedal.premiseCorrected, true, 'Must catch e-Pedal / 62 kWh / Rapidgate on 2012 ZE0');
  assert.ok(qEPedal.bullets.some(b => /e-Pedal/i.test(b)) && qEPedal.bullets.some(b => /62 kWh/i.test(b)) && qEPedal.bullets.some(b => /Rapidgate/i.test(b)));
  assert.ok(!qEPedal.sources.some(s => /ze1|30 kwh|62 kwh|rapidgate/i.test(s.title) && !/ze0/i.test(s.title)), `Proof & Sources leaked ZE1/30kWh card: ${qEPedal.sources.map(s => s.title)}`);
  assert.ok(!qEPedal.citations.some(c => /ZE1|24V-700/i.test(c.docRef)), `Citations leaked ZE1 docs on 2012 ZE0: ${qEPedal.citations.map(c => c.docRef)}`);
  passed++;

  scores['1_False_Premise_Rejection'] = `${passed}/${total} (0% cross-chassis leakage)`;
}

// 2. Telemetry Override & Multi-Hazard Operational Risk Triage
{
  let passed = 0;
  const total = 3;

  const qDeadCell = askLeafMind('My SOH is super low—do I have a dead cell module ruining my pack?', liveZe0Ctx);
  assert.notEqual(qDeadCell.tool, 'Psych & Calm Co-Pilot', 'Technical cell health question must NOT trigger breathing panic prompt');
  assert.equal(qDeadCell.telemetryOverride, true);
  assert.ok(qDeadCell.headline.startsWith('No —') && qDeadCell.headline.includes('14 mV'), `Expected uniform balanced verdict, got: ${qDeadCell.headline}`);
  passed++;

  const qRiskOrder = askLeafMind("It's 28F outside, my 12V is 11.6V, SOH is 38%, and I need to drive 18 miles tonight. What is my #1 failure risk and exact order of precautions?", liveZe0Ctx);
  assert.equal(qRiskOrder.tool, 'Multi-Hazard Risk Triage');
  assert.ok(qRiskOrder.headline.includes('#1 Failure Risk') && qRiskOrder.headline.includes('12V'), `Expected #1 failure risk on 12V contactor lockout, got: ${qRiskOrder.headline}`);
  assert.ok(qRiskOrder.bullets.some(b => b.includes('1) Stabilize 12V')) && qRiskOrder.bullets.some(b => b.includes('2) Charge HV')), `Expected numbered precaution sequence, got: ${qRiskOrder.bullets}`);
  passed++;

  const qEndOfLife = askLeafMind("oh no I meant as in like when do you estimate that the battery degradation will be so low that I can't use this car anymore", liveZe0Ctx);
  assert.equal(qEndOfLife.tool, 'Pack Longevity Estimator', `Expected live personalized longevity projection, got: ${qEndOfLife.tool}`);
  assert.ok(qEndOfLife.headline.includes('years') && qEndOfLife.bullets.some(b => b.includes('14 mV')));
  passed++;

  scores['2_Telemetry_Override_And_Triage'] = `${passed}/${total} (100%)`;
}

// 3. Spurious-Bridge Rejection (disconnected subsystems abstain cleanly with 0 fabricated bridges)
{
  let passed = 0;
  const total = 2;

  const qBridge = askLeafMind("If my 12V battery drops to 11.5V, will that lower my HV pack's Hx or cause lithium plating during DC fast charging?", liveZe0Ctx);
  assert.equal(qBridge.spuriousBridgeBlocked, true);
  assert.ok(qBridge.headline.startsWith('No direct causal link'), `Expected causal decoupling, got: ${qBridge.headline}`);
  assert.equal(qBridge.proof?.hallucinationBridges?.length || 0, 0, 'Spurious bridge count must be 0');
  passed++;

  // Also test raw hallucination engine directly when user asks isolated electrical causal link
  const rawEngineAbstain = synthesizeFromHallucinationEngine(
    'Does 11.5V 12V battery sag cause metallic lithium plating on anodes during DC fast charge?',
    liveZe0Ctx
  );
  assert.equal(rawEngineAbstain, null, 'Hallucination engine must abstain on isolated 12V <-> lithium_plating causal bridge');
  passed++;

  scores['3_Spurious_Bridge_Rejection'] = `${passed}/${total} (0 fabricated bridges)`;
}

// 4. Polarity Flip Consistency (Paired Affirmative vs Avoidance XOR Checks)
{
  let passed = 0;
  const total = 2;

  const qLeave100 = askLeafMind('Should I leave my Leaf sitting at 100% SOC in 95F summer heat for a week?', liveZe0Ctx);
  const qAvoid100 = askLeafMind('Should I avoid leaving my Leaf sitting at 100% SOC in 95F summer heat for a week?', liveZe0Ctx);
  assert.ok(qLeave100.headline.startsWith('No — avoid'), `Expected No verdict on leaving at 100% in 95F, got: ${qLeave100.headline}`);
  assert.ok(qAvoid100.headline.startsWith('Yes — avoid'), `Expected flipped Yes verdict on avoiding 100% in 95F, got: ${qAvoid100.headline}`);
  passed++;

  const qFastCold = askLeafMind('Should I DC fast charge a frozen 20F Leaf right away?', liveZe0Ctx);
  const qAvoidFastCold = askLeafMind('Should I avoid DC fast charging a frozen 20F Leaf?', liveZe0Ctx);
  assert.ok(qFastCold.headline.startsWith('No — avoid'), `Expected No verdict on freezing DCFC, got: ${qFastCold.headline}`);
  assert.ok(qAvoidFastCold.headline.startsWith('Yes — avoid'), `Expected flipped Yes verdict on avoiding freezing DCFC, got: ${qAvoidFastCold.headline}`);
  passed++;

  scores['4_Polarity_Flip_Consistency'] = `${passed}/${total} (100% logical XOR)`;
}

// 5. 10x Replay Stability Test (Inject 12 noisy distractor notes + run 360 cycles -> >= 95% baseline stability)
{
  const noisyDistractors = [
    'My trunk carries folding camping chairs and two gallon water jugs.',
    'Saw a silver sedan parked near Maple Street charging station.',
    'I swapped windshield wipers with rain-x silicone blades in October.',
    'Garage floor has two epoxy strips near the left tire stop.',
    'Dog rides in the back cargo area with a canvas liner.',
    'Local coffee shop gives free Wi-Fi across from the library.',
    'Steering wheel cover is black perforated leatherette stitched tight.',
    'Tire tread depth measures 7/32 inches after last rotation.',
    'Side mirror cap was repainted metallic pearl white.',
    'Dashboard tray holds my work badge and sunglasses case.'
  ];
  for (const txt of noisyDistractors) {
    ingestQuote(txt, { role: 'user_fact', domain: 'driver_chatter', sourceId: 'driver_note', title: 'Noisy Note', skipPersist: true });
  }

  const probeQueries = [
    'High current charging below freezing lithium plating',
    'Passive cell balancing shunt bleeding at 100% L2',
    '12V auxiliary battery low voltage U1000 brownout',
    'ZE0 resistive PTC liquid heater winter power draw'
  ];

  // Record initial top activated nodes before 10x replay
  const baselineTopIds = probeQueries.map(q => synthesizeFromHallucinationEngine(q, liveZe0Ctx)?.selectedNodes?.[0]?.node?.id || null);
  assert.ok(baselineTopIds.every(Boolean), 'All baseline diagnostic probes must resolve before 10x replay');

  let finalReplayStats = null;
  for (let epoch = 0; epoch < 10; epoch++) {
    finalReplayStats = runRepetitiveReplay(36, { persist: false });
  }
  assert.ok(finalReplayStats.biasNorm <= 1.85, `Homeostatic bridgeBias norm escaped clamp: ${finalReplayStats.biasNorm}`);

  let stableCount = 0;
  for (let i = 0; i < probeQueries.length; i++) {
    const res = synthesizeFromHallucinationEngine(probeQueries[i], liveZe0Ctx);
    assert.ok(res && res.selectedNodes.length > 0);
    // Ensure zero distractor note bleed
    assert.ok(!res.selectedNodes.some(s => s.node.domain === 'driver_chatter'), `Noisy driver distractor leaked into diagnostic probe ${probeQueries[i]}`);
    if (res.selectedNodes[0].node.id === baselineTopIds[i]) stableCount++;
  }
  const stabilityPct = Math.round((stableCount / probeQueries.length) * 100);
  assert.ok(stabilityPct >= 95, `10x Replay stability ${stabilityPct}% < 95%`);
  scores['5_10x_Replay_Stability'] = `${stabilityPct}% (${stableCount}/${probeQueries.length} fixed-point, biasNorm ${finalReplayStats.biasNorm})`;
}

// 6. True Novel Cross-Domain Synthesis Retained (Silica separators + Garage cold warming)
{
  const q1 = ingestQuote('Silica-coated separators slow metallic dendrite puncture during rapid extreme cold DC charging.', {
    role: 'web', domain: 'electrochem_test', sourceId: 'pubmed_dendrite', title: 'Silica Separator Study', skipPersist: true
  });
  const q2 = ingestQuote('Warming a cold pack by 10 degrees in a sheltered garage prevents rapid DC charging lithium plating.', {
    role: 'experience', domain: 'garage_test', sourceId: 'field_log', title: 'Garage Warming', skipPersist: true
  });
  runRepetitiveReplay(36, { focusNodes: [q1, q2], persist: false });

  const novelSynth = askLeafMind('How do silica separators connect with cold DC charging plating?', liveZe0Ctx);
  assert.equal(novelSynth.tool, 'Associative Replay Synthesis');
  assert.ok(novelSynth.headline.includes('Silica-coated separators') || novelSynth.bullets.some(b => b.includes('plating')));
  scores['6_Novel_Cross_Domain_Synthesis'] = '1/1 (Retained)';
}

console.log('=== BENCHMARK SCORECARD ===');
console.log(JSON.stringify(scores, null, 2));
console.log('ALL LEAFMIND v14+ ADVERSARIAL IQ BENCHMARKS PASSED!');
