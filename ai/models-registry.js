// LeafPulse v11.0-p4 — Adaptive 5-Tier Hardware Profiler & Local LLM Registry
// Metadata only in APK (zero LLM weights bundled); strict BLE/thermal/driving unload guardrails.

export const LLM_TIERS = {
  0: { tier: 0, id: 'leafmind_core', label: 'Tier 0 · LeafMind Core (Instant)', modelRepo: null, sizeMb: 0, nCtx: 0, minRamGb: 0 },
  1: { tier: 1, id: 'qwen35_08b', label: 'Tier 1 · Compact (Qwen3.5-0.8B Q4)', modelRepo: 'unsloth/Qwen3.5-0.8B-GGUF', sizeMb: 550, nCtx: 2048, minRamGb: 5.5 },
  2: { tier: 2, id: 'qwen35_2b', label: 'Tier 2 · Balanced (Qwen3.5-2B Q4)', modelRepo: 'unsloth/Qwen3.5-2B-GGUF', sizeMb: 1280, nCtx: 2048, minRamGb: 7.5 },
  3: { tier: 3, id: 'qwen35_4b', label: 'Tier 3 · Pro (Qwen3.5-4B Q4)', modelRepo: 'unsloth/Qwen3.5-4B-GGUF', sizeMb: 2700, nCtx: 3072, minRamGb: 11.0 },
  4: { tier: 4, id: 'qwen35_9b', label: 'Tier 4 · Ultra (Qwen3.5-9B Q4, Manual)', modelRepo: 'unsloth/Qwen3.5-9B-GGUF', sizeMb: 5600, nCtx: 3072, minRamGb: 15.0 }
};

export function resolveHardwareTier({ ramGb = 4, socClass = 'legacy', freeDiskMb = 4096, isNative = true, isArm64 = true, manualTier = null } = {}) {
  if (!isNative || !isArm64) return { autoTier: 0, effectiveTier: 0, spec: LLM_TIERS[0], reason: 'web_or_non_arm64' };

  let ramTier = 0;
  if (ramGb >= 15.0) ramTier = 4;
  else if (ramGb >= 11.0) ramTier = 3;
  else if (ramGb >= 7.5) ramTier = 2;
  else if (ramGb >= 5.5) ramTier = 1;

  const socMap = { legacy: 0, midrange: 1, upper_mid: 2, flagship: 3, ultra: 4 };
  const socTier = socMap[socClass] ?? 0;

  // Auto-cap at Tier 3 (Tier 4 is manual opt-in only)
  let autoTier = Math.min(ramTier, socTier, 3);
  let target = (manualTier !== null && manualTier !== undefined) ? Math.min(4, Math.max(0, Number(manualTier))) : autoTier;

  // Step down automatically if free disk < 1.8x model size
  while (target > 0 && freeDiskMb < LLM_TIERS[target].sizeMb * 1.8) {
    target--;
  }
  return {
    autoTier,
    effectiveTier: target,
    spec: LLM_TIERS[target],
    reason: target < autoTier ? 'low_disk_stepdown' : 'matched'
  };
}

// Qwen3.5 hygiene: strip <think>...</think> blocks from stream output
export function stripThinkTags(text = '') {
  return String(text || '').replace(/^[\s\S]*?<\/think>\s*/i, '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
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
      : (ramGb >= 6 || (p.bigCoreCount || 0) >= 2 ? 'mid' : 'legacy')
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
