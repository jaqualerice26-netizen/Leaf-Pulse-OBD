import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const memStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
  setItem: (k, v) => { memStore.set(k, String(v)); },
  removeItem: (k) => { memStore.delete(k); },
  clear: () => { memStore.clear(); }
};

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateMod = await import(path.join(root, 'js/state.js'));
const learnMod = await import(path.join(root, 'js/learn.js'));
const bleMod = await import(path.join(root, 'js/ble-transport.js'));
const decMod = await import(path.join(root, 'js/decoders.js'));
const diagMod = await import(path.join(root, 'js/diagnostics.js'));
const abrpMod = await import(path.join(root, 'js/abrp.js'));
const repMod = await import(path.join(root, 'js/reports.js'));

const {
  state, PACK_SPECS, ECU_TARGETS,
  resetVehicleSession, resetStateDebounce, formatOdo, getEffectiveOdoUnit, getOdoKm,
  persistLastSession, restoreLastSessionData
} = stateMod;
const { LEARN_TOPICS } = learnMod;
const { onBleNotify, initCan, classifyAdapterSilicon, setCanTarget, restoreLbcBus, invalidateCanHeaderCache } = bleMod;
const { parseIsotp, decodeGroup61, decodeGroup01, decodeCells, decodeTemps, decodeShunts, computeVehiclePowerState, buildSnapshot } = decMod;
const { pollVinOnce, pollChargeCountsOnce, pollClimateAndAux, readTpmsPressures, evaluateEraseReply, clearDtcs, readServiceBackupSnapshot } = diagMod;
const { setAbrpConfig, buildAbrpPayload, maybePushAbrpTelemetry } = abrpMod;
const { runIntegrityAudit, buildBuyerPdfRows, buildStyledPdfBytes, toggleTelemetryLog } = repMod;

const encoder = new TextEncoder();
function makeMockBle(responder) {
  const sent = [];
  let txBuf = '';
  state.bleDevice = { gatt: { connected: true }, name: 'OBDLink CX' };
  state.txChar = {
    properties: { writeWithoutResponse: true },
    async writeValueWithoutResponse(slice) {
      txBuf += new TextDecoder('ascii').decode(slice);
      while (txBuf.includes('\r')) {
        const idx = txBuf.indexOf('\r');
        const line = txBuf.slice(0, idx + 1);
        txBuf = txBuf.slice(idx + 1);
        sent.push(line);
        if (responder) {
          const reply = responder(line, sent);
          if (reply !== null && reply !== undefined) {
            setTimeout(() => {
              onBleNotify({ target: { value: encoder.encode(reply) } });
            }, 4);
          }
        }
      }
    }
  };
  return sent;
}

function makeCells96(baseMv = 3900, weakIdx0 = 12, weakDelta = 20) {
  const arr = new Array(96).fill(baseMv);
  arr[weakIdx0] = baseMv - weakDelta;
  return arr;
}

// 1. Cross-Vehicle State Isolation
console.log('1. Testing Cross-Vehicle State Bleed Fix...');
state.vehicleStats = { odo: 55000, qc: 30, l1l2: 900, peakSpread: 70, peakSpreadAmps: 80, peakWeakIdx: 4 };
state.vehicleVin = '1N4AZ0CP5DC400001';
state.vehicleYear = 2013;
state.tpmsPsi = { fl: 36, fr: 36, rl: 35, rr: 35 };
state.activeDtcs = [{ ecu: 'LBC', code: 'P3102' }];
state.dtcScanState = { scanned: true, respondedEcus: ['LBC'], silentEcus: [] };
state.cachedGroup61 = { soh: 72, hx: 68, ah: 48, supported: true };
state.stateDebounce = { charge: 4, ready: 2 };
resetVehicleSession();
assert.equal(state.vehicleVin, null);
assert.equal(state.vehicleStats.odo, null);
assert.equal(state.vehicleStats.qc, null);
assert.equal(state.vehicleStats.peakSpread, 0);
assert.equal(state.activeDtcs.length, 0);
assert.equal(state.dtcScanState.scanned, false);
assert.equal(state.tpmsPsi.fl, null);
assert.deepEqual(state.stateDebounce, { charge: 0, ready: 0 });

// Mid-session VIN change inside pollVinOnce() flushes Car A stats
state.vehicleVin = '1N4AZ0CP5DC400001';
state.vehicleStats.odo = 88888;
state.activeDtcs = [{ ecu: 'VCM', code: 'U1000' }];
// Car B VIN: 1N4AZ1CP8JC300002 (2018 ZE1 US)
const vinAscii = '1N4AZ1CP8JC300002';
const vinHex = '6181' + [...vinAscii].map(c => c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join('');
makeMockBle((line) => line.trim() === '2181' ? `7BB${vinHex}\r>` : 'OK\r>');
await pollVinOnce();
assert.equal(state.vehicleVin, vinAscii);
assert.equal(state.vehicleYear, 2018);
assert.equal(state.vehicleStats.odo, null, 'Car A odometer must be wiped when Car B VIN arrives');
assert.equal(state.activeDtcs.length, 0, 'Car A DTCs must be wiped when Car B VIN arrives');

// 2. Unified Debounced CHARGING State inside buildSnapshot()
console.log('2. Testing Unified Debounced CHARGING State...');
makeMockBle(() => 'OK\r>');
resetVehicleSession();
state.canPower.speedKph = 0;
state.canPower.lastSpeedMs = Date.now();
const baseStats = { volts: 360, amps: -2.6, kw: 0.94, soc: 55, soh: 82, sohSource: '2161', hx: 78, ah: 54.1, frameLen: 41, spec: PACK_SPECS.ze0_24, mismatchReason: null, ze1HoldAmbiguous: false };
const cells96 = makeCells96(3800, 10, 22);

// Frame 1 & Frame 2 at -2.6A MUST NOT set pwr.isCharging or vehiclePower.mode === 'CHARGING'
let s1 = buildSnapshot(baseStats, cells96, [20], 1.5);
assert.equal(s1.vehiclePower.mode, 'IGN_ON');
assert.equal(s1.pwr.isCharging, false, 'Frame 1 transient must NOT flash pwr.isCharging');
let s2 = buildSnapshot(baseStats, cells96, [20], 1.5);
assert.equal(s2.vehiclePower.mode, 'IGN_ON');
assert.equal(s2.pwr.isCharging, false, 'Frame 2 transient must NOT flash pwr.isCharging');
// Frame 3 confirms CHARGING uniformly across both vehiclePower and pwr.isCharging
let s3 = buildSnapshot(baseStats, cells96, [20], 1.5);
assert.equal(s3.vehiclePower.mode, 'CHARGING');
assert.equal(s3.pwr.isCharging, true, 'Frame 3 must emit unified CHARGING');
assert.equal(s3.pwr.motorW, 0);
assert.equal(state.graphHistory.length, 3, '120s graphHistory should record snapshots');

// 3. Inline 7F 14 78 + 54 Erase Handling & Delayed 54 Read Window
console.log('3. Testing Inline 7F 14 78 + 54 & Delayed 54 Erase Handling...');
// Inline 7F 14 78 followed by 54 in same reply
const inlineRes = evaluateEraseReply(['7BB037F1478', '7BB0154'], '7BB');
assert.equal(inlineRes.cleared, true, 'Inline 7F 14 78 + 54 must classify as cleared');

// Pending only -> triggers delayed 2500ms wait in clearDtcs()
const pendRes = evaluateEraseReply(['7BB037F1478'], '7BB');
assert.equal(pendRes.cleared, false);
assert.equal(pendRes.pending, true);

// End-to-end clearDtcs with inline 7F 14 78 + 54 on LBC and delayed 54 on VCM
{
  let activeReq = '79B';
  state.activeDtcs = [
    { ecu: 'LBC', code: 'P3102' },
    { ecu: 'VCM', code: 'U1000' },
    { ecu: 'BCM', code: 'C1711' }
  ];
  makeMockBle((line) => {
    const c = line.trim();
    if (c.startsWith('AT SH ')) { activeReq = c.slice(6); return 'OK\r>';
    }
    if (c === '10C0') return (activeReq === '79B' || activeReq === '797') ? `${activeReq === '79B' ? '7BB' : '79A'}50C0\r>` : 'NO DATA\r>';
    if (c === '1003' || c === '1081') return 'NO DATA\r>';
    if (c === '14FFFFFF') {
      if (activeReq === '79B') return '7BB037F1478\r7BB0154\r>'; // inline 78 + 54
      if (activeReq === '797') {
        // First returns 7F 14 78 prompt, then 40ms later emits delayed 79A54>
        setTimeout(() => {
          onBleNotify({ target: { value: encoder.encode('79A54\r>') } });
        }, 40);
        return '79A037F1478\r>';
      }
      return 'NO DATA\r>';
    }
    if (c === '14FF00') return 'NO DATA\r>';
    return 'OK\r>';
  });
  state.clearArmTime = Date.now(); // armed
  await clearDtcs();
  assert.equal(state.activeDtcs.length, 1, 'LBC and VCM should be cleared; silent BCM preserved');
  assert.equal(state.activeDtcs[0].ecu, 'BCM');
}

// 4. 0x5C5 Odometer Unit Quirk (auto | km | mi)
console.log('4. Testing 0x5C5 Odometer Unit Resolution...');
state.odoUnit = 'auto';
state.lastFrameLen = 41;
state.detectedSpec = PACK_SPECS.ze0_24;
state.vehicleVin = '1N4AZ0CP5DC400001';
state.vehicleStats.odo = 80000;
assert.equal(getEffectiveOdoUnit(), 'km', '2011-2017 ZE0/AZE0 must default to km');
assert.equal(formatOdo().text, '80,000 km');
assert.equal(getOdoKm(), 80000);

// Canadian/Non-US ZE1 (JN1...) -> km
state.lastFrameLen = 53;
state.detectedSpec = PACK_SPECS.ze1_40;
state.vehicleVin = 'JN1AZ1CP8JC300002';
assert.equal(getEffectiveOdoUnit(), 'km', 'Non-1N4 ZE1 defaults to km');

// US 2018+ ZE1 (1N4...) -> mi
state.vehicleVin = '1N4AZ1CP8JC300002';
assert.equal(getEffectiveOdoUnit(), 'mi', 'US 2018+ ZE1 defaults to mi');
assert.equal(formatOdo(50000).text, '50,000 mi');
assert.equal(formatOdo(50000).km, 80467);

// Manual override
state.odoUnit = 'km';
assert.equal(formatOdo(50000).text, '50,000 km');
state.odoUnit = 'auto';

// 5. Adapter Silicon Detection, Clone ST I Resilience & STN Auto-Fallback
console.log('5. Testing Adapter Silicon Detection, Clone ST I Recovery & STN Auto-Fallback...');
assert.equal(classifyAdapterSilicon('ELM327 v1.5', 'STN2120 v5.6.5', 'vLinker MC+').isFastStn, true);
assert.equal(classifyAdapterSilicon('ELM327 v1.5', '?', 'LELink2').isFastStn, false);
{
  const cmds = [];
  makeMockBle((line) => {
    const c = line.trim();
    cmds.push(c);
    if (c === 'AT I') return 'ELM327 v2.3\r>';
    if (c === 'ST I') return 'STN2255 v5.6.19\r>';
    return 'OK\r>';
  });
  await initCan();
  assert.equal(state.adapterInfo.isFastStn, true);
  assert.equal(state.adapterInfo.fcStMin, '08');
  assert.ok(cmds.includes('AT FC SD 30 00 08'), 'STN adapter must switch to STmin 08');

  // Test STN runtime auto-fallback to AT FC SD 30 00 20
  cmds.length = 0;
  await bleMod.downgradeStnFlowControl('2 consecutive dropped 2102 bursts');
  assert.equal(state.adapterInfo.isFastStn, false);
  assert.equal(state.adapterInfo.downgraded, true);
  assert.equal(state.adapterInfo.fcStMin, '20');
  assert.ok(cmds.includes('AT FC SD 30 00 20'), 'Auto-fallback must send AT FC SD 30 00 20');
}
{
  // Budget clone that errors on ST I recovers cleanly to LBC headers
  const cmds = [];
  makeMockBle((line) => {
    const c = line.trim();
    cmds.push(c);
    if (c === 'AT I') return 'ELM327 v1.5\r>';
    if (c === 'ST I') return 'ERROR\r>';
    return 'OK\r>';
  });
  state.bleDevice.name = 'LELink2';
  await initCan();
  assert.equal(state.adapterInfo.isFastStn, false);
  assert.equal(state.adapterInfo.fcStMin, '20');
  assert.ok(cmds.filter(c => c === 'AT SH 79B').length >= 2, 'Clone ST I error must trigger restoreLbcBus');
}

// 6. ABRP Live Telemetry Bridge (api_key + token, CORS-safe body, CapacitorHttp, Backoff)
console.log('6. Testing ABRP Live Telemetry Bridge (api_key + CORS-safe + Backoff)...');
setAbrpConfig(true, 'test-token-123', 'test-api-key-xyz');
state.latestCoords = { lat: '37.774900', lon: '-122.419400', alt: 42.3 };
state.vehicleStats.odo = 50000;
state.vehicleVin = '1N4AZ1CP8JC300002';
state.lastFrameLen = 53;
const abrpTlm = buildAbrpPayload({ ...s3, spec: PACK_SPECS.ze1_40, avgF: 68 }, Date.now());
assert.equal(abrpTlm.car_model, 'nissan:leaf:18:40:other');
assert.equal(abrpTlm.is_charging, 1);
assert.equal(abrpTlm.odometer, 80467);
assert.equal(abrpTlm.batt_temp, 20);
assert.equal(abrpTlm.elevation, 42);
assert.equal(abrpTlm.lat, 37.7749);

// Verify CORS-safe URL-encoded body contains both api_key and token and NO Authorization header
let capturedOpts = null;
await maybePushAbrpTelemetry(s3, async (url, opts) => {
  capturedOpts = { url, opts };
  throw new Error('offline');
});
assert.ok(capturedOpts.opts.body.includes('api_key=test-api-key-xyz'));
assert.ok(capturedOpts.opts.body.includes('token=test-token-123'));
assert.equal(capturedOpts.opts.headers.Authorization, undefined, 'Must NOT send Authorization header in browser PWA mode');
assert.equal(state.abrp.backoffMs, 12000);

// Success resets backoff
state.abrp.nextAllowedMs = 0;
await maybePushAbrpTelemetry(s3, async () => ({ ok: true, status: 200 }));
assert.equal(state.abrp.backoffMs, 6000);
assert.equal(state.abrp.sentCount, 1);

// Missing api_key must NOT send
setAbrpConfig(true, 'test-token-123', '');
const skipped = maybePushAbrpTelemetry(s3, async () => { throw new Error('Should not run without api_key'); });
assert.equal(skipped, null);
setAbrpConfig(false, '', '');

// 7. Automated BMS-Reset & Pack-Fraud Integrity Audit + Vector PDF
console.log('7. Testing Automated BMS-Reset & Pack-Fraud Audit + PDF v8.1...');
state.vehicleYear = 2013;
state.lastFrameLen = 53; // 2013 VIN + 53B ZE1 frame -> pack swap alert!
state.vehicleStats = { odo: 60000, qc: 5, l1l2: 40, peakSpread: 95, peakSpreadAmps: 60, peakWeakIdx: 19 };
state.odoUnit = 'km';
const suspectSnap = { ...s3, soh: 92, hx: 54, frameLen: 53, ah: 105 };
const auditAlert = runIntegrityAudit(suspectSnap);
assert.equal(auditAlert.status, 'ALERT');
assert.ok(auditAlert.flags.some(f => f.code === 'BMS_RESET_SUSPECTED'));
assert.ok(auditAlert.flags.some(f => f.code === 'BMS_RESET_LOAD_SAG'));
assert.ok(auditAlert.flags.some(f => f.code === 'PACK_SWAP_MISMATCH'));
assert.ok(auditAlert.flags.some(f => f.code === 'CHARGE_COUNT_ANOMALY'));

// Clean car audit
state.vehicleYear = 2015;
state.lastFrameLen = 41;
state.vehicleStats = { odo: 60000, qc: 25, l1l2: 950, peakSpread: 28, peakSpreadAmps: 75, peakWeakIdx: 8 };
const cleanSnap = { ...s3, soh: 82, hx: 79, frameLen: 41, ah: 54.1 };
const auditClean = runIntegrityAudit(cleanSnap);
assert.equal(auditClean.status, 'CLEAN');

// VIN-matched NHTSA recall 25V-655 (2021-22 ZE1) surfaced by LeafMind Max Core in Buyer's Report
state.vehicleYear = 2021;
state.vehicleVin = '1N4AZ1CP0MC300001';
state.lastFrameLen = 53;
const recallAudit = runIntegrityAudit({ ...s3, soh: 91, hx: 89, frameLen: 53, ah: 105 });
assert.ok(recallAudit.flags.some(f => f.code === 'NHTSA_RECALL_25V655'), 'Expected NHTSA_RECALL_25V655 flag on 2021 ZE1');
state.vehicleYear = 2015;
state.vehicleVin = '1N4AZ0CP5FC300001';
state.lastFrameLen = 41;

// PDF v8.1 includes Audit section, explicit km/mi unit, and clears footer at y = 50
const pdfRows = buildBuyerPdfRows(cleanSnap);
assert.equal(pdfRows[7][1], '60,000 km');
const pdfBytes = buildStyledPdfBytes({
  packLabel: cleanSnap.packLabel,
  vin: '1N4AZ0CP5FC300001',
  verdictTitle: 'STRONG BUY',
  verdictDesc: 'Healthy pack with balanced cells.',
  auditStatus: auditClean.status,
  auditBadge: auditClean.badge,
  auditSummary: auditClean.summary,
  rows: pdfRows,
  dtcSummary: 'Verified 0 active fault codes across all 6 ECUs.'
});
const pdfStr = new TextDecoder('ascii').decode(pdfBytes);
assert.ok(pdfStr.includes('LeafPulse v11.0.'));
assert.ok(pdfStr.includes('BMS Tamper & Integrity Audit: INTEGRITY PASS'));
assert.ok(pdfStr.includes('60,000 km'));
assert.ok(pdfStr.includes('40 50 m 572 50 l S'));

// 8. Guarded Service Utilities (ECU Firmware + Strict BCM 22C001 + writeProtected)
console.log('8. Testing Guarded Service Utilities (ECU Firmware & Strict 22C001 Gate)...');
{
  let activeReq = '79B';
  let sawBcm2102 = false;
  makeMockBle((line) => {
    const c = line.trim();
    if (c.startsWith('AT SH ')) { activeReq = c.slice(6); return 'OK\r>';
    }
    if (c === '2102' && activeReq === '745') sawBcm2102 = true;
    if (c === '2183' && activeReq === '79B') {
      const ascii = '3NA1C-LBC01';
      return '7BB6183' + [...ascii].map(ch => ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join('') + '\r>';
    }
    if (c === '22C001' && activeReq === '745') {
      return '76562C001112233445566778899AABBCCDDEEFF01\r>';
    }
    return 'NO DATA\r>';
  });
  const backup = await readServiceBackupSnapshot();
  assert.ok(backup);
  assert.equal(sawBcm2102, false, 'Must NEVER query unverified BCM 2102');
  assert.equal(backup.ecuFirmware.LBC, '3NA1C-LBC01');
  assert.equal(backup.writeProtected, true);
  assert.equal(backup.tpmsVerifiedOnHardware, false);
  assert.ok(backup.tpmsRawHex && backup.tpmsRawHex.startsWith('62 C0 01'));
  assert.deepEqual(backup.tpmsSensorIds, {
    w1: '11223344', w2: '55667788', w3: '99AABBCC', w4: 'DDEEFF01'
  });
}

// 9. Verify Learn Glossary Completeness
console.log('9. Testing Contextual Learning Glossary...');
for (const key of ['soh', 'hx', 'spread', 'shunts', 'sag', 'ready_state', 'bms_audit', 'dtc_clear', 'abrp', 'adapter', 'service_backup']) {
  assert.ok(LEARN_TOPICS[key] && LEARN_TOPICS[key].plain && LEARN_TOPICS[key].guide && LEARN_TOPICS[key].tech, `Missing learn topic: ${key}`);
}

// 10. Quick protocol invariant spot checks (44B stub drop, 0x385 TPMS, 6 ECUs)
console.log('10. Verifying Protocol Invariants...');
const stub44 = new Array(44).fill(0); stub44[0] = 0x61; stub44[1] = 0x01;
assert.equal(decodeGroup01(stub44, cells96), null);
assert.equal(ECU_TARGETS.length, 6);
{
  makeMockBle((line) => line.trim() === 'AT MA' ? '38500009094988C0000\r>' : 'OK\r>');
  await readTpmsPressures();
  assert.deepEqual(state.tpmsPsi, { fl: 36, fr: 37, rr: 38, rl: 35 });
}

// 11. v9.0 Native Liberation Tests (Classic SPP, Wi-Fi TCP, Atomic Writes, Charge +kWh, Wh/mi, Native Share)
console.log('11. Testing v9.0 Native Multi-Transport, Charge +kWh, Wh/mi & Native Share...');
{
  const rxListeners = [];
  const writtenStrings = [];
  let sharedPayload = null;
  let keepScreenState = null;

  globalThis.window = {
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        LeafNativeTransport: {
          async listClassicDevices() {
            return { devices: [{ name: 'OBDLink LX', address: 'AA:BB:CC:DD:EE:FF', likelyObd: true }] };
          },
          async connectClassic({ address }) { return { address, connected: true }; },
          async connectTcp({ host, port }) { return { host, port, connected: true }; },
          async write({ data }) {
            writtenStrings.push(data);
            setTimeout(() => {
              rxListeners.forEach(fn => fn({ data: 'OK\r>', kind: 'tcp' }));
            }, 2);
            return {};
          },
          async disconnect() { return {}; },
          async setKeepScreenOn({ enabled }) { keepScreenState = enabled; return {}; },
          async saveAndShareFile(opts) { sharedPayload = opts; return {}; },
          async addListener(ev, fn) {
            if (ev === 'rx') rxListeners.push(fn);
            return { remove: async () => {} };
          }
        }
      }
    }
  };

  assert.equal(bleMod.hasNativeMultiTransport(), true);
  const classicList = await bleMod.listClassicObdDevices();
  assert.equal(classicList.length, 1);
  assert.equal(classicList[0].name, 'OBDLink LX');

  // Test Wi-Fi TCP virtual device + bindBestProfile + atomic unchunked writes (>20 bytes)
  const wifiDev = bleMod.createWifiObdDevice('192.168.0.10', 35000);
  const server = await wifiDev.gatt.connect();
  state.bleDevice = wifiDev;
  const { rx, tx, label } = await bleMod.bindBestProfile(server);
  assert.equal(label, 'Wi-Fi TCP Socket');
  state.rxChar = rx;
  state.txChar = tx;
  await rx.startNotifications();
  rx.addEventListener('characteristicvaluechanged', onBleNotify);

  const reply = await bleMod.sendCmd('AT FC SD 30 00 20', 1000);
  assert.ok(reply.includes('OK'));
  assert.equal(writtenStrings[0], 'AT FC SD 30 00 20\r', 'TCP/Classic socket must write atomically without 16-byte BLE chunking');

  // Native Keep-Screen-On
  await bleMod.acquireWakeLock();
  assert.equal(keepScreenState, true);
  await bleMod.releaseWakeLock();
  assert.equal(keepScreenState, false);

  // Native FileProvider Share routing from triggerBlobDownload
  repMod.triggerBlobDownload(new Blob(['hello pdf'], { type: 'application/pdf' }), 'test.pdf', 'Share Test');
  await new Promise(r => setTimeout(r, 30));
  assert.ok(sharedPayload && sharedPayload.filename === 'test.pdf' && sharedPayload.mimeType === 'application/pdf');

  // Charge session +kWh added & Wh/mi calculation
  resetVehicleSession();
  state.learnedEff = 4.0;
  state.canPower.speedKph = 0;
  state.canPower.lastSpeedMs = Date.now();
  const chgStats1 = { ...baseStats, amps: -8.0, soc: 50.0, spec: PACK_SPECS.ze0_24 };
  const chgStats2 = { ...baseStats, amps: -8.0, soc: 60.0, spec: PACK_SPECS.ze0_24 };
  buildSnapshot(chgStats1, cells96, [20], 1.5);
  buildSnapshot(chgStats1, cells96, [20], 1.5);
  const cSnapStart = buildSnapshot(chgStats1, cells96, [20], 1.5);
  assert.equal(cSnapStart.vehiclePower.mode, 'CHARGING');
  assert.equal(cSnapStart.whPerMi, 250);
  assert.equal(cSnapStart.chargeAddedKwh, 0);
  const cSnapLater = buildSnapshot(chgStats2, cells96, [20], 1.5);
  assert.ok(cSnapLater.chargeAddedKwh > 1.0, `Expected positive +kWh added during charge, got ${cSnapLater.chargeAddedKwh}`);

  // Raw Capacitor BluetoothLe Native Bridge Tests (Conversion.kt hex strings + event listeners + ISSC profile)
  assert.equal(
    bleMod.bytesToBleHexString(new TextEncoder().encode('AT PC\r')),
    '41 54 20 50 43 0d',
    'bytesToBleHexString must match Conversion.kt space-separated hex format'
  );
  const decodedOk = new TextDecoder('ascii').decode(bleMod.bleHexStringToDataView('4F4B0D3E'));
  assert.equal(decodedOk, 'OK\r>', 'bleHexStringToDataView must decode unspaced uppercase hex emitted by Conversion.kt');

  const capListeners = new Map();
  const bleWrites = [];
  let scanStartedOpts = null;
  let scanStopped = false;
  const isscSvc = '49535343-fe7d-4ae5-8fa9-9fafd205e455';
  const isscRx = '49535343-1e4d-4bd9-ba61-23c647249616';
  const isscTx = '49535343-8841-43f4-a8d4-ecbe34729bb3';

  globalThis.window.Capacitor.Plugins.BluetoothLe = {
    async initialize() { return {}; },
    async isEnabled() { return { value: true }; },
    async isLocationEnabled() { return { value: true }; },
    async addListener(evName, fn) {
      if (!capListeners.has(evName)) capListeners.set(evName, new Set());
      capListeners.get(evName).add(fn);
      return { remove: async () => { capListeners.get(evName)?.delete(fn); } };
    },
    async requestLEScan(opts) {
      scanStartedOpts = opts;
      const emit = capListeners.get('onScanResult') || [];
      for (const fn of emit) {
        fn({ device: { deviceId: 'AA:11:22:33:44:55', name: 'Vgate iCar Pro' }, rssi: -62, uuids: [isscSvc] });
      }
      return {};
    },
    async stopLEScan() { scanStopped = true; return {}; },
    async connect() { return {}; },
    async disconnect() { return {}; },
    async requestConnectionPriority() { return {}; },
    async getMtu() { return { value: 64 }; },
    async getServices() {
      return {
        services: [{
          uuid: isscSvc,
          characteristics: [
            { uuid: isscRx, properties: { notify: true, indicate: false, write: false, writeWithoutResponse: false } },
            { uuid: isscTx, properties: { notify: false, indicate: false, write: true, writeWithoutResponse: true } }
          ]
        }]
      };
    },
    async startNotifications() { return {}; },
    async stopNotifications() { return {}; },
    async writeWithoutResponse({ deviceId, service, characteristic, value }) {
      assert.equal(typeof value, 'string', 'Raw Capacitor BLE bridge must send space-separated hex string, never DataView');
      assert.equal(service, isscSvc);
      assert.equal(characteristic, isscTx);
      bleWrites.push(value);
      setTimeout(() => {
        const key = `notification|${deviceId}|${isscSvc}|${isscRx}`;
        for (const fn of (capListeners.get(key) || [])) fn({ value: '4F4B0D3E' });
      }, 2);
      return {};
    },
    async write(opts) {
      return this.writeWithoutResponse(opts);
    }
  };

  let scannedList = [];
  const stopBleScan = await bleMod.scanNativeBleDevices((list) => { scannedList = list; }, 200);
  assert.equal(scanStartedOpts?.scanMode, 2, 'Native BLE scan must use low-latency scanMode: 2');
  assert.equal(scannedList.length, 1);
  assert.equal(scannedList[0].likelyObd, true, 'ISSC service UUID 49535343 must tag Vgate/vLinker scanners as likelyObd');
  await stopBleScan();
  assert.equal(scanStopped, true);
  assert.equal((capListeners.get('onScanResult') || new Set()).size, 0, 'stopLEScan must remove onScanResult listener');

  const bleDev = await bleMod.connectNativeBleById('AA:11:22:33:44:55', 'Vgate iCar Pro');
  let gotDisconnectedEvent = false;
  bleDev.addEventListener('gattserverdisconnected', () => { gotDisconnectedEvent = true; });
  const bleServer = await bleDev.gatt.connect();
  state.bleDevice = bleDev;
  const boundBle = await bleMod.bindBestProfile(bleServer);
  assert.equal(boundBle.label, 'ISSC / Vgate / vLinker');
  state.rxChar = boundBle.rx;
  state.txChar = boundBle.tx;
  boundBle.rx.addEventListener('characteristicvaluechanged', onBleNotify);
  await boundBle.rx.startNotifications();

  const bleReply = await bleMod.sendCmd('AT FC SD 30 00 20', 1000);
  assert.ok(bleReply.includes('OK'), `Expected OK from native BLE notification listener, got "${bleReply}"`);
  assert.equal(bleWrites[0], '41 54 20 46 43 20 53 44 20 33 30 20 30 30 20 32 30 0d');

  for (const fn of (capListeners.get('disconnected|AA:11:22:33:44:55') || [])) fn();
  assert.equal(gotDisconnectedEvent, true, 'disconnected|<deviceId> Capacitor event must trigger gattserverdisconnected');
  assert.equal(bleDev.gatt.connected, false);

  delete globalThis.window;
}

// 12. LeafPulse v10.0 Native Semantic Haptics & Adaptive Trip / Geo-Pin Intelligence
console.log('12. Testing v10.0 Semantic Haptics & Adaptive Trip / Geo-Pin Engine...');
{
  const stateMod = await import(path.join(root, 'js/state.js'));
  const tripMod = await import(path.join(root, 'js/trip.js'));

  // A. Semantic haptic routing & numeric mapping + 16ms tick throttle
  const hapticCalls = [];
  globalThis.window = {
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        LeafNativeTransport: {
          haptic({ style }) {
            hapticCalls.push(style);
            return Promise.resolve({ style });
          }
        }
      }
    }
  };
  await new Promise(r => setTimeout(r, 25));
  stateMod.haptic(8);
  stateMod.haptic(14);
  stateMod.haptic(25);
  stateMod.haptic('success');
  stateMod.haptic('warn');
  assert.deepEqual(hapticCalls, ['tick', 'select', 'heavy', 'success', 'warn']);

  await new Promise(r => setTimeout(r, 25));
  const countBeforeThrottle = hapticCalls.length;
  stateMod.haptic('tick');
  stateMod.haptic('tick');
  assert.equal(hapticCalls.length, countBeforeThrottle + 1, 'Consecutive tick haptics within 16ms should throttle');
  delete globalThis.window;

  // B. Adaptive Trip Engine: signed energy, EV-CAN GPS fallback, red-light immunity, Home->Work corridor, 5-band temp, VIN isolation
  resetVehicleSession();
  state.geoPins = [];
  state.tripIntelStore = { byVin: {} };
  state.vehicleVin = '1N4AZ0CP0DC000001';
  state.vehiclePower = { mode: 'READY', code: 'READY' };
  state.canPower.outTempF = 68;

  const homePin = tripMod.saveGeoPin({ id: 'home', name: 'Home', kind: 'home', lat: 37.7749, lon: -122.4194, altM: 20, radiusM: 120 });
  const workPin = tripMod.saveGeoPin({ id: 'work', name: 'Work', kind: 'work', lat: 37.8249, lon: -122.4194, altM: 80, radiusM: 120 });
  assert.equal(tripMod.findNearestPin(37.7749, -122.4194)?.pin?.id, homePin.id);

  let now = Date.now();
  const baseDriveStats = { ...baseStats, spec: PACK_SPECS.ze0_24, soc: 80, gids: 200 };
  const setGps = (lat, lon, alt) => {
    state.latestCoords = { lat, lon, alt, accuracy: 8, ts: now };
  };

  // Leg 1: Depart Home driving North uphill with CAN speed (positive net discharge)
  setGps(37.7749, -122.4194, 20);
  state.canPower.speedKph = 52;
  state.canPower.lastSpeedMs = now;
  tripMod.tickAdaptiveTrip({ ...baseDriveStats, volts: 360, amps: 30 }, 16.0, 68, now);
  for (let i = 1; i <= 12; i++) {
    now += 5000;
    state.canPower.lastSpeedMs = now;
    setGps(37.7749 + i * 0.0007, -122.4194, 20 + i * 4);
    tripMod.tickAdaptiveTrip({ ...baseDriveStats, volts: 360, amps: 30 }, 15.8, 68, now);
  }
  const milesAfterUphill = state.activeTrip.miles;
  const netAfterUphill = state.activeTrip.netKwh;
  const effAfterUphill = milesAfterUphill / Math.max(netAfterUphill, 0.001);
  assert.ok(milesAfterUphill > 0.4, `Expected >0.4 mi uphill, got ${milesAfterUphill}`);
  assert.ok(netAfterUphill > 0.15, `Expected positive netKwh uphill, got ${netAfterUphill}`);

  // Leg 2: Downhill regen (negative amps -> regenKwh increases, netKwh decreases, mi/kWh improves)
  for (let i = 1; i <= 10; i++) {
    now += 5000;
    state.canPower.lastSpeedMs = now;
    setGps(37.7833 + i * 0.0007, -122.4194, 68 - i * 4);
    tripMod.tickAdaptiveTrip({ ...baseDriveStats, volts: 370, amps: -28 }, 15.9, 68, now);
  }
  const netAfterRegen = state.activeTrip.netKwh;
  const effAfterRegen = state.activeTrip.miles / Math.max(netAfterRegen, 0.001);
  assert.ok(state.activeTrip.regenKwh > 0.05, `Expected regen recovery kWh, got ${state.activeTrip.regenKwh}`);
  assert.ok(netAfterRegen < netAfterUphill, `Regen must decrease netKwh (${netAfterRegen} < ${netAfterUphill})`);
  assert.ok(effAfterRegen > effAfterUphill, `Regen must increase mi/kWh (${effAfterRegen} > ${effAfterUphill})`);

  // Leg 3: 90s red-light stop away from Geo-Pins -> must NOT split/end active trip
  state.canPower.speedKph = 0;
  for (let i = 1; i <= 9; i++) {
    now += 10000;
    state.canPower.lastSpeedMs = now;
    tripMod.tickAdaptiveTrip({ ...baseDriveStats, volts: 360, amps: 1.4 }, 15.9, 68, now);
  }
  assert.ok(state.activeTrip.miles > 0.8 && state.activeTrip.originPinId === 'home', '90s red light must keep active trip alive');

  // Leg 4: EV-CAN-only fallback (no 0x284 speed) uses GPS distance cleanly
  state.canPower.speedKph = 0;
  state.canPower.lastSpeedMs = 0;
  const milesBeforeGpsFallback = state.activeTrip.miles;
  let latCursor = 37.7903;
  for (let i = 1; i <= 15; i++) {
    now += 5000;
    latCursor += 0.0018;
    setGps(latCursor, -122.4194, 40 + i * 2);
    tripMod.tickAdaptiveTrip({ ...baseDriveStats, volts: 358, amps: 22 }, 15.5, 68, now);
  }
  assert.ok(state.activeTrip.miles > milesBeforeGpsFallback + 1.0, 'GPS fallback must accumulate miles when CAN 0x284 is absent');

  // Leg 5: Arrive at Work pin and stop/dwell -> auto-completes trip and updates home->work corridor
  setGps(workPin.lat, workPin.lon, workPin.altM);
  now += 5000;
  tripMod.tickAdaptiveTrip({ ...baseDriveStats, volts: 358, amps: 20 }, 15.2, 68, now);
  let completedSummary = null;
  for (let i = 1; i <= 18; i++) {
    now += 10000;
    setGps(workPin.lat, workPin.lon, workPin.altM);
    const tickRes = tripMod.tickAdaptiveTrip({ ...baseDriveStats, volts: 360, amps: 0.8 }, 15.2, 68, now);
    if (tickRes && tickRes.completedTrip) {
      completedSummary = tickRes.completedTrip;
      break;
    }
  }
  assert.ok(completedSummary, 'Dwelling stopped at Work Geo-Pin should auto-complete active trip');
  assert.equal(completedSummary.corridorKey, 'home->work');

  const profVinA = tripMod.getVehicleTripProfile();
  assert.ok(profVinA.corridors['home->work'] && profVinA.corridors['home->work'].samples >= 1, 'Expected learned home->work corridor');

  // Smart range + Geo-Pin Arrival SOC % estimation (elevation aware)
  setGps(homePin.lat, homePin.lon, homePin.altM);
  const smartForecast = tripMod.computeSmartRange({ ...baseDriveStats, volts: 360, amps: 1.0 }, 15.0, 20.0, 68, now);
  assert.ok(smartForecast.predictedEff > 0 && smartForecast.miles > 0);
  assert.equal(smartForecast.weatherTag, '68°F Mild');
  const workForecast = smartForecast.pinForecasts.find(p => p.pin.id === 'work');
  assert.ok(workForecast && Number.isFinite(workForecast.arrivalSocPct) && workForecast.arrivalSocPct > 0 && workForecast.arrivalSocPct < 80);

  // 5-band temperature classification checks
  const tempBuckets = [20, 44, 65, 84, 98].map(t => tripMod.classifyTempBucket(t).id);
  assert.equal(new Set(tempBuckets).size, 5, 'Expected 5 distinct ambient temperature bands');

  // Per-VIN profile isolation
  state.vehicleVin = '1N4AZ0CP0DC999999';
  const profVinB = tripMod.getVehicleTripProfile();
  assert.equal(Object.keys(profVinB.corridors || {}).length, 0, 'Different VIN must have an isolated trip learning profile');

  // Clean up test pins/store
  tripMod.deleteGeoPin('home');
  tripMod.deleteGeoPin('work');
}

// 13. LeafSpy Pro CAN Math Audit Fixes (0x284, 0x54F, 0x54C, 0x5BC, ZE1 fallback voltage)
console.log('13. Testing LeafSpy-Aligned CAN Math Fixes (0x284, 0x54F, 0x54C, 0x5BC, ZE1 V)...');
{
  resetVehicleSession();
  // Mock AT CRA <id> + AT MA sniff responses for 11A, 284, 54F, 54C, 5BC, 5C5
  let activeCra = '';
  makeMockBle((line) => {
    const c = line.trim();
    if (c.startsWith('AT CRA ')) {
      activeCra = c.slice(7).trim();
      return 'OK\r>';
    }
    if (c === 'AT MA') {
      if (activeCra === '11A') return '11A 20 40 00 00 00 00 00 00\r>';
      // 0x284 bytes 4..5 = 0x18 0x9C = 6300 -> 63.0 km/h
      if (activeCra === '284') return '284 00 00 00 00 18 9C 00 00\r>';
      // 0x54F: b[0]=0x44 (68*0.5-14=20C=68F), b[1]=0x0A (500W AC), b[5]=0x05 (5*300=1500W heater)
      if (activeCra === '54F') return '54F 44 0A 00 00 00 05 00 00\r>';
      // 0x54C: b[6]=0x78 (120*0.5-40=20C=68F)
      if (activeCra === '54C') return '54C 00 00 00 00 00 00 78 00\r>';
      // 0x5BC: b[0]=0x45 (69<<2=276), b[1]=0xC0 (>>6=3) -> 279 GIDs
      if (activeCra === '5BC') return '5BC 45 C0 00 00 00 00 00 00\r>';
      if (activeCra === '5C5') return '5C5 00 01 23 45 00 00 00 00\r>';
    }
    return 'OK\r>';
  });

  await pollClimateAndAux(true);
  assert.equal(state.canPower.speedKph, 63.0, '0x284 must decode 16-bit speed * 0.01 km/h');
  assert.equal(state.canPower.cabinTempF, 68, '0x54F b[0] must decode (b[0]*0.5 - 14) C');
  assert.equal(state.canPower.acW, 500, '0x54F b[1] must decode b[1]*50 W');
  assert.equal(state.canPower.heaterW, 1500, '0x54F b[5] must decode (b[5]&0x3F)*300 W');
  assert.equal(state.canPower.outTempF, 68, '0x54C b[6] must decode (b[6]*0.5 - 40) C');
  assert.equal(state.canPower.gids5BC, 279, '0x5BC must decode 10-bit GIDs');

  // Verify buildSnapshot uses live 0x5BC GIDs when fresh
  const gSnap = buildSnapshot({ ...baseStats, soc: 80, spec: PACK_SPECS.ze0_24 }, cells96, [20], 1.5);
  assert.equal(gSnap.gids, 279, 'buildSnapshot must prefer live 0x5BC GIDs over estimated GIDs');

  // Verify ZE1 53-byte 2101 fallback voltage reads d[20..21] when cells array is empty
  const ze1Payload = new Array(53).fill(0);
  ze1Payload[0] = 0x61; ze1Payload[1] = 0x01;
  // d[20..21] = payload[22..23] = 36500 (0x8E94) -> 365.0 V
  ze1Payload[22] = 0x8E; ze1Payload[23] = 0x94;
  // d[35..37] = payload[37..39] = 100.0 Ah = 1000000 = 0x0F4240
  ze1Payload[37] = 0x0F; ze1Payload[38] = 0x42; ze1Payload[39] = 0x40;
  const ze1Stats = decodeGroup01(ze1Payload, []);
  assert.equal(ze1Stats.volts, 365.0, 'ZE1 53B fallback voltage must decode d[20..21] * 0.01 V');
}

// 14. Phase 0 (v11.0-p0) Gate: Screenshot Audit, Gesture Hardening, SW Parity & Release Workflow
console.log('14. Testing Phase 0 (v11.0-p0) UI, Gesture, SW Precache & Release Pipeline Gate...');
{
  const fs = await import('node:fs');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  const uiSrc = fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8');
  const swSrc = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const wfSrc = fs.readFileSync(path.join(root, '.github/workflows/android-release.yml'), 'utf8');

  assert.ok(html.includes('id="st">STANDBY<'), '#st must default to STANDBY, not READY');
  assert.ok(html.includes('id="cBalanceBadge">AWAITING<'), '#cBalanceBadge must default to AWAITING');
  assert.ok(html.includes('id="cellsChartCanvas"'), '#cellsChartCanvas must replace .bars grid');
  assert.ok(/\.cells-chart-canvas\s*\{[^}]*touch-action:\s*pan-y/.test(css), '#cellsChartCanvas must use touch-action: pan-y');
  assert.ok(!/\.slot-tag\s*\{[^}]*position:\s*absolute/.test(css), '.slot-tag must not use position: absolute');
  assert.ok(uiSrc.includes("window.addEventListener('blur', finish)"), 'bindHoldScrub must tear down on window blur');
  assert.ok(
    wfSrc.includes('ANDROID_KEYSTORE_PASSWORD') && wfSrc.includes('ANDROID_KEYSTORE_BASE64') && wfSrc.includes('secrets.ANDROID_KEY_ALIAS'),
    'android-release.yml must map ANDROID_KEYSTORE_* and secrets.ANDROID_KEY_ALIAS'
  );

  // Verify every file in sw.js PRECACHE_URLS exists on disk
  const precacheMatch = swSrc.match(/PRECACHE_URLS\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(precacheMatch, 'sw.js must define PRECACHE_URLS');
  const urls = [...precacheMatch[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  for (const u of urls) {
    if (u === './') continue;
    const rel = u.replace(/^\.\//, '');
    assert.ok(fs.existsSync(path.join(root, rel)), `sw.js precache asset missing on disk: ${rel}`);
  }

  // Verify buildSnapshot() wires live System 1 neuro-physics (< 1.5 ms overhead)
  resetVehicleSession();
  state.vehicleYear = 2016;
  const s1Cells = makeCells96(3860, 12, 22);
  const tS0 = performance.now();
  const s1Snap = buildSnapshot({
    soc: 74, soh: 86, hx: 82, ah: 68.8, volts: 370.5, amps: 28, kw: 10.37,
    spec: PACK_SPECS.aze0_30, ze1HoldAmbiguous: false, sohSource: '2161'
  }, s1Cells, [22, 22, 23], 1.5);
  const s1Ms = performance.now() - tS0;
  assert.ok(s1Snap.system1 && s1Snap.system1.ecm && s1Snap.system1.ecm.r0Mohm > 0, 'buildSnapshot must populate snap.system1.ecm.r0Mohm');
  assert.ok(s1Snap.system1.sag && s1Snap.system1.sag.safeMaxKw > 0, 'buildSnapshot must populate snap.system1.sag.safeMaxKw');
  assert.ok(Array.isArray(s1Snap.system1.conformal?.arrivalSocBand), 'buildSnapshot must populate Conformal 90% arrivalSocBand');
  assert.ok(s1Ms < 5.0, `buildSnapshot + System 1 took unexpectedly long: ${s1Ms.toFixed(2)} ms`);

  // Verify toggleTelemetryLog() preserves shared state.gpsWatchId while connected or activeTrip is running
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let clearedIds = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      geolocation: {
        watchPosition: () => 777,
        clearWatch: (id) => { clearedIds.push(id); }
      }
    }
  });
  try {
    state.loggingActive = false;
    state.gpsWatchId = null;
    state.bleDevice = { gatt: { connected: true } };
    toggleTelemetryLog(); // start
    assert.equal(state.gpsWatchId, 777);
    toggleTelemetryLog(); // pause while connected -> must NOT clear shared GPS watch
    assert.equal(state.gpsWatchId, 777, 'toggleTelemetryLog must preserve shared gpsWatchId while BLE/native connected');
    assert.equal(clearedIds.length, 0);

    state.bleDevice = null;
    state.abrp.enabled = false;
    state.activeTrip = { active: false };
    toggleTelemetryLog(); // start
    toggleTelemetryLog(); // pause when idle -> SHOULD clear GPS watch
    assert.equal(state.gpsWatchId, null, 'toggleTelemetryLog must release gpsWatchId when idle & disconnected');
    assert.deepEqual(clearedIds, [777]);
  } finally {
    if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    else delete globalThis.navigator;
    resetVehicleSession();
  }

  // Verify Phase 5 4-face morphing, stage-fx & number roller are wired live into index.html + js/ui.js
  assert.ok(html.includes('id="facePillBar"') && html.includes('id="sys1LabCard"'), 'index.html must include #facePillBar and #sys1LabCard');
  assert.ok(
    uiSrc.includes('setCockpitFace') && uiSrc.includes('stepStageFx') && uiSrc.includes('interpolateNumericDisplay'),
    'js/ui.js must wire setCockpitFace, stepStageFx, and interpolateNumericDisplay'
  );

  // Verify scripts/sync-www.mjs copies ai/*.js & ai/models/ into www/ cleanly
  const cp = await import('node:child_process');
  cp.execFileSync(process.execPath, [path.join(root, 'scripts/sync-www.mjs')], { cwd: root, stdio: 'pipe' });
  for (const reqFile of ['www/ai/copilot-engine.js', 'www/ai/brain.js', 'www/ai/system1.js', 'www/ai/web-grounder.js', 'www/ai/models/kb-bundle.json']) {
    assert.ok(fs.existsSync(path.join(root, reqFile)), `Packaged www asset missing: ${reqFile}`);
  }

  // 15. v11.0.13 Native Plugin Contract Parity & Car Image / Safe kW Regressions
  console.log('15. Testing v11.0.13 Native Plugin Contracts, Car Aspect Ratio & Safe kW Cap...');
  const cssMotion = fs.readFileSync(path.join(root, 'styles-motion.css'), 'utf8');
  assert.ok(cssMotion.includes('object-fit: contain'), 'styles-motion.css must keep object-fit: contain on .car-img');
  assert.ok(!/body\[data-face="glance"\]\s*\.car-img\s*\{\s*max-height:\s*175px/.test(cssMotion), 'GLANCE must not squeeze .car-img vertically below hero aspect');
  assert.ok(cssMotion.includes('body[data-face="pro"] #proMatrixBoard') && cssMotion.includes('body[data-face="lab"] #sys1LabCard'), 'PRO/LAB must order boards directly under inst-grid');

  // Verify js/ui.js uses exact Java plugin method names
  assert.ok(uiSrc.includes('sf.startFusion'), 'ensureNativeSensorFusion must invoke SensorFusion.startFusion');
  assert.ok(uiSrc.includes("compartment: 'history'") && uiSrc.includes('vaultPlugin.put'), 'handleTripCompleted must invoke VaultStorage.put with history compartment');
  assert.ok(uiSrc.includes('setCoachingDepth') && uiSrc.includes('warmLeafMindIndex'), 'Inspector must expose setCoachingDepth and warmLeafMindIndex');
  assert.ok(uiSrc.includes('vault.stats'), 'Inspector must invoke VaultStorage.stats');
  assert.ok(uiSrc.includes("{ cadence: 'manual' }") || uiSrc.includes("{ cadence: 'auto' }"), 'VaultStorage.scheduleSleepConsolidation must pass cadence');

  const cpEng = await import(path.join(root, 'ai/copilot-engine.js'));
  const mappedHw = cpEng.normalizeNativeHardwareProfile({
    totalRamGb: 8.0,
    freeDiskGb: 42.5,
    socModel: 'Tensor G4',
    bigCoreCount: 4,
    hasArm64: true
  });
  assert.equal(mappedHw.ramGb, 8.0);
  assert.equal(mappedHw.freeDiskMb, 43520);
  assert.equal(mappedHw.hardwareModel, 'Tensor G4');
  const resolved = cpEng.resolveHardwareTier(mappedHw);
  assert.ok(resolved.spec && resolved.spec.label && resolved.spec.id, 'resolveHardwareTier must resolve spec.label and spec.id cleanly');

  // Verify 2011 ZE0 37.6% SOH reports realistic safeMaxKw <= 80 kW (never 160 kW!)
  const sagMod = await import(path.join(root, 'ai/sag-horizon-net.js'));
  const ze0Cells = Array(96).fill(3705);
  ze0Cells[76] = 3692;
  const ze0Sag = sagMod.evaluateSagHorizon(sagMod.createSagHorizonState(), {
    cells: ze0Cells, volts: 355.6, amps: 1.8, r0Mohm: 85, vPolTotal: 0, specMaxKw: 80, sohPct: 37.63
  });
  assert.ok(ze0Sag.safeMaxKw > 5 && ze0Sag.safeMaxKw <= 80, `ZE0 37.6% SOH safeMaxKw must be <= 80 kW, got ${ze0Sag.safeMaxKw}`);

  // 16. v20.0 Multi-MB Offline Architecture, Non-Blocking Startup & UI Sync
  console.log('16. Testing v20.0 Multi-MB Offline UI, Silent Startup & Module Sync...');
  const autoFnMatch = uiSrc.match(/export async function autoConnectOnLoad\(\)\s*\{[\s\S]*?\n\}/);
  assert.ok(autoFnMatch && !autoFnMatch[0].includes('openConnectHub'), 'autoConnectOnLoad must NOT pop up autoConnectModal on startup');
  assert.ok(html.includes('id="cpNetPill"') && html.includes('id="tripCpNetPill"') && html.includes('Google AI'), 'index.html must include Co-Pilot pills and Google AI indicator');
  cp.execFileSync(process.execPath, [path.join(root, 'scripts/sync-www.mjs')], { cwd: root, stdio: 'pipe' });
  for (const modName of [
    'www/ai/reasoner.js', 'www/ai/consciousness.js', 'www/ai/decision-cortex.js',
    'www/ai/moral-compass.js', 'www/ai/bio-psych.js', 'www/ai/experiential-learner.js',
    'www/ai/cognitive-guardrails.js', 'www/ai/hallucination-engine.js',
    'www/ai/humanizer.js', 'www/ai/self-critic.js', 'www/ai/synthesizer.js',
    'www/ai/corpus-engine.js', 'www/ai/search-stitcher.js', 'www/ai/master-prompts.js', 'www/ai/models/leaf-library.txt'
  ]) {
    assert.ok(fs.existsSync(path.join(root, modName)), `${modName} must be synced for Capacitor`);
  }
  for (const removedWww of ['www/ai/dual-brain.js', 'www/ai/local-llm-wasm.js', 'www/ai/models-registry.js']) {
    assert.ok(!fs.existsSync(path.join(root, removedWww)), `${removedWww} bloat must not be synced to Capacitor`);
  }

  const mainCss = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  const mainAct = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/leafpulse/obd/MainActivity.java'), 'utf8');
  const manifestXml = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert.ok(mainCss.includes('--kb') && mainCss.includes('var(--sat'), '.modal-backdrop/.cp-sheet must respect --sat and --kb');
  assert.ok(mainAct.includes('WindowInsetsCompat.Type.ime()') && mainAct.includes('--kb'), 'MainActivity must inject Android IME height as --kb');
  assert.ok(manifestXml.includes('windowSoftInputMode="adjustResize"'), 'AndroidManifest must use adjustResize');
}

// 17. Adaptive EV-CAN Bus Skip, 0x292 Telemetry Presence & Cached AT Header Optimization
console.log('17. Testing Adaptive EV-CAN Bus Skip & Cached AT Header Skipping...');
{
  resetVehicleSession();
  invalidateCanHeaderCache();
  // A. 3 silent sweeps across CAR-CAN switches carCanStatus -> 'ev_only' and skips 4th sweep
  const sentSilent = makeMockBle((line) => {
    const c = line.trim();
    if (c === 'AT MA') return 'NO DATA\r>';
    return 'OK\r>';
  });
  await pollClimateAndAux(true);
  await pollClimateAndAux(true);
  await pollClimateAndAux(true);
  assert.equal(state.carCanStatus, 'ev_only', '3 consecutive silent sweeps must classify bus as ev_only');

  const countBeforeSkip = sentSilent.length;
  const resSkipped = await pollClimateAndAux(true);
  assert.equal(resSkipped, false, '4th sweep inside 30s window must skip cleanly');
  assert.equal(sentSilent.length, countBeforeSkip, 'Adaptive EV-CAN skip must emit zero CAN sniff commands');

  // B. Cached AT Header Skipping in setCanTarget & restoreLbcBus
  resetVehicleSession();
  invalidateCanHeaderCache();
  const sentHdr = makeMockBle(() => 'OK\r>');
  await setCanTarget('745', '765');
  assert.equal(sentHdr.filter(s => s.trim().startsWith('AT ')).length, 3, 'First setCanTarget emits SH, CRA, FC SH');
  await setCanTarget('745', '765');
  assert.equal(sentHdr.filter(s => s.trim().startsWith('AT ')).length, 3, 'Repeated setCanTarget must skip redundant AT headers');

  sentHdr.length = 0;
  await restoreLbcBus();
  assert.ok(sentHdr.some(s => s.trim() === 'AT SH 79B') && sentHdr.some(s => s.trim() === 'AT FC SM 1'));
  const afterFirstRestore = sentHdr.length;
  await restoreLbcBus();
  assert.equal(sentHdr.length, afterFirstRestore, 'Repeated restoreLbcBus when already on LBC must emit 0 commands');

  // C. 0x292 sets hasLiveBrakePressure
  resetVehicleSession();
  let curCra = '';
  makeMockBle((line) => {
    const c = line.trim();
    if (c.startsWith('AT CRA ')) { curCra = c.slice(7).trim(); return 'OK\r>'; }
    if (c === 'AT MA' && curCra === '292') return '292 00 00 00 00 00 00 1B 00\r>';
    if (c === 'AT MA') return 'NO DATA\r>';
    return 'OK\r>';
  });
  await pollClimateAndAux(false);
  assert.equal(state.canPower.hasLiveBrakePressure, true, 'Live 0x292 frame must mark hasLiveBrakePressure = true');
  assert.equal(state.canPower.brakeBar, 10);
  resetVehicleSession();
}

console.log('ALL LEAFPULSE v20.0 TESTS PASSED!');
