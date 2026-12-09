// LeafPulse v8.1 — A Better Route Planner (ABRP) Live Telemetry Bridge
// Sends URL-encoded api_key + token + tlm (no custom Authorization headers -> zero CORS preflight),
// routes through CapacitorHttp on native iOS/Android, and uses exponential backoff on network errors.

import {
  PACK_SPECS,
  state,
  uiHooks,
  storageSet,
  getCurrentModelSpec,
  getOdoKm
} from './state.js';

export const ABRP_ENDPOINT = 'https://api.iternio.com/1/tlm/send';
export const ABRP_BASE_INTERVAL_MS = 6000;
export const ABRP_MAX_BACKOFF_MS = 120000;

let inFlight = false;

export function setAbrpConfig(enabled, token, apiKey) {
  state.abrp.enabled = Boolean(enabled);
  if (token !== undefined) {
    state.abrp.token = String(token || '').trim();
    storageSet('lp_abrp_token', state.abrp.token);
  }
  if (apiKey !== undefined) {
    state.abrp.apiKey = String(apiKey || '').trim();
    storageSet('lp_abrp_api_key', state.abrp.apiKey);
  }
  storageSet('lp_abrp_enabled', state.abrp.enabled ? '1' : '0');
  state.abrp.backoffMs = ABRP_BASE_INTERVAL_MS;
  state.abrp.nextAllowedMs = 0;
  state.abrp.lastError = null;
  if (!state.abrp.enabled) {
    state.abrp.status = 'Off';
  } else if (!state.abrp.apiKey || !state.abrp.token) {
    state.abrp.status = 'Key + Token Req.';
  } else {
    state.abrp.status = 'Armed (6s)';
  }
  uiHooks.renderAbrpStatus();
}

export function buildAbrpPayload(d, nowMs = Date.now()) {
  const spec = (d.spec && PACK_SPECS[d.spec.id]) ? PACK_SPECS[d.spec.id] : getCurrentModelSpec();
  const vp = d.vehiclePower || state.vehiclePower;
  const isCharging = vp.mode === 'CHARGING' ? 1 : 0;
  const isDcfc = (isCharging && d.kw >= 10) ? 1 : 0;
  const hasFreshSpeed = state.canPower.lastSpeedMs > 0 && (nowMs - state.canPower.lastSpeedMs) <= 5000;
  const speedKph = hasFreshSpeed ? Math.round(state.canPower.speedKph * 10) / 10 : 0;

  // Nissan 0x11A shifter high nibble: 0x0 or 0x1 = Park; fallback to stopped & not READY
  const isParked = (state.canPower.shifter11A !== null && state.canPower.shifter11A !== undefined)
    ? ((state.canPower.shifter11A === 0 || state.canPower.shifter11A === 1) ? 1 : 0)
    : ((speedKph <= 1.5 && vp.mode !== 'READY') ? 1 : 0);

  // ABRP convention: positive power = discharging (driving), negative power = charging/regen
  const signedPowerKw = Math.round(((d.volts * d.amps) / 1000.0) * 100) / 100;

  const tlm = {
    utc: Math.floor(nowMs / 1000),
    soc: d.soc,
    power: signedPowerKw,
    speed: speedKph,
    is_charging: isCharging,
    is_dcfc: isDcfc,
    is_parked: isParked,
    voltage: d.volts,
    current: d.amps,
    car_model: spec.abrpModel || 'nissan:leaf:11:24:other'
  };

  if (d.soh !== null && d.soh !== undefined) tlm.soh = d.soh;
  if (d.avgF !== null && d.avgF !== undefined) {
    tlm.batt_temp = Math.round(((d.avgF - 32) * 5 / 9) * 10) / 10;
  }
  if (state.canPower.outTempF !== null && state.canPower.outTempF !== undefined) {
    tlm.ext_temp = Math.round(((state.canPower.outTempF - 32) * 5 / 9) * 10) / 10;
  }
  const odoKm = getOdoKm();
  if (odoKm !== null) tlm.odometer = odoKm;

  if (state.latestCoords) {
    const lat = parseFloat(state.latestCoords.lat);
    const lon = parseFloat(state.latestCoords.lon);
    if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
      tlm.lat = lat;
      tlm.lon = lon;
    }
    if (state.latestCoords.alt !== null && state.latestCoords.alt !== undefined && !Number.isNaN(state.latestCoords.alt)) {
      tlm.elevation = Math.round(state.latestCoords.alt);
    }
  }

  return tlm;
}

export function buildAbrpRequestBody(tlm) {
  return `api_key=${encodeURIComponent(state.abrp.apiKey)}&token=${encodeURIComponent(state.abrp.token)}&tlm=${encodeURIComponent(JSON.stringify(tlm))}`;
}

function getCapacitorHttp() {
  if (
    typeof window !== 'undefined' &&
    window.Capacitor &&
    typeof window.Capacitor.isNativePlatform === 'function' &&
    window.Capacitor.isNativePlatform() &&
    window.Capacitor.Plugins &&
    window.Capacitor.Plugins.CapacitorHttp
  ) {
    return window.Capacitor.Plugins.CapacitorHttp;
  }
  return null;
}

export function maybePushAbrpTelemetry(d, fetchImpl = (typeof fetch === 'function' ? fetch : null)) {
  if (!state.abrp.enabled || !state.abrp.token || !state.abrp.apiKey || !d || inFlight) return null;
  const now = Date.now();
  if (now < state.abrp.nextAllowedMs) return null;

  const capHttp = getCapacitorHttp();
  if (!capHttp && !fetchImpl) return null;

  inFlight = true;
  const tlm = buildAbrpPayload(d, now);
  const body = buildAbrpRequestBody(tlm);

  const ac = (!capHttp && typeof AbortController !== 'undefined') ? new AbortController() : null;
  const timer = ac ? setTimeout(() => { try { ac.abort(); } catch (e) {} }, 5000) : null;

  // Use native CapacitorHttp when running inside Android/iOS Capacitor shell to bypass CORS;
  // in browser PWA mode, send simple URL-encoded POST without custom Authorization headers.
  const reqPromise = capHttp
    ? capHttp.post({
        url: ABRP_ENDPOINT,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        data: body,
        connectTimeout: 5000,
        readTimeout: 5000
      }).then((res) => ({ ok: res && res.status >= 200 && res.status < 300, status: res ? res.status : 0 }))
    : fetchImpl(ABRP_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: ac ? ac.signal : undefined
      });

  return reqPromise
    .then(async (res) => {
      if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : 'ERR'}`);
      state.abrp.sentCount++;
      state.abrp.lastSentMs = Date.now();
      state.abrp.backoffMs = ABRP_BASE_INTERVAL_MS;
      state.abrp.nextAllowedMs = state.abrp.lastSentMs + ABRP_BASE_INTERVAL_MS;
      state.abrp.lastError = null;
      state.abrp.status = `Live (#${state.abrp.sentCount})`;
      uiHooks.renderAbrpStatus();
      return { ok: true, tlm, body };
    })
    .catch((err) => {
      state.abrp.lastError = err ? err.message : 'Network error';
      state.abrp.backoffMs = Math.min(ABRP_MAX_BACKOFF_MS, state.abrp.backoffMs * 2);
      state.abrp.nextAllowedMs = Date.now() + state.abrp.backoffMs;
      const waitSec = Math.round(state.abrp.backoffMs / 1000);
      state.abrp.status = `Retry ${waitSec}s`;
      uiHooks.renderAbrpStatus();
      return { ok: false, error: state.abrp.lastError };
    })
    .finally(() => {
      if (timer) clearTimeout(timer);
      inFlight = false;
    });
}
