// LeafPulse v16.1 — Dual-Brain Consciousness & Screenshot Bug Regression Suite

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { askLeafMind, askLeafMindSmart } from '../ai/brain.js';
import {
  QWEN3_OPTIMAL_SAMPLING,
  buildConsciousnessBrief,
  buildQwen3DualBrainPrompt,
  parseDualBrainResponseText,
  verifyDualBrainOutput,
  coordinateDualBrains
} from '../ai/dual-brain.js';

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

test('Screenshot Regression: fav Nissan Leaf year offline never triggers BMS Tamper hijack', async () => {
  const ans = await askLeafMindSmart("What's your fav Nissan leaf year if you had to pick", offlineCtx);
  const blob = JSON.stringify(ans).toLowerCase();

  assert.ok(!blob.includes('tamper'), 'Must NEVER trigger BMS Tamper Buyer Audit on favorite-year question');
  assert.ok(!blob.includes('pouch compression'), 'Must NEVER leak unrelated pouch compression card');
  assert.ok(!blob.includes('connect to internet'), 'Must NEVER demand internet on an autonomous offline answer');
  assert.ok(blob.includes('2015') || blob.includes('2018') || blob.includes('62 kwh'), 'Must give a genuine Nissan Leaf year breakdown');
  assert.ok(Number.isFinite(ans.latencyMs), 'latencyMs must always be a finite number (never undefined)');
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

test('LeafMind personality responds naturally to identity questions offline', async () => {
  const ans = await askLeafMindSmart('Who are you and what are you good at?', offlineCtx);
  const txt = `${ans.headline} ${(ans.bullets || []).join(' ')}`.toLowerCase();
  assert.ok(txt.includes('leafmind') && (txt.includes('qwen') || txt.includes('dual-brain') || txt.includes('offline')));
  assert.ok(!txt.includes('connect to internet'));
});

test('Dual-Brain Qwen3 Prompt & Sampling enforce /no_think, Consciousness Brief, and dialogue history', () => {
  const convMemory = {
    history: [
      { q: 'How is my battery?', a: 'Your 2015 pack sits at 72.4% SOH.' }
    ]
  };
  const factPacket = {
    hardwareTruth: {
      chassis: { label: '2015 Nissan Leaf AZE0 24 kWh', cooling: 'passive air-cooled', cabinHeater: 'hybrid heat pump' }
    },
    vehicle: { v12: 11.6, v12Source: 'live', soh: 72.4, sohSource: 'live' },
    safetyInterrupts: ['12V auxiliary battery is low (11.6V) — check or tender before parking.'],
    memoryAndVault: {
      topVaultHits: [{ title: '12V Aux Sag Guard', gist: 'Keep 12V resting voltage >= 12.4V.' }],
      learnedMatches: []
    }
  };
  const built = buildQwen3DualBrainPrompt({
    query: 'Should I worry about my 12V?',
    liveCtx: liveCtxWithLow12v,
    factPacket,
    conscious: { affect: { mood: 'attentive' } },
    convMemory
  });

  assert.ok(built.brief.includes('Live Car Telemetry (CONNECTED):'));
  assert.ok(built.brief.includes('SOC 54%'));
  assert.ok(built.brief.includes('SOH 72.4%'));
  assert.ok(built.brief.includes('ACTIVE SAFETY ALERT (must mention):'));
  assert.ok(built.brief.includes('Verified Leaf Knowledge Vault Facts:'));

  assert.ok(built.prompt.startsWith('<|im_start|>system\n/no_think'));
  assert.ok(built.prompt.includes('<|im_start|>user\nHow is my battery?<|im_end|>'));
  assert.ok(built.prompt.includes('Your 2015 pack sits at 72.4% SOH.<|im_end|>'));
  assert.ok(built.prompt.endsWith('<|im_start|>assistant\n<think>\n\n</think>\n\n'));

  // Sampling contract from Qwen3 non-thinking guidance
  assert.equal(QWEN3_OPTIMAL_SAMPLING.temperature, 0.7);
  assert.equal(QWEN3_OPTIMAL_SAMPLING.topP, 0.8);
  assert.equal(QWEN3_OPTIMAL_SAMPLING.topK, 20);
  assert.equal(QWEN3_OPTIMAL_SAMPLING.presencePenalty, 1.5);
});

test('Dual-Brain RLVR Verifier strips <think>, rejects offline hallucinations, and injects active safety alerts', async () => {
  const parsed = parseDualBrainResponseText('<think>\ninternal thoughts\n</think>\nHEADLINE: Keep steady at 55 mph to stay comfortable.\n- Slowing from 65 mph trims drag noticeably.\n- Watch your cabin heater draw.<|im_end|>');
  assert.equal(parsed.headline, 'Keep steady at 55 mph to stay comfortable.');
  assert.equal(parsed.bullets.length, 2);

  // Offline hallucination rejection: fabricating SOC when OBD is disconnected
  const fakeSensorV = verifyDualBrainOutput({
    parsed: { headline: 'Your SOC is 78.4% and cell spread is 14 mV.', bullets: ['Everything looks fine at 82% SOH.'] },
    liveCtx: offlineCtx
  });
  assert.equal(fakeSensorV.ok, false);
  assert.equal(fakeSensorV.reason, 'hallucinated_live_obd_offline');

  // Safety interrupt injection when live 12V is critically low (11.6V)
  const safetyV = verifyDualBrainOutput({
    parsed: { headline: 'Your drive plan looks solid for this afternoon.', bullets: ['54% SOC gives around 36 miles at steady speed.'] },
    factPacket: { safetyInterrupts: ['12V aux is 11.6V — charge or replace soon.'] },
    liveCtx: liveCtxWithLow12v
  });
  assert.equal(safetyV.ok, true);
  assert.ok(safetyV.bullets.some(b => b.includes('11.6V')), 'Dual-Brain verifier must inject active 11.6V 12V safety alert');

  // End-to-end askLeafMindSmart coordination with mocked native Qwen3 generator
  let capturedPrompt = '';
  const coordinated = await askLeafMindSmart(
    'What is the coolest engineering quirk about the Leaf single-speed gearbox?',
    offlineCtx,
    {
      llmGenerateFn: async (ctx) => {
        const built = buildQwen3DualBrainPrompt(ctx);
        capturedPrompt = built.prompt;
        return 'The Leaf uses one permanent 7.9:1 steel gear reduction—reversing happens simply by spinning the motor backwards.\n- Zero clutches, torque converters, or shift solenoids mean smooth instant response with minimal wear.\n- Swapping ~1.5 L of Nissan Matic-S fluid every 50,000 miles keeps those quiet gear teeth spotless.';
      }
    }
  );

  assert.ok(capturedPrompt.includes('/no_think'), 'Coordinator prompt must include /no_think');
  assert.equal(coordinated.dualBrainCoordinated, true);
  assert.ok(coordinated.headline.includes('7.9:1'), `Expected Dual-Brain reply to win arbitration, got: ${coordinated.headline}`);
  assert.ok(Number.isFinite(coordinated.latencyMs));
});

test('Expanded Knowledge Vault (>=420 cards) and SFT JSONL dataset exist and validate', async () => {
  const root = process.cwd();
  const bundle = JSON.parse(fs.readFileSync(path.join(root, 'ai/models/kb-bundle.json'), 'utf8'));
  const cards = Array.isArray(bundle) ? bundle : bundle.cards;
  assert.ok(Array.isArray(cards) && cards.length >= 420, `Expected >=420 curated cards, found ${cards?.length}`);

  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, [path.join(root, 'scripts/build-leafmind-sft-dataset.mjs')], {
    cwd: root,
    stdio: 'pipe'
  });

  const sftPath = path.join(root, 'dist/leafmind-sft.jsonl');
  assert.ok(fs.existsSync(sftPath), 'dist/leafmind-sft.jsonl must be generated');
  const lines = fs.readFileSync(sftPath, 'utf8').trim().split('\n');
  assert.ok(lines.length >= 420, `Expected >=420 SFT records, found ${lines.length}`);
  const firstRec = JSON.parse(lines[0]);
  assert.ok(Array.isArray(firstRec.messages) && firstRec.messages.length === 3);
  assert.equal(firstRec.messages[0].role, 'system');
  assert.equal(firstRec.messages[2].role, 'assistant');
});
