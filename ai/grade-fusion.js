// LeafPulse v11.0-p2 — Offline Barometer + IMU + 0x284 Grade Fusion
// Hypsometric relative altitude with cabin-pressure door/HVAC spike gate + complementary IMU pitch filter.

export function createGradeFusionState() {
  return {
    refPressureHpa: null,
    lastPressureHpa: null,
    lastTs: 0,
    relElevFt: 0,
    gradePct: 0,
    climbFtPerMi: 0,
    roadRoughnessRms: 0,
    source: 'none',
    pitchZeroRad: 0,
    climbAccumFt: 0,
    distAccumMi: 0
  };
}

export function pressureToRelAltFt(pHpa, refHpa) {
  if (!Number.isFinite(pHpa) || !Number.isFinite(refHpa) || pHpa <= 200 || refHpa <= 200) return 0;
  // Standard hypsometric formula in feet
  const altM = 44330.0 * (1.0 - Math.pow(pHpa / refHpa, 0.19029495));
  return altM * 3.28084;
}

export function updateGradeFusion(st, sensor = {}, speedKph = 0, gpsAltM = null, now = Date.now()) {
  const dtSec = st.lastTs > 0 ? Math.max(0.05, Math.min(10.0, (now - st.lastTs) / 1000)) : 0.5;
  const speedMps = Math.max(0, (Number(speedKph) || 0) / 3.6);
  const dDistM = speedMps * dtSec;
  const dDistMi = dDistM / 1609.344;

  const hasBaro = Number.isFinite(sensor.pressureHpa) && sensor.pressureHpa > 300;
  const hasImu = Number.isFinite(sensor.gravY) && Number.isFinite(sensor.gravZ);

  let imuGradePct = null;
  if (hasImu) {
    const pitchRad = Math.atan2(sensor.gravY, Math.max(0.1, Math.abs(sensor.gravZ))) - st.pitchZeroRad;
    if (speedKph < 1.5) {
      // Slow auto-zero when parked on level or consistent stop
      st.pitchZeroRad = st.pitchZeroRad * 0.995 + Math.atan2(sensor.gravY, Math.max(0.1, Math.abs(sensor.gravZ))) * 0.005;
    }
    imuGradePct = Math.max(-25, Math.min(25, Math.tan(pitchRad) * 100));
  }

  if (Number.isFinite(sensor.rmsVerticalG)) {
    st.roadRoughnessRms = Math.round((st.roadRoughnessRms * 0.8 + sensor.rmsVerticalG * 0.2) * 1000) / 1000;
  }

  if (hasBaro) {
    if (st.refPressureHpa === null) {
      st.refPressureHpa = sensor.pressureHpa;
      st.lastPressureHpa = sensor.pressureHpa;
    }
    const dP = sensor.pressureHpa - st.lastPressureHpa;
    const dPdt = Math.abs(dP) / dtSec;

    // Cabin-pressure door-slam / HVAC spike gate: reject |dP/dt| > 0.12 hPa/s at low speed or when IMU pitch disagrees
    const rawBaroAltFt = pressureToRelAltFt(sensor.pressureHpa, st.refPressureHpa);
    const baroDeltaFt = rawBaroAltFt - st.relElevFt;
    const baroGradePct = dDistM >= 2.0 ? Math.max(-25, Math.min(25, (baroDeltaFt / 3.28084 / dDistM) * 100)) : 0;
    const imuDisagrees = imuGradePct !== null && Math.abs(baroGradePct - imuGradePct) > 6.0;
    const isDoorSpike = (dPdt > 0.12 && (speedKph < 25 || imuDisagrees)) || Math.abs(dP) > 0.25;

    if (!isDoorSpike) {
      st.relElevFt = st.relElevFt * 0.75 + rawBaroAltFt * 0.25;
      st.lastPressureHpa = sensor.pressureHpa;
      if (imuGradePct !== null) {
        st.gradePct = baroGradePct * 0.35 + imuGradePct * 0.65;
      } else {
        st.gradePct = baroGradePct;
      }
      if (baroDeltaFt > 0.3) st.climbAccumFt += baroDeltaFt;
      st.distAccumMi += dDistMi;
    } else if (imuGradePct !== null) {
      // Door spike rejected: hold elevation and trust IMU pitch
      st.gradePct = st.gradePct * 0.7 + imuGradePct * 0.3;
    }
    st.source = 'baro_imu';
  } else if (Number.isFinite(gpsAltM)) {
    const gpsFt = gpsAltM * 3.28084;
    const dFt = st.lastTs > 0 ? (gpsFt - st.relElevFt) : 0;
    st.relElevFt = st.lastTs > 0 ? (st.relElevFt * 0.75 + gpsFt * 0.25) : gpsFt;
    if (dDistM >= 5.0) {
      st.gradePct = Math.max(-25, Math.min(25, (dFt / 3.28084 / dDistM) * 100));
    }
    if (dFt > 2.0) st.climbAccumFt += dFt;
    st.distAccumMi += dDistMi;
    st.source = 'gps';
  } else {
    st.source = 'none';
  }

  st.climbFtPerMi = st.distAccumMi >= 0.1 ? Math.round(st.climbAccumFt / st.distAccumMi) : 0;
  st.gradePct = Math.round(st.gradePct * 10) / 10;
  st.lastTs = now;

  return {
    relElevFt: Math.round(st.relElevFt * 10) / 10,
    gradePct: st.gradePct,
    climbFtPerMi: st.climbFtPerMi,
    roadRoughnessRms: st.roadRoughnessRms,
    source: st.source
  };
}
