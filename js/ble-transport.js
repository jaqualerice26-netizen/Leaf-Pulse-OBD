// LeafPulse v9.0 — Native Multi-Transport Layer:
//   1) Native BLE (@capacitor-community/bluetooth-le with Android HIGH priority + RSSI scan + direct auto-reconnect)
//   2) Native Bluetooth Classic SPP / RFCOMM (LeafNativeTransport: OBDLink LX/MX+, BAFX, Konnwei, ELM327 BT 2.0/3.0)
//   3) Native Wi-Fi ELM327 Raw TCP Socket (LeafNativeTransport: 192.168.0.10:35000 / custom IP:Port)
//   4) Web Bluetooth fallback when opened in Chrome browser
// Plus: Single-flight bus mutex, STN silicon detection & auto-fallback, native Keep-Screen-On & FileProvider Share.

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

const HEX_LOWER = new Array(256);
const DIGITS2 = new Array(100);
for (let i = 0; i < 256; i++) HEX_LOWER[i] = (i < 16 ? '0' : '') + i.toString(16);
for (let i = 0; i < 100; i++) DIGITS2[i] = (i < 10 ? '0' : '') + i;

function hexNibble(code) {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}

// --- Native Capacitor Plugin Bridges ---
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

export function getNativeTransportPlugin() {
  if (
    typeof window !== 'undefined' &&
    window.Capacitor &&
    typeof window.Capacitor.isNativePlatform === 'function' &&
    window.Capacitor.isNativePlatform() &&
    window.Capacitor.Plugins &&
    window.Capacitor.Plugins.LeafNativeTransport
  ) {
    return window.Capacitor.Plugins.LeafNativeTransport;
  }
  return null;
}

export function hasNativeMultiTransport() {
  return Boolean(getNativeTransportPlugin());
}

export function getTransportPlatformLabel() {
  const mode = state.bleDevice && state.bleDevice._transportKind;
  if (mode === 'classic') return 'Native BT Classic (SPP)';
  if (mode === 'wifi') return 'Native Wi-Fi TCP';
  if (isNativeCapacitorBle()) return 'Native Capacitor BLE';
  return 'Web Bluetooth';
}

function toFullUuid(u) {
  if (typeof u === 'number') {
    return `0000${u.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;
  }
  const s = String(u).toLowerCase();
  if (s.length === 4) return `0000${s}-0000-1000-8000-00805f9b34fb`;
  return s;
}

// @capacitor-community/bluetooth-le raw bridge (Conversion.kt) expects space-separated
// 2-char hex strings for write/writeWithoutResponse and emits unspaced hex strings in notifications.
export function bytesToBleHexString(input) {
  if (!input) return '';
  let view;
  if (input instanceof Uint8Array) {
    view = input;
  } else if (ArrayBuffer.isView(input)) {
    view = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  } else if (input instanceof ArrayBuffer) {
    view = new Uint8Array(input);
  } else {
    return '';
  }
  const len = view.length;
  if (!len) return '';
  let out = HEX_LOWER[view[0]];
  for (let i = 1; i < len; i++) {
    out += ' ' + HEX_LOWER[view[i]];
  }
  return out;
}

export function bleHexStringToDataView(input) {
  if (!input) return new DataView(new ArrayBuffer(0));
  if (input instanceof DataView) return input;
  if (ArrayBuffer.isView(input)) {
    return new DataView(input.buffer, input.byteOffset, input.byteLength);
  }
  if (input instanceof ArrayBuffer) {
    return new DataView(input);
  }
  if (typeof input === 'string') {
    const slen = input.length;
    const bytes = new Uint8Array(slen >> 1);
    let hi = -1;
    let outLen = 0;
    for (let i = 0; i < slen; i++) {
      const nib = hexNibble(input.charCodeAt(i));
      if (nib < 0) continue;
      if (hi < 0) {
        hi = nib;
      } else {
        bytes[outLen++] = (hi << 4) | nib;
        hi = -1;
      }
    }
    return outLen === bytes.length
      ? new DataView(bytes.buffer)
      : new DataView(bytes.slice(0, outLen).buffer);
  }
  return new DataView(new ArrayBuffer(0));
}

// --- Native Capacitor BLE Wrapper (with Android HIGH Connection Priority & Raw Bridge Listeners) ---
let capBleInitialized = false;
async function ensureCapBleInit() {
  const ble = window.Capacitor.Plugins.BluetoothLe;
  if (!capBleInitialized) {
    await ble.initialize({ androidNeverForLocation: true });
    capBleInitialized = true;
  }
  if (typeof ble.isEnabled === 'function') {
    const res = await ble.isEnabled().catch(() => ({ value: true }));
    if (res && res.value === false) {
      if (typeof ble.requestEnable === 'function') {
        await ble.requestEnable().catch(() => {});
      }
      const after = await ble.isEnabled().catch(() => ({ value: false }));
      if (!after || after.value === false) {
        throw new Error('Bluetooth is turned off — please enable Bluetooth.');
      }
    }
  }
  return ble;
}

export async function isNativeBleLocationEnabled() {
  if (!isNativeCapacitorBle()) return true;
  const ble = window.Capacitor.Plugins.BluetoothLe;
  if (typeof ble.isLocationEnabled !== 'function') return true;
  try {
    const res = await ble.isLocationEnabled();
    return res ? Boolean(res.value) : true;
  } catch (e) {
    return true;
  }
}

export async function openNativeLocationSettings() {
  if (!isNativeCapacitorBle()) return;
  const ble = window.Capacitor.Plugins.BluetoothLe;
  if (typeof ble.openLocationSettings === 'function') {
    await ble.openLocationSettings().catch(() => {});
  }
}

export function wrapCapacitorBleDevice(dev) {
  const ble = window.Capacitor.Plugins.BluetoothLe;
  const listeners = new Set();
  let connected = false;
  let discHandle = null;

  const detachDisconnectListener = async () => {
    if (discHandle) {
      try { await discHandle.remove(); } catch (e) {}
      discHandle = null;
    }
  };

  return {
    id: dev.deviceId,
    name: dev.name || 'OBD-II BLE',
    _capacitor: true,
    _transportKind: 'ble',
    addEventListener(evt, fn) { if (evt === 'gattserverdisconnected') listeners.add(fn); },
    removeEventListener(evt, fn) { if (evt === 'gattserverdisconnected') listeners.delete(fn); },
    gatt: {
      get connected() { return connected; },
      async connect(opts = {}) {
        await ensureCapBleInit();
        await detachDisconnectListener();
        discHandle = await ble.addListener(`disconnected|${dev.deviceId}`, () => {
          connected = false;
          detachDisconnectListener();
          for (const fn of listeners) { try { fn(); } catch (e) {} }
        });
        const timeoutMs = Number(opts && opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 5200;
        try {
          await ble.connect({ deviceId: dev.deviceId, timeout: timeoutMs });
        } catch (err) {
          connected = false;
          await detachDisconnectListener();
          try { await ble.disconnect({ deviceId: dev.deviceId }); } catch (e) {}
          throw err;
        }
        connected = true;
        // Request Android HIGH BLE connection priority (11.25–15ms interval vs 30–50ms default)
        try {
          if (typeof ble.requestConnectionPriority === 'function') {
            await ble.requestConnectionPriority({ deviceId: dev.deviceId, connectionPriority: 1 });
          }
        } catch (e) {}
        let mtuChunkSize = 20;
        try {
          if (typeof ble.getMtu === 'function') {
            const mtuRes = await ble.getMtu({ deviceId: dev.deviceId });
            const mtu = Number(mtuRes && mtuRes.value);
            if (mtu > 23) mtuChunkSize = Math.min(128, mtu - 3);
          }
        } catch (e) {}
        return {
          _capacitor: true,
          deviceId: dev.deviceId,
          async getPrimaryService(svcUuid) {
            const fullSvc = toFullUuid(svcUuid);
            const { services } = await ble.getServices({ deviceId: dev.deviceId });
            const found = (services || []).find(s => toFullUuid(s.uuid) === fullSvc);
            if (!found) throw new Error('Service not found');
            return wrapCapService(ble, dev.deviceId, found, mtuChunkSize);
          },
          async getPrimaryServices() {
            const { services } = await ble.getServices({ deviceId: dev.deviceId });
            return (services || []).map(s => wrapCapService(ble, dev.deviceId, s, mtuChunkSize));
          }
        };
      },
      disconnect() {
        connected = false;
        detachDisconnectListener();
        ble.disconnect({ deviceId: dev.deviceId }).catch(() => {});
      }
    }
  };
}

function wrapCapService(ble, deviceId, svc, mtuChunkSize = 20) {
  const svcUuid = toFullUuid(svc.uuid);
  const makeChar = (ch) => {
    const chUuid = toFullUuid(ch.uuid);
    const notifyFns = new Set();
    const props = ch.properties || {};
    let notifyHandle = null;
    const detachNotify = async () => {
      if (notifyHandle) {
        try { await notifyHandle.remove(); } catch (e) {}
        notifyHandle = null;
      }
    };
    return {
      uuid: chUuid,
      _nativeBle: true,
      _mtuChunkSize: mtuChunkSize,
      properties: {
        notify: Boolean(props.notify),
        indicate: Boolean(props.indicate),
        write: Boolean(props.write),
        writeWithoutResponse: Boolean(props.writeWithoutResponse)
      },
      addEventListener(evt, fn) { if (evt === 'characteristicvaluechanged') notifyFns.add(fn); },
      removeEventListener(evt, fn) { if (evt === 'characteristicvaluechanged') notifyFns.delete(fn); },
      async startNotifications() {
        await detachNotify();
        const key = `notification|${deviceId}|${svcUuid}|${chUuid}`;
        notifyHandle = await ble.addListener(key, (ev) => {
          const rawVal = ev && ev.value !== undefined ? ev.value : ev;
          const dv = bleHexStringToDataView(rawVal);
          for (const fn of notifyFns) fn({ target: { value: dv } });
        });
        try {
          await ble.startNotifications({ deviceId, service: svcUuid, characteristic: chUuid });
        } catch (err) {
          await detachNotify();
          throw err;
        }
      },
      async stopNotifications() {
        await detachNotify();
        await ble.stopNotifications({ deviceId, service: svcUuid, characteristic: chUuid });
      },
      async writeValueWithoutResponse(slice) {
        const value = bytesToBleHexString(slice);
        await ble.writeWithoutResponse({ deviceId, service: svcUuid, characteristic: chUuid, value });
      },
      async writeValueWithResponse(slice) {
        const value = bytesToBleHexString(slice);
        await ble.write({ deviceId, service: svcUuid, characteristic: chUuid, value });
      }
    };
  };
  return {
    uuid: svcUuid,
    async getCharacteristic(chUuid) {
      const fullCh = toFullUuid(chUuid);
      const found = (svc.characteristics || []).find(c => toFullUuid(c.uuid) === fullCh);
      if (!found) throw new Error('Characteristic not found');
      return makeChar(found);
    },
    async getCharacteristics() {
      return (svc.characteristics || []).map(makeChar);
    }
  };
}

// Live in-app native BLE RSSI scanner (registers raw Capacitor onScanResult event listener)
export async function scanNativeBleDevices(onFound, durationMs = 6000) {
  if (!isNativeCapacitorBle()) throw new Error('Native BLE scan requires Android/iOS app');
  const ble = await ensureCapBleInit();
  const seen = new Map();
  let stopped = false;
  let scanHandle = null;
  let timeoutId = null;

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    if (timeoutId) { clearTimeout(timeoutId); timeoutId = null; }
    if (scanHandle) {
      try { await scanHandle.remove(); } catch (e) {}
      scanHandle = null;
    }
    try { await ble.stopLEScan(); } catch (e) {}
  };

  scanHandle = await ble.addListener('onScanResult', (result) => {
    if (stopped || !result || !result.device || !result.device.deviceId) return;
    const id = result.device.deviceId;
    const prev = seen.get(id);
    const rawName = (result.localName || result.device.name || '').trim();
    const name = rawName || (prev && prev.name && !prev.unnamed ? prev.name : '');
    const rssi = typeof result.rssi === 'number' ? result.rssi : -99;
    const svcUuids = (result.uuids || []).map(u => String(u).toLowerCase());
    const hasObdSvc = Boolean(prev && prev.hasObdSvc) || svcUuids.some(u =>
      u.includes('ffe0') || u.includes('fff0') || u.includes('18f0') || u.includes('6e400001') || u.includes('49535343')
    );
    const upper = name.toUpperCase();
    const likelyObd = hasObdSvc || Boolean(prev && prev.likelyObd) ||
      /LELINK|OBD|VLINK|V-LINK|VGATE|ELM|CARISTA|VEEPEAK|IOS-VLINK|SCAN|VIECAR/.test(upper);

    if (!name && !hasObdSvc && rssi < -75) return;

    const item = {
      deviceId: id,
      name: name || `BLE Adapter (${id.slice(-5)})`,
      unnamed: !name,
      hasObdSvc,
      rssi,
      likelyObd
    };
    seen.set(id, item);
    if (onFound) onFound(Array.from(seen.values()));
  });

  try {
    await ble.requestLEScan({ allowDuplicates: true, scanMode: 2 });
  } catch (err) {
    await stop();
    throw err;
  }

  timeoutId = setTimeout(() => { stop(); }, durationMs);
  return stop;
}

export async function connectNativeBleById(deviceId, name) {
  if (!isNativeCapacitorBle()) throw new Error('Native BLE requires Android/iOS app');
  await ensureCapBleInit();
  return wrapCapacitorBleDevice({ deviceId, name: name || 'Saved OBD BLE' });
}

// Fast low-latency targeted scan burst (~1.3s) to prime Android BLE controller cache
// when reconnecting after car entry, screen lock, or moving RF handoffs.
export async function primeNativeBleDevice(targetDeviceId, durationMs = 1350) {
  if (!isNativeCapacitorBle()) return false;
  let ble;
  try { ble = await ensureCapBleInit(); } catch (e) { return false; }

  return new Promise((resolve) => {
    let settled = false;
    let handle = null;
    let timer = null;
    const finish = async (found) => {
      if (settled) return;
      settled = true;
      if (timer) { clearTimeout(timer); timer = null; }
      if (handle) { try { await handle.remove(); } catch (e) {} handle = null; }
      try { await ble.stopLEScan(); } catch (e) {}
      resolve(found);
    };

    ble.addListener('onScanResult', (result) => {
      if (settled || !result || !result.device) return;
      const id = result.device.deviceId;
      if (targetDeviceId && id === targetDeviceId) {
        finish(true);
      }
    }).then((h) => {
      handle = h;
      if (settled) { try { h.remove(); } catch (e) {} return; }
      ble.requestLEScan({ allowDuplicates: true, scanMode: 2 }).catch(() => finish(false));
    }).catch(() => finish(false));

    timer = setTimeout(() => finish(false), Math.max(450, durationMs));
  });
}

// Native Android Foreground Service & Battery Exemption Bridges
export async function startNativeBackgroundService(title, text) {
  const plugin = getNativeTransportPlugin();
  if (!plugin || typeof plugin.startBackgroundService !== 'function') return { started: false };
  try {
    return await plugin.startBackgroundService({ title, text });
  } catch (e) {
    return { started: false };
  }
}

export async function updateNativeServiceStatus(title, text) {
  const plugin = getNativeTransportPlugin();
  if (!plugin || typeof plugin.updateServiceStatus !== 'function') return;
  try {
    await plugin.updateServiceStatus({ title, text });
  } catch (e) {}
}

export async function stopNativeBackgroundService() {
  const plugin = getNativeTransportPlugin();
  if (!plugin || typeof plugin.stopBackgroundService !== 'function') return;
  try {
    await plugin.stopBackgroundService();
  } catch (e) {}
}

export async function getNativePowerStatus() {
  const plugin = getNativeTransportPlugin();
  if (!plugin || typeof plugin.getPowerStatus !== 'function') return { ignoringBatteryOptimizations: true };
  try {
    return await plugin.getPowerStatus();
  } catch (e) {
    return { ignoringBatteryOptimizations: true };
  }
}

export async function requestNativeBatteryExemption() {
  const plugin = getNativeTransportPlugin();
  if (!plugin || typeof plugin.requestBatteryExemption !== 'function') return;
  try {
    await plugin.requestBatteryExemption();
  } catch (e) {}
}

// --- Native Bluetooth Classic SPP & Wi-Fi ELM327 TCP Virtual Device Wrapper ---
function createNativeSocketDevice(kind, id, displayName, connectFn) {
  const plugin = getNativeTransportPlugin();
  if (!plugin) throw new Error('Native Android transport plugin unavailable');

  const disconnectListeners = new Set();
  const notifyListeners = new Set();
  let connected = false;
  let rxHandle = null;
  let discHandle = null;

  const detachPluginListeners = async () => {
    if (rxHandle) { try { await rxHandle.remove(); } catch (e) {} rxHandle = null; }
    if (discHandle) { try { await discHandle.remove(); } catch (e) {} discHandle = null; }
  };

  const virtualChar = {
    _atomicStream: true,
    properties: { notify: true, write: true, writeWithoutResponse: true },
    addEventListener(evt, fn) { if (evt === 'characteristicvaluechanged') notifyListeners.add(fn); },
    removeEventListener(evt, fn) { if (evt === 'characteristicvaluechanged') notifyListeners.delete(fn); },
    async startNotifications() {
      await detachPluginListeners();
      rxHandle = await plugin.addListener('rx', (ev) => {
        if (!ev || typeof ev.data !== 'string') return;
        const bytes = textEncoder.encode(ev.data);
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        for (const fn of notifyListeners) fn({ target: { value: dv } });
      });
      discHandle = await plugin.addListener('disconnected', () => {
        connected = false;
        detachPluginListeners();
        for (const fn of disconnectListeners) { try { fn(); } catch (e) {} }
      });
    },
    async stopNotifications() {
      await detachPluginListeners();
    },
    async writeValueWithoutResponse(slice) {
      const str = typeof slice === 'string' ? slice : textDecoder.decode(slice);
      await plugin.write({ data: str });
    },
    async writeValueWithResponse(slice) {
      const str = typeof slice === 'string' ? slice : textDecoder.decode(slice);
      await plugin.write({ data: str });
    }
  };

  return {
    id,
    name: displayName,
    _capacitor: true,
    _transportKind: kind,
    _directChar: virtualChar,
    addEventListener(evt, fn) { if (evt === 'gattserverdisconnected') disconnectListeners.add(fn); },
    removeEventListener(evt, fn) { if (evt === 'gattserverdisconnected') disconnectListeners.delete(fn); },
    gatt: {
      get connected() { return connected; },
      async connect() {
        await connectFn(plugin);
        connected = true;
        return { _directChar: virtualChar, _transportKind: kind };
      },
      disconnect() {
        connected = false;
        detachPluginListeners();
        plugin.disconnect().catch(() => {});
      }
    }
  };
}

export async function listClassicObdDevices() {
  const plugin = getNativeTransportPlugin();
  if (!plugin) throw new Error('Bluetooth Classic requires the native Android app');
  const res = await plugin.listClassicDevices();
  const list = (res && Array.isArray(res.devices)) ? res.devices : [];
  return list.sort((a, b) => Number(b.likelyObd) - Number(a.likelyObd) || a.name.localeCompare(b.name));
}

export function createClassicObdDevice(address, name) {
  return createNativeSocketDevice(
    'classic',
    `classic:${address}`,
    name || 'OBD-II BT Classic',
    (plugin) => plugin.connectClassic({ address })
  );
}

export function createWifiObdDevice(host = '192.168.0.10', port = 35000) {
  const cleanHost = String(host || '192.168.0.10').trim();
  const cleanPort = parseInt(port, 10) || 35000;
  return createNativeSocketDevice(
    'wifi',
    `wifi:${cleanHost}:${cleanPort}`,
    `Wi-Fi OBD (${cleanHost}:${cleanPort})`,
    (plugin) => plugin.connectTcp({ host: cleanHost, port: cleanPort })
  );
}

// --- Native Android FileProvider Export / Share (Fixes WebView Blob Downloads) ---
export async function shareFileNative(filename, mimeType, blob, title = 'Share LeafPulse File') {
  const plugin = getNativeTransportPlugin();
  if (!plugin) return false;
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  const base64 = btoa(bin);
  await plugin.saveAndShareFile({ filename, mimeType, base64, title });
  return true;
}

// --- Single-flight BLE / Socket Bus Mutex ---
let busQueue = Promise.resolve();
let busLockAcquiredAt = 0;
export function withBusLock(fn) {
  const wrapped = async () => {
    busLockAcquiredAt = Date.now();
    try {
      return await fn();
    } finally {
      busLockAcquiredAt = 0;
    }
  };
  const next = busQueue.then(wrapped, wrapped);
  busQueue = next.catch(() => {});
  return next;
}

export function resetBusLockQueue(reason = 'Recovered stuck bus') {
  clearPendingCommand(reason);
  busQueue = Promise.resolve();
  busLockAcquiredAt = 0;
}

export function isBusLockStale(maxAgeMs = 8500) {
  return busLockAcquiredAt > 0 && (Date.now() - busLockAcquiredAt) > maxAgeMs;
}

// --- Raw CAN / ELM327 120-Entry Ring Buffer ---
function formatTimestamp() {
  const d = new Date();
  return `${DIGITS2[d.getHours()] || '00'}:${DIGITS2[d.getMinutes()] || '00'}:${DIGITS2[d.getSeconds()] || '00'}`;
}

export function pushRawCanLog(dir, text) {
  const payload = String(text ?? '')
    .replace(/[\r\n]+/g, ' | ')
    .trim();
  const entry = `[${formatTimestamp()}] ${dir}: ${payload || '(empty)'}`;
  state.rawCanLog.push(entry);
  const excess = state.rawCanLog.length - RAW_CAN_LOG_MAX;
  if (excess > 0) {
    state.rawCanLog.splice(0, excess);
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
  state.lastRxMs = Date.now();
  const chunk = textDecoder.decode(event.target.value);
  state.rxBuffer += chunk;
  if (state.rxBuffer.length > 16384) {
    state.rxBuffer = state.rxBuffer.slice(-8192);
  }
  if (state.sniffTargetId && state.sniffResolve) {
    const buf = state.rxBuffer;
    const target = state.sniffTargetId;
    let start = Math.max(0, buf.length - chunk.length - 48);
    if (start > 0) {
      const nl = buf.lastIndexOf('\n', start);
      const cr = buf.lastIndexOf('\r', start);
      start = Math.max(nl, cr) + 1;
    }
    const tailSlice = buf.slice(start);
    const lines = tailSlice.split(/[\r\n]+/);
    for (let i = 0; i < lines.length; i++) {
      const clean = lines[i].trim().toUpperCase().replace(/\s+/g, '');
      if (clean.startsWith(target) && clean.length >= 11) {
        const res = state.sniffResolve;
        state.sniffResolve = null;
        state.sniffTargetId = null;
        res(clean);
        break;
      }
    }
  }
  if (state.pendingResolve && state.rxBuffer.indexOf('>') !== -1) {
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

export function invalidateCanHeaderCache() {
  state.activeCanHeader = { sh: null, cra: null, fcSh: null };
}

export async function sendCmd(cmd, timeoutMs = 5000) {
  if (!state.txChar || !isBleConnected()) throw new Error('Not connected');
  const cleanUpper = String(cmd || '').trim().toUpperCase();
  if (/^AT\s*(WS|PC|Z|SP\s)/.test(cleanUpper)) {
    invalidateCanHeaderCache();
  } else if (cleanUpper.startsWith('AT SH ')) {
    state.activeCanHeader.sh = cleanUpper.slice(6).trim();
  } else if (cleanUpper.startsWith('AT CRA ')) {
    state.activeCanHeader.cra = cleanUpper.slice(7).trim();
  } else if (cleanUpper === 'AT CRA' || cleanUpper === 'AT AR') {
    state.activeCanHeader.cra = null;
  } else if (cleanUpper.startsWith('AT FC SH ')) {
    state.activeCanHeader.fcSh = cleanUpper.slice(9).trim();
  }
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
    if (state.txChar._atomicStream) {
      // Native BT Classic SPP or Wi-Fi TCP: write complete command in a single zero-delay syscall
      await writeChunkSafe(payload);
    } else {
      // Native BLE uses negotiated MTU (default 20B safe); Web Bluetooth stays at 16B / 18ms
      const chunkSize = state.txChar._nativeBle ? (state.txChar._mtuChunkSize || 20) : 16;
      const chunkDelay = state.txChar._nativeBle ? 6 : (state.adapterInfo.isFastStn ? 8 : 18);
      for (let i = 0; i < payload.length; i += chunkSize) {
        await writeChunkSafe(payload.slice(i, i + chunkSize));
        if (i + chunkSize < payload.length) await sleep(chunkDelay);
      }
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

export async function setCanTarget(reqId, respId, force = false) {
  const hdr = state.activeCanHeader || (state.activeCanHeader = { sh: null, cra: null, fcSh: null });
  if (force || hdr.sh !== reqId) {
    await sendCmd(`AT SH ${reqId}`, 1200);
  }
  if (force || hdr.cra !== respId) {
    await sendCmd(`AT CRA ${respId}`, 1200);
  }
  if (force || hdr.fcSh !== reqId) {
    await sendCmd(`AT FC SH ${reqId}`, 1200);
  }
}

export async function restoreLbcBus(force = false) {
  const hdr = state.activeCanHeader || (state.activeCanHeader = { sh: null, cra: null, fcSh: null });
  const switchedEcu = force || hdr.sh !== LBC_REQ_ID || hdr.fcSh !== LBC_REQ_ID;
  const craChanged = force || hdr.cra !== LBC_RESP_ID;
  if (!switchedEcu && !craChanged) return;

  await setCanTarget(LBC_REQ_ID, LBC_RESP_ID, force);
  if (switchedEcu) {
    const stMin = state.adapterInfo.isFastStn ? '08' : '20';
    await sendCmd('AT CFC1', 1200);
    await sendCmd(`AT FC SD 30 00 ${stMin}`, 1200);
    await sendCmd('AT FC SM 1', 1200);
  }
}

// Prompt-safe AT MA sniff: never wipes an already-arrived '>' and clears timeout on early match
export async function sniffCanFrame(canId, timeoutMs = 280) {
  try {
    if (!state.activeCanHeader || state.activeCanHeader.cra !== canId) {
      await sendCmd(`AT CRA ${canId}`, 1000);
    }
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
  const bytes = [];
  for (let i = idLen; i + 1 < frame.length; i += 2) {
    const hi = hexNibble(frame.charCodeAt(i));
    const lo = hexNibble(frame.charCodeAt(i + 1));
    if (hi >= 0 && lo >= 0) bytes.push((hi << 4) | lo);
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
    await sleep(state.txChar && state.txChar._atomicStream ? 15 : 30);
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
        await restoreLbcBus(true);
        sti = '';
      }
    } catch (e) {
      try { await sendCmd('AT', 800); } catch (err) {}
      try { await restoreLbcBus(true); } catch (err) {}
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
  if (server && server._directChar) {
    const label = server._transportKind === 'wifi' ? 'Wi-Fi TCP Socket' : 'BT Classic SPP';
    return { rx: server._directChar, tx: server._directChar, label };
  }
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
  const SKIP_STANDARD_SVCS = new Set(['00001800', '00001801', '0000180a', '0000180f', '0000fe59']);
  const services = await server.getPrimaryServices();
  for (const svc of services) {
    const svcNorm = toFullUuid(svc.uuid);
    if (SKIP_STANDARD_SVCS.has(svcNorm.slice(0, 8))) continue;
    const chars = await svc.getCharacteristics();
    let candRx = null, candTx = null;
    for (const ch of chars) {
      if ((ch.properties.notify || ch.properties.indicate) && !candRx) candRx = ch;
      if ((ch.properties.writeWithoutResponse || ch.properties.write) && !candTx) candTx = ch;
    }
    if (candRx && candTx) {
      return { rx: candRx, tx: candTx, label: `Auto (${svcNorm.slice(4, 8).toUpperCase()})` };
    }
  }
  throw new Error('No compatible OBD UART service found.');
}

export async function openFilteredScannerPicker() {
  uiHooks.setStatus('SCANNING');
  if (isNativeCapacitorBle()) {
    uiHooks.logNote('Opening native BLE scanner—tap your OBD dongle...');
    const ble = await ensureCapBleInit();
    const dev = await ble.requestDevice({ optionalServices: OBD_BLE_SERVICES.map(toFullUuid) });
    return wrapCapacitorBleDevice(dev);
  }
  uiHooks.logNote('Opening BLE scanner—tap your OBD dongle...');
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
  // On native Capacitor, reconnect directly to saved deviceId (BLE, Classic, or Wi-Fi) with ZERO picker!
  const savedId = storageGet('lp_last_dev_id');
  const savedName = storageGet('lp_last_dev_name');
  if (savedId && hasNativeMultiTransport()) {
    if (savedId.startsWith('classic:')) {
      return createClassicObdDevice(savedId.slice(8), savedName);
    }
    if (savedId.startsWith('wifi:')) {
      const parts = savedId.slice(5).split(':');
      return createWifiObdDevice(parts[0], parseInt(parts[1], 10) || 35000);
    }
  }
  if (savedId && isNativeCapacitorBle()) {
    return connectNativeBleById(savedId, savedName);
  }
  if (typeof navigator === 'undefined' || !navigator.bluetooth || typeof navigator.bluetooth.getDevices !== 'function') {
    return null;
  }
  try {
    const permitted = await navigator.bluetooth.getDevices();
    if (!permitted || !permitted.length) return null;
    return (savedId && permitted.find(d => d.id === savedId)) || permitted[0];
  } catch (e) {
    return null;
  }
}

let wakeLockWanted = false;
let wakeVisibilityBound = false;

async function requestBrowserWakeLock() {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  try {
    state.wakeLock = await navigator.wakeLock.request('screen');
    uiHooks.setWakeBadge(true);
    state.wakeLock.addEventListener('release', () => {
      state.wakeLock = null;
      uiHooks.setWakeBadge(false);
    });
  } catch (e) {}
}

export async function acquireWakeLock() {
  wakeLockWanted = true;
  const plugin = getNativeTransportPlugin();
  if (plugin) {
    try {
      await plugin.setKeepScreenOn({ enabled: true });
      uiHooks.setWakeBadge(true);
      return;
    } catch (e) {}
  }
  if (!wakeVisibilityBound && typeof document !== 'undefined') {
    wakeVisibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && wakeLockWanted && !state.wakeLock) {
        requestBrowserWakeLock();
      }
    });
  }
  await requestBrowserWakeLock();
}

export function releaseWakeLock() {
  wakeLockWanted = false;
  const plugin = getNativeTransportPlugin();
  if (plugin) {
    plugin.setKeepScreenOn({ enabled: false }).catch(() => {});
  }
  if (state.wakeLock) {
    try { state.wakeLock.release(); } catch (e) {}
    state.wakeLock = null;
  }
  uiHooks.setWakeBadge(false);
}
