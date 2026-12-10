// LeafPulse v17.0 — Adaptive Hardware Profiler, Dynamic 6 GB (<=50% Avail) RAM Allocator & Qwen3 GGUF Registry
// Zero weights bundled in APK; downloads single-file Qwen3 GGUF tiers on demand.

export const MAX_OPTIONAL_RAM_GB = 6.0;
export const MAX_AVAIL_RAM_RATIO = 0.50;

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

// Optional higher-RAM Qwen3 model specs unlocked when user allocates extra RAM (<= 6 GB & <= 50% available RAM)
export const OPTIONAL_HIGH_RAM_MODELS = {
  qwen3_1_7b_q4: {
    id: 'qwen3_1_7b_q4',
    label: 'Qwen3-1.7B Instruct (Q4_K_M · 1.1 GB)',
    modelRepo: 'unsloth/Qwen3-1.7B-GGUF',
    filename: 'Qwen3-1.7B-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf',
    sizeMb: 1110,
    nCtx: 4096,
    minBudgetGb: 1.75
  },
  qwen3_4b_q4: {
    id: 'qwen3_4b_q4',
    label: 'Qwen3-4B Instruct (Q4_K_M · 2.5 GB)',
    modelRepo: 'unsloth/Qwen3-4B-GGUF',
    filename: 'Qwen3-4B-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf',
    sizeMb: 2497,
    nCtx: 8192,
    minBudgetGb: 3.5
  }
};

/**
 * Computes the safe dynamic RAM allocation for on-device Qwen inference.
 * Works around Android's conservative ActivityManager.availMem (which excludes reclaimable Linux page cache)
 * so 8 GB phones (e.g. Pixel Tensor G4, 7.4 GB usable) unlock ~3.7–4.0 GB (50% of device RAM),
 * while staying strictly hard-capped at <= 6.0 GB on 12–16 GB flagships.
 */
export function computeAdaptiveRamBudget({
  totalRamGb = 6,
  availRamGb = null,
  requestedGb = 0,
  boostEnabled = false
} = {}) {
  const safeTotal = Number.isFinite(Number(totalRamGb)) && Number(totalRamGb) > 0
    ? Number(totalRamGb)
    : 6.0;
  const rawAvail = Number.isFinite(Number(availRamGb)) && Number(availRamGb) > 0
    ? Number(availRamGb)
    : Math.max(1.0, Math.round(safeTotal * 0.55 * 100) / 100);

  // Android caches aggressive background pages; reclaimable memory is at least ~55% of total RAM
  const effectiveAvailGb = Math.round(Math.max(rawAvail, safeTotal * 0.55) * 100) / 100;

  // Hard safety cap: up to 6.0 GB, scaling with 50% of total physical RAM (or 65% of live reclaimable RAM)
  const rawMaxGb = Math.max(safeTotal * MAX_AVAIL_RAM_RATIO, effectiveAvailGb * 0.65);
  const maxAllowedGb = Math.round(
    Math.min(MAX_OPTIONAL_RAM_GB, Math.max(0.5, rawMaxGb)) * 100
  ) / 100;
  const maxAllowedMb = Math.floor(maxAllowedGb * 1024);

  let budgetGb;
  if (boostEnabled) {
    const req = Number(requestedGb) > 0 ? Number(requestedGb) : maxAllowedGb;
    budgetGb = Math.round(Math.min(req, maxAllowedGb) * 100) / 100;
  } else {
    // Fast default profile: up to 2.5 GB or 35% of device RAM (still strictly <= maxAllowedGb)
    const autoGb = Math.min(2.5, Math.max(0.75, safeTotal * 0.35));
    budgetGb = Math.round(Math.min(autoGb, maxAllowedGb) * 100) / 100;
  }
  const budgetMb = Math.max(512, Math.floor(budgetGb * 1024));

  // Scale context window, prefill batch, RAM weight pinning (mlock), and recommended Qwen size with budget
  const nCtx = budgetMb >= 4096 ? 8192 : (budgetMb >= 2048 ? 4096 : (budgetMb >= 1024 ? 3072 : 2048));
  const nBatch = budgetMb >= 3072 ? 1024 : (budgetMb >= 1536 ? 512 : 384);
  const useMlock = budgetMb >= 1024;
  const recommendedModelId = budgetMb >= 3584
    ? 'qwen3_4b_q4'
    : (budgetMb >= 1792 ? 'qwen3_1_7b_q4' : 'qwen3_06b_q4');

  return {
    budgetGb,
    budgetMb,
    maxAllowedGb,
    maxAllowedMb,
    availRamGb: effectiveAvailGb,
    rawAvailRamGb: Math.round(rawAvail * 100) / 100,
    totalRamGb: Math.round(safeTotal * 100) / 100,
    capRatio: MAX_AVAIL_RAM_RATIO,
    maxCeilingGb: MAX_OPTIONAL_RAM_GB,
    boostEnabled: Boolean(boostEnabled),
    nCtx,
    nBatch,
    useMlock,
    recommendedModelId
  };
}

/**
 * Recommends the optimal on-device Qwen3 model for a device profile:
 * - Qwen3-4B (2.5 GB) when RAM Boost unlocks >= 3.5 GB (e.g. 8 GB Pixel on 4 GB Boost, or 12-16 GB flagship)
 * - Qwen3-1.7B (1.1 GB) as PRIMARY default on 6-8 GB+ phones (including Pixel 8 GB Auto mode -> 2.5 GB budget)
 * - Qwen3-0.6B (397 MB) as lightweight fallback for <= 4-5 GB devices
 */
export function getRecommendedVoiceModelId(hwProfile = {}, ramBoostPref = {}) {
  const budget = computeAdaptiveRamBudget({
    totalRamGb: hwProfile?.ramGb ?? 6,
    availRamGb: hwProfile?.availRamGb ?? null,
    requestedGb: ramBoostPref?.targetGb ?? 0,
    boostEnabled: Boolean(ramBoostPref?.enabled)
  });
  return budget.recommendedModelId;
}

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
    .replace(/<\/?think>/gi, '')
    .trim();
}

// BLE & Thermal Priority Guardrails: unload LLM on idle >= 90s (180s with RAM boost), hidden, thermal >= SEVERE, or driving > 8 kph with drawer closed
export function shouldUnloadLocalLlm({ idleSec = 0, hidden = false, thermalStatus = 'NONE', speedKph = 0, drawerOpen = false, boostEnabled = false } = {}) {
  if (hidden) return { unload: true, reason: 'visibility_hidden' };
  const idleLimit = boostEnabled ? 180 : 90;
  if (idleSec >= idleLimit) return { unload: true, reason: `idle_${idleLimit}s` };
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
  const rawAvail = Number.isFinite(p.availRamGb)
    ? p.availRamGb
    : (Number.isFinite(baseHw.availRamGb) ? baseHw.availRamGb : Math.round(ramGb * 0.55 * 100) / 100);
  const availRamGb = Math.round(Math.max(rawAvail, ramGb * 0.55) * 100) / 100;
  const freeDiskMb = Number.isFinite(p.freeDiskGb)
    ? Math.round(p.freeDiskGb * 1024)
    : (Number.isFinite(p.freeDiskMb) ? p.freeDiskMb : (baseHw.freeDiskMb ?? 4096));
  const socStr = `${p.socModel || ''} ${p.socManufacturer || ''} ${p.hardwareModel || ''}`.trim();
  const socClass = p.socClass || (
    /sm8[4-9]|sm87|tensor|dimensity\s*9|snapdragon\s*8/i.test(socStr) || (ramGb >= 10 && (p.bigCoreCount || 0) >= 4)
      ? 'flagship'
      : (ramGb >= 4 ? 'midrange' : 'legacy')
  );
  const maxOptionalRamBudgetGb = Number.isFinite(p.maxOptionalRamBudgetGb)
    ? p.maxOptionalRamBudgetGb
    : Math.round(Math.min(MAX_OPTIONAL_RAM_GB, Math.max(0.5, Math.max(ramGb * MAX_AVAIL_RAM_RATIO, availRamGb * 0.65))) * 100) / 100;

  return {
    ...baseHw,
    ...p,
    hardwareModel: p.socModel || p.hardwareModel || baseHw.hardwareModel || 'Android ARM64',
    ramGb,
    availRamGb,
    maxOptionalRamBudgetGb,
    cpuCores: Number.isFinite(p.cpuCores) ? p.cpuCores : (baseHw.cpuCores || 8),
    freeDiskMb,
    socClass,
    isArm64: p.hasArm64 !== undefined ? Boolean(p.hasArm64) : Boolean(p.isArm64 ?? baseHw.isArm64 ?? true),
    isNative: true
  };
}
