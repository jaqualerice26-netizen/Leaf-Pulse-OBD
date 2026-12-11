import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateMod = await import(path.join(root, 'js/state.js'));
const bleMod = await import(path.join(root, 'js/ble-transport.js'));
const vcMod = await import(path.join(root, 'js/vehicle-controls.js'));

const { state, PACK_SPECS, resetVehicleSession } = stateMod;
const { onBleNotify, invalidateCanHeaderCache } = bleMod;
const {
  BCM_REQ_ID,
  BCM_RESP_ID,
  getLeafControlModelMeta,
  evaluateControlSafety,
  parseBcmIoControlReply,
  computeWindowActuationPlan,
  probeBcmCapabilities,
  executeVehicleControlCommand,
  executeWindowControlPlan,
  stopAllActiveVehicleTests,
  clampWindowPct
} = vcMod;

const encoder = new TextEncoder();
function makeMockBle(responder) {
  const sent = [];
  let txBuf = '';
  state.bleDevice = { gatt: { connected: true }, name: 'vLinker MC+' };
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

console.log('1. Testing Leaf Generation & Artwork Compatibility Resolver...');
const ze0 = getLeafControlModelMeta('ze0_24');
assert.equal(ze0.gen, 'ZE0');
assert.equal(ze0.img3q, 'assets/v11/leaf-ze0-3q.webp');
assert.equal(ze0.imgTop, 'assets/v11/chassis-top-ze0.webp');
assert.equal(ze0.cgwRestricted, false);

const aze0 = getLeafControlModelMeta('auto', 2015, 'AZ0', PACK_SPECS.aze0_24);
assert.equal(aze0.gen, 'AZE0');
assert.equal(aze0.img3q, 'assets/v11/leaf-aze0-3q.webp');
assert.equal(aze0.cgwRestricted, false);

const ze1_62 = getLeafControlModelMeta('ze1_62', 2022, 'AZ1', PACK_SPECS.ze1_62);
assert.equal(ze1_62.gen, 'ZE1');
assert.equal(ze1_62.img3q, 'assets/v11/leaf-ze1-62-3q.webp');
assert.equal(ze1_62.imgTop, 'assets/v11/chassis-top-ze1.webp');
assert.equal(ze1_62.cgwRestricted, true);

console.log('2. Testing Park 0 mph Safety Interlocks & Interactive Preview...');
assert.equal(evaluateControlSafety({ connected: false, speedKph: 45 }).mode, 'preview');
assert.equal(evaluateControlSafety({ connected: false, speedKph: 45 }).allowedLive, false);

const movingSafety = evaluateControlSafety({ connected: true, speedKph: 12.5, hasLiveCan: true, powerMode: 'READY' });
assert.equal(movingSafety.mode, 'blocked_moving');
assert.equal(movingSafety.allowedLive, false);
assert.ok(movingSafety.blockedReason.includes('Park (0.0 mph)'));

const parkedSafety = evaluateControlSafety({ connected: true, speedKph: 0.0, hasLiveCan: true, powerMode: 'READY' });
assert.equal(parkedSafety.mode, 'live_parked');
assert.equal(parkedSafety.allowedLive, true);

const asleepSafety = evaluateControlSafety({ connected: true, speedKph: 0.0, busDiagStatus: 'CAR_OFF', hasLiveCan: false, powerMode: 'OFF' });
assert.equal(asleepSafety.mode, 'caution_bus_asleep');
assert.equal(asleepSafety.allowedLive, true);

console.log('3. Testing BCM 0x765 UDS IO-Control Reply Decoder...');
const ok70 = parseBcmIoControlReply(['76503700107'], BCM_RESP_ID);
assert.equal(ok70.ok, true);
assert.equal(ok70.service, 0x70);

const ok6f = parseBcmIoControlReply(['765036F0103'], BCM_RESP_ID);
assert.equal(ok6f.ok, true);
assert.equal(ok6f.service, 0x6F);

const nrc22 = parseBcmIoControlReply(['765037F3022'], BCM_RESP_ID);
assert.equal(nrc22.ok, false);
assert.equal(nrc22.nrc, 0x22);
assert.ok(nrc22.message.includes('Conditions not correct'));

const noResp = parseBcmIoControlReply([], BCM_RESP_ID);
assert.equal(noResp.ok, false);
assert.equal(noResp.noData, true);

console.log('4. Testing Calibrated Precision Window Delta Planning...');
assert.equal(clampWindowPct(-15), 0);
assert.equal(clampWindowPct(142), 100);
const ventPlan = computeWindowActuationPlan({ fl: 0, fr: 0, rl: 0, rr: 0 }, 'fl', 15);
assert.deepEqual(ventPlan.corners, ['fl']);
assert.equal(ventPlan.direction, 'down');
assert.equal(ventPlan.maxDeltaPct, 15);
assert.ok(ventPlan.durationMs >= 450 && ventPlan.durationMs <= 700);

const closeAllPlan = computeWindowActuationPlan({ fl: 50, fr: 50, rl: 15, rr: 0 }, 'all', 0);
assert.deepEqual(closeAllPlan.corners, ['fl', 'fr', 'rl', 'rr']);
assert.equal(closeAllPlan.direction, 'up');
assert.equal(closeAllPlan.maxDeltaPct, 50);
assert.equal(closeAllPlan.durationMs, 1900);

console.log('5. Testing End-to-End BLE BCM Command, Abort & LBC Bus Restoration...');
{
  const sent = makeMockBle((cmd) => {
    if (cmd.startsWith('AT ')) return 'OK\r>';
    if (cmd === '10C0') return '7650250C0\r>';
    if (cmd.startsWith('30')) return '765027001\r>';
    return 'OK\r>';
  });

  // Blocked live write while driving
  const blockedRes = await executeVehicleControlCommand('lock', { connected: true, speedKph: 15 });
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.blocked, true);

  // Allowed live write when parked -> sets 745/765, runs 30040701 + 300400, restores 79B/7BB
  const hornRes = await executeVehicleControlCommand('horn_pulse', { connected: true, speedKph: 0, hasLiveCan: true });
  assert.equal(hornRes.ok, true);
  assert.equal(hornRes.preview, false);
  assert.ok(sent.includes(`AT SH ${BCM_REQ_ID}`), 'Must target BCM 0x745');
  assert.ok(sent.includes(`AT CRA ${BCM_RESP_ID}`), 'Must filter BCM 0x765');
  assert.ok(sent.includes('30040701'), 'Must send Horn Pulse actuator frame');
  assert.ok(sent.includes('300400'), 'Must release Horn actuator back to ECU');
  assert.equal(sent[sent.length - 1], 'AT FC SM 1', 'Must restore LBC 79B/7BB bus config');

  // Window burst with instant abort
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 35);
  const winPlan = computeWindowActuationPlan({ fl: 0, fr: 0, rl: 0, rr: 0 }, 'fr', 80);
  const winRes = await executeWindowControlPlan(winPlan, { connected: true, speedKph: 0, hasLiveCan: true }, ac.signal);
  assert.equal(winRes.ok, true);
  assert.equal(winRes.aborted, true);
  assert.ok(sent.includes('30060701'), 'Must actuate FR window down');
  assert.ok(sent.includes('300600'), 'Must return FR window to ECU immediately on abort');

  const stopRes = await stopAllActiveVehicleTests({ connected: true, speedKph: 0, hasLiveCan: true });
  assert.equal(stopRes.ok, true);
  assert.ok(sent.includes('300900'), 'Stop All must release all window & body actuators');

  state.bleDevice = null;
  state.txChar = null;
}

console.log('5b. Testing Read-First BCM Probe, NRC 0x12 Window Fallback (0x05..0x08) & UDS NRC Diagnostics...');
{
  resetVehicleSession();
  invalidateCanHeaderCache();
  const sent = makeMockBle((cmd) => {
    if (cmd.startsWith('AT ')) return 'OK\r>';
    if (cmd === '10C0') return '7650250C0\r>';
    if (cmd === '30090701') return '765037F3012\r>'; // Subfunction not supported -> trigger 0x05..0x08 fanout
    if (cmd.startsWith('30')) return '765027001\r>';
    return 'OK\r>';
  });

  const probeRes = await probeBcmCapabilities({ connected: true, speedKph: 0, hasLiveCan: true });
  assert.equal(probeRes.ok, true);
  assert.equal(probeRes.sessionOk, true);
  assert.equal(state.ecuCapabilities.bcm.sessionOk, true);

  const allDownPlan = computeWindowActuationPlan({ fl: 0, fr: 0, rl: 0, rr: 0 }, 'all', 20);
  const fbRes = await executeWindowControlPlan(allDownPlan, { connected: true, speedKph: 0, hasLiveCan: true });
  assert.equal(fbRes.ok, true);
  assert.equal(fbRes.usedCornerFallback, true);
  assert.equal(state.ecuCapabilities.bcm.winAllSupported, false);
  for (const frame of ['30050701', '30060701', '30070701', '30080701', '300500', '300600', '300700', '300800']) {
    assert.ok(sent.includes(frame), `Fallback must emit ${frame}`);
  }

  const nrc33 = parseBcmIoControlReply(['765037F3033'], BCM_RESP_ID);
  assert.equal(nrc33.ok, false);
  assert.equal(nrc33.nrc, 0x33);
  assert.ok(/Security access|0x33/i.test(nrc33.message));

  state.bleDevice = null;
  state.txChar = null;
  resetVehicleSession();
}

console.log('6. Testing Vehicle Control Studio DOM, CSS & Precache Parity...');
{
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

  const vctrlPos = html.indexOf('id="acc-vctrl"');
  const buyerPos = html.indexOf('id="acc-buyer"');
  assert.ok(vctrlPos > 0 && buyerPos > vctrlPos, 'Vehicle Control Studio must sit at top of Tools tab above Buyer Report');
  for (const id of ['vcStage', 'vcWinSlider', 'vcZoneRow', 'vcStopAllBtn', 'vcCompatDetails']) {
    assert.ok(html.includes(`id="${id}"`), `index.html missing #${id}`);
  }
  for (const rule of ['.vc-stage', '.vc-hotspot', '.vc-win-slider', '@keyframes vcHazardBlink', '@keyframes vcHornPulse']) {
    assert.ok(css.includes(rule), `styles.css missing ${rule}`);
  }
  assert.ok(sw.includes('./js/vehicle-controls.js'), 'sw.js must precache ./js/vehicle-controls.js');
}

console.log('ALL VEHICLE CONTROL STUDIO TESTS PASSED!');
