// LeafPulse — Odometer-Based Trip Memory & Low-Energy Sensor Auto-Park Geofence
// Recovers missed driving miles & energy across background freezes/BLE drops using CAR-CAN 0x5C5 odometer anchors,
// and silently drops a smart parked geofence pin when hardware step sensors detect walking away from the Leaf.

import {
  state,
  uiHooks,
  storageSet,
  storageRemove,
  getCurrentModelSpec
} from './state.js';

import {
  findNearestPin,
  saveGeoPin,
  finalizeActiveTrip,
  getAmbientTempF
} from './trip.js';

const ANCHOR_STORAGE_KEY = 'lp_odo_anchor_v1';
const PARK_PIN_STORAGE_KEY = 'lp_auto_park_pin_v1';
const MAX_ANCHOR_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours

let lastAnchorPersistMs = 0;
let lastWalkAwayTriggerMs = 0;
let lastVehicleMoveMs = 0;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function markVehicleMoving(now = Date.now()) {
  lastVehicleMoveMs = now;
}

export function resetTripMemoryTimers() {
  lastAnchorPersistMs = 0;
  lastWalkAwayTriggerMs = 0;
  lastVehicleMoveMs = 0;
}

export function recordOdometerAnchor(opts = {}, force = false) {
  const odoKm = Number(opts.odoKm);
  if (!Number.isFinite(odoKm) || odoKm <= 0) return null;

  const ts = Number.isFinite(opts.ts) ? opts.ts : Date.now();
  if (!force && lastAnchorPersistMs > 0 && ts - lastAnchorPersistMs < 4000) {
    // Still keep in-memory anchor fresh on shorter intervals if odometer incremented
    if (state.odometerAnchor && state.odometerAnchor.odoKm === odoKm) {
      return state.odometerAnchor;
    }
  }

  const anchor = {
    odoKm: Math.round(odoKm * 100) / 100,
    soc: Number.isFinite(Number(opts.soc)) ? Math.round(Number(opts.soc) * 10) / 10 : null,
    remainKwh: Number.isFinite(Number(opts.remainKwh)) ? Math.round(Number(opts.remainKwh) * 1000) / 1000 : null,
    healthCapKwh: Number.isFinite(Number(opts.healthCapKwh)) ? Math.round(Number(opts.healthCapKwh) * 1000) / 1000 : null,
    lat: (opts.lat !== null && opts.lat !== undefined && Number.isFinite(Number(opts.lat))) ? Number(opts.lat) : null,
    lon: (opts.lon !== null && opts.lon !== undefined && Number.isFinite(Number(opts.lon))) ? Number(opts.lon) : null,
    altM: (opts.altM !== null && opts.altM !== undefined && Number.isFinite(Number(opts.altM))) ? Number(opts.altM) : null,
    tempF: Number.isFinite(Number(opts.tempF)) ? Math.round(Number(opts.tempF)) : null,
    vin: opts.vin || null,
    qc: Number.isFinite(Number(opts.qc)) ? Number(opts.qc) : null,
    l1l2: Number.isFinite(Number(opts.l1l2)) ? Number(opts.l1l2) : null,
    ts
  };

  state.odometerAnchor = anchor;
  if (force || ts - lastAnchorPersistMs >= 4000) {
    lastAnchorPersistMs = ts;
    storageSet(ANCHOR_STORAGE_KEY, JSON.stringify(anchor));
  }
  return anchor;
}

export function reconcileOdometerGap(opts = {}) {
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const currentOdoKm = Number(opts.currentOdoKm);
  if (!Number.isFinite(currentOdoKm) || currentOdoKm <= 0) {
    return { reconciled: false, reason: 'no_odometer', gapMiles: 0, gapKwh: 0, chargeDetected: false };
  }

  const spec = getCurrentModelSpec();
  const anchor = state.odometerAnchor;
  const saveFreshAnchor = () => recordOdometerAnchor({
    odoKm: currentOdoKm,
    soc: opts.soc,
    remainKwh: opts.remainKwh,
    healthCapKwh: opts.healthCapKwh,
    lat: opts.lat,
    lon: opts.lon,
    altM: opts.altM,
    tempF: opts.tempF,
    vin: opts.vin,
    qc: opts.qc,
    l1l2: opts.l1l2,
    ts: now
  }, true);

  if (!anchor || !Number.isFinite(anchor.odoKm) || anchor.odoKm <= 0) {
    saveFreshAnchor();
    return { reconciled: false, reason: 'anchor_initialized', gapMiles: 0, gapKwh: 0, chargeDetected: false };
  }

  const ageMs = now - (anchor.ts || 0);
  if (ageMs <= 0 || ageMs > MAX_ANCHOR_AGE_MS) {
    saveFreshAnchor();
    return { reconciled: false, reason: 'stale_anchor', gapMiles: 0, gapKwh: 0, chargeDetected: false };
  }

  if (opts.vin && anchor.vin && opts.vin !== anchor.vin) {
    saveFreshAnchor();
    return { reconciled: false, reason: 'vin_mismatch', gapMiles: 0, gapKwh: 0, chargeDetected: false };
  }

  const deltaKm = currentOdoKm - anchor.odoKm;
  if (deltaKm < 0) {
    saveFreshAnchor();
    return { reconciled: false, reason: 'negative_delta', gapMiles: 0, gapKwh: 0, chargeDetected: false };
  }
  if (deltaKm > 500) {
    saveFreshAnchor();
    return { reconciled: false, reason: 'excessive_delta', gapMiles: 0, gapKwh: 0, chargeDetected: false };
  }

  // Detect mid-gap charge so regenerated energy never corrupts efficiency
  const socNum = Number.isFinite(Number(opts.soc)) ? Number(opts.soc) : null;
  const qcNum = Number.isFinite(Number(opts.qc)) ? Number(opts.qc) : null;
  const l1l2Num = Number.isFinite(Number(opts.l1l2)) ? Number(opts.l1l2) : null;

  const socJump = (socNum !== null && Number.isFinite(anchor.soc)) ? (socNum - anchor.soc) : 0;
  const qcJump = qcNum !== null && Number.isFinite(anchor.qc) && qcNum > anchor.qc;
  const l1l2Jump = l1l2Num !== null && Number.isFinite(anchor.l1l2) && l1l2Num > anchor.l1l2;
  const chargeDetected = socJump > 4 || qcJump || l1l2Jump;

  if (chargeDetected) {
    if (state.activeTrip && state.activeTrip.active && state.activeTrip.miles >= 0.2) {
      finalizeActiveTrip('charging', null, anchor.ts || now);
    }
    saveFreshAnchor();
    return { reconciled: false, reason: 'mid_gap_charge', gapMiles: 0, gapKwh: 0, chargeDetected: true };
  }

  if (deltaKm < 0.05) {
    return { reconciled: false, reason: 'no_distance', gapMiles: 0, gapKwh: 0, chargeDetected: false };
  }

  const odoAnchorDeltaMi = deltaKm * 0.621371;
  const ageHours = Math.max(1 / 3600, ageMs / 3600000);
  const impliedMph = odoAnchorDeltaMi / ageHours;
  if ((ageMs >= 60000 && impliedMph > 125) || impliedMph > 220) {
    saveFreshAnchor();
    return { reconciled: false, reason: 'unrealistic_speed', gapMiles: 0, gapKwh: 0, chargeDetected: false };
  }

  const trip = state.activeTrip && state.activeTrip.active ? state.activeTrip : null;
  let gapMiles = 0;

  if (trip) {
    if (!Number.isFinite(trip.startOdoKm) || trip.startOdoKm <= 0) {
      trip.startOdoKm = anchor.odoKm;
    }
    const totalOdoMi = Math.max(0, (currentOdoKm - trip.startOdoKm) * 0.621371);
    const missingTotalMi = Math.max(0, totalOdoMi - (trip.miles || 0));
    const lastTickAgeSec = trip.lastTickMs ? Math.max(0, (now - trip.lastTickMs) / 1000) : (ageMs / 1000);

    // Ignore sub-1km integer quantization jitter during continuous 1Hz live polling
    if (missingTotalMi >= 0.85 || (lastTickAgeSec >= 12 && missingTotalMi >= 0.25)) {
      gapMiles = missingTotalMi;
    } else if (lastTickAgeSec >= 20 && odoAnchorDeltaMi >= 0.6 && (trip.miles || 0) < odoAnchorDeltaMi) {
      gapMiles = odoAnchorDeltaMi - (trip.miles || 0);
    }
  } else {
    // App was offline/frozen before trip ever started: bootstrap trip from anchor if genuine drive occurred
    const gapSec = ageMs / 1000;
    const remainDrop = (Number.isFinite(anchor.remainKwh) && Number.isFinite(Number(opts.remainKwh)))
      ? (anchor.remainKwh - Number(opts.remainKwh))
      : null;
    const realDriveSignal = deltaKm >= 1.5 || (remainDrop !== null && remainDrop >= 0.08);
    if (gapSec >= 12 && odoAnchorDeltaMi >= 0.25 && realDriveSignal) {
      gapMiles = odoAnchorDeltaMi;
    }
  }

  if (gapMiles < 0.2) {
    return { reconciled: false, reason: 'within_quantization', gapMiles: 0, gapKwh: 0, chargeDetected: false };
  }

  gapMiles = Math.round(gapMiles * 1000) / 1000;

  // Estimate energy consumed over the missed gap
  const curRemainKwh = Number.isFinite(Number(opts.remainKwh)) ? Number(opts.remainKwh) : null;
  const curCapKwh = Number.isFinite(Number(opts.healthCapKwh)) ? Number(opts.healthCapKwh) : (anchor.healthCapKwh || spec.kwhUsable);
  let rawGapKwh = null;

  if (curRemainKwh !== null && Number.isFinite(anchor.remainKwh) && anchor.remainKwh > curRemainKwh) {
    rawGapKwh = anchor.remainKwh - curRemainKwh;
  } else if (socNum !== null && Number.isFinite(anchor.soc) && anchor.soc > socNum && curCapKwh > 0) {
    rawGapKwh = ((anchor.soc - socNum) / 100) * curCapKwh;
  }

  if (rawGapKwh === null || rawGapKwh <= 0.01) {
    const fallbackEff = clamp(state.learnedEff || spec.ecoEff || 3.4, 1.8, 5.5);
    rawGapKwh = gapMiles / fallbackEff;
  }

  // Clamp kWh to physical Nissan Leaf consumption envelope [0.12, 0.68] kWh/mi
  const gapKwh = Math.round(clamp(rawGapKwh, gapMiles * 0.12, gapMiles * 0.68) * 10000) / 10000;

  // Ensure activeTrip exists if bootstrapped from cold reconnect
  let active = state.activeTrip && state.activeTrip.active ? state.activeTrip : null;
  const hasStartCoords = Number.isFinite(anchor.lat) && Number.isFinite(anchor.lon);
  const startNear = hasStartCoords ? findNearestPin(anchor.lat, anchor.lon) : null;
  const startPin = (startNear && startNear.distM <= 250) ? startNear.pin : null;

  if (!active) {
    active = {
      active: true,
      startedAt: anchor.ts || now,
      originPinId: startPin ? startPin.id : null,
      originName: startPin ? startPin.name : 'Recovered Start',
      startSoc: anchor.soc,
      lastSoc: socNum ?? anchor.soc,
      startOdoKm: anchor.odoKm,
      lastOdoKm: currentOdoKm,
      startAltM: anchor.altM,
      smoothAltM: Number.isFinite(Number(opts.altM)) ? Number(opts.altM) : anchor.altM,
      refAltM: Number.isFinite(Number(opts.altM)) ? Number(opts.altM) : anchor.altM,
      lastLat: Number.isFinite(Number(opts.lat)) ? Number(opts.lat) : anchor.lat,
      lastLon: Number.isFinite(Number(opts.lon)) ? Number(opts.lon) : anchor.lon,
      miles: 0,
      reconciledMiles: 0,
      odometerVerified: true,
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
    state.activeTrip = active;
  }

  active.miles = Math.round((active.miles + gapMiles) * 1000) / 1000;
  active.reconciledMiles = Math.round(((active.reconciledMiles || 0) + gapMiles) * 1000) / 1000;
  active.odometerVerified = true;
  active.lastOdoKm = currentOdoKm;
  active.dischargeKwh += gapKwh;
  active.netKwh = Math.max(0.0005, active.dischargeKwh - active.regenKwh);

  const gapSec = Math.max(10, (now - Math.max(anchor.ts || 0, active.lastTickMs || 0)) / 1000);
  active.movingSec += gapSec;
  const gapMph = (gapMiles / gapSec) * 3600;
  if (gapMph < 38) active.cityMiles += gapMiles;
  else if (gapMph <= 55) active.mixedMiles += gapMiles;
  else active.hwyMiles += gapMiles;

  const ambF = Number.isFinite(Number(opts.tempF)) ? Number(opts.tempF) : (anchor.tempF ?? getAmbientTempF(null, now));
  if (Number.isFinite(ambF)) {
    active.tempSumF += ambF;
    active.tempCount += 1;
  }

  const curAltM = Number.isFinite(Number(opts.altM)) ? Number(opts.altM) : null;
  if (curAltM !== null && Number.isFinite(anchor.altM)) {
    const elevFt = (curAltM - anchor.altM) * 3.28084;
    if (elevFt > 5) active.climbFt += elevFt;
    else if (elevFt < -5) active.descentFt += Math.abs(elevFt);
    active.smoothAltM = curAltM;
    active.refAltM = curAltM;
  }

  active.lastTickMs = now;
  active.stoppedSinceMs = null;

  state.tripData = {
    miles: Math.round(active.miles * 1000) / 1000,
    netKwhUsed: Math.round(active.netKwh * 10000) / 10000,
    lastTickMs: now,
    lastSpeedKph: state.canPower ? (state.canPower.speedKph || 0) : 0
  };
  storageSet('lp_active_trip_v10', JSON.stringify(active));
  storageSet('lp_trip_v52', JSON.stringify(state.tripData));

  saveFreshAnchor();
  uiHooks.renderTripIntel();
  uiHooks.logNote(`Odometer continuity recovered +${gapMiles.toFixed(1)} mi (${gapKwh.toFixed(2)} kWh) across background gap.`);

  return {
    reconciled: true,
    reason: 'odometer_gap_recovered',
    gapMiles,
    gapKwh,
    chargeDetected: false
  };
}

export function evaluateWalkAwayPark(opts = {}) {
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const motionClass = opts.motionClass || 'UNKNOWN';
  const recentSteps = Number(opts.recentSteps || 0);
  const isBleConn = Boolean(opts.isBleConnected);
  const speedKph = Number.isFinite(Number(opts.speedKph)) ? Number(opts.speedKph) : 0;
  const activeTrip = opts.activeTrip !== undefined ? opts.activeTrip : state.activeTrip;
  const coords = opts.lastCoords !== undefined ? opts.lastCoords : state.latestCoords;
  const snap = opts.snap !== undefined ? opts.snap : state.latestSnap;

  if (speedKph > 1.5) {
    lastVehicleMoveMs = now;
  }

  const isWalking = recentSteps >= 8 || motionClass === 'WALKING';
  const isVehicleStopped = !isBleConn || speedKph <= 0.8;
  const hasDroveContext = Boolean(
    (activeTrip && activeTrip.active && activeTrip.miles >= 0.15) ||
    (lastVehicleMoveMs > 0 && (now - lastVehicleMoveMs) <= 10 * 60 * 1000)
  );
  const cooldownOk = (now - lastWalkAwayTriggerMs) >= 120000;

  if (!isWalking || !isVehicleStopped || !hasDroveContext || !cooldownOk) {
    return { triggered: false, pin: null, shouldFinalizeTrip: false, reason: null };
  }

  lastWalkAwayTriggerMs = now;

  const lat = coords && coords.lat !== null && coords.lat !== undefined && Number.isFinite(Number(coords.lat))
    ? Number(coords.lat)
    : (activeTrip && Number.isFinite(activeTrip.lastLat) ? activeTrip.lastLat : (state.odometerAnchor?.lat ?? null));
  const lon = coords && coords.lon !== null && coords.lon !== undefined && Number.isFinite(Number(coords.lon))
    ? Number(coords.lon)
    : (activeTrip && Number.isFinite(activeTrip.lastLon) ? activeTrip.lastLon : (state.odometerAnchor?.lon ?? null));
  const altM = coords && coords.alt !== null && coords.alt !== undefined && Number.isFinite(Number(coords.alt))
    ? Number(coords.alt)
    : (activeTrip?.smoothAltM ?? state.odometerAnchor?.altM ?? null);

  const pin = {
    lat,
    lon,
    altM,
    ts: now,
    soc: snap?.soc ?? activeTrip?.lastSoc ?? state.odometerAnchor?.soc ?? null,
    remainKwh: snap?.remainKwh ?? state.odometerAnchor?.remainKwh ?? null,
    odoKm: opts.odoKm ?? state.odometerAnchor?.odoKm ?? null,
    milesDriven: activeTrip && activeTrip.active ? Math.round(activeTrip.miles * 100) / 100 : 0,
    recentSteps,
    source: 'sensor_walk_away'
  };

  state.autoParkPin = pin;
  storageSet(PARK_PIN_STORAGE_KEY, JSON.stringify(pin));

  // If coordinates are within an existing Home/Work/Charger geofence, finalize with that destination pin
  const near = (Number.isFinite(lat) && Number.isFinite(lon)) ? findNearestPin(lat, lon) : null;
  const destPin = (near && near.inside) ? near.pin : null;
  const shouldFinalizeTrip = Boolean(activeTrip && activeTrip.active && activeTrip.miles >= 0.15);

  if (shouldFinalizeTrip && !opts.skipFinalize) {
    const reason = destPin ? 'pin_arrival' : 'walk_away_parked';
    finalizeActiveTrip(reason, destPin, now);
  }

  uiHooks.renderTripIntel();
  uiHooks.logNote(`Smart Park detected (${recentSteps} steps) — dropped parked pin${destPin ? ` at ${destPin.name}` : ''}.`);

  return {
    triggered: true,
    pin,
    destPin,
    shouldFinalizeTrip,
    reason: destPin ? 'pin_arrival' : 'walk_away_parked'
  };
}

export function promoteAutoParkToSavedPin(name = 'Parked Spot') {
  const p = state.autoParkPin;
  if (!p || !Number.isFinite(Number(p.lat)) || !Number.isFinite(Number(p.lon))) return null;
  const saved = saveGeoPin({
    kind: 'custom',
    name,
    lat: p.lat,
    lon: p.lon,
    altM: p.altM
  });
  return saved;
}

export function clearAutoParkPin() {
  state.autoParkPin = null;
  storageRemove(PARK_PIN_STORAGE_KEY);
  uiHooks.renderTripIntel();
}
