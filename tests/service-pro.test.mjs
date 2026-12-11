import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  VSP_REQ,
  VSP_RESP,
  EPB_REQ,
  EPB_RESP,
  DEFAULT_BCM_PREFS,
  DEFAULT_VSP_PREFS,
  DEFAULT_TPMS_WHEEL_MAP,
  applyTpmsWheelMap,
  rotateTpmsWheelMap,
  evaluateTpmsHealth,
  evaluateTpmsRelearnMatch,
  buildBcmCustomizationFrames,
  buildVspSoundMask,
  buildVspWritePayload,
  isVspWritableForModel,
  isEpbSupportedForModel,
  probeServiceCapabilities,
  startTpmsRelearnRoutine,
  applyBcmCustomization,
  applyVspCustomization,
  runEpbServiceMode,
  decodeBrakePressure292,
  computeBrakeBlending,
  summarizeCellShunts
} from '../js/service-pro.js';
import { state, resetVehicleSession } from '../js/state.js';
import { onBleNotify, invalidateCanHeaderCache } from '../js/ble-transport.js';

const root = process.cwd();
const encoder = new TextEncoder();
function makeMockBle(responder) {
  const sent = [];
  let txBuf = '';
  invalidateCanHeaderCache();
  state.bleDevice = { gatt: { connected: true }, name: 'OBDLink CX' };
  state.txChar = {
    properties: { writeWithoutResponse: true },
    async writeValueWithoutResponse(slice) {
      txBuf += new TextDecoder('ascii').decode(slice);
      while (txBuf.includes('\r')) {
        const idx = txBuf.indexOf('\r');
        const line = txBuf.slice(0, idx + 1);
        txBuf = txBuf.slice(idx + 1);
        sent.push(line.trim());
        if (responder) {
          const reply = responder(line.trim(), sent);
          if (reply !== null && reply !== undefined) {
            setTimeout(() => {
              onBleNotify({ target: { value: encoder.encode(reply) } });
            }, 3);
          }
        }
      }
    }
  };
  return sent;
}

console.log('1. Testing Visual TPMS Health, Axle Balance, Tire Rotation & 35/32/29/26 Relearn...');
const rawPsi = { fl: 36.0, fr: 36.0, rl: 31.5, rr: 36.0 };
const healthLow = evaluateTpmsHealth(rawPsi, 36);
assert.equal(healthLow.lowCount, 1);
assert.equal(healthLow.corners.rl.status, 'low');
assert.equal(healthLow.axleImbalance, true);
assert.equal(healthLow.severity, 'danger');

const swapped = rotateTpmsWheelMap(DEFAULT_TPMS_WHEEL_MAP, 'front_rear');
const mappedSwapped = applyTpmsWheelMap(rawPsi, swapped);
assert.equal(mappedSwapped.fl, 31.5);
assert.equal(mappedSwapped.rl, 36.0);
assert.deepEqual(rotateTpmsWheelMap(swapped, 'reset'), DEFAULT_TPMS_WHEEL_MAP);

const relearnMatch = evaluateTpmsRelearnMatch({ fl: 35.2, fr: 32.0, rr: 28.8, rl: 26.1 });
assert.equal(relearnMatch.matchedCount, 4);
assert.equal(relearnMatch.allMatched, true);

console.log('2. Testing Persistent BCM & VSP (0x73F->0x761) Frame Builders, Model Gates & Park Safety Interlocks...');
assert.equal(VSP_REQ, '73F', 'Nissan Leaf VSP ECU must use EV-CAN request ID 73F');
assert.equal(VSP_RESP, '761', 'Nissan Leaf VSP ECU must use EV-CAN response ID 761');
assert.equal(EPB_REQ, '740');
assert.equal(EPB_RESP, '760');

const bcmFrames = buildBcmCustomizationFrames({
  ...DEFAULT_BCM_PREFS,
  autoLock: 'shift',
  autoUnlock: 'ign_off',
  selectiveUnlock: 'all',
  lockHornChirp: false,
  headlightDelaySec: 90
});
assert.equal(bcmFrames.length, 5);
assert.equal(bcmFrames[0].payload, '3B1102');
assert.equal(bcmFrames[1].payload, '3B1202');
assert.equal(bcmFrames[2].payload, '3B1301');
assert.equal(bcmFrames[3].payload, '3B1400');
assert.equal(bcmFrames[4].payload, '3B1504');

assert.equal(buildVspSoundMask(DEFAULT_VSP_PREFS), 0x0F);
assert.equal(buildVspWritePayload({ startupChime: false, forwardSound: true, reverseSound: false, chargeChime: true }), '3B010A');

assert.equal(isVspWritableForModel('aze0_30', 2016, 'AZ0').writable, true);
assert.equal(isVspWritableForModel('ze1_40', 2018, 'AZ1').writable, true);
assert.equal(isVspWritableForModel('ze1_40', 2020, 'AZ1').writable, false);

assert.equal(isEpbSupportedForModel('ze0_24', 2012, 'AZ0').supported, false);
assert.equal(isEpbSupportedForModel('aze0_30', 2016, 'AZ0').supported, false);
assert.equal(isEpbSupportedForModel('ze1_40', 2019, 'AZ1').supported, true);

// Moving safety interlock MUST block live BCM/TPMS/EPB writes
const blockedMoving = await applyBcmCustomization(DEFAULT_BCM_PREFS, { connected: true, speedKph: 18 });
assert.equal(blockedMoving.ok, false);
assert.equal(blockedMoving.blocked, true);

const blockedTpms = await startTpmsRelearnRoutine({ connected: true, speedKph: 12 });
assert.equal(blockedTpms.ok, false);
assert.equal(blockedTpms.blocked, true);

const blockedVspZe1 = await applyVspCustomization(DEFAULT_VSP_PREFS, { connected: false, speedKph: 0 }, { packProfileId: 'ze1_62', vehicleYear: 2021, vehicleChassis: 'AZ1' });
assert.equal(blockedVspZe1.ok, false);
assert.equal(blockedVspZe1.blocked, true);

const blockedEpbAze0 = await runEpbServiceMode('retract', { connected: false, speedKph: 0 }, { packProfileId: 'aze0_30', vehicleYear: 2016, vehicleChassis: 'AZ0', forceModelGate: true });
assert.equal(blockedEpbAze0.ok, false);
assert.equal(blockedEpbAze0.blocked, true);

// Offline Interactive Preview succeeds cleanly
const previewEpb = await runEpbServiceMode('retract', { connected: false, speedKph: 0 });
assert.equal(previewEpb.ok, true);
assert.equal(previewEpb.preview, true);
assert.deepEqual(previewEpb.frames, ['31010201']);

console.log('2b. Testing Read-First ECU Capability Probes (BCM 745, VSP 73F, EPB 740)...');
{
  resetVehicleSession();
  let curSh = '79B';
  const sent = makeMockBle((cmd) => {
    if (cmd.startsWith('AT SH ')) { curSh = cmd.slice(6).trim(); return 'OK\r>'; }
    if (cmd.startsWith('AT ')) return 'OK\r>';
    if (curSh === '745' && cmd === '10C0') return '7650250C0\r>';
    if (curSh === '745' && cmd === '22C001') return '76562C00111223344\r>';
    if (curSh === '73F' && cmd === '10C0') return '7610250C0\r>';
    if (curSh === '740' && cmd === '1003') return '760037F1033\r>';
    return 'NO DATA\r>';
  });
  const probeRes = await probeServiceCapabilities(
    { connected: true, speedKph: 0, hasLiveCan: true },
    { packProfileId: 'ze1_40', vehicleYear: 2019, vehicleChassis: 'AZ1' }
  );
  assert.equal(probeRes.ok, true);
  assert.equal(probeRes.preview, false);
  assert.equal(state.ecuCapabilities.bcm.sessionOk, true);
  assert.equal(state.ecuCapabilities.vsp.writable, true);
  assert.equal(state.ecuCapabilities.epb.supported, true);
  assert.equal(state.ecuCapabilities.epb.securityRequired, true, 'NRC 0x33 on 0x740 should flag securityRequired');
  assert.ok(sent.includes('AT SH 73F'), 'VSP probe must target 0x73F');
  assert.ok(sent.includes('AT SH 740'), 'ZE1 EPB probe must target 0x740');
  resetVehicleSession();
}

console.log('3. Testing 0x292 Brake Pressure Decoder, Telemetry Availability & Regen Blending...');
assert.equal(decodeBrakePressure292([0, 0, 0, 0, 0, 0, 1]).bar, 0);
assert.equal(decodeBrakePressure292([0, 0, 0, 0, 0, 0, 27]).bar, 10);

const pureRegen = computeBrakeBlending({ kw: -24.5, speedKph: 50, brakeBar: 0, isCharging: false });
assert.equal(pureRegen.active, true);
assert.equal(pureRegen.regenSharePct, 100);
assert.equal(pureRegen.grade, 'Pure Regen');

const blended = computeBrakeBlending({ kw: -18.0, speedKph: 60, brakeBar: 12, isCharging: false });
assert.equal(blended.active, true);
assert.ok(blended.frictionKw > 10 && blended.regenSharePct > 20 && blended.regenSharePct < 88);
assert.equal(blended.grade, 'Blended');

const noBrakeTele = computeBrakeBlending({ kw: -15.0, speedKph: 45, brakeBar: 0, isCharging: false, hasBrakeTelemetry: false });
assert.equal(noBrakeTele.telemetryAvailable, false);
assert.equal(noBrakeTele.barLabel, '-- bar (Needs 0x292)');
assert.equal(noBrakeTele.grade, 'Regen Est. (No 0x292)');

console.log('4. Testing 96-Cell Shunt Summary & DOM / Service Worker Parity...');
const cells96 = Array.from({ length: 96 }, (_, i) => 3920 + (i % 5));
const shuntSum = summarizeCellShunts(cells96, new Set([3, 11, 44]));
assert.equal(shuntSum.count, 3);
assert.equal(shuntSum.listLabel, '#4, #12, #45');

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
for (const id of [
  'powerBrakeCard', 'cellFilterBar', 'tpmsStage', 'tpmsRelearnDetails',
  'acc-bcm-pro', 'vspCompatNote', 'svcProbeBar', 'svcProbeSummary',
  'epbRetractBtn', 'epbClampBtn', 'epbCompatNote', 'vspSaveBtn', 'vcProbeBcmBtn'
]) {
  assert.ok(html.includes(`id="${id}"`), `Missing DOM id="${id}" in index.html`);
}
assert.ok(sw.includes('./js/service-pro.js'), 'sw.js must precache ./js/service-pro.js');

console.log('ALL LEAFPULSE PRO SERVICE-BAY & TELEMETRY TESTS PASSED!');
