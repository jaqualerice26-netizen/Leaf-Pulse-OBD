// LeafPulse v9.0 — Native Cockpit HUD, Multi-Transport Connection Hub (BLE RSSI / BT Classic / Wi-Fi TCP),
// 120s Voltage-Sag Graph, Charge Target Chime, 96-Cell Map, Contextual Learn Drawer & App Entry

import {
  LBC_RESP_ID,
  ECU_TARGETS,
  PACK_SPECS,
  WIDGET_CATALOG,
  TILE_CATALOG,
  DEFAULT_LAYOUT,
  state,
  uiHooks,
  storageGet,
  storageSet,
  storageRemove,
  resetStateDebounce,
  resetVehicleSession,
  haptic,
  sleep,
  fmtHx,
  fmtSoh,
  fmtMins,
  formatOdo,
  getEffectiveOdoUnit,
  isBleConnected,
  getCurrentModelSpec,
  getActiveEff,
  recalcSnapEfficiency,
  persistLastSession,
  restoreLastSessionData
} from './state.js';

import { LEARN_TOPICS } from './learn.js';

import {
  withBusLock,
  clearRawCanLogBuffer,
  clearPendingCommand,
  onBleNotify,
  initCan,
  queryLbc,
  bindBestProfile,
  openFilteredScannerPicker,
  findPermittedDevice,
  acquireWakeLock,
  releaseWakeLock,
  getTransportPlatformLabel,
  isNativeCapacitorBle,
  hasNativeMultiTransport,
  scanNativeBleDevices,
  connectNativeBleById,
  listClassicObdDevices,
  createClassicObdDevice,
  createWifiObdDevice,
  downgradeStnFlowControl
} from './ble-transport.js';

import {
  parseIsotp,
  decodeShunts,
  decodeGroup01,
  decodeCells,
  decodeTemps,
  computeVehiclePowerState,
  buildSnapshot
} from './decoders.js';

import {
  pollVinOnce,
  pollGroup61,
  pollChargeCountsOnce,
  pollClimateAndAux,
  poll12V,
  diagnoseBusFailure,
  readTpmsPressures,
  scanDtcs,
  clearDtcs,
  readServiceBackupSnapshot,
  executeManualCanCmd
} from './diagnostics.js';

import {
  setAbrpConfig,
  maybePushAbrpTelemetry
} from './abrp.js';

import {
  runIntegrityAudit,
  getVerdict,
  downloadBuyerPdf,
  shareBuyerReport,
  exportCellsCsv,
  exportServiceBackupJson,
  toggleTelemetryLog,
  appendTelemetryRow,
  exportTelemetryCsv,
  clearTelemetryLog
} from './reports.js';

// --- DOM Initialization ---
const kwhSegsEl = document.getElementById('kwhSegs');
for (let i = 0; i < 10; i++) {
  const s = document.createElement('div');
  s.className = 'kwh-seg';
  s.id = 'ks' + i;
  kwhSegsEl.appendChild(s);
}

const hmLeft = document.getElementById('hmLeft');
const hmRight = document.getElementById('hmRight');
const hmRear = document.getElementById('hmRear');
for (let i = 0; i < 96; i++) {
  const cell = document.createElement('div');
  cell.className = 'hm-cell';
  cell.id = 'hm' + i;
  if (i < 24) hmLeft.appendChild(cell);
  else if (i < 48) hmRight.appendChild(cell);
  else hmRear.appendChild(cell);
}

const barsEl = document.getElementById('bars');
for (let i = 0; i < 96; i++) {
  const b = document.createElement('div');
  b.className = 'bar';
  b.id = 'b' + i;
  barsEl.appendChild(b);
}

const histBarsEl = document.getElementById('histBars');
for (let i = 0; i < 12; i++) {
  const hb = document.createElement('div');
  hb.className = 'h-bar';
  hb.id = 'hb' + i;
  hb.style.height = '4px';
  histBarsEl.appendChild(hb);
}

document.getElementById('packProfile').value = state.selectedProfile;

// --- Core UI Helpers ---
export function logNote(msg) {
  const el = document.getElementById('bleLog');
  if (el) el.textContent = msg;
}

// --- Subtle Contextual Learn Drawer ---
export function openLearn(topicId) {
  const topic = LEARN_TOPICS[topicId];
  if (!topic) return;
  haptic(10);
  document.getElementById('learnTitle').textContent = topic.title;
  document.getElementById('learnSub').textContent = topic.subtitle;
  document.getElementById('learnPlain').textContent = topic.plain;
  document.getElementById('learnGuide').textContent = topic.guide;
  const techBox = document.getElementById('learnTechBox');
  techBox.textContent = topic.tech;
  techBox.classList.remove('open');
  document.getElementById('learnTechChev').textContent = '▾';
  document.getElementById('learnModal').classList.add('open');
}

export function toggleLearnTech() {
  haptic(8);
  const box = document.getElementById('learnTechBox');
  const open = box.classList.toggle('open');
  document.getElementById('learnTechChev').textContent = open ? '▴' : '▾';
}

export function closeLearn(e) {
  if (e && e.target !== e.currentTarget) return;
  document.getElementById('learnModal').classList.remove('open');
}

// --- Raw CAN Console ---
export function flushRawCanConsole() {
  const cntEl = document.getElementById('rawCountLbl');
  if (cntEl) {
    const n = state.rawCanLog.length;
    cntEl.textContent = n === 1 ? '1 line' : `${n} lines`;
  }
  const card = document.getElementById('acc-console');
  const box = document.getElementById('rawCanBox');
  if (box && card && card.classList.contains('open')) {
    box.textContent = state.rawCanLog.length
      ? state.rawCanLog.join('\n')
      : 'Waiting for ELM327 / CAN traffic...';
    box.scrollTop = box.scrollHeight;
  }
}

export function toggleAcc(id) {
  haptic(10);
  const el = document.getElementById(id);
  if (!el) return;
  const isOpen = el.classList.toggle('open');
  if (id === 'acc-console' && isOpen) {
    flushRawCanConsole();
  }
}

export async function sendManualCanCmd() {
  haptic(14);
  const input = document.getElementById('manualCanInput');
  const sendBtn = document.getElementById('manualCanSendBtn');
  if (!input) return;
  const cmd = input.value.trim();
  if (!cmd) return;
  if (sendBtn) sendBtn.disabled = true;
  try {
    const ok = await executeManualCanCmd(cmd);
    if (ok) input.value = '';
  } finally {
    if (sendBtn) sendBtn.disabled = false;
    flushRawCanConsole();
  }
}

export async function copyRawCanLog() {
  haptic(14);
  const txt = state.rawCanLog.join('\n');
  if (!txt) {
    logNote('Raw CAN console is empty.');
    return;
  }
  try {
    await navigator.clipboard.writeText(txt);
    logNote(`Copied ${state.rawCanLog.length} raw CAN log lines to clipboard.`);
  } catch (e) {
    logNote('Select and copy directly from the console box.');
  }
}

export function clearRawCanLog() {
  haptic(14);
  clearRawCanLogBuffer();
  flushRawCanConsole();
  logNote('Cleared raw CAN console buffer.');
}

// --- ABRP Live Telemetry Bridge UI ---
function ensureGpsForAbrp() {
  if (!('geolocation' in navigator) || state.gpsWatchId) return;
  try {
    state.gpsWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        state.latestCoords = {
          lat: pos.coords.latitude.toFixed(6),
          lon: pos.coords.longitude.toFixed(6),
          alt: pos.coords.altitude
        };
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 3000 }
    );
  } catch (e) {}
}

export function renderAbrpStatus() {
  const hdr = document.getElementById('abrpHdrStatus');
  const btn = document.getElementById('abrpToggleBtn');
  const inp = document.getElementById('abrpTokenInput');
  const keyInp = document.getElementById('abrpApiKeyInput');
  const meta = document.getElementById('abrpMetaTxt');
  if (inp && document.activeElement !== inp && state.abrp.token) {
    inp.value = state.abrp.token;
  }
  if (keyInp && document.activeElement !== keyInp && state.abrp.apiKey) {
    keyInp.value = state.abrp.apiKey;
  }
  if (hdr) {
    hdr.textContent = state.abrp.enabled ? (state.abrp.status || 'Armed') : 'Off';
    hdr.style.color = state.abrp.enabled
      ? ((state.abrp.lastError || !state.abrp.apiKey || !state.abrp.token) ? 'var(--amber)' : 'var(--green)')
      : 'var(--muted)';
  }
  if (btn) {
    btn.textContent = state.abrp.enabled ? 'Disable' : 'Enable';
    btn.classList.toggle('danger', state.abrp.enabled);
    btn.classList.toggle('primary', !state.abrp.enabled);
  }
  if (meta && state.abrp.enabled) {
    meta.textContent = state.abrp.lastError
      ? `ABRP retry backoff active (${state.abrp.lastError}) — CAN polling unaffected.`
      : `ABRP live bridge active · ${state.abrp.sentCount} updates sent (${getCurrentModelSpec().abrpModel}).`;
  }
}

export function toggleAbrpBridge() {
  haptic(16);
  const inp = document.getElementById('abrpTokenInput');
  const keyInp = document.getElementById('abrpApiKeyInput');
  const token = inp ? inp.value.trim() : state.abrp.token;
  const apiKey = keyInp ? keyInp.value.trim() : state.abrp.apiKey;
  const nextEnabled = !state.abrp.enabled;
  if (nextEnabled && (!token || !apiKey)) {
    logNote('Enter both your free Iternio App API Key and ABRP Generic User Token first.');
    return;
  }
  setAbrpConfig(nextEnabled, token, apiKey);
  if (nextEnabled) {
    ensureGpsForAbrp();
    logNote('ABRP live telemetry bridge enabled (6s cadence).');
  } else {
    logNote('ABRP live telemetry bridge paused.');
  }
}

// --- 1-Tap Android PWA Install Prompt ---
let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const btn = document.getElementById('installPwaBtn');
  if (btn && !isNativeCapacitorBle()) btn.style.display = 'inline-block';
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  const btn = document.getElementById('installPwaBtn');
  if (btn) btn.style.display = 'none';
  logNote('LeafPulse installed to your home screen!');
});

export async function installPwaApp() {
  haptic(18);
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  try { await deferredInstallPrompt.userChoice; } catch (e) {}
  deferredInstallPrompt = null;
  const btn = document.getElementById('installPwaBtn');
  if (btn) btn.style.display = 'none';
}

// --- Adapter Silicon & Platform Badge UI ---
export function renderAdapterInfo() {
  const el = document.getElementById('adapterMetaLbl');
  if (!el) return;
  const plat = getTransportPlatformLabel();
  const a = state.adapterInfo;
  const speedTag = a.isFastStn
    ? 'Fast STN · STmin 08 (2–3×)'
    : (a.downgraded ? 'STN Auto-Fallback · STmin 20' : 'Safe ELM · STmin 20');
  el.textContent = `Transport: ${plat} · Silicon: ${a.label} (${speedTag})`;
}

// --- Guarded Service Utilities UI ---
export function renderServicePanel() {
  const badge = document.getElementById('svcBackupBadge');
  const grid = document.getElementById('svcFirmwareGrid');
  const note = document.getElementById('svcBackupNote');
  const b = state.serviceBackup;
  if (!grid || !badge) return;

  if (!b) {
    badge.textContent = 'No Backup';
    badge.style.color = 'var(--amber)';
    grid.innerHTML = `
      <div class="svc-chip"><div class="k">ECU Firmware</div><div class="v">Tap Read Backup</div></div>
      <div class="svc-chip"><div class="k">BCM TPMS IDs</div><div class="v">Backup Required</div></div>`;
    return;
  }

  const fwEntries = Object.entries(b.ecuFirmware || {});
  const fwText = fwEntries.length ? fwEntries.map(([k, v]) => `${k}: ${v}`).join(' · ') : 'None returned';
  const tpmsText = b.tpmsSensorIds
    ? `${b.tpmsSensorIds.w1} / ${b.tpmsSensorIds.w2} / ${b.tpmsSensorIds.w3} / ${b.tpmsSensorIds.w4} (Unverified)`
    : (b.tpmsRawHex ? `Raw 765: ${b.tpmsRawHex.slice(0, 26)}` : 'No 22C001 reply (CAR-CAN)');

  badge.textContent = 'Backed Up';
  badge.style.color = 'var(--green)';
  grid.innerHTML = `
    <div class="svc-chip"><div class="k">ECU Firmware (${fwEntries.length})</div><div class="v">${fwText}</div></div>
    <div class="svc-chip"><div class="k">BCM 22C001 TPMS IDs</div><div class="v">${tpmsText}</div></div>`;
  if (note) {
    const dt = b.savedAt ? new Date(b.savedAt).toLocaleString() : 'saved locally';
    note.textContent = `Read-only backup (${b.vin ? 'VIN ...' + b.vin.slice(-6) : 'No VIN'}) saved ${dt}. Verify 745/765 raw frames in Console before trusting for any future write routine.`;
  }
}

// --- Live 120s Trip & Voltage-Sag Sparkline Canvas ---
export function renderLiveSagGraph() {
  const canvas = document.getElementById('liveSagCanvas');
  const meta = document.getElementById('sagGraphMeta');
  if (meta) {
    const vs = state.vehicleStats;
    meta.textContent = vs.peakSpread > 0
      ? `Peak ${vs.peakSpread} mV @ ${vs.peakSpreadAmps}A (#${vs.peakWeakIdx})`
      : 'Peak -- mV';
  }
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(240, Math.round(rect.width || 300));
  const cssH = Math.max(96, Math.round(rect.height || 112));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
    canvas.width = cssW * dpr;
    canvas.height = cssH * dpr;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssW, cssH);

  // Subtle horizontal reference grid
  ctx.strokeStyle = 'rgba(140, 225, 255, 0.09)';
  ctx.lineWidth = 1;
  for (let g = 1; g <= 3; g++) {
    const y = Math.round((cssH / 4) * g) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(cssW, y);
    ctx.stroke();
  }

  const pts = state.graphHistory;
  if (!pts || pts.length < 2) {
    ctx.fillStyle = 'rgba(127, 147, 168, 0.85)';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Drive to plot 120s kW, Pack V & cell voltage sag', cssW / 2, cssH / 2 + 4);
    ctx.restore();
    return;
  }

  const padX = 4, padY = 8;
  const plotW = cssW - padX * 2;
  const plotH = cssH - padY * 2;
  const tEnd = pts[pts.length - 1].t;
  const tStart = Math.min(pts[0].t, tEnd - 15000);
  const tSpan = Math.max(1000, tEnd - tStart);
  const xFor = (t) => padX + ((t - tStart) / tSpan) * plotW;

  // 1. Cell Spread (mV) — amber/red filled area (0..max(60, peak))
  const maxSpread = Math.max(60, ...pts.map(p => p.spread || 0));
  ctx.beginPath();
  pts.forEach((p, idx) => {
    const x = xFor(p.t);
    const y = padY + plotH - Math.min(1, (p.spread || 0) / maxSpread) * plotH;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#ffb020';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.lineTo(xFor(pts[pts.length - 1].t), padY + plotH);
  ctx.lineTo(xFor(pts[0].t), padY + plotH);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 176, 32, 0.16)';
  ctx.fill();

  // 2. Pack Voltage — green line (auto-ranged min-4V .. max+4V)
  const voltsArr = pts.map(p => p.volts || 350);
  const vLo = Math.min(...voltsArr) - 4;
  const vHi = Math.max(...voltsArr) + 4;
  const vSpan = Math.max(8, vHi - vLo);
  ctx.beginPath();
  pts.forEach((p, idx) => {
    const x = xFor(p.t);
    const y = padY + plotH - ((p.volts - vLo) / vSpan) * plotH;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#1fe886';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // 3. kW Draw / Regen — cyan line (symmetric around zero)
  const maxKw = Math.max(15, ...pts.map(p => Math.abs(p.kw || 0)));
  ctx.beginPath();
  pts.forEach((p, idx) => {
    const x = xFor(p.t);
    const norm = ((p.kw || 0) + maxKw) / (2 * maxKw);
    const y = padY + plotH - Math.max(0, Math.min(1, norm)) * plotH;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#24d2ff';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Compact top-left live readout
  const last = pts[pts.length - 1];
  ctx.fillStyle = 'rgba(243, 247, 252, 0.82)';
  ctx.font = '700 9.5px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${last.kw >= 0 ? '+' : ''}${last.kw.toFixed(1)} kW · ${last.volts.toFixed(1)} V · ${last.spread} mV`, 6, 13);
  ctx.restore();
}

// --- Real Vehicle Power State Indicator Renderer ---
export function renderVehiclePowerUI(vp) {
  state.vehiclePower = vp;
  const pill = document.getElementById('readyPill');
  const txt = document.getElementById('readyPillTxt');
  const bar = document.getElementById('dtcStateBar');

  if (pill && txt) {
    pill.classList.remove('is-ready', 'is-charging', 'is-ign');
    if (vp.mode === 'READY') {
      pill.classList.add('is-ready');
      txt.textContent = 'READY';
    } else if (vp.mode === 'CHARGING') {
      pill.classList.add('is-charging');
      txt.textContent = 'CHARGING';
    } else if (vp.mode === 'IGN_ON') {
      pill.classList.add('is-ign');
      txt.textContent = 'IGN ON';
    } else {
      txt.textContent = 'OFF';
    }
  }

  if (bar) {
    bar.classList.remove('ok', 'warn');
    if (vp.mode === 'IGN_ON') bar.classList.add('ok');
    else if (vp.mode === 'READY' || vp.mode === 'CHARGING') bar.classList.add('warn');
    bar.textContent = vp.note;
  }
}

export function updateConnButtons(connected) {
  const cBtn = document.getElementById('connectBtn');
  const rBtn = document.getElementById('resetBtn');
  cBtn.textContent = connected ? 'Disconnect' : (state.bleMode === 'auto' ? 'Connect' : 'Pick');
  cBtn.classList.toggle('primary', !connected);
  cBtn.classList.toggle('danger', connected);
  rBtn.style.display = connected ? 'inline-block' : 'none';
}

export function syncControls() {
  const spec = getCurrentModelSpec();
  document.getElementById('unit-pct').classList.toggle('active', state.heroUnit === 'pct');
  document.getElementById('unit-mi').classList.toggle('active', state.heroUnit === 'mi');
  document.getElementById('odo-auto')?.classList.toggle('active', state.odoUnit === 'auto');
  document.getElementById('odo-km')?.classList.toggle('active', state.odoUnit === 'km');
  document.getElementById('odo-mi')?.classList.toggle('active', state.odoUnit === 'mi');
  document.getElementById('chg-0')?.classList.toggle('active', state.chargeTargetPct === 0);
  document.getElementById('chg-80')?.classList.toggle('active', state.chargeTargetPct === 80);
  document.getElementById('chg-90')?.classList.toggle('active', state.chargeTargetPct === 90);
  document.getElementById('ble-auto').classList.toggle('active', state.bleMode === 'auto');
  document.getElementById('ble-man').classList.toggle('active', state.bleMode === 'manual');
  updateConnButtons(isBleConnected());

  const ecoBtn = document.getElementById('eff-eco');
  const drvBtn = document.getElementById('eff-drv');
  ecoBtn.textContent = `ECO ${spec.ecoEff.toFixed(1)}`;
  drvBtn.textContent = `Drive ${spec.drvEff.toFixed(1)}`;
  ecoBtn.classList.toggle('active', state.effMode === 'eco');
  drvBtn.classList.toggle('active', state.effMode === 'drv');
  document.getElementById('eff-auto').classList.toggle('active', state.effMode === 'auto');

  const activeEff = getActiveEff();
  document.getElementById('effReadout').textContent = activeEff.toFixed(2);
  const modeTag = state.effMode === 'eco' ? 'ECO' : (state.effMode === 'drv' ? 'DRV' : (state.effMode === 'auto' ? 'AUTO' : 'CUST'));
  document.getElementById('heroModeChip').textContent = `${modeTag} ${activeEff.toFixed(2)} ▾`;

  const desiredImg = spec.ze1 ? 'assets/leaf-gen2.png?v=61' : 'assets/leaf-gen1.png?v=61';
  const carImg = document.getElementById('heroCarImg');
  if (carImg && carImg.getAttribute('src') !== desiredImg) carImg.setAttribute('src', desiredImg);

  const savedId = storageGet('lp_last_dev_id');
  const savedName = storageGet('lp_last_dev_name');
  document.getElementById('savedDevLbl').textContent = savedId ? (savedName || 'Saved Adapter') : 'Auto / Multi-Transport';
}

export function openControlsModal() {
  haptic(14);
  syncControls();
  document.getElementById('controlsModal').classList.add('open');
}

export function closeControlsModal(e) {
  if (e && e.target !== e.currentTarget) return;
  document.getElementById('controlsModal').classList.remove('open');
}

export function setHeroUnit(u) {
  haptic(14);
  state.heroUnit = u;
  storageSet('lp_hero_unit', u);
  syncControls();
  if (state.latestSnap) renderHUD(state.latestSnap, !isBleConnected() || Boolean(state.busDiagStatus));
}

export function toggleHeroUnit() {
  setHeroUnit(state.heroUnit === 'pct' ? 'mi' : 'pct');
}

export function setOdoUnit(u) {
  haptic(14);
  if (!['auto', 'km', 'mi'].includes(u)) return;
  state.odoUnit = u;
  storageSet('lp_odo_unit', u);
  syncControls();
  if (state.latestSnap) renderHUD(state.latestSnap, !isBleConnected() || Boolean(state.busDiagStatus));
  else renderEmptyWidgets();
}

export function setChargeTarget(pct) {
  haptic(14);
  state.chargeTargetPct = [0, 80, 90].includes(pct) ? pct : 0;
  state.chargeAlertFired = false;
  storageSet('lp_charge_target', String(state.chargeTargetPct));
  syncControls();
  logNote(state.chargeTargetPct ? `Charge target chime set to ${state.chargeTargetPct}% SOC.` : 'Charge target chime disabled.');
}

function playChargeTargetChime(targetPct) {
  haptic([80, 60, 120]);
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const notes = [587.33, 880.0]; // D5 -> A5 gentle EV chime
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + i * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.16 + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.16);
      osc.stop(ctx.currentTime + i * 0.16 + 0.36);
    });
  } catch (e) {}
  logNote(`Charge target reached (${targetPct}% SOC) — ready to unplug!`);
}

export function setBleMode(m) {
  haptic(14);
  state.bleMode = m;
  storageSet('lp_ble_mode', m);
  syncControls();
  if (m === 'auto' && !isBleConnected()) {
    closeControlsModal();
    openConnectHub();
  }
}

export function setEffMode(m) {
  haptic(14);
  const spec = getCurrentModelSpec();
  state.effMode = m;
  storageSet('lp_eff_mode', m);
  if (m === 'eco') state.customEff = spec.ecoEff;
  if (m === 'drv') state.customEff = spec.drvEff;
  syncControls();
  if (state.latestSnap) {
    recalcSnapEfficiency(state.latestSnap);
    renderHUD(state.latestSnap, !isBleConnected() || Boolean(state.busDiagStatus));
  }
}

export function stepEff(delta) {
  haptic(12);
  const next = Math.max(1.5, Math.min(6.0, Math.round((getActiveEff() + delta) * 10) / 10));
  state.effMode = 'custom';
  state.customEff = next;
  storageSet('lp_eff_mode', 'custom');
  storageSet('lp_custom_eff', String(next));
  syncControls();
  if (state.latestSnap) {
    recalcSnapEfficiency(state.latestSnap);
    renderHUD(state.latestSnap, !isBleConnected() || Boolean(state.busDiagStatus));
  }
}

export function resetTripRecorder() {
  haptic(20);
  state.tripData = { miles: 0, netKwhUsed: 0, lastTickMs: Date.now(), lastSpeedKph: 0 };
  storageSet('lp_trip_v52', JSON.stringify(state.tripData));
  logNote('Trip distance & kWh/mi recorder reset.');
  if (state.latestSnap) renderHUD(state.latestSnap, !isBleConnected() || Boolean(state.busDiagStatus));
}

export function forgetSavedDevice() {
  haptic(20);
  storageRemove('lp_last_dev_id');
  storageRemove('lp_last_dev_name');
  syncControls();
  logNote('Cleared saved adapter — tap Connect to pick BLE, BT Classic, or Wi-Fi.');
}

export function autoFixModelProfile() {
  haptic(20);
  state.selectedProfile = 'auto';
  storageSet('lp_profile', 'auto');
  document.getElementById('packProfile').value = 'auto';
  document.getElementById('mismatchBanner').classList.remove('visible');
  syncControls();
  logNote(`Auto-fixed model profile to ${state.detectedSpec.label}.`);
}

export function chooseZe1PackSize(specId) {
  haptic(20);
  if (!PACK_SPECS[specId]) return;
  state.selectedProfile = specId;
  storageSet('lp_profile', specId);
  document.getElementById('packProfile').value = specId;
  document.getElementById('holdBanner').classList.remove('visible');
  syncControls();
  logNote(`Locked ZE1 pack profile to ${PACK_SPECS[specId].label}.`);
}

// --- Multi-Transport Native Connection Hub (BLE RSSI / BT Classic SPP / Wi-Fi TCP) ---
let stopActiveBleScan = null;

function escHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function selectConnectTab(tab) {
  haptic(10);
  if (!['ble', 'classic', 'wifi'].includes(tab)) return;
  state.transportMode = tab;
  storageSet('lp_transport_mode', tab);
  ['ble', 'classic', 'wifi'].forEach((t) => {
    document.getElementById('ctab-' + t)?.classList.toggle('active', t === tab);
    document.getElementById('cpanel-' + t)?.classList.toggle('active', t === tab);
  });
  if (tab === 'classic') refreshClassicDevices();
  if (tab === 'wifi') {
    const h = document.getElementById('wifiHostInput');
    const p = document.getElementById('wifiPortInput');
    if (h) h.value = state.wifiHost;
    if (p) p.value = String(state.wifiPort);
  }
}

export async function openConnectHub() {
  const permittedDev = await findPermittedDevice();
  const savedName = (permittedDev && permittedDev.name) || storageGet('lp_last_dev_name');
  const titleEl = document.getElementById('acTitle');
  const descEl = document.getElementById('acDesc');
  const primBtn = document.getElementById('acPrimaryBtn');

  if (permittedDev) {
    titleEl.textContent = `Direct Link: ${savedName || 'OBD Adapter'}`;
    descEl.textContent = `1-tap native reconnect ready for ${savedName || 'your saved adapter'}, or switch transport below.`;
    primBtn.textContent = `Connect ${savedName || 'Saved Adapter'}`;
  } else {
    titleEl.textContent = 'Connect OBD-II Adapter';
    descEl.textContent = hasNativeMultiTransport()
      ? 'Native multi-transport ready: BLE 4.0+, Bluetooth Classic SPP, or Wi-Fi ELM327 TCP.'
      : 'Turn your Leaf ON and connect via BLE (install the Android APK for BT Classic & Wi-Fi TCP).';
    primBtn.textContent = 'Find & Connect BLE Scanner';
  }
  selectConnectTab(state.transportMode || 'ble');
  document.getElementById('autoConnectModal').classList.add('open');
}

export async function showAutoConnectModal() {
  if (isBleConnected() || state.bleMode !== 'auto') return;
  await openConnectHub();
}

export function closeAutoConnectModal(e) {
  if (e && e.target !== e.currentTarget) return;
  if (stopActiveBleScan) {
    try { stopActiveBleScan(); } catch (err) {}
    stopActiveBleScan = null;
  }
  document.getElementById('autoConnectModal').classList.remove('open');
}

export async function runAutoConnectFromPopup(forcePicker) {
  haptic(20);
  closeAutoConnectModal();
  state.userManuallyDisconnected = false;
  await attemptSmartAutoConnect(forcePicker);
}

export async function startBleRssiScan() {
  haptic(16);
  const listEl = document.getElementById('bleRssiList');
  const btn = document.getElementById('scanBleRssiBtn');
  if (!isNativeCapacitorBle()) {
    await runAutoConnectFromPopup(true);
    return;
  }
  if (stopActiveBleScan) {
    try { await stopActiveBleScan(); } catch (e) {}
    stopActiveBleScan = null;
  }
  if (btn) btn.textContent = 'Scanning...';
  if (listEl) listEl.innerHTML = '<div class="safe-note" style="text-align:center;">Scanning nearby BLE adapters with live RSSI signal...</div>';
  try {
    stopActiveBleScan = await scanNativeBleDevices((devices) => {
      if (!listEl) return;
      const sorted = devices.slice().sort((a, b) => Number(b.likelyObd) - Number(a.likelyObd) || b.rssi - a.rssi);
      if (!sorted.length) return;
      listEl.innerHTML = '';
      for (const dev of sorted.slice(0, 12)) {
        const b = document.createElement('button');
        b.className = 'dev-item' + (dev.likelyObd ? ' obd' : '');
        const strong = dev.rssi >= -70;
        b.innerHTML = `<div><div class="dev-name">${escHtml(dev.name)}</div><div class="dev-sub">${escHtml(dev.deviceId)}${dev.likelyObd ? ' · OBD-II' : ''}</div></div><span class="rssi-pill${strong ? ' strong' : ''}">${dev.rssi} dBm</span>`;
        b.onclick = () => connectScannedBleDevice(dev.deviceId, dev.name);
        listEl.appendChild(b);
      }
    }, 5000);
    setTimeout(() => { if (btn) btn.textContent = 'Scan Nearby (RSSI)'; }, 5100);
  } catch (err) {
    if (btn) btn.textContent = 'Scan Nearby (RSSI)';
    if (listEl) listEl.innerHTML = `<div class="safe-note" style="color:var(--amber);text-align:center;">${escHtml(err.message)}</div>`;
  }
}

async function connectScannedBleDevice(deviceId, name) {
  haptic(20);
  closeAutoConnectModal();
  state.userManuallyDisconnected = false;
  try {
    const dev = await connectNativeBleById(deviceId, name);
    await attachAndStart(dev);
  } catch (err) {
    document.getElementById('st').textContent = state.latestSnap ? 'CACHED' : 'READY';
    logNote(`BLE: ${err.message}`);
    updateConnButtons(false);
  }
}

export async function refreshClassicDevices() {
  const listEl = document.getElementById('classicDevList');
  if (!listEl) return;
  if (!hasNativeMultiTransport()) {
    listEl.innerHTML = '<div class="safe-note" style="color:var(--amber);text-align:center;">Bluetooth Classic (SPP) requires the native Android APK. Chrome browsers only support BLE.</div>';
    return;
  }
  listEl.innerHTML = '<div class="safe-note" style="text-align:center;">Loading paired Android Bluetooth devices...</div>';
  try {
    const devs = await listClassicObdDevices();
    if (!devs.length) {
      listEl.innerHTML = '<div class="safe-note" style="text-align:center;">No paired Bluetooth Classic devices found. Pair your OBDLink LX/MX+, BAFX, or ELM327 in Android Bluetooth settings first.</div>';
      return;
    }
    listEl.innerHTML = '';
    for (const dev of devs) {
      const b = document.createElement('button');
      b.className = 'dev-item' + (dev.likelyObd ? ' obd' : '');
      b.innerHTML = `<div><div class="dev-name">${escHtml(dev.name)}</div><div class="dev-sub">${escHtml(dev.address)} · BT Classic SPP</div></div><span class="rssi-pill${dev.likelyObd ? ' strong' : ''}">${dev.likelyObd ? 'OBD' : 'SPP'}</span>`;
      b.onclick = () => connectClassicAdapter(dev.address, dev.name);
      listEl.appendChild(b);
    }
  } catch (err) {
    listEl.innerHTML = `<div class="safe-note" style="color:var(--amber);text-align:center;">${escHtml(err.message)}</div>`;
  }
}

async function connectClassicAdapter(address, name) {
  haptic(22);
  closeAutoConnectModal();
  state.userManuallyDisconnected = false;
  try {
    const dev = createClassicObdDevice(address, name);
    await attachAndStart(dev);
  } catch (err) {
    document.getElementById('st').textContent = state.latestSnap ? 'CACHED' : 'READY';
    logNote(`BT Classic: ${err.message}`);
    updateConnButtons(false);
  }
}

export async function connectWifiAdapter() {
  haptic(22);
  if (!hasNativeMultiTransport()) {
    logNote('Wi-Fi ELM327 TCP sockets require the native Android APK.');
    return;
  }
  const host = (document.getElementById('wifiHostInput')?.value || '192.168.0.10').trim();
  const port = parseInt(document.getElementById('wifiPortInput')?.value || '35000', 10) || 35000;
  state.wifiHost = host;
  state.wifiPort = port;
  storageSet('lp_wifi_host', host);
  storageSet('lp_wifi_port', String(port));
  closeAutoConnectModal();
  state.userManuallyDisconnected = false;
  try {
    const dev = createWifiObdDevice(host, port);
    await attachAndStart(dev);
  } catch (err) {
    document.getElementById('st').textContent = state.latestSnap ? 'CACHED' : 'READY';
    logNote(`Wi-Fi TCP: ${err.message}`);
    updateConnButtons(false);
  }
}

// --- Long-Press Widget Customization ---
export function saveLayout() {
  storageSet('lp_v5_layout', JSON.stringify(state.layout));
  if (state.latestSnap) renderHUD(state.latestSnap, !isBleConnected() || Boolean(state.busDiagStatus));
  else renderEmptyWidgets();
}

export function resetLayout() {
  haptic(20);
  state.layout = Object.assign({}, DEFAULT_LAYOUT);
  saveLayout();
  logNote('Reset widget layout to default.');
}

function bindLongPress(el, slotKey, isTile) {
  let timer = null;
  const start = () => {
    timer = setTimeout(() => {
      el.classList.add('holding');
      haptic(30);
      openWidgetModal(slotKey, isTile);
    }, 450);
  };
  const cancel = () => { clearTimeout(timer); el.classList.remove('holding'); };
  el.addEventListener('touchstart', start, { passive: true });
  el.addEventListener('touchend', cancel);
  el.addEventListener('touchcancel', cancel);
  el.addEventListener('mousedown', start);
  el.addEventListener('mouseup', cancel);
  el.addEventListener('mouseleave', cancel);
}

export function openWidgetModal(slotKey, isTile) {
  document.getElementById('modalTitle').textContent = isTile ? 'Choose Metric Tile' : 'Choose Card Widget';
  const catalog = isTile ? TILE_CATALOG : WIDGET_CATALOG;
  const current = state.layout[slotKey];
  const optsEl = document.getElementById('modalOptions');
  optsEl.innerHTML = '';
  Object.keys(catalog).forEach(id => {
    const btn = document.createElement('button');
    btn.className = 'opt-btn' + (current === id ? ' selected' : '');
    btn.innerHTML = `<span>${catalog[id].label}</span><span>${current === id ? 'Active' : 'Select'}</span>`;
    btn.onclick = () => { haptic(15); state.layout[slotKey] = id; saveLayout(); closeWidgetModal(); };
    optsEl.appendChild(btn);
  });
  document.getElementById('widgetModal').classList.add('open');
}

export function closeWidgetModal(e) {
  if (e && e.target !== e.currentTarget) return;
  document.getElementById('widgetModal').classList.remove('open');
  document.querySelectorAll('.holding').forEach(n => n.classList.remove('holding'));
}

bindLongPress(document.getElementById('slot-a'), 'slotA', false);
bindLongPress(document.getElementById('slot-b'), 'slotB', false);
bindLongPress(document.getElementById('tile-1'), 'tile1', true);
bindLongPress(document.getElementById('tile-2'), 'tile2', true);
bindLongPress(document.getElementById('tile-3'), 'tile3', true);

// --- Tabs, Profile & Peaks ---
export function switchTab(name) {
  haptic(14);
  ['overview', 'power', 'cells', 'tools'].forEach(t => {
    document.getElementById('view-' + t).classList.toggle('active', t === name);
    document.getElementById('tab-' + t).classList.toggle('active', t === name);
  });
  if (name === 'power') {
    requestAnimationFrame(() => renderLiveSagGraph());
  }
}

export function onProfileChange() {
  state.selectedProfile = document.getElementById('packProfile').value;
  storageSet('lp_profile', state.selectedProfile);
  haptic(12);
  syncControls();
  if (state.selectedProfile !== 'auto') document.getElementById('holdBanner').classList.remove('visible');
  if (!isBleConnected()) {
    document.getElementById('mismatchBanner').classList.remove('visible');
    if (state.latestSnap) {
      recalcSnapEfficiency(state.latestSnap);
      renderHUD(state.latestSnap, true);
    }
  }
}

export function resetPeaks() {
  haptic(20);
  state.peakAmps = 0;
  state.vehicleStats.peakSpread = 0;
  state.vehicleStats.peakSpreadAmps = 0;
  state.vehicleStats.peakWeakIdx = 0;
  if (state.latestSnap) {
    persistLastSession(state.latestSnap, true);
    renderHUD(state.latestSnap, !isBleConnected() || Boolean(state.busDiagStatus));
  }
  renderLiveSagGraph();
  logNote('Reset peak current & peak under-load cell sag.');
}

// --- 96-Cell Touch Scrubber ---
function handleScrub(clientX) {
  if (!state.latestCells.length) return;
  const rect = barsEl.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(0.999, (clientX - rect.left) / rect.width));
  const idx = Math.floor(ratio * 96);
  if (idx !== state.lastScrubIdx) {
    if (state.lastScrubIdx >= 0) document.getElementById('b' + state.lastScrubIdx).classList.remove('active');
    document.getElementById('b' + idx).classList.add('active');
    state.lastScrubIdx = idx;
    haptic(8);
    const shuntTag = state.shuntCells.has(idx) ? ' · SHUNT' : '';
    const mv = state.latestCells[idx];
    document.getElementById('scrubInfo').textContent = (mv === null || mv === undefined)
      ? `Cell #${idx + 1}: N/A (FFFF)${shuntTag}`
      : `Cell #${idx + 1}: ${mv} mV${shuntTag}`;
  }
}
barsEl.addEventListener('touchstart', (e) => handleScrub(e.touches[0].clientX), { passive: true });
barsEl.addEventListener('touchmove', (e) => handleScrub(e.touches[0].clientX), { passive: true });
barsEl.addEventListener('touchend', () => {
  if (state.lastScrubIdx >= 0) document.getElementById('b' + state.lastScrubIdx).classList.remove('active');
  state.lastScrubIdx = -1;
});
barsEl.addEventListener('mousemove', (e) => { if (e.buttons === 1) handleScrub(e.clientX); });

const manualInputEl = document.getElementById('manualCanInput');
if (manualInputEl) {
  manualInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      sendManualCanCmd();
    }
  });
}

// --- TPMS & DTC UI Renderers ---
export function renderTpmsUI() {
  const fmt = (x) => (x !== null && x !== undefined && x >= 15) ? `${x.toFixed(1)} PSI` : '-- PSI';
  document.getElementById('psiFL').textContent = fmt(state.tpmsPsi.fl);
  document.getElementById('psiFR').textContent = fmt(state.tpmsPsi.fr);
  document.getElementById('psiRL').textContent = fmt(state.tpmsPsi.rl);
  document.getElementById('psiRR').textContent = fmt(state.tpmsPsi.rr);
  document.getElementById('tpmsHdrVal').textContent =
    `${state.tpmsPsi.fl ?? '--'}/${state.tpmsPsi.fr ?? '--'}/${state.tpmsPsi.rl ?? '--'}/${state.tpmsPsi.rr ?? '--'}`;
}

export function renderDtcs() {
  const listEl = document.getElementById('dtcList');
  const cntEl = document.getElementById('dtcCountLbl');
  const total = ECU_TARGETS.length;
  const respCount = state.dtcScanState.respondedEcus.length;

  if (!state.dtcScanState.scanned) {
    cntEl.textContent = 'Ready';
    cntEl.style.color = 'var(--cyan)';
    listEl.textContent = 'Scans LBC (Battery), VCM (Vehicle), Charger, Inverter (784), ABS (740), and BCM modules. Unplug charger and use Ignition ON (2 presses without brake) to clear codes.';
    return;
  }
  if (respCount === 0) {
    cntEl.textContent = `0/${total} ECUs`;
    cntEl.style.color = 'var(--red)';
    listEl.innerHTML = '<span style="color:var(--red);font-weight:600;">No ECUs responded to UDS or KWP fault queries. Ensure car is ON and check bus connection—cannot verify 0 faults.</span>';
    return;
  }
  if (!state.activeDtcs.length) {
    const partial = state.dtcScanState.silentEcus.length > 0;
    cntEl.textContent = partial ? `0 Faults (${respCount}/${total})` : '0 Faults (Verified)';
    cntEl.style.color = partial ? 'var(--amber)' : 'var(--green)';
    listEl.innerHTML = partial
      ? `<span style="color:var(--amber);font-weight:600;">0 faults in ${state.dtcScanState.respondedEcus.join(', ')}.</span> <span style="color:var(--muted);">No reply from: ${state.dtcScanState.silentEcus.join(', ')} (opposite CAN pin pair on 2011–12 Leaf).</span>`
      : `<span style="color:var(--green);font-weight:600;">Verified 0 active fault codes across all ${total} ECUs (${state.dtcScanState.respondedEcus.join(', ')}).</span>`;
  } else {
    cntEl.textContent = `${state.activeDtcs.length} Faults`;
    cntEl.style.color = 'var(--red)';
    const silentNote = state.dtcScanState.silentEcus.length
      ? `<div class="safe-note">No reply from: ${state.dtcScanState.silentEcus.join(', ')} (on 2011–12 Leaf, LBC/CHG are on EV-CAN pins 12/13 and VCM/ABS/BCM are on CAR-CAN pins 6/14).</div>` : '';
    listEl.innerHTML = state.activeDtcs.map(d =>
      `<div class="dtc-item ${d.isHard ? '' : 'pending'}">
        <div class="dtc-top"><span class="dtc-code">[${d.ecu}] ${d.code}</span><span class="dtc-tag">${d.status || 'STORED'}</span></div>
        <div>${d.desc}</div>
      </div>`
    ).join('') + silentNote;
  }
}

// --- Widget & Tile Renderers ---
export function renderEmptyWidgets() {
  renderWidgetInto('slotA', state.layout.slotA, null, false);
  renderWidgetInto('slotB', state.layout.slotB, null, false);
  renderTileInto('tile1', state.layout.tile1, null);
  renderTileInto('tile2', state.layout.tile2, null);
  renderTileInto('tile3', state.layout.tile3, null);
}

export function renderTileInto(tileKey, metricId, d) {
  const el = document.getElementById('render-' + tileKey);
  if (!el) return;
  let lbl = '', val = '--', sub = '';
  const vs = state.vehicleStats;

  if (metricId === 'soh') {
    lbl = 'Health SOH';
    val = d ? fmtSoh(d.soh, d.sohSource) : '--%';
    sub = d ? (d.soh === null ? 'Awaiting 2161' : `${d.ah} Ah`) : 'Pack cap';
  } else if (metricId === 'spread') {
    lbl = 'Cell Spread';
    val = d ? d.spread + ' mV' : '-- mV';
    sub = d ? (d.isBalanced ? 'Balanced' : `Low #${d.weakIdx}`) : '96 cells';
  } else if (metricId === 'v12') {
    lbl = '12V Aux';
    val = state.volt12V !== null ? state.volt12V.toFixed(1) + ' V' : '-- V';
    sub = state.volt12V !== null ? (state.volt12V >= 12.6 ? 'Healthy' : 'Check') : 'Polling';
  } else if (metricId === 'gids') {
    lbl = 'Energy GIDs';
    val = (d && d.gids !== null && d.gids !== undefined) ? String(d.gids) : '--';
    sub = (d && d.remainKwh !== null && d.remainKwh !== undefined) ? `${d.remainKwh} kWh` : '77.5 Wh/u';
  } else if (metricId === 'hx') {
    lbl = 'Hx Health';
    val = d ? fmtHx(d.hx) : '--%';
    sub = 'Conductance';
  } else if (metricId === 'temp') {
    lbl = 'Pack Temp';
    val = (d && d.avgF !== null && d.avgF !== undefined) ? `${d.avgF}°F` : '--°F';
    sub = 'Pack sensors';
  } else if (metricId === 'dashMi') {
    lbl = 'Trip Avg';
    val = state.learnedEff.toFixed(2);
    sub = `${state.tripData.miles.toFixed(1)} mi`;
  } else if (metricId === 'odo') {
    const odoFmt = formatOdo(vs.odo);
    lbl = 'Odometer';
    val = odoFmt.text;
    sub = vs.odo !== null
      ? `0x5C5 (${state.odoUnit === 'auto' ? 'Auto ' + odoFmt.unit : odoFmt.unit})`
      : `Awaiting 5C5 (${getEffectiveOdoUnit()})`;
  } else if (metricId === 'qc') {
    lbl = 'Quick Charges';
    val = vs.qc !== null ? String(vs.qc) : '--';
    sub = 'CHAdeMO (VCM)';
  } else if (metricId === 'l1l2') {
    lbl = 'L1/L2 Charges';
    val = vs.l1l2 !== null ? String(vs.l1l2) : '--';
    sub = 'AC plugs (VCM)';
  } else if (metricId === 'sag') {
    lbl = 'Peak Load Sag';
    val = vs.peakSpread > 0 ? `${vs.peakSpread} mV` : '--';
    sub = vs.peakSpread > 0 ? `@ ${vs.peakSpreadAmps}A (#${vs.peakWeakIdx})` : 'Load ≥15A';
  }

  el.innerHTML = `<div class="mini-lbl">${lbl}</div><div class="mini-val">${val}</div><div class="mini-sub">${sub}</div>`;
}

export function renderWidgetInto(slotKey, widgetId, d, isChargingLive = false) {
  const tagEl = document.getElementById('tag-' + slotKey);
  const bodyEl = document.getElementById('render-' + slotKey);
  if (!tagEl || !bodyEl) return;
  tagEl.textContent = WIDGET_CATALOG[widgetId]?.title || 'WIDGET';

  if (widgetId === 'power_split') {
    const pwr = d ? d.pwr : { totalW: 0, motorW: 0, heaterW: 0, acW: 0, auxW: 0, motorA: 0, heaterA: 0, acA: 0, auxA: 0, isRegen: false };
    const amps = d ? d.amps : 0;
    const sumW = Math.max(1, Math.abs(pwr.motorW) + pwr.heaterW + pwr.acW + pwr.auxW);
    const pctM = Math.round((Math.abs(pwr.motorW) / sumW) * 100);
    const pctH = Math.round((pwr.heaterW / sumW) * 100);
    const pctA = Math.round((pwr.acW / sumW) * 100);
    const pctX = Math.round((pwr.auxW / sumW) * 100);
    bodyEl.innerHTML = `
      <div class="card-hdr" style="padding-right:76px;">
        <div class="card-title">Live Amp Breakdown</div>
        <div class="card-sub">${amps} A · ${pwr.totalW} W</div>
      </div>
      <div class="stack-bar">
        <div class="seg motor" style="width:${pctM}%"></div>
        <div class="seg heater" style="width:${pctH}%"></div>
        <div class="seg ac" style="width:${pctA}%"></div>
        <div class="seg aux" style="width:${pctX}%"></div>
      </div>
      <div class="legend-grid">
        <div class="leg-item"><div class="leg-left"><span class="leg-dot" style="background:var(--blue)"></span>${pwr.isRegen ? 'Regen' : 'Motor'}</div><div class="leg-val"><div class="leg-amps">${pwr.motorA} A</div><div class="leg-watts">${pwr.motorW} W</div></div></div>
        <div class="leg-item"><div class="leg-left"><span class="leg-dot" style="background:var(--red)"></span>Heater</div><div class="leg-val"><div class="leg-amps">${pwr.heaterA} A</div><div class="leg-watts">${pwr.heaterW} W</div></div></div>
        <div class="leg-item"><div class="leg-left"><span class="leg-dot" style="background:var(--cyan)"></span>A/C</div><div class="leg-val"><div class="leg-amps">${pwr.acA} A</div><div class="leg-watts">${pwr.acW} W</div></div></div>
        <div class="leg-item"><div class="leg-left"><span class="leg-dot" style="background:var(--violet)"></span>12V Aux</div><div class="leg-val"><div class="leg-amps">${pwr.auxA} A</div><div class="leg-watts">${pwr.auxW} W</div></div></div>
      </div>`;
  } else if (widgetId === 'pack_outlook') {
    const badge = d ? (d.soh === null ? 'HOLD' : (d.soh >= 70 ? 'HEALTHY' : 'DEGRADED')) : 'READY';
    const text = d ? d.practicalOutlook : 'Connect your scanner to view live pack capacity & range outlook.';
    bodyEl.innerHTML = `<div class="insight" style="padding:2px 0;gap:12px;"><div class="grade-badge">${badge}</div><div class="insight-text">${text}</div></div>`;
  } else if (widgetId === 'cell_summary') {
    const badge = d ? (d.isBalanced ? 'BALANCED' : 'SPREAD') : '96 CELLS';
    const text = d ? d.balanceText : '96-cell voltage balance & degradation analysis.';
    bodyEl.innerHTML = `<div class="insight" style="padding:2px 0;gap:12px;"><div class="grade-badge">${badge}</div><div class="insight-text">${text}</div></div>`;
  } else if (widgetId === 'charge_timers') {
    const t80 = d && isChargingLive ? fmtMins(d.chg.min_to_80) : '--';
    const t100 = d && isChargingLive ? fmtMins(d.chg.min_to_100) : '--';
    const tref = d && isChargingLive ? d.chg.curve_label : '--';
    const title = d ? d.chg.charger_title : 'Charger Curve';
    const note = d ? d.chg.verdict : 'Plug in to view onboard charger completion times.';
    bodyEl.innerHTML = `
      <div class="chg-grid" style="margin-top:6px;">
        <div class="chg-stat"><div class="lbl">Est. 80%</div><div class="val">${t80}</div></div>
        <div class="chg-stat"><div class="lbl">Est. 100%</div><div class="val">${t100}</div></div>
        <div class="chg-stat"><div class="lbl">${title}</div><div class="val" style="color:var(--amber);">${tref}</div></div>
      </div>
      <div class="verdict-line">${note}</div>`;
  }
}

export function updateBuyerVerdict(d) {
  const v = getVerdict(d);
  document.getElementById('repModelLbl').textContent = d ? (d.mismatchReason ? 'Mismatch' : d.packLabel) : 'Ready';
  const tEl = document.getElementById('verdictTitle');
  tEl.textContent = v.title;
  tEl.style.color = v.color;
  document.getElementById('verdictDesc').textContent = v.desc;

  // Automated BMS-Reset & Pack Integrity Audit panel
  const audit = runIntegrityAudit(d);
  const auditBox = document.getElementById('integrityAuditBox');
  const auditBadge = document.getElementById('auditBadge');
  const auditDesc = document.getElementById('auditDesc');
  if (auditBox && auditBadge && auditDesc) {
    auditBox.classList.remove('clean', 'caution', 'alert');
    if (audit.status === 'CLEAN') auditBox.classList.add('clean');
    else if (audit.status === 'CAUTION') auditBox.classList.add('caution');
    else if (audit.status === 'ALERT') auditBox.classList.add('alert');
    auditBadge.textContent = audit.badge;
    auditDesc.textContent = audit.summary;
  }

  document.getElementById('rpSoh').textContent = d ? `${fmtSoh(d.soh, d.sohSource)} (${d.ah} Ah)` : '--';
  document.getElementById('rpHx').textContent = d ? `${fmtHx(d.hx)} / ${d.gids !== null ? d.gids : '--'}` : '--';
  document.getElementById('rpSoc').textContent = d ? `${d.soc.toFixed(1)}% (${d.remainKwh !== null ? d.remainKwh + ' kWh' : '--'})` : '--';
  document.getElementById('rpSpread').textContent = d ? `${d.spread} mV` : '--';
  document.getElementById('rpVolts').textContent = d ? `${d.volts} V` : '--';
  document.getElementById('rpV12').textContent = state.volt12V !== null ? `${state.volt12V.toFixed(1)} V` : '--';

  const vs = state.vehicleStats;
  const odoEl = document.getElementById('rpOdo');
  const chgEl = document.getElementById('rpCharges');
  const sagEl = document.getElementById('rpSag');
  if (odoEl) odoEl.textContent = formatOdo(vs.odo).text;
  if (chgEl) chgEl.textContent = (vs.qc !== null || vs.l1l2 !== null) ? `${vs.qc ?? '--'} / ${vs.l1l2 ?? '--'}` : '--';
  if (sagEl) {
    sagEl.textContent = vs.peakSpread > 0
      ? `${vs.peakSpread} mV @ ${vs.peakSpreadAmps} A (Cell #${vs.peakWeakIdx})`
      : '--';
  }
}

// --- Main Cockpit HUD Renderer ---
export function renderHUD(d, isCached = false) {
  const { pwr, chg } = d;

  // Unified debounced vehicle power state (computed once inside buildSnapshot for live frames)
  const vp = isCached
    ? computeVehiclePowerState(0, false, true)
    : (d.vehiclePower || computeVehiclePowerState(d.amps, pwr.isCharging, false));
  const isChargingLive = !isCached && vp.mode === 'CHARGING';

  document.body.classList.toggle('charging', isChargingLive);
  document.body.classList.toggle('regen', !isCached && pwr.isRegen);
  document.getElementById('chargeCard').classList.toggle('visible', isChargingLive);

  renderVehiclePowerUI(vp);

  const mmBanner = document.getElementById('mismatchBanner');
  if (d.mismatchReason && !isCached) {
    document.getElementById('mismatchText').textContent = d.mismatchReason;
    mmBanner.classList.add('visible');
  } else {
    mmBanner.classList.remove('visible');
  }

  const holdBanner = document.getElementById('holdBanner');
  if (d.ze1HoldAmbiguous && !isCached) {
    document.getElementById('holdText').textContent =
      `Measured ${d.ah} Ah on a 2018+ ZE1 frame (88–122 Ah overlap between 40 kWh and 62 kWh). Waiting for 2161 SOH or tap your pack below:`;
    holdBanner.classList.add('visible');
  } else {
    holdBanner.classList.remove('visible');
  }

  // Non-intrusive 2018+ ZE1 + LELink² Zero-Power Mode guard
  const lelinkBanner = document.getElementById('lelinkZe1Banner');
  if (lelinkBanner) {
    const isZe1 = state.lastFrameLen === 53 || Boolean(d.spec && d.spec.ze1);
    const isLelink = Boolean(state.bleDevice && /lelink/i.test(state.bleDevice.name || ''));
    lelinkBanner.classList.toggle('visible', !isCached && isZe1 && isLelink);
  }

  const statusText = !isCached ? 'LIVE' : (state.busDiagStatus === 'NO_LBC' ? 'NO LBC' : (state.busDiagStatus === 'CAR_OFF' ? 'CAR OFF' : 'CACHED'));
  document.getElementById('st').textContent = statusText;
  const accentColor = isCached ? '#ffb020' : (isChargingLive ? '#24d2ff' : (d.soc > 35 ? '#1fe886' : (d.soc > 18 ? '#ffb020' : '#ff4757')));
  document.getElementById('dot').style.background = accentColor;
  document.getElementById('dot').style.boxShadow = `0 0 12px ${accentColor}`;

  const miPrimary = (d.milesSelected !== null && d.milesSelected !== undefined) ? Math.round(d.milesSelected) : '--';
  const miSecondary = (d.milesSelected !== null && d.milesSelected !== undefined) ? d.milesSelected : '--';

  if (state.heroUnit === 'mi') {
    document.getElementById('heroPrimary').innerHTML = `${miPrimary}<span>mi</span>`;
    document.getElementById('heroPrimarySub').textContent = isCached ? 'STALE / LAST RANGE' : (isChargingLive ? 'EST. RANGE · CHARGING' : 'EST. RANGE');
    document.getElementById('heroSecondary').innerHTML = `${d.soc.toFixed(1)} <span>% SOC</span>`;
  } else {
    document.getElementById('heroPrimary').innerHTML = `${d.soc.toFixed(1)}<span>%</span>`;
    document.getElementById('heroPrimarySub').textContent = isCached ? 'STALE / LAST CHARGE' : (isChargingLive ? `CHARGING +${d.kw} KW` : (pwr.isRegen ? 'REGEN BRAKING' : 'TRUE CHARGE'));
    document.getElementById('heroSecondary').innerHTML = `${miSecondary} <span>mi</span>`;
  }

  const barFill = document.getElementById('socBarFill');
  barFill.style.width = Math.max(3, Math.min(100, d.soc)) + '%';
  barFill.style.background = isChargingLive
    ? 'linear-gradient(90deg, #0ea5e9, #24d2ff)'
    : `linear-gradient(90deg, ${accentColor}, #24d2ff)`;
  document.getElementById('heroOpinion').textContent = d.practicalOutlook;
  document.getElementById('heroTag').textContent = d.packLabel;

  if (isChargingLive) {
    document.getElementById('t80').textContent = fmtMins(chg.min_to_80);
    document.getElementById('t100').textContent = fmtMins(chg.min_to_100);
    document.getElementById('chgRateLbl').textContent = chg.charger_title;
    document.getElementById('tdash').textContent = chg.curve_label;
    const addedTxt = (d.chargeAddedKwh && d.chargeAddedKwh > 0) ? ` (+${d.chargeAddedKwh.toFixed(2)} kWh added)` : '';
    document.getElementById('chgVerdict').textContent = `${chg.verdict}${addedTxt}`;
    if (state.chargeTargetPct > 0 && !state.chargeAlertFired && d.soc >= state.chargeTargetPct) {
      state.chargeAlertFired = true;
      playChargeTargetChime(state.chargeTargetPct);
    }
  }

  const hasKwh = d.remainKwh !== null && d.remainKwh !== undefined && d.healthCapKwh !== null && d.healthCapKwh !== undefined;
  document.getElementById('mKwh').innerHTML = `${hasKwh ? d.remainKwh : '--'} <span>kWh</span>`;
  document.getElementById('mKwhSub').textContent = `Cap ${hasKwh ? d.healthCapKwh : '--'} kWh`;
  const activeSegs = hasKwh ? Math.round((d.remainKwh / Math.max(1, d.healthCapKwh)) * 10) : 0;
  for (let i = 0; i < 10; i++) {
    const seg = document.getElementById('ks' + i);
    seg.classList.toggle('on', i < activeSegs && d.soc > 20);
    seg.classList.toggle('warn', i < activeSegs && d.soc <= 20);
  }

  document.getElementById('mVolt').innerHTML = `${d.volts} <span>V</span>`;
  document.getElementById('mVoltSub').textContent = `Avg ${d.vAvg} mV`;
  const vRatio = Math.max(0.05, Math.min(1, (d.volts - 310) / 95));
  document.getElementById('voltArc').style.strokeDashoffset = (92 * (1 - vRatio)).toFixed(1);

  const ampsEl = document.getElementById('mAmps');
  ampsEl.innerHTML = `${d.amps} <span>A</span>`;
  ampsEl.style.color = isChargingLive ? 'var(--cyan)' : (d.amps > 0 ? 'var(--amber)' : 'var(--green)');
  document.getElementById('mAmpsSub').textContent = `${isChargingLive ? '+' : ''}${d.kw} kW`;
  const pctFlow = Math.min(50, (Math.abs(d.amps) / 140) * 50);
  document.getElementById('ampBarNeg').style.width = d.amps < 0 ? pctFlow + '%' : '0%';
  document.getElementById('ampBarPos').style.width = d.amps > 0 ? pctFlow + '%' : '0%';

  renderWidgetInto('slotA', state.layout.slotA, d, isChargingLive);
  renderWidgetInto('slotB', state.layout.slotB, d, isChargingLive);
  renderTileInto('tile1', state.layout.tile1, d);
  renderTileInto('tile2', state.layout.tile2, d);
  renderTileInto('tile3', state.layout.tile3, d);

  const sumW = Math.max(1, Math.abs(pwr.motorW) + pwr.heaterW + pwr.acW + pwr.auxW);
  const pctM = Math.round((Math.abs(pwr.motorW) / sumW) * 100);
  const pctH = Math.round((pwr.heaterW / sumW) * 100);
  const pctA = Math.round((pwr.acW / sumW) * 100);
  const pctX = Math.round((pwr.auxW / sumW) * 100);

  document.getElementById('pwrModeLbl').textContent = isChargingLive ? 'CHARGING INTO PACK' : (pwr.isRegen ? 'REGEN INTO PACK' : 'TOTAL BATTERY CURRENT');
  const bigAmps = document.getElementById('pwrBigAmps');
  bigAmps.innerHTML = `${d.amps} <span>A</span>`;
  bigAmps.style.color = isChargingLive ? 'var(--cyan)' : (pwr.isRegen ? 'var(--green)' : '#f3f7fc');
  document.getElementById('pwrBigSub').textContent = `${d.kw} kW · ${d.volts} V · Peak ${state.peakAmps} A`;

  const fMot = document.getElementById('flowMotor');
  fMot.classList.toggle('active', !isCached && Math.abs(pwr.motorW) > 80);
  fMot.classList.toggle('reverse', pwr.isRegen);
  fMot.style.stroke = pwr.isRegen ? '#1fe886' : '#3b82f6';
  document.getElementById('flowHeater').classList.toggle('active', !isCached && pwr.heaterW > 50);
  document.getElementById('flowAc').classList.toggle('active', !isCached && pwr.acW > 50);
  document.getElementById('flowAux').classList.toggle('active', !isCached && pwr.auxW > 20);
  document.getElementById('flowCharge').classList.toggle('active', isChargingLive);

  document.getElementById('ptMotorVal').textContent = `${pwr.motorW} W`;
  document.getElementById('ptHeaterVal').textContent = `${pwr.heaterW} W`;
  document.getElementById('ptAcVal').textContent = `${pwr.acW} W`;
  document.getElementById('ptAuxVal').textContent = `${pwr.auxW} W`;

  document.getElementById('pMotorTitle').textContent = pwr.isRegen ? 'Regen Braking' : 'Drivetrain / Motor';
  document.getElementById('pMotorTxt').innerHTML = `${pwr.motorA} A <span>${pwr.motorW} W (${pctM}%)</span>`;
  document.getElementById('pMotorBar').style.width = pctM + '%';
  document.getElementById('pHeaterTxt').innerHTML = `${pwr.heaterA} A <span>${pwr.heaterW} W (${pctH}%)</span>`;
  document.getElementById('pHeaterBar').style.width = pctH + '%';
  document.getElementById('pAcTxt').innerHTML = `${pwr.acA} A <span>${pwr.acW} W (${pctA}%)</span>`;
  document.getElementById('pAcBar').style.width = pctA + '%';
  document.getElementById('pAuxTxt').innerHTML = `${pwr.auxA} A <span>${pwr.auxW} W (${pctX}%)</span>`;
  document.getElementById('pAuxBar').style.width = pctX + '%';

  document.getElementById('canSrcBadge').textContent = isCached ? 'Cached' : (state.canPower.hasLiveCan ? 'CAR-CAN Live' : 'LBC Active');
  document.getElementById('tTripMi').textContent = `${state.tripData.miles.toFixed(1)} mi`;
  document.getElementById('tTripKwh').textContent = `${state.tripData.netKwhUsed.toFixed(2)} kWh`;
  const whTxt = d.whPerMi ? ` · ${d.whPerMi} Wh` : '';
  document.getElementById('tTripEff').textContent = `${state.learnedEff.toFixed(2)}${whTxt}`;
  const tempTxt = (d.avgF !== null && d.avgF !== undefined) ? `${d.avgF}°F` : '--°F';
  const elevFt = (state.latestCoords && state.latestCoords.alt !== null && state.latestCoords.alt !== undefined && !Number.isNaN(state.latestCoords.alt))
    ? ` · ${Math.round(state.latestCoords.alt * 3.28084)}ft`
    : '';
  document.getElementById('tPack').textContent = `${tempTxt}${elevFt}`;

  document.getElementById('minmax').textContent = `Low: ${d.vMin} mV (#${d.weakIdx}) · High: ${d.vMax} mV`;
  document.getElementById('shuntSummary').textContent = `${d.hz} Hz · ${state.shuntCells.size} shunts`;
  document.getElementById('histMeta').textContent = `GIDs ${d.gids !== null && d.gids !== undefined ? d.gids : '--'} · ${d.vMin}–${d.vMax} mV`;
  document.getElementById('cAhr').textContent = d.ah + ' Ah';
  document.getElementById('cHx').textContent = fmtHx(d.hx);
  document.getElementById('cSpread').textContent = d.spread + ' mV';
  document.getElementById('cBalanceBadge').textContent = d.isBalanced ? 'BALANCED' : 'SPREAD';
  document.getElementById('cBalanceNote').textContent = d.balanceText;

  updateBuyerVerdict(d);
  renderLiveSagGraph();

  state.latestCells = d.cells;
  if (state.lastScrubIdx < 0) document.getElementById('scrubInfo').textContent = `Avg ${d.vAvg} mV`;
  const floor = Math.min(d.vMin - 18, 3550);
  const span = Math.max((d.vMax + 15) - floor, 100);
  const bins = new Array(12).fill(0);
  const hSpan = Math.max(12, d.vMax - d.vMin);

  for (let i = 0; i < 96; i++) {
    const mv = d.cells[i];
    const bar = document.getElementById('b' + i);
    const hm = document.getElementById('hm' + i);
    const isShunt = state.shuntCells.has(i);

    if (mv === null || mv === undefined) {
      bar.style.height = '10%';
      bar.classList.toggle('shunt', isShunt);
      bar.classList.remove('weak');
      bar.classList.add('na');
      hm.className = 'hm-cell ' + (isShunt ? 'shunt' : 'na');
      continue;
    }

    bar.classList.remove('na');
    bar.style.height = Math.max(6, Math.min(100, ((mv - floor) / span) * 100)) + '%';
    const isWeak = !isShunt && mv <= d.vMin + 10 && !d.isBalanced;
    bar.classList.toggle('shunt', isShunt);
    bar.classList.toggle('weak', isWeak);

    const diff = d.vAvg - mv;
    hm.className = 'hm-cell ' + (isShunt ? 'shunt' : (isWeak ? 'low' : (diff > 14 ? 'mid' : 'ok')));

    const binIdx = Math.min(11, Math.max(0, Math.floor(((mv - d.vMin) / hSpan) * 12)));
    bins[binIdx]++;
  }

  const maxBin = Math.max(1, ...bins);
  for (let b = 0; b < 12; b++) {
    const hb = document.getElementById('hb' + b);
    hb.style.height = Math.max(4, Math.round((bins[b] / maxBin) * 46)) + 'px';
  }
}

// --- Connection Lifecycle & Polling Loop ---
export async function wakeAndConnectPermitted(device, timeoutMs = 3500) {
  if (!device) throw new Error('No permitted device');
  if (device.gatt && device.gatt.connected) {
    await attachAndStart(device);
    return;
  }
  if (typeof device.watchAdvertisements === 'function') {
    document.getElementById('st').textContent = 'WAKING';
    logNote(`Listening for ${device.name || 'saved scanner'} signal...`);
    const ac = new AbortController();
    const seen = new Promise((resolve) => {
      const onAdv = () => { device.removeEventListener('advertisementreceived', onAdv); resolve(true); };
      device.addEventListener('advertisementreceived', onAdv, { once: true });
      setTimeout(() => { device.removeEventListener('advertisementreceived', onAdv); resolve(false); }, timeoutMs);
    });
    try { await device.watchAdvertisements({ signal: ac.signal }); await seen; } catch (e) {} finally { try { ac.abort(); } catch (e) {} }
  }
  await attachAndStart(device);
}

export async function attachAndStart(device) {
  if (!device) throw new Error('No BLE device selected');
  state.userManuallyDisconnected = false;

  // Cross-vehicle isolation: clear all per-car state before initializing the new link
  resetVehicleSession();
  document.getElementById('vinStatusLbl').textContent = 'VIN / Hardware: Probing LBC...';
  document.getElementById('lelinkZe1Banner')?.classList.remove('visible');
  renderTpmsUI();
  renderDtcs();
  renderAdapterInfo();
  renderLiveSagGraph();

  state.bleDevice = device;
  if (device.id) storageSet('lp_last_dev_id', device.id);
  if (device.name) storageSet('lp_last_dev_name', device.name);

  state.bleDevice.removeEventListener('gattserverdisconnected', onGattDisconnected);
  state.bleDevice.addEventListener('gattserverdisconnected', onGattDisconnected);

  document.getElementById('st').textContent = 'LINKING';
  logNote(`Connecting GATT to ${device.name || 'BLE scanner'}...`);
  state.bleServer = await device.gatt.connect();
  await sleep(140);

  logNote('Binding UART service...');
  const bound = await bindBestProfile(state.bleServer);
  state.rxChar = bound.rx;
  state.txChar = bound.tx;

  logNote('Enabling BLE notifications...');
  state.rxChar.removeEventListener('characteristicvaluechanged', onBleNotify);
  await state.rxChar.startNotifications();
  state.rxChar.addEventListener('characteristicvaluechanged', onBleNotify);
  updateConnButtons(true);
  acquireWakeLock();
  if (state.abrp.enabled) ensureGpsForAbrp();

  document.getElementById('st').textContent = 'INIT CAN';
  await withBusLock(async () => {
    await initCan();
    await pollVinOnce();
    await pollGroup61();
    await pollChargeCountsOnce();
    await poll12V();
  });
  state.tripData.lastTickMs = Date.now();
  logNote(`Live on ${device.name || 'LELink²'} (${bound.label} · ${state.adapterInfo.label})`);
  startPollingLoop();
}

export function onGattDisconnected() {
  state.pollingActive = false;
  resetStateDebounce();
  clearPendingCommand('GATT Disconnected');
  releaseWakeLock();
  updateConnButtons(false);
  if (state.latestSnap) persistLastSession(state.latestSnap, true);
  renderVehiclePowerUI(computeVehiclePowerState(0, false, true));
  document.getElementById('st').textContent = state.latestSnap ? 'CACHED' : 'OFFLINE';
  document.getElementById('dot').style.background = 'var(--amber)';
  if (!state.userManuallyDisconnected) logNote('BLE link dropped. Tap Connect to reconnect.');
}

export async function disconnectBleCleanly() {
  state.userManuallyDisconnected = true;
  state.pollingActive = false;
  state.forceResetFlag = false;
  state.isResetting = false;
  state.busDiagStatus = null;
  resetStateDebounce();
  clearPendingCommand('User Disconnected');
  if (state.latestSnap) persistLastSession(state.latestSnap, true);
  renderVehiclePowerUI(computeVehiclePowerState(0, false, true));
  document.getElementById('st').textContent = state.latestSnap ? 'CACHED' : 'OFFLINE';

  if (state.rxChar) {
    try { state.rxChar.removeEventListener('characteristicvaluechanged', onBleNotify); } catch (e) {}
    try { await state.rxChar.stopNotifications(); } catch (e) {}
  }
  if (state.bleDevice && state.bleDevice.gatt) {
    try { state.bleDevice.gatt.disconnect(); } catch (e) {}
  }
  state.txChar = null;
  state.rxChar = null;
  state.bleServer = null;
  releaseWakeLock();
  updateConnButtons(false);
  document.getElementById('dot').style.background = 'var(--amber)';
  logNote('Disconnected cleanly. Last session remains cached for review/PDF.');
}

export async function attemptSmartAutoConnect(forcePicker) {
  if (!isNativeCapacitorBle() && !hasNativeMultiTransport() && !navigator.bluetooth) {
    logNote('Install the LeafPulse Android APK for native BLE, BT Classic & Wi-Fi OBD support.');
    return;
  }
  try {
    if (!forcePicker) {
      const permittedDev = await findPermittedDevice();
      if (permittedDev) {
        try {
          await wakeAndConnectPermitted(permittedDev);
          return;
        } catch (directErr) {
          logNote(`Direct link waiting (${directErr.message}) — opening adapter hub...`);
          openConnectHub();
          return;
        }
      }
    }
    const picked = await openFilteredScannerPicker();
    await attachAndStart(picked);
  } catch (err) {
    document.getElementById('st').textContent = state.latestSnap ? 'CACHED' : 'READY';
    logNote(`Connect: ${err.message}`);
    updateConnButtons(false);
  }
}

export async function autoConnectOnLoad() {
  if (isBleConnected() || state.bleMode !== 'auto' || state.userManuallyDisconnected) return;
  const permittedDev = await findPermittedDevice();
  if (permittedDev) {
    try {
      await wakeAndConnectPermitted(permittedDev, 3500);
      return;
    } catch (e) {
      logNote(`Auto-reconnect waiting for car/adapter (${e.message})`);
    }
  }
  openConnectHub();
}

export async function handleConnectBtn() {
  haptic(25);
  if (isBleConnected() || state.pollingActive) {
    await disconnectBleCleanly();
    return;
  }
  state.userManuallyDisconnected = false;
  if (state.bleMode === 'manual') {
    await openConnectHub();
    return;
  }
  const permittedDev = await findPermittedDevice();
  if (permittedDev) {
    await attemptSmartAutoConnect(false);
  } else {
    await openConnectHub();
  }
}

export async function resetLink() {
  if (state.isResetting) return;
  haptic([35, 40, 65]);
  state.isResetting = true;
  const rBtn = document.getElementById('resetBtn');
  rBtn.textContent = '...';
  document.getElementById('st').textContent = 'RESET';
  logNote('Resetting ELM327 CAN link (AT PC / AT WS / AT AL / AT ST FF)...');

  state.pollingActive = false;
  state.forceResetFlag = false;
  state.lbcFailStreak = 0;
  state.busDiagStatus = null;
  resetStateDebounce();
  clearPendingCommand('User Reset');
  await sleep(160);

  try {
    if (!state.bleDevice) throw new Error('No scanner linked');
    if (!isBleConnected()) {
      await wakeAndConnectPermitted(state.bleDevice, 2500);
    } else {
      await withBusLock(async () => {
        state.recoveries++;
        await initCan();
        await pollVinOnce();
        await pollGroup61();
        await pollChargeCountsOnce();
        await poll12V();
      });
      logNote(`CAN link reset complete on ${state.bleDevice.name || 'LELink²'}.`);
      startPollingLoop();
    }
  } catch (err) {
    document.getElementById('st').textContent = 'RECOVER';
    logNote(`Reset error: ${err.message}`);
    if (isBleConnected()) startPollingLoop();
  } finally {
    rBtn.textContent = 'Reset';
    state.isResetting = false;
  }
}

export async function startPollingLoop() {
  if (state.pollingActive) return;
  state.pollingActive = true;
  let cycle = 0;

  while (state.pollingActive && isBleConnected()) {
    if (state.pausedForTask) { await sleep(200); continue; }
    const t0 = performance.now();
    try {
      let snap = null;
      await withBusLock(async () => {
        if (!state.pollingActive || !isBleConnected() || state.pausedForTask) return;
        if (state.forceResetFlag) {
          state.forceResetFlag = false;
          state.recoveries++;
          await initCan();
        }

        const l01 = await queryLbc('2101', 5000);
        if (!state.pollingActive || !isBleConnected()) return;
        const l02 = await queryLbc('2102', 6000);
        if (!state.pollingActive || !isBleConnected()) return;

        const need61 = state.cachedGroup61.supported && state.cachedGroup61.soh === null;
        if ((need61 ? (cycle % 3 === 0) : (cycle % 10 === 5)) && !state.pausedForTask && state.pollingActive) {
          await pollGroup61();
        }
        if (cycle % 6 === 0 && !state.pausedForTask && state.pollingActive) {
          const tr = decodeTemps(parseIsotp(await queryLbc('2104', 5000), LBC_RESP_ID));
          if (tr.length) state.cachedTemps = tr;
        }
        if (cycle % 8 === 4 && !state.pausedForTask && state.pollingActive) {
          const sh = decodeShunts(parseIsotp(await queryLbc('2106', 5000), LBC_RESP_ID));
          if (sh) state.shuntCells = sh;
        }
        if (cycle % 2 === 0 && !state.pausedForTask && state.pollingActive) {
          await pollClimateAndAux(cycle % 4 === 0);
        }
        if (cycle % 10 === 2 && !state.pausedForTask && state.pollingActive) {
          await poll12V();
        }
        cycle++;

        const cells = decodeCells(parseIsotp(l02, LBC_RESP_ID));
        const stats = decodeGroup01(parseIsotp(l01, LBC_RESP_ID), cells);

        // Runtime STN safety fallback: 2 consecutive dropped 2102 bursts -> downgrade FC to 30 00 20
        if (state.adapterInfo.isFastStn) {
          if (cells.length === 96) {
            state.stnCellDropStreak = 0;
          } else if (stats) {
            state.stnCellDropStreak++;
            if (state.stnCellDropStreak >= 2) {
              await downgradeStnFlowControl('2 consecutive dropped 2102 cell bursts');
            }
          }
        }

        if (stats && cells.length === 96) {
          state.lbcFailStreak = 0;
          state.busDiagStatus = null;
          const hzVal = Math.round((1000 / Math.max(performance.now() - t0, 100)) * 10) / 10;
          snap = buildSnapshot(stats, cells, state.cachedTemps, hzVal);
        } else if (state.pollingActive && isBleConnected()) {
          state.lbcFailStreak++;
          state.recoveries++;
          if (state.lbcFailStreak >= 3) {
            await diagnoseBusFailure();
          } else {
            document.getElementById('st').textContent = 'RECOVER';
          }
        }
      });

      if (snap) {
        state.latestSnap = snap;
        persistLastSession(snap, false);
        appendTelemetryRow(snap);
        renderHUD(snap, false);
        maybePushAbrpTelemetry(snap);
      }
    } catch (err) {
      if (!state.pollingActive || !isBleConnected()) break;
      state.lbcFailStreak++;
      state.recoveries++;
      document.getElementById('st').textContent = 'RECOVER';
    }
    const elapsed = performance.now() - t0;
    const waitMs = state.busDiagStatus ? 1800 : (state.adapterInfo.pollTargetMs || 400);
    if (elapsed < waitMs && state.pollingActive) await sleep(waitMs - elapsed);
  }
  state.pollingActive = false;
}

// --- Session Restore & Screen Wake-Lock Resume ---
export function restoreLastSession() {
  const res = restoreLastSessionData();
  if (!res.restored) return false;

  if (state.volt12V !== null) {
    const hdr = document.getElementById('v12HdrPill');
    hdr.textContent = state.volt12V.toFixed(1) + 'V';
    hdr.style.color = state.volt12V >= 12.6 ? 'var(--green)' : (state.volt12V >= 12.1 ? 'var(--amber)' : 'var(--red)');
  }
  if (state.tpmsPsi && (state.tpmsPsi.fl >= 15 || state.tpmsPsi.fr >= 15 || state.tpmsPsi.rl >= 15 || state.tpmsPsi.rr >= 15)) {
    renderTpmsUI();
  }
  if (state.dtcScanState.scanned) renderDtcs();
  renderHUD(state.latestSnap, true);
  logNote(`Showing cached session (${res.minsAgo}m ago) · Tap Connect for live telemetry.`);
  return true;
}

async function unfreezeAndResume() {
  if (state.userManuallyDisconnected) return;
  clearPendingCommand('Resuming');
  state.tripData.lastTickMs = Date.now();
  if (!state.bleDevice) {
    if (state.bleMode === 'auto') await autoConnectOnLoad();
    return;
  }
  acquireWakeLock();
  try {
    if (!isBleConnected()) {
      state.pollingActive = false;
      await wakeAndConnectPermitted(state.bleDevice);
    } else if (!state.pollingActive) {
      startPollingLoop();
    }
  } catch (e) {
    logNote(`Resume check: ${e.message}`);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') unfreezeAndResume();
  else releaseWakeLock();
});
window.addEventListener('pageshow', (ev) => { if (ev.persisted) unfreezeAndResume(); });

// --- Register UI Hooks for Lower Modules ---
Object.assign(uiHooks, {
  logNote,
  setStatus: (txt) => { const el = document.getElementById('st'); if (el) el.textContent = txt; },
  setDotColor: (color) => { const el = document.getElementById('dot'); if (el) el.style.background = color; },
  setWakeBadge: (on) => { const el = document.getElementById('wakeBadge'); if (el) el.classList.toggle('on', on); },
  setV12Pill: (txt, color) => {
    const hdr = document.getElementById('v12HdrPill');
    if (hdr) { hdr.textContent = txt; hdr.style.color = color; }
  },
  setVinStatus: (txt) => { const el = document.getElementById('vinStatusLbl'); if (el) el.textContent = txt; },
  renderVehiclePower: renderVehiclePowerUI,
  renderHUD,
  renderTpms: renderTpmsUI,
  setTpmsHeader: (txt) => { const el = document.getElementById('tpmsHdrVal'); if (el) el.textContent = txt; },
  renderDtcs,
  setDtcHeader: (txt, color) => {
    const el = document.getElementById('dtcCountLbl');
    if (el) { el.textContent = txt; if (color) el.style.color = color; }
  },
  setDtcListHtml: (html) => { const el = document.getElementById('dtcList'); if (el) el.innerHTML = html; },
  setClearDtcBtnText: (txt) => { const el = document.getElementById('clearDtcBtn'); if (el) el.textContent = txt; },
  updateBuyerVerdict,
  syncControls,
  onRawCanLog: flushRawCanConsole,
  setGpsStatus: (txt) => { const el = document.getElementById('gpsStatusTxt'); if (el) el.textContent = txt; },
  setLogCount: (txt) => { const el = document.getElementById('logCountLbl'); if (el) el.textContent = txt; },
  setRecLogBtn: (active) => {
    const btn = document.getElementById('recLogBtn');
    if (!btn) return;
    btn.textContent = active ? 'Stop Logging' : 'Start Logging';
    btn.classList.toggle('danger', active);
    btn.classList.toggle('success', !active);
  },
  renderAbrpStatus,
  renderAdapterInfo,
  renderServicePanel,
  renderLiveGraph: renderLiveSagGraph
});

// --- Expose Inline HTML Handlers on window ---
Object.assign(window, {
  logNote,
  openLearn,
  closeLearn,
  toggleLearnTech,
  toggleAcc,
  openControlsModal,
  closeControlsModal,
  setHeroUnit,
  toggleHeroUnit,
  setOdoUnit,
  setChargeTarget,
  setBleMode,
  setEffMode,
  stepEff,
  resetTripRecorder,
  forgetSavedDevice,
  autoFixModelProfile,
  chooseZe1PackSize,
  openConnectHub,
  selectConnectTab,
  startBleRssiScan,
  refreshClassicDevices,
  connectWifiAdapter,
  closeAutoConnectModal,
  runAutoConnectFromPopup,
  resetLayout,
  closeWidgetModal,
  switchTab,
  onProfileChange,
  resetPeaks,
  handleConnectBtn,
  resetLink,
  readTpmsPressures,
  scanDtcs,
  clearDtcs,
  readServiceBackupSnapshot,
  exportServiceBackupJson,
  toggleAbrpBridge,
  toggleTelemetryLog,
  exportTelemetryCsv,
  clearTelemetryLog,
  downloadBuyerPdf,
  shareBuyerReport,
  exportCellsCsv,
  sendManualCanCmd,
  copyRawCanLog,
  clearRawCanLog,
  installPwaApp
});

// --- Startup ---
window.addEventListener('load', () => {
  syncControls();
  renderAdapterInfo();
  renderAbrpStatus();
  renderServicePanel();
  if (!restoreLastSession()) {
    renderEmptyWidgets();
    renderVehiclePowerUI(computeVehiclePowerState(0, false, true));
    renderLiveSagGraph();
  }
  if (state.bleMode === 'auto') setTimeout(() => autoConnectOnLoad(), 220);
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js');
}
