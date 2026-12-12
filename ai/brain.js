// LeafPulse v20.0 — Pure Offline LeafMind Companion, Coach & Diagnostic Orchestrator (ai/brain.js)
// Combines Blink-8M + 2+ MB Multi-Source Pure-Text Leaf Encyclopedia, Typed Telemetry Provenance,
// Dual-Track RLVR Self-Critic, Multi-Angle Offline Corpus Repair, and System 1 Neuro-Physics.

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
  initPureTextCorpus,
  warmPureTextCorpus,
  getPureTextCorpusStats,
  searchPureTextCorpus
} from './corpus-engine.js';
import {
  buildMlpFeatures14,
  predictPhysicsGuidedWhPerMi,
  trainPhysicsMlpHuber,
  simulateSpeedStepTable
} from './physics-net.js';
import { evaluateCellAnomalies } from './cell-anomaly-net.js';
import {
  evaluateDiagnosticGraph,
  triageMultiEcuDtcs,
  evaluateBmsFraudAudit
} from './diagnostic-graph.js';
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
import { buildConsciousState, appraiseUserAffect } from './consciousness.js';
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
import { stitchSearchEvidence } from './search-stitcher.js';
import {
  lookupWebKnowledge,
  searchCachedWebKnowledge,
  probeOnlineSources,
  getOnlineBrainState,
  subscribeOnlineState,
  initOnlineAutoConnect,
  initWebKnowledgeCache,
  getLearnedCacheStats,
  detectUnfamiliarTerms,
  extractSlangOrTerm,
  disambiguateWordWithGrokipedia,
  shouldVerifyFactualAnswer,
  verifyAnswerWithGoogle,
  expandAnswerWithGoogle,
  isPersonalTelemetryQuery,
  clearVerifyMemoForTest
} from './web-grounder.js';
import {
  ingestQuote,
  ingestWebKnowledgePacket,
  runRepetitiveReplay,
  synthesizeFromHallucinationEngine,
  getHallucinationEngineStats,
  scheduleBackgroundReplay,
  clearHallucinationMemoryForTest
} from './hallucination-engine.js';
import {
  classifyPsychState,
  renderDualLayerScenarioResponse,
  renderPlainEnglishRepair,
  renderTechnicalDeepDive,
  enrichAnswerWithDualAudience,
  isPlainEnglishRepairQuery,
  isTechnicalDeepDiveQuery
} from './psych-narrator.js';
import {
  gatherDistilledFactPacket,
  resolveChassisTruth
} from './micro-swarm.js';
import {
  initPreloadedLearnedCache,
  initGapLearnerStorage,
  retrieveLearnedFacts,
  rememberVerifiedFact,
  composePairedInference,
  isConversationalOrLowSignalQuery,
  getGapLearnerStats,
  getLoggedGaps,
  getSortedLearnedCatalog,
  getLearnedVaultCards,
  exportLearnedFactsAsSftJsonl
} from './gap-learner.js';
import {
  evaluateAndRefineSync,
  evaluateAndRefineAsync
} from './self-critic.js';
import {
  evaluateTelemetryState,
  checkHardwarePremises,
  checkCausalBoundary,
  applyPolarityVerdictToAnswer,
  evaluateTelemetryDiagnosticsAndRisk
} from './cognitive-guardrails.js';

const COACHING_KEY = 'lp_coaching_mode_v20';
const COACHING_PROFILES = {
  quick: { id: 'quick', label: 'Quick Answer', desc: 'Crisp headline + up to 2 direct actions', maxBullets: 2 },
  coach: { id: 'coach', label: 'Companion Coach', desc: 'Balanced plain-English rationale + road tips', maxBullets: 3 },
  master: { id: 'master', label: 'Master Tech', desc: 'Full specs, torque values, PIDs & citations', maxBullets: 4 }
};
let memCoachingMode = 'coach';

export function getCoachingMode() {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(COACHING_KEY);
      if (saved && COACHING_PROFILES[saved]) return saved;
    }
  } catch (e) {}
  return COACHING_PROFILES[memCoachingMode] ? memCoachingMode : 'coach';
}

export function setCoachingMode(mode = 'coach') {
  const clean = COACHING_PROFILES[mode] ? mode : 'coach';
  memCoachingMode = clean;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(COACHING_KEY, clean);
  } catch (e) {}
  return getCoachingProfile();
}

export function getCoachingProfile() {
  const mode = getCoachingMode();
  return { ...COACHING_PROFILES[mode], mode };
}

export const setCoachingProfile = setCoachingMode;

export function normalizeNativeHardwareProfile(nativeHw = {}) {
  const ramGb = Number(nativeHw.ramGb ?? nativeHw.totalRamGb ?? 4);
  const availRamGb = nativeHw.availRamGb !== undefined ? Number(nativeHw.availRamGb) : Math.max(0.8, ramGb * 0.45);
  const freeDiskMb = nativeHw.freeDiskMb !== undefined
    ? Number(nativeHw.freeDiskMb)
    : Math.round(Number(nativeHw.freeDiskGb ?? 8) * 1024);
  return {
    ramGb: Number.isFinite(ramGb) ? ramGb : 4,
    availRamGb: Number.isFinite(availRamGb) ? availRamGb : 2,
    freeDiskMb: Number.isFinite(freeDiskMb) ? freeDiskMb : 4096,
    hardwareModel: String(nativeHw.hardwareModel || nativeHw.socModel || nativeHw.model || 'Generic Device'),
    perfCoreCount: Number(nativeHw.perfCoreCount ?? nativeHw.bigCoreCount ?? 4),
    isNative: nativeHw.isNative !== undefined ? Boolean(nativeHw.isNative) : true,
    isArm64: nativeHw.isArm64 !== undefined ? Boolean(nativeHw.isArm64) : Boolean(nativeHw.hasArm64 ?? true),
    manualTier: nativeHw.manualTier !== undefined ? Number(nativeHw.manualTier) : undefined
  };
}

export function resolveHardwareTier(hw = {}) {
  const norm = normalizeNativeHardwareProfile(hw);
  let effectiveTier = 1;
  if (!norm.isNative || norm.ramGb < 3.5 || norm.freeDiskMb < 600) {
    effectiveTier = 0;
  } else if (norm.manualTier !== undefined && Number.isFinite(norm.manualTier)) {
    effectiveTier = Math.max(0, Math.min(2, norm.manualTier));
  } else if (norm.ramGb >= 7.0) {
    effectiveTier = 2;
  }
  const specMap = {
    0: { id: 'leafmind_eco', label: 'LeafMind Ultra-Light Offline Core' },
    1: { id: 'leafmind_std', label: 'LeafMind Standard Offline Core' },
    2: { id: 'leafmind_pro', label: 'LeafMind High-Speed Multi-MB Core' }
  };
  return {
    effectiveTier,
    spec: specMap[effectiveTier],
    profile: norm
  };
}

export function getEnvelopeAllocation({ webCacheMb = 0, coreMb = 5.2, corpusMb = 2.0 } = {}) {
  const envelopeMb = 512;
  const usedMb = Math.round((Number(webCacheMb || 0) + Number(coreMb || 0) + Number(corpusMb || 0)) * 100) / 100;
  return {
    envelopeMb,
    webCacheMb: Number(webCacheMb || 0),
    coreMb: Number(coreMb || 0),
    corpusMb: Number(corpusMb || 0),
    usedMb,
    remainingMb: Math.max(0, Math.round((envelopeMb - usedMb) * 100) / 100)
  };
}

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

export function resetLeafMindForTest() {
  convMemory.lastHyp = null;
  convMemory.lastAnswer = null;
  convMemory.lastFactPacket = null;
  convMemory.lastPsychState = null;
  convMemory.lastSubsystem = null;
  convMemory.lastPackId = null;
  convMemory.lastTopicQuery = '';
  convMemory.history.length = 0;
}

export async function initLeafMind(basePath = './ai/models', opts = {}) {
  const [embReady] = await Promise.all([
    initEmbedder(basePath, opts),
    initPureTextCorpus(basePath).catch(() => false),
    initPreloadedLearnedCache(basePath).catch(() => 0),
    initGapLearnerStorage().catch(() => false),
    initWebKnowledgeCache().catch(() => false)
  ]);
  return embReady;
}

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

  const diagInput = {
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
    maskedCellCount: cellAnom.maskedCount,
    sohSlope,
    vcmSilent: Boolean(liveCtx.vcmSilent),
    attemptingClear: Boolean(liveCtx.attemptingClear)
  };

  const hypotheses = evaluateDiagnosticGraph(diagInput);
  const dtcTriage = triageMultiEcuDtcs(diagInput.activeDtcs, { volt12V: diagInput.volt12V });
  const fraudAudit = evaluateBmsFraudAudit(diagInput);

  return {
    vin: ledger.vin,
    cellAnom,
    dtcTriage,
    fraudAudit,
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

function finalizeAndRecord(rawAns, { query, ql, factPacket, psychState, liveCtx, subsystem = null, isBareFollowUp = false }) {
  rawAns = applyPolarityVerdictToAnswer(rawAns, query, ql, evaluateTelemetryState(liveCtx, {}, query));
  const isGuardrailVerified = Boolean(
    rawAns?.premiseCorrected ||
    rawAns?.spuriousBridgeBlocked ||
    rawAns?.telemetryOverride ||
    rawAns?.polarityVerdict ||
    rawAns?.isLearnedFact ||
    rawAns?.isWebGrounded ||
    (rawAns?.tool && rawAns?.lowConfidence === false) ||
    (
      rawAns?.lowConfidence === false &&
      !rawAns?.needsWebGrounding &&
      rawAns?.proof?.intent &&
      rawAns.proof.intent !== 'general_kb'
    )
  );
  const enriched = isGuardrailVerified ? rawAns : enrichAnswerWithDualAudience(rawAns, psychState, liveCtx);
  const verified = isGuardrailVerified
    ? enriched
    : evaluateAndRefineSync({
        query,
        ql,
        candidates: [enriched],
        factPacket,
        psychState,
        liveCtx
      });

  verified._factPacket = factPacket;
  verified._psychState = psychState;

  scheduleBackgroundReplay();
  convMemory.lastAnswer = verified;
  convMemory.lastFactPacket = factPacket;
  convMemory.lastPsychState = psychState;
  convMemory.history.push({
    q: query,
    a: verified.headline || '',
    psychState,
    subsystem: subsystem || null,
    ts: Date.now()
  });
  if (convMemory.history.length > 8) convMemory.history.shift();
  if (!subsystem && !isBareFollowUp) {
    convMemory.lastTopicQuery = query;
  }
  return verified;
}

export function askLeafMind(rawQuery, liveCtx = {}) {
  const t0 = performance.now();
  const query = String(rawQuery || '').trim();
  const qVec = embedText512(query);
  const intentResult = classifyIntent(query, qVec, liveCtx);
  const { slots } = intentResult;
  const ql = slots.normalizedQuery || query.toLowerCase();

  // Conversational slot carry-over for natural follow-up questions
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
    /\b(winter|cold|highway|freeway|worth|buy|price|cost|sell|charg|l1|l2|bars|that|it|same)\b/.test(ql);
  const activeHyp = explicitHyp || (isFollowUp ? convMemory.lastHyp : null);

  const hits = hybridRetrieve(query, liveCtx, { topK: 6, lambda: 0.78, queryVec: qVec, slots });
  const analysis = analyzeLiveState(liveCtx, { recordToLedger: false });
  const weights = getLedgerMlpWeights(analysis.ledger);
  const psychState = classifyPsychState(query, ql, liveCtx, convMemory);

  // Parallel Micro-Swarm: gather distilled FactPacket with Typed Provenance, Hardware Truth & Speech-Act
  const factPacket = gatherDistilledFactPacket({
    query,
    ql,
    slots,
    liveCtx,
    convMemory,
    weights,
    hits,
    psychState,
    vinLedger: analysis.ledger,
    liveAnalysis: analysis,
    simulateSpeedFn: simulateSpeedStepTable
  });

  const snap = liveCtx.snap || null;
  const minTirePsi = liveCtx.tpmsPsi
    ? [liveCtx.tpmsPsi.fl, liveCtx.tpmsPsi.fr, liveCtx.tpmsPsi.rl, liveCtx.tpmsPsi.rr]
        .filter(v => Number.isFinite(v) && v > 10)
        .reduce((m, v) => Math.min(m, v), 36)
    : 36;
  const wetRoad = liveCtx.weather?.precipMm > 0.2 ? Math.min(1.5, 0.6 + liveCtx.weather.precipMm * 0.2) : (/\b(rain|wet|snow|slush)\b/i.test(ql) ? 0.8 : 0);
  const headwindMph = Number(liveCtx.weather?.windMph || 0) > 8 ? Math.round(Number(liveCtx.weather.windMph) * 0.5) : 0;

  const physInputs = {
    speedMph: slots.speedMph || liveCtx.speedMph || 55,
    gradePct: slots.gradePct ?? snap?.system1?.grade?.gradePct ?? 0,
    hvacKw: snap?.pwr ? ((snap.pwr.heaterW + snap.pwr.acW) / 1000) : (slots.tempF !== null && slots.tempF < 42 ? 1.8 : 0.3),
    tempF: slots.tempF ?? snap?.avgF ?? 65,
    headwindMph,
    wetRoad,
    tirePsi: minTirePsi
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
      headwindMph,
      wetRoad,
      tirePsi: minTirePsi,
      spreadMv: snap?.spread ?? 15,
      weights
    });
  }

  const activeCoachingMode = liveCtx.coachingMode || getCoachingMode();
  factPacket.coachingMode = activeCoachingMode;

  const bundle = getKnowledgeBundle();
  const latencyMs = Math.round((performance.now() - t0) * 100) / 100;
  const mode = isVectorEmbedderReady()
    ? 'leafmind_v20_offline'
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
    mode,
    coachingMode: activeCoachingMode
  });

  const sourcesMap = bundle?.sources || {};
  const cite = (ids) => [...new Set(ids)].filter(id => sourcesMap[id]).map(id => ({
    id, org: sourcesMap[id].org, title: sourcesMap[id].title, year: sourcesMap[id].year,
    docRef: sourcesMap[id].doc_ref || id, url: sourcesMap[id].url || null, type: sourcesMap[id].type || 'reference'
  }));

  // 1) Multi-turn Plain-English Repair & Technical Deep-Dive
  if (psychState === 'repair' && !/\b(battery|degrad|soh|years?|last|unusable)\b/.test(ql)) {
    const repaired = renderPlainEnglishRepair(convMemory.lastFactPacket, convMemory.lastAnswer, liveCtx);
    return finalizeAndRecord(
      { ...base, ...repaired, speedTable: null, latencyMs },
      { query, ql, factPacket, psychState: 'repair', liveCtx }
    );
  }
  if (psychState === 'deep_dive' && (convMemory.lastFactPacket || convMemory.lastAnswer) && !/\b(battery|degrad|soh|years?|last|unusable)\b/.test(ql)) {
    const deep = renderTechnicalDeepDive(convMemory.lastFactPacket, convMemory.lastAnswer);
    if (deep) {
      return finalizeAndRecord(
        { ...base, ...deep, speedTable: null, latencyMs },
        { query, ql, factPacket, psychState: 'deep_dive', liveCtx }
      );
    }
  }

  // 2) Remembered Real-World Answers -> Pair with Base Knowledge to Infer
  // Guard: never hijack conversational check-ins, greetings, gratitude, bare follow-ups, or live CAN sensor questions.
  const hasLiveCan = Boolean(liveCtx?.snap);
  const blockCachedForLiveCan = hasLiveCan && isPersonalTelemetryQuery(query, null, { hasLiveTelemetry: true });
  const affectPreview = appraiseUserAffect(query, convMemory.history);
  const isBareConversationalTurn =
    isConversationalOrLowSignalQuery(query) ||
    ['checkin', 'memory_log', 'frustration', 'repair', 'deep_dive'].includes(psychState) ||
    ['social_checkin', 'appreciative', 'curious_enthusiast'].includes(affectPreview.mood) ||
    isPlainEnglishRepairQuery(ql) ||
    isTechnicalDeepDiveQuery(ql);
  const vaultLearned = factPacket.memoryAndVault?.learnedMatches;
  const rawLearnedHits = (blockCachedForLiveCan || isBareConversationalTurn)
    ? []
    : ((Array.isArray(vaultLearned) && vaultLearned.length > 0)
        ? vaultLearned
        : retrieveLearnedFacts(query, factPacket.hardwareTruth.chassis.id, { includePreloaded: true }));
  const learnedHits = rawLearnedHits;
  if (learnedHits.length > 0 && learnedHits[0].score >= 0.6) {
    const inferred = composePairedInference(learnedHits[0], factPacket, liveCtx);
    if (inferred) {
      return finalizeAndRecord(
        { ...base, ...inferred, speedTable: null, latencyMs },
        { query, ql, factPacket, psychState, liveCtx }
      );
    }
  }

  // 3) Chassis Hardware False-Premise Correction (e.g., "2012 Leaf heat pump and e-Pedal")
  const earlyPremiseFix = checkHardwarePremises(query, ql, liveCtx, slots, evaluateTelemetryState(liveCtx, slots, query));
  if (earlyPremiseFix) {
    return finalizeAndRecord(
      {
        ...base,
        headline: earlyPremiseFix.headline,
        bullets: earlyPremiseFix.bullets,
        evidence: earlyPremiseFix.evidence,
        actions: earlyPremiseFix.actions,
        citations: cite(earlyPremiseFix.sourceIds).slice(0, 4),
        sources: base.sources,
        speedTable: null,
        tool: earlyPremiseFix.tool,
        premiseCorrected: true,
        mismatches: earlyPremiseFix.mismatches,
        lowConfidence: false,
        needsWebGrounding: false,
        conscious: buildConsciousState({ query, liveCtx, history: convMemory.history }),
        decision: null,
        proof: { ...base.proof, tool: earlyPremiseFix.tool, mismatches: earlyPremiseFix.mismatches },
        latencyMs
      },
      { query, ql, factPacket, psychState, liveCtx }
    );
  }

  const mismatch = factPacket.hardwareTruth?.premiseMismatch;
  if (mismatch) {
    const chassis = factPacket.hardwareTruth.chassis;
    const bullets = [
      `What your ${chassis.label} actually uses: ${chassis.cabinHeater}, with ${chassis.cooling}.`,
      ...(factPacket.safetyInterrupts.slice(0, 1))
    ];
    return finalizeAndRecord(
      {
        ...base,
        headline: mismatch.correction,
        plainEnglish: mismatch.correction,
        bullets,
        technicalBullets: [`Chassis verified: ${chassis.label} · ${chassis.cabinHeater}`],
        speedTable: null,
        tool: 'Chassis Hardware Truth Gate',
        premiseCorrected: true,
        lowConfidence: false,
        needsWebGrounding: false,
        latencyMs
      },
      { query, ql, factPacket, psychState: 'diagnostic', liveCtx }
    );
  }

  // 4) Missing Diagnostic Prerequisite Gate (e.g., "Do I have a dead cell module?" while OBD is offline)
  if (factPacket.missingPrerequisite) {
    const diff = factPacket.missingPrerequisite.differential;
    const bullets = [
      ...diff.causes,
      diff.measurementAsk,
      ...(factPacket.safetyInterrupts.slice(0, 1))
    ];
    return finalizeAndRecord(
      {
        ...base,
        headline: diff.headline,
        plainEnglish: diff.headline,
        bullets: bullets.slice(0, 4),
        technicalBullets: [`Missing diagnostic sensor: ${factPacket.missingPrerequisite.metricLabel}`],
        speedTable: null,
        tool: 'Differential Diagnostic Gate',
        lowConfidence: false,
        needsWebGrounding: false,
        latencyMs
      },
      { query, ql, factPacket, psychState: 'diagnostic', liveCtx }
    );
  }

  const earlyReasoned = /\s+[b-hj-z]$/i.test(query.trim())
    ? { handled: false }
    : evaluateReasoningCortex({ query, ql, liveCtx, slots, convState: convMemory });
  if (earlyReasoned.handled && earlyReasoned.answer) {
    if (earlyReasoned.detectedSubsystem) {
      convMemory.lastSubsystem = earlyReasoned.detectedSubsystem;
      convMemory.lastTopicQuery = query;
    }
    const rAns = earlyReasoned.answer;
    return finalizeAndRecord(
      {
        ...base,
        headline: rAns.headline,
        bullets: (rAns.bullets || []).slice(0, 3),
        actions: (rAns.actions || base.actions).slice(0, 3),
        citations: cite([...(rAns.sourceIds || []), ...(base.citations || []).map(c => c.id)]).slice(0, 4),
        sources: base.sources,
        tool: rAns.tool || 'Reasoning Cortex',
        lowConfidence: false,
        needsWebGrounding: false,
        conscious: buildConsciousState({ query, liveCtx, history: convMemory.history }),
        decision: null,
        proof: { ...base.proof, tool: rAns.tool || 'Reasoning Cortex', subsystem: earlyReasoned.detectedSubsystem },
        latencyMs
      },
      { query, ql, factPacket, psychState, liveCtx, subsystem: earlyReasoned.detectedSubsystem }
    );
  }

  // 5) Hypothetical Weather / Speed Simulation
  if (factPacket.scenario?.isHypothetical && !/\b(years?|lifespan|longevity|can(?:'|’)t use|unusable)\b/.test(ql)) {
    const narrated = renderDualLayerScenarioResponse(factPacket, psychState);
    factPacket.technicalBullets = narrated.technicalBullets;
    return finalizeAndRecord(
      {
        ...base,
        ...narrated,
        speedTable: null,
        conscious: buildConsciousState({ query, liveCtx, history: convMemory.history }),
        decision: null,
        proof: { ...base.proof, tool: narrated.tool, psychState, scenario: factPacket.scenario },
        latencyMs
      },
      { query, ql, factPacket, psychState, liveCtx }
    );
  }

  // 6) Bare Follow-Ups ("what to do", "how do I fix it")
  const isBareFollowUp = /^(so\s+)?(what (to do|should i do|now|do i do|next)|now what|how (do i|to) fix( (it|that|this))?|fix it|what can i do|any fix(es)?|and\??|why\??|explain( more)?|more|then\??)\s*\??$/.test(ql.trim());
  if (isBareFollowUp && convMemory.lastAnswer) {
    const prev = convMemory.lastAnswer;
    const steps = [...(prev.nextSteps || [])];
    for (const s of (prev.sources || [])) for (const a of (s.actions || [])) if (!steps.includes(a)) steps.push(a);
    return finalizeAndRecord(
      {
        ...prev,
        headline: `Next steps — ${prev.headline.replace(/[.:]$/, '')}:`,
        bullets: (steps.length ? steps : prev.bullets).slice(0, 4),
        speedTable: null,
        latencyMs
      },
      { query, ql, factPacket, psychState, liveCtx, isBareFollowUp: true }
    );
  }

  // 7) Truncated Input Clarification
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

  // 8) Live Experience Observation + Specialist Cortices
  if (slots?.spec?.id) {
    convMemory.lastPackId = slots.spec.id;
  } else if (snap) {
    convMemory.lastPackId = snap.spec?.id || convMemory.lastPackId;
    try { observeLiveExperience(liveCtx); } catch (e) {}
  } else if (liveCtx.packId) {
    convMemory.lastPackId = liveCtx.packId;
  }
  if (snap) {
    try { observeLiveExperience(liveCtx); } catch (e) {}
  }

  // 1.2) Thalamus & Limbic Appraisal + Hard Telemetry State Evaluator
  const conscious = buildConsciousState({ query, liveCtx, history: convMemory.history });
  const telemetryState = evaluateTelemetryState(liveCtx, slots, query);

  // 1.25) Interactive Teaching ("Remember...", "My commute is...")
  const learnedStmt = tryLearnFromUserStatement(query);
  const moral = learnedStmt ? { triggered: false } : evaluateMoralCompass({ query, ql, conscious, liveCtx });

  // 1.27) Hardware Premise Verifier (stops false 2012 heat pump / e-Pedal / 62 kWh / Rapidgate premises!)
  const premiseFix = (learnedStmt || moral.triggered)
    ? null
    : checkHardwarePremises(query, ql, liveCtx, slots, telemetryState);

  // 1.28) Disconnected Causal Boundary Verifier (blocks spurious 12V -> HV lithium plating chains!)
  const causalBoundary = (learnedStmt || moral.triggered || premiseFix)
    ? null
    : checkCausalBoundary(query, ql, telemetryState);

  // 1.29) Telemetry-First Diagnostic & Multi-Hazard Risk Triage (spread 14mV dead-cell override + multi-factor cold 12V risk priority!)
  const telemetryDiag = (learnedStmt || moral.triggered || premiseFix || causalBoundary)
    ? null
    : evaluateTelemetryDiagnosticsAndRisk(query, ql, telemetryState, slots, liveCtx);

  // 1.30) Human Physiological & Psychological Awareness Engine (never hijacks verified technical faults)
  const bioPsych = (learnedStmt || moral.triggered || premiseFix || causalBoundary || telemetryDiag)
    ? { handled: false, physiologicalWatch: [] }
    : evaluateBioPsychState({ query, ql, conscious, liveCtx });

  // 1.31) Entity-Specific Follow-Up & Experiential Memory ("And is it a fire hazard", "What have you learned")
  const entityFollowUp = (learnedStmt || moral.triggered || premiseFix || causalBoundary || telemetryDiag || bioPsych.handled)
    ? null
    : evaluateEntityFollowUp({ query, ql, convState: convMemory, liveCtx });

  // 1.32) Multi-turn Reasoning Cortex (power rails, pack chemistry, live pack longevity estimation)
  const reasoned = (learnedStmt || moral.triggered || premiseFix || causalBoundary || telemetryDiag || bioPsych.handled || entityFollowUp)
    ? { handled: false, detectedSubsystem: null, answer: null }
    : evaluateReasoningCortex({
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

  // 1.33) Basal Ganglia Decision Cortex (mathematical utility & Bayesian models)
  const decision = (learnedStmt || moral.triggered || premiseFix || causalBoundary || telemetryDiag || bioPsych.handled || entityFollowUp || reasoned.handled)
    ? null
    : evaluateDecisionCortex(query, conscious, liveCtx, { hypotheses: analysis.hypotheses });

  // 1.34) Human Partner Conversational Cortex (warmth, enthusiasm, social check-ins, frustration reset)
  const humanConv = (
    learnedStmt || moral.triggered || premiseFix || causalBoundary || telemetryDiag ||
    bioPsych.handled || entityFollowUp || (activeHyp && activeHyp.hasExplicitSoh) ||
    (base.lowConfidence === false && conscious.affect?.mood === 'frustrated')
  )
    ? null
    : composeHumanConversationalResponse({
        query,
        ql,
        conscious,
        liveCtx,
        convState: convMemory
      });

  const toolCtx = {
    ...liveCtx,
    capKwh: snap?.healthCapKwh ?? (activeHyp ? Math.round(activeHyp.spec.kwhUsable * (activeHyp.sohPct / 100) * 10) / 10 : null) ?? null,
    learnedEff: liveCtx.smartRange?.predictedEff ?? snap?.activeEff ?? null
  };
  if (toolCtx.capKwh === null) delete toolCtx.capKwh;
  if (toolCtx.learnedEff === null) delete toolCtx.learnedEff;
  const tool = (learnedStmt || moral.triggered || premiseFix || causalBoundary || telemetryDiag || bioPsych.handled || entityFollowUp || reasoned.handled || humanConv || decision)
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
  } else if (premiseFix) {
    ans = {
      ...base,
      headline: premiseFix.headline,
      bullets: premiseFix.bullets,
      evidence: premiseFix.evidence,
      actions: premiseFix.actions,
      citations: cite(premiseFix.sourceIds).slice(0, 4),
      sources: base.sources,
      speedTable: null,
      tool: premiseFix.tool,
      premiseCorrected: true,
      mismatches: premiseFix.mismatches,
      lowConfidence: false,
      needsWebGrounding: false,
      conscious,
      decision: null,
      proof: { ...base.proof, tool: premiseFix.tool, mismatches: premiseFix.mismatches }
    };
  } else if (causalBoundary) {
    ans = {
      ...base,
      headline: causalBoundary.headline,
      bullets: causalBoundary.bullets,
      evidence: causalBoundary.evidence,
      actions: causalBoundary.actions,
      citations: cite(causalBoundary.sourceIds).slice(0, 4),
      sources: base.sources,
      speedTable: null,
      tool: causalBoundary.tool,
      spuriousBridgeBlocked: true,
      lowConfidence: false,
      needsWebGrounding: false,
      conscious,
      decision: null,
      proof: { ...base.proof, tool: causalBoundary.tool, hallucinationBridges: [] }
    };
  } else if (telemetryDiag) {
    ans = {
      ...base,
      headline: telemetryDiag.headline,
      bullets: telemetryDiag.bullets,
      evidence: [...telemetryDiag.evidence, ...base.evidence.filter(e => !telemetryDiag.evidence.includes(e))].slice(0, 5),
      actions: telemetryDiag.actions,
      citations: cite(telemetryDiag.sourceIds).slice(0, 4),
      sources: base.sources,
      speedTable: null,
      tool: telemetryDiag.tool,
      telemetryOverride: true,
      lowConfidence: false,
      needsWebGrounding: false,
      conscious,
      decision: null,
      proof: { ...base.proof, tool: telemetryDiag.tool }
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
      ? synthesizeFromHallucinationEngine(query, liveCtx, { minConfidence: asksConnection ? 0.34 : 0.42, telemetryState, slots })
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
          hallucinationBridges: assocCand.selectedNodes.map(s => ({ role: s.node.role, energy: Math.round(s.energy * 100) / 100, coherence: Math.round(s.coherence * 100) / 100, text: s.node.text }))
        }
      };
    } else {
      // Knowledge Vault / Synthesizer fallback: preserve raw technical bullets underneath while letting RLVR Critic clean top headline
      ans = {
        ...base,
        technicalBullets: [base.headline, ...(base.bullets || [])],
        conscious,
        decision: null
      };
    }
  }

  // Universal Intent Polarity & Logical XOR Verification Gate (ensures consistent Yes/No polarity)
  ans = applyPolarityVerdictToAnswer(ans, query, ql, telemetryState);
  scheduleBackgroundReplay();

  return finalizeAndRecord(ans, {
    query,
    ql,
    factPacket,
    psychState,
    liveCtx,
    subsystem: reasoned.detectedSubsystem || null,
    isBareFollowUp
  });
}

export async function askLeafMindSmart(rawQuery, liveCtx = {}, opts = {}) {
  const activeMode = opts.coachingMode || liveCtx.coachingMode || getCoachingMode();
  let ans = askLeafMind(rawQuery, { ...liveCtx, coachingMode: activeMode });
  const factPacket = ans._factPacket || convMemory.lastFactPacket;
  const psychState = ans._psychState || convMemory.lastPsychState || 'standard';
  const ql = String(rawQuery || '').toLowerCase().trim();

  // Phase 1: Offline Multi-Angle Corpus Self-Repair (or optional injected test double) when an IDK gap occurs
  if (ans.critic?.verdict === 'IDK_LOGGED') {
    const refined = await evaluateAndRefineAsync({
      query: rawQuery,
      ql,
      candidates: [],
      factPacket,
      psychState,
      liveCtx,
      llmGenerateFn: typeof opts.llmGenerateFn === 'function' ? opts.llmGenerateFn : null,
      onlineLlmFn: typeof opts.onlineLlmFn === 'function' ? opts.onlineLlmFn : null
    });
    if (refined && refined.critic?.verdict !== 'IDK_LOGGED') {
      ans = { ...refined, latencyMs: Number.isFinite(refined.latencyMs) ? refined.latencyMs : ans.latencyMs };
      convMemory.lastAnswer = ans;
      if (convMemory.history.length > 0) {
        convMemory.history[convMemory.history.length - 1].a = ans.headline || '';
      }
    } else if (!ans.needsWebGrounding) {
      ans = { ...ans, ...(refined || {}), latencyMs: Number.isFinite(refined?.latencyMs) ? refined.latencyMs : ans.latencyMs };
      convMemory.lastAnswer = ans;
    }
  }

  // Phase 1.5: Instant Offline Fuzzy Learned Web Cache Check (when no mock fetcher forces live web roundtrip)
  const domainHint = /\b(sleep|fatigue|drowsy|stress|anxiety|cortisol|hydration|circadian|psychology|physiology|focus)\b/i.test(ql)
    ? 'bio_psych'
    : 'general';
  if (psychState !== 'repair' && typeof opts.fetcher !== 'function' && (ans.needsWebGrounding || ans.critic?.verdict === 'IDK_LOGGED')) {
    const cachedHit = searchCachedWebKnowledge(rawQuery, domainHint);
    if (cachedHit && cachedHit.headline) {
      ans = {
        ...ans,
        headline: cachedHit.headline,
        bullets: (cachedHit.bullets && cachedHit.bullets.length ? cachedHit.bullets : [cachedHit.sourceLabel || 'Learned Memory']).slice(0, 3),
        evidence: [...(ans.evidence || []).filter(e => e !== 'OBD Offline'), 'Learned Cache'].slice(0, 5),
        citations: [
          ...(ans.citations || []),
          {
            id: `web_${cachedHit.providerKey || 'cache'}`,
            org: 'Cached Authority',
            title: cachedHit.sourceLabel || 'Learned Memory',
            year: new Date().getFullYear(),
            docRef: cachedHit.sourceUrl || 'Learned Cache',
            url: cachedHit.sourceUrl || null,
            type: 'web_reference'
          }
        ].slice(0, 4),
        tool: 'Learned Knowledge Cache',
        lowConfidence: false,
        needsWebGrounding: false
      };
      convMemory.lastAnswer = ans;
    }
  }

  // Phase 2: Unified Google AI Web Mode skips legacy scraping so instant offline answer renders immediately
  // and Google AI (with Question-Type Master Prompts + Google Search) handles verification, IDK gaps, & slang in one call.
  const allowWeb = Boolean(opts.allowOnline === true || typeof opts.fetcher === 'function');
  const unifiedGoogleAiWeb = Boolean(
    allowWeb &&
    !opts.fetcher &&
    typeof window !== 'undefined' &&
    (/^https?:$/i.test(window.location?.protocol || '') || Boolean(window.Capacitor?.isNativePlatform?.()))
  );
  let usedWebPhase2 = false;

  // Legacy/Native Loop 1: Slang Disambiguation (used in native offline-capable mode or custom-fetcher tests)
  const skipWebLoops = psychState === 'repair' || psychState === 'deep_dive' || psychState === 'checkin' || psychState === 'memory_log' || Boolean(ans.moral) || ans.tool === 'Intent Clarification';
  const explicitSlangTerm = extractSlangOrTerm(rawQuery);
  const slangCandidates = (!unifiedGoogleAiWeb && !skipWebLoops && allowWeb && ans.tool !== 'Learned Memory + Base Inference')
    ? detectUnfamiliarTerms(rawQuery)
    : [];
  const draftMissingSlangExplanation = explicitSlangTerm
    ? !`${ans.headline || ''} ${(ans.bullets || []).join(' ')}`.toLowerCase().includes(explicitSlangTerm.split(' ')[0])
    : false;
  const isProceduralQuestion = /^(how\s+do\s+i|what\s+do\s+i|what\s+should\s+i|can\s+i|where\s+do\s+i|how\s+to)\b/i.test(String(rawQuery || '').trim());
  const shouldRunSlangLookup = !unifiedGoogleAiWeb && allowWeb && !skipWebLoops && slangCandidates.length > 0 && !isProceduralQuestion && (
    (explicitSlangTerm !== null && (ans.lowConfidence || ans.needsWebGrounding || ans.critic?.verdict === 'IDK_LOGGED' || draftMissingSlangExplanation)) ||
    (slangCandidates.length === 1 && String(rawQuery || '').trim().split(/\s+/).length <= 3 && (ans.lowConfidence || ans.critic?.verdict === 'IDK_LOGGED'))
  );

  if (shouldRunSlangLookup) {
    try {
      const slangRes = await disambiguateWordWithGrokipedia(slangCandidates[0], {
        timeoutMs: opts.slangTimeoutMs ?? 1100,
        fetcher: typeof opts.fetcher === 'function' ? opts.fetcher : null
      });
      if (slangRes && slangRes.hit && slangRes.hit.headline) {
        const wHit = slangRes.hit;
        usedWebPhase2 = true;
        try { ingestWebKnowledgePacket(rawQuery, wHit); } catch (e) {}
        const tagMap = { grok: 'Grokipedia', dict: 'Dictionary Definition', google: 'Google Search' };
        const sourceBadge = tagMap[wHit.providerKey] || 'Grokipedia';
        const safeUrl = wHit.sourceUrl && /^https?:\/\//i.test(String(wHit.sourceUrl)) ? wHit.sourceUrl : null;
        ans = {
          ...ans,
          headline: wHit.headline,
          bullets: (wHit.bullets && wHit.bullets.length ? wHit.bullets : [wHit.sourceLabel || `Clarified term: ${slangRes.term}`]).slice(0, 3),
          evidence: [...(ans.evidence || []).filter(e => e !== 'OBD Offline'), wHit.fromCache ? 'Learned Slang' : sourceBadge].slice(0, 5),
          citations: [
            ...(ans.citations || []),
            {
              id: `slang_${wHit.providerKey || 'grok'}`,
              org: wHit.fromCache ? 'Learned Slang' : sourceBadge,
              title: wHit.sourceLabel || slangRes.term,
              year: new Date().getFullYear(),
              docRef: safeUrl || sourceBadge,
              url: safeUrl,
              type: 'web_reference'
            }
          ].slice(0, 4),
          tool: wHit.fromCache ? 'Learned Knowledge Cache' : sourceBadge,
          slangResolved: slangRes.term,
          lowConfidence: false,
          needsWebGrounding: false
        };
        try {
          rememberVerifiedFact({
            query: `what is ${slangRes.term}`,
            answer: ans,
            factPacket,
            provider: wHit.providerKey === 'dict' ? 'dict' : 'grok_slang'
          });
        } catch (e) {}
        convMemory.lastAnswer = ans;
      }
    } catch (e) {}
  }

  if (!unifiedGoogleAiWeb && allowWeb && psychState !== 'repair' && (ans.needsWebGrounding || ans.critic?.verdict === 'IDK_LOGGED')) {
    try {
      let lookupQuery = String(rawQuery || '').trim();
      const isStandaloneGeneralOrDefine = /^(define|definition|meaning of|what does .+ mean|who (?:is|was|invented|discovered)|what is (?:a|an|the)?\s)/i.test(lookupQuery);
      if (!isStandaloneGeneralOrDefine && convMemory.lastSubsystem && lookupQuery.split(/\s+/).length <= 7 && !/\b(leaf|nissan|battery)\b/i.test(lookupQuery)) {
        lookupQuery = `Nissan Leaf ${convMemory.lastSubsystem.replace(/_/g, ' ')} ${lookupQuery}`;
      }
      const web = await lookupWebKnowledge(lookupQuery, {
        ...opts,
        domainHint,
        vehicleYear: liveCtx.vehicleYear || null
      });
      if (web && web.headline) {
        usedWebPhase2 = true;
        try { ingestWebKnowledgePacket(rawQuery, web); } catch (e) {}

        const tagMap = {
          google: 'Google Search',
          grok: 'Grokipedia',
          dict: 'Dictionary Definition',
          pubmed: 'PubMed Research',
          science: 'Peer-Reviewed Science',
          nhtsa: 'NHTSA Safety',
          ddg: 'Verified Reference',
          wiki: 'Web Reference (Fallback)'
        };
        const sourceBadge = tagMap[web.providerKey] || 'Verified Knowledge';
        const safeUrl = web.sourceUrl && /^https?:\/\//i.test(String(web.sourceUrl)) ? web.sourceUrl : null;
        ans = {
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
              docRef: safeUrl || sourceBadge,
              url: safeUrl,
              type: 'web_reference'
            }
          ].slice(0, 4),
          tool: web.fromCache ? 'Learned Knowledge Cache' : sourceBadge,
          lowConfidence: false,
          needsWebGrounding: false
        };
        try {
          rememberVerifiedFact({
            query: rawQuery,
            answer: ans,
            factPacket,
            provider: web.providerKey || 'google'
          });
        } catch (e) {}
        convMemory.lastAnswer = ans;
      }
    } catch (e) {}
  }

  // Loop 2: Always-On Non-Blocking Google AI Verification whenever internet is available
  // Shows "Verifying online…" immediately; if draft is right -> keep & log NOTHING; if wrong/off-topic/IDK -> swap & log ONLY that fix offline.
  const doAsyncVerify = opts.verifyOnline !== false && shouldVerifyFactualAnswer(rawQuery, ans, liveCtx, {
    allowWeb,
    allowOnline: opts.allowOnline === true,
    usedWebPhase2,
    psychState,
    forceVerify: Boolean(opts.forceVerify)
  });

  if (doAsyncVerify) {
    ans.verifyStatus = 'verifying';
    const draftSnapshot = { ...ans };
    const verifyFetcher = typeof opts.verifyFetcher === 'function'
      ? opts.verifyFetcher
      : (typeof opts.fetcher === 'function' ? opts.fetcher : null);

    const chassisLabel = factPacket?.hardwareTruth?.chassis?.label || 'Nissan Leaf';
    const yearTag = liveCtx.vehicleYear ? ` (${liveCtx.vehicleYear})` : '';
    const hasLiveTelemetry = Boolean(liveCtx?.snap);
    const liveSummary = hasLiveTelemetry
      ? [
          Number.isFinite(liveCtx.snap?.soh) ? `SOH ${liveCtx.snap.soh}%` : '',
          Number.isFinite(liveCtx.snap?.soc) ? `SOC ${liveCtx.snap.soc}%` : '',
          Number.isFinite(liveCtx.snap?.spread) ? `Spread ${liveCtx.snap.spread}mV` : '',
          Number.isFinite(liveCtx.volt12V) ? `12V ${liveCtx.volt12V.toFixed(1)}V` : ''
        ].filter(Boolean).join(', ')
      : '';
    const obdTag = hasLiveTelemetry ? `OBD Connected${liveSummary ? ` (${liveSummary})` : ''}` : 'OBD Offline';
    const vehicleContext = `${chassisLabel}${yearTag} · ${obdTag}`;

    if (typeof opts.onVerifyState === 'function') {
      try { opts.onVerifyState({ status: 'verifying', answer: ans }); } catch (e) {}
    }

    ans.verifyPromise = (async () => {
      try {
        const vRes = await verifyAnswerWithGoogle(rawQuery, draftSnapshot, {
          timeoutMs: opts.verifyTimeoutMs ?? 24000,
          fetcher: verifyFetcher,
          vehicleContext,
          hasLiveTelemetry,
          psychState,
          useAiVerifyEndpoint: Boolean(opts.useAiVerifyEndpoint)
        });
        if (!vRes || vRes.appropriate !== false || !vRes.correctionHit) {
          const verifiedOnline = Boolean(vRes?.verifiedOnline);
          const verifiedAns = {
            ...draftSnapshot,
            webVerified: verifiedOnline,
            verifyStatus: verifiedOnline ? 'verified' : 'checked',
            verifyProvider: vRes?.providerLabel || 'Google AI',
            verifyQuestionType: vRes?.questionTypeLabel || null,
            verifyLatencyMs: vRes?.elapsedMs ?? null
          };
          if (typeof opts.onVerifyState === 'function') {
            try {
              opts.onVerifyState({
                status: verifiedAns.verifyStatus,
                verifiedOnline,
                providerLabel: verifiedAns.verifyProvider,
                questionTypeLabel: verifiedAns.verifyQuestionType,
                elapsedMs: verifiedAns.verifyLatencyMs,
                answer: verifiedAns
              });
            } catch (e) {}
          }
          return {
            verified: verifiedOnline,
            corrected: false,
            providerLabel: verifiedAns.verifyProvider,
            questionTypeLabel: verifiedAns.verifyQuestionType,
            elapsedMs: verifiedAns.verifyLatencyMs,
            answer: verifiedAns
          };
        }

        const corrHit = vRes.correctionHit;
        const safeUrl = corrHit.sourceUrl && /^https?:\/\//i.test(String(corrHit.sourceUrl)) ? corrHit.sourceUrl : null;
        const cleanEvidence = (draftSnapshot.evidence || []).filter(
          e => e !== 'OBD Offline' && e !== 'Honest IDK Gate' && e !== 'Logged for Learning'
        );
        const providerBadge = vRes.providerLabel || 'Google AI';
        const correctedAns = {
          ...draftSnapshot,
          headline: corrHit.headline,
          bullets: (corrHit.bullets && corrHit.bullets.length ? corrHit.bullets : [`Verified via ${corrHit.sourceLabel || providerBadge}.`]).slice(0, 4),
          evidence: [...cleanEvidence, vRes.questionTypeLabel || 'Google AI Fact-Check'].slice(0, 5),
          citations: [
            ...(draftSnapshot.citations || []).filter(c => c.id !== 'web_google_verify'),
            {
              id: 'web_google_verify',
              org: providerBadge,
              title: corrHit.sourceLabel || `${providerBadge} Fact-Check`,
              year: new Date().getFullYear(),
              docRef: safeUrl || `${providerBadge} Fact-Check`,
              url: safeUrl,
              type: 'web_reference'
            }
          ].slice(0, 4),
          tool: `${providerBadge} Fact-Check`,
          webVerified: true,
          verifyStatus: 'corrected',
          verifyProvider: providerBadge,
          verifyQuestionType: vRes.questionTypeLabel || null,
          questionType: vRes.questionType || corrHit.questionType || null,
          offlineBucket: vRes.offlineBucket || corrHit.offlineBucket || null,
          wasTruncated: Boolean(vRes.wasTruncated || corrHit.wasTruncated),
          verifyLatencyMs: vRes.elapsedMs ?? null,
          selfCorrected: true,
          correctionReason: vRes.reason || 'contradiction',
          lowConfidence: false,
          needsWebGrounding: false
        };
        if (!draftSnapshot.isSavedLearnedAnswer || draftSnapshot.wasTruncated) {
          try {
            const savedRec = rememberVerifiedFact({
              query: rawQuery,
              answer: correctedAns,
              factPacket,
              provider: 'google_verify',
              questionType: correctedAns.questionType,
              questionTypeLabel: correctedAns.verifyQuestionType,
              topicBucket: correctedAns.offlineBucket,
              sourceLabel: corrHit.sourceLabel || null
            });
            if (savedRec?.id) {
              correctedAns.savedFactId = savedRec.id;
              correctedAns.savedVerified = true;
              correctedAns.savedArticleTag = savedRec.savedArticleTag || 'lp_verified_saved_v1';
            }
          } catch (e) {}
        }
        if (convMemory.lastAnswer && convMemory.lastAnswer.headline === draftSnapshot.headline) {
          convMemory.lastAnswer = correctedAns;
        }
        if (convMemory.history.length > 0 && convMemory.history[convMemory.history.length - 1].q === rawQuery) {
          convMemory.history[convMemory.history.length - 1].a = correctedAns.headline || '';
        }
        if (typeof opts.onAsyncCorrection === 'function') {
          try { opts.onAsyncCorrection(correctedAns); } catch (e) {}
        }
        if (typeof opts.onVerifyState === 'function') {
          try {
            opts.onVerifyState({
              status: 'corrected',
              verifiedOnline: true,
              providerLabel: correctedAns.verifyProvider,
              questionTypeLabel: correctedAns.verifyQuestionType,
              elapsedMs: correctedAns.verifyLatencyMs,
              answer: correctedAns
            });
          } catch (e) {}
        }
        return {
          verified: true,
          corrected: true,
          providerLabel: correctedAns.verifyProvider,
          questionTypeLabel: correctedAns.verifyQuestionType,
          elapsedMs: correctedAns.verifyLatencyMs,
          answer: correctedAns
        };
      } catch (e) {
        const fallbackAns = { ...draftSnapshot, verifyStatus: 'checked', webVerified: false };
        if (typeof opts.onVerifyState === 'function') {
          try { opts.onVerifyState({ status: 'checked', verifiedOnline: false, answer: fallbackAns }); } catch (err) {}
        }
        return { verified: false, corrected: false, answer: fallbackAns };
      }
    })();
  }

  if (typeof opts.onToken === 'function' && ans.headline) {
    try {
      opts.onToken({ phase: 'answering', text: ans.headline });
    } catch (e) {}
  }

  return ans;
}

function dedupeAppendBullets(existing = [], incoming = []) {
  const seen = new Set(existing.map(b => String(b || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 72)));
  const added = [];
  for (const b of incoming) {
    const clean = String(b || '').trim();
    if (!clean || clean.length < 8) continue;
    const key = clean.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 72);
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(clean);
  }
  return added;
}

export async function expandLeafMindAnswer(rawQuery, currentAnswer, liveCtx = {}, opts = {}) {
  const q = String(rawQuery || '').trim();
  const baseAns = currentAnswer && typeof currentAnswer === 'object' ? { ...currentAnswer } : null;
  if (!q || !baseAns) {
    return { ok: false, addedCount: 0, answer: baseAns };
  }

  const prevBullets = Array.isArray(baseAns.bullets) ? [...baseAns.bullets] : [];
  const looksCutOff = Boolean(
    baseAns.wasTruncated ||
    baseAns.stoppedPartial ||
    /…$|\.\.\.$/.test(String(baseAns.headline || '').trim()) ||
    prevBullets.some(b => /…$|\.\.\.$/.test(String(b || '').trim()))
  );
  const mode = opts.mode || (looksCutOff ? 'continue' : 'expand');

  const chassis = resolveChassisTruth(liveCtx, {}, null);
  const yearTag = liveCtx?.vehicleYear ? ` (${liveCtx.vehicleYear})` : '';
  const obdTag = liveCtx?.snap
    ? `OBD Connected (SOH ${liveCtx.snap.soh ?? '--'}%, SOC ${liveCtx.snap.soc ?? '--'}%)`
    : 'OBD Offline';
  const vehicleContext = `${chassis.label}${yearTag} · ${obdTag}`;

  let addedBullets = [];
  let summary = '';
  let hasMore = false;
  let expandedBy = null;
  let savedToMemory = false;

  if (opts.allowOnline !== false) {
    const expRes = await expandAnswerWithGoogle(q, baseAns, {
      timeoutMs: opts.timeoutMs ?? 22000,
      fetcher: typeof opts.fetcher === 'function' ? opts.fetcher : null,
      vehicleContext,
      mode
    });
    if (expRes && expRes.ok && Array.isArray(expRes.bullets) && expRes.bullets.length > 0) {
      addedBullets = dedupeAppendBullets(prevBullets, expRes.bullets);
      summary = expRes.summary || '';
      hasMore = Boolean(expRes.hasMore);
      expandedBy = expRes.providerLabel || 'Google AI';
    }
  }

  // Offline fallback: mine deeper non-duplicate facts from Knowledge Vault cards & manual sections
  if (addedBullets.length === 0) {
    const offlinePool = [];
    if (Array.isArray(baseAns.technicalBullets)) {
      offlinePool.push(...baseAns.technicalBullets);
    }
    try {
      const vaultHits = hybridRetrieve(q, liveCtx, { topK: 4, lambda: 0.85 });
      for (const h of vaultHits) {
        if (h?.card?.gist) offlinePool.push(h.card.gist);
        if (Array.isArray(h?.card?.facts)) offlinePool.push(...h.card.facts);
      }
    } catch (e) {}
    try {
      const corpusHits = searchPureTextCorpus(q, { topK: 3, chassis: chassis.id });
      const passages = Array.isArray(corpusHits) ? corpusHits : (Array.isArray(corpusHits?.passages) ? corpusHits.passages : []);
      for (const ch of passages) {
        if (ch?.excerpt) offlinePool.push(ch.excerpt);
        else if (ch?.text) offlinePool.push(ch.text.slice(0, 260));
      }
    } catch (e) {}
    addedBullets = dedupeAppendBullets([baseAns.headline || '', ...prevBullets], offlinePool).slice(0, 4);
    if (addedBullets.length > 0) {
      expandedBy = 'Offline Leaf Vault';
      summary = 'Additional offline reference details';
      hasMore = false;
    }
  }

  if (addedBullets.length === 0) {
    return {
      ok: false,
      addedCount: 0,
      expandedBy: null,
      answer: { ...baseAns, wasTruncated: false, hasMore: false }
    };
  }

  const mergedBullets = [...prevBullets, ...addedBullets].slice(0, 16);
  const nextExpandedCount = (baseAns.expandedCount || 0) + 1;
  const updatedAns = {
    ...baseAns,
    bullets: mergedBullets,
    wasTruncated: false,
    stoppedPartial: false,
    hasMore,
    expandedCount: nextExpandedCount,
    expandedBy,
    expandSummary: summary || baseAns.expandSummary || ''
  };

  // Persist extended Google AI answers IN PLACE into learned cards & Vault (never doubling)
  if (expandedBy === 'Google AI' && !liveCtx?.snap) {
    try {
      const savedRec = rememberVerifiedFact({
        query: q,
        answer: updatedAns,
        factPacket: { hardwareTruth: { chassis } },
        provider: 'google_verify',
        questionType: updatedAns.questionType || null,
        questionTypeLabel: updatedAns.verifyQuestionType || 'Extended Guide',
        topicBucket: updatedAns.offlineBucket || null,
        sourceLabel: 'Google AI · Extended Answer',
        existingId: updatedAns.savedFactId || null,
        forceUpdate: true
      });
      if (savedRec?.id) {
        updatedAns.savedFactId = savedRec.id;
        updatedAns.savedVerified = true;
        updatedAns.savedArticleTag = savedRec.savedArticleTag || 'lp_verified_saved_v1';
      }
      savedToMemory = true;
    } catch (e) {}
  }

  if (convMemory.history.length > 0 && convMemory.history[convMemory.history.length - 1].q === q) {
    convMemory.lastAnswer = updatedAns;
  }

  return {
    ok: true,
    addedCount: addedBullets.length,
    expandedBy,
    hasMore,
    savedToMemory,
    answer: updatedAns
  };
}

export {
  probeOnlineSources,
  getOnlineBrainState,
  subscribeOnlineState,
  initOnlineAutoConnect,
  initPreloadedLearnedCache,
  initGapLearnerStorage,
  getLearnedCacheStats,
  clearVerifyMemoForTest,
  warmPureTextCorpus,
  getPureTextCorpusStats,
  stitchSearchEvidence,
  buildGgfSystemPrompt,
  runRepetitiveReplay,
  getHallucinationEngineStats,
  ingestQuote,
  getGapLearnerStats,
  getLoggedGaps,
  getSortedLearnedCatalog,
  getLearnedVaultCards,
  exportLearnedFactsAsSftJsonl,
  clearHallucinationMemoryForTest
};

function scoreLearnedVaultCard(card, qLow, qTokens) {
  const hay = `${card.title} ${card.gist} ${(card.facts || []).join(' ')} ${card.category} ${(card.sourceIds || []).join(' ')}`.toLowerCase();
  if (!qLow) return card.tier === 'user_learned' ? 1.2 : 0.95;
  let score = 0;
  if (card.title.toLowerCase().includes(qLow)) score += 1.1;
  else if (hay.includes(qLow)) score += 0.85;
  if (qTokens.length) {
    let matched = 0;
    for (const tok of qTokens) {
      if (hay.includes(tok)) matched += 1;
    }
    const ratio = matched / qTokens.length;
    if (matched > 0) score += ratio * 0.95;
  }
  if (score <= 0) return 0;
  // Prioritize direct user-learned cards cleanly over preloaded cards on ties
  if (card.tier === 'user_learned') score += 0.15;
  return Math.round(score * 1000) / 1000;
}

export function searchKnowledgeVault(rawQuery, topK = 12, { filter = 'all' } = {}) {
  const q = String(rawQuery || '').trim();
  const mode = String(filter || 'all').toLowerCase();
  const bundle = getKnowledgeBundle();
  const coreCards = (bundle && Array.isArray(bundle.cards)) ? bundle.cards : [];
  const userLearnedCards = (mode === 'all' || mode === 'learned' || mode === 'user')
    ? getLearnedVaultCards({ includeUser: true, includePreloaded: false })
    : [];
  const preloadedLearnedCards = (mode === 'all' || mode === 'learned' || mode === 'preloaded')
    ? getLearnedVaultCards({ includeUser: false, includePreloaded: true })
    : [];

  if (!q) {
    if (mode === 'user') {
      return userLearnedCards.slice(0, topK).map(card => ({ card, score: 1.0 }));
    }
    if (mode === 'preloaded') {
      return preloadedLearnedCards.slice(0, topK).map(card => ({ card, score: 1.0 }));
    }
    if (mode === 'learned') {
      return [...userLearnedCards, ...preloadedLearnedCards].slice(0, topK).map(card => ({ card, score: 1.0 }));
    }
    if (mode === 'core') {
      return coreCards.slice(0, topK).map(card => ({ card: { ...card, tier: 'core' }, score: 1.0 }));
    }
    // 'all': Surface newly logged user-learned cards FIRST so logged info is immediately visible in Vault,
    // followed by built-in Leaf cards and preloaded cards.
    const out = [
      ...userLearnedCards.slice(0, Math.min(userLearnedCards.length, Math.max(4, Math.floor(topK / 2)))).map(card => ({ card, score: 1.2 })),
      ...coreCards.slice(0, topK).map(card => ({ card: { ...card, tier: 'core' }, score: 1.0 })),
      ...preloadedLearnedCards.slice(0, topK).map(card => ({ card, score: 0.9 }))
    ];
    return out.slice(0, topK);
  }

  const qLow = q.toLowerCase();
  const qTokens = qLow.replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(t => t.length >= 2);
  const combined = [];

  if (mode === 'all' || mode === 'core') {
    const coreHits = coreCards.length ? hybridRetrieve(q, {}, { topK, lambda: 0.85 }) : [];
    for (const h of coreHits) {
      combined.push({ card: { ...h.card, tier: 'core' }, score: h.score });
    }
  }

  for (const card of [...userLearnedCards, ...preloadedLearnedCards]) {
    const s = scoreLearnedVaultCard(card, qLow, qTokens);
    if (s > 0.22) {
      combined.push({ card, score: s });
    }
  }

  combined.sort((a, b) => (b.score || 0) - (a.score || 0) || (b.card.ts || 0) - (a.card.ts || 0));
  return combined.slice(0, topK);
}

export function getLeafMindInspectorStats(vin = 'DEFAULT_LEAF', liveSnap = null) {
  const emb = getEmbedderStatus();
  const analysis = analyzeLiveState({ snap: liveSnap, vehicleVin: vin }, { recordToLedger: false });
  const corpus = getPureTextCorpusStats();
  const gapStats = getGapLearnerStats();
  const coreCardsCount = emb.cardCount || 434;
  const preloadedCardsCount = gapStats.preloadedFactsCount || 0;
  const userLearnedCardsCount = gapStats.userFactsCount || 0;
  return {
    engine: emb,
    corpus,
    coachingProfile: getCoachingProfile(),
    vin: analysis.vin,
    mlpStats: analysis.ledger.mlpStats,
    sessionCount: analysis.ledger.sessionCount,
    sohSlope: analysis.sohSlope,
    persistentWeakCells: analysis.cellAnom.persistentWeakCells,
    currentOutliers: analysis.cellAnom.outliers,
    topHypotheses: analysis.hypotheses.slice(0, 4),
    gapStats,
    learnedSummary: {
      coreCardsCount,
      preloadedCardsCount,
      userLearnedCardsCount,
      totalVaultCardsCount: coreCardsCount + preloadedCardsCount + userLearnedCardsCount,
      maxUserLearnedCards: gapStats.maxUserFacts || 3000,
      selfCorrectionsCount: gapStats.selfCorrectionsCount || 0,
      pendingGaps: gapStats.pendingGaps || 0,
      resolvedGaps: gapStats.resolvedGaps || 0,
      learnedBytes: gapStats.totalBytes || 0
    }
  };
}

export function exportGroundedContextPacket(snapOrQuery = {}, s1OutOrLive = null, extra = {}) {
  if (typeof snapOrQuery === 'string') {
    const ans = askLeafMind(snapOrQuery, s1OutOrLive || {});
    return {
      version: '20.0.0-offline',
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
    version: '20.0.0-offline',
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
