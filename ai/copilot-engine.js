// LeafPulse v20.0 — LeafMind Co-Pilot & Companion Facade over LeafMind Core (ai/brain.js)

import {
  initEmbedder,
  isVectorEmbedderReady,
  hydrateEmbedderFromBuffers,
  embedText512
} from './embedder.js';

import { hybridRetrieve } from './retriever.js';
import {
  initPureTextCorpus,
  warmPureTextCorpus,
  getPureTextCorpusStats,
  isPureTextCorpusReady
} from './corpus-engine.js';
import {
  askLeafMind as askBrain,
  askLeafMindSmart as askBrainSmart,
  expandLeafMindAnswer as expandBrainAnswer,
  analyzeLiveState,
  recordCompletedTrip,
  getLeafMindInspectorStats,
  searchKnowledgeVault,
  probeOnlineSources,
  getOnlineBrainState,
  subscribeOnlineState,
  initOnlineAutoConnect,
  initPreloadedLearnedCache,
  initGapLearnerStorage,
  getLearnedCacheStats,
  getEnvelopeAllocation,
  normalizeNativeHardwareProfile,
  resolveHardwareTier,
  getCoachingMode,
  setCoachingMode,
  getCoachingProfile,
  setCoachingProfile,
  stitchSearchEvidence,
  buildGgfSystemPrompt,
  runRepetitiveReplay,
  getHallucinationEngineStats,
  ingestQuote,
  getGapLearnerStats,
  getLoggedGaps,
  getSortedLearnedCatalog,
  getLearnedVaultCards,
  clearVerifyMemoForTest
} from './brain.js';

export function isCopilotVectorReady() {
  return isVectorEmbedderReady();
}

export async function initCopilotEngine(basePath = './ai/models', opts = {}) {
  const [embReady] = await Promise.all([
    initEmbedder(basePath, opts),
    initPureTextCorpus(basePath).catch(() => false),
    initPreloadedLearnedCache(basePath).catch(() => 0),
    initGapLearnerStorage().catch(() => false)
  ]);
  try { hybridRetrieve('battery soh', {}, { topK: 1 }); } catch (e) {}
  return embReady;
}

export function hydrateCopilotForTest({ bundle, vocab, embI8, scales, shards, kbVecs, intentVecs, manifest, dim = 256, lowMemory = false } = {}) {
  hydrateEmbedderFromBuffers({
    manifest,
    bundle,
    vocab,
    scales,
    shards,
    embI8,
    kbVecs,
    intentVecs,
    dim,
    lowMemory
  });
}

export function encodeQueryVec(text) {
  return embedText512(text);
}

export function retrieveTopCards(query, topK = 4, liveCtx = {}) {
  return hybridRetrieve(query, liveCtx, { topK });
}

export function getSuggestedPrompts(ctx = {}) {
  const prompts = [];
  const snap = ctx.snap || null;
  const dtcs = ctx.activeDtcs || [];
  const pins = ctx.geoPins || [];

  if (dtcs.length > 0) prompts.push(`Explain my ${dtcs[0].code} fault`);
  if (snap && snap.spread >= 45) prompts.push(`Why is cell #${snap.weakIdx} sagging?`);
  if (ctx.isCharging) prompts.push('How long to 80% & is heat safe?');
  if (pins.length > 0) prompts.push(`Can I make it to ${pins[0].name}?`);
  prompts.push('How are we doing right now?');
  prompts.push('Should I worry about anything?');
  prompts.push('Audit this car for BMS tamper');
  prompts.push('How do I get max winter range?');
  return prompts.slice(0, 4);
}

export function askLeafMind(rawQuery, ctx = {}) {
  return askBrain(rawQuery, ctx);
}

export async function askLeafMindSmart(rawQuery, ctx = {}, opts = {}) {
  return askBrainSmart(rawQuery, ctx, opts);
}

export async function expandLeafMindAnswer(rawQuery, currentAnswer, ctx = {}, opts = {}) {
  return expandBrainAnswer(rawQuery, currentAnswer, ctx, opts);
}

export {
  analyzeLiveState,
  recordCompletedTrip,
  getLeafMindInspectorStats,
  getPureTextCorpusStats,
  isPureTextCorpusReady,
  warmPureTextCorpus,
  searchKnowledgeVault,
  probeOnlineSources,
  getOnlineBrainState,
  subscribeOnlineState,
  initOnlineAutoConnect,
  getLearnedCacheStats,
  getEnvelopeAllocation,
  normalizeNativeHardwareProfile,
  resolveHardwareTier,
  getCoachingMode,
  setCoachingMode,
  getCoachingProfile,
  setCoachingProfile,
  stitchSearchEvidence,
  buildGgfSystemPrompt,
  runRepetitiveReplay,
  getHallucinationEngineStats,
  ingestQuote,
  getGapLearnerStats,
  getLoggedGaps,
  getSortedLearnedCatalog,
  getLearnedVaultCards,
  clearVerifyMemoForTest
};
