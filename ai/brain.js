// LeafPulse v10.2.0 — LeafMind Max Core: Neuro-Symbolic Pipeline Orchestrator (ai/brain.js)
// Exposes askLeafMind(), analyzeLiveState(), recordCompletedTrip(), getLeafMindInspectorStats(),
// searchKnowledgeVault(), evaluateCausalGraph(), and exportGroundedContextPacket().

import {
  initEmbedder,
  isVectorEmbedderReady,
  isKnowledgeBundleReady,
  getEmbedderStatus,
  getKnowledgeBundle,
  embedText512
} from './embedder.js';

import { classifyIntent } from './intent-router.js';
import { hybridRetrieve } from './retriever.js';
import {
  buildMlpFeatures14,
  predictPhysicsGuidedWhPerMi,
  trainPhysicsMlpHuber,
  simulateSpeedStepTable
} from './physics-net.js';
import { evaluateCellAnomalies } from './cell-anomaly-net.js';
import { evaluateDiagnosticGraph } from './diagnostic-graph.js';
import {
  getVinLedgerSync,
  loadVinLedger,
  saveVinLedger,
  getLedgerMlpWeights,
  computeSohSlopeVsGeotab,
  recordSessionSnapshotToLedger
} from './memory-store.js';
import { composeZeroFluffResponse } from './synthesizer.js';
import { runLeafMindTools } from './tools.js';
import { evaluateReasoningCortex } from './reasoner.js';
import { buildConsciousState } from './consciousness.js';
import { evaluateDecisionCortex } from './decision-cortex.js';
import { evaluateMoralCompass } from './moral-compass.js';
import { evaluateBioPsychState } from './bio-psych.js';
import {
  observeLiveExperience,
  tryLearnFromUserStatement,
  evaluateEntityFollowUp
} from './experiential-learner.js';
import {
  composeHumanConversationalResponse,
  composeHumanDecisionResponse,
  buildGgfSystemPrompt
} from './humanizer.js';
import {
  getEnvelopeAllocation,
  LOCAL_VOICE_MODELS,
  downloadLocalVoiceModel
} from './local-llm-wasm.js';
import {
  lookupWebKnowledge,
  probeOnlineSources,
  getOnlineBrainState,
  subscribeOnlineState,
  initOnlineAutoConnect,
  getLearnedCacheStats
} from './web-grounder.js';
import {
  ensureVaultSeeded,
  ingestQuote,
  ingestWebKnowledgePacket,
  runRepetitiveReplay,
  synthesizeFromHallucinationEngine,
  getHallucinationEngineStats,
  scheduleBackgroundReplay
} from './hallucination-engine.js';

import {
  classifyPsychState,
  extractHypotheticalScenario,
  buildScenarioFactPacket,
  renderDualLayerScenarioResponse,
  renderPlainEnglishRepair,
  renderTechnicalDeepDive,
  enrichAnswerWithDualAudience
} from './psych-narrator.js';

const convMemory = {
  lastHyp: null,
  lastAnswer: null,
  lastFactPacket: null,
  lastPsychState: null,
  lastSubsystem: null,
  lastPackId: null,
  lastTopicQuery: '',
  history: []
};

export async function initLeafMind(basePath = './ai/models', opts = {}) {
  return initEmbedder(basePath, opts);
}

// Backward-compatible causal graph wrapper (preserves legacy alias 'weak_cell_sag' alongside 'single_weak_module_sag')
export function evaluateCausalGraph(ctx = {}) {
  const hyps = evaluateDiagnosticGraph(ctx);
  return hyps.map(h => (h.id === 'single_weak_module_sag' && ctx.legacyWeakId !== false
    ? { ...h, id: 'weak_cell_sag', canonicalId: 'single_weak_module_sag' }
    : h));
}

export function analyzeLiveState(liveCtx = {}, { recordToLedger = false } = {}) {
  const snap = liveCtx.snap || null;
  const vin = liveCtx.vehicleVin || 'DEFAULT_LEAF';
  const ledger = getVinLedgerSync(vin);
  const packId = snap?.spec?.id || liveCtx.packId || ledger.packId || null;
  const vehicleYear = liveCtx.vehicleYear || ledger.vehicleYear || null;

  const cellAnom = evaluateCellAnomalies(
    snap?.cells || liveCtx.cells || [],
    snap?.spread ?? liveCtx.spread ?? 0,
    ledger.weakCellCounts
  );

  if (recordToLedger && snap) {
    recordSessionSnapshotToLedger(vin, {
      soh: snap.soh ?? null,
      hx: snap.hx ?? null,
      ah: snap.ah ?? null,
      odoKm: liveCtx.odoKm ?? null,
      outlierCells: cellAnom.outliers,
      vehicleYear,
      packId
    });
  }

  const sohSlope = computeSohSlopeVsGeotab(
    ledger.sohHistory,
    vehicleYear,
    packId,
    snap?.soh ?? liveCtx.soh ?? null
  );

  const hypotheses = evaluateDiagnosticGraph({
    soh: snap?.soh ?? liveCtx.soh ?? null,
    hx: snap?.hx ?? liveCtx.hx ?? null,
    soc: snap?.soc ?? liveCtx.soc ?? null,
    ah: snap?.ah ?? liveCtx.ah ?? null,
    spread: snap?.spread ?? liveCtx.spread ?? 0,
    peakSpread: liveCtx.vehicleStats?.peakSpread ?? liveCtx.peakSpread ?? snap?.spread ?? 0,
    peakSpreadAmps: liveCtx.vehicleStats?.peakSpreadAmps ?? liveCtx.peakSpreadAmps ?? Math.abs(snap?.amps || 0),
    peakWeakIdx: liveCtx.vehicleStats?.peakWeakIdx || snap?.weakIdx || cellAnom.weakestCell,
    vMin: snap?.vMin ?? liveCtx.vMin ?? null,
    volt12V: liveCtx.volt12V ?? null,
    vehicleYear,
    avgF: snap?.avgF ?? liveCtx.avgF ?? null,
    ambientF: liveCtx.ambientF ?? snap?.avgF ?? null,
    frameLen: liveCtx.lastFrameLen ?? snap?.rawLen ?? null,
    odoKm: liveCtx.odoKm ?? null,
    qc: liveCtx.vehicleStats?.qc ?? liveCtx.qc ?? null,
    l1l2: liveCtx.vehicleStats?.l1l2 ?? liveCtx.l1l2 ?? null,
    heaterW: snap?.pwr?.heaterW ?? liveCtx.heaterW ?? 0,
    speedMph: liveCtx.speedMph ?? 0,
    gradePct: snap?.system1?.grade?.gradePct ?? liveCtx.gradePct ?? 0,
    isCharging: Boolean(snap?.pwr?.isCharging ?? liveCtx.isCharging),
    isReady: Boolean(snap?.vehiclePower?.mode === 'READY' || liveCtx.isReady),
    adapterName: liveCtx.adapterName || '',
    tpmsPsi: liveCtx.tpmsPsi || null,
    activeDtcs: liveCtx.activeDtcs || [],
    persistentWeakCells: cellAnom.persistentWeakCells,
    sohSlope,
    vcmSilent: Boolean(liveCtx.vcmSilent),
    attemptingClear: Boolean(liveCtx.attemptingClear)
  });

  return {
    vin: ledger.vin,
    cellAnom,
    sohSlope,
    hypotheses,
    ledger
  };
}

export async function recordCompletedTrip(trip = {}, vin = 'DEFAULT_LEAF') {
  const ledger = await loadVinLedger(vin);
  const miles = Number(trip.miles || 0);
  const kwh = Number(trip.kwh || trip.netKwh || 0);
  if (miles < 1.0 || Math.abs(kwh) < 0.25) {
    return { updated: false, reason: 'trip_below_threshold', ledger };
  }

  const actualWhPerMi = (kwh * 1000) / miles;
  const physInputs = {
    speedMph: Number(trip.avgSpeedMph || 38),
    gradePct: Number(trip.avgGradePct || 0),
    hvacKw: Number(trip.avgHvacKw || 0.3),
    tempF: Number(trip.tempF ?? 65)
  };
  const f14 = buildMlpFeatures14({
    ...physInputs,
    socPct: Number(trip.startSoc ?? 75),
    r0Mohm: Number(trip.r0Mohm ?? 85),
    regenRatio: Number(trip.regenRatio ?? 0.18)
  });

  const weights = getLedgerMlpWeights(ledger);
  const beforePred = predictPhysicsGuidedWhPerMi(weights, physInputs, f14);
  const trainRes = trainPhysicsMlpHuber(weights, physInputs, actualWhPerMi, {
    features14: f14,
    miles,
    kwh
  });

  if (trainRes.updated) {
    ledger.mlpWeights = Array.from(weights);
    const errPct = Math.abs(beforePred.predWhPerMi - actualWhPerMi) / Math.max(100, actualWhPerMi) * 100;
    const prevMae = ledger.mlpStats.rollingMaePct;
    ledger.mlpStats.tripsTrained = (ledger.mlpStats.tripsTrained || 0) + 1;
    ledger.mlpStats.rollingMaePct = Math.round(((prevMae !== null ? (prevMae * 0.75 + errPct * 0.25) : errPct)) * 10) / 10;
    ledger.mlpStats.lastResidualPct = Math.round(trainRes.residual * 1000) / 10;
  }

  ledger.recentTrips.unshift({
    ts: Date.now(),
    miles: Math.round(miles * 100) / 100,
    kwh: Math.round(kwh * 1000) / 1000,
    actualWhPerMi: Math.round(actualWhPerMi),
    predWhPerMi: beforePred.predWhPerMi,
    tempF: physInputs.tempF,
    speedMph: physInputs.speedMph
  });
  if (ledger.recentTrips.length > 25) ledger.recentTrips.pop();

  await saveVinLedger(ledger);
  return { updated: trainRes.updated, trainRes, ledger };
}

export function askLeafMind(rawQuery, liveCtx = {}) {
  const t0 = performance.now();
  const query = String(rawQuery || '').trim();
  const qVec = embedText512(query);
  const intentResult = classifyIntent(query, qVec, liveCtx);
  const { slots } = intentResult;

  // Conversational slot carry-over for natural follow-up questions ("what about in winter?")
  const explicitHyp = (slots.spec || slots.hasExplicitSoh || slots.year || slots.packKwh)
    ? {
        year: slots.year,
        packKwh: slots.packKwh,
        sohPct: slots.sohPct ?? 100,
        hasExplicitSoh: slots.hasExplicitSoh,
        socPct: slots.socPct ?? 100,
        spec: slots.spec
      }
    : null;

  if (explicitHyp && explicitHyp.spec) {
    convMemory.lastHyp = explicitHyp;
  }
  const isFollowUp = !explicitHyp && !liveCtx.snap && convMemory.lastHyp &&
    /\b(winter|cold|highway|freeway|worth|buy|price|cost|sell|charg|l1|l2|bars|that|it|same)\b/.test(slots.normalizedQuery);
  const activeHyp = explicitHyp || (isFollowUp ? convMemory.lastHyp : null);

  const hits = hybridRetrieve(query, liveCtx, { topK: 4, lambda: 0.78, queryVec: qVec });
  const analysis = analyzeLiveState(liveCtx, { recordToLedger: false });
  const weights = getLedgerMlpWeights(analysis.ledger);

  const snap = liveCtx.snap || null;
  const physInputs = {
    speedMph: slots.speedMph || liveCtx.speedMph || 55,
    gradePct: slots.gradePct ?? snap?.system1?.grade?.gradePct ?? 0,
    hvacKw: snap?.pwr ? ((snap.pwr.heaterW + snap.pwr.acW) / 1000) : (slots.tempF !== null && slots.tempF < 42 ? 1.8 : 0.3),
    tempF: slots.tempF ?? snap?.avgF ?? 65
  };
  const physicsMath = predictPhysicsGuidedWhPerMi(weights, physInputs);

  let speedTable = null;
  if (intentResult.primaryIntent === 'range_trip' || slots.miles || slots.matchedPin) {
    const dist = slots.matchedPin && liveCtx.smartRange?.pinForecasts
      ? (liveCtx.smartRange.pinForecasts.find(f => f.pin.id === slots.matchedPin.id)?.roadMiles || slots.miles || 25)
      : (slots.miles || 25);
    speedTable = simulateSpeedStepTable({
      distanceMi: dist,
      remainKwh: snap?.remainKwh ?? (activeHyp ? activeHyp.spec.kwhUsable * (activeHyp.sohPct / 100) * (activeHyp.socPct / 100) : 16.0),
      healthCapKwh: snap?.healthCapKwh ?? (activeHyp ? activeHyp.spec.kwhUsable * (activeHyp.sohPct / 100) : 21.3),
      reserveKwh: snap?.spec?.reserveKwh ?? activeHyp?.spec?.reserveKwh ?? 1.3,
      socPct: snap?.soc ?? activeHyp?.socPct ?? 75,
      gradePct: physInputs.gradePct,
      hvacKw: physInputs.hvacKw,
      tempF: physInputs.tempF,
      weights
    });
  }

  const bundle = getKnowledgeBundle();
  const latencyMs = Math.round((performance.now() - t0) * 100) / 100;
  const mode = isVectorEmbedderReady()
    ? 'potion32m_int8'
    : (isKnowledgeBundleReady() ? 'bm25_lowmem' : 'offline_rules');

  const base = composeZeroFluffResponse({
    query,
    intentResult,
    slots,
    hyp: activeHyp,
    isFollowUp,
    hits,
    hypotheses: analysis.hypotheses,
    cellAnom: analysis.cellAnom,
    speedTable,
    physicsMath,
    sohSlope: analysis.sohSlope,
    liveCtx,
    sourcesMap: bundle?.sources || {},
    latencyMs,
    mode
  });

  const sourcesMap = bundle?.sources || {};
  const cite = (ids) => [...new Set(ids)].filter(id => sourcesMap[id]).map(id => ({
    id, org: sourcesMap[id].org, title: sourcesMap[id].title, year: sourcesMap[id].year,
    docRef: sourcesMap[id].doc_ref || id, url: sourcesMap[id].url || null, type: sourcesMap[id].type || 'reference'
  }));

  // 1) Bare follow-ups ("what to do", "how do I fix it") → next steps for the previous topic
  const ql = slots.normalizedQuery || query.toLowerCase();

  // 1.02) 10-State Psychological Router (v15.0): plain-English repair, deep dive & hypothetical scenario physics
  const psychState = classifyPsychState(query, ql, liveCtx, convMemory);
  if (psychState === 'repair') {
    const repaired = renderPlainEnglishRepair(convMemory.lastFactPacket, convMemory.lastAnswer, liveCtx);
    const out = { ...base, ...repaired, speedTable: null, latencyMs };
    convMemory.lastAnswer = out;
    convMemory.lastPsychState = 'repair';
    return out;
  }
  if (psychState === 'deep_dive' && (convMemory.lastFactPacket || convMemory.lastAnswer)) {
    const deep = renderTechnicalDeepDive(convMemory.lastFactPacket, convMemory.lastAnswer);
    if (deep) {
      const out = { ...base, ...deep, speedTable: null, latencyMs };
      convMemory.lastAnswer = out;
      convMemory.lastPsychState = 'deep_dive';
      return out;
    }
  }
  const scenario = extractHypotheticalScenario(ql, slots, liveCtx);
  if (scenario.isHypothetical) {
    const packet = buildScenarioFactPacket(scenario, liveCtx, slots);
    packet.technicalBullets = renderDualLayerScenarioResponse(packet, psychState).technicalBullets;
    const narrated = renderDualLayerScenarioResponse(packet, psychState);
    const out = {
      ...base,
      ...narrated,
      speedTable: null,
      conscious: buildConsciousState({ query, liveCtx, history: convMemory.history }),
      decision: null,
      proof: { ...base.proof, tool: narrated.tool, psychState, scenario },
      latencyMs
    };
    convMemory.lastFactPacket = packet;
    convMemory.lastAnswer = out;
    convMemory.lastPsychState = psychState;
    convMemory.history.push({ q: query, psychState, ts: Date.now() });
    if (convMemory.history.length > 8) convMemory.history.shift();
    return out;
  }
  const isBareFollowUp = /^(so\s+)?(what (to do|should i do|now|do i do|next)|now what|how (do i|to) fix( (it|that|this))?|fix it|what can i do|any fix(es)?|and\??|why\??|explain( more)?|more|then\??)\s*\??$/.test(ql.trim());
  if (isBareFollowUp && convMemory.lastAnswer) {
    const prev = convMemory.lastAnswer;
    const steps = [...(prev.nextSteps || [])];
    for (const s of (prev.sources || [])) for (const a of (s.actions || [])) if (!steps.includes(a)) steps.push(a);
    const out = {
      ...prev,
      headline: `Next steps — ${prev.headline.replace(/[.:]$/, '')}:`,
      bullets: (steps.length ? steps : prev.bullets).slice(0, 4),
      speedTable: null,
      latencyMs
    };
    return out;
  }

  // 1.05) Detect truncated/incomplete fragments (e.g., "How many years f") before blindly querying the web
  const qTrim = String(query || '').trim();
  const looksCutOff = qTrim.length >= 4
    && /\s+[b-hj-z]$/i.test(qTrim)
    && !/\b\d+\s*[cfvwak]$/i.test(qTrim)
    && !/\b(?:grade|type|class|plan|part|option|mode|step)\s+[a-z]$/i.test(qTrim);
  if (looksCutOff) {
    const suggest = /\bhow\s+many\s+years\b/i.test(qTrim)
      ? 'Did you mean "How many years will my battery pack last?"'
      : 'Finish typing what you wanted to ask (or pick a quick prompt below) so I can give you an accurate answer.';
    return {
      ...base,
      headline: `Looks like that message got cut off ("${qTrim}").`,
      bullets: [
        suggest,
        'I’d rather ask you to finish the thought than guess from a half-typed fragment.'
      ],
      evidence: snap ? [`SOC ${snap.soc}%`, `SOH ${snap.soh ?? '--'}%`] : ['Awaiting full question'],
      actions: /\bhow\s+many\s+years\b/i.test(qTrim)
        ? [{ label: 'Ask: Battery Lifespan?', cmd: 'ask:How many years do you think my battery pack will last?' }]
        : [],
      speedTable: null,
      tool: 'Intent Clarification',
      lowConfidence: true,
      needsWebGrounding: false,
      latencyMs
    };
  }

  // 1.1) Passive Perception ("Seeing" live CAN milestones & saving lived experiences)
  if (snap) {
    convMemory.lastPackId = snap.spec?.id || convMemory.lastPackId;
    try { observeLiveExperience(liveCtx); } catch (e) {}
  } else if (liveCtx.packId) {
    convMemory.lastPackId = liveCtx.packId;
  }

  // 1.2) Thalamus & Limbic Appraisal (situational, motion & emotional awareness)
  const conscious = buildConsciousState({ query, liveCtx, history: convMemory.history });

  // 1.25) Interactive Teaching ("Remember...", "My commute is...")
  const learnedStmt = tryLearnFromUserStatement(query);

  // 1.26) Universal Cross-Tradition Moral Compass (Honesty/No-Cheating, Non-Harm, Fairness, Stewardship & Cleanliness)
  const moral = learnedStmt ? { triggered: false } : evaluateMoralCompass({ query, ql, conscious, liveCtx });

  // 1.27) Human Physiological & Psychological Awareness Engine
  const bioPsych = (learnedStmt || moral.triggered) ? { handled: false, physiologicalWatch: [] } : evaluateBioPsychState({ query, ql, conscious, liveCtx });

  // 1.28) Entity-Specific Follow-Up & Experiential Memory ("And is it a fire hazard", "What have you learned")
  const entityFollowUp = (learnedStmt || moral.triggered || bioPsych.handled)
    ? null
    : evaluateEntityFollowUp({ query, ql, convState: convMemory, liveCtx });

  // 1.3) Basal Ganglia Decision Cortex (mathematical utility & Bayesian models that beat LLMs)
  const decision = (learnedStmt || moral.triggered || bioPsych.handled || entityFollowUp)
    ? null
    : evaluateDecisionCortex(query, conscious, liveCtx, { hypotheses: analysis.hypotheses });

  // 1.4) Multi-turn Reasoning Cortex (subsystem power-rail resolution & pack-aware chemistry)
  const reasoned = evaluateReasoningCortex({
    query,
    ql,
    liveCtx,
    slots,
    convState: convMemory
  });
  if (reasoned.detectedSubsystem) {
    convMemory.lastSubsystem = reasoned.detectedSubsystem;
    convMemory.lastTopicQuery = query;
  }

  // 1.5) Human Partner Conversational Cortex (warmth, enthusiasm, social check-ins, frustration reset)
  const humanConv = (learnedStmt || moral.triggered || bioPsych.handled || entityFollowUp)
    ? null
    : composeHumanConversationalResponse({
        query,
        ql,
        conscious,
        liveCtx,
        convState: convMemory
      });

  // 2) Specialist tool belt (calculator, electrochem, degradation, weather, units)
  const toolCtx = {
    ...liveCtx,
    capKwh: snap?.healthCapKwh ?? (activeHyp ? Math.round(activeHyp.spec.kwhUsable * (activeHyp.sohPct / 100) * 10) / 10 : null) ?? null,
    learnedEff: liveCtx.smartRange?.predictedEff ?? snap?.activeEff ?? null
  };
  if (toolCtx.capKwh === null) delete toolCtx.capKwh;
  if (toolCtx.learnedEff === null) delete toolCtx.learnedEff;
  const tool = (learnedStmt || moral.triggered || bioPsych.handled || entityFollowUp || reasoned.handled || humanConv)
    ? null
    : runLeafMindTools(query, slots, toolCtx);

  let ans = base;
  if (learnedStmt) {
    ans = {
      ...base,
      headline: learnedStmt.headline,
      bullets: learnedStmt.bullets.slice(0, 3),
      actions: [],
      citations: [],
      sources: [],
      speedTable: null,
      tool: learnedStmt.tool,
      lowConfidence: false,
      needsWebGrounding: false,
      conscious,
      decision: null,
      proof: { ...base.proof, tool: learnedStmt.tool }
    };
  } else if (moral.triggered) {
    ans = {
      ...base,
      headline: moral.headline,
      bullets: moral.bullets.slice(0, 3),
      actions: [],
      citations: [],
      sources: [],
      speedTable: null,
      tool: moral.tool,
      lowConfidence: false,
      needsWebGrounding: false,
      conscious,
      moral,
      decision: null,
      proof: { ...base.proof, moralPillar: moral.pillar, moralVerdict: moral.verdict, tool: moral.tool }
    };
  } else if (bioPsych.handled) {
    ans = {
      ...base,
      headline: bioPsych.headline,
      bullets: bioPsych.bullets.slice(0, 3),
      actions: [],
      citations: [],
      sources: [],
      speedTable: null,
      tool: bioPsych.tool,
      lowConfidence: false,
      needsWebGrounding: false,
      conscious,
      decision: null,
      proof: { ...base.proof, tool: bioPsych.tool, mood: conscious.affect.mood }
    };
  } else if (entityFollowUp) {
    ans = {
      ...base,
      headline: entityFollowUp.headline,
      bullets: entityFollowUp.bullets.slice(0, 3),
      actions: [],
      citations: cite([...(entityFollowUp.sourceIds || [])]).slice(0, 4),
      sources: [],
      speedTable: null,
      tool: entityFollowUp.tool,
      lowConfidence: false,
      needsWebGrounding: false,
      conscious,
      decision: null,
      proof: { ...base.proof, tool: entityFollowUp.tool }
    };
  } else if (humanConv) {
    ans = {
      ...base,
      headline: humanConv.headline,
      bullets: (humanConv.bullets || []).slice(0, 3),
      actions: (humanConv.actions || []).slice(0, 3),
      citations: [],
      sources: [],
      speedTable: null,
      tool: humanConv.tool,
      lowConfidence: false,
      needsWebGrounding: false,
      conscious,
      decision: null,
      proof: { ...base.proof, mood: conscious.affect.mood, motion: conscious.motion.state, tool: humanConv.tool }
    };
  } else if (decision && !reasoned.handled) {
    const humDec = composeHumanDecisionResponse(decision, conscious, liveCtx);
    const extraBio = bioPsych.physiologicalWatch?.[0] && humDec.bullets.length < 3 ? [bioPsych.physiologicalWatch[0]] : [];
    ans = {
      ...base,
      headline: humDec.headline,
      bullets: [...humDec.bullets, ...extraBio].slice(0, 3),
      citations: base.citations,
      sources: base.sources,
      tool: humDec.tool,
      lowConfidence: false,
      needsWebGrounding: false,
      conscious,
      decision,
      proof: { ...base.proof, decision, mood: conscious.affect.mood, tool: humDec.tool }
    };
  } else if (reasoned.handled && reasoned.answer) {
    const rAns = reasoned.answer;
    ans = {
      ...base,
      headline: rAns.headline,
      bullets: (rAns.bullets || []).slice(0, 3),
      actions: (rAns.actions || base.actions).slice(0, 3),
      citations: cite([...(rAns.sourceIds || []), ...(base.citations || []).map(c => c.id)]).slice(0, 4),
      sources: base.sources,
      tool: rAns.tool || 'Reasoning Cortex',
      lowConfidence: false,
      needsWebGrounding: false,
      conscious,
      decision: null,
      proof: { ...base.proof, tool: rAns.tool || 'Reasoning Cortex', subsystem: reasoned.detectedSubsystem }
    };
  } else if (tool) {
    ans = {
      ...base,
      headline: tool.headline,
      bullets: tool.bullets.slice(0, 4),
      evidence: [...tool.evidence, ...base.evidence.filter(e => !/SOH 100%|12\/12 Bars|kWh Usable/.test(e) || !tool.hypOverride)].slice(0, 5),
      speedTable: tool.tool === 'Weather Range' || tool.tool === 'Degradation Model' || tool.tool === 'Calculator' || tool.tool === 'Unit Converter' ? null : base.speedTable,
      citations: tool.sourceIds.length ? cite([...tool.sourceIds, ...(base.citations || []).map(c => c.id)]).slice(0, 4) : base.citations,
      tool: tool.tool,
      nextSteps: tool.nextSteps || null,
      lowConfidence: false,
      needsWebGrounding: false,
      conscious,
      decision: null,
      proof: { ...base.proof, tool: tool.tool }
    };
  } else {
    const isFreshExternalLookup = /^(define|definition|meaning of|who (?:invented|discovered)|what is solid[\s-]?state)\b/i.test(query.trim());
    const asksConnection = /\b(connect|relate|relationship|between|together|link|tie .* together)\b/i.test(query);
    const assocCand = !isFreshExternalLookup
      ? synthesizeFromHallucinationEngine(query, liveCtx, { minConfidence: asksConnection ? 0.34 : 0.42 })
      : null;
    const hasLearnedMatch = assocCand && assocCand.selectedNodes.some(s => !s.node.role.startsWith('vault_'));
    const useAssoc = assocCand && (base.lowConfidence || asksConnection || (hasLearnedMatch && assocCand.peakScore >= 0.48));
    if (useAssoc) {
      ans = {
        ...base,
        headline: assocCand.headline,
        bullets: assocCand.bullets,
        evidence: [...base.evidence.filter(e => e !== 'OBD Offline'), `Hebbian ${assocCand.peakScore}`].slice(0, 5),
        citations: assocCand.sourceIds.length ? cite([...assocCand.sourceIds, ...(base.citations || []).map(c => c.id)]).slice(0, 4) : base.citations,
        tool: assocCand.tool,
        lowConfidence: false,
        needsWebGrounding: false,
        conscious,
        decision: null,
        proof: {
          ...base.proof,
          tool: assocCand.tool,
          hallucinationBridges: assocCand.selectedNodes.map(s => ({ role: s.node.role, energy: Math.round(s.energy * 100) / 100, text: s.node.text }))
        }
      };
    } else {
      ans = { ...base, conscious, decision: null };
    }
  }

  ans = enrichAnswerWithDualAudience(ans, psychState, liveCtx);
  scheduleBackgroundReplay();
  convMemory.lastAnswer = ans;
  convMemory.lastPsychState = psychState;
  convMemory.history.push({ q: query, mood: conscious.affect.mood, subsystem: reasoned.detectedSubsystem || null, ts: Date.now() });
  if (convMemory.history.length > 8) convMemory.history.shift();
  if (!reasoned.detectedSubsystem && !isBareFollowUp && ans.lowConfidence) {
    convMemory.lastTopicQuery = query;
  }
  return ans;
}

export async function askLeafMindSmart(rawQuery, liveCtx = {}, opts = {}) {
  const ans = askLeafMind(rawQuery, liveCtx);
  if (ans.psychState === 'repair' || !ans.needsWebGrounding || ans.tool) return ans;
  try {
    let lookupQuery = String(rawQuery || '').trim();
    const isStandaloneGeneralOrDefine = /^(define|definition|meaning of|what does .+ mean|who (?:is|was|invented|discovered)|what is (?:a|an|the)?\s)/i.test(lookupQuery);
    if (!isStandaloneGeneralOrDefine && convMemory.lastSubsystem && lookupQuery.split(/\s+/).length <= 7 && !/\b(leaf|nissan|battery)\b/i.test(lookupQuery)) {
      lookupQuery = `Nissan Leaf ${convMemory.lastSubsystem.replace(/_/g, ' ')} ${lookupQuery}`;
    }
    const domainHint = /\b(sleep|fatigue|drowsy|stress|anxiety|cortisol|hydration|circadian|psychology|physiology|focus)\b/i.test(lookupQuery)
      ? 'bio_psych'
      : 'general';
    const web = await lookupWebKnowledge(lookupQuery, {
      ...opts,
      domainHint,
      vehicleYear: liveCtx.vehicleYear || null
    });
    if (web && web.headline) {
      // Continuously ingest new web quotes into the Hallucination Replay Cortex & run cross-quote consolidation
      try { ingestWebKnowledgePacket(rawQuery, web); } catch (e) {}

      const tagMap = {
        grok: 'Grokipedia',
        dict: 'Dictionary Definition',
        pubmed: 'PubMed Research',
        science: 'Peer-Reviewed Science',
        nhtsa: 'NHTSA Safety',
        ddg: 'Verified Reference',
        wiki: 'Web Reference (Fallback)'
      };
      const sourceBadge = tagMap[web.providerKey] || 'Verified Knowledge';
      const upgraded = {
        ...ans,
        headline: web.headline,
        bullets: (web.bullets && web.bullets.length ? web.bullets : [web.sourceLabel]).slice(0, 3),
        evidence: [...(ans.evidence || []).filter(e => e !== 'OBD Offline'), web.fromCache ? 'Learned Cache' : sourceBadge].slice(0, 5),
        citations: [
          ...(ans.citations || []),
          {
            id: `web_${web.providerKey || 'grounder'}`,
            org: web.fromCache ? 'Cached Authority' : sourceBadge,
            title: web.sourceLabel,
            year: new Date().getFullYear(),
            docRef: web.sourceUrl || sourceBadge,
            url: web.sourceUrl || null,
            type: 'web_reference'
          }
        ].slice(0, 4),
        tool: web.fromCache ? 'Learned Knowledge Cache' : sourceBadge,
        lowConfidence: false,
        needsWebGrounding: false
      };
      convMemory.lastAnswer = upgraded;
      return upgraded;
    }
  } catch (e) {}
  return ans;
}

export {
  probeOnlineSources,
  getOnlineBrainState,
  subscribeOnlineState,
  initOnlineAutoConnect,
  getLearnedCacheStats,
  getEnvelopeAllocation,
  LOCAL_VOICE_MODELS,
  downloadLocalVoiceModel,
  buildGgfSystemPrompt,
  runRepetitiveReplay,
  getHallucinationEngineStats,
  ingestQuote
};

export function searchKnowledgeVault(rawQuery, topK = 8) {
  const q = String(rawQuery || '').trim();
  const bundle = getKnowledgeBundle();
  if (!bundle || !Array.isArray(bundle.cards)) return [];
  if (!q) return bundle.cards.slice(0, topK).map(card => ({ card, score: 1.0 }));
  return hybridRetrieve(q, {}, { topK, lambda: 0.85 });
}

export function getLeafMindInspectorStats(vin = 'DEFAULT_LEAF', liveSnap = null) {
  const emb = getEmbedderStatus();
  const analysis = analyzeLiveState({ snap: liveSnap, vehicleVin: vin }, { recordToLedger: false });
  return {
    engine: emb,
    vin: analysis.vin,
    mlpStats: analysis.ledger.mlpStats,
    sessionCount: analysis.ledger.sessionCount,
    sohSlope: analysis.sohSlope,
    persistentWeakCells: analysis.cellAnom.persistentWeakCells,
    currentOutliers: analysis.cellAnom.outliers,
    topHypotheses: analysis.hypotheses.slice(0, 4)
  };
}

export function exportGroundedContextPacket(snapOrQuery = {}, s1OutOrLive = null, extra = {}) {
  // Supports both exportGroundedContextPacket(snap, s1Out, extra) (v11.0 signature)
  // and exportGroundedContextPacket(queryString, liveState) (v10.2 signature)
  if (typeof snapOrQuery === 'string') {
    const ans = askLeafMind(snapOrQuery, s1OutOrLive || {});
    return {
      version: '10.2.0-max',
      query: snapOrQuery,
      headline: ans.headline,
      evidence: ans.evidence,
      proof: ans.proof,
      topHypotheses: ans.proof.hypotheses,
      sources: ans.sources
    };
  }

  const snap = snapOrQuery || {};
  const s1Out = s1OutOrLive || snap.system1 || null;
  const causal = evaluateCausalGraph({
    soh: snap.soh ?? null,
    hx: snap.hx ?? null,
    spread: snap.spread ?? 0,
    peakSpread: extra.peakSpread || snap.spread || 0,
    peakWeakIdx: extra.peakWeakIdx || snap.weakIdx || null,
    volt12V: extra.volt12V ?? null,
    vehicleYear: extra.vehicleYear ?? null,
    avgF: snap.avgF ?? null
  });

  return {
    version: '10.2.0-max',
    telemetry: {
      socPct: snap.soc ?? null,
      sohPct: snap.soh ?? null,
      hxPct: snap.hx ?? null,
      ah: snap.ah ?? null,
      remainKwh: snap.remainKwh ?? null,
      spreadMv: snap.spread ?? null,
      avgF: snap.avgF ?? null,
      safeMaxKw: s1Out?.sag?.safeMaxKw ?? null,
      r0Mohm: s1Out?.ecm?.r0Mohm ?? null,
      arrivalSocBand: s1Out?.conformal?.arrivalSocBand ?? null,
      cvarTailSoc: s1Out?.conformal?.cvarTailSoc ?? null
    },
    topHypotheses: causal.slice(0, 3)
  };
}
