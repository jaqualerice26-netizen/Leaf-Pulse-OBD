// LeafPulse v16.0 — Direct No-Zip Qwen3-0.6B GGUF Downloader & FactPacket-Grounded Voice Bridge
// Downloads single-file Qwen3-0.6B-Q4_K_M.gguf (397 MB) or fine-tuned leafmind-v1-q4_k_m.gguf directly via LocalLlmPlugin.

import { stripThinkTags } from './models-registry.js';

export const TOTAL_AI_ENVELOPE_MB = 512;

export const LOCAL_VOICE_MODELS = {
  qwen3_06b_q4: {
    id: 'qwen3_06b_q4',
    label: 'Qwen3-0.6B Instruct (Q4_K_M · 397 MB)',
    repo: 'unsloth/Qwen3-0.6B-GGUF',
    filename: 'Qwen3-0.6B-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_K_M.gguf',
    sizeMb: 397,
    fitsWithin200MbEnvelope: true,
    nCtx: 2048
  },
  leafmind_finetuned_v1: {
    id: 'leafmind_finetuned_v1',
    label: 'Custom LeafMind v1 Fine-Tune (Q4_K_M · 410 MB)',
    repo: 'jaqualerice26-netizen/Leaf-Pulse-OBD',
    filename: 'leafmind-v1-q4_k_m.gguf',
    url: 'https://github.com/jaqualerice26-netizen/Leaf-Pulse-OBD/releases/download/leafmind-v1/leafmind-v1-q4_k_m.gguf',
    sizeMb: 410,
    fitsWithin200MbEnvelope: true,
    nCtx: 2048
  }
};

const STORAGE_PREF_KEY = 'lp_local_voice_model_state_v16';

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

export function syncVoiceModelStateFromCapabilities(caps = null, specId = 'qwen3_06b_q4') {
  if (!caps || typeof caps !== 'object') return getStoredVoiceModelMeta();
  if (caps.qwen3_06b_installed) {
    return markVoiceModelState(specId, true, {
      path: caps.qwen3_06b_path || '',
      bytes: caps.qwen3_06b_bytes || 0
    });
  }
  const prev = getStoredVoiceModelMeta();
  if (prev?.installed && caps.qwen3_06b_installed === false) {
    return markVoiceModelState(specId, false, { path: '', bytes: 0 });
  }
  return prev;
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
        return markVoiceModelState(spec.id, true, { path: res.path, bytes: res.bytes });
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
  return markVoiceModelState(spec.id, false, { path: '', bytes: 0 });
}

export function isLocalLlmReady() {
  const stored = getStoredVoiceModelMeta();
  const llm = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.LocalLlm) || null;
  return Boolean(stored?.installed && llm);
}

// Kimi Toggle + FactPacket-Grounded Local Qwen3-0.6B Generator
export async function generateGroundedLocalLlmReply({
  query = '',
  factPacket = null,
  psychState = 'standard',
  critiqueFeedback = null
} = {}) {
  const llm = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.LocalLlm) || null;
  const stored = getStoredVoiceModelMeta();
  if (!llm || !stored?.installed) return null;

  try {
    // Ensure model is loaded into JNI RAM if not already resident
    if (typeof llm.getStatus === 'function' && typeof llm.loadModel === 'function') {
      const st = await llm.getStatus();
      if (!st?.loaded && stored.path) {
        await llm.loadModel({ path: stored.path, nCtx: 2048, nThreads: 4 });
      }
    }

    const genFn = llm.generate || llm.infer || llm.complete;
    if (typeof genFn !== 'function') return null;

    const maxTokens = factPacket?.toggleBudget?.maxTokens || 220;
    const compactPacket = factPacket
      ? {
          chassis: factPacket.hardwareTruth?.chassis?.label,
          cooling: factPacket.hardwareTruth?.chassis?.cooling,
          cabinHeater: factPacket.hardwareTruth?.chassis?.cabinHeater,
          telematicsNote: factPacket.hardwareTruth?.chassis?.telematicsNote,
          premiseMismatch: factPacket.hardwareTruth?.premiseMismatch || null,
          vehicle: factPacket.vehicle,
          scenario: factPacket.scenario,
          speedRows: factPacket.speedRows,
          safetyInterrupts: factPacket.safetyInterrupts,
          baseFacts: (factPacket.memoryAndVault?.topVaultHits || []).map(h => h.gist)
        }
      : {};

    const systemPrompt = [
      '/no_think',
      'You are LeafMind, an expert Nissan Leaf driving co-pilot.',
      'Use ONLY verified facts and numbers from FactPacket JSON. Never invent sensor readings or contradict chassis hardware.',
      'Lead with 2 clear plain-English sentences explaining what happens and why it matters (zero raw jargon like CVaR, mΩ, or Hx at the top).',
      'Then give 2 short practical bullet points. If you do not know, reply exactly: IDK.',
      critiqueFeedback ? `Fix these issues from previous draft: ${critiqueFeedback}.` : '',
      `FactPacket: ${JSON.stringify(compactPacket)}`
    ].filter(Boolean).join(' ');

    const prompt = `<|im_start|>system\n${systemPrompt}<|im_end|>\n<|im_start|>user\n${query}<|im_end|>\n<|im_start|>assistant\n<think>\n</think>\n`;

    const rawRes = await genFn.call(llm, {
      filename: stored.filename,
      nCtx: stored.nCtx || 2048,
      prompt,
      systemPrompt,
      userPrompt: query,
      maxTokens,
      temperature: 0.25,
      stop: ['<|im_end|>', '<|endoftext|>']
    });

    const rawText = typeof rawRes === 'string' ? rawRes : (rawRes?.text || rawRes?.output || rawRes?.response || '');
    const cleaned = stripThinkTags(rawText).trim();
    if (!cleaned || /^idk\b/i.test(cleaned)) return null;

    const lines = cleaned
      .split(/\n+/)
      .map(l => l.replace(/^[-*•\d.)]+\s*/, '').trim())
      .filter(Boolean);

    if (!lines.length) return null;

    return {
      headline: lines[0],
      plainEnglish: lines[0],
      bullets: lines.slice(1, 4),
      technicalBullets: [`Generated on-device by ${stored.label} grounded on FactPacket.`],
      tool: 'LeafMind Local Qwen3-0.6B',
      lowConfidence: false,
      needsWebGrounding: false
    };
  } catch (e) {
    return null;
  }
}
