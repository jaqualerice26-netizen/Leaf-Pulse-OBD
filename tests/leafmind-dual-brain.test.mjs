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
  classifyReasoningComplexity,
  formatConversationTurns,
  looksLikeLeakedInternalThought,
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

test('Section 1 Native C++ & Java Invariants: thinking-answer wipe fixed, KV warm prefix, lock-free cancel, big-core affinity & metrics parity', () => {
  const root = process.cwd();
  const cpp = fs.readFileSync(path.join(root, 'android/app/src/main/cpp/leafpulse_llama_jni.cpp'), 'utf8');
  const java = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/leafpulse/obd/LocalLlmPlugin.java'), 'utf8');

  // C++ JNI checks
  assert.ok(cpp.includes('Java_com_leafpulse_obd_LocalLlmPlugin_nativeCancel'), 'C++ must export nativeCancel');
  assert.ok(cpp.includes('Java_com_leafpulse_obd_LocalLlmPlugin_nativeWarmPrefix'), 'C++ must export nativeWarmPrefix');
  assert.ok(cpp.includes('g_cancel_requested'), 'C++ must guard prefill/decode with atomic g_cancel_requested');
  assert.ok(cpp.includes('NewDoubleArray(7)') && cpp.includes('last_lcp_reused'), 'C++ nativeGetMetrics must expose 7 metrics including LCP reused & prompt tokens');

  // Java plugin critical bugfix & upgrades
  assert.ok(
    !java.includes('maxThinkTokens > 0 && !raw.contains("</think>")'),
    'CRITICAL BUG REGRESSION: Java must NEVER wipe valid C++-cleaned post-</think> answers!'
  );
  assert.ok(java.includes('raw.contains("<think>") && !raw.contains("</think>")'), 'Java firewall must only suppress literal unclosed <think> tags');
  assert.ok(java.includes('nativeWarmPrefix') && java.includes('warmPrefix'), 'Java loadModel/prewarmModel must invoke nativeWarmPrefix');
  assert.ok(java.includes('nativeCancel') && java.includes('public void cancelGeneration'), 'Java must expose cancelGeneration -> nativeCancel');
  assert.ok(java.includes('detectPerformanceCoreCount') && java.includes('cpuinfo_max_freq'), 'Java must detect big/performance CPU cores via cpufreq');
  for (const key of ['"ttftMs"', '"lastTtftMs"', '"tokPerSec"', '"lastTokPerSec"', '"loadedModel"', '"activeFilename"', '"kvReusedTokens"', '"kvHitRatePct"']) {
    assert.ok(java.includes(key), `Java appendRuntimeMetrics must emit ${key}`);
  }
});

test('Section 1 Primary Model Matrix: Qwen3-1.7B primary on 8 GB Pixel Auto, Qwen3-4B on RAM Boost, Qwen3-0.6B on <=4 GB fallback', async () => {
  const { getRecommendedVoiceModelId } = await import('../ai/models-registry.js');

  assert.equal(
    getRecommendedVoiceModelId({ ramGb: 4.0, availRamGb: 1.2 }, { enabled: false, targetGb: 0 }),
    'qwen3_06b_q4',
    '4 GB device in Auto mode must safely recommend Qwen3-0.6B'
  );
  assert.equal(
    getRecommendedVoiceModelId({ ramGb: 7.4, availRamGb: 1.6 }, { enabled: false, targetGb: 0 }),
    'qwen3_1_7b_q4',
    '8 GB Pixel (7.4 GB usable) in Auto mode must recommend Qwen3-1.7B primary'
  );
  assert.equal(
    getRecommendedVoiceModelId({ ramGb: 7.4, availRamGb: 1.6 }, { enabled: true, targetGb: 4 }),
    'qwen3_4b_q4',
    '8 GB Pixel with 4 GB RAM Boost (~3.7 GB cap) must unlock Qwen3-4B'
  );
  assert.equal(
    getRecommendedVoiceModelId({ ramGb: 16.0, availRamGb: 13.0 }, { enabled: true, targetGb: 6 }),
    'qwen3_4b_q4',
    '16 GB flagship with 6 GB RAM Boost must recommend Qwen3-4B'
  );
});

test('Section 1 Turn-1 Static KV Warm Prefix is byte-identical across every reasoning level & turn type', async () => {
  const { getQwen3StaticWarmPrefix } = await import('../ai/local-llm-wasm.js');
  const warmPrefix = getQwen3StaticWarmPrefix();
  assert.ok(warmPrefix.startsWith('<|im_start|>system\n<role>'), 'Warm prefix must start at token 0 with Qwen3 system header + XML role');
  assert.ok(warmPrefix.endsWith('</examples>\n'), 'Warm prefix must end cleanly on newline after </examples>');

  for (const level of ['instant', 'balanced', 'high']) {
    const builtTech = buildQwen3DualBrainPrompt({ query: 'What fluid goes in the gearbox?', liveCtx: offlineCtx, reasoningLevel: level });
    const builtCasual = buildQwen3DualBrainPrompt({ query: 'Hey how are you?', liveCtx: offlineCtx, reasoningLevel: level });
    assert.ok(builtTech.prompt.startsWith(warmPrefix), `Technical ${level} prompt must start byte-for-byte with static warmPrefix`);
    assert.ok(builtCasual.prompt.startsWith(warmPrefix), `Casual ${level} prompt must start byte-for-byte with static warmPrefix`);
  }
});

test('Section 1 JS Native Bridge: prewarmLocalLlm warms static prefix, streams cleanly, captures metrics & cancels lock-free', async () => {
  const {
    markVoiceModelState,
    prewarmLocalLlm,
    generateGroundedLocalLlmReply,
    getLatestLlmRuntimeStats,
    cancelLocalLlmGeneration,
    getQwen3StaticWarmPrefix
  } = await import('../ai/local-llm-wasm.js');

  const prevWindow = globalThis.window;
  const prevStorage = globalThis.localStorage;
  const store = new Map();
  let capturedWarmPrefix = '';
  let cancelCalled = false;
  let listenerCb = null;

  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
  globalThis.window = {
    Capacitor: {
      Plugins: {
        LocalLlm: {
          async prewarmModel(opts) {
            capturedWarmPrefix = opts.warmPrefix || '';
            return {
              ok: true,
              loaded: true,
              loadedModel: opts.filename,
              activeFilename: opts.filename,
              ramBudgetMb: opts.ramBudgetMb,
              nCtx: opts.nCtx,
              mlockActive: true,
              warmedPrefixTokens: 312,
              perfCoreCount: 4
            };
          },
          async getStatus() {
            return { jniAvailable: true, loaded: true, activeFilename: 'Qwen3-1.7B-Q4_K_M.gguf', loadedModel: 'Qwen3-1.7B-Q4_K_M.gguf' };
          },
          async addListener(ev, cb) {
            if (ev === 'llmToken') listenerCb = cb;
            return { remove() { listenerCb = null; } };
          },
          async generate(opts) {
            if (listenerCb) {
              listenerCb({ streamId: opts.streamId, chunk: '<think>' });
              listenerCb({ streamId: opts.streamId, chunk: '</think>' });
              listenerCb({ streamId: opts.streamId, chunk: 'Use Nissan Matic S ATF (1.3 L).' });
            }
            return {
              text: 'Use Nissan Matic S ATF (1.3 L).\n- Torque drain and fill plugs to 25 ft-lb.',
              filename: opts.filename,
              loadedModel: opts.filename,
              ttftMs: 142.5,
              lastTtftMs: 142.5,
              tokPerSec: 18.4,
              lastTokPerSec: 18.4,
              kvCachedTokens: 410,
              kvReusedTokens: 312,
              promptTokens: 390,
              kvHitRatePct: 80.0
            };
          },
          async cancelGeneration() {
            cancelCalled = true;
            return { ok: true, cancelled: true };
          }
        }
      }
    }
  };

  try {
    markVoiceModelState('qwen3_1_7b_q4', true, { path: '/data/models/Qwen3-1.7B-Q4_K_M.gguf', bytes: 1110 * 1024 * 1024 });

    const pre = await prewarmLocalLlm({ ramGb: 7.4, availRamGb: 1.6 });
    assert.equal(pre.ok, true, 'prewarmLocalLlm must succeed');
    assert.equal(capturedWarmPrefix, getQwen3StaticWarmPrefix(), 'prewarmLocalLlm must pass exact static warmPrefix to native layer');

    const streamPhases = [];
    const reply = await generateGroundedLocalLlmReply({
      query: 'What fluid goes in the reduction gearbox?',
      liveCtx: offlineCtx,
      hwProfile: { ramGb: 7.4, availRamGb: 1.6 },
      reasoningLevel: 'balanced',
      onToken: (ev) => streamPhases.push(ev)
    });

    assert.ok(reply && reply.headline.includes('Matic S ATF'), 'Bridge must return parsed Qwen3-1.7B answer');
    assert.ok(streamPhases.some(e => e.phase === 'thinking'), 'Stream must emit thinking heartbeat phase');
    assert.ok(streamPhases.some(e => e.phase === 'answering' && e.text.includes('Matic S ATF')), 'Stream must emit clean answering phase');
    assert.ok(reply.technicalBullets[0].includes('18.4 tok/s') && reply.technicalBullets[0].includes('KV 80% hit'), 'Technical bullet must include tok/s and KV cache hit %');

    const stats = getLatestLlmRuntimeStats();
    assert.equal(stats.ttftMs, 142.5);
    assert.equal(stats.tokPerSec, 18.4);
    assert.equal(stats.kvReusedTokens, 312);
    assert.equal(stats.kvHitRatePct, 80.0);
    assert.equal(stats.warmedPrefixTokens, 312);
    assert.equal(stats.perfCoreCount, 4);

    const cancelRes = await cancelLocalLlmGeneration();
    assert.equal(cancelRes.ok, true);
    assert.equal(cancelCalled, true, 'cancelLocalLlmGeneration must call native cancelGeneration');
  } finally {
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
    if (prevStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = prevStorage;
  }
});

test('Section 2 Pure-Text Encyclopedia Scale, Source Diversity & 20-Query Precision/Latency Benchmark (<5 ms avg)', async () => {
  const { initPureTextCorpus, getPureTextCorpusStats, searchPureTextCorpus, stemCorpusToken } = await import('../ai/corpus-engine.js');
  await initPureTextCorpus('./ai/models');

  const stats = getPureTextCorpusStats();
  assert.ok(stats.sectionCount >= 85, `Expected >=85 pure-text encyclopedia sections, got ${stats.sectionCount}`);
  assert.ok(stats.passageCount >= 400, `Expected >=400 indexed atomic passages, got ${stats.passageCount}`);
  assert.ok(stats.wordCount >= 25000, `Expected >=25,000 condensed engineering words, got ${stats.wordCount}`);
  assert.ok(stats.sizeKb >= 160, `Expected >=160 KB condensed pure text, got ${stats.sizeKb} KB`);
  assert.ok(stats.sourceTypes >= 10, `Expected >=10 diverse source categories, got ${stats.sourceTypes}`);

  // Verify morphological stemmer handles automotive inflections without breaking codes
  assert.equal(stemCorpusToken('brakes'), 'brake');
  assert.equal(stemCorpusToken('clicking'), 'click');
  assert.equal(stemCorpusToken('fuses'), 'fuse');
  assert.equal(stemCorpusToken('24v700'), '24v700');
  assert.equal(stemCorpusToken('p312f'), 'p312f');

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
    { q: 'Why are all 3 blue dash LEDs flashing sequentially when I plug in?', expect: /charge timer|override|immediate/i }
  ];

  let hits = 0;
  const t0 = performance.now();
  for (const item of benchmark) {
    const res = searchPureTextCorpus(item.q, { topK: 3 });
    const joined = res.map(r => `${r.sectionTitle} ${r.text}`).join(' ');
    if (res.length > 0 && item.expect.test(joined)) {
      hits++;
    } else {
      assert.fail(`Benchmark miss on "${item.q}". Top hit was: ${res[0]?.sectionTitle || 'NONE'} — ${res[0]?.text?.slice(0, 120) || ''}`);
    }
  }
  const avgMs = (performance.now() - t0) / benchmark.length;
  assert.equal(hits, benchmark.length, `Expected 20/20 pure-text recall, got ${hits}/${benchmark.length}`);
  assert.ok(avgMs < 5.0, `Expected <5 ms average pure-text search latency, got ${avgMs.toFixed(2)} ms`);
});

test('Section 2 Anti-Chimera Gate: blocks grafting unrelated secondary passages & suppresses out-of-domain noise', async () => {
  const { initPureTextCorpus, searchPureTextCorpus } = await import('../ai/corpus-engine.js');
  await initPureTextCorpus('./ai/models');

  // 1) Out-of-domain queries must never produce high-scoring corpus hits
  for (const ood of ['How do I bake sourdough bread at home?', 'Why do cats purr when happy?']) {
    const hits = searchPureTextCorpus(ood, { topK: 3 });
    assert.ok(!hits.length || hits[0].score < 0.45, `Out-of-domain "${ood}" must stay below 0.45 (got ${hits[0]?.score})`);
  }

  // 2) Synthetic weak secondary card must be blocked from stitching into primary headline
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

test('Section 3 Adaptive Reasoning Complexity Router: fast-paths simple specs & casual turns while reserving High for deep reasoning', () => {
  // 1) Casual greeting -> instant
  const rCasual = classifyReasoningComplexity({ query: 'Hey how are you?', requestedLevel: 'high' });
  assert.equal(rCasual.effectiveLevel, 'instant');
  assert.equal(rCasual.casualBypass, true);

  // 2) Crisp 1-fact spec lookup with strong grounded search evidence -> instant fastpath (0 think tokens!)
  const rGroundedSpec = classifyReasoningComplexity({
    query: 'What is the wheel lug nut torque?',
    factPacket: { memoryAndVault: { searchEvidence: { topPassageScore: 0.88, primaryDirectCoverage: 0.75 } } },
    requestedLevel: 'high'
  });
  assert.equal(rGroundedSpec.effectiveLevel, 'instant');
  assert.equal(rGroundedSpec.reason, 'high_confidence_spec_fastpath');

  // 3) Crisp 1-fact spec lookup without strong pre-score -> balanced fastpath (96 think tokens instead of 192)
  const rSimpleSpec = classifyReasoningComplexity({
    query: 'What key fob battery fits a 2018 Leaf?',
    requestedLevel: 'high'
  });
  assert.equal(rSimpleSpec.effectiveLevel, 'balanced');
  assert.equal(rSimpleSpec.reason, 'simple_spec_balanced_fastpath');

  // 4) Active DTC or safety interrupt or multi-step diagnostic -> keeps full high (192 think tokens)
  const rDtc = classifyReasoningComplexity({
    query: 'What is the wheel lug nut torque?',
    liveCtx: { activeDtcs: [{ code: 'P312F', ecu: 'VCM' }] },
    requestedLevel: 'high'
  });
  assert.equal(rDtc.effectiveLevel, 'high');
  assert.equal(rDtc.reason, 'live_safety_or_dtc');

  const rDiag = classifyReasoningComplexity({
    query: 'Why does my SOC cliff drop from 42% to 12% on a steep winter hill?',
    requestedLevel: 'high'
  });
  assert.equal(rDiag.effectiveLevel, 'high');

  // 5) User explicit 'instant' preference is NEVER escalated
  const rUserInstant = classifyReasoningComplexity({
    query: 'Why does my SOC cliff drop from 42% to 12% on a steep winter hill?',
    liveCtx: { activeDtcs: ['P312F'] },
    requestedLevel: 'instant'
  });
  assert.equal(rUserInstant.effectiveLevel, 'instant');
});

test('Section 3 Hardened Thought-Leak & Prompt-XML Firewall + Headline Deduplication + Clean 4-Turn History', () => {
  const leaks = [
    'Thinking Process:\n1. Identify user intent.',
    'Wait, let me double check what the context says about this.',
    'According to <brain1_precheck>, the torque is 83 ft-lb.',
    'Based on <manual_and_vault_facts> you should check the 12V battery.',
    'My response should be warm and friendly without technical jargon.',
    'To answer this question, I need to check the live OBD status.'
  ];
  for (const sample of leaks) {
    assert.equal(looksLikeLeakedInternalThought(sample), true, `Must block leaked thought/XML: "${sample}"`);
    assert.equal(parseDualBrainResponseText(sample), null, `Parser must reject leaked draft: "${sample}"`);
  }

  // Deduplicate headline echoed verbatim as bullet 1 + strip robotic preamble
  const parsed = parseDualBrainResponseText(
    "Here's the answer: Torque all Leaf wheel lug nuts to 83 ft-lb (113 Nm) in a star pattern.\n- Torque all wheel lug nuts to 83 ft-lb (113 Nm) in a star pattern.\n- Re-torque after 50 miles if you swapped steel or alloy wheels."
  );
  assert.ok(parsed && parsed.headline.startsWith('Torque all Leaf wheel lug nuts'));
  assert.equal(parsed.bullets.length, 1, 'Duplicate bullet echoing headline must be removed');
  assert.ok(parsed.bullets[0].includes('Re-torque after 50 miles'));

  // 4-turn history cleaner strips <think> tags and drops leaked turns
  const history = [
    { q: 'Turn 1', a: '<think>secret</think>Answer 1' },
    { q: 'Turn 2', a: 'Okay, the user just asked Turn 2 so I should reply nicely.' },
    { q: 'Turn 3', a: 'Answer 3' },
    { q: 'Turn 4', a: 'Answer 4' },
    { q: 'Turn 5', a: 'Answer 5' }
  ];
  const cleanedTurns = formatConversationTurns(history, 4);
  assert.equal(cleanedTurns.length, 3, 'Must drop leaked Turn 2 while keeping clean recent turns within 4-turn window');
  assert.ok(cleanedTurns.every(t => !t.assistant.includes('<think>') && !t.assistant.includes('Okay, the user')));
});

test('Section 3 Active DTC Context, Elliptical Follow-Up Threading & Expanded RLVR Guardrails', async () => {
  // 1) Active DTCs & elliptical follow-up focus appear cleanly in Consciousness Brief
  const brief = buildConsciousnessBrief({
    query: 'What about in winter?',
    liveCtx: {
      ...liveCtxWithLow12v,
      activeDtcs: [{ code: 'P312F', ecu: 'VCM' }, { code: 'U1000', ecu: 'LBC' }]
    },
    convMemory: { lastTopicQuery: 'How far can my 2015 Leaf drive at 65 mph?' }
  });
  assert.ok(brief.includes('<active_dtcs>P312F (VCM), U1000 (LBC)</active_dtcs>'), 'Brief must inject active DTCs');
  assert.ok(brief.includes('<conversation_focus>Follow-up to prior topic: How far can my 2015 Leaf drive at 65 mph?</conversation_focus>'), 'Brief must thread elliptical follow-ups');

  // 2) Guardrail 0: Prompt XML tag leak triggers rejection
  const xmlV = verifyDualBrainOutput({
    parsed: { headline: 'Looking at <live_obd> your battery is fine.', bullets: [] },
    liveCtx: offlineCtx
  });
  assert.equal(xmlV.ok, false);
  assert.equal(xmlV.reason, 'leaked_prompt_xml');

  // 3) Guardrail 2: Connected OBD consistency (reject "OBD is offline" and wild SOC mismatch)
  const connOfflineV = verifyDualBrainOutput({
    parsed: { headline: 'Your OBD scanner is currently offline, so plug it in first.', bullets: [] },
    liveCtx: liveCtxWithLow12v
  });
  assert.equal(connOfflineV.ok, false);
  assert.equal(connOfflineV.reason, 'contradicted_live_obd_connected');

  const connSocV = verifyDualBrainOutput({
    parsed: { headline: 'Your current SOC is 96% right now.', bullets: [] },
    liveCtx: liveCtxWithLow12v // live SOC is 54.0%
  });
  assert.equal(connSocV.ok, false);
  assert.equal(connSocV.reason, 'contradicted_live_obd_soc');

  // 4) Guardrail 4: Expanded chassis hardware contradictions (no_epedal & no_liquid_cooling)
  const epedalV = verifyDualBrainOutput({
    parsed: { headline: 'Your 2015 AZE0 Leaf has e-Pedal enabled from the center console.', bullets: [] },
    factPacket: {
      hardwareTruth: { premiseMismatch: { type: 'no_epedal', correction: 'e-Pedal was introduced on the 2018 ZE1 Leaf.' } }
    },
    liveCtx: offlineCtx
  });
  assert.equal(epedalV.ok, false);
  assert.equal(epedalV.reason, 'contradicted_chassis_hardware');

  const liqV = verifyDualBrainOutput({
    parsed: { headline: 'The Nissan Leaf battery uses active liquid cooling loops.', bullets: [] },
    factPacket: {
      hardwareTruth: { premiseMismatch: { type: 'no_liquid_cooling', correction: 'All 2011-2025 Nissan Leaf packs are passive air-cooled.' } }
    },
    liveCtx: offlineCtx
  });
  assert.equal(liqV.ok, false);
  assert.equal(liqV.reason, 'contradicted_chassis_hardware');

  // 5) Guardrail 5: Everyday non-EV question blocks awkward CHAdeMO/OBD hijack and adjudicates cleanly in instant mode
  let adjCalls = 0;
  let adjMode = '';
  const coffeeAns = await coordinateDualBrains({
    query: 'Why do cats purr when they are happy?',
    ans: {
      headline: 'No Leaf match.',
      bullets: [],
      lowConfidence: true,
      proof: { inDomain: false },
      evidence: ['OBD Offline'],
      latencyMs: 1.5
    },
    factPacket: {
      safetyInterrupts: [],
      memoryAndVault: { searchEvidence: { topPassageScore: 0.1 } }
    },
    liveCtx: offlineCtx,
    reasoningLevel: 'high',
    llmGenerateFn: async (ctx) => {
      adjCalls++;
      if (adjCalls === 1) {
        return 'Your OBD is offline and you are not actively charging on CHAdeMO right now.';
      }
      adjMode = ctx.reasoningLevel;
      return 'Cats purr by rapidly vibrating their laryngeal muscles as they breathe in and out—usually when content, relaxed, or self-soothing.';
    }
  });
  assert.equal(adjCalls, 2, 'EV diagnostic hijack on casual general question must trigger adjudication');
  assert.equal(adjMode, 'instant', 'Casual EV-hijack adjudication must run in instant mode');
  assert.equal(coffeeAns.adjudicationPass, true);
  assert.ok(coffeeAns.brain1Flags.includes('unsolicited_ev_hijack_on_casual_turn'));
  assert.ok(coffeeAns.headline.toLowerCase().includes('laryngeal') || coffeeAns.headline.toLowerCase().includes('purr'));
});

test('Section 4 96-Cell Robust MAD Unmasking, Physical Module Clustering & 0xFFFF Sense-Tap Guard', async () => {
  const { evaluateCellAnomalies } = await import('../ai/cell-anomaly-net.js');
  const { createSagHorizonState, evaluateSagHorizon } = await import('../ai/sag-horizon-net.js');

  // 1) Multi-outlier pack where classical sigma inflates: Module #12 (#23 & #24) + Cell #51 sag simultaneously
  const cells = Array(96).fill(3850);
  cells[22] = 3650; // Cell #23 (-200 mV, Module #12)
  cells[23] = 3670; // Cell #24 (-180 mV, Module #12)
  cells[50] = 3740; // Cell #51 (-110 mV, Module #26)

  const anom = evaluateCellAnomalies(cells, 200, {});
  assert.equal(anom.medianMv, 3850);
  assert.equal(anom.outliers.length, 3, 'Robust MAD must unmask all 3 weak cells without outlier masking');
  assert.equal(anom.moduleClusters[0].moduleNum, 12, 'Adjacent weak cells #23 & #24 must cluster into Module #12');
  assert.deepEqual(anom.moduleClusters[0].cells.sort((a, b) => a - b), [23, 24]);
  assert.equal(anom.headroomMv, 600);
  assert.equal(anom.severity, 'CRITICAL_SAG');
  assert.ok(anom.summary.includes('Module #12'), `Expected Module #12 in summary, got: ${anom.summary}`);

  // 2) Masked 0xFFFF (65535 mV) sense-tap fault must NOT corrupt Sag Horizon spreadMv or safeMaxKw
  const maskedCells = Array(96).fill(3800);
  maskedCells[10] = 65535; // 0xFFFF masked channel
  maskedCells[40] = 3770;  // minor 30 mV dip
  const maskedAnom = evaluateCellAnomalies(maskedCells, null, {});
  assert.equal(maskedAnom.maskedCount, 1);
  assert.equal(maskedAnom.severity, 'SENSE_FAULT');
  assert.equal(maskedAnom.spreadMv, 30, 'Masked 0xFFFF tap must be excluded from electrochemical spreadMv');

  const sag = evaluateSagHorizon(createSagHorizonState(), {
    cells: maskedCells, volts: 364.8, amps: 10, r0Mohm: 85, specMaxKw: 110, sohPct: 82
  });
  assert.equal(sag.maskedCount, 1);
  assert.equal(sag.spreadMv, 30, 'Sag Horizon must ignore 0xFFFF masked channel');
  assert.ok(sag.safeMaxKw > 20 && sag.safeMaxKw <= 110, `Expected realistic safeMaxKw, got ${sag.safeMaxKw}`);
  assert.equal(sag.headroomMv, 720);
});

test('Section 4 Multi-ECU DTC Cascade Triage, BMS Tamper Forensic Audit & Protected-DTC Guardrail', async () => {
  const { evaluateDiagnosticGraph, triageMultiEcuDtcs, evaluateBmsFraudAudit } = await import('../ai/diagnostic-graph.js');

  // 1) 12V brownout ghost cascade across 3 ECUs demotes U1000/C1109 into secondaryGhosts
  const cascade = triageMultiEcuDtcs(
    [
      { code: 'U1000', ecu: 'VCM' },
      { code: 'U1000', ecu: 'LBC' },
      { code: 'C1109', ecu: 'ABS' }
    ],
    { volt12V: 11.5 }
  );
  assert.equal(cascade.is12vCascade, true);
  assert.equal(cascade.rootCauses[0].code, '12V-AUX');
  assert.equal(cascade.secondaryGhosts.length, 3);
  assert.ok(cascade.summary.includes('11.5 V'));

  // 2) Active NHTSA Recall Pack-Trigger P4A38 -> Top-1 CRITICAL + Do-Not-Clear Guardrail blocks unsafe clear advice
  const hyps = evaluateDiagnosticGraph({ activeDtcs: ['P4A38'], vehicleYear: 2021, volt12V: 12.6 });
  assert.equal(hyps[0].id, 'recall_pack_trigger_p4a38');
  assert.equal(hyps[0].severity, 'CRITICAL');

  const p4Triage = triageMultiEcuDtcs([{ code: 'P4A38', ecu: 'LBC' }], { volt12V: 12.6 });
  assert.equal(p4Triage.doNotClearCodes.length, 1);
  assert.equal(p4Triage.doNotClearCodes[0].code, 'P4A38');

  const unsafeClearCheck = verifyDualBrainOutput({
    parsed: { headline: 'Go ahead and clear the fault codes with your OBD scanner and keep driving.', bullets: [] },
    factPacket: { liveDiagnostics: { dtcTriage: p4Triage } },
    liveCtx: offlineCtx
  });
  assert.equal(unsafeClearCheck.ok, false);
  assert.equal(unsafeClearCheck.reason, 'unsafe_clear_protected_dtc');

  const safeClearCheck = verifyDualBrainOutput({
    parsed: { headline: 'Do NOT clear the P4A38 code — it is your dealer proof for a free NHTSA recall battery replacement.', bullets: [] },
    factPacket: { liveDiagnostics: { dtcTriage: p4Triage } },
    liveCtx: offlineCtx
  });
  assert.equal(safeClearCheck.ok, true);

  // 3) Composite 0-100 BMS Fraud Audit distinguishes tampered vs healthy cars
  const tampered = evaluateBmsFraudAudit({
    soh: 94, hx: 52, peakSpread: 95, peakSpreadAmps: 40, odoKm: 45000, qc: 12, l1l2: 20, vehicleYear: 2015
  });
  assert.equal(tampered.verdict, 'LIKELY_TAMPERED');
  assert.ok(tampered.riskScore >= 80, `Expected high tamper score >=80, got ${tampered.riskScore}`);
  assert.ok(tampered.flags.length >= 3);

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

  assert.ok(windWh > calmWh + 35, `15 mph headwind at 60 mph must add >35 Wh/mi aero drag (${calmWh.toFixed(1)} -> ${windWh.toFixed(1)})`);
  assert.ok(wetLowPsiWh > windWh + 10, `Wet road + 28 PSI must add rolling drag (${windWh.toFixed(1)} -> ${wetLowPsiWh.toFixed(1)})`);

  const flatTbl = simulateSpeedStepTable({ distanceMi: 30, remainKwh: 14, healthCapKwh: 21.3, socPct: 70, spreadMv: 16 });
  const climbSagTbl = simulateSpeedStepTable({
    distanceMi: 30, remainKwh: 14, healthCapKwh: 21.3, socPct: 70, elevationGainFt: 2000, spreadMv: 110
  });
  assert.ok(climbSagTbl[1].arrivalSocPct < flatTbl[1].arrivalSocPct - 5, '+2000 ft climb must visibly reduce arrival SOC');
  assert.ok(climbSagTbl[1].effectiveReserveKwh > flatTbl[1].effectiveReserveKwh + 0.4, '110 mV cell spread must raise effective Turtle reserve kWh');
});

test('Section 4 End-to-End Consciousness Brief Wiring: <cell_ekg>, <dtc_triage>, <bms_audit>, <live_diagnostics> + KV Prefix Intact', async () => {
  const { getQwen3StaticWarmPrefix } = await import('../ai/local-llm-wasm.js');

  const badCells = Array(96).fill(3760);
  badCells[22] = 3610; // Cell #23 (Module #12)
  badCells[23] = 3625; // Cell #24 (Module #12)

  const richLiveCtx = {
    snap: {
      spec: { id: 'ze1_40', reserveKwh: 2.0 },
      packLabel: 'ZE1 40 kWh',
      soh: 93.0,
      hx: 54.0,
      spread: 150,
      weakIdx: 23,
      vMin: 3610,
      soc: 58.0,
      avgF: 68,
      remainKwh: 19.5,
      healthCapKwh: 34.0,
      milesSelected: 64,
      activeEff: 3.6,
      cells: badCells,
      pwr: { isCharging: false, isRegen: false, heaterW: 0, acW: 0 },
      system1: { sag: { safeMaxKw: 48.5 } }
    },
    volt12V: 11.5,
    vehicleYear: 2020,
    odoKm: 52000,
    vehicleStats: { qc: 10, l1l2: 22, peakSpread: 150, peakSpreadAmps: 45, peakWeakIdx: 23 },
    activeDtcs: [
      { code: 'P4A38', ecu: 'LBC' },
      { code: 'U1000', ecu: 'VCM' }
    ]
  };

  let capturedPrompt = '';
  let capturedBrief = '';
  const res = await askLeafMindSmart('Audit this used 2020 Leaf right now — is it safe to buy?', richLiveCtx, {
    llmGenerateFn: async (ctx) => {
      const built = buildQwen3DualBrainPrompt(ctx);
      capturedPrompt = built.prompt;
      capturedBrief = built.brief;
      return 'Do NOT buy this 2020 Leaf at normal market price and do NOT clear P4A38 — it shows strong BMS tamper signs (93% SOH vs 54% Hx) plus severe Module #12 sag.\n- Your 12V is also low at 11.5 V causing the U1000 ghost code.';
    }
  });

  assert.ok(capturedPrompt.startsWith(getQwen3StaticWarmPrefix()), 'Turn-1 static KV warm prefix must remain 100% byte-identical');
  assert.ok(capturedBrief.includes('<cell_ekg') && capturedBrief.includes('Module #12'), 'Brief must inject <cell_ekg> with Module #12 cluster');
  assert.ok(capturedBrief.includes('<dtc_triage') && capturedBrief.includes('P4A38'), 'Brief must inject <dtc_triage> with P4A38 warning');
  assert.ok(capturedBrief.includes('<bms_audit') && capturedBrief.includes('LIKELY_TAMPERED'), 'Brief must inject <bms_audit> with LIKELY_TAMPERED verdict');
  assert.ok(capturedBrief.includes('<live_diagnostics>'), 'Brief must inject top CRITICAL/ALERT <live_diagnostics>');
  assert.equal(res.dualBrainCoordinated, true);
});

// =========================================================================
// SECTION 5 TESTS: Co-Pilot Chat UI, Live Streaming Polish & Inspector
// =========================================================================

test('Section 5 Co-Pilot Chat UI: instant Stop button, live thinking/answering stream states & unboxed telemetry strip', () => {
  const root = process.cwd();
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const ui = fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8');

  // Composer Stop & Ask buttons
  assert.ok(html.includes('id="cpAskBtn"'), 'Co-Pilot composer must expose #cpAskBtn');
  assert.ok(html.includes('id="cpStopBtn"') && html.includes('onclick="stopCopilotGeneration()"'), 'Co-Pilot composer must expose #cpStopBtn wired to stopCopilotGeneration()');
  assert.ok(html.includes('id="cpNetPill"') && html.includes('v18.0'), 'Must preserve cpNetPill and v18.0 markers');

  // Stop & streaming lifecycle in js/ui.js
  assert.ok(ui.includes('cancelLocalLlmGeneration'), 'js/ui.js must import and invoke cancelLocalLlmGeneration');
  assert.ok(ui.includes('export async function stopCopilotGeneration()'), 'js/ui.js must implement stopCopilotGeneration');
  assert.ok(ui.includes('activeCopilotGenId') && ui.includes('setCopilotGeneratingUi'), 'js/ui.js must guard async streaming with activeCopilotGenId cancellation token');
  assert.ok(ui.includes('renderStreamingBubbleHtml') && ui.includes('cp-stream-status thinking') && ui.includes('cp-stream-status answering'), 'Streaming bubble must render distinct thinking & answering states');
  assert.ok(ui.includes('cp-stream-caret') && ui.includes('isThreadNearBottom'), 'Streaming UI must include blinking caret and smart scroll-lock');
  assert.ok(ui.includes('buildCopilotMetaStripHtml') && ui.includes('cp-meta-strip') && ui.includes('tok/s') && ui.includes('TTFT'), 'Completed replies must render unboxed tabular telemetry strip');
});

test('Section 5 Conscious Core Inspector: Qwen3-1.7B/4B controls, Pre-Warm KV, live KV/core telemetry & pure-text encyclopedia stats', async () => {
  const root = process.cwd();
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const ui = fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8');
  const { getLeafMindInspectorStats } = await import('../ai/copilot-engine.js');

  // Inspector markup checks
  assert.ok(html.includes('id="lmPrewarmLlmBtn"') && html.includes('onclick="prewarmInspectorLlm()"'), 'Inspector must expose Pre-Warm KV button');
  assert.ok(html.includes('value="qwen3_1_7b_q4"') && html.includes('value="qwen3_4b_q4"'), 'Inspector model selector must offer Qwen3-1.7B primary and Qwen3-4B boost');
  assert.ok(html.includes('data-ram-gb="0"') && html.includes('data-ram-gb="6"'), 'Inspector must expose RAM Boost controls');
  assert.ok(html.includes('data-reasoning="instant"') && html.includes('data-reasoning="balanced"') && html.includes('data-reasoning="high"'), 'Inspector must expose Instant/Balanced/High reasoning buttons');

  // Inspector JS telemetry wiring checks
  assert.ok(ui.includes('export async function prewarmInspectorLlm()'), 'js/ui.js must implement prewarmInspectorLlm');
  assert.ok(ui.includes('warmedPrefixTokens') && ui.includes('perfCoreCount') && ui.includes('kvHitRatePct'), 'Inspector runtime must surface warmedPrefixTokens, perfCoreCount, and kvHitRatePct');
  assert.ok(ui.includes('getRecommendedVoiceModelId') && ui.includes('getPureTextCorpusStats'), 'Inspector must surface device-matched recommendation and pure-text corpus stats');

  // Runtime inspector stats verification
  const stats = getLeafMindInspectorStats('1N4BZ0CP3HC000001', null);
  assert.ok(stats.corpus && stats.corpus.sectionCount >= 80, `Inspector stats must include pure-text encyclopedia corpus (${stats.corpus?.sectionCount} sections)`);
  assert.ok(stats.corpus.sizeKb >= 120 && stats.corpus.wordCount >= 18000, `Pure-text encyclopedia corpus sizeKb (${stats.corpus.sizeKb}) & wordCount (${stats.corpus.wordCount}) must be surfaced`);
});

test('Section 5 Mobile Sheet Ergonomics & Accessibility CSS: 44px touch targets, tabular-nums, focus-visible, reduced motion & safe-area preservation', () => {
  const root = process.cwd();
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');

  for (const token of [
    '.cp-stop-btn',
    '.cp-stream-status',
    '.cp-stream-bar-fill',
    '.cp-stream-caret',
    '.cp-meta-strip',
    '.insp-ctrl-row',
    '.insp-seg-row',
    'font-variant-numeric: tabular-nums',
    ':focus-visible',
    '@media (prefers-reduced-motion: reduce)',
    'var(--sat',
    '--kb'
  ]) {
    assert.ok(css.includes(token), `styles.css must include ${token}`);
  }
});




