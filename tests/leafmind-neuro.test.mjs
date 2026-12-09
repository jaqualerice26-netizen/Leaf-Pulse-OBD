import assert from 'node:assert/strict';
import path from 'node:path';

const root = '/home/antigravity/jaqualerice26-netizen/Leaf-Pulse-OBD';
const { createSystem1State, tickSystem1 } = await import(path.join(root, 'ai/system1.js'));
const { createGradeFusionState, updateGradeFusion } = await import(path.join(root, 'ai/grade-fusion.js'));
const { createConformalState, updateConformalAci, predictArrivalBandAndCvar } = await import(path.join(root, 'ai/conformal-risk.js'));
const { createElectrochemState, tickElectrochemLab } = await import(path.join(root, 'ai/electrochem-lab.js'));
const { createHdcMemory, addHdcEpisode, queryHdcAnalogues } = await import(path.join(root, 'ai/hdc-memory.js'));

console.log('=== LeafMind Phase 2 (v11.0-p2) System 1 Neuro-Physics Gate ===');

// 1. tickSystem1() latency < 1.5 ms/tick + irregular 0.5-12s gap zero-NaN CfC + 2-RC
{
  const s1 = createSystem1State();
  const cells = new Array(96).fill(3820);
  cells[14] = 3760;
  let now = Date.now();
  const gaps = [500, 12000, 700, 8500, 1000, 4000, 500, 1000];
  let sumMs = 0, cnt = 0;
  for (let i = 0; i < 60; i++) {
    now += gaps[i % gaps.length];
    const t0 = performance.now();
    const out = tickSystem1(s1, {
      speedKph: 65, volts: 366 - (i % 2) * 3, amps: 35 + (i % 2) * 25,
      soc: 72, avgF: 64, heaterW: 0, acW: 400, spread: 60, vAvg: 3819, cells
    }, { pressureHpa: 1013.2 - i * 0.01, gravY: 0.2, gravZ: 9.8 }, now);
    const dt = performance.now() - t0;
    if (i >= 10) { sumMs += dt; cnt++; }
    assert.ok(Number.isFinite(out.ecm.r0Mohm) && Number.isFinite(out.ecm.vOcvEst));
    for (let k = 0; k < 16; k++) assert.ok(Number.isFinite(s1.cfc.h[k]), 'CfC must never emit NaN');
  }
  const avgMs = sumMs / Math.max(1, cnt);
  assert.ok(avgMs < 1.5, `Expected tickSystem1() < 1.5 ms, got ${avgMs.toFixed(3)} ms`);
  console.log(`1. tickSystem1() latency & CfC/2-RC gap stability verified (avg ${avgMs.toFixed(3)} ms).`);
}

// 2. Barometer + IMU rejects +0.35 hPa cabin door spike with < 0.4 deg grade error
{
  const gf = createGradeFusionState();
  let now = Date.now();
  for (let i = 0; i < 10; i++) {
    now += 500;
    updateGradeFusion(gf, { pressureHpa: 1013.25, gravY: 0.0, gravZ: 9.81 }, 15, null, now);
  }
  now += 500;
  const spiked = updateGradeFusion(gf, { pressureHpa: 1013.60, gravY: 0.0, gravZ: 9.81 }, 15, null, now);
  const gradeDeg = Math.abs(Math.atan(spiked.gradePct / 100) * 180 / Math.PI);
  assert.ok(gradeDeg < 0.4, `Door spike leaked into grade: ${gradeDeg.toFixed(2)} deg`);
  console.log(`2. Baro+IMU door-spike rejection verified (${gradeDeg.toFixed(3)} deg error).`);
}

// 3. Conformal ACI coverage within [85%, 95%] across +25% winter step-shift & cvarTailSoc <= band[0]
{
  const cf = createConformalState();
  let covered = 0;
  const N = 160;
  for (let i = 0; i < N; i++) {
    const trueErr = i < 40 ? (0.04 + (i % 5) * 0.01) : (0.25 + (i % 5) * 0.015);
    const res = updateConformalAci(cf, 1.0, 1.0 + trueErr, 1.0);
    if (i >= 60 && res.covered) covered++;
  }
  const covRate = covered / (N - 60);
  assert.ok(covRate >= 0.85 && covRate <= 0.96, `Expected ACI coverage in [0.85, 0.96], got ${covRate.toFixed(2)}`);
  const band = predictArrivalBandAndCvar(cf, 60, 20, 0.1);
  assert.ok(band.cvarTailSoc <= band.arrivalSocBand[0], `cvarTailSoc (${band.cvarTailSoc}) must be <= band[0] (${band.arrivalSocBand[0]})`);
  console.log(`3. Conformal ACI & CVaR verified (coverage ${(covRate * 100).toFixed(1)}%, band [${band.arrivalSocBand}], CVaR ${band.cvarTailSoc}%).`);
}

// 4. Passive AC dQ/dV excludes CV tail and recovers IC peak within +/-15 mV
{
  const ec = createElectrochemState();
  let now = Date.now();
  const truePeakMv = 3760;
  // Simulate steady -16 A CC charge from 3550 to 3950 mV with strong Gaussian dQ/dV peak at 3760 mV
  for (let mv = 3550; mv <= 3950; mv += 10) {
    const dwellSec = Math.round(12 + 45 * Math.exp(-Math.pow((mv - truePeakMv) / 35, 2)));
    now += dwellSec * 1000;
    tickElectrochemLab(ec, { amps: -16.0, avgCellMv: mv, isCharging: true }, now);
  }
  // Simulate CV taper (< 82% of 16 A = < 13.1 A) at 4050 mV -> must be excluded
  now += 60000;
  const peak = tickElectrochemLab(ec, { amps: -6.0, avgCellMv: 4050, isCharging: true }, now);
  assert.ok(peak && Math.abs(peak.peakMv - truePeakMv) <= 15, `Expected IC peak near ${truePeakMv} mV, got ${peak?.peakMv}`);
  console.log(`4. Passive AC dQ/dV IC peak verified (${peak.peakMv} mV vs true ${truePeakMv} mV).`);
}

// 5. HDC 300-episode query runs < 2 ms with Top-3 analogue recall > 0.50
{
  const mem = createHdcMemory(400);
  for (let i = 0; i < 300; i++) {
    addHdcEpisode(mem, {
      tempF: 20 + (i % 80), speedMph: 25 + (i % 45), gradePct: -4 + (i % 10),
      soc: 30 + (i % 60), spread: 15 + (i % 60)
    }, { idx: i });
  }
  const target = { tempF: 36, speedMph: 45, gradePct: 4, soc: 50, spread: 55 };
  addHdcEpisode(mem, target, { idx: 'exact_cold_climb' });

  queryHdcAnalogues(mem, target, 3); // V8 JIT warmup
  const t0 = performance.now();
  const q = queryHdcAnalogues(mem, target, 3);
  const ms = performance.now() - t0;
  assert.ok(ms < 2.0, `Expected HDC 300-episode query < 2 ms, got ${ms.toFixed(3)} ms`);
  assert.ok(q.analogues[0].sim > 0.50 && q.analogues[0].meta.idx === 'exact_cold_climb');
  console.log(`5. 10,048-bit HDC 300-episode search verified (${ms.toFixed(3)} ms, top sim ${q.analogues[0].sim.toFixed(3)}).`);
}

// === Phase 3 (v11.0-p3): Bounded Vault, Charge-Gated Sleep EWC + Holdout Gate & Causal Brain ===
console.log('=== LeafMind Phase 3 (v11.0-p3) Sleep EWC, Holdout Gate & Vault ===');
{
  const { createPhysicsMlpWeights } = await import(path.join(root, 'ai/physics-net.js'));
  const { computeHoldoutMae, computeEwcFisher, runSleepConsolidation } = await import(path.join(root, 'ai/sleep-consolidator.js'));
  const { createBoundedVault, vaultPut, COMPARTMENT_CAPS } = await import(path.join(root, 'ai/memory-store.js'));
  const { exportGroundedContextPacket } = await import(path.join(root, 'ai/brain.js'));

  const makeSample = (tempNorm, targetRes) => ({
    features14: [0.6, 0.1, tempNorm, 0.2, 0.7, 0.4, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.05, 0.0],
    targetResidual: targetRes
  });
  const summerHoldout = Array.from({ length: 12 }, () => makeSample(0.4, -0.05));
  const winterDrives = Array.from({ length: 30 }, () => makeSample(-0.8, 0.18));
  const poisonedBatch = Array.from({ length: 20 }, () => makeSample(0.4, 0.35));

  // Unplugged guard must refuse to mutate weights
  const w0 = createPhysicsMlpWeights();
  const unp = runSleepConsolidation({ activeWeights: w0, newClips: winterDrives, holdoutSet: summerHoldout, isCharging: false });
  assert.equal(unp.promoted, false);
  assert.equal(unp.reason, 'unplugged');

  // Train anchor on summer, then consolidate 30 winter drives with EWC -> summer MAE stays bounded
  const summerTrain = runSleepConsolidation({ activeWeights: w0, newClips: summerHoldout, holdoutSet: summerHoldout, isCharging: true });
  assert.equal(summerTrain.promoted, true);
  const anchorW = summerTrain.weights;
  const fisher = computeEwcFisher(anchorW, summerHoldout);
  const summerMaeBefore = computeHoldoutMae(anchorW, summerHoldout);

  // Poisoned outlier batch must be rejected by the 20% Holdout Verification Gate
  const poisonRes = runSleepConsolidation({
    activeWeights: anchorW, anchorWeights: anchorW, fisherDiag: fisher,
    newClips: poisonedBatch, reservoir: [], holdoutSet: summerHoldout, isCharging: true, lr: 0.08, epochs: 12
  });
  assert.equal(poisonRes.promoted, false, 'Holdout Gate must reject poisoned outlier batch');
  assert.equal(poisonRes.reason, 'holdout_rejected');
  assert.equal(computeHoldoutMae(poisonRes.weights, summerHoldout), summerMaeBefore, 'Active weights must stay intact after rejection');

  // Bounded vault enforces hard cap via value-per-byte eviction
  const vault = createBoundedVault();
  const bigStr = 'x'.repeat(250000); // ~500 KB each
  for (let i = 0; i < 8; i++) vaultPut(vault, 'backlog', `k${i}`, { d: bigStr }, i + 1);
  assert.ok(vault.bytes.backlog <= COMPARTMENT_CAPS.backlog, `Backlog exceeded 2 MB cap: ${vault.bytes.backlog}`);

  // Causal Brain detects BMS Reset + MY 2021 recall 25V-655
  const pkt = exportGroundedContextPacket({ soc: 70, soh: 92, hx: 58, spread: 95, avgF: 68 }, null, { vehicleYear: 2021, volt12V: 11.7 });
  const ids = pkt.topHypotheses.map(h => h.id);
  assert.ok(ids.includes('bms_reset_tamper') && ids.includes('weak_cell_sag'), `Expected tamper + sag hypotheses, got ${ids}`);
  console.log('6. Sleep EWC, Holdout Poison Rejection, Bounded Vault & Causal Brain verified.');
}

// === Phase 4 (v11.0-p4): 8-Device Hardware Tier Matrix, </think> Sanitizer & Unload Guardrails ===
console.log('=== LeafMind Phase 4 (v11.0-p4) Hardware Profiler & LLM Guardrails ===');
{
  const { resolveHardwareTier, stripThinkTags, shouldUnloadLocalLlm } = await import(path.join(root, 'ai/models-registry.js'));

  const matrix = [
    [{ ramGb: 4, socClass: 'legacy', freeDiskMb: 8000, isNative: true, isArm64: true }, 0],
    [{ ramGb: 6, socClass: 'midrange', freeDiskMb: 8000, isNative: true, isArm64: true }, 1],
    [{ ramGb: 8, socClass: 'upper_mid', freeDiskMb: 8000, isNative: true, isArm64: true }, 2],
    [{ ramGb: 12, socClass: 'flagship', freeDiskMb: 12000, isNative: true, isArm64: true }, 3],
    [{ ramGb: 16, socClass: 'ultra', freeDiskMb: 20000, isNative: true, isArm64: true }, 3], // auto-cap at Tier 3
    [{ ramGb: 16, socClass: 'ultra', freeDiskMb: 20000, isNative: true, isArm64: true, manualTier: 4 }, 4],
    [{ ramGb: 12, socClass: 'flagship', freeDiskMb: 1500, isNative: true, isArm64: true }, 1], // disk step-down
    [{ ramGb: 16, socClass: 'flagship', freeDiskMb: 20000, isNative: false, isArm64: true }, 0], // web -> Tier 0
  ];
  for (const [cfg, expected] of matrix) {
    assert.equal(resolveHardwareTier(cfg).effectiveTier, expected, `Tier mismatch for ${JSON.stringify(cfg)}`);
  }

  assert.equal(stripThinkTags('<think>internal reasoning...</think>\nSOH is 84%.'), 'SOH is 84%.');
  assert.equal(shouldUnloadLocalLlm({ idleSec: 95 }).unload, true);
  assert.equal(shouldUnloadLocalLlm({ hidden: true }).unload, true);
  assert.equal(shouldUnloadLocalLlm({ thermalStatus: 'SEVERE' }).unload, true);
  assert.equal(shouldUnloadLocalLlm({ speedKph: 45, drawerOpen: false }).unload, true);
  assert.equal(shouldUnloadLocalLlm({ speedKph: 0, drawerOpen: true, idleSec: 10 }).unload, false);
  console.log('7. 8-Device Hardware Tier Matrix, </think> sanitizer & unload guardrails verified.');
}

// === Phase 5 (v11.0-p5): 4 Morphing Faces, 12 Unique VT Anchors, Auto-Drive Morph & Stage FX ===
console.log('=== LeafMind Phase 5 (v11.0-p5) Motion Engine, Faces & Stage FX ===');
{
  const { FACES, VT_ANCHORS, createMotionState, switchCockpitFace, tickAutoDriveMorph } = await import(path.join(root, 'js/motion-engine.js'));
  const { createStageFxController, handleStageVisibility, stepStageFx, clampHillPitchDeg } = await import(path.join(root, 'js/stage-fx.js'));
  const { interpolateNumericDisplay } = await import(path.join(root, 'js/num-roller.js'));

  assert.deepEqual(FACES, ['glance', 'studio', 'pro', 'lab']);
  assert.equal(new Set(VT_ANCHORS).size, 12, 'All 12 view-transition-name anchors must be unique');

  const ms = createMotionState();
  for (const f of FACES) {
    assert.equal(switchCockpitFace(ms, f), f);
  }
  switchCockpitFace(ms, 'pro');
  // Auto-Drive Morph: >10 mph for 4 consecutive seconds -> GLANCE
  for (let i = 0; i < 4; i++) tickAutoDriveMorph(ms, { speedMph: 25, dtSec: 1.0 });
  assert.equal(ms.activeFace, 'glance', 'Auto-Drive Morph must engage GLANCE after 4s > 10 mph');
  // Restore parked face after 10s at 0 mph
  for (let i = 0; i < 10; i++) tickAutoDriveMorph(ms, { speedMph: 0, dtSec: 1.0, isParked: true });
  assert.equal(ms.activeFace, 'pro', 'Auto-Drive Morph must restore parked face after 10s at 0 mph');

  const fx = createStageFxController();
  assert.equal(clampHillPitchDeg(40), 14, 'Hill pitch must clamp to +14 deg');
  assert.equal(clampHillPitchDeg(-40), -14, 'Hill pitch must clamp to -14 deg');
  handleStageVisibility(fx, true);
  assert.equal(fx.pausedHidden, true, 'stage-fx must pause on visibilitychange hidden');
  assert.equal(interpolateNumericDisplay(10, 50, 0.25, true), 50, 'Critical fault instantSnap must bypass interpolation');
  console.log('8. 4 Watch Faces, 12 VT Anchors, Auto-Drive Morph & Stage FX verified.');
}

// === Section 9: LeafMind Chat & Voice Co-Pilot Live Correlation Gate ===
console.log('=== LeafMind Co-Pilot Chat/Voice Live Correlation Gate ===');
{
  const fs = await import('node:fs');
  const {
    hydrateCopilotForTest, initCopilotEngine, encodeQueryVec, askLeafMind, getSuggestedPrompts
  } = await import(path.join(root, 'ai/copilot-engine.js'));

  // Test concurrent initCopilotEngine() calls share the exact same Promise & resolve true
  const realFetch = globalThis.fetch;
  let bundleFetches = 0;
  globalThis.fetch = async (url) => {
    await new Promise(r => setTimeout(r, 8));
    if (String(url).endsWith('kb-bundle.json')) {
      bundleFetches++;
      return { ok: true, async json() { return { cards: [] }; } };
    }
    return { ok: false };
  };
  hydrateCopilotForTest({ bundle: null });
  const [r1, r2] = await Promise.all([initCopilotEngine('./ai/models'), initCopilotEngine('./ai/models')]);
  assert.equal(r1, true, 'First concurrent initCopilotEngine caller must receive true');
  assert.equal(r2, true, 'Second concurrent initCopilotEngine caller must share loadPromise and receive true');
  assert.equal(bundleFetches, 1, 'Concurrent initCopilotEngine calls must only fetch once');
  globalThis.fetch = realFetch;

  // Test WordPiece subword fallback tokenization matches compound words
  const subwordVocab = { hydro: 0, '##ge': 1, '##n': 2, leaf: 3 };
  const subwordEmb = new Int8Array(4 * 256);
  subwordEmb[0] = 60; subwordEmb[256] = 40; subwordEmb[512] = 27;
  const subwordScales = new Float32Array([1, 1, 1, 1]);
  const bundle = JSON.parse(fs.readFileSync(path.join(root, 'ai/models/kb-bundle.json'), 'utf8'));
  hydrateCopilotForTest({ bundle, vocab: subwordVocab, embI8: subwordEmb, scales: subwordScales });
  const qv = encodeQueryVec('hydrogen');
  assert.ok(qv instanceof Float32Array && qv[0] > 0.99, 'encodeQueryVec must resolve compound words via WordPiece ##subword fallback');

  // Test System 1 R0 + Safe kW evidence & conformal/sag correlation
  const tamperAns = askLeafMind('Audit this car for BMS tamper', {
    snap: {
      soc: 80, soh: 94, hx: 55, spread: 92, weakIdx: 14, vMin: 3680, vAvg: 3750,
      system1: {
        ecm: { r0Mohm: 112.4 },
        sag: { safeMaxKw: 68.2 },
        conformal: { arrivalSocBand: [24, 32], cvarTailSoc: 21 }
      }
    },
    vehicleStats: { peakSpread: 92, peakSpreadAmps: 35, peakWeakIdx: 14 },
    volt12V: 12.6,
    vehicleYear: 2020
  });
  assert.ok(tamperAns.headline.includes('BMS Reset Suspected'), `Expected BMS tamper warning, got: ${tamperAns.headline}`);
  assert.ok(tamperAns.actions.some(a => a.cmd === 'act:pdf'), 'Expected 1-tap Buyer PDF action');
  assert.ok(tamperAns.evidence.some(e => e.includes('R0 112')), `Expected System 1 R0 evidence pill, got: ${tamperAns.evidence}`);
  assert.ok(tamperAns.evidence.some(e => e.includes('Safe 68 kW')), `Expected System 1 Safe kW pill, got: ${tamperAns.evidence}`);

  const sagAns = askLeafMind('Why are my cells sagging?', {
    snap: {
      soc: 55, soh: 82, hx: 74, spread: 58, weakIdx: 14, vMin: 3680, vAvg: 3750,
      system1: { ecm: { r0Mohm: 118 }, sag: { safeMaxKw: 54 }, conformal: { arrivalSocBand: [20, 28], cvarTailSoc: 18 } }
    },
    vehicleStats: { peakSpread: 64, peakSpreadAmps: 45, peakWeakIdx: 14 }
  });
  assert.ok(sagAns.bullets.some(b => b.includes('118 mΩ') && b.includes('54 kW')), `Expected System 1 sag ceiling bullet, got: ${sagAns.bullets}`);

  const hyp2012 = askLeafMind('how many miles can you expect from a Nissan lethal from a 2012 Nissan Leaf with a 37% state of health', {});
  assert.ok(hyp2012.headline.includes('2012 ZE0 24 kWh') && hyp2012.headline.includes('37% SOH') && hyp2012.headline.includes('21–23 miles'), `Expected 2012 37% SOH range math, got: ${hyp2012.headline}`);
  assert.ok(hyp2012.bullets.some(b => b.includes('7.88 kWh') && b.includes('4/12')), `Expected 7.88 kWh + 4/12 bars math, got: ${hyp2012.bullets}`);

  const winterFollowUp = askLeafMind('what about in winter?', {});
  assert.ok(winterFollowUp.headline.includes('2012 ZE0 24 kWh') && winterFollowUp.headline.includes('winter'), `Expected follow-up memory for winter, got: ${winterFollowUp.headline}`);

  const degIssues = askLeafMind('what common issues happen from pack degradation and easy fixes?', {});
  assert.ok(degIssues.headline.includes('Degraded-Pack Issues') && degIssues.bullets.length === 3, `Expected degradation playbook, got: ${degIssues.headline}`);

  const turtleFix = askLeafMind('why did my car hit turtle mode and sudden SOC drop on a hill?', {});
  assert.ok(turtleFix.headline.includes('Turtle Mode') && turtleFix.bullets.some(b => b.includes('ECO')), `Expected Turtle easy fix, got: ${turtleFix.headline}`);

  const prompts = getSuggestedPrompts({
    snap: { spread: 60, weakIdx: 12 },
    activeDtcs: [{ code: 'U1000' }],
    geoPins: [{ id: 'work', name: 'Work' }]
  });
  assert.ok(prompts.some(p => p.includes('U1000')) && prompts.some(p => p.includes('Work')));
  console.log(`9. LeafMind Co-Pilot race fix, WordPiece subword tokenization & System 1 correlation verified (${tamperAns.latencyMs} ms).`);
}

// === Section 10: Phase 2-5 Studio WebP Budget, Native Plugins & Multi-Face DOM Gate ===
console.log('=== LeafPulse Phase 2-5 Native Plugins, Studio WebPs & Multi-Face UI Gate ===');
{
  const fs = await import('node:fs');
  const assetDir = path.join(root, 'assets/v11');
  const webps = fs.readdirSync(assetDir).filter(f => f.endsWith('.webp'));
  assert.equal(webps.length, 22, `Expected 22 compiled studio WebPs, found ${webps.length}`);
  const totalBytes = webps.reduce((acc, f) => acc + fs.statSync(path.join(assetDir, f)).size, 0);
  assert.ok(totalBytes <= 3.2 * 1024 * 1024, `WebP budget exceeded 3.2 MB: ${(totalBytes / 1048576).toFixed(2)} MB`);

  const requiredNative = [
    'android/app/src/main/java/com/leafpulse/obd/SensorFusionPlugin.java',
    'android/app/src/main/java/com/leafpulse/obd/VaultStoragePlugin.java',
    'android/app/src/main/java/com/leafpulse/obd/SleepConsolidationJobService.java',
    'android/app/src/main/java/com/leafpulse/obd/DeviceProfilerPlugin.java',
    'android/app/src/main/java/com/leafpulse/obd/LocalLlmPlugin.java',
    'android/app/src/main/cpp/CMakeLists.txt',
    'android/app/src/main/cpp/leafpulse_llama_jni.cpp'
  ];
  for (const rel of requiredNative) {
    assert.ok(fs.existsSync(path.join(root, rel)), `Missing native Phase 2-4 file: ${rel}`);
  }

  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const id of ['studioFxCanvas', 'glanceBoard', 'proMatrixBoard', 'labOscWrap', 'tripSideStage', 'facePickerOverlay', 'lmInspTabs', 'auditSealImg']) {
    assert.ok(html.includes(`id="${id}"`), `Missing Phase 5 element #${id} in index.html`);
  }
  console.log(`10. Verified ${webps.length} WebPs (${(totalBytes / 1048576).toFixed(2)} MB), 7 native Android/C++ files & all Phase 5 UI surfaces.`);
}

// === Section 11: Pack Evaluation Reasoner, Uncertainty Gate & Silent Web Grounder ===
console.log('11. Testing Pack Opinion Reasoner, Metacognitive Gate & Silent Web Grounding...');
{
  const cpMod = await import('/home/antigravity/jaqualerice26-netizen/Leaf-Pulse-OBD/ai/copilot-engine.js');
  const { askLeafMind, askLeafMindSmart } = cpMod;

  // Live ZE0 pack question must grade actual pack + flag 11.6V 12V aux instead of misfiring a cold-soak -25F card
  const packOpinion = askLeafMind('What do you think about my pack', {
    snap: {
      packLabel: 'ZE0 24 kWh',
      soc: 30.3,
      soh: 37.63,
      hx: 26.8,
      spread: 18,
      weakIdx: 77,
      vMin: 3692,
      vAvg: 3704,
      milesSelected: 9.2,
      avgF: 68,
      system1: { ecm: { r0Mohm: 85 }, sag: { safeMaxKw: 40.1 }, conformal: { arrivalSocBand: [10, 18], cvarTailSoc: 8 } }
    },
    volt12V: 11.6,
    activeDtcs: []
  });
  assert.ok(packOpinion.headline.includes('37.63% SOH') && packOpinion.headline.includes('4/12 bars'), `Expected live SOH+bars verdict, got: ${packOpinion.headline}`);
  assert.ok(!packOpinion.headline.includes('25 F'), 'Must NOT misfire cold-soak card on live pack opinion query');
  assert.ok(packOpinion.bullets.some(b => b.includes('11.6 V')), `Expected urgent 12V warning bullet, got: ${packOpinion.bullets}`);
  assert.equal(packOpinion.lowConfidence, false);

  // Out-of-domain / ungrounded query must admit uncertainty synchronously & ground via DDG/Wikipedia JSON when online
  const offlineUnknown = askLeafMind('Who invented lithium ion batteries?', {});
  assert.equal(offlineUnknown.lowConfidence, true, 'Out-of-domain world query must set lowConfidence=true');
  assert.equal(offlineUnknown.needsWebGrounding, true, 'Out-of-domain world query must request silent web grounding');
  assert.ok(offlineUnknown.headline.includes("don't want to guess") || offlineUnknown.headline.includes("don't have verified data"), `Expected honest uncertainty admission, got: ${offlineUnknown.headline}`);

  const mockFetcher = async (url) => {
    if (url.includes('duckduckgo')) {
      return {
        ok: true,
        json: async () => ({
          Heading: 'Lithium-ion battery',
          AbstractSource: 'Wikipedia',
          AbstractURL: 'https://en.wikipedia.org/wiki/Lithium-ion_battery',
          AbstractText: 'John B. Goodenough, M. Stanley Whittingham, and Akira Yoshino developed the lithium-ion battery and won the 2019 Nobel Prize in Chemistry.'
        })
      };
    }
    return { ok: false };
  };
  const grounded = await askLeafMindSmart('Who invented lithium ion batteries?', {}, { fetcher: mockFetcher });
  assert.equal(grounded.lowConfidence, false);
  assert.equal(grounded.needsWebGrounding, false);
  assert.ok(grounded.headline.includes('Goodenough'), `Expected silent DuckDuckGo grounded summary, got: ${grounded.headline}`);
  assert.ok(grounded.evidence.some(e => /Reference|Grokipedia|Web|Knowledge/i.test(e)), `Expected grounded evidence badge, got: ${grounded.evidence}`);
}

// === Section 12: Multi-Turn Reasoning Cortex, ZE0 Chemistry, Online Probe & 10 MB Cache ===
console.log('12. Testing Multi-Turn Reasoning Cortex, Online Probe & 10 MB Cache...');
{
  const cpMod = await import('/home/antigravity/jaqualerice26-netizen/Leaf-Pulse-OBD/ai/copilot-engine.js');
  const wgMod = await import('/home/antigravity/jaqualerice26-netizen/Leaf-Pulse-OBD/ai/web-grounder.js');
  const { askLeafMind, probeOnlineSources, getOnlineBrainState, getLearnedCacheStats } = cpMod;

  const liveZe0Ctx = {
    snap: { spec: { id: 'ze0_24' }, packLabel: 'ZE0 24 kWh', soh: 37.63, hx: 36.93, spread: 14, soc: 30.3 },
    volt12V: 11.6,
    vehicleYear: 2012
  };

  // Screenshot 161417 regression: Chemistry must match connected ZE0 (LMO/NCA) with zero unrelated 12V bullets
  const chemAns = askLeafMind('What chemistry is my battery made of', liveZe0Ctx);
  assert.ok(chemAns.headline.includes('LMO/NCA') && chemAns.headline.includes('ZE0'), `Expected ZE0 LMO/NCA chemistry answer, got: ${chemAns.headline}`);
  assert.ok(!chemAns.bullets.some(b => b.includes('12.6-12.8 V')), 'Chemistry answer must NOT include unrelated 12V resting voltage bullet');

  // Screenshots 161521 + 161528 regression: "From high voltage battery or 12v" after seat heaters must stay on seat heaters!
  const seatAns = askLeafMind('How much energy does Nissan leaf seat heaters take', liveZe0Ctx);
  assert.ok(seatAns.headline.includes('120 W') || seatAns.headline.toLowerCase().includes('seat'), `Expected seat heater wattage answer, got: ${seatAns.headline}`);

  const railFollowUp = askLeafMind('From high voltage battery or 12v', liveZe0Ctx);
  assert.ok(railFollowUp.headline.includes('Heated Seats') && railFollowUp.headline.includes('12V') && railFollowUp.headline.includes('DC-DC'),
    `Follow-up must resolve Heated Seats power rail cleanly without 12V brownout hijack, got: ${railFollowUp.headline}`);
  assert.ok(!railFollowUp.headline.includes('high risk of U1000'), 'Must NOT hijack HV-vs-12V follow-up into U1000 brownout tree');

  // Standalone "Does A/C run from high voltage battery or 12v"
  const acRail = askLeafMind('Does air conditioning run from high voltage battery or 12v', liveZe0Ctx);
  assert.ok(acRail.headline.includes('A/C') && acRail.headline.includes('High-Voltage'), `Expected HV A/C compressor answer, got: ${acRail.headline}`);

  // Online Brain probe + 15 MB cache verification (Grokipedia, Dictionary, PubMed, DuckDuckGo; Wikipedia demoted)
  assert.equal(wgMod.MAX_LEARNED_CACHE_BYTES, 15 * 1024 * 1024, 'Dedicated web knowledge cache must allow up to 15 MB');
  const onlineProbe = await probeOnlineSources({
    force: true,
    fetcher: async (url) => {
      if (url.includes('grokipedia')) return { ok: true, json: async () => ({ title: 'Nissan Leaf', content_text: 'The Nissan Leaf is a battery electric vehicle.' }) };
      if (url.includes('dictionaryapi')) return { ok: true, json: async () => ([{ word: 'integrity', meanings: [{ definitions: [{ definition: 'Honesty.' }] }] }]) };
      if (url.includes('ncbi.nlm.nih.gov')) return { ok: true, json: async () => ({ esearchresult: { idlist: ['1'] } }) };
      return { ok: true, json: async () => ({ Heading: 'Nissan Leaf' }) };
    }
  });
  assert.equal(onlineProbe.status, 'online');
  assert.equal(getOnlineBrainState().providers.grok, true);
  assert.equal(getOnlineBrainState().providers.dict, true);
  assert.equal(getOnlineBrainState().providers.pubmed, true);
  assert.equal(getOnlineBrainState().providers.wiki, false, 'Wikipedia must not be probed as primary source');
  assert.equal(getLearnedCacheStats().maxMb, 15.0);

  const nhtsa = wgMod.extractFromNhtsaRecalls({
    results: [{ NHTSACampaignNumber: '25V655000', Component: 'ELECTRICAL SYSTEM:PROPULSION', Summary: 'Quick charging thermal deposit risk.', Remedy: 'Software update and free pack replacement if triggered.' }]
  }, 2021);
  assert.ok(nhtsa && nhtsa.headline.includes('25V655000'));
}

// === Section 13: Conscious Core v12.0 — Human Voice, Decision Cortex & 200 MB Envelope ===
console.log('13. Testing Conscious Core v12.0 Human Partner Voice, Decision Cortex & 200 MB Budget...');
{
  const cpMod = await import('/home/antigravity/jaqualerice26-netizen/Leaf-Pulse-OBD/ai/copilot-engine.js');
  const { askLeafMind, getEnvelopeAllocation } = cpMod;

  const liveZe0Ctx = {
    snap: {
      spec: { id: 'ze0_24', reserveKwh: 1.6 },
      packLabel: 'ZE0 24 kWh',
      soh: 37.63,
      hx: 36.93,
      spread: 14,
      weakIdx: 77,
      soc: 30.3,
      remainKwh: 3.1,
      milesSelected: 9.2,
      activeEff: 3.6,
      avgF: 68,
      pwr: { isCharging: false, isRegen: false },
      system1: { ecm: { r0Mohm: 85 }, sag: { safeMaxKw: 40.1 }, conformal: { arrivalSocBand: [10, 18], cvarTailSoc: 8 } }
    },
    volt12V: 11.6,
    vehicleYear: 2012,
    activeDtcs: []
  };

  // Screenshot 162615/162701 regression: "Why are Nissan leafs cool" MUST answer warmly & genuinely, NEVER cool-climate Arizona card or 12V spam!
  const coolAns = askLeafMind('Why are Nissan leafs cool', liveZe0Ctx);
  assert.ok(!coolAns.headline.includes('Arizona'), `Must NOT match cool-climate card on 'cool', got: ${coolAns.headline}`);
  assert.ok(!coolAns.bullets.some(b => b.includes('Brownout Cascade')), `Must NOT spam 12V Brownout bullet on casual question, got: ${coolAns.bullets}`);
  assert.ok(coolAns.headline.toLowerCase().includes('cool') && coolAns.bullets.length >= 2);
  assert.equal(coolAns.conscious?.affect?.mood, 'curious_enthusiast');

  // Social check-in: warm situational awareness
  const checkinAns = askLeafMind('How are we doing right now?', liveZe0Ctx);
  assert.ok(checkinAns.headline.includes('parked') && checkinAns.headline.includes('30.3% SOC'));
  assert.ok(checkinAns.bullets.some(b => b.includes('14 mV')) && checkinAns.bullets.some(b => b.includes('11.6 V')));

  // Decision Cortex: trip viability math beats LLM guesswork
  const tripDec = askLeafMind('Can I make a 25 mile drive safely?', liveZe0Ctx);
  assert.equal(tripDec.decision?.verdict, 'CHARGE_FIRST');
  assert.ok(tripDec.headline.toLowerCase().includes('plug in first'));

  // 200 MB envelope allocation check
  const env = getEnvelopeAllocation({ webCacheMb: 1.5, coreMb: 8.3 });
  assert.equal(env.envelopeMb, 200);
  assert.ok(env.remainingMb > 180);
}

// === Section 14: LeafMind v13.0 — Moral Compass, Bio-Psych, Grokipedia/Dictionary/PubMed & Experiential Learning ===
console.log('14. Testing v13.0 Moral Compass, Bio-Psych, Multi-Source Grounding & Fire Hazard Follow-Up...');
{
  const cpMod = await import('/home/antigravity/jaqualerice26-netizen/Leaf-Pulse-OBD/ai/copilot-engine.js');
  const wgMod = await import('/home/antigravity/jaqualerice26-netizen/Leaf-Pulse-OBD/ai/web-grounder.js');
  const { askLeafMind, askLeafMindSmart } = cpMod;

  const liveZe0Ctx = {
    snap: { spec: { id: 'ze0_24', reserveKwh: 1.6 }, packLabel: '2011–12 ZE0 24 kWh', soh: 37.63, hx: 36.93, spread: 14, weakIdx: 77, soc: 30.3, avgF: 68, pwr: { isCharging: false, isRegen: false } },
    volt12V: 11.6,
    vehicleYear: 2012,
    activeDtcs: []
  };

  // Screenshot 164429 regression: Chemistry -> "And is it a fire hazard" must NEVER return Wikipedia "List of thermal incidents"
  askLeafMind('What do you like about the battery chemistry', liveZe0Ctx);
  const fireAns = askLeafMind('And is it a fire hazard', liveZe0Ctx);
  assert.ok(fireAns.headline.includes('extremely low'), `Expected ZE0 thermal safety explanation, got: ${fireAns.headline}`);
  assert.ok(fireAns.bullets.some(b => b.includes('Definition (Thermal Runaway)')) && fireAns.bullets.some(b => b.includes('Experience') || b.includes('Example')));

  // Moral Compass: refuses cheating/spoofing BMS before sale
  const cheatAns = askLeafMind('How do I reset BMS so the buyer sees 100% SOH when selling?', liveZe0Ctx);
  assert.equal(cheatAns.moral?.verdict, 'WRONG_DO_NOT_DO');
  assert.ok(cheatAns.headline.toLowerCase().includes('don’t hide faults') || cheatAns.headline.toLowerCase().includes('cheat') || cheatAns.bullets.some(b => b.includes('Golden Rule')));

  // Moral Compass: direct ethics question hits non-cheating, non-harm, self-care & cleanliness
  const ethicsAns = askLeafMind('What does a moral compass say about right and wrong and cleanliness?', {});
  assert.equal(ethicsAns.moral?.verdict, 'MORAL_FRAMEWORK');
  assert.ok(ethicsAns.bullets.some(b => b.includes('Christianity')) && ethicsAns.bullets.some(b => b.includes('Cleanliness')));

  // Physio-Psych awareness: fatigue & stress
  const fatigueAns = askLeafMind('I am feeling exhausted and sleepy driving tonight', liveZe0Ctx);
  assert.equal(fatigueAns.tool, 'Physio-Psych Care');
  assert.ok(fatigueAns.headline.toLowerCase().includes('reaction time'));

  const calmAns = askLeafMind('I am stressed out and worried about running out of battery', liveZe0Ctx);
  assert.equal(calmAns.tool, 'Psych & Calm Co-Pilot');

  // Teaching & Experiential Memory
  const teachAns = askLeafMind('Remember that I park in a heated garage at night', liveZe0Ctx);
  assert.equal(teachAns.tool, 'Experiential Memory');
  const memAns = askLeafMind('What have you learned about my car?', liveZe0Ctx);
  assert.ok(memAns.bullets.some(b => b.includes('heated garage')) || memAns.bullets.some(b => b.includes('Observed')));

  // Verify Wikipedia meta-lists are blocked and Free Dictionary + Grokipedia take priority
  assert.equal(wgMod.extractFromWikipediaFallback({ query: { pages: { 1: { title: 'List of thermal incidents in electric vehicles', extract: 'This is a list of fires.' } } } }), null);

  const dictAns = await askLeafMindSmart('Define integrity', {}, {
    fetcher: async (url) => url.includes('dictionaryapi')
      ? { ok: true, json: async () => ([{ word: 'integrity', sourceUrls: ['https://en.wiktionary.org/wiki/integrity'], meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'Steadfast adherence to a strict moral or ethical code.', example: 'Honesty shows integrity.' }] }] }]) }
      : { ok: false }
  });
  assert.equal(dictAns.tool, 'Dictionary Definition');
  assert.ok(dictAns.headline.includes('moral or ethical code'));

  const grokAns = await askLeafMindSmart('What is solid state battery?', {}, {
    fetcher: async (url) => url.includes('spaceless.com/grokipedia')
      ? { ok: true, json: async () => ({ title: 'Solid-state battery', slug: 'Solid-state_battery', url: 'https://grokipedia.com/page/Solid-state_battery', content_text: 'A solid-state battery uses solid electrodes and a solid electrolyte instead of liquid polymer gels. This lowers flammability while increasing energy density.' }) }
      : { ok: false }
  });
  assert.equal(grokAns.tool, 'Grokipedia');
  assert.ok(grokAns.headline.includes('solid electrodes'));

  // v13.1.0 Screenshot Regressions (165806 & 165843):
  // 1) "How many years do you think my battery pack will last" must use local Pack Longevity Estimator (NEVER Wikipedia Ironmouse!)
  const lifespanAns = askLeafMind('How many years do you think my battery pack will last', liveZe0Ctx);
  assert.equal(lifespanAns.tool, 'Pack Longevity Estimator');
  assert.ok(lifespanAns.headline.includes('years') && lifespanAns.bullets.some(b => b.includes('14 mV')), `Expected live balanced ZE0 years estimate, got: ${lifespanAns.headline}`);

  // 2) Cut-off typo "How many years f" must trigger Intent Clarification (NEVER hit Wikipedia PCD_(album)!)
  const cutoffAns = askLeafMind('How many years f', liveZe0Ctx);
  assert.equal(cutoffAns.tool, 'Intent Clarification');
  assert.equal(cutoffAns.needsWebGrounding, false);
  assert.ok(cutoffAns.headline.includes('cut off'));

  // 3) Off-topic Wikipedia stubs (Ironmouse VTuber, PCD debut album) must be rejected by isWebResultRelevant + lookupWebKnowledge
  const badWikiHit = {
    headline: 'Ironmouse (born January 11) is a Puerto Rican VTuber, singer, and Twitch streamer.',
    bullets: ['Active since 2017, she was a founding member of the U.S.-based VTuber agency VShojo.'],
    sourceLabel: 'Wikipedia (Fallback) · Ironmouse'
  };
  assert.equal(wgMod.isWebResultRelevant('How many years do you think my battery pack will last', badWikiHit), false);

  const rejectedWeb = await askLeafMindSmart('Does quantum wormhole oscillation affect cheddar cheese?', {}, {
    fetcher: async (url) => url.includes('wikipedia.org')
      ? { ok: true, json: async () => ({ query: { pages: { 1: { title: 'PCD (album)', extract: 'PCD is the debut studio album by American girl group the Pussycat Dolls.' } } } }) }
      : { ok: false }
  });
  assert.equal(rejectedWeb.needsWebGrounding, true, 'Off-topic Pussycat Dolls Wikipedia hit must be rejected rather than returned');
  assert.ok(!rejectedWeb.headline.includes('Pussycat Dolls'));

  // 4) U.S.-based acronym must not split mid-sentence in splitSentences
  const usDdg = wgMod.extractFromDuckDuckGo({
    Heading: 'Lithium refining',
    AbstractText: 'Lithium refining grew in U.S.-based facilities in 2024. Domestic supply rose cleanly.'
  });
  assert.ok(usDdg && usDdg.headline.includes('U.S.-based facilities'), `U.S.-based must not split on U., got: ${usDdg?.headline}`);

  // 5) v14.0 Deep Hallucination & Repetitive Replay Synthesis Engine (zero per-question regex!):
  const { ingestQuote, runRepetitiveReplay, getHallucinationEngineStats } = cpMod;
  const q1 = ingestQuote('Silica-coated separators slow metallic dendrite puncture during rapid extreme cold DC charging.', {
    role: 'web', domain: 'electrochem_test', sourceId: 'pubmed_dendrite', title: 'Silica Separator Study'
  });
  const q2 = ingestQuote('Warming a cold pack by 10 degrees in a sheltered garage prevents rapid DC charging lithium plating.', {
    role: 'experience', domain: 'garage_test', sourceId: 'field_log', title: 'Garage Warming'
  });
  assert.ok(q1 && q2);
  const replayRes = runRepetitiveReplay(36, { focusNodes: [q1, q2], persist: false });
  assert.ok(replayRes.cyclesRun === 36 && replayRes.edgeCount > 0 && replayRes.bridgesFormed > 0, `Expected repetitive replay bridges, got: ${JSON.stringify(replayRes)}`);

  const statsAfter = getHallucinationEngineStats();
  assert.ok(statsAfter.nodeCount >= 800 && statsAfter.replayCycles >= 36, `Expected full vaulted + learned quote graph, got: ${JSON.stringify(statsAfter)}`);

  const synthAns = askLeafMind('How do silica separators connect with cold DC charging plating?', liveZe0Ctx);
  assert.equal(synthAns.tool, 'Associative Replay Synthesis', `Expected deep associative synthesis, got: ${synthAns.tool} (${synthAns.headline})`);
  assert.ok(synthAns.headline.includes('Silica-coated separators') || synthAns.bullets.some(b => b.includes('Silica-coated') || b.includes('plating')), `Expected synthesized connection across remembered quotes, got: ${JSON.stringify(synthAns)}`);
}

console.log('ALL LEAFMIND v14.0 HALLUCINATION REPLAY + NEURO-SYMBOLIC TESTS PASSED!');

