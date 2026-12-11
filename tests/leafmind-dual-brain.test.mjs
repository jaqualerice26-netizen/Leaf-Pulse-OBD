// LeafPulse v20.0 — Pure Offline Multi-MB LeafMind, Coaching & Regression Suite

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  askLeafMind,
  askLeafMindSmart,
  getCoachingMode,
  setCoachingMode,
  getCoachingProfile,
  getEnvelopeAllocation
} from '../ai/brain.js';
import { stitchSearchEvidence, splitCompoundQuery } from '../ai/search-stitcher.js';
import {
  initPureTextCorpus,
  getPureTextCorpusStats,
  searchPureTextCorpus,
  stemCorpusToken
} from '../ai/corpus-engine.js';
import { evaluateAndRefineSync, evaluateAndRefineAsync } from '../ai/self-critic.js';
import { triageMultiEcuDtcs, evaluateDiagnosticGraph, evaluateBmsFraudAudit } from '../ai/diagnostic-graph.js';

const offlineCtx = {
  snap: null,
  volt12V: null,
  vehicleYear: 2012,
  activeDtcs: []
};

const liveCtxWithLow12v = {
  snap: {
    spec: { id: 'ze0_24', reserveKwh: 1.6 },
    packLabel: 'ZE0 24 kWh',
    soh: 72.4,
    hx: 68.1,
    spread: 18,
    soc: 54.0,
    avgF: 64,
    remainKwh: 9.8,
    milesSelected: 36,
    activeEff: 3.7,
    pwr: { isCharging: false, isRegen: false }
  },
  volt12V: 11.6,
  vehicleYear: 2015,
  activeDtcs: []
};

test('Zero Qwen / C++ / GGUF Bloat Remains in Codebase', () => {
  const root = process.cwd();
  const deletedFiles = [
    'ai/dual-brain.js',
    'ai/local-llm-wasm.js',
    'ai/models-registry.js',
    'scripts/build-leafmind-sft-dataset.mjs',
    'android/app/src/main/java/com/leafpulse/obd/LocalLlmPlugin.java',
    'android/app/src/main/cpp/leafpulse_llama_jni.cpp',
    'android/app/src/main/cpp/CMakeLists.txt'
  ];
  for (const rel of deletedFiles) {
    assert.ok(!fs.existsSync(path.join(root, rel)), `Obsolete bloat file must stay deleted: ${rel}`);
  }
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const ui = fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8');
  assert.ok(!/\b(qwen3|llama\.cpp|LocalLlm|RamBoost|ram_boost)\b/i.test(html), 'index.html must contain zero Qwen/GGUF references');
  assert.ok(!/\b(qwen3|llama\.cpp|LocalLlm|setLlmRamBoost|prewarmLocalLlm)\b/i.test(ui), 'js/ui.js must contain zero Qwen/LocalLlm references');

  const env = getEnvelopeAllocation({ corpusMb: 2.0, coreMb: 5.2 });
  assert.equal(env.envelopeMb, 512);
  assert.ok(env.usedMb < 10, `Expected compact <10 MB memory footprint, got ${env.usedMb} MB`);
});

test('Screenshot Regression: fav Nissan Leaf year offline never triggers BMS Tamper hijack', async () => {
  const ans = await askLeafMindSmart("What's your fav Nissan leaf year if you had to pick", offlineCtx);
  const blob = JSON.stringify(ans).toLowerCase();

  assert.ok(!blob.includes('tamper'), 'Must NEVER trigger BMS Tamper Buyer Audit on favorite-year question');
  assert.ok(!blob.includes('pouch compression'), 'Must NEVER leak unrelated pouch compression card');
  assert.ok(!blob.includes('connect to internet'), 'Must NEVER demand internet on an autonomous offline answer');
  assert.ok(blob.includes('2015') || blob.includes('2018') || blob.includes('62 kwh'), 'Must give a genuine Nissan Leaf year breakdown');
  assert.ok(Number.isFinite(ans.latencyMs), 'latencyMs must always be a finite number');
});

test('Screenshot Regression: meta-clarification chain stays coherent without undefined ms', async () => {
  const first = askLeafMind("What's your fav Nissan leaf year if you had to pick", offlineCtx);
  assert.ok(first.headline.toLowerCase().includes('year') || first.headline.toLowerCase().includes('2015') || first.headline.toLowerCase().includes('leaf'));

  const q2 = await askLeafMindSmart("That's not what I asked", offlineCtx);
  assert.ok(Number.isFinite(q2.latencyMs), 'q2 latencyMs must be defined');
  assert.ok(!JSON.stringify(q2).toLowerCase().includes('connect to internet'));

  const q3 = await askLeafMindSmart('What?', offlineCtx);
  assert.ok(Number.isFinite(q3.latencyMs), 'q3 latencyMs must be defined');
  assert.ok(!JSON.stringify(q3).toLowerCase().includes('that specific detail'), 'Must not treat "What?" as literal sensor key');

  const q4 = await askLeafMindSmart('Ok what about now?', offlineCtx);
  assert.ok(Number.isFinite(q4.latencyMs), 'q4 latencyMs must be defined');
  assert.ok(!JSON.stringify(q4).toLowerCase().includes('connect to internet'));
});

test('LeafMind personality responds naturally to identity and companion prompts offline', async () => {
  const idAns = await askLeafMindSmart('Who are you and what are you good at?', offlineCtx);
  const idTxt = `${idAns.headline} ${(idAns.bullets || []).join(' ')}`.toLowerCase();
  assert.ok(idTxt.includes('leafmind') && (idTxt.includes('multi-mb') || idTxt.includes('offline')));
  assert.ok(!idTxt.includes('connect to internet'));

  const thanksAns = await askLeafMindSmart('Thanks so much for the help!', offlineCtx);
  assert.ok(thanksAns.headline && !thanksAns.headline.toLowerCase().includes('not actively charging'));
  const hwActions = (thanksAns.actions || []).filter(a => /^(tab|act):/.test(String(a?.cmd || '')));
  assert.deepEqual(hwActions, [], 'Thank-you reply must never emit unsolicited hardware tab/action buttons');
});

test('Multi-MB Encyclopedia Scale (>=1.9 MB, >=3,000 sections, >=300k words) & 35-Query <5ms Benchmark', async () => {
  const loaded = await initPureTextCorpus('./ai/models');
  assert.equal(loaded, true, 'Pure-text encyclopedia ai/models/leaf-library.txt must load');

  const stats = getPureTextCorpusStats();
  assert.ok(stats.sizeKb >= 1900, `Expected >=1,900 KB pure-text encyclopedia, got ${stats.sizeKb} KB`);
  assert.ok(stats.sectionCount >= 3000, `Expected >=3,000 encyclopedia sections, got ${stats.sectionCount}`);
  assert.ok(stats.wordCount >= 300000, `Expected >=300,000 words, got ${stats.wordCount}`);
  assert.ok(stats.sourceTypes >= 15, `Expected >=15 distinct source categories, got ${stats.sourceTypes}`);

  assert.equal(stemCorpusToken('brakes'), 'brake');
  assert.equal(stemCorpusToken('clicking'), 'click');
  assert.equal(stemCorpusToken('fuses'), 'fuse');
  assert.equal(stemCorpusToken('p4a38'), 'p4a38');

  const benchmark = [
    { q: 'What is the wheel lug nut torque and bolt pattern?', expect: /83 ft-lb|113 nm|5x114\.3/i },
    { q: 'Where is the orange manual service disconnect MSD plug?', expect: /center rear|hump|10 min|10-min/i },
    { q: 'Can I use PAG oil in the Leaf AC compressor?', expect: /poe|nd-11|non-conductive|isolation/i },
    { q: 'How do I reset power window auto-up after 12V swap?', expect: /hold.*up|3-5|auto-up|switch/i },
    { q: 'What is recall 24V-700 on 2019-2020 Leaf?', expect: /24v-?700|smyrna|chademo|quick/i },
    { q: 'What does TSB NTB18-039 fix on 30 kWh Leaf?', expect: /ntb18-039|30 kwh|lbc|soh/i },
    { q: 'How do I fix front axle clicking noise?', expect: /molykote|m-77|133 ft-lb|spline/i },
    { q: 'What causes P312F or P0AA6 isolation fault?', expect: /ptc|compressor|megohm|500v|isolation/i },
    { q: 'How do I bleed the inverter blue coolant and electric water pump?', expect: /blue|50\/50|ewp|water pump|125,000/i },
    { q: 'What NEMA 14-50 outlet is safe for home Level 2 charging?', expect: /hubbell|bryant|75 in-lb|6 awg|melt/i },
    { q: 'Can I power my house during a blackout with V2H or 12V inverter?', expect: /v2h|v2l|1,000|1,500|chademo|ready/i },
    { q: 'How does a CCS1 or NACS Tesla Supercharger adapter work on CHAdeMO?', expect: /plc|15118|a2z|electway|v3\/v4/i },
    { q: 'Where are the safe floor jack pinch weld lifting points?', expect: /pinch weld|never.*battery|subframe/i },
    { q: 'What fuse powers the OBD-II diagnostic port?', expect: /10a|cabin fuse|pin 16|obd/i },
    { q: 'When does the factory 300W cold weather battery heater turn on?', expect: /-17|1 deg f|300\s*w|-10/i },
    { q: 'Why does my windshield keep fogging up in winter?', expect: /fresh air|recirculate|defrost|dehumidify/i },
    { q: 'What causes SOC cliff dropping from 42% to 12% on a hill?', expect: /weak cell|sag|3\.15|spread|bounce/i },
    { q: 'What key fob battery and FCC ID does a 2018-2025 ZE1 use?', expect: /cr2032|kr5|433 mhz/i },
    { q: 'How long can heated seats run if stranded in a winter blizzard?', expect: /120\s*w|100\+?\s*hours|14 to 20|carbon monoxide/i },
    { q: 'Why are all 3 blue dash LEDs flashing sequentially when I plug in?', expect: /charge timer|override|immediate/i },
    { q: 'What transmission reduction gearbox oil fluid capacity and plug torque?', expect: /matic|25 ft-lb|1\.3|1\.5|drain/i },
    { q: 'What fluid is required in Nissan Leaf brake master cylinder?', expect: /dot 3|dot 4|brake fluid|24 months|30,000/i },
    { q: 'What size windshield wiper blades fit a 2018 ZE1 Leaf?', expect: /26|16|wiper|j-hook/i },
    { q: 'What is CAN frame 0x1DB or 0x1DA battery voltage current?', expect: /1db|1da|500\s*kbps|ev-can|can/i },
    { q: 'What DTC P3176 or P3173 PDM onboard charger fault means?', expect: /p3176|p3173|pdm|diode|obc|6\.6/i },
    { q: 'How does NHTSA recall 25V-655 P4A38 lithium plating affect charging?', expect: /25v-655|p4a38|chademo|level 3/i },
    { q: 'How much coolant fits in the Leaf thermal inverter loop?', expect: /blue|coolant|hydrometer|degas|bleed/i },
    { q: 'What torque spec for Leaf caliper bracket and lug nuts?', expect: /83 ft-lb|caliper|torque|nm/i },
    { q: 'What are the ZE1 vs AZE0 12V auxiliary battery group sizes?', expect: /51r|12v|agm|dc-dc/i },
    { q: 'How do I unlock a stuck J1772 charge connector pin?', expect: /lock|latch|emergency|hood|release/i },
    { q: 'What causes U1000 CAN communication error across multiple ECUs?', expect: /u1000|12v|ground|can|bus/i },
    { q: 'How many miles or kWh are left at Low Battery Warning LBW and VLBW?', expect: /lbw|vlbw|17%|49|reserve|turtle/i },
    { q: 'Does one-pedal e-Pedal driving save more brake pads and efficiency?', expect: /e-pedal|b-mode|regen|blended|brake/i },
    { q: 'What is the Federal used EV tax credit 25E or Leaf TCO cost per mile?', expect: /25e|25,000|kwh|cents|maintenance|oil/i },
    { q: 'How long to torque control arm ball joint or wheel hub bearing?', expect: /bearing|hub|axle|ft-lb|nm|torque/i }
  ];

  // Warm cache once
  searchPureTextCorpus(benchmark[0].q, { topK: 3 });

  let hits = 0;
  const t0 = performance.now();
  for (const item of benchmark) {
    const res = searchPureTextCorpus(item.q, { topK: 4 });
    const joined = res.map(r => `${r.sectionTitle} ${r.text}`).join(' ');
    if (res.length > 0 && item.expect.test(joined)) {
      hits++;
    } else {
      assert.fail(`Benchmark miss on "${item.q}". Top hit: ${res[0]?.sectionTitle || 'NONE'} — ${res[0]?.text?.slice(0, 120) || ''}`);
    }
  }
  const avgMs = (performance.now() - t0) / benchmark.length;
  assert.equal(hits, benchmark.length, `Expected ${benchmark.length}/${benchmark.length} recall, got ${hits}`);
  assert.ok(avgMs < 5.0, `Expected <5 ms avg latency across ${benchmark.length} queries, got ${avgMs.toFixed(2)} ms`);
});

test('Compound Question Decomposition splits multi-part prompts & weaves both answers', async () => {
  await initPureTextCorpus('./ai/models');
  const q = 'What fuse powers the OBD port and what gear oil goes in the reduction gearbox?';
  const parts = splitCompoundQuery(q);
  assert.ok(parts.length >= 2, `Expected >=2 compound sub-queries, got ${JSON.stringify(parts)}`);

  const stitched = stitchSearchEvidence(q, [], { maxNuggets: 6 });
  const joined = [stitched.stitchedHeadline, ...stitched.evidenceLines, ...stitched.nuggets.map(n => n.text)].join(' ').toLowerCase();
  assert.ok(/10a|pin 16|obd/.test(joined), `Compound stitch must include OBD fuse answer, got: ${joined.slice(0, 220)}`);
  assert.ok(/matic|25 ft-lb|1\.3|1\.5|gear/.test(joined), `Compound stitch must include gearbox oil answer, got: ${joined.slice(0, 220)}`);
});

test('Coaching Depth Modes (quick / coach / master) tailor answer depth cleanly', async () => {
  await initPureTextCorpus('./ai/models');
  const prevMode = getCoachingMode();
  try {
    setCoachingMode('quick');
    const qAns = await askLeafMindSmart('Why does my 40 kWh Leaf CHAdeMO charge slower on hot road trips?', offlineCtx, { coachingMode: 'quick' });
    assert.ok((qAns.bullets || []).length <= 2, `Quick mode must cap bullets <=2, got ${qAns.bullets?.length}`);

    setCoachingMode('coach');
    const cAns = await askLeafMindSmart('Why does my 40 kWh Leaf CHAdeMO charge slower on hot road trips?', offlineCtx, { coachingMode: 'coach' });
    assert.ok((cAns.bullets || []).length <= 3, `Coach mode must cap bullets <=3, got ${cAns.bullets?.length}`);

    setCoachingMode('master');
    const mAns = await askLeafMindSmart('Why does my 40 kWh Leaf CHAdeMO charge slower on hot road trips?', offlineCtx, { coachingMode: 'master' });
    assert.ok((mAns.bullets || []).length >= (qAns.bullets || []).length, 'Master mode should provide at least as much technical detail as Quick mode');
    assert.equal(getCoachingProfile().mode, 'master');
  } finally {
    setCoachingMode(prevMode);
  }
});

test('Self-Critic Guardrails & Offline Multi-Angle Repair enforce safety, hardware truth & IDK discipline', async () => {
  // 1) False-premise hardware correction + active 11.6V 12V safety injection via RLVR Self-Repair
  const repaired = evaluateAndRefineSync({
    query: 'Should I check my 2012 Leaf heat pump?',
    candidates: [{
      headline: 'Your cabin climate control draws extra load in winter.',
      bullets: ['Monitor your heater draw at idle.'],
      tool: 'Synthesizer'
    }],
    factPacket: {
      hardwareTruth: {
        premiseMismatch: {
          type: 'no_heat_pump',
          correction: 'A 2012 ZE0 Leaf does not have a heat pump — it uses a PTC resistive heater.'
        }
      },
      telemetry: { v12: { source: 'live', value: 11.6 } },
      safetyInterrupts: ['12V auxiliary battery is low (11.6 V) — charge or test soon.']
    },
    psychState: 'standard',
    liveCtx: liveCtxWithLow12v
  });
  assert.equal(repaired.critic?.verdict, 'REPAIRED');
  assert.equal(repaired.critic?.rlvrPass, true);
  assert.ok(repaired.headline.toLowerCase().includes('does not have a heat pump'), 'RLVR must enforce false-premise correction');
  assert.ok((repaired.bullets || []).some(b => b.includes('11.6 V')), 'RLVR must inject dropped live 12V safety alert');

  // 2) Active NHTSA P4A38 Do-Not-Clear Triage check
  const p4Hyps = evaluateDiagnosticGraph({ activeDtcs: ['P4A38'], vehicleYear: 2021, volt12V: 11.6 });
  assert.equal(p4Hyps[0].id, 'recall_pack_trigger_p4a38');
  assert.equal(p4Hyps[0].severity, 'CRITICAL');

  // 3) Out-of-domain trivia stays honest IDK_LOGGED instead of fabricating EV matches
  const oodRes = await evaluateAndRefineAsync({
    query: 'Who invented the cheddar cheese wormhole?',
    candidates: [{ headline: 'No Leaf match.', bullets: [], lowConfidence: true }],
    factPacket: {
      hardwareTruth: { chassis: { id: 'ze0_24' } },
      telemetry: {},
      safetyInterrupts: [],
      memoryAndVault: { topVaultHits: [] }
    },
    psychState: 'standard',
    liveCtx: offlineCtx
  });
  assert.equal(oodRes.critic?.verdict, 'IDK_LOGGED', `Expected IDK_LOGGED verdict, got ${oodRes.critic?.verdict}`);
});

test('Section 2 Anti-Chimera Gate: blocks grafting unrelated secondary passages & suppresses out-of-domain noise', async () => {
  await initPureTextCorpus('./ai/models');

  for (const ood of ['How do I bake sourdough bread at home?', 'Why do cats purr when happy?']) {
    const hits = searchPureTextCorpus(ood, { topK: 3 });
    assert.ok(!hits.length || hits[0].score < 0.45, `Out-of-domain "${ood}" must stay below 0.45 (got ${hits[0]?.score})`);
  }

  const mockHits = [
    {
      score: 0.92,
      card: {
        id: 'c_torque',
        title: 'Wheel Lug Nut Torque Specification',
        category: 'FSM',
        gist: 'Torque all Nissan Leaf M12x1.25 wheel lug nuts to 83 ft-lbs (113 Nm) in a star pattern.',
        facts: ['Hub bore is 66.1 mm with 5x114.3 bolt pattern.'],
        actions: []
      }
    },
    {
      score: 0.19,
      card: {
        id: 'c_unrelated',
        title: 'Cabin Dome Lamp Bulb',
        category: 'Manual',
        gist: 'Interior dome lights use standard 194 wedge bulbs.',
        facts: [],
        actions: []
      }
    }
  ];
  const stitched = stitchSearchEvidence('What is the wheel lug nut torque?', mockHits, { maxNuggets: 4 });
  assert.ok(stitched.stitchedHeadline.includes('83 ft-lb'), 'Primary headline must contain exact lug torque');
  assert.ok(!stitched.stitchedHeadline.includes('dome lights'), 'Anti-chimera gate must NEVER graft unrelated secondary card into headline');
  assert.ok(stitched.primaryDirectCoverage >= 0.5, 'Primary passage must carry strong direct query coverage');
});

test('Systemic Invariant: arbitrary out-of-domain queries never hijack EV intents or emit hardware actions', async () => {
  await initPureTextCorpus('./ai/models');
  const nonLeafQueries = [
    'Tell me a quick joke about coffee',
    'Why do cats purr when they are happy?',
    'What is a good dinner idea tonight?'
  ];
  for (const q of nonLeafQueries) {
    const b1 = askLeafMind(q, offlineCtx);
    const txt = `${b1.headline} ${(b1.bullets || []).join(' ')}`.toLowerCase();
    assert.ok(!txt.includes('not actively charging'), `"${q}" must NEVER hijack into charging_l1_l2`);
    const hwActions = (b1.actions || []).filter(a => /^(tab|act):/.test(String(a?.cmd || '')));
    assert.deepEqual(hwActions, [], `"${q}" must NEVER emit unsolicited hardware action buttons`);
  }
});

test('Systemic Invariant: every inline HTML handler in index.html is exported on window by js/ui.js & protected pre-boot', () => {
  const root = process.cwd();
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const uiJs = fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8');

  assert.ok(html.includes('window.__lpBootQueue') && html.includes('window.__lpFlushPendingCalls'), 'index.html must include universal pre-boot handler queue');
  assert.ok(uiJs.includes('window.__lpFlushPendingCalls'), 'js/ui.js must flush queued pre-boot calls on startup');

  const winStart = uiJs.indexOf('Object.assign(window, {');
  const winEnd = uiJs.indexOf('});', winStart);
  assert.ok(winStart > 0 && winEnd > winStart, 'js/ui.js must export handlers via Object.assign(window, {...})');
  const winBlock = uiJs.slice(winStart, winEnd);

  const reserved = new Set(['if', 'for', 'while', 'switch', 'return', 'event', 'document', 'window', 'this', 'Math', 'parseInt', 'parseFloat', 'Number', 'String', 'preventDefault', 'stopPropagation']);
  const missing = [];
  const attrRe = /\bon(?:click|change|input|submit|keydown)\s*=\s*"([^"]+)"/gi;
  let m;
  while ((m = attrRe.exec(html))) {
    const callRe = /\b([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g;
    let cm;
    while ((cm = callRe.exec(m[1]))) {
      const fn = cm[1];
      if (!reserved.has(fn) && !new RegExp(`\\b${fn}\\b`).test(winBlock)) {
        missing.push(fn);
      }
    }
  }
  assert.deepEqual([...new Set(missing)], [], `Every inline handler in index.html must be exported on window in js/ui.js`);
});

test('Section 4 96-Cell Robust MAD Unmasking, Physical Module Clustering & 0xFFFF Sense-Tap Guard', async () => {
  const { evaluateCellAnomalies } = await import('../ai/cell-anomaly-net.js');
  const { createSagHorizonState, evaluateSagHorizon } = await import('../ai/sag-horizon-net.js');

  const cells = Array(96).fill(3850);
  cells[22] = 3650;
  cells[23] = 3670;
  cells[50] = 3740;

  const anom = evaluateCellAnomalies(cells, 200, {});
  assert.equal(anom.medianMv, 3850);
  assert.equal(anom.outliers.length, 3, 'Robust MAD must unmask all 3 weak cells without outlier masking');
  assert.equal(anom.moduleClusters[0].moduleNum, 12, 'Adjacent weak cells #23 & #24 must cluster into Module #12');
  assert.deepEqual(anom.moduleClusters[0].cells.sort((a, b) => a - b), [23, 24]);
  assert.equal(anom.headroomMv, 600);
  assert.equal(anom.severity, 'CRITICAL_SAG');

  const maskedCells = Array(96).fill(3800);
  maskedCells[10] = 65535;
  maskedCells[40] = 3770;
  const maskedAnom = evaluateCellAnomalies(maskedCells, null, {});
  assert.equal(maskedAnom.maskedCount, 1);
  assert.equal(maskedAnom.severity, 'SENSE_FAULT');
  assert.equal(maskedAnom.spreadMv, 30);

  const sag = evaluateSagHorizon(createSagHorizonState(), {
    cells: maskedCells, volts: 364.8, amps: 10, r0Mohm: 85, specMaxKw: 110, sohPct: 82
  });
  assert.equal(sag.maskedCount, 1);
  assert.equal(sag.spreadMv, 30);
  assert.ok(sag.safeMaxKw > 20 && sag.safeMaxKw <= 110);
});

test('Section 4 Multi-ECU DTC Cascade Triage & BMS Tamper Forensic Audit', () => {
  const cascade = triageMultiEcuDtcs(
    [{ code: 'U1000', ecu: 'VCM' }, { code: 'U1000', ecu: 'LBC' }, { code: 'C1109', ecu: 'ABS' }],
    { volt12V: 11.5 }
  );
  assert.equal(cascade.is12vCascade, true);
  assert.equal(cascade.rootCauses[0].code, '12V-AUX');
  assert.equal(cascade.secondaryGhosts.length, 3);

  const p4Triage = triageMultiEcuDtcs([{ code: 'P4A38', ecu: 'LBC' }], { volt12V: 12.6 });
  assert.equal(p4Triage.doNotClearCodes.length, 1);
  assert.equal(p4Triage.doNotClearCodes[0].code, 'P4A38');

  const tampered = evaluateBmsFraudAudit({
    soh: 94, hx: 52, peakSpread: 95, peakSpreadAmps: 40, odoKm: 45000, qc: 12, l1l2: 20, vehicleYear: 2015
  });
  assert.equal(tampered.verdict, 'LIKELY_TAMPERED');
  assert.ok(tampered.riskScore >= 80);

  const healthy = evaluateBmsFraudAudit({
    soh: 86, hx: 84, spread: 14, odoKm: 30000, qc: 20, l1l2: 400, vehicleYear: 2018
  });
  assert.equal(healthy.verdict, 'PASS');
  assert.equal(healthy.riskScore, 0);
});

test('Section 4 Predictive Range Physics: True Airspeed Headwind, Wet Road, Tire PSI, Elevation & Weak-Cell Sag Reserve', async () => {
  const { computePhysicsBaselineWhPerMi, simulateSpeedStepTable } = await import('../ai/physics-net.js');

  const calmWh = computePhysicsBaselineWhPerMi({ speedMph: 60, tempF: 65, headwindMph: 0, wetRoad: 0, tirePsi: 36 });
  const windWh = computePhysicsBaselineWhPerMi({ speedMph: 60, tempF: 65, headwindMph: 15, wetRoad: 0, tirePsi: 36 });
  const wetLowPsiWh = computePhysicsBaselineWhPerMi({ speedMph: 60, tempF: 65, headwindMph: 15, wetRoad: 1.0, tirePsi: 28 });

  assert.ok(windWh > calmWh + 35);
  assert.ok(wetLowPsiWh > windWh + 10);

  const flatTbl = simulateSpeedStepTable({ distanceMi: 30, remainKwh: 14, healthCapKwh: 21.3, socPct: 70, spreadMv: 16 });
  const climbSagTbl = simulateSpeedStepTable({
    distanceMi: 30, remainKwh: 14, healthCapKwh: 21.3, socPct: 70, elevationGainFt: 2000, spreadMv: 110
  });
  assert.ok(climbSagTbl[1].arrivalSocPct < flatTbl[1].arrivalSocPct - 5);
  assert.ok(climbSagTbl[1].effectiveReserveKwh > flatTbl[1].effectiveReserveKwh + 0.4);
});

test('Section 5 Co-Pilot & Conscious Core Inspector UI: Coaching Depth, Warm Encyclopedia & Zero Bloat', async () => {
  const root = process.cwd();
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const ui = fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  const { getLeafMindInspectorStats } = await import('../ai/copilot-engine.js');

  assert.ok(html.includes('id="cpAskBtn"'));
  assert.ok(html.includes('id="cpStopBtn"') && html.includes('onclick="stopCopilotGeneration()"'));
  assert.ok(html.includes('id="cpNetPill"') && html.includes('Google AI'));
  assert.ok(html.includes('id="lmCoachingRow"') && html.includes('data-coach="quick"') && html.includes('data-coach="coach"') && html.includes('data-coach="master"'));
  assert.ok(html.includes('id="lmWarmCorpusBtn"') && html.includes('onclick="warmLeafMindIndex()"'));

  assert.ok(ui.includes('export async function setCoachingDepth(') && ui.includes('export async function warmLeafMindIndex()'));
  assert.ok(ui.includes('export async function stopCopilotGeneration()') && ui.includes('activeCopilotGenId'));
  assert.ok(ui.includes('renderStreamingBubbleHtml') && ui.includes('cp-stream-status thinking') && ui.includes('cp-stream-status answering'));
  assert.ok(ui.includes('getPureTextCorpusStats'));

  const stats = getLeafMindInspectorStats('1N4BZ0CP3HC000001', null);
  assert.ok(stats.corpus && stats.corpus.sectionCount >= 3000, `Expected >=3000 sections in Inspector stats, got ${stats.corpus?.sectionCount}`);
  assert.ok(stats.corpus.sizeKb >= 1900 && stats.corpus.wordCount >= 300000);

  for (const token of [
    '.cp-stop-btn', '.cp-stream-status', '.cp-stream-bar-fill', '.cp-stream-caret',
    '.cp-meta-strip', '.insp-ctrl-row', '.insp-seg-row', 'font-variant-numeric: tabular-nums',
    ':focus-visible', '@media (prefers-reduced-motion: reduce)', 'var(--sat', '--kb'
  ]) {
    assert.ok(css.includes(token), `styles.css must include ${token}`);
  }
});

test('Live Screenshot Regression Suite: 7 conversational, diagnostic, charging, HVAC & spare-tire prompts', async () => {
  await initPureTextCorpus('./ai/models');

  // 1) "Hi" vs "How are we doing right now?" offline must be distinct and status check must report OBD Offline
  const hiAns = await askLeafMindSmart('Hi', offlineCtx);
  const statusAns = await askLeafMindSmart('How are we doing right now?', offlineCtx);
  assert.ok(hiAns.headline && statusAns.headline, 'Both Hi and status check must return headlines');
  assert.notEqual(hiAns.headline, statusAns.headline, '"Hi" and "How are we doing right now?" must not emit identical greetings');
  assert.ok(/offline|connect/i.test(`${statusAns.headline} ${(statusAns.bullets || []).join(' ')}`), 'Status check offline must explain OBD is offline');

  // 2) "How long to charge" must report L1/L2/CHAdeMO durations and never match 3-month storage or 80% Long-Life mode
  const chargeAns = await askLeafMindSmart('How long to charge', offlineCtx);
  const chargeTxt = `${chargeAns.headline} ${(chargeAns.bullets || []).join(' ')}`.toLowerCase();
  assert.ok(/\b(hr|hrs|hour|hours|min)\b/.test(chargeTxt) && /(level 2|240v|120v|chademo)/.test(chargeTxt), `Expected real L1/L2/CHAdeMO durations, got: ${chargeTxt}`);
  assert.ok(!/3-month|storage|long-life/i.test(chargeTxt), `Must not confuse "How long to charge" with storage/long-life mode: ${chargeTxt}`);

  // 3) "Where are my tire changing tools does my car come with a spare" must cover both cleanly without TPMS drift or markdown
  const spareAns = await askLeafMindSmart('Where are my tire changing tools does my car come with a spare', offlineCtx);
  const spareTxt = `${spareAns.headline} ${(spareAns.bullets || []).join(' ')}`;
  assert.ok(/(no us leaf|no factory spare|no spare|inflator|sealant|cubby|trunk|compressor)/i.test(spareTxt), `Must answer spare tire & kit location cleanly: ${spareTxt}`);
  assert.ok(!/\*\*|`|^Q:/i.test(spareAns.headline) && !/\*\*|`/.test(spareTxt), `Must strip raw markdown and Q: prefix: ${spareTxt}`);
  assert.ok(!/\$110|\$180|pacific\/vdo/i.test(spareTxt), `Must not drift into unrelated TPMS sensor pricing: ${spareTxt}`);

  // 4) "Why does my heater suck" must never hit Honest IDK or Conscious Reset
  const weakHeatAns = await askLeafMindSmart('Why does my heater suck', offlineCtx);
  const weakHeatTxt = `${weakHeatAns.headline} ${(weakHeatAns.bullets || []).join(' ')}`;
  assert.equal(weakHeatAns.lowConfidence, false, `Weak heater prompt must not be lowConfidence IDK: ${weakHeatTxt}`);
  assert.notEqual(weakHeatAns.critic?.verdict, 'IDK_LOGGED', `Weak heater must not log IDK: ${weakHeatTxt}`);
  assert.notEqual(weakHeatAns.tool, 'Conscious Reset', 'Must never trigger Conscious Reset');
  assert.ok(/(eco|ptc|heat pump|coolant|filter|airlock|0x54f|b2775|heater)/i.test(weakHeatTxt), `Must explain real Leaf heater causes: ${weakHeatTxt}`);

  // 5) "Heater takes a lot of energy" must have a clean declarative headline without Turtle drift
  const heatEnergyAns = await askLeafMindSmart('Heater takes a lot of energy', offlineCtx);
  const heatEnergyTxt = `${heatEnergyAns.headline} ${(heatEnergyAns.bullets || []).join(' ')}`;
  assert.ok(!/^Q:/i.test(heatEnergyAns.headline) && !/`|\*\*/.test(heatEnergyTxt), `Headline/body must be clean without Q: or markdown: ${heatEnergyTxt}`);
  assert.ok(/(kw|seat|preheat|ptc|heat pump|heater)/i.test(heatEnergyTxt), `Must explain heater energy draw and savings: ${heatEnergyTxt}`);
  assert.ok(!/turtle triggers/i.test(heatEnergyTxt), `Must not drift into Turtle triggers: ${heatEnergyTxt}`);

  // 6) "Thank you your awesome" -> warm reply, never IDK
  const tyAns = await askLeafMindSmart('Thank you your awesome', offlineCtx);
  assert.equal(tyAns.lowConfidence, false);
  assert.notEqual(tyAns.critic?.verdict, 'IDK_LOGGED');
  assert.notEqual(tyAns.tool, 'Conscious Reset');
  assert.ok(!/don't want to guess/i.test(tyAns.headline), `Must never treat appreciation as unknown query: ${tyAns.headline}`);

  // 7) "That's okay I was just thanking you" -> warm reply, never Conscious Reset
  const okTyAns = await askLeafMindSmart("That's okay I was just thanking you", offlineCtx);
  assert.equal(okTyAns.lowConfidence, false);
  assert.notEqual(okTyAns.tool, 'Conscious Reset', `Must never trigger Conscious Reset on "just thanking you": ${okTyAns.headline}`);
});

