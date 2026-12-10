// LeafPulse v16.0 — Adaptive Hardware Profiler & Direct Qwen3-0.6B GGUF Registry (No Zip)
// Zero weights bundled in APK; downloads single-file Qwen3-0.6B Q4_K_M GGUF (~397 MB) on demand.

export const LLM_TIERS = {
  0: {
    tier: 0,
    id: 'leafmind_core',
    label: 'Tier 0 · LeafMind Core (Instant Offline)',
    modelRepo: null,
    filename: null,
    url: null,
    sizeMb: 0,
    nCtx: 0,
    minRamGb: 0
  },
  1: {
    tier: 1,
    id: 'qwen3_06b',
    label: 'Tier 1 · Qwen3-0.6B Instruct (Q4_K_M · 397 MB)',
    modelRepo: 'unsloth/Qwen3-0.6B-GGUF',
    filename: 'Qwen3-0.6B-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_K_M.gguf',
    sizeMb: 397,
    nCtx: 2048,
    minRamGb: 4.0
  },
  2: {
    tier: 2,
    id: 'leafmind_v1',
    label: 'Tier 2 · Custom Fine-Tuned LeafMind v1 (Q4_K_M · 410 MB)',
    modelRepo: 'jaqualerice26-netizen/Leaf-Pulse-OBD',
    filename: 'leafmind-v1-q4_k_m.gguf',
    url: 'https://github.com/jaqualerice26-netizen/Leaf-Pulse-OBD/releases/download/leafmind-v1/leafmind-v1-q4_k_m.gguf',
    sizeMb: 410,
    nCtx: 2048,
    minRamGb: 4.0
  }
};

export function resolveHardwareTier({ ramGb = 4, socClass = 'midrange', freeDiskMb = 4096, isNative = true, isArm64 = true, manualTier = null } = {}) {
  if (!isNative || !isArm64) {
    return { autoTier: 0, effectiveTier: 0, spec: LLM_TIERS[0], reason: 'web_or_non_arm64' };
  }

  let autoTier = ramGb >= 4.0 ? 1 : 0;
  let target = (manualTier !== null && manualTier !== undefined)
    ? Math.min(2, Math.max(0, Number(manualTier)))
    : autoTier;

  while (target > 0 && freeDiskMb < LLM_TIERS[target].sizeMb * 1.5) {
    target--;
  }

  return {
    autoTier,
    effectiveTier: target,
    spec: LLM_TIERS[target],
    reason: target < autoTier ? 'low_disk_stepdown' : 'matched'
  };
}

// Qwen3 hygiene: strip <think>...</think> blocks from stream output
export function stripThinkTags(text = '') {
  return String(text || '')
    .replace(/^[\s\S]*?<\/think>\s*/i, '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
}

// BLE & Thermal Priority Guardrails: unload LLM on idle >= 90s, hidden, thermal >= SEVERE, or driving > 8 kph with drawer closed
export function shouldUnloadLocalLlm({ idleSec = 0, hidden = false, thermalStatus = 'NONE', speedKph = 0, drawerOpen = false } = {}) {
  if (hidden) return { unload: true, reason: 'visibility_hidden' };
  if (idleSec >= 90) return { unload: true, reason: 'idle_90s' };
  if (thermalStatus === 'SEVERE' || thermalStatus === 'CRITICAL' || thermalStatus === 'EMERGENCY') {
    return { unload: true, reason: 'thermal_severe' };
  }
  if (speedKph > 8 && !drawerOpen) return { unload: true, reason: 'driving_ble_priority' };
  return { unload: false, reason: 'ok' };
}

export function normalizeNativeHardwareProfile(p = {}, baseHw = {}) {
  const ramGb = Number.isFinite(p.totalRamGb)
    ? p.totalRamGb
    : (Number.isFinite(p.ramGb) ? p.ramGb : (baseHw.ramGb ?? 4));
  const freeDiskMb = Number.isFinite(p.freeDiskGb)
    ? Math.round(p.freeDiskGb * 1024)
    : (Number.isFinite(p.freeDiskMb) ? p.freeDiskMb : (baseHw.freeDiskMb ?? 4096));
  const socStr = `${p.socModel || ''} ${p.socManufacturer || ''} ${p.hardwareModel || ''}`.trim();
  const socClass = p.socClass || (
    /sm8[4-9]|sm87|tensor|dimensity\s*9|snapdragon\s*8/i.test(socStr) || (ramGb >= 10 && (p.bigCoreCount || 0) >= 4)
      ? 'flagship'
      : (ramGb >= 4 ? 'midrange' : 'legacy')
  );
  return {
    ...baseHw,
    ...p,
    hardwareModel: p.socModel || p.hardwareModel || baseHw.hardwareModel || 'Android ARM64',
    ramGb,
    freeDiskMb,
    socClass,
    isArm64: p.hasArm64 !== undefined ? Boolean(p.hasArm64) : Boolean(p.isArm64 ?? baseHw.isArm64 ?? true),
    isNative: true
  };
}
