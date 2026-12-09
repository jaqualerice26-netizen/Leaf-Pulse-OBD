// LeafPulse v11.0-p3 — Bounded Compartment Vault (Native filesDir/leafmind/ + Web fallback)
// Enforces hard per-compartment byte caps: backlog (2 MB), reflections (2 MB), state (5 MB), history (15 MB).

export const COMPARTMENT_CAPS = {
  backlog: 2 * 1024 * 1024,
  reflections: 2 * 1024 * 1024,
  state: 5 * 1024 * 1024,
  history: 15 * 1024 * 1024
};

export function createBoundedVault() {
  return {
    compartments: {
      backlog: [],
      reflections: [],
      state: [],
      history: []
    },
    bytes: { backlog: 0, reflections: 0, state: 0, history: 0 }
  };
}

function approxBytes(obj) {
  return JSON.stringify(obj).length * 2;
}

export function vaultPut(vault, comp, key, payload, valueScore = 1.0) {
  if (!COMPARTMENT_CAPS[comp]) throw new Error(`Unknown vault compartment: ${comp}`);
  const list = vault.compartments[comp];
  const sz = approxBytes(payload);
  const cap = COMPARTMENT_CAPS[comp];
  if (sz > cap) return false;

  const existingIdx = list.findIndex(e => e.key === key);
  if (existingIdx >= 0) {
    vault.bytes[comp] -= list[existingIdx].bytes;
    list.splice(existingIdx, 1);
  }

  // Value-per-byte eviction until new record fits cleanly under hard cap
  while (vault.bytes[comp] + sz > cap && list.length > 0) {
    let worstIdx = 0;
    let worstDensity = Infinity;
    for (let i = 0; i < list.length; i++) {
      const d = list[i].valueScore / Math.max(1, list[i].bytes);
      if (d < worstDensity) { worstDensity = d; worstIdx = i; }
    }
    vault.bytes[comp] -= list[worstIdx].bytes;
    list.splice(worstIdx, 1);
  }

  list.push({ key, payload, bytes: sz, valueScore, ts: Date.now() });
  vault.bytes[comp] += sz;
  return true;
}

export function vaultGet(vault, comp, key) {
  const list = vault.compartments[comp] || [];
  const hit = list.find(e => e.key === key);
  return hit ? hit.payload : null;
}
