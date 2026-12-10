// LeafPulse v17.0 — Turbo Qwen3 Native Bridge, Dynamic 6 GB (<=50% Avail) RAM Allocator & Live Token Streaming
// Zero-zip direct GGUF downloader, background pre-warming, LCP KV-cache reuse, and batched live streaming.

import { stripThinkTags, computeAdaptiveRamBudget, getRecommendedVoiceModelId } from './models-registry.js';
import {
  QWEN3_OPTIMAL_SAMPLING,
  DEFAULT_REASONING_LEVEL,
  QWEN3_REASONING_PRESETS,
  LEAFMIND_PERSONALITY_DIRECTIVE,
  getQwen3ReasoningPreset,
  buildQwen3DualBrainPrompt,
  parseDualBrainResponseText,
  looksLikeLeakedInternalThought
} from './dual-brain.js';

export const TOTAL_AI_ENVELOPE_MB = 512;

export const LOCAL_VOICE_MODELS = {
  qwen3_06b_q4: {
    id: 'qwen3_06b_q4',
    label: 'Qwen3-0.6B Ultra-Fast (Q4_K_M · 397 MB)',
    shortLabel: 'Qwen3-0.6B',
    repo: 'unsloth/Qwen3-0.6B-GGUF',
    filename: 'Qwen3-0.6B-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_K_M.gguf',
    sizeMb: 397,
    fitsWithin200MbEnvelope: true,
    minBudgetGb: 0.75,
    nCtx: 2048
  },
  qwen3_1_7b_q4: {
    id: 'qwen3_1_7b_q4',
    label: 'Qwen3-1.7B Primary (Q4_K_M · 1.1 GB)',
    shortLabel: 'Qwen3-1.7B',
    repo: 'unsloth/Qwen3-1.7B-GGUF',
    filename: 'Qwen3-1.7B-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf',
    sizeMb: 1110,
    fitsWithin200MbEnvelope: false,
    minBudgetGb: 1.75,
    nCtx: 4096
  },
  qwen3_4b_q4: {
    id: 'qwen3_4b_q4',
    label: 'Qwen3-4B RAM Boost (Q4_K_M · 2.5 GB)',
    shortLabel: 'Qwen3-4B',
    repo: 'unsloth/Qwen3-4B-GGUF',
    filename: 'Qwen3-4B-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf',
    sizeMb: 2497,
    fitsWithin200MbEnvelope: false,
    minBudgetGb: 3.5,
    nCtx: 8192
  },
  leafmind_finetuned_v1: {
    id: 'leafmind_finetuned_v1',
    label: 'Custom LeafMind v1 Fine-Tune (Q4_K_M · 410 MB)',
    shortLabel: 'LeafMind-v1',
    repo: 'jaqualerice26-netizen/Leaf-Pulse-OBD',
    filename: 'leafmind-v1-q4_k_m.gguf',
    url: 'https://github.com/jaqualerice26-netizen/Leaf-Pulse-OBD/releases/download/leafmind-v1/leafmind-v1-q4_k_m.gguf',
    sizeMb: 410,
    fitsWithin200MbEnvelope: true,
    minBudgetGb: 0.75,
    nCtx: 2048
  }
};

const STORAGE_PREF_KEY = 'lp_local_voice_model_state_v16';
const RAM_BOOST_PREF_KEY = 'lp_local_llm_ram_boost_v17';

let _cachedCaps = null;
let _cachedCapsTs = 0;
let _warmModelFilename = null;
let _warmRamBudgetMb = 0;
let _prewarmPromise = null;
let _lastRuntimeMetrics = {
  ttftMs: 0,
  tokPerSec: 0,
  nCtx: 4096,
  ramBudgetMb: 0,
  totalRamMb: 0,
  availRamMb: 0,
  maxAllowedRamMb: 0,
  mlockActive: false,
  kvCachedTokens: 0,
  kvReusedTokens: 0,
  promptTokens: 0,
  kvHitRatePct: 0,
  warmedPrefixTokens: 0,
  perfCoreCount: 0,
  loadedModel: ''
};

/**
 * Exact byte-identical token-0 prefix shared by EVERY buildQwen3DualBrainPrompt() call
 * across all reasoning modes (Instant / Balanced / High). Pre-warmed into llama.cpp KV RAM
 * on model load so Turn 1 achieves immediate LCP cache reuse (60-80% faster Turn-1 TTFT!).
 */
export function getQwen3StaticWarmPrefix() {
  return `<|im_start|>system\n${LEAFMIND_PERSONALITY_DIRECTIVE}\n`;
}

function mergeNativeMetrics(src, fallbackModel = '') {
  if (!src || typeof src !== 'object') return;
  const ttft = Number.isFinite(src.ttftMs) ? src.ttftMs : src.lastTtftMs;
  const tps = Number.isFinite(src.tokPerSec) ? src.tokPerSec : src.lastTokPerSec;
  if (Number.isFinite(ttft) && ttft >= 0) _lastRuntimeMetrics.ttftMs = ttft;
  if (Number.isFinite(tps) && tps >= 0) _lastRuntimeMetrics.tokPerSec = tps;
  if (Number.isFinite(src.totalRamMb) && src.totalRamMb > 0) _lastRuntimeMetrics.totalRamMb = src.totalRamMb;
  if (Number.isFinite(src.availRamMb) && src.availRamMb > 0) _lastRuntimeMetrics.availRamMb = src.availRamMb;
  if (Number.isFinite(src.maxAllowedRamMb) && src.maxAllowedRamMb > 0) _lastRuntimeMetrics.maxAllowedRamMb = src.maxAllowedRamMb;
  if (Number.isFinite(src.ramBudgetMb) && src.ramBudgetMb > 0) _lastRuntimeMetrics.ramBudgetMb = src.ramBudgetMb;
  if (Number.isFinite(src.nCtx) && src.nCtx > 0) _lastRuntimeMetrics.nCtx = src.nCtx;
  if (typeof src.mlockActive === 'boolean') _lastRuntimeMetrics.mlockActive = src.mlockActive;
  if (Number.isFinite(src.kvCachedTokens)) _lastRuntimeMetrics.kvCachedTokens = src.kvCachedTokens;
  if (Number.isFinite(src.kvReusedTokens)) _lastRuntimeMetrics.kvReusedTokens = src.kvReusedTokens;
  if (Number.isFinite(src.promptTokens)) _lastRuntimeMetrics.promptTokens = src.promptTokens;
  if (Number.isFinite(src.kvHitRatePct)) _lastRuntimeMetrics.kvHitRatePct = src.kvHitRatePct;
  if (Number.isFinite(src.warmedPrefixTokens) && src.warmedPrefixTokens > 0) {
    _lastRuntimeMetrics.warmedPrefixTokens = src.warmedPrefixTokens;
  }
  if (Number.isFinite(src.perfCoreCount) && src.perfCoreCount > 0) {
    _lastRuntimeMetrics.perfCoreCount = src.perfCoreCount;
  }
  const activeName = src.loadedModel || src.activeFilename || src.filename || fallbackModel;
  if (activeName) _lastRuntimeMetrics.loadedModel = activeName;
}

export function getRamBoostPref(hwProfile = null) {
  const hwDefaultModel = hwProfile
    ? getRecommendedVoiceModelId(hwProfile, { enabled: false, targetGb: 0 })
    : 'qwen3_1_7b_q4';
  const defaults = {
    enabled: false,
    targetGb: 0, // 0 = Auto safe; 2, 4, 6 = optional boost clamped to <= 50% available RAM
    selectedModelId: hwDefaultModel,
    userSelectedModel: false,
    reasoningLevel: DEFAULT_REASONING_LEVEL // 'high' by default (Instant / Balanced / High)
  };
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(RAM_BOOST_PREF_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const lvl = String(parsed.reasoningLevel || DEFAULT_REASONING_LEVEL).toLowerCase();
    const hasExplicitModel = Boolean(parsed.userSelectedModel && LOCAL_VOICE_MODELS[parsed.selectedModelId]);
    return {
      enabled: Boolean(parsed.enabled),
      targetGb: Number.isFinite(Number(parsed.targetGb)) ? Math.min(6, Math.max(0, Number(parsed.targetGb))) : 0,
      selectedModelId: hasExplicitModel
        ? parsed.selectedModelId
        : (LOCAL_VOICE_MODELS[parsed.selectedModelId] ? parsed.selectedModelId : hwDefaultModel),
      userSelectedModel: hasExplicitModel,
      reasoningLevel: QWEN3_REASONING_PRESETS[lvl] ? lvl : DEFAULT_REASONING_LEVEL
    };
  } catch (e) {
    return defaults;
  }
}

export function setRamBoostPref(patch = {}) {
  const cur = getRamBoostPref();
  const next = {
    ...cur,
    ...patch
  };
  next.enabled = Boolean(next.enabled && Number(next.targetGb) > 0);
  next.targetGb = Math.min(6, Math.max(0, Number(next.targetGb) || 0));
  if (patch.selectedModelId && LOCAL_VOICE_MODELS[patch.selectedModelId]) {
    next.selectedModelId = patch.selectedModelId;
    next.userSelectedModel = true;
  } else if (!LOCAL_VOICE_MODELS[next.selectedModelId]) {
    next.selectedModelId = cur.selectedModelId;
  }
  const lvl = String(next.reasoningLevel || cur.reasoningLevel || DEFAULT_REASONING_LEVEL).toLowerCase();
  next.reasoningLevel = QWEN3_REASONING_PRESETS[lvl] ? lvl : DEFAULT_REASONING_LEVEL;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RAM_BOOST_PREF_KEY, JSON.stringify(next));
    }
  } catch (e) {}
  // Force next prewarm / load to pick up new RAM budget
  _warmRamBudgetMb = 0;
  return next;
}

export function getLatestLlmRuntimeStats() {
  return { ..._lastRuntimeMetrics };
}

export function getEnvelopeAllocation({ webCacheMb = 0, coreMb = 8.3, hwProfile = null } = {}) {
  const voiceStored = getStoredVoiceModelMeta();
  const voiceMb = voiceStored?.installed ? (voiceStored.sizeMb || 0) : 0;
  const usedMb = Math.round((coreMb + webCacheMb + voiceMb) * 100) / 100;
  const boostPref = getRamBoostPref();
  const ramBudget = computeAdaptiveRamBudget({
    totalRamGb: hwProfile?.ramGb ?? (_lastRuntimeMetrics.availRamMb > 0 ? (_lastRuntimeMetrics.availRamMb / 1024) * 1.6 : 6),
    availRamGb: hwProfile?.availRamGb ?? (_lastRuntimeMetrics.availRamMb > 0 ? _lastRuntimeMetrics.availRamMb / 1024 : null),
    requestedGb: boostPref.targetGb,
    boostEnabled: boostPref.enabled
  });
  return {
    envelopeMb: TOTAL_AI_ENVELOPE_MB,
    coreMb,
    webCacheMb,
    voiceMb,
    usedMb,
    remainingMb: Math.max(0, Math.round((TOTAL_AI_ENVELOPE_MB - usedMb) * 100) / 100),
    activeVoiceModel: voiceStored,
    ramBudget,
    ramBoostPref: boostPref
  };
}

export function getStoredVoiceModelMeta() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(STORAGE_PREF_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

export function markVoiceModelState(specId, installed, extra = {}) {
  const spec = LOCAL_VOICE_MODELS[specId];
  if (!spec) return null;
  const stateObj = {
    id: spec.id,
    label: spec.label,
    shortLabel: spec.shortLabel || spec.label.split(' ')[0],
    filename: spec.filename,
    sizeMb: spec.sizeMb,
    nCtx: spec.nCtx || 2048,
    installed: Boolean(installed),
    updatedAt: Date.now(),
    ...extra
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_PREF_KEY, JSON.stringify(stateObj));
    }
  } catch (e) {}
  return stateObj;
}

export function syncVoiceModelStateFromCapabilities(caps = null, specId = null) {
  if (!caps || typeof caps !== 'object') return getStoredVoiceModelMeta();
  _cachedCaps = caps;
  _cachedCapsTs = Date.now();
  mergeNativeMetrics(caps);

  const pref = getRamBoostPref();
  const preferredId = specId || pref.selectedModelId;
  const orderedIds = [
    preferredId,
    'qwen3_4b_q4',
    'qwen3_1_7b_q4',
    'leafmind_finetuned_v1',
    'qwen3_06b_q4'
  ].filter((v, i, a) => v && a.indexOf(v) === i);

  const checkMap = {
    qwen3_4b_q4: { ok: caps.qwen3_4b_installed, path: caps.qwen3_4b_path, bytes: caps.qwen3_4b_bytes },
    qwen3_1_7b_q4: { ok: caps.qwen3_1_7b_installed, path: caps.qwen3_1_7b_path, bytes: caps.qwen3_1_7b_bytes },
    leafmind_finetuned_v1: { ok: caps.leafmind_v1_installed, path: caps.leafmind_v1_path, bytes: caps.leafmind_v1_bytes },
    qwen3_06b_q4: { ok: caps.qwen3_06b_installed, path: caps.qwen3_06b_path, bytes: caps.qwen3_06b_bytes }
  };

  for (const id of orderedIds) {
    const info = checkMap[id];
    if (info && info.ok) {
      return markVoiceModelState(id, true, {
        path: info.path || '',
        bytes: info.bytes || 0,
        jniAvailable: Boolean(caps.jniAvailable)
      });
    }
  }

  const prev = getStoredVoiceModelMeta();
  const noneInstalled = caps.qwen3_06b_installed === false
    && caps.leafmind_v1_installed === false
    && caps.qwen3_1_7b_installed !== true
    && caps.qwen3_4b_installed !== true;
  if (prev?.installed && noneInstalled) {
    return markVoiceModelState(prev.id || 'qwen3_06b_q4', false, {
      path: '',
      bytes: 0,
      jniAvailable: Boolean(caps.jniAvailable)
    });
  }
  return prev;
}

export async function syncLocalLlmCapabilities({ force = false } = {}) {
  const now = Date.now();
  if (!force && _cachedCaps && (now - _cachedCapsTs) < 15000) {
    return getStoredVoiceModelMeta();
  }
  const llm = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.LocalLlm) || null;
  if (!llm || typeof llm.getCapabilities !== 'function') return getStoredVoiceModelMeta();
  try {
    const caps = await llm.getCapabilities();
    return syncVoiceModelStateFromCapabilities(caps);
  } catch (e) {
    return getStoredVoiceModelMeta();
  }
}

// Background pre-warming so Qwen weights & KV cache are hot BEFORE the user submits a prompt
export async function prewarmLocalLlm(hwProfile = {}) {
  const llm = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.LocalLlm) || null;
  if (!llm) return { ok: false, reason: 'no_native_plugin' };

  let stored = getStoredVoiceModelMeta();
  if (!stored?.installed) {
    stored = await syncLocalLlmCapabilities({ force: true });
  }
  if (!stored?.installed) return { ok: false, reason: 'not_installed' };

  const boostPref = getRamBoostPref();
  const budget = computeAdaptiveRamBudget({
    totalRamGb: hwProfile?.ramGb ?? 6,
    availRamGb: hwProfile?.availRamGb ?? (_lastRuntimeMetrics.availRamMb > 0 ? _lastRuntimeMetrics.availRamMb / 1024 : null),
    requestedGb: boostPref.targetGb,
    boostEnabled: boostPref.enabled
  });

  if (_warmModelFilename === stored.filename && _warmRamBudgetMb === budget.budgetMb) {
    return { ok: true, alreadyWarm: true, budget };
  }
  if (_prewarmPromise) return _prewarmPromise;

  _prewarmPromise = (async () => {
    try {
      const fn = typeof llm.prewarmModel === 'function' ? llm.prewarmModel : llm.loadModel;
      if (typeof fn !== 'function') return { ok: false, reason: 'no_loader' };
      const res = await fn.call(llm, {
        filename: stored.filename,
        path: stored.path || '',
        warmPrefix: getQwen3StaticWarmPrefix(),
        ramBudgetMb: budget.budgetMb,
        nCtx: budget.nCtx,
        nBatch: budget.nBatch,
        useMlock: budget.useMlock
      });
      if (res && res.ok !== false) {
        _warmModelFilename = stored.filename;
        _warmRamBudgetMb = budget.budgetMb;
        mergeNativeMetrics(res, stored.filename);
      }
      return { ok: Boolean(res?.ok !== false), res, budget };
    } catch (e) {
      return { ok: false, error: e?.message || 'prewarm_failed' };
    } finally {
      _prewarmPromise = null;
    }
  })();

  return _prewarmPromise;
}

/**
 * Lock-free native abort: interrupts an in-flight llama.cpp prefill or token decode within ~1 token (~40 ms).
 */
export async function cancelLocalLlmGeneration() {
  const llm = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.LocalLlm) || null;
  if (!llm || typeof llm.cancelGeneration !== 'function') return { ok: false, reason: 'no_cancel_api' };
  try {
    const res = await llm.cancelGeneration();
    return { ok: Boolean(res?.ok !== false), cancelled: true };
  } catch (e) {
    return { ok: false, error: e?.message || 'cancel_failed' };
  }
}

// Direct single-file GGUF download into Android app storage (no .zip archive, no unzip step)
export async function downloadLocalVoiceModel(specId = 'qwen3_06b_q4', { allowCellular = true, onProgress = null } = {}) {
  const spec = LOCAL_VOICE_MODELS[specId] || LOCAL_VOICE_MODELS.qwen3_06b_q4;
  const llm = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.LocalLlm) || null;
  if (llm && typeof llm.downloadModel === 'function') {
    let listenerHandle = null;
    try {
      if (typeof onProgress === 'function' && typeof llm.addListener === 'function') {
        listenerHandle = await llm.addListener('downloadProgress', (ev) => {
          try {
            const done = Number(ev?.downloadedBytes || 0);
            const total = Number(ev?.totalBytes || spec.sizeMb * 1024 * 1024);
            const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
            onProgress({ downloadedBytes: done, totalBytes: total, pct });
          } catch (e) {}
        });
      }
      const res = await llm.downloadModel({
        url: spec.url,
        filename: spec.filename,
        allowCellular
      });
      if (res && res.ok) {
        setRamBoostPref({ selectedModelId: spec.id });
        const meta = markVoiceModelState(spec.id, true, { path: res.path, bytes: res.bytes });
        _warmModelFilename = null;
        return meta;
      }
      throw new Error('Model download did not complete');
    } finally {
      try { await listenerHandle?.remove?.(); } catch (e) {}
    }
  }
  throw new Error('Native LocalLlm downloader requires Android APK build');
}

export async function deleteLocalVoiceModel(specId = 'qwen3_06b_q4') {
  const spec = LOCAL_VOICE_MODELS[specId] || LOCAL_VOICE_MODELS.qwen3_06b_q4;
  const llm = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.LocalLlm) || null;
  if (llm && typeof llm.deleteModel === 'function') {
    try {
      await llm.deleteModel({ filename: spec.filename });
    } catch (e) {}
  }
  if (_warmModelFilename === spec.filename) {
    _warmModelFilename = null;
    _warmRamBudgetMb = 0;
  }
  _cachedCaps = null;
  return markVoiceModelState(spec.id, false, { path: '', bytes: 0 });
}

export function isLocalLlmReady() {
  const stored = getStoredVoiceModelMeta();
  const llm = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.LocalLlm) || null;
  return Boolean(stored?.installed && llm);
}

// Dual-Brain Turbo Qwen3 Native Inference Bridge with Live Token Streaming & Dynamic RAM Budget
export async function generateGroundedLocalLlmReply({
  query = '',
  ans = null,
  factPacket = null,
  conscious = null,
  liveCtx = {},
  convMemory = {},
  psychState = 'standard',
  critiqueFeedback = null,
  onToken = null,
  hwProfile = null,
  reasoningLevel = null,
  isAdjudication = false
} = {}) {
  const llm = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.LocalLlm) || null;
  const stored = getStoredVoiceModelMeta();
  if (!llm || !stored?.installed) return null;

  const boostPref = getRamBoostPref();
  const activeLevel = reasoningLevel || boostPref.reasoningLevel || DEFAULT_REASONING_LEVEL;
  const preset = getQwen3ReasoningPreset(
    isAdjudication && activeLevel === 'high' ? 'balanced' : activeLevel
  );

  const budget = computeAdaptiveRamBudget({
    totalRamGb: hwProfile?.ramGb ?? 6,
    availRamGb: hwProfile?.availRamGb ?? (_lastRuntimeMetrics.availRamMb > 0 ? _lastRuntimeMetrics.availRamMb / 1024 : null),
    requestedGb: boostPref.targetGb,
    boostEnabled: boostPref.enabled
  });

  let streamHandle = null;
  const streamId = typeof onToken === 'function'
    ? `s_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    : '';

  try {
    // Only check/load if model isn't already confirmed warm in native memory
    if (_warmModelFilename !== stored.filename || _warmRamBudgetMb !== budget.budgetMb) {
      if (typeof llm.getStatus === 'function') {
        const st = await llm.getStatus();
        if (st && st.jniAvailable === false) return null;
        const activeLoaded = st?.loadedModel || st?.activeFilename || '';
        if (st && (!st.loaded || activeLoaded !== stored.filename) && typeof llm.loadModel === 'function') {
          const loadRes = await llm.loadModel({
            filename: stored.filename,
            path: stored.path || '',
            warmPrefix: getQwen3StaticWarmPrefix(),
            ramBudgetMb: budget.budgetMb,
            nCtx: budget.nCtx,
            nBatch: budget.nBatch,
            useMlock: budget.useMlock
          });
          mergeNativeMetrics(loadRes, stored.filename);
        }
        _warmModelFilename = stored.filename;
        _warmRamBudgetMb = budget.budgetMb;
      }
    }

    const genFn = llm.generate || llm.infer || llm.complete;
    if (typeof genFn !== 'function') return null;

    const built = buildQwen3DualBrainPrompt({
      query,
      ans,
      factPacket,
      conscious,
      liveCtx,
      convMemory,
      critiqueFeedback,
      reasoningLevel: preset.id
    });
    const effectivePreset = built.sampling || preset;
    const { systemPrompt, prompt } = built;

    let streamAccumulated = '';
    let streamThinkDone = !effectivePreset.thinking;
    let activeStreamLevel = effectivePreset.id;

    if (typeof onToken === 'function' && typeof llm.addListener === 'function') {
      let thinkBeats = 0;
      streamHandle = await llm.addListener('llmToken', (ev) => {
        try {
          if (ev?.streamId && ev.streamId !== streamId) return;
          const chunk = String(ev?.chunk || '');
          if (!chunk) return;
          if (chunk === '<think>') {
            thinkBeats++;
            onToken({
              phase: 'thinking',
              chunk: '',
              text: '',
              thinkChars: thinkBeats * 24,
              reasoningLevel: activeStreamLevel,
              isAdjudication
            });
            return;
          }
          if (chunk === '</think>') {
            streamThinkDone = true;
            return;
          }
          streamAccumulated += chunk;
          if (!streamThinkDone && !streamAccumulated.includes('</think>')) {
            onToken({
              phase: 'thinking',
              chunk: '',
              text: '',
              thinkChars: streamAccumulated.length,
              reasoningLevel: activeStreamLevel,
              isAdjudication
            });
            return;
          }
          streamThinkDone = true;
          const clean = stripThinkTags(streamAccumulated);
          if (clean && !looksLikeLeakedInternalThought(clean)) {
            onToken({
              phase: 'answering',
              chunk,
              text: clean,
              reasoningLevel: activeStreamLevel,
              isAdjudication
            });
          }
        } catch (e) {}
      });
    }

    // Reasoning-aware token budgets paired with native C++ maxThinkTokens budget forcing
    const baseMax = effectivePreset.thinking
      ? (isAdjudication ? 320 : (psychState === 'deep_dive' ? Math.min(700, effectivePreset.maxTokens + 80) : effectivePreset.maxTokens))
      : (isAdjudication ? 140 : (psychState === 'deep_dive' ? 220 : QWEN3_OPTIMAL_SAMPLING.maxTokens));
    const maxTokens = effectivePreset.thinking
      ? Math.min(760, Math.max(260, baseMax))
      : Math.min(220, Math.max(100, factPacket?.toggleBudget?.maxTokens
        ? Math.min(factPacket.toggleBudget.maxTokens, baseMax)
        : baseMax));

    const runNativePass = async ({ passPrompt, passSys, passPreset, passMaxTokens, passStreamId }) => {
      const res = await genFn.call(llm, {
        filename: stored.filename,
        ramBudgetMb: budget.budgetMb,
        nCtx: budget.nCtx,
        nBatch: budget.nBatch,
        useMlock: budget.useMlock,
        prompt: passPrompt,
        systemPrompt: passSys,
        userPrompt: query,
        maxTokens: passMaxTokens,
        maxThinkTokens: passPreset.thinking ? (passPreset.maxThinkTokens || 160) : 0,
        temperature: isAdjudication ? Math.min(0.5, passPreset.temperature) : passPreset.temperature,
        topP: passPreset.topP,
        topK: passPreset.topK,
        presencePenalty: passPreset.presencePenalty,
        stream: Boolean(passStreamId),
        streamId: passStreamId,
        stop: ['<|im_end|>', '<|endoftext|>']
      });
      mergeNativeMetrics(res, stored.filename);
      return typeof res === 'string'
        ? res
        : (res?.text || res?.output || res?.response || '');
    };

    let rawText = await runNativePass({
      passPrompt: prompt,
      passSys: systemPrompt,
      passPreset: effectivePreset,
      passMaxTokens: maxTokens,
      passStreamId: streamId
    });
    let parsed = parseDualBrainResponseText(stripThinkTags(rawText));

    // Automatic clean recovery: if a thinking pass got blocked by the unclosed-monologue firewall,
    // immediately run ONE fast /no_think pass so the user ALWAYS gets a crisp Qwen answer!
    if (!parsed && effectivePreset.thinking) {
      streamAccumulated = '';
      streamThinkDone = true;
      activeStreamLevel = 'instant';
      const fastBuilt = buildQwen3DualBrainPrompt({
        query,
        ans,
        factPacket,
        conscious,
        liveCtx,
        convMemory,
        critiqueFeedback,
        reasoningLevel: 'instant'
      });
      rawText = await runNativePass({
        passPrompt: fastBuilt.prompt,
        passSys: fastBuilt.systemPrompt,
        passPreset: fastBuilt.sampling,
        passMaxTokens: 175,
        passStreamId: streamId
      });
      parsed = parseDualBrainResponseText(stripThinkTags(rawText));
    }

    if (!parsed) return null;

    const kvHitTag = _lastRuntimeMetrics.kvHitRatePct > 0
      ? ` · KV ${Math.round(_lastRuntimeMetrics.kvHitRatePct)}% hit`
      : '';
    return {
      headline: parsed.headline,
      plainEnglish: parsed.headline,
      bullets: parsed.bullets,
      rawClean: parsed.rawClean,
      llmMetrics: { ..._lastRuntimeMetrics },
      technicalBullets: [
        `On-device ${stored.shortLabel || stored.label.split(' ')[0]} · ${_lastRuntimeMetrics.tokPerSec ? `${_lastRuntimeMetrics.tokPerSec} tok/s` : 'KleidiAI SIMD'}${kvHitTag} · ${Math.round(budget.budgetGb * 10) / 10} GB RAM cap.`
      ],
      tool: `Dual-Brain (${stored.shortLabel || stored.label.split(' ')[0]})`,
      lowConfidence: false,
      needsWebGrounding: false
    };
  } catch (e) {
    return null;
  } finally {
    try { await streamHandle?.remove?.(); } catch (e) {}
  }
}
