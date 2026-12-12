// LeafPulse v11.0-p2 — System 1 Continuous 1 Hz Predictive Core Orchestrator (< 1.5 ms/tick)
// Strictly inference-only during Wake (zero daytime MLP weight updates).

import { createGradeFusionState, updateGradeFusion } from './grade-fusion.js';
import { createTemporalState, updateTemporalAndEcm } from './temporal-encoder.js';
import { createCfcState, stepCfcLiquid } from './cfc-liquid.js';
import { createPhysicsMlpWeights, predictPhysicsGuidedWhPerMi } from './physics-net.js';
import { createSagHorizonState, evaluateSagHorizon } from './sag-horizon-net.js';
import { createConformalState, predictArrivalBandAndCvar } from './conformal-risk.js';
import { createElectrochemState, tickElectrochemLab } from './electrochem-lab.js';
import { createHdcMemory, queryHdcAnalogues } from './hdc-memory.js';
import { createShadowState } from './shadow-engine.js';
import { createRouteMemory } from './route-memory.js';

export function createSystem1State() {
  return {
    grade: createGradeFusionState(),
    temporal: createTemporalState(),
    cfc: createCfcState(),
    mlpWeights: createPhysicsMlpWeights(),
    sag: createSagHorizonState(),
    conformal: createConformalState(),
    electrochem: createElectrochemState(),
    hdc: createHdcMemory(400),
    shadow: createShadowState(),
    routes: createRouteMemory(),
    latent: new Float32Array(64),
    _cfcIn: new Float32Array(8),
    _mlpIn: new Float32Array(14),
    lastOutput: null
  };
}

export function tickSystem1(s1, snap, sensor = {}, now = Date.now()) {
  const speedKph = Number(snap.speedKph) || 0;
  const speedMph = speedKph * 0.621371;
  const volts = Number(snap.volts) || 360;
  const amps = Number(snap.amps) || 0;
  const soc = Number(snap.soc) || 50;
  const avgF = Number.isFinite(snap.avgF) ? snap.avgF : 65;
  const hvacKw = (((snap.heaterW || 0) + (snap.acW || 0)) / 1000.0);

  const gradeOut = updateGradeFusion(s1.grade, sensor, speedKph, snap.gpsAltM ?? null, now);
  const ecmOut = updateTemporalAndEcm(s1.temporal, {
    volts, amps, speedKph, avgF, relElevFt: gradeOut.relElevFt, spread: snap.spread || 15
  }, now);

  const cfcFeatures = s1._cfcIn || (s1._cfcIn = new Float32Array(8));
  cfcFeatures[0] = speedMph / 75;
  cfcFeatures[1] = amps / 150;
  cfcFeatures[2] = gradeOut.gradePct / 12;
  cfcFeatures[3] = (avgF - 65) / 45;
  cfcFeatures[4] = hvacKw / 5;
  cfcFeatures[5] = (snap.spread || 15) / 100;
  cfcFeatures[6] = (ecmOut.r0Mohm - 85) / 85;
  cfcFeatures[7] = (soc - 50) / 50;
  const h16 = stepCfcLiquid(s1.cfc, cfcFeatures, ecmOut.dtSec);

  // Pack unified 64-float VehicleLatentState
  const lat = s1.latent;
  for (let i = 0; i < 16; i++) lat[i] = h16[i];
  lat[16] = speedMph / 75;
  lat[17] = gradeOut.gradePct / 15;
  lat[18] = (avgF - 65) / 45;
  lat[19] = ecmOut.r0Mohm / 200;
  lat[20] = ecmOut.vOcvEst / 420;
  lat[21] = soc / 100;
  lat[22] = hvacKw / 5;
  lat[23] = (snap.spread || 0) / 150;

  // Head 1: Physics-Guided Residual Micro-MLP (inference only when speedKph > 3)
  let physOut = null;
  if (speedKph > 3) {
    const f14 = s1._mlpIn || (s1._mlpIn = new Float32Array(14));
    f14[0] = speedMph / 75;
    f14[1] = gradeOut.gradePct / 12;
    f14[2] = (avgF - 65) / 45;
    f14[3] = hvacKw / 5;
    f14[4] = soc / 100;
    f14[5] = ecmOut.r0Mohm / 200;
    f14[6] = h16[0];
    f14[7] = h16[1];
    f14[8] = h16[4];
    f14[9] = h16[5];
    f14[10] = h16[10];
    f14[11] = h16[11];
    f14[12] = gradeOut.roadRoughnessRms;
    f14[13] = ecmOut.elevRateFtPerMin / 100;
    physOut = predictPhysicsGuidedWhPerMi(s1.mlpWeights, {
      speedMph, gradePct: gradeOut.gradePct, hvacKw, tempF: avgF
    }, f14);
  }

  // Head 2: Dynamic Sag Horizon
  const sagOut = evaluateSagHorizon(s1.sag, {
    cells: snap.cells || [],
    volts,
    amps,
    r0Mohm: ecmOut.r0Mohm,
    vPolTotal: ecmOut.vPolTotal,
    specMaxKw: snap.specMaxKw || 160,
    sohPct: snap.soh ?? null
  });

  // Head 4: Passive AC dQ/dV Electrochemistry Lab
  const icPeak = tickElectrochemLab(s1.electrochem, {
    amps, avgCellMv: snap.vAvg || (volts * 1000 / 96), isCharging: Boolean(snap.isCharging)
  }, now);

  // Head 5: HDC Episodic Novelty & Analogues (only when episodes exist)
  const hdcOut = s1.hdc.episodes.length > 0
    ? queryHdcAnalogues(s1.hdc, { tempF: avgF, speedMph, gradePct: gradeOut.gradePct, soc, spread: snap.spread || 15 }, 3)
    : { novelty: 0, analogues: [] };

  // Head 3: Conformal Arrival Band & CVaR Tail
  const confOut = predictArrivalBandAndCvar(s1.conformal, soc, snap.estTripSocPct || 15, hdcOut.novelty * 0.25);

  const out = {
    grade: gradeOut,
    ecm: ecmOut,
    physics: physOut,
    sag: sagOut,
    conformal: confOut,
    electrochem: icPeak,
    hdc: hdcOut
  };
  s1.lastOutput = out;
  return out;
}
