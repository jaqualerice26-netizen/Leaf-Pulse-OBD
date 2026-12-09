// LeafPulse v11.0-p2 — Directional Corridor Memory (Home->Work separate from Work->Home)

export function createRouteMemory() {
  return { corridors: {} };
}

export function recordDirectionalCorridor(mem, fromId, toId, { miles, netKwh, netElevFt = 0, regenPct = 18 }, now = Date.now()) {
  if (!fromId || !toId || fromId === toId) return null;
  const key = `${fromId}->${toId}`;
  const prev = mem.corridors[key];
  const count = (prev ? prev.count : 0) + 1;
  const alpha = prev ? Math.max(0.2, Math.min(0.5, 1 / count)) : 1.0;
  const blend = (a, b) => (a === undefined ? b : a * (1 - alpha) + b * alpha);

  mem.corridors[key] = {
    key,
    fromId,
    toId,
    count,
    avgMiles: Math.round(blend(prev?.avgMiles, miles) * 100) / 100,
    avgKwh: Math.round(blend(prev?.avgKwh, netKwh) * 1000) / 1000,
    avgNetElevFt: Math.round(blend(prev?.avgNetElevFt, netElevFt)),
    avgRegenPct: Math.round(blend(prev?.avgRegenPct, regenPct)),
    lastMs: now
  };
  return mem.corridors[key];
}

export function getDirectionalCorridor(mem, fromId, toId) {
  if (!fromId || !toId) return null;
  return mem.corridors[`${fromId}->${toId}`] || null;
}
