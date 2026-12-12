// LeafPulse v10.0 — Adaptive Trip, Weather, Terrain & Geo-Pin Range Intelligence
// Learns your exact Nissan Leaf across temperature bands, city/hwy speed mix, regen %, and hill grade,
// with Home / Work / Charger / Custom Geo-Pins so trips finish cleanly without red-light false stops.

import {
  state,
  uiHooks,
  storageSet,
  storageRemove,
  getCurrentModelSpec,
  getOdoKm
} from './state.js';

import {
  recordOdometerAnchor,
  reconcileOdometerGap,
  markVehicleMoving
} from './trip-memory.js';

export const ROAD_WINDING_FACTOR = 1.24;

export const TEMP_BANDS = [
  { key: 'freezing', label: '<35°F',  name: 'Freezing', mult: 0.76 },
  { key: 'cold',     label: '35–52°', name: 'Cold',     mult: 0.88 },
  { key: 'mild',     label: '53–77°', name: 'Mild',     mult: 1.00 },
  { key: 'warm',     label: '78–92°', name: 'Warm',     mult: 0.96 },
  { key: 'hot',      label: '>92°F',  name: 'Hot',      mult: 0.89 }
];

const TEMP_MULT_MAP = {
  freezing: 0.76,
  cold: 0.88,
  mild: 1.00,
  warm: 0.96,
  hot: 0.89
};

let weatherFetchInFlight = false;
let lastTripPersistMs = 0;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function ewma(prev, next, alpha) {
  if (prev === null || prev === undefined || Number.isNaN(prev)) return next;
  return prev * (1 - alpha) + next * alpha;
}

export function haversineMiles(lat1, lon1, lat2, lon2) {
  const R = 3958.7613;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  return haversineMiles(lat1, lon1, lat2, lon2) * 1609.344;
}

export function parseLiveCoords(coords = state.latestCoords) {
  if (!coords) return null;
  const lat = parseFloat(coords.lat);
  const lon = parseFloat(coords.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const altM = (coords.alt !== null && coords.alt !== undefined && Number.isFinite(Number(coords.alt)))
    ? Number(coords.alt)
    : null;
  const speedMps = (coords.speed !== null && coords.speed !== undefined && Number.isFinite(Number(coords.speed)) && Number(coords.speed) >= 0)
    ? Number(coords.speed)
    : null;
  const ts = coords.ts || Date.now();
  return { lat, lon, altM, speedMps, ts };
}

export function getVehicleProfileKey() {
  return state.vehicleVin || (state.detectedSpec && state.detectedSpec.id) || 'default';
}

export function getVehicleTripProfile() {
  if (!state.tripIntelStore || typeof state.tripIntelStore !== 'object') {
    state.tripIntelStore = { profiles: {}, history: [] };
  }
  if (!state.tripIntelStore.profiles || typeof state.tripIntelStore.profiles !== 'object') {
    state.tripIntelStore.profiles = {};
  }
  if (!Array.isArray(state.tripIntelStore.history)) {
    state.tripIntelStore.history = [];
  }

  const key = getVehicleProfileKey();
  const spec = getCurrentModelSpec();
  if (!state.tripIntelStore.profiles[key]) {
    state.tripIntelStore.profiles[key] = {
      learnedMiles: 0,
      learnedKwh: 0,
      overallEff: spec.ecoEff,
      tempBuckets: {
        freezing: { eff: null, miles: 0 },
        cold:     { eff: null, miles: 0 },
        mild:     { eff: null, miles: 0 },
        warm:     { eff: null, miles: 0 },
        hot:      { eff: null, miles: 0 }
      },
      speedBuckets: {
        city:  { eff: null, miles: 0 },
        mixed: { eff: null, miles: 0 },
        hwy:   { eff: null, miles: 0 }
      },
      regenPctEwma: 18,
      climbFtPerMiEwma: 0,
      corridors: {}
    };
  }
  const prof = state.tripIntelStore.profiles[key];
  // Backfill any nested buckets in case an older partial snapshot existed
  if (!prof.tempBuckets) {
    prof.tempBuckets = {
      freezing: { eff: null, miles: 0 }, cold: { eff: null, miles: 0 },
      mild: { eff: null, miles: 0 }, warm: { eff: null, miles: 0 }, hot: { eff: null, miles: 0 }
    };
  }
  if (!prof.speedBuckets) {
    prof.speedBuckets = { city: { eff: null, miles: 0 }, mixed: { eff: null, miles: 0 }, hwy: { eff: null, miles: 0 } };
  }
  if (!prof.corridors) prof.corridors = {};
  return prof;
}

export function getAmbientTempInfo(avgPackF = null, now = Date.now()) {
  if (state.canPower && state.canPower.outTempF !== null && state.canPower.outTempF !== undefined) {
    return { tempF: state.canPower.outTempF, source: 'can_54c' };
  }
  if (
    state.localWeather &&
    state.localWeather.tempF !== null &&
    state.localWeather.tempF !== undefined &&
    (now - (state.localWeather.fetchedAt || 0)) <= 45 * 60 * 1000
  ) {
    return { tempF: state.localWeather.tempF, source: 'open_meteo' };
  }
  if (avgPackF !== null && avgPackF !== undefined && !Number.isNaN(avgPackF)) {
    return { tempF: avgPackF, source: 'pack_temp' };
  }
  return { tempF: 64, source: 'default' };
}

export function getAmbientTempF(avgPackF = null, now = Date.now()) {
  return getAmbientTempInfo(avgPackF, now).tempF;
}

export function classifyTempBucket(tempF) {
  const t = Number.isFinite(tempF) ? tempF : 64;
  const band = t < 35 ? TEMP_BANDS[0]
    : (t <= 52 ? TEMP_BANDS[1]
    : (t <= 77 ? TEMP_BANDS[2]
    : (t <= 92 ? TEMP_BANDS[3] : TEMP_BANDS[4])));
  return {
    id: band.key,
    key: band.key,
    name: band.name,
    label: `${band.name} (${band.label})`,
    mult: band.mult
  };
}

export function maybeRefreshLocalWeather(fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') return null;
  if (weatherFetchInFlight) return null;
  const coords = parseLiveCoords(state.latestCoords);
  if (!coords) return null;
  if (state.canPower && state.canPower.outTempF !== null && state.canPower.outTempF !== undefined) return null;

  const now = Date.now();
  const stale = now - (state.localWeather.fetchedAt || 0) > 20 * 60 * 1000;
  const movedFar = (
    state.localWeather.lat !== null &&
    state.localWeather.lon !== null &&
    haversineMiles(state.localWeather.lat, state.localWeather.lon, coords.lat, coords.lon) >= 8
  );
  if (!stale && !movedFar) return null;

  weatherFetchInFlight = true;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(coords.lat.toFixed(4))}&longitude=${encodeURIComponent(coords.lon.toFixed(4))}&current=temperature_2m,wind_speed_10m&temperature_unit=fahrenheit&wind_speed_unit=mph`;

  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ac ? setTimeout(() => { try { ac.abort(); } catch (e) {} }, 3500) : null;

  return Promise.resolve()
    .then(() => fetchImpl(url, ac ? { signal: ac.signal } : undefined))
    .then((res) => (res && res.ok ? res.json() : null))
    .then((data) => {
      if (data && data.current && Number.isFinite(data.current.temperature_2m)) {
        state.localWeather = {
          tempF: Math.round(data.current.temperature_2m),
          windMph: Number.isFinite(data.current.wind_speed_10m) ? Math.round(data.current.wind_speed_10m) : null,
          fetchedAt: Date.now(),
          lat: coords.lat,
          lon: coords.lon
        };
        uiHooks.renderTripIntel();
      }
    })
    .catch(() => {})
    .finally(() => {
      if (timer) clearTimeout(timer);
      weatherFetchInFlight = false;
    });
}

// --- Saved Geo-Location Pins (Home, Work, Charger, Custom) ---
export function findNearestPin(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Array.isArray(state.geoPins) || !state.geoPins.length) {
    return null;
  }
  let best = null;
  for (const pin of state.geoPins) {
    if (!Number.isFinite(pin.lat) || !Number.isFinite(pin.lon)) continue;
    const distM = haversineMeters(lat, lon, pin.lat, pin.lon);
    if (!best || distM < best.distM) {
      best = { pin, distM, inside: distM <= (pin.radiusM || 130) };
    }
  }
  return best;
}

export function saveGeoPin({ id, name, kind = 'custom', lat, lon, altM = null, radiusM = 130 }) {
  const numLat = Number(lat);
  const numLon = Number(lon);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLon)) return null;

  const cleanKind = ['home', 'work', 'charger', 'custom'].includes(kind) ? kind : 'custom';
  const defaultName = cleanKind === 'home' ? 'Home' : (cleanKind === 'work' ? 'Work' : (cleanKind === 'charger' ? 'Charger' : 'Saved Spot'));
  const pinId = (cleanKind === 'home' || cleanKind === 'work')
    ? cleanKind
    : (id || `pin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);

  const pins = Array.isArray(state.geoPins) ? state.geoPins.slice() : [];
  const existingIdx = pins.findIndex(p => p.id === pinId);
  const prevVisits = existingIdx >= 0 ? (pins[existingIdx].visits || 0) : 0;

  const newPin = {
    id: pinId,
    name: String(name || defaultName).trim().slice(0, 24) || defaultName,
    kind: cleanKind,
    lat: Math.round(numLat * 1e6) / 1e6,
    lon: Math.round(numLon * 1e6) / 1e6,
    altM: (altM !== null && altM !== undefined && Number.isFinite(Number(altM))) ? Math.round(Number(altM) * 10) / 10 : null,
    radiusM: Math.max(60, Math.min(400, Number(radiusM) || 130)),
    visits: prevVisits,
    lastVisitMs: existingIdx >= 0 ? pins[existingIdx].lastVisitMs || null : null
  };

  if (existingIdx >= 0) {
    pins[existingIdx] = newPin;
  } else {
    // Keep Home + Work plus up to 6 custom/charger pins (max 8 total)
    const customs = pins.filter(p => p.id !== 'home' && p.id !== 'work');
    if (cleanKind !== 'home' && cleanKind !== 'work' && customs.length >= 6) {
      const oldest = customs[0];
      const rmIdx = pins.findIndex(p => p.id === oldest.id);
      if (rmIdx >= 0) pins.splice(rmIdx, 1);
    }
    pins.push(newPin);
  }

  state.geoPins = pins;
  storageSet('lp_geo_pins_v10', JSON.stringify(state.geoPins));
  if (state.latestSnap) {
    computeSmartRange(state.latestSnap, state.latestSnap.remainKwh, state.latestSnap.healthCapKwh, state.latestSnap.avgF);
  }
  uiHooks.renderTripIntel();
  return newPin;
}

export function deleteGeoPin(id) {
  state.geoPins = (Array.isArray(state.geoPins) ? state.geoPins : []).filter(p => p.id !== id);
  storageSet('lp_geo_pins_v10', JSON.stringify(state.geoPins));
  if (state.latestSnap) {
    computeSmartRange(state.latestSnap, state.latestSnap.remainKwh, state.latestSnap.healthCapKwh, state.latestSnap.avgF);
  }
  uiHooks.renderTripIntel();
}

function persistTripStore() {
  storageSet('lp_trip_intel_v10', JSON.stringify(state.tripIntelStore));
}

export function persistActiveTrip(force = false, now = Date.now()) {
  if (!force && now - lastTripPersistMs < 4000) return;
  lastTripPersistMs = now;
  if (state.activeTrip && state.activeTrip.active) {
    storageSet('lp_active_trip_v10', JSON.stringify(state.activeTrip));
  } else {
    storageRemove('lp_active_trip_v10');
  }
  storageSet('lp_trip_v52', JSON.stringify(state.tripData));
}

export function clearActiveTripOnly(now = Date.now()) {
  state.activeTrip = null;
  state.tripData = { miles: 0, netKwhUsed: 0, lastTickMs: now, lastSpeedKph: 0 };
  storageRemove('lp_active_trip_v10');
  storageSet('lp_trip_v52', JSON.stringify(state.tripData));
}

export function finalizeActiveTrip(reason = 'manual', destPin = null, now = Date.now()) {
  const trip = state.activeTrip;
  if (!trip || !trip.active) return null;

  if (trip.miles < 0.15 || trip.netKwh <= 0.005) {
    clearActiveTripOnly(now);
    uiHooks.renderTripIntel();
    return null;
  }

  const profile = getVehicleTripProfile();
  const tripEff = Math.round(clamp(trip.miles / trip.netKwh, 1.4, 6.8) * 100) / 100;
  const regenPct = trip.dischargeKwh > 0.01
    ? Math.round(clamp((trip.regenKwh / trip.dischargeKwh) * 100, 0, 70))
    : 0;

  const avgTempF = trip.tempCount > 0 ? Math.round(trip.tempSumF / trip.tempCount) : Math.round(getAmbientTempF(null, now));
  const tempInfo = classifyTempBucket(avgTempF);
  const netElevFt = Math.round(trip.climbFt - trip.descentFt);
  const climbPerMi = trip.miles > 0.2 ? trip.climbFt / trip.miles : 0;

  const alpha = clamp(trip.miles / 12, 0.08, 0.35);
  profile.overallEff = Math.round(ewma(profile.overallEff, tripEff, alpha) * 100) / 100;
  profile.learnedMiles = Math.round((profile.learnedMiles + trip.miles) * 100) / 100;
  profile.learnedKwh = Math.round((profile.learnedKwh + trip.netKwh) * 1000) / 1000;
  profile.regenPctEwma = Math.round(ewma(profile.regenPctEwma, regenPct, alpha));
  profile.climbFtPerMiEwma = Math.round(ewma(profile.climbFtPerMiEwma, climbPerMi, alpha));

  const tb = profile.tempBuckets[tempInfo.key] || { eff: null, miles: 0 };
  tb.eff = Math.round(ewma(tb.eff, tripEff, alpha) * 100) / 100;
  tb.miles = Math.round((tb.miles + trip.miles) * 10) / 10;
  profile.tempBuckets[tempInfo.key] = tb;

  // Dominant speed regime for this drive
  let domSpeed = 'mixed';
  if (trip.hwyMiles >= trip.cityMiles && trip.hwyMiles >= trip.mixedMiles && trip.hwyMiles > 0) domSpeed = 'hwy';
  else if (trip.cityMiles >= trip.mixedMiles && trip.cityMiles >= trip.hwyMiles && trip.cityMiles > 0) domSpeed = 'city';
  const sb = profile.speedBuckets[domSpeed] || { eff: null, miles: 0 };
  sb.eff = Math.round(ewma(sb.eff, tripEff, alpha) * 100) / 100;
  sb.miles = Math.round((sb.miles + trip.miles) * 10) / 10;
  profile.speedBuckets[domSpeed] = sb;

  // Geo-Pin visit tracking & learned corridor (e.g. "home->work")
  let corridorKey = null;
  if (destPin) {
    const pinObj = (state.geoPins || []).find(p => p.id === destPin.id);
    if (pinObj) {
      pinObj.visits = (pinObj.visits || 0) + 1;
      pinObj.lastVisitMs = now;
      storageSet('lp_geo_pins_v10', JSON.stringify(state.geoPins));
    }
    if (trip.originPinId && trip.originPinId !== destPin.id) {
      const cKey = `${trip.originPinId}->${destPin.id}`;
      corridorKey = cKey;
      const prevC = profile.corridors[cKey];
      const nextCount = (prevC ? (prevC.count || prevC.samples || 0) : 0) + 1;
      const cAlpha = prevC ? clamp(1 / nextCount, 0.2, 0.5) : 1.0;
      profile.corridors[cKey] = {
        fromId: trip.originPinId,
        toId: destPin.id,
        fromName: trip.originName || trip.originPinId,
        toName: destPin.name,
        count: nextCount,
        samples: nextCount,
        avgMiles: Math.round(ewma(prevC ? prevC.avgMiles : null, trip.miles, cAlpha) * 100) / 100,
        avgKwh: Math.round(ewma(prevC ? prevC.avgKwh : null, trip.netKwh, cAlpha) * 1000) / 1000,
        avgEff: Math.round(ewma(prevC ? prevC.avgEff : null, tripEff, cAlpha) * 100) / 100,
        avgNetElevFt: Math.round(ewma(prevC ? prevC.avgNetElevFt : null, netElevFt, cAlpha)),
        lastMs: now
      };
    }
  }

  const entry = {
    id: `tr_${now}`,
    startedAt: trip.startedAt,
    endedAt: now,
    reason,
    corridorKey,
    originPinId: trip.originPinId,
    originName: trip.originName || 'Drive Start',
    destPinId: destPin ? destPin.id : null,
    destName: destPin ? destPin.name : (reason === 'charging' ? 'Charger Stop' : 'Parked'),
    miles: Math.round(trip.miles * 100) / 100,
    netKwh: Math.round(trip.netKwh * 100) / 100,
    regenKwh: Math.round(trip.regenKwh * 100) / 100,
    regenPct,
    eff: tripEff,
    whPerMi: Math.round(1000 / tripEff),
    avgTempF,
    avgMph: trip.movingSec > 5 ? Math.round((trip.miles / (trip.movingSec / 3600)) * 10) / 10 : null,
    tempKey: tempInfo.key,
    speedRegime: domSpeed,
    climbFt: Math.round(trip.climbFt),
    descentFt: Math.round(trip.descentFt),
    netElevFt,
    reconciledMiles: Math.round((trip.reconciledMiles || 0) * 100) / 100,
    odometerVerified: Boolean(trip.odometerVerified || trip.reconciledMiles > 0)
  };

  state.tripIntelStore.history.unshift(entry);
  if (state.tripIntelStore.history.length > 25) state.tripIntelStore.history.length = 25;
  persistTripStore();

  state.learnedEff = profile.overallEff;
  storageSet('lp_learned_eff', String(state.learnedEff));

  clearActiveTripOnly(now);
  uiHooks.onTripCompleted(entry);
  uiHooks.renderTripIntel();
  return entry;
}

// --- Live Physics Integration & Intelligent Trip Boundary Detection ---
export function tickAdaptiveTrip(stats, remainKwh = null, avgPackF = null, now = Date.now()) {
  if (!stats) return { active: false, completedTrip: null };
  let completedTrip = null;

  const coords = parseLiveCoords(state.latestCoords);
  const currentOdoKm = getOdoKm();
  const ambFNow = getAmbientTempF(avgPackF, now);
  const healthCapNow = state.latestSnap?.healthCapKwh ?? null;

  // Recover missed miles from hardware 0x5C5 odometer before checking 15-min timeout
  if (currentOdoKm && (!state.vehiclePower || state.vehiclePower.mode !== 'CHARGING')) {
    reconcileOdometerGap({
      currentOdoKm,
      soc: stats.soc,
      remainKwh,
      healthCapKwh: healthCapNow,
      lat: coords ? coords.lat : null,
      lon: coords ? coords.lon : null,
      altM: coords ? coords.altM : null,
      tempF: ambFNow,
      vin: state.vehicleVin,
      qc: state.vehicleStats ? state.vehicleStats.qc : null,
      l1l2: state.vehicleStats ? state.vehicleStats.l1l2 : null,
      now
    });
  }

  // Stale active trip recovery (>15 min gap with no odometer growth)
  if (state.activeTrip && state.activeTrip.active && state.activeTrip.lastTickMs && (now - state.activeTrip.lastTickMs >= 15 * 60 * 1000)) {
    if (state.activeTrip.miles >= 0.25) {
      completedTrip = finalizeActiveTrip('parked_timeout', null, state.activeTrip.lastTickMs);
    } else {
      clearActiveTripOnly(now);
    }
  }

  // Charging session ends an open driving trip cleanly
  if (state.vehiclePower && state.vehiclePower.mode === 'CHARGING') {
    if (state.activeTrip && state.activeTrip.active) {
      if (state.activeTrip.miles >= 0.2) completedTrip = finalizeActiveTrip('charging', null, now) || completedTrip;
      else clearActiveTripOnly(now);
    }
    if (currentOdoKm) {
      recordOdometerAnchor({
        odoKm: currentOdoKm,
        soc: stats.soc,
        remainKwh,
        healthCapKwh: healthCapNow,
        lat: coords ? coords.lat : null,
        lon: coords ? coords.lon : null,
        altM: coords ? coords.altM : null,
        tempF: ambFNow,
        vin: state.vehicleVin,
        qc: state.vehicleStats ? state.vehicleStats.qc : null,
        l1l2: state.vehicleStats ? state.vehicleStats.l1l2 : null,
        ts: now
      });
    }
    return { active: false, completedTrip };
  }

  const hasCanSpeed = state.canPower && state.canPower.lastSpeedMs > 0 && (now - state.canPower.lastSpeedMs) <= 5000;

  let dtSec = 0;
  if (state.activeTrip && state.activeTrip.lastTickMs && now > state.activeTrip.lastTickMs) {
    dtSec = Math.min(10, (now - state.activeTrip.lastTickMs) / 1000);
  } else if (state.tripData && state.tripData.lastTickMs && now > state.tripData.lastTickMs) {
    dtSec = Math.min(10, (now - state.tripData.lastTickMs) / 1000);
  }

  let speedMph = 0;
  let dMiles = 0;

  if (hasCanSpeed) {
    speedMph = state.canPower.speedKph * 0.621371;
    if (speedMph > 0.9 && dtSec > 0) dMiles = (speedMph / 3600) * dtSec;
  } else if (coords && state.vehiclePower && state.vehiclePower.mode === 'READY') {
    // EV-CAN-only adapter (pins 12/13, no 0x284): derive speed/distance from GPS
    if (coords.speedMps !== null) {
      speedMph = coords.speedMps * 2.23694;
    }
    if (state.activeTrip && state.activeTrip.active && state.activeTrip.lastLat !== null && state.activeTrip.lastLon !== null && dtSec > 0) {
      const gpsDelta = haversineMiles(state.activeTrip.lastLat, state.activeTrip.lastLon, coords.lat, coords.lon);
      const impliedMph = (gpsDelta / dtSec) * 3600;
      if (gpsDelta > 0.0005 && impliedMph <= 115) {
        dMiles = gpsDelta;
        if (speedMph <= 0.5) speedMph = impliedMph;
      }
    } else if (speedMph > 1.0 && dtSec > 0) {
      dMiles = (speedMph / 3600) * dtSec;
    }
  }

  const isMoving = speedMph > 1.0 || dMiles > 0.0005;
  if (isMoving) markVehicleMoving(now);
  const nearest = coords ? findNearestPin(coords.lat, coords.lon) : null;

  // Auto-start when car rolls
  if (isMoving && (!state.activeTrip || !state.activeTrip.active)) {
    const startPin = (nearest && nearest.distM <= 220) ? nearest.pin : null;
    state.activeTrip = {
      active: true,
      startedAt: now,
      originPinId: startPin ? startPin.id : null,
      originName: startPin ? startPin.name : 'Current Start',
      startSoc: stats.soc,
      lastSoc: stats.soc,
      startOdoKm: currentOdoKm,
      lastOdoKm: currentOdoKm,
      startAltM: coords ? coords.altM : null,
      smoothAltM: coords ? coords.altM : null,
      refAltM: coords ? coords.altM : null,
      lastLat: coords ? coords.lat : null,
      lastLon: coords ? coords.lon : null,
      miles: 0,
      reconciledMiles: 0,
      odometerVerified: Boolean(currentOdoKm),
      dischargeKwh: 0,
      regenKwh: 0,
      netKwh: 0,
      hvacKwh: 0,
      cityMiles: 0,
      mixedMiles: 0,
      hwyMiles: 0,
      climbFt: 0,
      descentFt: 0,
      peakKw: 0,
      tempSumF: 0,
      tempCount: 0,
      movingSec: 0,
      stoppedSinceMs: null,
      lastTickMs: now
    };
    state.tripData.lastTickMs = now;
  }

  const trip = state.activeTrip;
  if (trip && trip.active) {
    if (currentOdoKm && (!trip.startOdoKm || trip.startOdoKm <= 0)) {
      trip.startOdoKm = currentOdoKm;
      trip.odometerVerified = true;
    }
    if (currentOdoKm) trip.lastOdoKm = currentOdoKm;

    const stepDt = (trip.lastTickMs && now > trip.lastTickMs) ? Math.min(10, (now - trip.lastTickMs) / 1000) : 0;
    const stoppedForEnergyMs = trip.stoppedSinceMs ? (now - trip.stoppedSinceMs) : 0;
    const isReadyStop = state.vehiclePower && state.vehiclePower.mode === 'READY' && stoppedForEnergyMs < 5 * 60 * 1000;

    if (stepDt > 0 && (isMoving || isReadyStop)) {
      const signedKw = (stats.volts * stats.amps) / 1000.0;
      const hvacKw = (((state.canPower && state.canPower.heaterW) || 0) + ((state.canPower && state.canPower.acW) || 0)) / 1000.0;

      if (signedKw >= 0) {
        trip.dischargeKwh += (signedKw / 3600) * stepDt;
      } else if (isMoving && signedKw < 0) {
        trip.regenKwh += (Math.abs(signedKw) / 3600) * stepDt;
      }
      trip.hvacKwh += (hvacKw / 3600) * stepDt;
      trip.netKwh = Math.max(0.0005, trip.dischargeKwh - trip.regenKwh);
      if (signedKw > trip.peakKw) trip.peakKw = signedKw;
    }

    if (isMoving) {
      if (dMiles > 0) {
        trip.miles += dMiles;
        if (speedMph < 38) trip.cityMiles += dMiles;
        else if (speedMph <= 55) trip.mixedMiles += dMiles;
        else trip.hwyMiles += dMiles;
      }
      trip.movingSec += stepDt;
      trip.stoppedSinceMs = null;

      if (Number.isFinite(ambFNow)) {
        trip.tempSumF += ambFNow;
        trip.tempCount += 1;
      }

      if (coords) {
        trip.lastLat = coords.lat;
        trip.lastLon = coords.lon;
        if (coords.altM !== null) {
          trip.smoothAltM = trip.smoothAltM === null ? coords.altM : (0.75 * trip.smoothAltM + 0.25 * coords.altM);
          if (trip.refAltM === null || trip.refAltM === undefined) {
            trip.refAltM = trip.smoothAltM;
          } else if (Math.abs(trip.smoothAltM - trip.refAltM) >= 2.5) {
            const deltaFt = (trip.smoothAltM - trip.refAltM) * 3.28084;
            if (deltaFt > 0) trip.climbFt += deltaFt;
            else trip.descentFt += Math.abs(deltaFt);
            trip.refAltM = trip.smoothAltM;
          }
        }
      }
    } else if (!trip.stoppedSinceMs) {
      trip.stoppedSinceMs = now;
    }

    trip.lastSoc = stats.soc;
    trip.lastTickMs = now;

    // Keep legacy tripData aligned
    state.tripData = {
      miles: Math.round(trip.miles * 1000) / 1000,
      netKwhUsed: Math.round(trip.netKwh * 10000) / 10000,
      lastTickMs: now,
      lastSpeedKph: state.canPower ? state.canPower.speedKph : 0
    };
    persistActiveTrip(false, now);

    if (currentOdoKm) {
      recordOdometerAnchor({
        odoKm: currentOdoKm,
        soc: stats.soc,
        remainKwh,
        healthCapKwh: healthCapNow,
        lat: coords ? coords.lat : trip.lastLat,
        lon: coords ? coords.lon : trip.lastLon,
        altM: coords ? coords.altM : trip.smoothAltM,
        tempF: ambFNow,
        vin: state.vehicleVin,
        qc: state.vehicleStats ? state.vehicleStats.qc : null,
        l1l2: state.vehicleStats ? state.vehicleStats.l1l2 : null,
        ts: now
      });
    }

    // False-stop-immune Trip Completion Rules
    const stoppedDurMs = (!isMoving && trip.stoppedSinceMs) ? (now - trip.stoppedSinceMs) : 0;
    const isNotReady = !state.vehiclePower || state.vehiclePower.mode !== 'READY';

    // Trigger A: Arrived inside a saved Geo-Pin (Home / Work / Charger / Custom)
    if (
      nearest &&
      nearest.inside &&
      trip.miles >= 0.25 &&
      (nearest.pin.id !== trip.originPinId || trip.miles >= 0.8) &&
      (stoppedDurMs >= 20000 || isNotReady)
    ) {
      const completedTrip = finalizeActiveTrip('pin_arrival', nearest.pin, now);
      return { active: false, completedTrip };
    }

    // Trigger B: Extended park away from saved pins (IGN OFF >= 3 min or idle >= 12 min)
    if (trip.miles >= 0.25 && ((isNotReady && stoppedDurMs >= 180000) || stoppedDurMs >= 12 * 60 * 1000)) {
      const completedTrip = finalizeActiveTrip('parked', nearest && nearest.inside ? nearest.pin : null, now);
      return { active: false, completedTrip };
    }
  } else {
    state.tripData.lastTickMs = now;
    if (currentOdoKm) {
      recordOdometerAnchor({
        odoKm: currentOdoKm,
        soc: stats.soc,
        remainKwh,
        healthCapKwh: healthCapNow,
        lat: coords ? coords.lat : null,
        lon: coords ? coords.lon : null,
        altM: coords ? coords.altM : null,
        tempF: ambFNow,
        vin: state.vehicleVin,
        qc: state.vehicleStats ? state.vehicleStats.qc : null,
        l1l2: state.vehicleStats ? state.vehicleStats.l1l2 : null,
        ts: now
      });
    }
  }
  return { active: Boolean(state.activeTrip && state.activeTrip.active), completedTrip: null };
}

// --- Adaptive Local Range & Geo-Pin Arrival Forecast ---
export function computeSmartRange(stats, remainKwh = null, healthCapKwh = null, avgPackF = null, now = Date.now()) {
  const spec = (stats && stats.spec) ? stats.spec : getCurrentModelSpec();
  const profile = getVehicleTripProfile();
  const ambInfo = getAmbientTempInfo(avgPackF, now);
  const tempBand = classifyTempBucket(ambInfo.tempF);
  const mult = TEMP_MULT_MAP[tempBand.key] || 1.0;

  // Learned confidence weight ramps smoothly toward personal model over ~10–40 miles
  const confWeight = profile.learnedMiles / (profile.learnedMiles + 10);
  const bucket = profile.tempBuckets && profile.tempBuckets[tempBand.key];
  const personalRate = (bucket && bucket.miles >= 1.5 && bucket.eff)
    ? bucket.eff
    : (profile.overallEff || spec.ecoEff) * mult;

  const factoryAdjusted = spec.ecoEff * mult;
  let predicted = factoryAdjusted * (1 - confWeight) + personalRate * confWeight;

  // Live rolling trip blend (captures today's traffic, wind, cargo, or roof load)
  const trip = state.activeTrip;
  if (trip && trip.active && trip.miles >= 0.35 && trip.netKwh > 0.02) {
    const liveTripEff = clamp(trip.miles / trip.netKwh, 1.4, 6.5);
    predicted = predicted * 0.68 + liveTripEff * 0.32;
  }

  // Live HVAC penalty when stopped/creeping with heater or A/C drawing heavy power
  const hvacW = ((state.canPower && state.canPower.heaterW) || 0) + ((state.canPower && state.canPower.acW) || 0);
  if (hvacW >= 900) {
    const penalty = clamp(((hvacW - 800) / 3000) * 0.35, 0.12, 0.45);
    predicted -= penalty;
  }

  predicted = Math.round(clamp(predicted, 1.4, 6.2) * 100) / 100;
  const whPerMi = Math.round(1000 / predicted);
  const confidencePct = Math.min(97, Math.round(confWeight * 100));

  let drivableMiles = null;
  let fullMiles = null;
  if (remainKwh !== null && remainKwh !== undefined) {
    drivableMiles = Math.round(Math.max(0, remainKwh - spec.reserveKwh) * predicted * 10) / 10;
  }
  if (healthCapKwh !== null && healthCapKwh !== undefined) {
    fullMiles = Math.round(Math.max(0, healthCapKwh - spec.reserveKwh) * predicted);
  }

  const coords = parseLiveCoords(state.latestCoords);
  const nearest = coords ? findNearestPin(coords.lat, coords.lon) : null;
  const currentPin = (nearest && nearest.inside) ? nearest.pin : null;
  const curAltM = coords ? coords.altM : null;

  // Forecast energy & Arrival SOC % to every pinned place (Home, Work, Charger, Custom)
  const pinForecasts = (Array.isArray(state.geoPins) ? state.geoPins : []).map((pin) => {
    const isHere = Boolean(currentPin && currentPin.id === pin.id);
    const straightMi = coords ? haversineMiles(coords.lat, coords.lon, pin.lat, pin.lon) : null;
    const corridorKey = currentPin && !isHere ? `${currentPin.id}->${pin.id}` : null;
    const corridor = corridorKey && profile.corridors ? profile.corridors[corridorKey] : null;

    let roadMiles = straightMi !== null ? Math.round(straightMi * ROAD_WINDING_FACTOR * 10) / 10 : null;
    let estKwh = roadMiles !== null ? roadMiles / predicted : null;
    let elevDeltaFt = (curAltM !== null && pin.altM !== null && pin.altM !== undefined)
      ? Math.round((pin.altM - curAltM) * 3.28084)
      : null;

    if (corridor && corridor.count >= 1) {
      roadMiles = Math.round(corridor.avgMiles * 10) / 10;
      // Scale historical route kWh slightly if today's temperature differs from mild baseline
      estKwh = corridor.avgKwh * (1 / Math.max(0.7, mult));
      if (corridor.avgNetElevFt !== undefined) elevDeltaFt = corridor.avgNetElevFt;
    } else if (estKwh !== null && elevDeltaFt !== null) {
      // Elevation physics: ~0.45 kWh per 100 ft climb, ~0.28 kWh regen credit per 100 ft descent
      estKwh = Math.max(0.05, estKwh + (elevDeltaFt >= 0 ? (elevDeltaFt / 100) * 0.45 : (elevDeltaFt / 100) * 0.28));
    }

    let arrivalSocPct = null;
    let status = isHere ? 'here' : 'unknown';
    const curSoc = stats ? stats.soc : (state.latestSnap ? state.latestSnap.soc : null);

    if (isHere) {
      arrivalSocPct = curSoc !== null ? Math.round(curSoc) : null;
    } else if (estKwh !== null && remainKwh !== null && healthCapKwh && healthCapKwh > 0 && curSoc !== null) {
      const pctUsed = (estKwh / healthCapKwh) * 100;
      arrivalSocPct = Math.round(clamp(curSoc - pctUsed, -20, 100));
      if (arrivalSocPct >= 22) status = 'comfortable';
      else if (arrivalSocPct >= 6) status = 'tight';
      else status = 'unreachable';
    }

    return {
      pin,
      isHere,
      usedCorridor: Boolean(corridor),
      roadMiles,
      estKwh: estKwh !== null ? Math.round(estKwh * 100) / 100 : null,
      elevDeltaFt,
      arrivalSocPct,
      status
    };
  });

  // Condition labels
  const windPart = state.localWeather && state.localWeather.windMph >= 12 ? ` · ${state.localWeather.windMph}mph wind` : '';
  const weatherTag = `${Math.round(ambInfo.tempF)}°F ${tempBand.name}${windPart}`;

  const sb = profile.speedBuckets || {};
  const styleParts = [];
  if (sb.hwy && sb.hwy.miles > sb.city?.miles) styleParts.push('Hwy');
  else if (sb.city && sb.city.miles > 1) styleParts.push('City');
  else styleParts.push('Bal');
  styleParts.push(`${profile.regenPctEwma || 18}% Reg`);
  const styleTag = styleParts.join(' · ');

  let terrainTag = 'Flat Route';
  if (trip && trip.active && (trip.climbFt >= 30 || trip.descentFt >= 30)) {
    terrainTag = `+${Math.round(trip.climbFt)} / -${Math.round(trip.descentFt)} ft`;
  } else if (profile.climbFtPerMiEwma >= 25) {
    terrainTag = `Hilly (~${profile.climbFtPerMiEwma} ft/mi)`;
  }

  if (profile.learnedMiles > 0 || (trip && trip.active && trip.miles >= 0.35)) {
    state.learnedEff = predicted;
  }
  const smart = {
    predictedEff: predicted,
    whPerMi,
    confidencePct,
    learnedMiles: profile.learnedMiles,
    miles: drivableMiles,
    drivableMiles,
    fullMiles,
    tempF: Math.round(ambInfo.tempF),
    tempBand: tempBand.key,
    tempSource: ambInfo.source,
    weatherTag,
    styleTag,
    terrainTag,
    currentPin,
    pinForecasts,
    profile
  };
  state.smartRange = smart;
  return smart;
}
