// LeafPulse v10.2.0 — LeafMind Co-Pilot Compatibility & UI Facade over LeafMind Max Core (ai/brain.js)

import {
  initEmbedder,
  isVectorEmbedderReady,
  hydrateEmbedderFromBuffers,
  embedText512
} from './embedder.js';

import { hybridRetrieve } from './retriever.js';
import { getPureTextCorpusStats } from './corpus-engine.js';
import {
  askLeafMind as askBrain,
  askLeafMindSmart as askBrainSmart,
  analyzeLiveState,
  recordCompletedTrip,
  getLeafMindInspectorStats,
  searchKnowledgeVault,
  probeOnlineSources,
  getOnlineBrainState,
  subscribeOnlineState,
  initOnlineAutoConnect,
  getLearnedCacheStats,
  getEnvelopeAllocation,
  LOCAL_VOICE_MODELS,
  downloadLocalVoiceModel,
  deleteLocalVoiceModel,
  getStoredVoiceModelMeta,
  syncVoiceModelStateFromCapabilities,
  syncLocalLlmCapabilities,
  getRamBoostPref,
  setRamBoostPref,
  getLatestLlmRuntimeStats,
  prewarmLocalLlm,
  cancelLocalLlmGeneration,
  getQwen3StaticWarmPrefix,
  computeAdaptiveRamBudget,
  getRecommendedVoiceModelId,
  stitchSearchEvidence,
  isLocalLlmReady,
  buildGgfSystemPrompt,
  runRepetitiveReplay,
  getHallucinationEngineStats,
  ingestQuote
} from './brain.js';

export function isCopilotVectorReady() {
  return isVectorEmbedderReady();
}

export async function initCopilotEngine(basePath = './ai/models', opts = {}) {
  return initEmbedder(basePath, opts);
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

export {
  analyzeLiveState,
  recordCompletedTrip,
  getLeafMindInspectorStats,
  getPureTextCorpusStats,
  searchKnowledgeVault,
  probeOnlineSources,
  getOnlineBrainState,
  subscribeOnlineState,
  initOnlineAutoConnect,
  getLearnedCacheStats,
  getEnvelopeAllocation,
  LOCAL_VOICE_MODELS,
  downloadLocalVoiceModel,
  deleteLocalVoiceModel,
  getStoredVoiceModelMeta,
  syncVoiceModelStateFromCapabilities,
  syncLocalLlmCapabilities,
  getRamBoostPref,
  setRamBoostPref,
  getLatestLlmRuntimeStats,
  prewarmLocalLlm,
  cancelLocalLlmGeneration,
  getQwen3StaticWarmPrefix,
  computeAdaptiveRamBudget,
  getRecommendedVoiceModelId,
  stitchSearchEvidence,
  isLocalLlmReady,
  buildGgfSystemPrompt,
  runRepetitiveReplay,
  getHallucinationEngineStats,
  ingestQuote
};
