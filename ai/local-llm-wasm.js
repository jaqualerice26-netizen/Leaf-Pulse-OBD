// LeafPulse v12.0 — On-Device <= 200 MB GGUF Voice Engine Architecture (WebAssembly wllama + Native LocalLlm)
// Allocates up to 200 MB total local intelligence storage:
//   - ~8.3 MB  LeafMind Core (blink-8M vectors + 321 cards + Decision/Consciousness/Reasoner)
//   - ~10.0 MB Learned Online Web & NHTSA Cache
//   - ~100–175 MB Optional Local Generative GGUF Voice Model (zero APK bloat; cached on-demand)

export const TOTAL_AI_ENVELOPE_MB = 200;

export const LOCAL_VOICE_MODELS = {
  smollm2_135m_q4: {
    id: 'smollm2_135m_q4',
    label: 'SmolLM2-135M Instruct (Q4_K_M · Fastest)',
    repo: 'bartowski/SmolLM2-135M-Instruct-GGUF',
    filename: 'SmolLM2-135M-Instruct-Q4_K_M.gguf',
    url: 'https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q4_K_M.gguf',
    sizeMb: 100.6,
    fitsWithin200MbEnvelope: true,
    nCtx: 1024
  },
  smollm2_135m_q8: {
    id: 'smollm2_135m_q8',
    label: 'SmolLM2-135M Instruct (Q8_0 · High Precision)',
    repo: 'bartowski/SmolLM2-135M-Instruct-GGUF',
    filename: 'SmolLM2-135M-Instruct-Q8_0.gguf',
    url: 'https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q8_0.gguf',
    sizeMb: 138.1,
    fitsWithin200MbEnvelope: true,
    nCtx: 1024
  },
  smollm2_360m_iq3xs: {
    id: 'smollm2_360m_iq3xs',
    label: 'SmolLM2-360M Instruct (IQ3_XS · Rich Voice, Tight Fit)',
    repo: 'bartowski/SmolLM2-360M-Instruct-GGUF',
    filename: 'SmolLM2-360M-Instruct-IQ3_XS.gguf',
    url: 'https://huggingface.co/bartowski/SmolLM2-360M-Instruct-GGUF/resolve/main/SmolLM2-360M-Instruct-IQ3_XS.gguf',
    sizeMb: 208.5,
    fitsWithin200MbEnvelope: false,
    nCtx: 1024
  }
};

const STORAGE_PREF_KEY = 'lp_local_voice_model_state_v12';

export function getEnvelopeAllocation({ webCacheMb = 0, coreMb = 8.3 } = {}) {
  const voiceStored = getStoredVoiceModelMeta();
  const voiceMb = voiceStored?.installed ? (voiceStored.sizeMb || 0) : 0;
  const usedMb = Math.round((coreMb + webCacheMb + voiceMb) * 100) / 100;
  return {
    envelopeMb: TOTAL_AI_ENVELOPE_MB,
    coreMb,
    webCacheMb,
    voiceMb,
    usedMb,
    remainingMb: Math.max(0, Math.round((TOTAL_AI_ENVELOPE_MB - usedMb) * 100) / 100),
    activeVoiceModel: voiceStored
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
    filename: spec.filename,
    sizeMb: spec.sizeMb,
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

// Unified native Capacitor LocalLlmPlugin trigger (streams GGUF inside Android app private files <= 200 MB budget)
export async function downloadLocalVoiceModel(specId = 'smollm2_135m_q4', { allowCellular = false } = {}) {
  const spec = LOCAL_VOICE_MODELS[specId] || LOCAL_VOICE_MODELS.smollm2_135m_q4;
  const llm = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.LocalLlm) || null;
  if (llm && typeof llm.downloadModel === 'function') {
    const res = await llm.downloadModel({
      url: spec.url,
      filename: spec.filename,
      allowCellular
    });
    if (res && res.ok) {
      return markVoiceModelState(spec.id, true, { path: res.path, bytes: res.bytes });
    }
    throw new Error('Model download did not complete');
  }
  throw new Error('Native LocalLlm downloader requires Android APK build');
}
