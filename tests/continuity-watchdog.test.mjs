import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateMod = await import(path.join(root, 'js/state.js'));
const wdMod = await import(path.join(root, 'js/ble-watchdog.js'));
const tripMod = await import(path.join(root, 'js/trip.js'));
const memMod = await import(path.join(root, 'js/trip-memory.js'));

const { state } = stateMod;
const {
  STRIKE_BURST_DURATION_MS,
  CRUISE_WATCH_DURATION_MS,
  computeWatchdogSchedule,
  createBleWatchdog
} = wdMod;
const {
  saveGeoPin,
  deleteGeoPin,
  finalizeActiveTrip
} = tripMod;
const {
  markVehicleMoving,
  resetTripMemoryTimers,
  recordOdometerAnchor,
  reconcileOdometerGap,
  evaluateWalkAwayPark,
  promoteAutoParkToSavedPin,
  clearAutoParkPin
} = memMod;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resetTestState() {
  resetTripMemoryTimers();
  state.bleDevice = null;
  state.txChar = null;
  state.nativeConn = null;
  state.bleMode = 'auto';
  state.reconnectMode = 'aggressive';
  state.userManuallyDisconnected = false;
  state.odometerAnchor = null;
  state.autoParkPin = null;
  state.activeTrip = null;
  state.latestCoords = null;
  state.latestSnap = null;
  state.geoPins = [];
  if (state.tripIntelStore && Array.isArray(state.tripIntelStore.history)) {
    state.tripIntelStore.history = [];
  }
  state.tripData = { miles: 0, netKwhUsed: 0, lastTickMs: 0, lastSpeedKph: 0 };
}

console.log('1. Testing BLE Watchdog Phased Timing Schedule...');
{
  const burstAgg = computeWatchdogSchedule({ elapsedMs: 5000, mode: 'aggressive' });
  assert.equal(burstAgg.phase, 'STRIKE_BURST');
  assert.equal(burstAgg.intervalMs, 1050);
  assert.equal(burstAgg.connectTimeoutMs, 4500);
  assert.equal(burstAgg.shouldPrimeScan, true);

  const burstStd = computeWatchdogSchedule({ elapsedMs: 5000, mode: 'standard' });
  assert.equal(burstStd.phase, 'STRIKE_BURST');
  assert.equal(burstStd.intervalMs, 2500);
  assert.equal(burstStd.shouldPrimeScan, false);

  const cruise = computeWatchdogSchedule({ elapsedMs: STRIKE_BURST_DURATION_MS + 1000, mode: 'aggressive' });
  assert.equal(cruise.phase, 'CRUISE_WATCH');
  assert.equal(cruise.intervalMs, 3500);
  assert.equal(cruise.shouldPrimeScan, true);

  const sentry = computeWatchdogSchedule({ elapsedMs: CRUISE_WATCH_DURATION_MS + 1000, mode: 'aggressive' });
  assert.equal(sentry.phase, 'PASSIVE_SENTRY');
  assert.equal(sentry.intervalMs, 11000);
  assert.equal(sentry.shouldPrimeScan, false);
}

console.log('2. Testing Strike-Force Watchdog Loop, Scan Priming & Single-Flight Guard...');
{
  resetTestState();
  let connected = false;
  let primeCalls = 0;
  let connectCalls = 0;
  let concurrentPeak = 0;
  let activeConnects = 0;
  const statuses = [];

  const wd = createBleWatchdog({
    isConnected: () => connected,
    primeScan: async () => {
      primeCalls++;
      return true;
    },
    attemptConnect: async () => {
      activeConnects++;
      concurrentPeak = Math.max(concurrentPeak, activeConnects);
      connectCalls++;
      await sleep(15);
      activeConnects--;
      if (connectCalls >= 3) {
        connected = true;
      }
      return connected;
    },
    onStateChange: (s) => statuses.push(s)
  });

  // Trigger rapid strikes back-to-back and verify single-flight + alternating scan primer
  wd.start('drop', false);
  await wd.runSingleStrike();
  await Promise.all([wd.runSingleStrike(), wd.runSingleStrike()]);
  await wd.runSingleStrike();

  assert.equal(concurrentPeak, 1, 'Watchdog must maintain strict single-flight locking');
  assert.equal(connectCalls, 3, 'Should complete 3 attempts then stop when connected');
  assert.equal(primeCalls, 2, 'Should prime LE scan on odd attempts (1 and 3)');
  assert.equal(wd.getStatus().active, false, 'Watchdog should stop automatically on connection');
  assert.equal(wd.getStatus().phase, 'IDLE');
  assert.ok(statuses.some((s) => s.phase === 'STRIKE_BURST'));

  // Manual disconnect disarms watchdog immediately
  connected = false;
  state.userManuallyDisconnected = true;
  wd.start('resume', false);
  assert.equal(wd.getStatus().active, false, 'Manual disconnect must keep watchdog idle');
}

console.log('3. Testing Odometer-Based Trip Memory & Mid-Gap Charge Protection...');
{
  resetTestState();
  const t0 = 1_760_000_000_000;
  state.learnedEff = 3.6;

  // Establish initial anchor while connected before background drop
  const a0 = recordOdometerAnchor({
    odoKm: 10000,
    soc: 74.0,
    remainKwh: 18.0,
    healthCapKwh: 24.0,
    lat: 33.749,
    lon: -84.388,
    altM: 310,
    tempF: 72,
    vin: '1N4AZ0CP9EC300001',
    qc: 12,
    l1l2: 240,
    ts: t0
  }, true);
  assert.equal(a0.odoKm, 10000);

  // Simulate active trip stalled at 1.2 mi before background freeze; car drives to 10010 km (6.2137 mi total)
  state.activeTrip = {
    active: true,
    startedAt: t0,
    originPinId: null,
    originName: 'Home',
    startSoc: 74.0,
    lastSoc: 72.5,
    startOdoKm: 10000,
    lastOdoKm: 10002,
    startAltM: 310,
    smoothAltM: 315,
    refAltM: 315,
    lastLat: 33.755,
    lastLon: -84.382,
    miles: 1.2,
    reconciledMiles: 0,
    odometerVerified: true,
    dischargeKwh: 0.35,
    regenKwh: 0.05,
    netKwh: 0.30,
    hvacKwh: 0.02,
    cityMiles: 1.2,
    mixedMiles: 0,
    hwyMiles: 0,
    climbFt: 0,
    descentFt: 0,
    peakKw: 28,
    tempSumF: 72,
    tempCount: 1,
    movingSec: 120,
    stoppedSinceMs: null,
    lastTickMs: t0 + 120_000
  };

  const rec = reconcileOdometerGap({
    now: t0 + 900_000,
    currentOdoKm: 10010,
    soc: 66.0,
    remainKwh: 16.5,
    healthCapKwh: 24.0,
    lat: 33.790,
    lon: -84.395,
    altM: 322,
    tempF: 73,
    vin: '1N4AZ0CP9EC300001',
    qc: 12,
    l1l2: 240
  });
  assert.equal(rec.reconciled, true);
  assert.equal(rec.reason, 'odometer_gap_recovered');
  assert.ok(Math.abs(rec.gapMiles - 5.014) < 0.05, `Expected ~5.01 mi gap, got ${rec.gapMiles}`);
  assert.ok(Math.abs(rec.gapKwh - 1.5) < 0.02, `Expected 1.5 kWh gap energy, got ${rec.gapKwh}`);
  assert.ok(Math.abs(state.activeTrip.miles - 6.214) < 0.05);
  assert.equal(state.activeTrip.odometerVerified, true);

  // Test mid-gap charge guard (+20% SOC jump + L1/L2 increment) must NOT corrupt trip efficiency
  const preChargeTrip = state.activeTrip;
  const chargeGuard = reconcileOdometerGap({
    now: t0 + 3_600_000,
    currentOdoKm: 10014,
    soc: 86.0,
    remainKwh: 21.0,
    healthCapKwh: 24.0,
    vin: '1N4AZ0CP9EC300001',
    qc: 12,
    l1l2: 241
  });
  assert.equal(chargeGuard.reconciled, false);
  assert.equal(chargeGuard.chargeDetected, true);
  assert.equal(chargeGuard.reason, 'mid_gap_charge');
  assert.equal(state.activeTrip, null, 'Prior trip before charge should be finalized cleanly');
  assert.ok(state.tripIntelStore.history.length >= 1 && preChargeTrip.miles >= 6);
  assert.equal(state.tripIntelStore.history[0].odometerVerified, true);

  // Test cold-start bootstrap from anchor (no activeTrip when app wakes later)
  resetTestState();
  recordOdometerAnchor({
    odoKm: 20500,
    soc: 80.0,
    remainKwh: 20.0,
    healthCapKwh: 25.0,
    lat: 33.80,
    lon: -84.40,
    altM: 300,
    vin: '1N4AZ0CP9EC300001',
    ts: t0
  }, true);

  const boot = reconcileOdometerGap({
    now: t0 + 600_000,
    currentOdoKm: 20508,
    soc: 74.0,
    remainKwh: 18.6,
    healthCapKwh: 25.0,
    lat: 33.84,
    lon: -84.42,
    altM: 310,
    vin: '1N4AZ0CP9EC300001'
  });
  assert.equal(boot.reconciled, true);
  assert.ok(state.activeTrip && state.activeTrip.active);
  assert.ok(Math.abs(state.activeTrip.miles - 4.971) < 0.05);

  // Reject impossible speed spikes (>125 mph) & stale (>12h) anchors
  const spike = reconcileOdometerGap({
    now: t0 + 610_000,
    currentOdoKm: 20600, // 92 km in 10 seconds -> impossible
    soc: 60.0,
    remainKwh: 15.0,
    healthCapKwh: 25.0,
    vin: '1N4AZ0CP9EC300001'
  });
  assert.equal(spike.reconciled, false);
  assert.equal(spike.reason, 'unrealistic_speed');

  const stale = reconcileOdometerGap({
    now: t0 + 610_000 + 13 * 3600 * 1000,
    currentOdoKm: 20605,
    soc: 58.0,
    remainKwh: 14.5,
    healthCapKwh: 25.0,
    vin: '1N4AZ0CP9EC300001'
  });
  assert.equal(stale.reconciled, false);
  assert.equal(stale.reason, 'stale_anchor');
}

console.log('4. Testing Low-Energy Sensor Walk-Away Auto-Park Pin...');
{
  resetTestState();
  const baseT = 1_760_010_000_000;
  markVehicleMoving(baseT);
  state.activeTrip = {
    active: true,
    startedAt: baseT,
    originPinId: null,
    originName: 'Home',
    startSoc: 78,
    lastSoc: 71,
    startOdoKm: 12000,
    lastOdoKm: 12006,
    lastLat: 33.7812,
    lastLon: -84.3845,
    smoothAltM: 295,
    miles: 3.7,
    reconciledMiles: 0,
    odometerVerified: true,
    dischargeKwh: 1.05,
    regenKwh: 0.12,
    netKwh: 0.93,
    hvacKwh: 0.05,
    cityMiles: 2.2,
    mixedMiles: 1.5,
    hwyMiles: 0,
    climbFt: 40,
    descentFt: 25,
    peakKw: 35,
    tempSumF: 70,
    tempCount: 1,
    movingSec: 360,
    stoppedSinceMs: null,
    lastTickMs: baseT + 360_000
  };

  // Should ignore step/motion events while car is moving
  const drivingIgnore = evaluateWalkAwayPark({
    now: baseT + 365_000,
    motionClass: 'WALKING',
    recentSteps: 12,
    isBleConnected: true,
    speedKph: 42,
    lastCoords: { lat: 33.7812, lon: -84.3845, alt: 295 }
  });
  assert.equal(drivingIgnore.triggered, false);

  // Trigger silent parked pin once vehicle stops/BLE drops and driver walks >= 8 steps
  const parked = evaluateWalkAwayPark({
    now: baseT + 400_000,
    motionClass: 'WALKING',
    recentSteps: 11,
    isBleConnected: false,
    speedKph: 0,
    lastCoords: { lat: 33.7812, lon: -84.3845, alt: 295 },
    snap: { soc: 71.2, remainKwh: 17.1 }
  });
  assert.equal(parked.triggered, true);
  assert.equal(parked.shouldFinalizeTrip, true);
  assert.ok(state.autoParkPin && state.autoParkPin.source === 'sensor_walk_away');
  assert.equal(state.autoParkPin.recentSteps, 11);
  assert.equal(state.activeTrip, null, 'Walk-away must finalize parked trip cleanly');

  // Cooldown must prevent duplicate triggers inside 120 seconds
  const cooldownBlock = evaluateWalkAwayPark({
    now: baseT + 430_000,
    motionClass: 'WALKING',
    recentSteps: 15,
    isBleConnected: false,
    speedKph: 0
  });
  assert.equal(cooldownBlock.triggered, false);

  // Promote auto-parked pin to saved Geo-Pin & verify removal
  const promoted = promoteAutoParkToSavedPin('Target Garage');
  assert.ok(promoted && promoted.name === 'Target Garage');
  assert.equal(state.geoPins.length, 1);
  clearAutoParkPin();
  assert.equal(state.autoParkPin, null);
  deleteGeoPin(promoted.id);
}

console.log('5. Testing Android Continuity Service, Manifest, UI & Precache Parity...');
{
  const manifest = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  const keepAlive = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/leafpulse/obd/LeafKeepAliveService.java'), 'utf8');
  const sensorPlugin = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/leafpulse/obd/SensorFusionPlugin.java'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const uiJs = fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8');

  assert.ok(manifest.includes('LeafKeepAliveService'), 'Manifest must register LeafKeepAliveService');
  assert.ok(manifest.includes('FOREGROUND_SERVICE_CONNECTED_DEVICE'), 'Manifest needs connectedDevice foreground type');
  assert.ok(manifest.includes('ACTIVITY_RECOGNITION'), 'Manifest needs step counter permission');
  assert.ok(keepAlive.includes('PARTIAL_WAKE_LOCK'), 'LeafKeepAliveService must acquire PARTIAL_WAKE_LOCK');
  assert.ok(sensorPlugin.includes('TYPE_STEP_COUNTER') && sensorPlugin.includes('walkAwayDetected'), 'SensorFusionPlugin must monitor walk-away steps');

  assert.ok(html.includes('id="tripParkCard"'), 'index.html missing #tripParkCard');
  assert.ok(html.includes('id="acContinuityBox"'), 'index.html missing #acContinuityBox');
  assert.ok(sw.includes('./js/ble-watchdog.js'), 'sw.js must precache ./js/ble-watchdog.js');
  assert.ok(sw.includes('./js/trip-memory.js'), 'sw.js must precache ./js/trip-memory.js');

  for (const fnName of [
    'setReconnectMode',
    'toggleBgKeepAlive',
    'requestBatteryOptimizationExemption',
    'saveAutoParkSpot',
    'dismissAutoParkSpot'
  ]) {
    assert.ok(uiJs.includes(fnName), `js/ui.js must expose ${fnName} on window`);
  }
}

console.log('ALL CONTINUITY WATCHDOG & ODOMETER MEMORY TESTS PASSED!');
