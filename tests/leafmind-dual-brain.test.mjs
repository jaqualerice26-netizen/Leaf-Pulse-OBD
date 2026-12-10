// LeafPulse v16.1 — Dual-Brain Consciousness & Screenshot Bug Regression Suite

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { askLeafMind, askLeafMindSmart } from '../ai/brain.js';
import {
  QWEN3_OPTIMAL_SAMPLING,
  DEFAULT_REASONING_LEVEL,
  getQwen3ReasoningPreset,
  buildConsciousnessBrief,
  buildQwen3DualBrainPrompt,
  parseDualBrainResponseText,
  verifyDualBrainOutput,
  coordinateDualBrains
} from '../ai/dual-brain.js';
import { stitchSearchEvidence } from '../ai/search-stitcher.js';
import { computeAdaptiveRamBudget } from '../ai/models-registry.js';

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
  // Default is High Reasoning (/think on user turn + open <think>\n + official Qwen3 thinking sampling)
  const builtHigh = buildQwen3DualBrainPrompt({
    query: 'Should I worry about my 12V?',
    liveCtx: liveCtxWithLow12v,
    factPacket,
    conscious: { affect: { mood: 'attentive' } },
    convMemory
  });
  assert.equal(DEFAULT_REASONING_LEVEL, 'high');
  assert.equal(builtHigh.reasoningLevel, 'high');
  assert.ok(builtHigh.prompt.startsWith('<|im_start|>system\n<role>'));
  assert.ok(builtHigh.prompt.includes('Should I worry about my 12V? /think<|im_end|>'));
  assert.ok(builtHigh.prompt.endsWith('<|im_start|>assistant\n<think>\n'));
  assert.equal(builtHigh.sampling.temperature, 0.6);
  assert.equal(builtHigh.sampling.topP, 0.95);
  assert.equal(builtHigh.sampling.presencePenalty, 0.0, 'Official Qwen3 thinking spec requires presencePenalty=0.0');
  assert.ok(builtHigh.sampling.maxTokens >= 600);

  // Instant mode enforces /no_think + pre-filled empty think tags AND shares byte-identical static prefix for 100% LCP KV-cache reuse!
  const built = buildQwen3DualBrainPrompt({
    query: 'Should I worry about my 12V?',
    liveCtx: liveCtxWithLow12v,
    factPacket,
    conscious: { affect: { mood: 'attentive' } },
    convMemory,
    reasoningLevel: 'instant'
  });

  // LCP KV-cache invariance: static XML system directive + examples MUST be byte-identical across instant/balanced/high!
  const staticPrefixEnd = builtHigh.prompt.indexOf('</examples>');
  assert.ok(staticPrefixEnd > 200, 'Structured XML static directive + examples must be present');
  assert.equal(
    builtHigh.prompt.slice(0, staticPrefixEnd),
    built.prompt.slice(0, staticPrefixEnd),
    'Static system prompt prefix MUST be byte-identical across /think and /no_think for 100% native LCP KV-cache reuse'
  );

  assert.ok(built.brief.includes('<live_obd status="CONNECTED">'));
  assert.ok(built.brief.includes('SOC 54%'));
  assert.ok(built.brief.includes('SOH 72.4%'));
  assert.ok(built.brief.includes('<safety_alert>'));
  assert.ok(built.brief.includes('<manual_and_vault_facts>'));

  assert.ok(built.prompt.includes('Should I worry about my 12V? /no_think<|im_end|>'));
  assert.ok(built.prompt.includes('<|im_start|>user\nHow is my battery?<|im_end|>'));
  assert.ok(built.prompt.includes('<|im_start|>assistant\nYour 2015 pack sits at 72.4% SOH.<|im_end|>'), 'History assistant turns must omit <think> clutter per Qwen3 spec');
  assert.ok(built.prompt.endsWith('<|im_start|>assistant\n<think>\n\n</think>\n\n'));

  // Sampling contract from Qwen3 official guidance
  assert.equal(QWEN3_OPTIMAL_SAMPLING.temperature, 0.7);
  assert.equal(QWEN3_OPTIMAL_SAMPLING.topP, 0.8);
  assert.equal(QWEN3_OPTIMAL_SAMPLING.topK, 20);
  assert.equal(QWEN3_OPTIMAL_SAMPLING.presencePenalty, 1.5);
  assert.equal(getQwen3ReasoningPreset('balanced').thinking, true);
  assert.equal(getQwen3ReasoningPreset('balanced').presencePenalty, 0.0);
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

  assert.ok(capturedPrompt.includes('/think'), 'Coordinator prompt must default to High Reasoning /think');
  assert.equal(coordinated.reasoningLevel, 'high');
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

test('Google-style search stitcher weaves atomic facts across multiple cards and never dumps whole raw cards verbatim', () => {
  const mockHits = [
    {
      score: 0.88,
      card: {
        id: 'card_rapidgate',
        title: '40 kWh Rapidgate Thermal Throttling',
        gist: 'Nissan Leaf 40 kWh packs lack active liquid cooling. Above 115°F battery temperature, CHAdeMO fast charging throttles down to 18-22 kW to protect NMC pouch cells. Unrelated filler sentence about dealership brochures.',
        facts: [
          'Second consecutive CHAdeMO session often starts throttled when pack exceeds 115°F.',
          '62 kWh e+ packs sustain higher kW longer due to 1.5x thermal mass.'
        ],
        actions: ['Keep highway speed at 58-62 mph between DC fast stops to curb heat soak.']
      }
    },
    {
      score: 0.79,
      card: {
        id: 'card_chademo_curve',
        title: 'CHAdeMO Taper Curve & 80% Stop Rule',
        gist: 'Stopping DC fast charging around 75-80% SOC avoids the steep taper and cuts heat generation dramatically.',
        facts: [
          'Peak 40 kWh CHAdeMO power is ~46 kW below 60% SOC when pack is 65-95°F.',
          'Charging past 80% on CHAdeMO adds high internal heat for slow kW return.'
        ],
        actions: ['Unplug around 75-80% SOC on road trips and save final balancing for L2.']
      }
    }
  ];

  const stitched = stitchSearchEvidence('Why does my 40 kWh Leaf CHAdeMO slow down from Rapidgate heat?', mockHits);
  assert.ok(stitched.nuggets.length >= 2, 'Should extract multiple atomic search nuggets');
  assert.ok(stitched.contributingCardIds.length >= 2, 'Should synthesize across multiple cards, not dump one card');
  assert.ok(stitched.stitchedHeadline && stitched.stitchedHeadline !== mockHits[0].card.gist, 'Must NOT dump raw card gist verbatim');
  assert.ok(stitched.compactQwenLines.length >= 2, 'Must build compact atomic lines for Qwen brief');
});

test('Mandatory bidirectional cross-check always runs Qwen as higher authority even on deterministic/discrepancy turns', async () => {
  // 1) Even when Brain 1 produces a deterministic tool answer, Qwen MUST still cross-check and hold higher authority
  let qwenCalls = 0;
  let sawBrain1Precheck = false;
  const detAns = await coordinateDualBrains({
    query: 'Should I worry about my 2012 Leaf heat pump?',
    ans: {
      headline: '2012 ZE0 uses a PTC resistive heater, not a heat pump.',
      bullets: ['Preheating on 240V L2 saves range in freezing weather.'],
      tool: 'Chassis Hardware Truth Gate',
      premiseCorrected: true,
      evidence: ['ZE0 Hardware'],
      latencyMs: 3.2
    },
    factPacket: {
      hardwareTruth: {
        chassis: { label: '2012 Nissan Leaf ZE0 24 kWh', cooling: 'passive air-cooled', cabinHeater: 'PTC resistive heater' },
        premiseMismatch: { type: 'no_heat_pump', correction: '2012 ZE0 Leaf does not have a heat pump — it uses a PTC resistive heater.' }
      },
      vehicle: {},
      safetyInterrupts: [],
      memoryAndVault: { topVaultHits: [], learnedMatches: [] }
    },
    liveCtx: offlineCtx,
    llmGenerateFn: async (ctx) => {
      qwenCalls++;
      const built = buildQwen3DualBrainPrompt(ctx);
      if (built.brief.includes('<brain1_precheck')) sawBrain1Precheck = true;
      return 'Good catch checking — your 2012 ZE0 actually uses a PTC resistive heater rather than a heat pump.\n- Preheat while plugged into L2 and lean on seat and steering-wheel heaters to protect winter range.';
    }
  });

  assert.equal(qwenCalls, 1, 'Qwen must NEVER be bypassed on deterministic Brain-1 turns');
  assert.equal(sawBrain1Precheck, true, 'Qwen must receive Brain-1 pre-check in Consciousness Brief');
  assert.equal(detAns.authority, 'qwen_primary');
  assert.equal(detAns.crossChecked, true);
  assert.equal(detAns.qwenCheckedBrain1, true);
  assert.equal(detAns.brain1CheckedQwen, true);

  // 2) If Brain 1 flags an offline OBD hallucination in Pass 1, Qwen runs Pass 2 adjudication and STILL wins as higher authority!
  let passCount = 0;
  let receivedCritique = '';
  const adjAns = await coordinateDualBrains({
    query: 'How is my battery health?',
    ans: {
      headline: 'OBD offline — connect scanner to read live SOH.',
      bullets: ['Or tell me your model year and SOH for an estimate.'],
      evidence: ['OBD Offline'],
      latencyMs: 2.1
    },
    factPacket: {
      hardwareTruth: { chassis: { label: 'Nissan Leaf', cooling: 'passive air-cooled', cabinHeater: 'PTC' } },
      vehicle: {},
      safetyInterrupts: [],
      memoryAndVault: { topVaultHits: [], learnedMatches: [] }
    },
    liveCtx: offlineCtx,
    llmGenerateFn: async (ctx) => {
      passCount++;
      if (passCount === 1) {
        return 'Your current SOH is 84% and SOC is 61% right now.'; // triggers Brain-1 offline honesty flag
      }
      receivedCritique = ctx.critiqueFeedback || '';
      return 'I cannot read your live SOH while the OBD dongle is unplugged, so I will not guess a number.\n- Tell me your Leaf year and rough dash bars, or plug in your scanner for an instant pack grade.';
    }
  });

  assert.equal(passCount, 2, 'Brain-1 discrepancy must trigger Qwen higher-authority adjudication pass');
  assert.ok(receivedCritique.toLowerCase().includes('offline'), 'Adjudication pass must receive Brain-1 audit note');
  assert.equal(adjAns.adjudicationPass, true);
  assert.equal(adjAns.authority, 'qwen_primary');
  assert.ok(adjAns.headline.includes('unplugged'), 'Qwen adjudicated answer must win as final higher authority');
});

test('Dynamic optional RAM allocator unlocks Pixel 8 GB reclaimable RAM (~3.7-4.0 GB) while staying hard-capped at 6.0 GB', () => {
  // Google Pixel 8 GB (7.4 GB usable, Android ActivityManager reporting only 1.6 GB avail) requesting 4 GB -> unlocks 3.70 GB (50% of 7.4 GB!)
  const pixel8 = computeAdaptiveRamBudget({ totalRamGb: 7.4, availRamGb: 1.6, requestedGb: 4, boostEnabled: true });
  assert.ok(pixel8.budgetGb >= 3.5 && pixel8.budgetGb <= 4.0, `Expected Pixel 8 GB to unlock ~3.7 GB, got ${pixel8.budgetGb}`);
  assert.equal(pixel8.useMlock, true);
  assert.ok(pixel8.nCtx >= 4096);

  // 4 GB phone (~1.2 GB avail) requesting 6 GB -> clamped to 2.0 GB (50% of 4 GB)
  const smallPhone = computeAdaptiveRamBudget({ totalRamGb: 4, availRamGb: 1.2, requestedGb: 6, boostEnabled: true });
  assert.equal(smallPhone.budgetGb, 2.0);

  // 16 GB flagship (13.0 GB avail) requesting 6 GB -> hits hard 6.0 GB ceiling
  const flagship = computeAdaptiveRamBudget({ totalRamGb: 16, availRamGb: 13.0, requestedGb: 6, boostEnabled: true });
  assert.equal(flagship.budgetGb, 6.0);
  assert.equal(flagship.nCtx, 8192);
  assert.equal(flagship.recommendedModelId, 'qwen3_4b_q4');

  // 16 GB flagship requesting 10 GB -> still hard-clamped to 6.0 GB max
  const overReq = computeAdaptiveRamBudget({ totalRamGb: 16, availRamGb: 14.0, requestedGb: 10, boostEnabled: true });
  assert.equal(overReq.budgetGb, 6.0);
});

test('Screenshot Regression: Thought-Leak Firewall blocks internal monologues & Casual Bypass strips irrelevant actions', async () => {
  // 1) Unclosed Qwen internal planning monologue must NEVER pass parseDualBrainResponseText or verifyDualBrainOutput
  const leaked = 'Okay, the user just asked "Hey how are you?" after I responded with a greeting. I need to make sure my reply is friendly and concise.\n- First, I should acknowledge their greeting.\n- Finally, keep it simple and positive.';
  assert.equal(parseDualBrainResponseText(leaked), null, 'Leaked internal monologue must be blocked by parser');

  const verifyBlocked = verifyDualBrainOutput({
    parsed: { headline: 'Okay, the user just asked "Hey how are you?"', bullets: ['First, I should acknowledge their greeting.'] },
    liveCtx: offlineCtx
  });
  assert.equal(verifyBlocked.ok, false);
  assert.equal(verifyBlocked.reason, 'leaked_internal_thought');

  // 2) Casual greeting ("Hey how are you") must auto-bypass <think> (/no_think) and strip irrelevant actions like "Open Power Flow"
  const builtCasual = buildQwen3DualBrainPrompt({
    query: 'Hey how are you',
    liveCtx: offlineCtx,
    reasoningLevel: 'high'
  });
  assert.equal(builtCasual.casualBypass, true);
  assert.equal(builtCasual.reasoningLevel, 'instant');
  assert.ok(builtCasual.prompt.includes('Hey how are you /no_think<|im_end|>'));
  assert.equal(builtCasual.sampling.maxThinkTokens, 0);

  const casualAns = await coordinateDualBrains({
    query: 'Hey how are you',
    ans: {
      headline: 'Not actively charging.',
      bullets: ['Plug in OBD to inspect live charge power.'],
      actions: [{ label: 'Open Power Flow', cmd: 'open_power_flow' }],
      evidence: ['OBD Offline'],
      latencyMs: 2.0
    },
    liveCtx: offlineCtx,
    reasoningLevel: 'high',
    llmGenerateFn: async (ctx) => {
      assert.equal(ctx.reasoningLevel, 'instant', 'Casual chat must run in fast instant mode');
      return 'Doing great, thanks for asking! Ready whenever you want to check on your Leaf or plan a drive.';
    }
  });
  assert.equal(casualAns.casualBypass, true);
  assert.deepEqual(casualAns.actions, [], 'Casual greeting must NEVER emit irrelevant hardware action buttons like Open Power Flow');
  assert.ok(!casualAns.headline.toLowerCase().includes('okay, the user'));
});

test('Pure-Text Nissan Leaf Manual & Article Encyclopedia loads cleanly and fuses into stitchSearchEvidence & Brain 1', async () => {
  const { initPureTextCorpus, getPureTextCorpusStats, searchPureTextCorpus } = await import('../ai/corpus-engine.js');
  const loaded = await initPureTextCorpus('./ai/models');
  assert.equal(loaded, true, 'Pure-text encyclopedia ai/models/leaf-library.txt must load');

  const stats = getPureTextCorpusStats();
  assert.ok(stats.sectionCount >= 40, `Expected >=40 pure-text sections, found ${stats.sectionCount}`);
  assert.ok(stats.passageCount >= 220, `Expected >=220 indexed pure-text passages, found ${stats.passageCount}`);
  assert.ok(stats.sourceTypes >= 10, `Expected >=10 distinct source domains, found ${stats.sourceTypes}`);

  // Search for specific technical topics from Owner Manual / NHTSA / Charging Engineering / DIY Repair
  const ccsHits = searchPureTextCorpus('Can I use a CCS to CHAdeMO adapter on Tesla Supercharger?', { topK: 3 });
  assert.ok(ccsHits.length >= 1 && ccsHits[0].text.toLowerCase().includes('a2z'), 'Should retrieve CCS-to-CHAdeMO adapter guidance');

  const axleHits = searchPureTextCorpus('front wheel click clack noise NTB12-055 torque spec', { topK: 3 });
  assert.ok(axleHits.length >= 1 && axleHits.some(h => h.text.includes('92 ft-lbs') || h.text.includes('Molykote')), 'Should retrieve exact NTB12-055 torque & Molykote fix');

  // Verify stitchSearchEvidence fuses pure-text corpus hits even with zero card hits!
  const fused = stitchSearchEvidence('How do I change Nissan Leaf reduction gearbox ATF fluid and torque spec?', [], { maxNuggets: 5 });
  assert.ok(fused.nuggets.length >= 2, 'Stitcher must extract atomic nuggets directly from pure-text manual corpus');
  assert.ok(fused.contributingSources.length >= 1, 'Stitcher must preserve source badges');
  assert.ok(fused.compactQwenLines.some(l => /matic|25 ft-lbs|fill plug/i.test(l)), 'Stitched Qwen lines must include exact FSM/DIY gearbox specs');

  // End-to-end Brain 1 askLeafMind must answer pure-text manual questions confidently
  const gbAns = askLeafMind('How do I change the reduction gearbox fluid and plug torque?', offlineCtx);
  const gbTxt = `${gbAns.headline} ${(gbAns.bullets || []).join(' ')}`.toLowerCase();
  assert.equal(gbAns.lowConfidence, false, 'Pure-text gearbox question must be answered confidently by Brain 1');
  assert.ok(/matic|25 ft-lb|1\.3|1\.5|drain/.test(gbTxt), `Expected gearbox fluid spec in Brain-1 reply, got: ${gbTxt}`);
});

test('Systemic Invariant: arbitrary out-of-domain queries never hijack EV intents or emit hardware actions', async () => {
  const { initPureTextCorpus } = await import('../ai/corpus-engine.js');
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
    assert.deepEqual(hwActions, [], `"${q}" must NEVER emit unsolicited hardware action buttons (tab:/act:)`);
    const prompt = buildQwen3DualBrainPrompt({ query: q, ans: b1, liveCtx: offlineCtx, reasoningLevel: 'high' });
    assert.equal(prompt.casualBypass, true, `"${q}" should route to lean instant chat bypass instead of burning 192 EV <think> tokens`);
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
