// LeafPulse v8.0 — BLE Transport (Web Bluetooth + Capacitor Native Abstraction),
// Bus Mutex, Adapter Silicon Detection (STN/vLinker/OBDLink), & Raw CAN Ring Buffer

import {
  LBC_REQ_ID,
  LBC_RESP_ID,
  KNOWN_PROFILES,
  OBD_BLE_SERVICES,
  RAW_CAN_LOG_MAX,
  state,
  uiHooks,
  storageGet,
  sleep,
  isBleConnected
} from './state.js';

const textDecoder = new TextDecoder('ascii');
const textEncoder = new TextEncoder();

// --- Capacitor Native BLE Detection & Thin Adapter ---
export function isNativeCapacitorBle() {
  return Boolean(
    typeof window !== 'undefined' &&
    window.Capacitor &&
    typeof window.Capacitor.isNativePlatform === 'function' &&
    window.Capacitor.isNativePlatform() &&
    window.Capacitor.Plugins &&
    window.Capacitor.Plugins.BluetoothLe
  );
}

export function getTransportPlatformLabel() {
  return isNativeCapacitorBle() ? 'Capacitor Native BLE' : 'Web Bluetooth';
}

function toFullUuid(u) {
  if (typeof u === 'number') {
    return `0000${u.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;
  }
  const s = String(u).toLowerCase();
  if (s.length === 4) return `0000${s}-0000-1000-8000-00805f9b34fb`;
  return s;
}

// Wraps @capacitor-community/bluetooth-le into the standard Web Bluetooth device/characteristic shape
// so decoders.js, diagnostics.js, reports.js, and ui.js require zero changes under Capacitor.
async function openCapacitorScannerPicker() {
  const ble = window.Capacitor.Plugins.BluetoothLe;
  await ble.initialize({ androidNeverForLocation: true });
  const dev = await ble.requestDevice({
    optionalServices: OBD_BLE_SERVICES.map(toFullUuid)
  });
  const listeners = new Set();
  let connected = false;
  const wrapped = {
    id: dev.deviceId,
    name: dev.name || 'OBD-II BLE',
    _capacitor: true,
    addEventListener(evt, fn) { if (evt === 'gattserverdisconnected') listeners.add(fn); },
    removeEventListener(evt, fn) { if (evt === 'gattserverdisconnected') listeners.delete(fn); },
    gatt: {
      get connected() { return connected; },
      async connect() {
        await ble.connect({ deviceId: dev.deviceId }, () => {
          connected = false;
          for (const fn of listeners) { try { fn(); } catch (e) {} }
        });
        connected = true;
        return {
          _capacitor: true,
          deviceId: dev.deviceId,
          async getPrimaryService(svcUuid) {
            const fullSvc = toFullUuid(svcUuid);
            const { services } = await ble.getServices({ deviceId: dev.deviceId });
            const found = (services || []).find(s => String(s.uuid).toLowerCase() === fullSvc);
            if (!found) throw new Error('Service not found');
            return wrapCapService(ble, dev.deviceId, found);
          },
          async getPrimaryServices() {
            const { services } = await ble.getServices({ deviceId: dev.deviceId });
            return (services || []).map(s => wrapCapService(ble, dev.deviceId, s));
          }
        };
      },
      disconnect() {
        connected = false;
        ble.disconnect({ deviceId: dev.deviceId }).catch(() => {});
      }
    }
  };
  return wrapped;
}

function wrapCapService(ble, deviceId, svc) {
  const makeChar = (ch) => {
    const notifyFns = new Set();
    const props = ch.properties || {};
    return {
      uuid: ch.uuid,
      properties: {
        notify: Boolean(props.notify),
        indicate: Boolean(props.indicate),
        write: Boolean(props.write),
        writeWithoutResponse: Boolean(props.writeWithoutResponse)
      },
      addEventListener(evt, fn) { if (evt === 'characteristicvaluechanged') notifyFns.add(fn); },
      removeEventListener(evt, fn) { if (evt === 'characteristicvaluechanged') notifyFns.delete(fn); },
      async startNotifications() {
        await ble.startNotifications({ deviceId, service: svc.uuid, characteristic: ch.uuid }, (val) => {
          const dv = val instanceof DataView ? val : new DataView(val.buffer || val);
          for (const fn of notifyFns) fn({ target: { value: dv } });
        });
      },
      async stopNotifications() {
        await ble.stopNotifications({ deviceId, service: svc.uuid, characteristic: ch.uuid });
      },
      async writeValueWithoutResponse(slice) {
        const dv = new DataView(slice.buffer, slice.byteOffset, slice.byteLength);
        await ble.writeWithoutResponse({ deviceId, service: svc.uuid, characteristic: ch.uuid, value: dv });
      },
      async writeValueWithResponse(slice) {
        const dv = new DataView(slice.buffer, slice.byteOffset, slice.byteLength);
        await ble.write({ deviceId, service: svc.uuid, characteristic: ch.uuid, value: dv });
      }
    };
  };
  return {
    uuid: svc.uuid,
    async getCharacteristic(chUuid) {
      const fullCh = toFullUuid(chUuid);
      const found = (svc.characteristics || []).find(c => String(c.uuid).toLowerCase() === fullCh);
      if (!found) throw new Error('Characteristic not found');
      return makeChar(found);
    },
    async getCharacteristics() {
      return (svc.characteristics || []).map(makeChar);
    }
  };
}

// --- Single-flight BLE Bus Mutex ---
let busQueue = Promise.resolve();
export function withBusLock(fn) {
  const next = busQueue.then(fn, fn);
  busQueue = next.catch(() => {});
  return next;
}

// --- Raw CAN / ELM327 120-Entry Ring Buffer ---
function formatTimestamp() {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function pushRawCanLog(dir, text) {
  const payload = String(text ?? '')
    .replace(/[\r\n]+/g, ' | ')
    .trim();
  const entry = `[${formatTimestamp()}] ${dir}: ${payload || '(empty)'}`;
  state.rawCanLog.push(entry);
  while (state.rawCanLog.length > RAW_CAN_LOG_MAX) {
    state.rawCanLog.shift();
  }
  uiHooks.onRawCanLog();
  return entry;
}

export function clearRawCanLogBuffer() {
  state.rawCanLog.length = 0;
  uiHooks.onRawCanLog();
}

export function clearPendingCommand(reason = 'Aborted') {
  if (state.pendingTimer) {
    clearTimeout(state.pendingTimer);
    state.pendingTimer = null;
  }
  const rej = state.pendingReject;
  state.pendingResolve = null;
  state.pendingReject = null;
  if (rej) {
    try { rej(new Error(reason)); } catch (e) {}
  }
  const sRes = state.sniffResolve;
  state.sniffResolve = null;
  state.sniffTargetId = null;
  if (sRes) {
    try { sRes(null); } catch (e) {}
  }
  state.rxBuffer = '';
  state.pausedForTask = false;
}

export function onBleNotify(event) {
  const chunk = textDecoder.decode(event.target.value);
  state.rxBuffer += chunk;
  if (state.sniffTargetId && state.sniffResolve) {
    const lines = state.rxBuffer.split(/[\r\n]+/);
    for (const raw of lines) {
      const clean = raw.trim().toUpperCase().replace(/\s+/g, '');
      if (clean.startsWith(state.sniffTargetId) && clean.length >= 11) {
        const res = state.sniffResolve;
        state.sniffResolve = null;
        state.sniffTargetId = null;
        res(clean);
        break;
      }
    }
  }
  if (state.rxBuffer.includes('>') && state.pendingResolve) {
    const out = state.rxBuffer.replace(/>/g, '').trim();
    state.rxBuffer = '';
    clearTimeout(state.pendingTimer);
    state.pendingTimer = null;
    const res = state.pendingResolve;
    state.pendingResolve = null;
    state.pendingReject = null;
    res(out);
  }
}

export async function writeChunkSafe(slice) {
  if (!state.txChar) throw new Error('No TX characteristic');
  if (state.txChar.properties && state.txChar.properties.writeWithoutResponse && typeof state.txChar.writeValueWithoutResponse === 'function') {
    try {
      await state.txChar.writeValueWithoutResponse(slice);
      return;
    } catch (e) {}
  }
  if (typeof state.txChar.writeValueWithResponse === 'function') {
    await state.txChar.writeValueWithResponse(slice);
  } else {
    await state.txChar.writeValue(slice);
  }
}

export async function sendCmd(cmd, timeoutMs = 5000) {
  if (!state.txChar || !isBleConnected()) throw new Error('Not connected');
  state.rxBuffer = '';
  pushRawCanLog('TX', cmd || '<CR>');

  const waitReply = new Promise((resolve, reject) => {
    state.pendingResolve = (out) => {
      pushRawCanLog('RX', out || '(empty)');
      resolve(out);
    };
    state.pendingReject = reject;
    state.pendingTimer = setTimeout(() => {
      state.pendingResolve = null;
      state.pendingReject = null;
      state.pendingTimer = null;
      pushRawCanLog('ERR', `Timeout on ${cmd || 'CR'} (${timeoutMs}ms)`);
      reject(new Error(`Timeout on ${cmd || 'CR'}`));
    }, timeoutMs);
  });

  const payload = textEncoder.encode(cmd + '\r');
  try {
    for (let i = 0; i < payload.length; i += 16) {
      await writeChunkSafe(payload.slice(i, i + 16));
      if (i + 16 < payload.length) await sleep(state.adapterInfo.isFastStn ? 8 : 18);
    }
  } catch (err) {
    if (state.pendingTimer) {
      clearTimeout(state.pendingTimer);
      state.pendingTimer = null;
    }
    state.pendingResolve = null;
    state.pendingReject = null;
    pushRawCanLog('ERR', `TX write failed (${cmd || 'CR'}): ${err.message}`);
    throw err;
  }

  return waitReply;
}

// Wait an additional read window for delayed follow-up replies (e.g. 54 after 7F 14 78 Response Pending)
export async function waitForDelayedReply(timeoutMs = 2500) {
  if (!isBleConnected()) return [];
  if (state.rxBuffer.trim()) {
    const immediate = state.rxBuffer.replace(/>/g, '').trim();
    if (state.rxBuffer.includes('>')) {
      state.rxBuffer = '';
      pushRawCanLog('RX', immediate);
      return immediate.split(/[\r\n]+/).filter(Boolean);
    }
  }
  return new Promise((resolve) => {
    const prevBuf = state.rxBuffer;
    state.pendingResolve = (out) => {
      pushRawCanLog('RX', out || '(empty)');
      resolve(out ? out.split(/[\r\n]+/).filter(Boolean) : []);
    };
    state.pendingReject = () => resolve([]);
    state.pendingTimer = setTimeout(() => {
      state.pendingResolve = null;
      state.pendingReject = null;
      state.pendingTimer = null;
      const tail = state.rxBuffer.replace(/>/g, '').trim();
      state.rxBuffer = '';
      if (tail && tail !== prevBuf.trim()) {
        pushRawCanLog('RX', tail);
        resolve(tail.split(/[\r\n]+/).filter(Boolean));
      } else {
        resolve([]);
      }
    }, timeoutMs);
  });
}

// --- Adapter Silicon Detection (STN / vLinker / OBDLink vs LELink / ELM327) ---
export function classifyAdapterSilicon(atiResp = '', stiResp = '', devName = '') {
  const cleanAti = String(atiResp || '').replace(/\r|\n/g, ' ').trim();
  const cleanSti = String(stiResp || '').replace(/\r|\n/g, ' ').trim();
  const combined = `${cleanSti} ${cleanAti} ${devName}`.toUpperCase();
  const stiValid = cleanSti && !/\?|ERROR|STOPPED/.test(cleanSti);

  if ((stiValid && /STN\d{3,4}|VLINKER|OBDLINK/i.test(cleanSti)) || /STN11|STN21|STN22|VLINKER|OBDLINK/i.test(combined)) {
    const label = stiValid ? cleanSti.slice(0, 32) : (cleanAti.slice(0, 32) || 'STN / vLinker Fast');
    return {
      chip: 'STN',
      label,
      isFastStn: true,
      downgraded: false,
      fcStMin: '08',
      cmdDelayMs: 10,
      pollTargetMs: 160,
      rawAti: cleanAti,
      rawSti: stiValid ? cleanSti : ''
    };
  }

  if (/LELINK/i.test(combined)) {
    return {
      chip: 'LELINK',
      label: 'LELink² (ELM327)',
      isFastStn: false,
      downgraded: false,
      fcStMin: '20',
      cmdDelayMs: 30,
      pollTargetMs: 400,
      rawAti: cleanAti,
      rawSti: ''
    };
  }

  return {
    chip: 'ELM327',
    label: cleanAti ? cleanAti.slice(0, 32) : 'ELM327 / Standard',
    isFastStn: false,
    downgraded: false,
    fcStMin: '20',
    cmdDelayMs: 30,
    pollTargetMs: 400,
    rawAti: cleanAti,
    rawSti: ''
  };
}

// Runtime safety fallback: if an STN-classified adapter drops 2 consecutive 2102 96-cell bursts,
// step flow control back down to proven 30 00 20 spacing and log the downgrade.
export async function downgradeStnFlowControl(reason = '2 consecutive 2102 drops') {
  if (!state.adapterInfo.isFastStn) return false;
  state.adapterInfo.isFastStn = false;
  state.adapterInfo.downgraded = true;
  state.adapterInfo.fcStMin = '20';
  state.adapterInfo.cmdDelayMs = 30;
  state.adapterInfo.pollTargetMs = 400;
  state.stnCellDropStreak = 0;

  pushRawCanLog('ERR', `STN fast FC auto-downgraded to AT FC SD 30 00 20 (${reason})`);
  try {
    if (isBleConnected()) await sendCmd('AT FC SD 30 00 20', 1200);
  } catch (e) {}
  uiHooks.renderAdapterInfo();
  uiHooks.logNote('STN fast flow-control stepped down to safe 30 00 20 spacing for reliable 96-cell bursts.');
  return true;
}

export async function restoreLbcBus() {
  const stMin = state.adapterInfo.isFastStn ? '08' : '20';
  await sendCmd(`AT SH ${LBC_REQ_ID}`, 1200);
  await sendCmd(`AT CRA ${LBC_RESP_ID}`, 1200);
  await sendCmd('AT CFC1', 1200);
  await sendCmd(`AT FC SH ${LBC_REQ_ID}`, 1200);
  await sendCmd(`AT FC SD 30 00 ${stMin}`, 1200);
  await sendCmd('AT FC SM 1', 1200);
}

// Prompt-safe AT MA sniff: never wipes an already-arrived '>' and clears timeout on early match
export async function sniffCanFrame(canId, timeoutMs = 280) {
  try {
    await sendCmd(`AT CRA ${canId}`, 1000);
    state.rxBuffer = '';
    let sniffTimer = null;
    const framePromise = new Promise((resolve) => {
      state.sniffTargetId = canId;
      const done = (val) => {
        if (sniffTimer) {
          clearTimeout(sniffTimer);
          sniffTimer = null;
        }
        if (state.sniffResolve === done) {
          state.sniffResolve = null;
          state.sniffTargetId = null;
        }
        resolve(val);
      };
      state.sniffResolve = done;
      sniffTimer = setTimeout(() => done(null), timeoutMs);
    });
    await writeChunkSafe(textEncoder.encode('AT MA\r'));
    const frame = await framePromise;

    if (!state.rxBuffer.includes('>')) {
      const waitPrompt = new Promise((resolve) => {
        state.pendingResolve = resolve;
        state.pendingReject = () => resolve('');
        state.pendingTimer = setTimeout(() => {
          state.pendingResolve = null;
          state.pendingReject = null;
          state.pendingTimer = null;
          resolve('');
        }, 450);
      });
      await writeChunkSafe(textEncoder.encode('\r'));
      await waitPrompt;
    }
    state.rxBuffer = '';
    try { await sendCmd('AT', 800); } catch (e) {}
    return frame;
  } catch (e) {
    state.sniffResolve = null;
    state.sniffTargetId = null;
    state.rxBuffer = '';
    try { await sendCmd('AT', 800); } catch (err) {}
    return null;
  }
}

export function parseHexBytes(frame, idLen = 3) {
  if (!frame || frame.length < idLen + 2) return [];
  const hex = frame.slice(idLen);
  const bytes = [];
  for (let i = 0; i + 1 < hex.length; i += 2) {
    const b = parseInt(hex.slice(i, i + 2), 16);
    if (!Number.isNaN(b)) bytes.push(b);
  }
  return bytes;
}

export async function initCan() {
  const cmds = [
    'AT PC',
    'AT WS',
    'AT E0',
    'AT L0',
    'AT S0',
    'AT H1',
    'AT AL',
    'AT CAF1',
    'AT SP 6',
    `AT SH ${LBC_REQ_ID}`,
    `AT CRA ${LBC_RESP_ID}`,
    'AT CFC1',
    `AT FC SH ${LBC_REQ_ID}`,
    'AT FC SD 30 00 20',
    'AT FC SM 1',
    'AT ST FF'
  ];
  for (const c of cmds) {
    if (!isBleConnected()) throw new Error('Disconnected during init');
    uiHooks.logNote(`Init: ${c}...`);
    await sendCmd(c, 3000);
    await sleep(30);
  }

  // Classify adapter silicon (AT I / ST I) with clone-safe recovery if ST I stalls or errors
  let ati = '';
  let sti = '';
  try { ati = await sendCmd('AT I', 1200); } catch (e) {}
  if (ati && isBleConnected()) {
    try {
      sti = await sendCmd('ST I', 800);
      if (/ERROR|STOPPED|CAN ERROR/i.test(sti)) {
        try { await sendCmd('AT', 800); } catch (e) {}
        await restoreLbcBus();
        sti = '';
      }
    } catch (e) {
      // Budget clone stalled on ST I — resync prompt & restore LBC headers cleanly
      try { await sendCmd('AT', 800); } catch (err) {}
      try { await restoreLbcBus(); } catch (err) {}
    }
  }

  const devName = (state.bleDevice && state.bleDevice.name) || '';
  state.adapterInfo = classifyAdapterSilicon(ati, sti, devName);
  state.stnCellDropStreak = 0;

  if (state.adapterInfo.isFastStn) {
    try {
      await sendCmd('AT FC SD 30 00 08', 1200);
      await sleep(10);
    } catch (e) {
      await downgradeStnFlowControl('AT FC SD 30 00 08 rejected');
    }
  }
  uiHooks.renderAdapterInfo();
}

export async function queryLbc(pid, timeoutMs = 5000) {
  try {
    const resp = await sendCmd(pid, timeoutMs);
    if (!resp || /NO DATA|ERROR|BUFFER FULL|CAN ERROR|STOPPED|\?/.test(resp)) {
      throw new Error(resp || 'Empty');
    }
    return resp.split(/[\r\n]+/);
  } catch (err) {
    return [];
  }
}

export async function bindBestProfile(server) {
  for (const prof of KNOWN_PROFILES) {
    try {
      const svc = await server.getPrimaryService(prof.service);
      const r = await svc.getCharacteristic(prof.rx);
      const t = (prof.tx === prof.rx) ? r : await svc.getCharacteristic(prof.tx);
      if ((r.properties.notify || r.properties.indicate) && (t.properties.write || t.properties.writeWithoutResponse)) {
        return { rx: r, tx: t, label: prof.name };
      }
    } catch (e) {}
  }
  const services = await server.getPrimaryServices();
  for (const svc of services) {
    const chars = await svc.getCharacteristics();
    let candRx = null, candTx = null;
    for (const ch of chars) {
      if ((ch.properties.notify || ch.properties.indicate) && !candRx) candRx = ch;
      if ((ch.properties.writeWithoutResponse || ch.properties.write) && !candTx) candTx = ch;
    }
    if (candRx && candTx) {
      return { rx: candRx, tx: candTx, label: `Auto (${svc.uuid.slice(4, 8).toUpperCase()})` };
    }
  }
  throw new Error('No compatible OBD UART service found.');
}

export async function openFilteredScannerPicker() {
  uiHooks.setStatus('SCANNING');
  if (isNativeCapacitorBle()) {
    uiHooks.logNote('Opening native BLE scanner—tap your OBD dongle...');
    return openCapacitorScannerPicker();
  }
  uiHooks.logNote('Opening filtered scanner—tap your OBD dongle...');
  return navigator.bluetooth.requestDevice({
    filters: [
      { namePrefix: 'LELink' }, { namePrefix: 'OBD' }, { namePrefix: 'Vgate' },
      { namePrefix: 'IOS-Vlink' }, { namePrefix: 'vLinker' }, { namePrefix: 'OBDLink' },
      { services: [0xffe0] }, { services: [0xfff0] }
    ],
    optionalServices: OBD_BLE_SERVICES
  }).catch(() => navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: OBD_BLE_SERVICES }));
}

export async function findPermittedDevice() {
  if (isNativeCapacitorBle()) return null;
  if (typeof navigator === 'undefined' || !navigator.bluetooth || typeof navigator.bluetooth.getDevices !== 'function') {
    return null;
  }
  try {
    const permitted = await navigator.bluetooth.getDevices();
    if (!permitted || !permitted.length) return null;
    const savedId = storageGet('lp_last_dev_id');
    return (savedId && permitted.find(d => d.id === savedId)) || permitted[0];
  } catch (e) {
    return null;
  }
}

export async function acquireWakeLock() {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
  try {
    state.wakeLock = await navigator.wakeLock.request('screen');
    uiHooks.setWakeBadge(true);
    state.wakeLock.addEventListener('release', () => uiHooks.setWakeBadge(false));
  } catch (e) {}
}

export function releaseWakeLock() {
  if (state.wakeLock) {
    try { state.wakeLock.release(); } catch (e) {}
    state.wakeLock = null;
  }
  uiHooks.setWakeBadge(false);
}
