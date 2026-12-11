// LeafPulse v20.0 — Native Apple/OnePlus Tactile Cockpit HUD, Multi-Transport Hub,
// Adaptive Trip & Geo-Pin Range AI, Interactive Scrubbers & LeafMind Companion/Coach

import {
  initCopilotEngine,
  askLeafMind,
  askLeafMindSmart,
  expandLeafMindAnswer,
  getSuggestedPrompts,
  isCopilotVectorReady,
  analyzeLiveState,
  recordCompletedTrip,
  getLeafMindInspectorStats,
  getPureTextCorpusStats,
  warmPureTextCorpus,
  searchKnowledgeVault,
  getLearnedVaultCards,
  probeOnlineSources,
  getOnlineBrainState,
  subscribeOnlineState,
  initOnlineAutoConnect,
  getLearnedCacheStats,
  getEnvelopeAllocation,
  runRepetitiveReplay,
  getHallucinationEngineStats,
  getCoachingMode,
  setCoachingMode,
  getCoachingProfile,
  normalizeNativeHardwareProfile,
  resolveHardwareTier
} from '../ai/copilot-engine.js';
import { fetchLocalWeather } from '../ai/tools.js';
import { runSleepConsolidation } from '../ai/sleep-consolidator.js';
import { getVinLedgerSync, loadVinLedger, saveVinLedger } from '../ai/memory-store.js';

import {
  FACES,
  createMotionState,
  switchCockpitFace,
  tickAutoDriveMorph,
  updateFacePillGlider
} from './motion-engine.js';

import {
  createStageFxController,
  handleStageVisibility,
  stepStageFx,
  updateStageParticleMode,
  attachStageCanvas
} from './stage-fx.js';

import { interpolateNumericDisplay } from './num-roller.js';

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
  getOdoKm,
  recalcSnapEfficiency,
  persistLastSession,
  restoreLastSessionData
} from './state.js';

import { LEARN_TOPICS } from './learn.js';

import {
  withBusLock,
  resetBusLockQueue,
  isBusLockStale,
  sendCmd,
  clearRawCanLogBuffer,
  clearPendingCommand,
  onBleNotify,
  initCan,
  queryLbc,
  bindBestProfile,
  openFilteredScannerPicker,
  findPermittedDevice,
  primeNativeBleDevice,
  startNativeBackgroundService,
  updateNativeServiceStatus,
  stopNativeBackgroundService,
  getNativePowerStatus,
  requestNativeBatteryExemption,
  acquireWakeLock,
  releaseWakeLock,
  getTransportPlatformLabel,
  isNativeCapacitorBle,
  isNativeBleLocationEnabled,
  openNativeLocationSettings,
  hasNativeMultiTransport,
  scanNativeBleDevices,
  connectNativeBleById,
  listClassicObdDevices,
  createClassicObdDevice,
  createWifiObdDevice,
  downgradeStnFlowControl
} from './ble-transport.js';

import { createBleWatchdog } from './ble-watchdog.js';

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
  pollOdometerOnce,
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
  TEMP_BANDS,
  getVehicleTripProfile,
  getAmbientTempInfo,
  maybeRefreshLocalWeather,
  saveGeoPin,
  deleteGeoPin,
  finalizeActiveTrip,
  clearActiveTripOnly,
  persistActiveTrip
} from './trip.js';

import {
  recordOdometerAnchor,
  evaluateWalkAwayPark,
  promoteAutoParkToSavedPin,
  clearAutoParkPin
} from './trip-memory.js';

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

import {
  WINDOW_CORNERS,
  createDefaultControlState,
  getLeafControlModelMeta,
  evaluateControlSafety,
  computeWindowActuationPlan,
  probeBcmCapabilities,
  executeVehicleControlCommand,
  executeWindowControlPlan,
  stopAllActiveVehicleTests,
  clampWindowPct
} from './vehicle-controls.js';

import {
  DEFAULT_BCM_PREFS,
  loadServiceProPrefs,
  saveServiceProPrefs,
  applyTpmsWheelMap,
  rotateTpmsWheelMap,
  evaluateTpmsHealth,
  evaluateTpmsRelearnMatch,
  isVspWritableForModel,
  isEpbSupportedForModel,
  probeServiceCapabilities,
  startTpmsRelearnRoutine,
  applyBcmCustomization,
  applyVspCustomization,
  runEpbServiceMode,
  computeBrakeBlending,
  summarizeCellShunts
} from './service-pro.js';

// --- DOM Initialization ---
const kwhSegsEl = document.getElementById('kwhSegs');
if (kwhSegsEl) {
  for (let i = 0; i < 10; i++) {
    const s = document.createElement('div');
    s.className = 'kwh-seg';
    s.id = 'ks' + i;
    kwhSegsEl.appendChild(s);
  }
}

const hmLeft = document.getElementById('hmLeft');
const hmRight = document.getElementById('hmRight');
const hmRear = document.getElementById('hmRear');
if (hmLeft && hmRight && hmRear) {
  for (let i = 0; i < 96; i++) {
    const cell = document.createElement('div');
    cell.className = 'hm-cell';
    cell.id = 'hm' + i;
    cell.dataset.idx = String(i);
    if (i < 24) hmLeft.appendChild(cell);
    else if (i < 48) hmRight.appendChild(cell);
    else hmRear.appendChild(cell);
  }
}

const cellsChartEl = document.getElementById('cellsChartCanvas');

const histBarsEl = document.getElementById('histBars');
if (histBarsEl) {
  for (let i = 0; i < 12; i++) {
    const hb = document.createElement('div');
    hb.className = 'h-bar';
    hb.id = 'hb' + i;
    hb.style.height = '4px';
    histBarsEl.appendChild(hb);
  }
}

const packProfileEl = document.getElementById('packProfile');
if (packProfileEl) packProfileEl.value = state.selectedProfile;

// --- Core UI Helpers & Android Back / Swipe-Down Sheet Physics ---
export function logNote(msg) {
  const el = document.getElementById('bleLog');
  if (el) el.textContent = msg;
}

const MODAL_IDS = ['pinModal', 'widgetModal', 'autoConnectModal', 'learnModal', 'controlsModal'];
const TAB_ORDER = ['overview', 'trip', 'power', 'cells', 'tools'];

function pushOverlayHistory(id) {
  try {
    if (window.history && (!window.history.state || window.history.state.lpModal !== id)) {
      window.history.pushState({ lpModal: id, lpTab: state.activeTab }, '');
    }
  } catch (e) {}
}

function openOverlayModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('open');
  pushOverlayHistory(id);
}

function closeOverlayModal(id, e = null) {
  if (e && e.target !== e.currentTarget) return false;
  const el = document.getElementById(id);
  if (!el) return false;
  el.classList.remove('open');
  const sheet = el.querySelector('.modal-sheet');
  if (sheet) {
    sheet.style.transition = '';
    sheet.style.transform = '';
  }
  return true;
}

function bindSheetDrag(modalId, closeFn) {
  const backdrop = document.getElementById(modalId);
  const sheet = backdrop ? backdrop.querySelector('.modal-sheet') : null;
  if (!sheet) return;
  let startY = 0;
  let curDy = 0;
  let dragging = false;

  sheet.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    if (sheet.scrollTop > 2) return;
    if (e.target.closest && e.target.closest('.cp-thread, .lm-vault-list, .cp-chips, .cp-input-row, input, textarea, select')) return;
    startY = e.touches[0].clientY;
    curDy = 0;
    dragging = true;
    sheet.style.transition = 'none';
  }, { passive: true });

  sheet.addEventListener('touchmove', (e) => {
    if (!dragging) return;
    const dy = e.touches[0].clientY - startY;
    if (dy > 0 && sheet.scrollTop <= 2) {
      curDy = dy;
      sheet.style.transform = `translateY(${Math.min(340, dy)}px)`;
    }
  }, { passive: true });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    sheet.style.transition = '';
    if (curDy > 82) {
      haptic('light');
      closeFn();
    } else {
      sheet.style.transform = '';
    }
    curDy = 0;
  };
  sheet.addEventListener('touchend', endDrag);
  sheet.addEventListener('touchcancel', endDrag);
}

// --- Subtle Contextual Learn Drawer ---
export function openLearn(topicId) {
  const topic = LEARN_TOPICS[topicId];
  if (!topic) return;
  haptic('light');
  document.getElementById('learnTitle').textContent = topic.title;
  document.getElementById('learnSub').textContent = topic.subtitle;
  document.getElementById('learnPlain').textContent = topic.plain;
  document.getElementById('learnGuide').textContent = topic.guide;
  const techBox = document.getElementById('learnTechBox');
  techBox.textContent = topic.tech;
  techBox.classList.remove('open');
  document.getElementById('learnTechToggleBtn')?.classList.remove('open');
  openOverlayModal('learnModal');
}

export function toggleLearnTech() {
  haptic('tick');
  const box = document.getElementById('learnTechBox');
  const open = box.classList.toggle('open');
  document.getElementById('learnTechToggleBtn')?.classList.toggle('open', open);
}

export function closeLearn(e) {
  closeOverlayModal('learnModal', e);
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
  updateDiagDrawerSummary();
}

export function toggleAcc(id) {
  haptic('light');
  const el = document.getElementById(id);
  if (!el) return;
  const isOpen = el.classList.toggle('open');
  if (id === 'acc-console' && isOpen) {
    flushRawCanConsole();
  } else if (id === 'powerSagCard' && isOpen) {
    requestAnimationFrame(() => renderLiveSagGraph());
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

// --- Background GPS Watch & Weather Enrichment ---
function ensureGpsWatch() {
  if (!('geolocation' in navigator) || state.gpsWatchId) return;
  try {
    state.gpsWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        state.latestCoords = {
          lat: pos.coords.latitude.toFixed(6),
          lon: pos.coords.longitude.toFixed(6),
          alt: pos.coords.altitude,
          speed: pos.coords.speed,
          ts: Date.now()
        };
        maybeRefreshLocalWeather();
        if (state.activeTab === 'trip' || document.getElementById('pinModal')?.classList.contains('open')) {
          renderTripIntelUI();
        }
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 3000 }
    );
  } catch (e) {}
}
const ensureGpsForAbrp = ensureGpsWatch;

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
  haptic('select');
  const inp = document.getElementById('abrpTokenInput');
  const keyInp = document.getElementById('abrpApiKeyInput');
  const token = inp ? inp.value.trim() : state.abrp.token;
  const apiKey = keyInp ? keyInp.value.trim() : state.abrp.apiKey;
  const nextEnabled = !state.abrp.enabled;
  if (nextEnabled && (!token || !apiKey)) {
    haptic('warn');
    logNote('Enter both your free Iternio App API Key and ABRP Generic User Token first.');
    return;
  }
  setAbrpConfig(nextEnabled, token, apiKey);
  if (nextEnabled) {
    ensureGpsWatch();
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
  haptic('select');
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
  updateDiagDrawerSummary();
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

// --- Interactive 120s Trip & Voltage-Sag Sparkline Canvas (with Touch Crosshair Scrubber) ---
let sagChartBounds = null;

export function renderLiveSagGraph() {
  const canvas = document.getElementById('liveSagCanvas');
  const meta = document.getElementById('sagGraphMeta');
  const pts = state.graphHistory;
  const scrubPt = (pts && state.sagScrubIdx >= 0 && state.sagScrubIdx < pts.length) ? pts[state.sagScrubIdx] : null;

  if (meta) {
    if (scrubPt) {
      const secAgo = Math.max(0, Math.round((pts[pts.length - 1].t - scrubPt.t) / 1000));
      meta.textContent = `−${secAgo}s · ${scrubPt.spread} mV · ${scrubPt.kw >= 0 ? '+' : ''}${scrubPt.kw.toFixed(1)} kW`;
    } else {
      const vs = state.vehicleStats;
      meta.textContent = vs.peakSpread > 0
        ? `Peak ${vs.peakSpread} mV @ ${vs.peakSpreadAmps}A (#${vs.peakWeakIdx})`
        : 'Peak -- mV';
    }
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

  ctx.strokeStyle = 'rgba(140, 225, 255, 0.09)';
  ctx.lineWidth = 1;
  for (let g = 1; g <= 3; g++) {
    const y = Math.round((cssH / 4) * g) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(cssW, y);
    ctx.stroke();
  }

  if (!pts || pts.length < 2) {
    sagChartBounds = null;
    ctx.fillStyle = 'rgba(127, 147, 168, 0.85)';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Hold & drag to scrub 120s kW, V & cell sag', cssW / 2, cssH / 2 + 4);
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
  sagChartBounds = { padX, plotW, tStart, tSpan };

  // 1. Cell Spread (mV)
  const maxSpread = Math.max(60, ...pts.map(p => p.spread || 0));
  const ySpread = (p) => padY + plotH - Math.min(1, (p.spread || 0) / maxSpread) * plotH;
  ctx.beginPath();
  pts.forEach((p, idx) => {
    const x = xFor(p.t), y = ySpread(p);
    if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#ffb020';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.lineTo(xFor(pts[pts.length - 1].t), padY + plotH);
  ctx.lineTo(xFor(pts[0].t), padY + plotH);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 176, 32, 0.16)';
  ctx.fill();

  // 2. Pack Voltage
  const voltsArr = pts.map(p => p.volts || 350);
  const vLo = Math.min(...voltsArr) - 4;
  const vHi = Math.max(...voltsArr) + 4;
  const vSpan = Math.max(8, vHi - vLo);
  const yVolts = (p) => padY + plotH - ((p.volts - vLo) / vSpan) * plotH;
  ctx.beginPath();
  pts.forEach((p, idx) => {
    const x = xFor(p.t), y = yVolts(p);
    if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#1fe886';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // 3. kW Draw / Regen
  const maxKw = Math.max(15, ...pts.map(p => Math.abs(p.kw || 0)));
  const yKw = (p) => {
    const norm = ((p.kw || 0) + maxKw) / (2 * maxKw);
    return padY + plotH - Math.max(0, Math.min(1, norm)) * plotH;
  };
  ctx.beginPath();
  pts.forEach((p, idx) => {
    const x = xFor(p.t), y = yKw(p);
    if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#24d2ff';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (scrubPt) {
    const cx = xFor(scrubPt.t);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, padY);
    ctx.lineTo(cx, padY + plotH);
    ctx.stroke();
    ctx.restore();

    for (const [py, col] of [[ySpread(scrubPt), '#ffb020'], [yVolts(scrubPt), '#1fe886'], [yKw(scrubPt), '#24d2ff']]) {
      ctx.beginPath();
      ctx.arc(cx, py, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
  }

  const disp = scrubPt || pts[pts.length - 1];
  const ageTxt = scrubPt ? `−${Math.max(0, Math.round((tEnd - disp.t) / 1000))}s · ` : '';
  ctx.fillStyle = 'rgba(243, 247, 252, 0.88)';
  ctx.font = '700 9.5px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${ageTxt}${disp.kw >= 0 ? '+' : ''}${disp.kw.toFixed(1)} kW · ${disp.volts.toFixed(1)} V · ${disp.spread} mV`, 6, 13);
  ctx.restore();
}

const sagCanvasEl = document.getElementById('liveSagCanvas');
if (sagCanvasEl) {
  const handleSagScrub = (clientX) => {
    const pts = state.graphHistory;
    if (!pts || pts.length < 2 || !sagChartBounds) return;
    const rect = sagCanvasEl.getBoundingClientRect();
    const xRel = clampVal((clientX - rect.left - sagChartBounds.padX) / Math.max(1, sagChartBounds.plotW), 0, 1);
    const targetT = sagChartBounds.tStart + xRel * sagChartBounds.tSpan;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const diff = Math.abs(pts[i].t - targetT);
      if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
    }
    if (bestIdx !== state.sagScrubIdx) {
      state.sagScrubIdx = bestIdx;
      haptic('tick');
      renderLiveSagGraph();
    }
  };
  const endSagScrub = () => {
    if (state.sagScrubIdx >= 0) {
      state.sagScrubIdx = -1;
      renderLiveSagGraph();
    }
  };
  bindHoldScrub(sagCanvasEl, (x) => handleSagScrub(x), endSagScrub);
  sagCanvasEl.addEventListener('mousemove', (e) => { if (e.buttons === 1) handleSagScrub(e.clientX); });
  sagCanvasEl.addEventListener('mouseup', endSagScrub);
  sagCanvasEl.addEventListener('mouseleave', endSagScrub);
}

let holdScrubActive = false;
function bindHoldScrub(el, onScrub, onEnd) {
  let timer = null, sx = 0, sy = 0, lx = 0, ly = 0, armed = false;
  const reset = () => {
    clearTimeout(timer); timer = null;
    if (armed) { armed = false; setTimeout(() => { holdScrubActive = false; }, 0); onEnd(); }
  };
  el.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return reset();
    sx = lx = e.touches[0].clientX; sy = ly = e.touches[0].clientY;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null; armed = true; holdScrubActive = true;
      el.classList.add('scrubbing');
      haptic('select');
      onScrub(lx, ly);
    }, 160);
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    lx = t.clientX; ly = t.clientY;
    if (armed) {
      if (e.cancelable) e.preventDefault();
      onScrub(lx, ly);
    } else if (timer && Math.hypot(lx - sx, ly - sy) > 10) {
      clearTimeout(timer); timer = null;
    }
  }, { passive: false });
  const finish = () => { el.classList.remove('scrubbing'); reset(); };
  el.addEventListener('touchend', finish);
  el.addEventListener('touchcancel', finish);
  window.addEventListener('blur', finish);
}

function clampVal(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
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

export function resolveVehicleVisualAssets(spec, isChargingLive = false, kw = 0) {
  const id = String(spec?.id || '');
  const isZe1 = Boolean(spec?.ze1);
  const is62 = id === 'ze1_62';
  const isAze0 = !isZe1 && id.startsWith('aze0');
  let heroSrc = is62
    ? 'assets/v11/leaf-ze1-62-3q.webp'
    : (isZe1 ? 'assets/v11/leaf-ze1-40-3q.webp' : (isAze0 ? 'assets/v11/leaf-aze0-3q.webp' : 'assets/v11/leaf-ze0-3q.webp'));
  if (isChargingLive) {
    heroSrc = kw >= 12 ? 'assets/v11/leaf-charging-dcfc-3q.webp' : 'assets/v11/leaf-charging-ac-3q.webp';
  }
  const sideSrc = isZe1 ? 'assets/v11/leaf-ze1-side.webp' : 'assets/v11/leaf-ze0-side.webp';
  const chassisSrc = isZe1 ? 'assets/v11/chassis-top-ze1.webp' : 'assets/v11/chassis-top-ze0.webp';
  return { heroSrc, sideSrc, chassisSrc };
}export function syncControls() {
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
  const modeTag = state.effMode === 'eco' ? 'ECO' : (state.effMode === 'drv' ? 'DRV' : (state.effMode === 'auto' ? 'SMART' : 'CUST'));
  const modeChipTxtEl = document.getElementById('heroModeChipTxt');
  if (modeChipTxtEl) modeChipTxtEl.textContent = `${modeTag} ${activeEff.toFixed(2)}`;

  const visuals = resolveVehicleVisualAssets(spec, false, 0);
  const carImg = document.getElementById('heroCarImg');
  if (carImg && carImg.getAttribute('src') !== visuals.heroSrc) carImg.setAttribute('src', visuals.heroSrc);
  const sideImg = document.getElementById('tripSideCarImg');
  if (sideImg && sideImg.getAttribute('src') !== visuals.sideSrc) sideImg.setAttribute('src', visuals.sideSrc);
  const pwrImg = document.getElementById('pwrChassisImg');
  if (pwrImg && pwrImg.getAttribute('src') !== visuals.chassisSrc) pwrImg.setAttribute('src', visuals.chassisSrc);
  const cellsBg = document.getElementById('cellsChassisBg');
  if (cellsBg && cellsBg.getAttribute('src') !== visuals.chassisSrc) cellsBg.setAttribute('src', visuals.chassisSrc);

  const savedId = storageGet('lp_last_dev_id');
  const savedName = storageGet('lp_last_dev_name');
  document.getElementById('savedDevLbl').textContent = savedId ? (savedName || 'Saved Adapter') : 'Auto / Multi-Transport';
}

export function openControlsModal() {
  haptic('select');
  syncControls();
  openOverlayModal('controlsModal');
}

export function closeControlsModal(e) {
  closeOverlayModal('controlsModal', e);
}

export function setHeroUnit(u) {
  haptic('select');
  state.heroUnit = u;
  storageSet('lp_hero_unit', u);
  syncControls();
  if (state.latestSnap) renderHUD(state.latestSnap, !isBleConnected() || Boolean(state.busDiagStatus));
}

export function toggleHeroUnit() {
  setHeroUnit(state.heroUnit === 'pct' ? 'mi' : 'pct');
}

export function setOdoUnit(u) {
  haptic('select');
  if (!['auto', 'km', 'mi'].includes(u)) return;
  state.odoUnit = u;
  storageSet('lp_odo_unit', u);
  syncControls();
  if (state.latestSnap) renderHUD(state.latestSnap, !isBleConnected() || Boolean(state.busDiagStatus));
  else renderEmptyWidgets();
}

export function setChargeTarget(pct) {
  haptic('select');
  state.chargeTargetPct = [0, 80, 90].includes(pct) ? pct : 0;
  state.chargeAlertFired = false;
  storageSet('lp_charge_target', String(state.chargeTargetPct));
  syncControls();
  logNote(state.chargeTargetPct ? `Charge target chime set to ${state.chargeTargetPct}% SOC.` : 'Charge target chime disabled.');
}

function playChargeTargetChime(targetPct) {
  haptic('success');
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const notes = [587.33, 880.0];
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
  haptic('select');
  state.bleMode = m;
  storageSet('lp_ble_mode', m);
  syncControls();
  if (m === 'auto' && !isBleConnected()) {
    closeControlsModal();
    openConnectHub();
  }
}

export function setEffMode(m) {
  haptic('select');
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
  haptic('light');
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
  haptic('heavy');
  clearActiveTripOnly();
  renderTripIntelUI();
  logNote('Active trip cleared (learned weather & route memory preserved).');
  if (state.latestSnap) renderHUD(state.latestSnap, !isBleConnected() || Boolean(state.busDiagStatus));
}

export function forgetSavedDevice() {
  haptic('heavy');
  storageRemove('lp_last_dev_id');
  storageRemove('lp_last_dev_name');
  syncControls();
  logNote('Cleared saved adapter — tap Connect to pick BLE, BT Classic, or Wi-Fi.');
}

export function autoFixModelProfile() {
  haptic('success');
  state.selectedProfile = 'auto';
  storageSet('lp_profile', 'auto');
  document.getElementById('packProfile').value = 'auto';
  document.getElementById('mismatchBanner').classList.remove('visible');
  syncControls();
  logNote(`Auto-fixed model profile to ${state.detectedSpec.label}.`);
}

export function chooseZe1PackSize(specId) {
  haptic('select');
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
  haptic('light');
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

export function renderContinuityStatusUI(wd = state.watchdogStatus) {
  const pill = document.getElementById('acWatchdogStatus');
  const aggBtn = document.getElementById('acAggModeBtn');
  const stdBtn = document.getElementById('acStdModeBtn');
  const bgBtn = document.getElementById('acBgServiceBtn');

  if (aggBtn) aggBtn.classList.toggle('active', state.reconnectMode !== 'standard');
  if (stdBtn) stdBtn.classList.toggle('active', state.reconnectMode === 'standard');
  if (bgBtn) bgBtn.classList.toggle('active', Boolean(state.bgServiceEnabled));

  if (pill) {
    pill.classList.remove('is-burst', 'is-live');
    if (isBleConnected()) {
      pill.textContent = 'LIVE LINK';
      pill.classList.add('is-live');
    } else if (wd && wd.active) {
      const labelMap = {
        STRIKE_BURST: `BURST #${wd.attempts || 1}`,
        CRUISE_WATCH: `WATCH #${wd.attempts || 1}`,
        PASSIVE_SENTRY: `SENTRY #${wd.attempts || 1}`
      };
      pill.textContent = labelMap[wd.phase] || 'ARMED';
      pill.classList.add('is-burst');
    } else {
      pill.textContent = state.bleMode === 'auto' ? 'ARMED AUTO' : 'MANUAL';
    }
  }

  const stEl = document.getElementById('st');
  if (stEl && !isBleConnected() && wd && wd.active) {
    stEl.textContent = wd.phase === 'STRIKE_BURST' ? 'SEEKING' : 'WATCH';
  }
}

export function setReconnectMode(mode = 'aggressive') {
  haptic('select');
  state.reconnectMode = mode === 'standard' ? 'standard' : 'aggressive';
  storageSet('lp_reconnect_mode', state.reconnectMode);
  renderContinuityStatusUI();
  if (!isBleConnected() && state.bleMode === 'auto' && !state.userManuallyDisconnected) {
    bleWatchdog.boostBurst('manual_arm');
  }
  logNote(state.reconnectMode === 'aggressive'
    ? 'Aggressive 30s BLE burst enabled (~1s boarding strikes + LE scan priming).'
    : 'Standard power-saver BLE reconnect timing selected.');
}

export async function toggleBgKeepAlive() {
  haptic('select');
  state.bgServiceEnabled = !state.bgServiceEnabled;
  storageSet('lp_bg_service', state.bgServiceEnabled ? '1' : '0');
  const sf = getCapPlugin('SensorFusion');
  if (sf && typeof sf.setKeepAlive === 'function') {
    sf.setKeepAlive({ enabled: Boolean(state.bgServiceEnabled) }).catch(() => {});
  }
  if (state.bgServiceEnabled) {
    await startNativeBackgroundService('LeafPulse Background Link', isBleConnected() ? 'Streaming live OBD telemetry' : 'Watching for Leaf adapter');
    logNote('24/7 Background Continuity Service enabled.');
  } else {
    await stopNativeBackgroundService();
    logNote('Background Keep-Alive Service paused.');
  }
  renderContinuityStatusUI();
}

export async function requestBatteryOptimizationExemption() {
  haptic('select');
  await requestNativeBatteryExemption();
  setTimeout(async () => {
    const p = await getNativePowerStatus();
    const btn = document.getElementById('acBattExemptBtn');
    if (btn) btn.style.display = p && p.ignoringBatteryOptimizations === false ? 'block' : 'none';
  }, 1500);
}

export function saveAutoParkSpot() {
  haptic('success');
  const saved = promoteAutoParkToSavedPin('Parked Spot');
  if (saved) {
    clearAutoParkPin();
    renderTripIntelUI();
    logNote(`Saved parked spot pin (${Number(saved.lat).toFixed(4)}, ${Number(saved.lon).toFixed(4)}).`);
  } else {
    haptic('warn');
    logNote('Parked pin does not have GPS coordinates yet.');
  }
}

export function dismissAutoParkSpot() {
  haptic('light');
  clearAutoParkPin();
  renderTripIntelUI();
}

export async function openConnectHub() {
  const permittedDev = await findPermittedDevice();
  const savedId = storageGet('lp_last_dev_id');
  const savedName = (permittedDev && permittedDev.name) || storageGet('lp_last_dev_name');
  const titleEl = document.getElementById('acTitle');
  const descEl = document.getElementById('acDesc');
  const primBtn = document.getElementById('acPrimaryBtn');
  const forgetBtn = document.getElementById('acForgetBtn');

  if (forgetBtn) {
    forgetBtn.style.display = savedId ? 'block' : 'none';
  }

  if (permittedDev) {
    titleEl.textContent = `Direct Link: ${savedName || 'OBD Adapter'}`;
    descEl.textContent = `1-tap native reconnect ready for ${savedName || 'your saved adapter'}, or switch transport below.`;
    primBtn.textContent = `Connect ${savedName || 'Saved Adapter'}`;
  } else {
    titleEl.textContent = 'Connect OBD-II Adapter';
    descEl.textContent = hasNativeMultiTransport()
      ? 'Native multi-transport ready: BLE 4.0+, Bluetooth Classic SPP, or Wi-Fi ELM327 TCP.'
      : 'Turn your Leaf ON and connect via BLE (install the Android APK for BT Classic & Wi-Fi TCP).';
    primBtn.textContent = isNativeCapacitorBle() ? 'Scan Nearby OBD Scanners' : 'Find & Connect BLE Scanner';
  }
  renderContinuityStatusUI();
  getNativePowerStatus().then((p) => {
    const btn = document.getElementById('acBattExemptBtn');
    if (btn) btn.style.display = p && p.ignoringBatteryOptimizations === false ? 'block' : 'none';
  }).catch(() => {});
  selectConnectTab(state.transportMode || 'ble');
  openOverlayModal('autoConnectModal');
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
  closeOverlayModal('autoConnectModal');
}

export async function runAutoConnectFromPopup(forcePicker) {
  haptic(20);
  if (!forcePicker && isNativeCapacitorBle() && !storageGet('lp_last_dev_id')) {
    await startBleRssiScan();
    return;
  }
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
  if (listEl) listEl.innerHTML = '<div class="safe-note" style="text-align:center;">Scanning nearby BLE &amp; paired BT Classic OBD adapters...</div>';

  let latestBle = [];
  let pairedClassicObd = [];

  const renderCombinedList = (scanFinished = false) => {
    if (!listEl) return;
    const sortedBle = latestBle.slice().sort((a, b) =>
      Number(b.likelyObd) - Number(a.likelyObd) || Number(Boolean(a.unnamed)) - Number(Boolean(b.unnamed)) || b.rssi - a.rssi
    );
    if (!sortedBle.length && !pairedClassicObd.length) {
      if (!scanFinished) return;
      listEl.innerHTML = '';
      isNativeBleLocationEnabled().then((locOn) => {
        if (!listEl) return;
        const msg = document.createElement('div');
        msg.className = 'safe-note';
        msg.style.textAlign = 'center';
        if (!locOn) {
          msg.innerHTML = '<div style="color:var(--amber);margin-bottom:8px;">No BLE scanners appeared — Android often requires Device Location ON for Bluetooth LE scans.</div>';
          const locBtn = document.createElement('button');
          locBtn.className = 'pill-btn primary';
          locBtn.textContent = 'Enable Location for BLE Scan';
          locBtn.onclick = () => openNativeLocationSettings();
          msg.appendChild(locBtn);
        } else {
          msg.textContent = 'No BLE OBD adapters found. If using a Bluetooth 2.0/3.0 ELM327 or OBDLink, pair it in Android Settings and use the BT Classic tab above.';
        }
        listEl.appendChild(msg);
      }).catch(() => {});
      return;
    }

    listEl.innerHTML = '';
    for (const dev of sortedBle.slice(0, 12)) {
      const b = document.createElement('button');
      b.className = 'dev-item' + (dev.likelyObd ? ' obd' : '');
      const strong = dev.rssi >= -70;
      const tag = dev.likelyObd ? ' · OBD-II' : (dev.unnamed ? ' · BLE' : '');
      b.innerHTML = `<div><div class="dev-name">${escHtml(dev.name)}</div><div class="dev-sub">${escHtml(dev.deviceId)}${tag}</div></div><span class="rssi-pill${strong ? ' strong' : ''}">${dev.rssi} dBm</span>`;
      b.onclick = () => connectScannedBleDevice(dev.deviceId, dev.name);
      listEl.appendChild(b);
    }
    for (const dev of pairedClassicObd.slice(0, 6)) {
      const b = document.createElement('button');
      b.className = 'dev-item obd';
      b.innerHTML = `<div><div class="dev-name">${escHtml(dev.name)}</div><div class="dev-sub">${escHtml(dev.address)} · Paired Bluetooth Classic</div></div><span class="rssi-pill strong">PAIRED CLASSIC</span>`;
      b.onclick = () => connectClassicAdapter(dev.address, dev.name);
      listEl.appendChild(b);
    }
  };

  if (hasNativeMultiTransport()) {
    listClassicObdDevices()
      .then((devs) => {
        pairedClassicObd = (devs || []).filter(d => d.likelyObd);
        if (pairedClassicObd.length) renderCombinedList(false);
      })
      .catch(() => {});
  }

  try {
    stopActiveBleScan = await scanNativeBleDevices((devices) => {
      latestBle = devices || [];
      renderCombinedList(false);
    }, 6000);
    setTimeout(() => {
      if (btn) btn.textContent = 'Scan Nearby (RSSI)';
      renderCombinedList(true);
    }, 6100);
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
    document.getElementById('st').textContent = state.latestSnap ? 'CACHED' : 'STANDBY';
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
    document.getElementById('st').textContent = state.latestSnap ? 'CACHED' : 'STANDBY';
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
    document.getElementById('st').textContent = state.latestSnap ? 'CACHED' : 'STANDBY';
    logNote(`Wi-Fi TCP: ${err.message}`);
    updateConnButtons(false);
  }
}

// --- Zero-Thrash Interactive Widgets, Instrument Cards & Long-Press Customization ---
export function saveLayout() {
  storageSet('lp_v5_layout', JSON.stringify(state.layout));
  if (state.latestSnap) renderHUD(state.latestSnap, !isBleConnected() || Boolean(state.busDiagStatus));
  else renderEmptyWidgets();
}

export function resetLayout() {
  haptic('heavy');
  state.layout = Object.assign({}, DEFAULT_LAYOUT);
  saveLayout();
  logNote('Reset widget layout to default.');
}

export function cycleInstCard(key) {
  if (!['kwh', 'volt', 'amps'].includes(key)) return;
  haptic('light');
  state.instFlip[key] = ((state.instFlip[key] || 0) + 1) % 3;
  if (state.latestSnap) {
    renderInstSubtitles(state.latestSnap, !isBleConnected() && !state.pollingActive ? true : false);
  }
}

function renderInstSubtitles(d, isChargingLive = false) {
  if (!d) return;
  const kwhMode = state.instFlip.kwh || 0;
  const hasKwh = d.remainKwh !== null && d.remainKwh !== undefined && d.healthCapKwh !== null && d.healthCapKwh !== undefined;
  const kSub = document.getElementById('mKwhSub');
  if (kSub) {
    if (kwhMode === 1) kSub.textContent = d.whPerMi ? `${d.whPerMi} Wh/mi` : '-- Wh/mi';
    else if (kwhMode === 2) kSub.textContent = d.smartRange && d.smartRange.drivableMiles !== null ? `Smart ${d.smartRange.drivableMiles} mi` : 'Smart -- mi';
    else kSub.textContent = `Cap ${hasKwh ? d.healthCapKwh : '--'} kWh`;
  }

  const voltMode = state.instFlip.volt || 0;
  const vSub = document.getElementById('mVoltSub');
  if (vSub) {
    if (voltMode === 1) vSub.textContent = `Min ${d.vMin} / ${d.vMax}`;
    else if (voltMode === 2) vSub.textContent = `Spread ${d.spread} mV`;
    else vSub.textContent = `Avg ${d.vAvg} mV`;
  }

  const ampMode = state.instFlip.amps || 0;
  const aSub = document.getElementById('mAmpsSub');
  if (aSub) {
    if (ampMode === 1) aSub.textContent = `Peak ${state.peakAmps} A`;
    else if (ampMode === 2) aSub.textContent = isChargingLive ? `Added +${(d.chargeAddedKwh || 0).toFixed(2)} kWh` : (d.pwr.isRegen ? 'Regen Flow' : 'Net Discharge');
    else aSub.textContent = `${isChargingLive ? '+' : ''}${d.kw} kW`;
  }
}

function bindSlotInteraction(el, slotKey, isTile) {
  if (!el) return;
  let tickTimer = null;
  let openTimer = null;
  let startX = 0;
  let startY = 0;
  let moved = false;
  let longPressed = false;
  let active = false;

  const clearTimers = () => {
    clearTimeout(tickTimer);
    clearTimeout(openTimer);
  };

  const onStart = (x, y) => {
    clearTimers();
    startX = x;
    startY = y;
    moved = false;
    longPressed = false;
    active = true;
    el.classList.add('is-pressed');
    tickTimer = setTimeout(() => {
      if (!moved && active) haptic('tick');
    }, 200);
    openTimer = setTimeout(() => {
      if (moved || !active) return;
      longPressed = true;
      el.classList.remove('is-pressed');
      el.classList.add('holding');
      haptic('heavy');
      openWidgetModal(slotKey, isTile);
    }, 420);
  };

  const onMove = (x, y) => {
    if (!active) return;
    if (Math.abs(x - startX) > 10 || Math.abs(y - startY) > 10) {
      moved = true;
      clearTimers();
      el.classList.remove('is-pressed', 'holding');
    }
  };

  const onEnd = (triggerTap) => {
    if (!active) return;
    active = false;
    clearTimers();
    el.classList.remove('is-pressed');
    if (triggerTap && !moved && !longPressed) {
      el.classList.remove('holding');
      if (isTile) {
        haptic('light');
        state.tileFlip[slotKey] = (state.tileFlip[slotKey] || 0) ^ 1;
        renderTileInto(slotKey, state.layout[slotKey], state.latestSnap);
      } else {
        const wId = state.layout[slotKey];
        if (wId === 'smart_trip') {
          switchTab('trip');
        } else {
          const topicMap = {
            power_split: 'sag',
            pack_outlook: 'soh',
            cell_summary: 'spread',
            charge_timers: 'ready_state'
          };
          openLearn(topicMap[wId] || 'soh');
        }
      }
    }
  };

  el.addEventListener('touchstart', (e) => { if (e.touches.length === 1) onStart(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
  el.addEventListener('touchmove', (e) => { if (e.touches.length === 1) onMove(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
  el.addEventListener('touchend', () => onEnd(true));
  el.addEventListener('touchcancel', () => onEnd(false));
  el.addEventListener('mousedown', (e) => { if (e.button === 0) onStart(e.clientX, e.clientY); });
  el.addEventListener('mousemove', (e) => { if (e.buttons === 1) onMove(e.clientX, e.clientY); });
  el.addEventListener('mouseup', () => onEnd(true));
  el.addEventListener('mouseleave', () => onEnd(false));
}

function getPreviewBadgeForOption(id, isTile) {
  const d = state.latestSnap;
  const vs = state.vehicleStats;
  if (isTile) {
    if (id === 'soh') return d ? fmtSoh(d.soh, d.sohSource) : '--%';
    if (id === 'spread') return d ? `${d.spread} mV` : '-- mV';
    if (id === 'v12') return state.volt12V !== null ? `${state.volt12V.toFixed(1)} V` : '-- V';
    if (id === 'gids') return (d && d.gids !== null) ? `${d.gids}` : '--';
    if (id === 'hx') return d ? fmtHx(d.hx) : '--%';
    if (id === 'temp') return (d && d.avgF !== null) ? `${d.avgF}°F` : '--°F';
    if (id === 'dashMi') return `${state.learnedEff.toFixed(2)} mi/kWh`;
    if (id === 'localMi') return state.smartRange && state.smartRange.drivableMiles !== null ? `${Math.round(state.smartRange.drivableMiles)} mi` : '-- mi';
    if (id === 'whMi') return state.smartRange ? `${state.smartRange.whPerMi} Wh/mi` : '--';
    if (id === 'odo') return formatOdo(vs.odo).text;
    if (id === 'qc') return vs.qc !== null ? String(vs.qc) : '--';
    if (id === 'l1l2') return vs.l1l2 !== null ? String(vs.l1l2) : '--';
    if (id === 'sag') return vs.peakSpread > 0 ? `${vs.peakSpread} mV` : '--';
    return '';
  }
  if (id === 'power_split') return d ? `${d.amps} A` : '-- A';
  if (id === 'pack_outlook') return d && d.soh !== null ? `${d.soh}%` : '--%';
  if (id === 'cell_summary') return d ? `${d.spread} mV` : '-- mV';
  if (id === 'charge_timers') return d && d.chg ? (d.chg.curve_label || '--') : '--';
  if (id === 'smart_trip') return state.smartRange && state.smartRange.drivableMiles !== null ? `${Math.round(state.smartRange.drivableMiles)} mi` : '--';
  return '';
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
    const liveVal = getPreviewBadgeForOption(id, isTile);
    const statusTxt = current === id ? `Active · ${liveVal}` : (liveVal || 'Select');
    btn.innerHTML = `<span>${catalog[id].label}</span><span class="opt-preview">${statusTxt}</span>`;
    btn.onclick = () => {
      haptic('select');
      state.layout[slotKey] = id;
      saveLayout();
      closeWidgetModal();
    };
    optsEl.appendChild(btn);
  });
  openOverlayModal('widgetModal');
}

export function closeWidgetModal(e) {
  if (!closeOverlayModal('widgetModal', e)) return;
  document.querySelectorAll('.holding,.is-pressed').forEach(n => n.classList.remove('holding', 'is-pressed'));
}

bindSlotInteraction(document.getElementById('slot-a'), 'slotA', false);
bindSlotInteraction(document.getElementById('slot-b'), 'slotB', false);
bindSlotInteraction(document.getElementById('tile-1'), 'tile1', true);
bindSlotInteraction(document.getElementById('tile-2'), 'tile2', true);
bindSlotInteraction(document.getElementById('tile-3'), 'tile3', true);

// --- 5-Tab Gliding Dock, Smooth Directional Views & Horizontal Touch Swipe ---
function updateDockPill(name) {
  const pill = document.getElementById('dockPill');
  const idx = Math.max(0, TAB_ORDER.indexOf(name));
  if (pill) {
    pill.style.transform = `translateX(${idx * 100}%)`;
  }
}

export function switchTab(name, skipHistory = false) {
  if (!TAB_ORDER.includes(name)) return;
  const prevName = state.activeTab || 'overview';
  if (prevName === name) {
    haptic('light');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  haptic('select');
  const prevIdx = TAB_ORDER.indexOf(prevName);
  const nextIdx = TAB_ORDER.indexOf(name);
  const dirClass = nextIdx > prevIdx ? 'slide-right' : 'slide-left';

  state.activeTab = name;
  TAB_ORDER.forEach(t => {
    const viewEl = document.getElementById('view-' + t);
    const tabEl = document.getElementById('tab-' + t);
    if (viewEl) {
      viewEl.classList.remove('slide-right', 'slide-left');
      viewEl.classList.toggle('active', t === name);
      if (t === name) viewEl.classList.add(dirClass);
    }
    if (tabEl) tabEl.classList.toggle('active', t === name);
  });
  updateDockPill(name);

  if (!skipHistory && name !== 'overview') {
    try {
      window.history.pushState({ lpTab: name }, '');
    } catch (e) {}
  }

  if (name === 'power') {
    requestAnimationFrame(() => renderLiveSagGraph());
  } else if (name === 'cells') {
    requestAnimationFrame(() => { if (state.latestSnap) renderCellsChart(state.latestSnap); });
  } else if (name === 'trip') {
    ensureGpsWatch();
    maybeRefreshLocalWeather();
    renderTripIntelUI();
  } else if (name === 'tools') {
    renderVcStudioUI();
  }
}

{
  let swX = 0, swY = 0, swT = 0, swTracking = false;
  let swInputEl = null, swChipsEl = null, swChipsScrollStart = 0;
  document.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    swInputEl = null;
    swChipsEl = null;
    swChipsScrollStart = 0;
    if (e.target.closest('.raw-can-box,.modal-backdrop,select,textarea,.seg-pill,.conn-tabs')) {
      swTracking = false;
      return;
    }
    const touchedInput = e.target.closest('input');
    if (touchedInput) {
      const t = (touchedInput.type || 'text').toLowerCase();
      const nonText = t === 'range' || t === 'checkbox' || t === 'radio' || t === 'color' || t === 'file';
      const activelyEditing = document.activeElement === touchedInput && String(touchedInput.value || '').length > 0;
      if (nonText || activelyEditing) {
        swTracking = false;
        return;
      }
      swInputEl = touchedInput;
    }
    swChipsEl = e.target.closest('.cp-chips');
    if (swChipsEl) swChipsScrollStart = swChipsEl.scrollLeft;
    swTracking = true;
    swX = e.touches[0].clientX;
    swY = e.touches[0].clientY;
    swT = Date.now();
  }, { passive: true });

  document.addEventListener('touchcancel', () => {
    swTracking = false;
    swInputEl = null;
    swChipsEl = null;
  }, { passive: true });

  document.addEventListener('touchend', (e) => {
    if (!swTracking || !e.changedTouches.length) return;
    const inputEl = swInputEl;
    const chipsEl = swChipsEl;
    const chipsStart = swChipsScrollStart;
    swTracking = false;
    swInputEl = null;
    swChipsEl = null;
    if (holdScrubActive) return;
    if (chipsEl && Math.abs(chipsEl.scrollLeft - chipsStart) > 2) return;
    const dx = e.changedTouches[0].clientX - swX;
    const dy = e.changedTouches[0].clientY - swY;
    const dt = Date.now() - swT;
    if (dt > 450 || Math.abs(dx) < 58 || Math.abs(dx) < Math.abs(dy) * 1.45) return;
    if (inputEl) {
      try { inputEl.blur(); } catch (err) {}
    }
    const idx = TAB_ORDER.indexOf(state.activeTab || 'overview');
    const nextIdx = dx < 0 ? idx + 1 : idx - 1;
    if (nextIdx >= 0 && nextIdx < TAB_ORDER.length) {
      switchTab(TAB_ORDER[nextIdx]);
    }
  }, { passive: true });
}

export function onProfileChange() {
  state.selectedProfile = document.getElementById('packProfile').value;
  storageSet('lp_profile', state.selectedProfile);
  haptic('select');
  syncControls();
  renderVcStudioUI();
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
  haptic('heavy');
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

// --- Synchronized 96-Cell Bar & Physical Pack Map Touch Scrubbers ---
let lockedCellIdx = -1;

function selectScrubbedCell(idx, lockCell = false) {
  if (idx < 0 || idx >= 96 || !state.latestCells.length) return;
  if (lockCell) lockedCellIdx = idx;
  if (idx !== state.lastScrubIdx || lockCell) {
    if (state.lastScrubIdx >= 0 && state.lastScrubIdx !== idx) {
      document.getElementById('b' + state.lastScrubIdx)?.classList.remove('active');
      document.getElementById('hm' + state.lastScrubIdx)?.classList.remove('active');
    }
    document.getElementById('b' + idx)?.classList.add('active');
    document.getElementById('hm' + idx)?.classList.add('active');
    state.lastScrubIdx = idx;
    haptic('tick');

    const shuntTag = state.shuntCells.has(idx) ? ' · SHUNT' : '';
    const bankLabel = idx < 24 ? 'L' : (idx < 48 ? 'R' : 'Rear');
    const mv = state.latestCells[idx];
    const vAvg = state.latestSnap ? state.latestSnap.vAvg : 0;
    const delta = (mv !== null && mv !== undefined && vAvg) ? mv - vAvg : 0;
    const deltaTxt = vAvg ? ` (${delta >= 0 ? '+' : ''}${delta})` : '';
    const scrubEl = document.getElementById('scrubInfo');
    if (scrubEl) {
      scrubEl.classList.toggle('locked', lockedCellIdx >= 0);
      scrubEl.textContent = (mv === null || mv === undefined)
        ? `#${idx + 1} (${bankLabel}): N/A${shuntTag}`
        : `#${idx + 1} (${bankLabel}): ${mv} mV${deltaTxt}${shuntTag}`;
    }
    if (state.latestSnap) renderCellsChart(state.latestSnap);
  }
}

export function unlockCellScrub() {
  if (lockedCellIdx < 0 && state.lastScrubIdx < 0) return;
  haptic('light');
  lockedCellIdx = -1;
  clearCellScrub(true);
}

let cellChartFilter = 'all'; // 'all' | 'shunts' | 'weak'

export function setCellChartFilter(mode) {
  cellChartFilter = ['all', 'shunts', 'weak'].includes(mode) ? mode : 'all';
  haptic('tick');
  document.querySelectorAll('#cellFilterBar .cell-filter-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cfilter === cellChartFilter);
  });
  if (state.latestSnap) {
    renderCellsChart(state.latestSnap);
    applyCellHeatmapFilter(state.latestSnap);
  }
}

function getWeakestTenSet(cells) {
  const ranked = [];
  for (let i = 0; i < cells.length; i++) {
    const v = cells[i];
    if (v !== null && v !== undefined) ranked.push({ i, v });
  }
  ranked.sort((a, b) => a.v - b.v);
  return new Set(ranked.slice(0, 10).map(r => r.i));
}

function applyCellHeatmapFilter(d) {
  const cells = d && Array.isArray(d.cells) ? d.cells : [];
  const weakSet = cellChartFilter === 'weak' ? getWeakestTenSet(cells) : null;
  for (let i = 0; i < 96; i++) {
    const hm = document.getElementById('hm' + i);
    if (!hm) continue;
    let dim = false;
    if (cellChartFilter === 'shunts') dim = !state.shuntCells.has(i);
    else if (cellChartFilter === 'weak') dim = weakSet ? !weakSet.has(i) : false;
    hm.style.opacity = dim ? '0.24' : '1';
  }
}

export function renderCellsChart(d) {
  if (!cellsChartEl) return;
  const ctx = cellsChartEl.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = cellsChartEl.clientWidth || 320;
  const cssH = cellsChartEl.clientHeight || 132;
  if (cellsChartEl.width !== Math.round(cssW * dpr) || cellsChartEl.height !== Math.round(cssH * dpr)) {
    cellsChartEl.width = Math.round(cssW * dpr);
    cellsChartEl.height = Math.round(cssH * dpr);
  }
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssW, cssH);

  const cells = d && Array.isArray(d.cells) ? d.cells : [];
  if (cells.length < 96) {
    ctx.fillStyle = 'rgba(127, 147, 168, 0.8)';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Awaiting 96-cell LBC telemetry · Hold & drag to scrub', cssW / 2, cssH / 2 + 4);
    ctx.restore();
    return;
  }

  const padX = 6, padTop = 14, padBot = 8;
  const plotW = Math.max(1, cssW - padX * 2);
  const plotH = Math.max(1, cssH - padTop - padBot);
  const floor = Math.min(d.vMin - 18, 3550);
  const span = Math.max((d.vMax + 15) - floor, 100);
  const slotW = plotW / 96;
  const barW = Math.max(1.2, slotW - 0.8);
  const weakSet = cellChartFilter === 'weak' ? getWeakestTenSet(cells) : null;

  for (let i = 0; i < 96; i++) {
    const mv = cells[i];
    const isShunt = state.shuntCells.has(i);
    const isActive = state.lastScrubIdx === i;
    const isDim = (cellChartFilter === 'shunts' && !isShunt) || (cellChartFilter === 'weak' && weakSet && !weakSet.has(i));
    const x = padX + i * slotW;
    ctx.globalAlpha = isActive ? 1 : (isDim ? 0.2 : 1);

    if (mv === null || mv === undefined) {
      ctx.fillStyle = isActive ? '#ffffff' : (isShunt ? '#b66cff' : 'rgba(255,255,255,0.14)');
      ctx.fillRect(x, padTop + plotH - 6, barW, 6);
      continue;
    }
    const norm = Math.max(0.05, Math.min(1, (mv - floor) / span));
    const h = Math.max(4, norm * plotH);
    const topY = padTop + plotH - h;
    const isWeak = !isShunt && ((weakSet && weakSet.has(i)) || (mv <= d.vMin + 10 && !d.isBalanced));
    ctx.fillStyle = isActive ? '#ffffff' : (isShunt ? '#b66cff' : (isWeak ? '#ff4757' : '#1fe886'));
    ctx.fillRect(x, topY, barW, h);

    // LeafSpy-beating Shunt-Active Crown Beacon above every actively balancing cell
    if (isShunt) {
      ctx.fillStyle = '#e5b8ff';
      ctx.beginPath();
      ctx.arc(x + barW * 0.5, Math.max(5, topY - 4), 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  // Triple Min / Avg / Max dashed reference rails with crisp right-aligned mV callouts
  const drawRail = (val, color, label) => {
    if (!val) return;
    const n = Math.max(0, Math.min(1, (val - floor) / span));
    const y = padTop + plotH - n * plotH;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(padX, y);
    ctx.lineTo(padX + plotW, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.font = '700 8.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${label} ${val}`, padX + plotW - 2, Math.max(9, y - 2.5));
  };
  drawRail(d.vMax, 'rgba(31, 232, 134, 0.72)', 'MAX');
  drawRail(d.vAvg, 'rgba(36, 210, 255, 0.82)', 'AVG');
  drawRail(d.vMin, 'rgba(255, 176, 32, 0.78)', 'MIN');

  if (state.lastScrubIdx >= 0 && state.lastScrubIdx < 96) {
    const cx = padX + (state.lastScrubIdx + 0.5) * slotW;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, padTop);
    ctx.lineTo(cx, padTop + plotH);
    ctx.stroke();
  }
  ctx.restore();
}

function clearCellScrub(force = false) {
  if (!force && lockedCellIdx >= 0) return;
  if (state.lastScrubIdx >= 0) {
    document.getElementById('hm' + state.lastScrubIdx)?.classList.remove('active');
  }
  state.lastScrubIdx = -1;
  const scrubEl = document.getElementById('scrubInfo');
  if (scrubEl) scrubEl.classList.remove('locked');
  if (state.latestSnap) {
    if (scrubEl) scrubEl.textContent = `Avg ${state.latestSnap.vAvg} mV`;
    renderCellsChart(state.latestSnap);
  }
}

function handleScrub(clientX) {
  if (!cellsChartEl || !state.latestCells.length) return;
  const rect = cellsChartEl.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(0.999, (clientX - rect.left) / Math.max(1, rect.width)));
  selectScrubbedCell(Math.floor(ratio * 96));
}

if (cellsChartEl) {
  bindHoldScrub(cellsChartEl, (x) => handleScrub(x), () => clearCellScrub(false));
  cellsChartEl.addEventListener('mousemove', (e) => { if (e.buttons === 1) handleScrub(e.clientX); });
  cellsChartEl.addEventListener('mouseup', () => clearCellScrub(false));
  cellsChartEl.addEventListener('mouseleave', () => clearCellScrub(false));
}

const packMapWrap = document.querySelector('.pack-map-wrap');
if (packMapWrap) {
  const scrubMapPoint = (clientX, clientY) => {
    const hit = document.elementFromPoint(clientX, clientY)?.closest('.hm-cell');
    if (hit && hit.dataset.idx !== undefined) {
      selectScrubbedCell(parseInt(hit.dataset.idx, 10));
    }
  };
  packMapWrap.addEventListener('click', (e) => {
    const hit = e.target?.closest('.hm-cell');
    if (!hit || hit.dataset.idx === undefined) return;
    const idx = parseInt(hit.dataset.idx, 10);
    if (lockedCellIdx === idx) unlockCellScrub();
    else selectScrubbedCell(idx, true);
  });
  bindHoldScrub(packMapWrap, scrubMapPoint, () => clearCellScrub(false));
  packMapWrap.addEventListener('mousedown', (e) => scrubMapPoint(e.clientX, e.clientY));
  packMapWrap.addEventListener('mousemove', (e) => { if (e.buttons === 1) scrubMapPoint(e.clientX, e.clientY); });
  packMapWrap.addEventListener('mouseup', () => clearCellScrub(false));
}

const manualInputEl = document.getElementById('manualCanInput');
if (manualInputEl) {
  manualInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      sendManualCanCmd();
    }
  });
}

// --- Adaptive Trip & Geo-Pin Intelligence UI ---
export function renderTripIntelUI() {
  const d = state.latestSnap;
  const spec = (d && d.spec) ? d.spec : getCurrentModelSpec();
  const profile = getVehicleTripProfile();
  const smart = state.smartRange;
  const amb = getAmbientTempInfo(d ? d.avgF : null);

  const milesEl = document.getElementById('trSmartMiles');
  const rateEl = document.getElementById('trSmartRate');
  const confEl = document.getElementById('trConfBadge');
  const useBtn = document.getElementById('trUseSmartBtn');

  if (milesEl) {
    const miVal = (smart && smart.drivableMiles !== null && smart.drivableMiles !== undefined)
      ? Math.round(smart.drivableMiles)
      : (d && d.milesSelected !== null ? Math.round(d.milesSelected) : '--');
    milesEl.innerHTML = `${miVal} <span>mi</span>`;
  }
  if (rateEl) {
    const eff = smart ? smart.predictedEff : state.learnedEff;
    const wh = smart ? smart.whPerMi : Math.round(1000 / Math.max(1, eff));
    rateEl.textContent = `${eff.toFixed(2)} mi/kWh · ${wh} Wh/mi`;
  }
  if (confEl) {
    const cPct = smart ? smart.confidencePct : Math.min(97, Math.round((profile.learnedMiles / (profile.learnedMiles + 10)) * 100));
    confEl.textContent = cPct >= 65 ? `${cPct}% LEARNED` : (cPct >= 20 ? `${cPct}% ADAPTING` : 'CALIBRATING');
  }
  if (useBtn) {
    const isSmartActive = state.effMode === 'auto';
    useBtn.textContent = isSmartActive ? 'Active on Cockpit' : 'Use Smart Range';
    useBtn.classList.toggle('primary', isSmartActive);
    useBtn.classList.toggle('success', !isSmartActive);
  }

  const cw = document.getElementById('trChipWeather');
  const cs = document.getElementById('trChipStyle');
  const ct = document.getElementById('trChipTerrain');
  if (cw) cw.textContent = smart ? smart.weatherTag : `${Math.round(amb.tempF)}°F Ambient`;
  if (cs) cs.textContent = smart ? smart.styleTag : `Balanced · ${profile.regenPctEwma || 18}% Regen`;
  if (ct) ct.textContent = smart ? smart.terrainTag : (profile.climbFtPerMiEwma >= 25 ? `Hilly (${profile.climbFtPerMiEwma} ft/mi)` : 'Flat Route');

  const hzLbl = document.getElementById('tripHorizonLbl');
  const hzPct = document.getElementById('tripHorizonPct');
  const hzFill = document.getElementById('tripHorizonFill');
  if (hzLbl && hzPct && hzFill) {
    const leadPin = smart?.pinForecasts?.find(f => !f.isHere && f.arrivalSocPct !== null);
    if (leadPin) {
      hzLbl.textContent = `DEST · ${leadPin.pin.name.toUpperCase()} (${leadPin.roadMiles.toFixed(1)} mi)`;
      hzPct.textContent = leadPin.arrivalSocPct > 0 ? `${leadPin.arrivalSocPct}% ARRIVAL` : 'SHORT';
      hzFill.style.width = `${clampVal(leadPin.arrivalSocPct, 6, 100)}%`;
    } else {
      const miLeft = smart?.drivableMiles ?? state.latestSnap?.milesSelected ?? null;
      hzLbl.textContent = miLeft !== null ? `HORIZON · ~${Math.round(miLeft)} MI REMAINING` : 'HORIZON FORECAST · READY';
      const socPct = state.latestSnap?.soc ?? 50;
      hzPct.textContent = state.latestSnap ? `${socPct.toFixed(0)}% SOC` : '--% ARRIVAL';
      hzFill.style.width = `${clampVal(socPct, 6, 100)}%`;
    }
  }

  const gpsLbl = document.getElementById('trGpsFixLbl');
  if (gpsLbl) {
    if (smart && smart.currentPin) {
      gpsLbl.textContent = `At ${smart.currentPin.name}`;
      gpsLbl.style.color = 'var(--green)';
    } else if (state.latestCoords) {
      const altTxt = (state.latestCoords.alt !== null && state.latestCoords.alt !== undefined)
        ? ` · ${Math.round(state.latestCoords.alt * 3.28084)} ft`
        : '';
      gpsLbl.textContent = `GPS Lock${altTxt}`;
      gpsLbl.style.color = 'var(--cyan)';
    } else {
      gpsLbl.textContent = 'GPS Needed to Pin';
      gpsLbl.style.color = 'var(--muted)';
    }
  }

  const pins = Array.isArray(state.geoPins) ? state.geoPins : [];
  const homePin = pins.find(p => p.id === 'home');
  const workPin = pins.find(p => p.id === 'work');
  const hBtn = document.getElementById('pinHomeBtn');
  const wBtn = document.getElementById('pinWorkBtn');
  if (hBtn) hBtn.textContent = homePin ? 'Update Home' : 'Pin Home';
  if (wBtn) wBtn.textContent = workPin ? 'Update Work' : 'Pin Work';

  const pinListEl = document.getElementById('geoPinsList');
  if (pinListEl) {
    if (!pins.length) {
      pinListEl.innerHTML = '<div class="safe-note" style="margin-top:4px;">Pin Home &amp; Work once at your driveway/office. LeafPulse learns your exact hills, weather, and commute kWh, and auto-completes trips upon arrival without false-stopping at red lights.</div>';
    } else {
      const forecasts = (smart && Array.isArray(smart.pinForecasts))
        ? smart.pinForecasts
        : pins.map(pin => ({ pin, isHere: false, roadMiles: null, estKwh: null, elevDeltaFt: null, arrivalSocPct: null, status: 'unknown' }));
      pinListEl.innerHTML = forecasts.map(f => {
        const p = f.pin;
        const distTxt = f.isHere ? 'Here now' : (f.roadMiles !== null ? `${f.roadMiles.toFixed(1)} mi` : 'GPS ready');
        const elevTxt = (f.elevDeltaFt !== null && Math.abs(f.elevDeltaFt) >= 35) ? ` · ${f.elevDeltaFt > 0 ? '+' : ''}${f.elevDeltaFt} ft` : '';
        const kwhTxt = f.estKwh !== null ? ` · ~${f.estKwh.toFixed(1)} kWh` : '';
        const routeTxt = f.usedCorridor ? ' · Learned route' : '';
        let pillTxt = 'PINNED';
        let pillCls = '';
        if (f.isHere) {
          pillTxt = `AT ${p.name.toUpperCase()}`;
          pillCls = ' here';
        } else if (f.arrivalSocPct !== null) {
          pillTxt = f.arrivalSocPct > 0 ? `Arr ~${f.arrivalSocPct}%` : 'SHORT';
          if (f.status === 'tight') pillCls = ' tight';
          else if (f.status === 'unreachable') pillCls = ' warn';
        }
        return `<div class="pin-card${f.isHere ? ' here' : ''}">
          <div>
            <div class="pin-title">${escHtml(p.name)}</div>
            <div class="pin-meta">${distTxt}${elevTxt}${kwhTxt}${routeTxt}</div>
          </div>
          <div class="pin-right">
            <span class="pin-soc-pill${pillCls}">${pillTxt}</span>
            <button class="pin-del-btn" onclick="removeGeoPin('${escHtml(p.id)}')" title="Remove pin" aria-label="Remove pin"><svg class="lp-ico-xs" viewBox="0 0 24 24" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
          </div>
        </div>`;
      }).join('');
    }
  }

  const parkCard = document.getElementById('tripParkCard');
  if (parkCard) {
    const pk = state.autoParkPin;
    if (pk && pk.ts && (Date.now() - pk.ts) < 24 * 3600 * 1000) {
      parkCard.style.display = 'block';
      const minsAgo = Math.max(0, Math.round((Date.now() - pk.ts) / 60000));
      const tEl = document.getElementById('tripParkTime');
      const mEl = document.getElementById('tripParkMeta');
      if (tEl) tEl.textContent = minsAgo < 1 ? 'Just parked' : `${minsAgo}m ago`;
      if (mEl) {
        const coordStr = (Number.isFinite(Number(pk.lat)) && Number.isFinite(Number(pk.lon)))
          ? `${Number(pk.lat).toFixed(4)}, ${Number(pk.lon).toFixed(4)}`
          : 'Location pending GPS';
        const socStr = pk.soc !== null && pk.soc !== undefined ? `${pk.soc.toFixed(0)}% SOC` : '--% SOC';
        const miStr = pk.milesDriven > 0 ? ` · ${pk.milesDriven.toFixed(1)} mi drive` : '';
        mEl.textContent = `${coordStr} · ${socStr}${miStr} (Walk-away sensor ${pk.recentSteps || 8}+ steps)`;
      }
    } else {
      parkCard.style.display = 'none';
    }
  }

  const trip = state.activeTrip;
  const sessEl = document.getElementById('trSessionState');
  if (sessEl) {
    if (trip && trip.active) {
      const stoppedSec = trip.stoppedSinceMs ? Math.round((Date.now() - trip.stoppedSinceMs) / 1000) : 0;
      const fromTxt = trip.originName && trip.originName !== 'Current Start' ? ` · From ${trip.originName}` : '';
      const recTxt = trip.reconciledMiles > 0 ? ` · Odo +${trip.reconciledMiles.toFixed(1)} mi` : '';
      sessEl.textContent = stoppedSec >= 10
        ? `STOPPED (${stoppedSec}s)${fromTxt}${recTxt}`
        : `DRIVING LIVE${fromTxt}${recTxt}`;
      sessEl.style.color = 'var(--green)';
    } else {
      sessEl.textContent = 'IDLE · Auto-starts when driving';
      sessEl.style.color = 'var(--text)';
    }
  }

  const miNow = (trip && trip.active) ? trip.miles : (state.tripData.miles || 0);
  const kwhNow = (trip && trip.active) ? trip.netKwh : (state.tripData.netKwhUsed || 0);
  const effNow = (miNow >= 0.08 && kwhNow > 0.005) ? Math.min(8.0, miNow / kwhNow).toFixed(2) : '--';
  const regenNow = (trip && trip.active && trip.dischargeKwh > 0.01)
    ? Math.round((trip.regenKwh / trip.dischargeKwh) * 100)
    : 0;

  const tMi = document.getElementById('trLiveMi'); if (tMi) tMi.textContent = `${miNow.toFixed(1)} mi`;
  const tKw = document.getElementById('trLiveKwh'); if (tKw) tKw.textContent = `${kwhNow.toFixed(2)} kWh`;
  const tEf = document.getElementById('trLiveEff'); if (tEf) tEf.textContent = effNow === '--' ? '--' : `${effNow} mi/kWh`;
  const tRg = document.getElementById('trLiveRegen'); if (tRg) tRg.textContent = `${regenNow}%`;

  const tripConfEl = document.getElementById('tripLabConf');
  const tripGradeEl = document.getElementById('tripLabGrade');
  const tripRegenEl = document.getElementById('tripLabRegen');
  const tripMultEl = document.getElementById('tripLabTempMult');
  if (tripConfEl) {
    const band = d?.system1?.conformal?.arrivalSocBand;
    tripConfEl.textContent = Array.isArray(band) && band.length === 2
      ? `${band[0].toFixed(0)}–${band[1].toFixed(0)}%`
      : (smart?.confidencePct ? `${smart.confidencePct}% conf` : '--%');
  }
  if (tripGradeEl) {
    const wh = smart ? smart.whPerMi : Math.round(1000 / Math.max(1, state.learnedEff || 3.5));
    const climb = profile.climbFtPerMiEwma ? `${Math.round(profile.climbFtPerMiEwma)}ft/mi` : 'flat';
    tripGradeEl.textContent = `${wh} Wh/mi · ${climb}`;
  }
  if (tripRegenEl) {
    const rKwh = (trip && trip.active && Number.isFinite(trip.regenKwh)) ? trip.regenKwh : 0;
    tripRegenEl.textContent = `${rKwh.toFixed(2)} kWh (${regenNow}%)`;
  }
  if (tripMultEl) {
    const bandObj = TEMP_BANDS.find(b => b.key === (smart?.tempBand || 'mild'));
    const mult = bandObj ? bandObj.mult : 1.0;
    tripMultEl.textContent = `${mult.toFixed(2)}× (${Math.round(amb.tempF)}°F)`;
  }

  const learnTot = document.getElementById('trLearnedTotal');
  if (learnTot) learnTot.textContent = `${(profile.learnedMiles || 0).toFixed(1)} mi learned`;

  const bandsEl = document.getElementById('trTempBands');
  if (bandsEl) {
    const activeBandKey = smart ? smart.tempBand : null;
    bandsEl.innerHTML = TEMP_BANDS.map(b => {
      const rec = profile.tempBuckets && profile.tempBuckets[b.key];
      const hasData = rec && rec.miles >= 0.2 && rec.eff;
      const val = hasData ? rec.eff.toFixed(1) : `~${(spec.ecoEff * b.mult).toFixed(1)}`;
      const sub = hasData ? `${rec.miles.toFixed(0)}mi` : 'est';
      return `<div class="tb-box${activeBandKey === b.key ? ' active' : ''}">
        <div class="tb-lbl">${b.label}</div>
        <div class="tb-val">${val}</div>
        <div class="tb-sub">${sub}</div>
      </div>`;
    }).join('');
  }

  const histEl = document.getElementById('trHistoryList');
  if (histEl) {
    const hist = (state.tripIntelStore && Array.isArray(state.tripIntelStore.history)) ? state.tripIntelStore.history : [];
    if (!hist.length) {
      histEl.innerHTML = '<div class="safe-note" style="margin-top:8px;">Completed trips auto-log here when you arrive at a pinned place, plug in, or park.</div>';
    } else {
      histEl.innerHTML = hist.slice(0, 6).map(h => {
        const elev = h.climbFt >= 25 ? ` · +${h.climbFt}ft climb` : '';
        const odoTag = h.reconciledMiles > 0
          ? ` · Odo +${h.reconciledMiles.toFixed(1)}mi`
          : (h.odometerVerified ? ' · Odo' : '');
        return `<div class="trip-hist-item">
          <div class="trip-hist-top"><span>${escHtml(h.originName)} → ${escHtml(h.destName)}</span><span style="color:var(--green);">${h.eff.toFixed(2)} mi/kWh</span></div>
          <div class="trip-hist-sub">${h.miles.toFixed(1)} mi · ${h.netKwh.toFixed(2)} kWh net (${h.regenPct}% regen) · ${h.avgTempF}°F · ${h.whPerMi} Wh/mi${elev}${odoTag}</div>
        </div>`;
      }).join('');
    }
  }
}

function withCurrentGpsFix(onCoords) {
  ensureGpsWatch();
  if (state.latestCoords) {
    onCoords(state.latestCoords);
    return;
  }
  if ('geolocation' in navigator) {
    logNote('Acquiring GPS fix to drop pin...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.latestCoords = {
          lat: pos.coords.latitude.toFixed(6),
          lon: pos.coords.longitude.toFixed(6),
          alt: pos.coords.altitude,
          speed: pos.coords.speed,
          ts: Date.now()
        };
        maybeRefreshLocalWeather();
        onCoords(state.latestCoords);
      },
      () => {
        haptic('warn');
        logNote('Allow Location permission so LeafPulse can pin Home, Work & hills.');
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 10000 }
    );
  }
}

export function quickPinPlace(kind) {
  haptic('select');
  withCurrentGpsFix((c) => {
    const label = kind === 'home' ? 'Home' : 'Work';
    saveGeoPin({ kind, name: label, lat: c.lat, lon: c.lon, altM: c.alt });
    haptic('success');
    renderTripIntelUI();
    logNote(`Pinned ${label} (${Number(c.lat).toFixed(4)}, ${Number(c.lon).toFixed(4)}) for auto-arrival & forecasts.`);
  });
}

export function openCustomPinModal() {
  haptic('select');
  ensureGpsWatch();
  const lbl = document.getElementById('pinCoordsLbl');
  const inp = document.getElementById('pinNameInput');
  if (inp) inp.value = '';
  if (lbl) {
    lbl.textContent = state.latestCoords
      ? `GPS Fix: ${state.latestCoords.lat}, ${state.latestCoords.lon}`
      : 'Acquiring GPS coordinates...';
  }
  openOverlayModal('pinModal');
  if (!state.latestCoords) {
    withCurrentGpsFix((c) => {
      const l = document.getElementById('pinCoordsLbl');
      if (l) l.textContent = `GPS Fix: ${c.lat}, ${c.lon}`;
    });
  }
}

export function closePinModal(e) {
  closeOverlayModal('pinModal', e);
}

export function saveCustomPinFromModal() {
  const kind = document.getElementById('pinKindSelect')?.value || 'charger';
  const rawName = (document.getElementById('pinNameInput')?.value || '').trim();
  withCurrentGpsFix((c) => {
    const pin = saveGeoPin({ kind, name: rawName, lat: c.lat, lon: c.lon, altM: c.alt });
    haptic('success');
    closePinModal();
    renderTripIntelUI();
    if (pin) logNote(`Saved pin "${pin.name}" at your current location.`);
  });
}

export function removeGeoPin(id) {
  haptic('heavy');
  deleteGeoPin(id);
  renderTripIntelUI();
  logNote('Removed saved location pin.');
}

export function finishTripNow() {
  if (!state.activeTrip || !state.activeTrip.active) {
    haptic('warn');
    logNote('No active drive in progress yet — starts automatically when you roll.');
    return;
  }
  const done = finalizeActiveTrip('manual', null, Date.now());
  if (!done) {
    haptic('light');
    logNote('Drive was under 0.15 mi — cleared stub without skewing averages.');
    return;
  }
  renderTripIntelUI();
  if (state.latestSnap) {
    recalcSnapEfficiency(state.latestSnap);
    renderHUD(state.latestSnap, !isBleConnected() || Boolean(state.busDiagStatus));
  }
}

export function activateSmartEffMode() {
  setEffMode('auto');
  renderTripIntelUI();
  logNote('Cockpit hero range now uses Adaptive Smart Range (local weather + hills + style).');
}

function handleTripCompleted(entry) {
  if (!entry) return;
  haptic('success');
  logNote(`Trip learned: ${entry.miles.toFixed(1)} mi · ${entry.eff.toFixed(2)} mi/kWh (${entry.regenPct}% regen) → ${entry.destName}.`);
  recordCompletedTrip({
    miles: entry.miles,
    kwh: entry.kwh,
    avgSpeedMph: entry.avgMph || 38,
    tempF: entry.tempF ?? 65,
    regenRatio: (entry.regenPct || 0) / 100
  }, state.vehicleVin).then(() => {
    const vaultPlugin = getCapPlugin('VaultStorage');
    if (vaultPlugin) {
      const writeFn = vaultPlugin.put || vaultPlugin.putCompartment;
      if (typeof writeFn === 'function') {
        const key = `trip_${Date.now()}`;
        const value = JSON.stringify(entry);
        writeFn.call(vaultPlugin, { compartment: 'history', key, value, json: value }).catch(() => {});
      }
      if (typeof vaultPlugin.scheduleSleepConsolidation === 'function') {
        vaultPlugin.scheduleSleepConsolidation({ cadence: 'auto' }).catch(() => {});
      }
    }
  }).catch(() => {});
  renderTripIntelUI();
}

// --- Visual Spatial TPMS Studio, Guided Relearn & Persistent BCM/VSP/EPB Service Studio ---
const serviceProPrefs = loadServiceProPrefs();
let lastTpmsRenderKey = '';
let lastBrakeRenderKey = '';

export function renderTpmsUI() {
  const mapped = applyTpmsWheelMap(state.tpmsPsi || {}, serviceProPrefs.tpmsWheelMap);
  const renderKey = `${mapped.fl}|${mapped.fr}|${mapped.rl}|${mapped.rr}|${serviceProPrefs.tpmsTargetPsi}|${state.carCanStatus}`;
  if (renderKey === lastTpmsRenderKey) return;
  lastTpmsRenderKey = renderKey;

  const health = evaluateTpmsHealth(mapped, serviceProPrefs.tpmsTargetPsi);
  const fmt = (x) => (x !== null && x !== undefined && x >= 15) ? `${x.toFixed(1)} PSI` : '-- PSI';

  const posMap = [
    ['fl', 'FL'],
    ['fr', 'FR'],
    ['rl', 'RL'],
    ['rr', 'RR']
  ];
  for (const [key, suf] of posMap) {
    const c = health.corners[key];
    const psiEl = document.getElementById(`psi${suf}`);
    if (psiEl) psiEl.textContent = fmt(c.psi);
    const deltaEl = document.getElementById(`tpmsDelta${suf}`);
    if (deltaEl) deltaEl.textContent = c.label;
    const podEl = document.getElementById(`tpmsPod${suf}`);
    if (podEl) {
      podEl.classList.remove('is-ok', 'is-warn', 'is-low', 'is-high');
      if (c.status !== 'stale') podEl.classList.add(`is-${c.status}`);
    }
  }

  const hdr = document.getElementById('tpmsHdrVal');
  if (hdr) hdr.textContent = `${mapped.fl ?? '--'}/${mapped.fr ?? '--'}/${mapped.rl ?? '--'}/${mapped.rr ?? '--'}`;

  const targetEl = document.getElementById('tpmsTargetVal');
  if (targetEl) targetEl.textContent = `${health.target} PSI`;

  const healthEl = document.getElementById('tpmsHealthLine');
  if (healthEl) {
    const evOnlyHint = (health.validCount === 0 && state.carCanStatus === 'ev_only')
      ? 'CAR-CAN pins 6/14 silent — 0x385 TPMS requires CAR-CAN'
      : health.summary;
    healthEl.textContent = evOnlyHint;
    healthEl.classList.remove('is-ok', 'is-warn', 'is-danger');
    if (health.severity !== 'muted') healthEl.classList.add(`is-${health.severity}`);
  }

  // Update Guided BCM Relearn 35/32/29/26 PSI corner match steps
  const relearn = evaluateTpmsRelearnMatch(state.tpmsPsi || {});
  const stepIdMap = { fl: 'tpmsStepFl', fr: 'tpmsStepFr', rr: 'tpmsStepRr', rl: 'tpmsStepRl' };
  for (const s of relearn.steps) {
    const el = document.getElementById(stepIdMap[s.key]);
    if (el) el.classList.toggle('matched', s.matched);
  }
}

export function stepTpmsTarget(delta) {
  serviceProPrefs.tpmsTargetPsi = Math.max(28, Math.min(44, (serviceProPrefs.tpmsTargetPsi || 36) + Number(delta || 0)));
  saveServiceProPrefs({ tpmsTargetPsi: serviceProPrefs.tpmsTargetPsi });
  haptic('tick');
  renderTpmsUI();
}

export function rotateTpmsMap(pattern) {
  serviceProPrefs.tpmsWheelMap = rotateTpmsWheelMap(serviceProPrefs.tpmsWheelMap, pattern);
  saveServiceProPrefs({ tpmsWheelMap: serviceProPrefs.tpmsWheelMap });
  haptic('select');
  renderTpmsUI();
  logNote(pattern === 'reset'
    ? 'TPMS wheel corner mapping reset to factory FL/FR/RL/RR.'
    : `TPMS wheel labels rotated (${pattern === 'cross' ? 'Cross' : 'Front ↔ Rear'}) cleanly.`);
}

export async function startTpmsRelearn() {
  haptic('select');
  const noteEl = document.getElementById('tpmsRelearnNote');
  if (noteEl) noteEl.textContent = 'Sending BCM 0x745 TPMS Registration Routine (31 01 01 01)...';
  const res = await startTpmsRelearnRoutine(getVcSafetyCtx());
  if (noteEl) noteEl.textContent = res.message;
  haptic(res.ok ? 'success' : 'warn');
  logNote(res.message);
}

export function renderServiceProStudioUI() {
  const bcm = serviceProPrefs.bcm;
  document.querySelectorAll('#acc-bcm-pro .svc-seg[data-bcm-group]').forEach((seg) => {
    const key = seg.dataset.bcmGroup;
    const curVal = String(bcm[key]);
    seg.querySelectorAll('.svc-seg-btn').forEach((btn) => {
      btn.classList.toggle('active', String(btn.dataset.val) === curVal);
    });
  });

  const chirpBtn = document.getElementById('bcmChirpToggle');
  if (chirpBtn) {
    chirpBtn.classList.toggle('active', Boolean(bcm.lockHornChirp));
    chirpBtn.setAttribute('aria-pressed', bcm.lockHornChirp ? 'true' : 'false');
    chirpBtn.textContent = bcm.lockHornChirp ? 'On' : 'Off';
  }

  const vsp = serviceProPrefs.vsp;
  const vspIds = [
    ['vspStartupBtn', 'startupChime'],
    ['vspForwardBtn', 'forwardSound'],
    ['vspReverseBtn', 'reverseSound'],
    ['vspChargeBtn', 'chargeChime']
  ];
  for (const [id, key] of vspIds) {
    document.getElementById(id)?.classList.toggle('active', Boolean(vsp[key]));
  }

  const vspCompat = isVspWritableForModel(
    state.selectedProfile,
    state.vehicleYear,
    state.vehicleChassis,
    state.detectedSpec
  );
  const vspNote = document.getElementById('vspCompatNote');
  const capVsp = state.ecuCapabilities?.vsp;
  if (vspNote) {
    vspNote.textContent = (capVsp && capVsp.probed && capVsp.lastDiag) ? capVsp.lastDiag : vspCompat.reason;
  }
  const vspSaveBtn = document.getElementById('vspSaveBtn');
  if (vspSaveBtn) vspSaveBtn.disabled = !vspCompat.writable;

  const epbCompat = isEpbSupportedForModel(
    state.selectedProfile,
    state.vehicleYear,
    state.vehicleChassis,
    state.detectedSpec
  );
  const epbNote = document.getElementById('epbCompatNote');
  const capEpb = state.ecuCapabilities?.epb;
  if (epbNote) {
    epbNote.textContent = (capEpb && capEpb.probed && capEpb.lastDiag) ? capEpb.lastDiag : epbCompat.reason;
  }
  const epbLockLive = !epbCompat.supported && (isBleConnected() || Boolean(state.vehicleVin));
  const epbRetractBtn = document.getElementById('epbRetractBtn');
  const epbClampBtn = document.getElementById('epbClampBtn');
  if (epbRetractBtn) epbRetractBtn.disabled = epbLockLive;
  if (epbClampBtn) epbClampBtn.disabled = epbLockLive;

  const probeEl = document.getElementById('svcProbeSummary');
  if (probeEl) {
    const capBcm = state.ecuCapabilities?.bcm;
    const busTxt = state.carCanStatus === 'ev_only' ? 'EV-CAN Only' : (state.carCanStatus === 'live' ? 'CAR-CAN Live' : 'Not Probed');
    const bcmTxt = capBcm?.probed ? (capBcm.sessionOk ? 'BCM Ready' : 'BCM Silent/NRC') : 'BCM Unprobed';
    const vspTxt = !vspCompat.writable ? 'VSP Locked' : (capVsp?.probed ? (capVsp.writable ? 'VSP Ready' : 'VSP Check') : 'VSP Probeable');
    const epbTxt = epbCompat.supported ? (capEpb?.probed ? (capEpb.securityRequired ? 'EPB 0x27 Lock' : 'EPB Ready') : 'ZE1 EPB') : 'EPB N/A';
    probeEl.textContent = `${busTxt} · ${bcmTxt} · ${vspTxt} · ${epbTxt}`;
    probeEl.classList.toggle('is-ready', Boolean(capBcm?.sessionOk));
    probeEl.classList.toggle('is-warn', Boolean(capBcm?.probed && !capBcm.sessionOk));
  }

  const safety = evaluateControlSafety(getVcSafetyCtx());
  const badge = document.getElementById('bcmProBadge');
  if (badge) badge.textContent = safety.label;
}

export async function probeServiceEcus() {
  haptic('select');
  const fb = document.getElementById('svcProFeedback');
  if (fb) fb.textContent = 'Probing BCM (0x745), VSP (0x73F), and ABS/EPB (0x740) sessions...';
  const res = await probeServiceCapabilities(getVcSafetyCtx());
  renderServiceProStudioUI();
  renderVcStudioUI();
  if (fb) fb.textContent = res.message;
  haptic(res.ok ? 'success' : 'warn');
  logNote(res.message);
}

export function setBcmPref(key, val) {
  serviceProPrefs.bcm[key] = val;
  saveServiceProPrefs({ bcm: serviceProPrefs.bcm });
  haptic('tick');
  renderServiceProStudioUI();
}

export function toggleBcmBool(key) {
  serviceProPrefs.bcm[key] = !serviceProPrefs.bcm[key];
  saveServiceProPrefs({ bcm: serviceProPrefs.bcm });
  haptic('tick');
  renderServiceProStudioUI();
}

export async function saveBcmProSettings() {
  haptic('select');
  const fb = document.getElementById('svcProFeedback');
  if (fb) fb.textContent = 'Writing BCM customization rules to 0x745...';
  const res = await applyBcmCustomization(serviceProPrefs.bcm, getVcSafetyCtx());
  renderServiceProStudioUI();
  if (fb) fb.textContent = res.message;
  haptic(res.ok ? 'success' : 'warn');
  logNote(res.message);
}

export function resetBcmProDefaults() {
  serviceProPrefs.bcm = Object.assign({}, DEFAULT_BCM_PREFS);
  saveServiceProPrefs({ bcm: serviceProPrefs.bcm });
  haptic('select');
  renderServiceProStudioUI();
  const fb = document.getElementById('svcProFeedback');
  if (fb) fb.textContent = 'BCM preferences reset to Nissan factory defaults. Tap Write BCM Settings to apply.';
}

export function toggleVspPref(key) {
  serviceProPrefs.vsp[key] = !serviceProPrefs.vsp[key];
  saveServiceProPrefs({ vsp: serviceProPrefs.vsp });
  haptic('tick');
  renderServiceProStudioUI();
}

export async function saveVspProSettings() {
  haptic('select');
  const fb = document.getElementById('svcProFeedback');
  if (fb) fb.textContent = 'Sending VSP sound mask to ECU 0x73F...';
  const res = await applyVspCustomization(serviceProPrefs.vsp, getVcSafetyCtx());
  renderServiceProStudioUI();
  if (fb) fb.textContent = res.message;
  haptic(res.ok ? 'success' : 'warn');
  logNote(res.message);
}

export async function triggerEpbService(action) {
  haptic('medium');
  const fb = document.getElementById('svcProFeedback');
  if (fb) fb.textContent = `Sending ZE1 EPB ${action === 'retract' ? 'retract' : 'recalibrate'} routine to 0x740...`;
  const res = await runEpbServiceMode(action, getVcSafetyCtx());
  renderServiceProStudioUI();
  if (fb) fb.textContent = res.message;
  haptic(res.ok ? 'success' : 'warn');
  logNote(res.message);
}

function renderBrakeBlendingUI(d) {
  const hasBrakeTelemetry = Boolean(state.canPower?.hasLiveBrakePressure);
  const b = computeBrakeBlending({
    kw: d?.kw ?? 0,
    speedKph: state.canPower?.speedKph ?? 0,
    brakeBar: state.canPower?.brakeBar ?? 0,
    isCharging: Boolean(d?.pwr?.isCharging),
    hasBrakeTelemetry
  });
  const key = `${b.grade}|${b.regenKw}|${b.frictionKw}|${b.barLabel}|${b.regenSharePct}`;
  if (key === lastBrakeRenderKey) return;
  lastBrakeRenderKey = key;

  const gradeEl = document.getElementById('brakeGradeBadge');
  if (gradeEl) gradeEl.textContent = b.grade;
  const rFill = document.getElementById('brakeRegenFill');
  const fFill = document.getElementById('brakeFrictionFill');
  if (rFill) rFill.style.width = `${b.regenSharePct}%`;
  if (fFill) fFill.style.width = `${b.frictionSharePct}%`;
  const rVal = document.getElementById('brakeRegenVal');
  if (rVal) rVal.textContent = `${b.regenKw.toFixed(1)} kW (${b.regenSharePct}%)`;
  const fVal = document.getElementById('brakeFrictionVal');
  if (fVal) fVal.textContent = b.telemetryAvailable ? `${b.frictionKw.toFixed(1)} kW (${b.frictionSharePct}%)` : 'Unmeasured';
  const barVal = document.getElementById('brakeBarVal');
  if (barVal) barVal.textContent = b.barLabel;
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

// --- Zero-Thrash Living Widget & Tile Renderers ---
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

  if (el.dataset.metricId !== metricId) {
    el.dataset.metricId = metricId;
    el.innerHTML = `<div class="mini-lbl"></div><div class="mini-val"></div><div class="tile-meter"><div class="tile-meter-fill"></div></div><div class="mini-sub"></div>`;
  }

  let lbl = '', val = '--', sub = '', pct = 0, barCol = 'var(--cyan)';
  const vs = state.vehicleStats;
  const altMode = Boolean(state.tileFlip[tileKey]);
  const sr = state.smartRange;

  if (metricId === 'soh') {
    lbl = 'Health SOH';
    val = d ? fmtSoh(d.soh, d.sohSource) : '--%';
    pct = (d && d.soh !== null) ? clampVal(d.soh, 5, 100) : 0;
    barCol = (d && d.soh >= 75) ? 'var(--green)' : (d && d.soh >= 60 ? 'var(--amber)' : 'var(--red)');
    sub = altMode
      ? (d && d.spec ? `${d.spec.ahMax}Ah spec` : 'Factory spec')
      : (d ? (d.soh === null ? 'Awaiting 2161' : `${d.ah} Ah`) : 'Pack cap');
  } else if (metricId === 'spread') {
    lbl = 'Cell Spread';
    val = d ? d.spread + ' mV' : '-- mV';
    pct = d ? clampVal((d.spread / 100) * 100, 6, 100) : 0;
    barCol = (d && d.spread <= 30) ? 'var(--green)' : (d && d.spread <= 60 ? 'var(--amber)' : 'var(--red)');
    sub = altMode
      ? (d ? `${d.vMin}–${d.vMax} mV` : 'Range mV')
      : (d ? (d.isBalanced ? 'Balanced' : `Low #${d.weakIdx}`) : '96 cells');
  } else if (metricId === 'v12') {
    lbl = '12V Aux';
    val = state.volt12V !== null ? state.volt12V.toFixed(1) + ' V' : '-- V';
    pct = state.volt12V !== null ? clampVal(((state.volt12V - 11.4) / 3.0) * 100, 5, 100) : 0;
    barCol = (state.volt12V >= 12.6) ? 'var(--green)' : (state.volt12V >= 12.1 ? 'var(--amber)' : 'var(--red)');
    sub = altMode
      ? 'DC-DC Check'
      : (state.volt12V !== null ? (state.volt12V >= 12.6 ? 'Healthy' : 'Check 12V') : 'Polling');
  } else if (metricId === 'gids') {
    lbl = 'Energy GIDs';
    val = (d && d.gids !== null && d.gids !== undefined) ? String(d.gids) : '--';
    const maxGid = d && d.kwhUsable ? (d.kwhUsable * 1000) / 77.5 : 281;
    pct = (d && d.gids !== null) ? clampVal((d.gids / maxGid) * 100, 4, 100) : 0;
    barCol = 'var(--cyan)';
    sub = (d && d.remainKwh !== null && d.remainKwh !== undefined) ? `${d.remainKwh} kWh` : '77.5 Wh/u';
  } else if (metricId === 'hx') {
    lbl = 'Hx Health';
    val = d ? fmtHx(d.hx) : '--%';
    pct = (d && d.hx !== null) ? clampVal(d.hx, 5, 100) : 0;
    barCol = (d && d.hx >= 70) ? 'var(--green)' : 'var(--amber)';
    sub = altMode && d && d.soh !== null && d.hx !== null ? `Gap ${Math.round(d.soh - d.hx)} pts` : 'Conductance';
  } else if (metricId === 'temp') {
    lbl = 'Pack Temp';
    val = (d && d.avgF !== null && d.avgF !== undefined) ? `${d.avgF}°F` : '--°F';
    pct = (d && d.avgF !== null) ? clampVal((d.avgF / 120) * 100, 6, 100) : 0;
    barCol = (d && d.avgF > 98) ? 'var(--red)' : (d && d.avgF < 36 ? 'var(--cyan)' : 'var(--green)');
    sub = altMode && state.canPower.outTempF !== null ? `Out ${state.canPower.outTempF}°F` : 'Pack sensors';
  } else if (metricId === 'dashMi') {
    lbl = 'Trip Avg';
    val = state.learnedEff.toFixed(2);
    pct = clampVal((state.learnedEff / 5.5) * 100, 8, 100);
    barCol = 'var(--green)';
    const miShow = state.activeTrip && state.activeTrip.active ? state.activeTrip.miles : state.tripData.miles;
    sub = `${miShow.toFixed(1)} mi`;
  } else if (metricId === 'localMi') {
    lbl = 'Local Range';
    const mi = (sr && sr.drivableMiles !== null && sr.drivableMiles !== undefined)
      ? Math.round(sr.drivableMiles)
      : (d && d.milesSelected !== null ? Math.round(d.milesSelected) : null);
    val = mi !== null ? `${mi} mi` : '-- mi';
    pct = (mi !== null && sr && sr.fullMiles) ? clampVal((mi / Math.max(10, sr.fullMiles)) * 100, 5, 100) : 0;
    barCol = 'var(--green)';
    sub = altMode && sr
      ? `${sr.confidencePct}% learned`
      : (sr ? `${sr.predictedEff.toFixed(2)} mi/kWh` : 'Calibrating');
  } else if (metricId === 'whMi') {
    lbl = 'Wh / Mile';
    const wh = sr ? sr.whPerMi : (d ? d.whPerMi : null);
    val = wh ? `${wh}` : '--';
    pct = wh ? clampVal(100 - ((wh - 160) / 340) * 100, 10, 100) : 0;
    barCol = (wh && wh <= 285) ? 'var(--green)' : (wh && wh <= 350 ? 'var(--cyan)' : 'var(--amber)');
    sub = sr ? sr.weatherTag : 'Net energy';
  } else if (metricId === 'odo') {
    const odoFmt = formatOdo(vs.odo);
    lbl = 'Odometer';
    val = odoFmt.unit === 'km' && odoFmt.miles !== null ? odoFmt.naText : odoFmt.text;
    pct = vs.odo !== null ? 100 : 0;
    barCol = 'var(--blue)';
    sub = vs.odo !== null
      ? (odoFmt.unit === 'km' ? `${odoFmt.text} (0x5C5 CAN)` : `0x5C5 (${state.odoUnit === 'auto' ? 'Auto mi' : odoFmt.unit})`)
      : `Awaiting 5C5 (${getEffectiveOdoUnit()})`;
  } else if (metricId === 'qc') {
    lbl = 'Quick Charges';
    val = vs.qc !== null ? String(vs.qc) : '--';
    pct = vs.qc !== null ? clampVal((vs.qc / 200) * 100, 6, 100) : 0;
    barCol = 'var(--amber)';
    sub = 'CHAdeMO (VCM)';
  } else if (metricId === 'l1l2') {
    lbl = 'L1/L2 Charges';
    val = vs.l1l2 !== null ? String(vs.l1l2) : '--';
    pct = vs.l1l2 !== null ? clampVal((vs.l1l2 / 1500) * 100, 6, 100) : 0;
    barCol = 'var(--cyan)';
    sub = 'AC plugs (VCM)';
  } else if (metricId === 'sag') {
    lbl = 'Peak Load Sag';
    val = vs.peakSpread > 0 ? `${vs.peakSpread} mV` : '--';
    pct = vs.peakSpread > 0 ? clampVal((vs.peakSpread / 120) * 100, 8, 100) : 0;
    barCol = vs.peakSpread >= 80 ? 'var(--red)' : 'var(--amber)';
    sub = vs.peakSpread > 0 ? `@ ${vs.peakSpreadAmps}A (#${vs.peakWeakIdx})` : 'Load ≥15A';
  }

  el.querySelector('.mini-lbl').textContent = lbl;
  el.querySelector('.mini-val').textContent = val;
  el.querySelector('.mini-sub').textContent = sub;
  const fill = el.querySelector('.tile-meter-fill');
  if (fill) {
    fill.style.width = `${pct}%`;
    fill.style.background = barCol;
  }
}

export function renderWidgetInto(slotKey, widgetId, d, isChargingLive = false) {
  const tagEl = document.getElementById('tag-' + slotKey);
  const bodyEl = document.getElementById('render-' + slotKey);
  if (!tagEl || !bodyEl) return;
  tagEl.textContent = WIDGET_CATALOG[widgetId]?.title || 'WIDGET';

  if (widgetId === 'power_split') {
    if (bodyEl.dataset.widgetId !== 'power_split') {
      bodyEl.dataset.widgetId = 'power_split';
      bodyEl.innerHTML = `
        <div class="card-hdr" style="padding-right:76px;">
          <div class="card-title">Live Amp Breakdown</div>
          <div class="card-sub" data-r="sub">0 A · 0 W</div>
        </div>
        <div class="stack-bar">
          <div class="seg motor" data-r="bm" style="width:0%"></div>
          <div class="seg heater" data-r="bh" style="width:0%"></div>
          <div class="seg ac" data-r="ba" style="width:0%"></div>
          <div class="seg aux" data-r="bx" style="width:0%"></div>
        </div>
        <div class="legend-grid">
          <div class="leg-item"><div class="leg-left"><span class="leg-dot" style="background:var(--blue)"></span><span data-r="ml">Motor</span></div><div class="leg-val"><div class="leg-amps" data-r="ma">0 A</div><div class="leg-watts" data-r="mw">0 W</div></div></div>
          <div class="leg-item"><div class="leg-left"><span class="leg-dot" style="background:var(--red)"></span>Heater</div><div class="leg-val"><div class="leg-amps" data-r="ha">0 A</div><div class="leg-watts" data-r="hw">0 W</div></div></div>
          <div class="leg-item"><div class="leg-left"><span class="leg-dot" style="background:var(--cyan)"></span>A/C</div><div class="leg-val"><div class="leg-amps" data-r="aa">0 A</div><div class="leg-watts" data-r="aw">0 W</div></div></div>
          <div class="leg-item"><div class="leg-left"><span class="leg-dot" style="background:var(--violet)"></span>12V Aux</div><div class="leg-val"><div class="leg-amps" data-r="xa">0 A</div><div class="leg-watts" data-r="xw">0 W</div></div></div>
        </div>`;
    }
    const pwr = d ? d.pwr : { totalW: 0, motorW: 0, heaterW: 0, acW: 0, auxW: 0, motorA: 0, heaterA: 0, acA: 0, auxA: 0, isRegen: false };
    const amps = d ? d.amps : 0;
    const sumW = Math.max(1, Math.abs(pwr.motorW) + pwr.heaterW + pwr.acW + pwr.auxW);
    const pctM = Math.round((Math.abs(pwr.motorW) / sumW) * 100);
    const pctH = Math.round((pwr.heaterW / sumW) * 100);
    const pctA = Math.round((pwr.acW / sumW) * 100);
    const pctX = Math.round((pwr.auxW / sumW) * 100);
    bodyEl.querySelector('[data-r="sub"]').textContent = `${amps} A · ${pwr.totalW} W`;
    bodyEl.querySelector('[data-r="bm"]').style.width = `${pctM}%`;
    bodyEl.querySelector('[data-r="bh"]').style.width = `${pctH}%`;
    bodyEl.querySelector('[data-r="ba"]').style.width = `${pctA}%`;
    bodyEl.querySelector('[data-r="bx"]').style.width = `${pctX}%`;
    bodyEl.querySelector('[data-r="ml"]').textContent = pwr.isRegen ? 'Regen' : 'Motor';
    bodyEl.querySelector('[data-r="ma"]').textContent = `${pwr.motorA} A`;
    bodyEl.querySelector('[data-r="mw"]').textContent = `${pwr.motorW} W`;
    bodyEl.querySelector('[data-r="ha"]').textContent = `${pwr.heaterA} A`;
    bodyEl.querySelector('[data-r="hw"]').textContent = `${pwr.heaterW} W`;
    bodyEl.querySelector('[data-r="aa"]').textContent = `${pwr.acA} A`;
    bodyEl.querySelector('[data-r="aw"]').textContent = `${pwr.acW} W`;
    bodyEl.querySelector('[data-r="xa"]').textContent = `${pwr.auxA} A`;
    bodyEl.querySelector('[data-r="xw"]').textContent = `${pwr.auxW} W`;
  } else if (widgetId === 'pack_outlook' || widgetId === 'cell_summary') {
    if (bodyEl.dataset.widgetId !== 'insight_' + widgetId) {
      bodyEl.dataset.widgetId = 'insight_' + widgetId;
      bodyEl.innerHTML = `<div class="insight" style="padding:2px 0;gap:12px;"><div class="grade-badge" data-r="badge"></div><div class="insight-text" data-r="txt"></div></div>`;
    }
    const badge = widgetId === 'pack_outlook'
      ? (d ? (d.soh === null ? 'HOLD' : (d.soh >= 70 ? 'HEALTHY' : 'DEGRADED')) : 'OFFLINE')
      : (d ? (d.isBalanced ? 'BALANCED' : 'SPREAD') : '96 CELLS');
    const text = widgetId === 'pack_outlook'
      ? (d ? d.practicalOutlook : 'Connect your scanner to view live pack capacity & range outlook.')
      : (d ? d.balanceText : '96-cell voltage balance & degradation analysis.');
    bodyEl.querySelector('[data-r="badge"]').textContent = badge;
    bodyEl.querySelector('[data-r="txt"]').textContent = text;
  } else if (widgetId === 'charge_timers') {
    if (bodyEl.dataset.widgetId !== 'charge_timers') {
      bodyEl.dataset.widgetId = 'charge_timers';
      bodyEl.innerHTML = `
        <div class="chg-grid" style="margin-top:6px;">
          <div class="chg-stat"><div class="lbl">Est. 80%</div><div class="val" data-r="t80">--</div></div>
          <div class="chg-stat"><div class="lbl">Est. 100%</div><div class="val" data-r="t100">--</div></div>
          <div class="chg-stat"><div class="lbl" data-r="ct">Charger Curve</div><div class="val" data-r="tr" style="color:var(--amber);">--</div></div>
        </div>
        <div class="verdict-line" data-r="note"></div>`;
    }
    bodyEl.querySelector('[data-r="t80"]').textContent = d && isChargingLive ? fmtMins(d.chg.min_to_80) : '--';
    bodyEl.querySelector('[data-r="t100"]').textContent = d && isChargingLive ? fmtMins(d.chg.min_to_100) : '--';
    bodyEl.querySelector('[data-r="tr"]').textContent = d && isChargingLive ? d.chg.curve_label : '--';
    bodyEl.querySelector('[data-r="ct"]').textContent = d ? d.chg.charger_title : 'Charger Curve';
    bodyEl.querySelector('[data-r="note"]').textContent = d ? d.chg.verdict : 'Plug in to view onboard charger completion times.';
  } else if (widgetId === 'smart_trip') {
    if (bodyEl.dataset.widgetId !== 'smart_trip') {
      bodyEl.dataset.widgetId = 'smart_trip';
      bodyEl.innerHTML = `
        <div class="card-hdr" style="padding-right:76px;">
          <div class="card-title" data-r="title">Local Smart Forecast</div>
          <div class="card-sub" data-r="sub">-- mi/kWh</div>
        </div>
        <div class="cond-strip">
          <div class="cond-chip" data-r="c1">--°F</div>
          <div class="cond-chip" data-r="c2">Balanced</div>
          <div class="cond-chip" data-r="c3">Pins 0</div>
        </div>`;
    }
    const sr = state.smartRange;
    const mi = sr && sr.drivableMiles !== null ? `${Math.round(sr.drivableMiles)} mi local` : 'Smart Range';
    const nextPin = sr && sr.pinForecasts ? sr.pinForecasts.find(f => !f.isHere && f.arrivalSocPct !== null) : null;
    bodyEl.querySelector('[data-r="title"]').textContent = nextPin ? `${mi} · ${nextPin.pin.name} ~${nextPin.arrivalSocPct}%` : mi;
    bodyEl.querySelector('[data-r="sub"]').textContent = sr ? `${sr.predictedEff.toFixed(2)} mi/kWh (${sr.confidencePct}%)` : `${state.learnedEff.toFixed(2)} mi/kWh`;
    bodyEl.querySelector('[data-r="c1"]').textContent = sr ? sr.weatherTag : 'Calibrating';
    bodyEl.querySelector('[data-r="c2"]').textContent = sr ? sr.terrainTag : 'Flat';
    bodyEl.querySelector('[data-r="c3"]').textContent = `${(state.geoPins || []).length} Pins · Tap`;
  }
}

export function updateBuyerVerdict(d) {
  const v = getVerdict(d);
  document.getElementById('repModelLbl').textContent = d ? (d.mismatchReason ? 'Mismatch' : d.packLabel) : 'Ready';
  const tEl = document.getElementById('verdictTitle');
  tEl.textContent = v.title;
  tEl.style.color = v.color;
  document.getElementById('verdictDesc').textContent = v.desc;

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
    const sealImg = document.getElementById('auditSealImg');
    if (sealImg) {
      const targetSeal = (audit.status === 'CAUTION' || audit.status === 'ALERT')
        ? 'assets/v11/badge-bms-warning.webp'
        : 'assets/v11/badge-bms-verified.webp';
      if (sealImg.getAttribute('src') !== targetSeal) sealImg.setAttribute('src', targetSeal);
    }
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

// --- Phase 5 Motion, 4-Face Morph & Stage FX Controllers ---
const motionState = createMotionState();
const stageFx = createStageFxController();
let rolledHeroPrimary = null;
let rolledHeroSecondary = null;
let lastHeroUnit = null;
let lastRenderMs = Date.now();
let latestSensorFusion = null;
let sensorFusionStarted = false;

function getCapPlugin(name) {
  try {
    if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) {
      return window.Capacitor.Plugins?.[name] || null;
    }
  } catch (e) {}
  return null;
}

export function ensureNativeSensorFusion() {
  if (sensorFusionStarted) return;
  const sf = getCapPlugin('SensorFusion');
  if (!sf) return;
  sensorFusionStarted = true;
  try {
    if (typeof sf.setKeepAlive === 'function') {
      sf.setKeepAlive({ enabled: Boolean(state.bgServiceEnabled) }).catch(() => {});
    }
    sf.addListener?.('baroImuTick', (ev) => {
      if (!ev) return;
      const nowTs = Date.now();
      const hasBaro = Boolean(ev.hasBarometer && Number.isFinite(ev.pressureHpa) && ev.pressureHpa > 300);
      const computedAltM = Number.isFinite(ev.altM)
        ? ev.altM
        : (hasBaro ? Math.round(44330 * (1 - Math.pow(ev.pressureHpa / 1013.25, 0.1902949)) * 10) / 10 : null);
      const fused = {
        ...ev,
        altM: computedAltM,
        ts: nowTs
      };
      latestSensorFusion = fused;
      state.liveSensorFusion = fused;
      if (ev.motionClass || Number.isFinite(ev.recentSteps) || Number.isFinite(ev.rmsVerticalG)) {
        state.sensorMotion = {
          motionClass: ev.motionClass || state.sensorMotion.motionClass,
          stepCount: Number.isFinite(ev.stepCount) ? ev.stepCount : state.sensorMotion.stepCount,
          recentSteps: Number.isFinite(ev.recentSteps) ? ev.recentSteps : state.sensorMotion.recentSteps,
          rmsVerticalG: Number.isFinite(ev.rmsVerticalG) ? ev.rmsVerticalG : state.sensorMotion.rmsVerticalG,
          ts: nowTs
        };
        if (
          !isBleConnected() &&
          !state.userManuallyDisconnected &&
          state.bleMode === 'auto' &&
          storageGet('lp_last_dev_id') &&
          (ev.motionClass === 'VEHICLE' || Number(ev.rmsVerticalG) > 0.22)
        ) {
          bleWatchdog.boostBurst('motion_wake');
        }
      }
      if (Number.isFinite(computedAltM)) {
        state.latestCoords = state.latestCoords
          ? { ...state.latestCoords, alt: (state.latestCoords.speed > 0 && state.latestCoords.alt !== null) ? state.latestCoords.alt : computedAltM, ts: nowTs }
          : { lat: null, lon: null, alt: computedAltM, speed: null, ts: nowTs };
      }
    });
    sf.addListener?.('walkAwayDetected', async (ev) => {
      if (!ev) return;
      const nowTs = Date.now();
      state.sensorMotion = {
        motionClass: ev.motionClass || 'WALKING',
        stepCount: Number(ev.stepCount || state.sensorMotion.stepCount || 0),
        recentSteps: Number(ev.recentSteps || 8),
        rmsVerticalG: state.sensorMotion.rmsVerticalG || 0,
        ts: nowTs
      };
      if ((!state.latestCoords || !state.latestCoords.lat) && typeof navigator !== 'undefined' && navigator.geolocation) {
        await new Promise((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              state.latestCoords = {
                lat: pos.coords.latitude.toFixed(6),
                lon: pos.coords.longitude.toFixed(6),
                alt: pos.coords.altitude,
                speed: pos.coords.speed,
                ts: Date.now()
              };
              resolve(true);
            },
            () => resolve(false),
            { enableHighAccuracy: true, timeout: 2500, maximumAge: 15000 }
          );
        });
      }
      evaluateWalkAwayPark({
        motionClass: ev.motionClass || 'WALKING',
        recentSteps: Number(ev.recentSteps || 8),
        stepCount: Number(ev.stepCount || 0),
        isBleConnected: isBleConnected(),
        speedKph: state.canPower?.speedKph || 0,
        activeTrip: state.activeTrip,
        lastCoords: state.latestCoords,
        snap: state.latestSnap,
        odoKm: getOdoKm(),
        now: nowTs
      });
    });
    const starter = sf.startFusion || sf.start;
    if (typeof starter === 'function') {
      starter.call(sf, { rateHz: 2 }).catch(() => {});
    }
  } catch (e) {}
}

// --- Seamless Obsidian Launch Veil & Mode-Adaptive Diagnostics Drawer ---
let launchVeilDismissed = false;
function dismissLaunchVeil() {
  if (launchVeilDismissed || typeof document === 'undefined') return;
  launchVeilDismissed = true;
  const veil = document.getElementById('lpLaunchVeil');
  document.body.classList.remove('app-launching');
  document.body.classList.add('app-ready');
  if (veil && !veil.classList.contains('is-gone')) {
    veil.classList.add('is-dismissing');
    setTimeout(() => veil.classList.add('is-gone'), 460);
  }
}

const diagDrawerUserState = {};
function setDiagDrawerOpenDom(isOpen) {
  const drawer = document.getElementById('diagLabDrawer');
  const toggle = document.getElementById('diagDrawerToggle');
  if (!drawer) return;
  drawer.classList.toggle('open', Boolean(isOpen));
  if (toggle) toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
}

function syncAdaptiveDrawerForFace(face) {
  const override = diagDrawerUserState[face];
  const shouldOpen = typeof override === 'boolean' ? override : (face === 'lab');
  setDiagDrawerOpenDom(shouldOpen);
}

export function updateDiagDrawerSummary() {
  const el = document.getElementById('diagDrawerSummary');
  if (!el) return;
  const face = motionState.activeFace || 'studio';
  const rawN = state.rawCanLog.length;
  const logTxt = document.getElementById('logCountLbl')?.textContent || '0 pts';
  const adapterLbl = state.adapterInfo?.label || 'Standby';
  if (face === 'glance') {
    el.textContent = 'Tucked for driving · Tap to open tools';
  } else if (face === 'pro') {
    el.textContent = `${adapterLbl} · ${rawN} CAN · ${logTxt}`;
  } else if (face === 'lab') {
    el.textContent = `Expanded inline · ${rawN} CAN · ${logTxt}`;
  } else {
    el.textContent = `Raw CAN (${rawN}) · Service · CSV (${logTxt}) · Profile`;
  }
}

export function toggleDiagDrawer() {
  haptic('light');
  const drawer = document.getElementById('diagLabDrawer');
  if (!drawer) return;
  const isOpen = !drawer.classList.contains('open');
  diagDrawerUserState[motionState.activeFace || 'studio'] = isOpen;
  setDiagDrawerOpenDom(isOpen);
  if (isOpen) flushRawCanConsole();
}

function populateFacePickerLive() {
  const snap = state.latestSnap;
  const gEl = document.getElementById('fpLiveGlance');
  const sEl = document.getElementById('fpLiveStudio');
  const pEl = document.getElementById('fpLivePro');
  const lEl = document.getElementById('fpLiveLab');
  if (snap) {
    const socStr = Number.isFinite(snap.soc) ? `${snap.soc.toFixed(0)}%` : '--%';
    const miStr = Number.isFinite(snap.rangeMi) ? `${Math.round(snap.rangeMi)} mi` : '-- mi';
    const kwStr = Number.isFinite(snap.pwr?.kw) ? `${snap.pwr.kw >= 0 ? '+' : ''}${snap.pwr.kw.toFixed(1)} kW` : 'Liquid Glass';
    const spreadStr = Number.isFinite(snap.spreadMv) ? `${Math.round(snap.spreadMv)} mV` : '-- mV';
    const r0 = snap.system1?.ecm?.r0_mohm;
    if (gEl) gEl.textContent = `${socStr} · ${miStr}`;
    if (sEl) sEl.textContent = `${socStr} · ${kwStr}`;
    if (pEl) pEl.textContent = `96-Cell · ${spreadStr}`;
    if (lEl) lEl.textContent = Number.isFinite(r0) ? `R₀ ${r0.toFixed(0)} mΩ · dQ/dV` : 'ECM R₀ · dQ/dV';
  }
}

let faceCarouselRaf = null;
function updateFaceCarouselDepth() {
  const carousel = document.getElementById('faceCarousel');
  if (!carousel) return;
  const cards = Array.from(carousel.querySelectorAll('.face-card'));
  if (!cards.length) return;
  const cRect = carousel.getBoundingClientRect();
  const centerX = cRect.left + cRect.width / 2;
  let closestFace = motionState.activeFace || 'studio';
  let minDist = Infinity;

  for (const card of cards) {
    const r = card.getBoundingClientRect();
    const cardCenter = r.left + r.width / 2;
    const norm = (cardCenter - centerX) / Math.max(180, r.width);
    const absNorm = Math.abs(norm);
    const scale = Math.max(0.88, 1 - absNorm * 0.085);
    const tilt = Math.max(-13, Math.min(13, -norm * 8.5));
    const op = Math.max(0.62, 1 - absNorm * 0.24);
    card.style.setProperty('--card-scale', scale.toFixed(3));
    card.style.setProperty('--card-tilt', `${tilt.toFixed(2)}deg`);
    card.style.setProperty('--card-op', op.toFixed(3));
    if (absNorm < minDist) {
      minDist = absNorm;
      closestFace = card.dataset.face || closestFace;
    }
  }
  document.querySelectorAll('#faceCarouselDots .face-dot').forEach((dot) => {
    dot.classList.toggle('active', dot.dataset.face === closestFace);
  });
}

export function scrollFaceCarouselTo(face) {
  if (!FACES.includes(face)) return;
  haptic('tick');
  const card = document.querySelector(`#faceCarousel .face-card[data-face="${face}"]`);
  if (card && card.scrollIntoView) {
    card.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }
}

function bindFaceCarouselScroll() {
  const carousel = document.getElementById('faceCarousel');
  if (!carousel || carousel.__lpScrollBound) return;
  carousel.__lpScrollBound = true;
  carousel.addEventListener('scroll', () => {
    if (faceCarouselRaf) return;
    faceCarouselRaf = requestAnimationFrame(() => {
      faceCarouselRaf = null;
      updateFaceCarouselDepth();
    });
  }, { passive: true });
}

function bindHeroStageFaceSwipe() {
  const stage = document.getElementById('heroStage');
  if (!stage || stage.__lpSwipeBound) return;
  stage.__lpSwipeBound = true;
  let startX = 0;
  let startY = 0;
  let active = false;
  stage.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    if (e.target?.closest?.('button, input, select, .xray-callout, .face-pill-bar')) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    active = true;
  }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (!active || !e.changedTouches?.length) return;
    active = false;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    if (Math.abs(dx) < 54 || Math.abs(dx) < Math.abs(dy) * 1.45) return;
    const curIdx = FACES.indexOf(motionState.activeFace);
    if (curIdx < 0) return;
    const nextIdx = dx < 0
      ? Math.min(FACES.length - 1, curIdx + 1)
      : Math.max(0, curIdx - 1);
    if (nextIdx !== curIdx) {
      setCockpitFace(FACES[nextIdx]);
    }
  }, { passive: true });
  stage.addEventListener('touchcancel', () => { active = false; }, { passive: true });
}

function applyCockpitFaceDom(face) {
  if (typeof document === 'undefined') return;
  document.body.setAttribute('data-face', face);
  document.querySelectorAll('#facePillBar .face-pill-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.face === face);
  });
  document.querySelectorAll('#facePickerOverlay .face-card').forEach((card) => {
    card.classList.toggle('active', card.dataset.face === face);
  });
  const autoBtn = document.getElementById('autoMorphBtn');
  if (autoBtn) {
    autoBtn.classList.toggle('on', Boolean(motionState.autoDriveMorph));
    autoBtn.textContent = motionState.autoMorphedToGlance ? 'AUTO · GLANCE' : 'AUTO';
  }
  updateFacePillGlider(face);
  syncAdaptiveDrawerForFace(face);
  updateDiagDrawerSummary();
  if (state.latestSnap) {
    if (face === 'pro' || face === 'lab') renderProMatrixBoard(state.latestSnap, !isBleConnected());
    if (face === 'lab') renderLabOscilloscopes(state.latestSnap);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (state.activeTab === 'power') renderLiveSagGraph();
        if (state.activeTab === 'cells') renderCellsChart(state.latestSnap);
      });
    }
  }
}

let activePowerFocus = null;
export function togglePowerSubsystemFocus(subsys) {
  if (!['motor', 'heater', 'ac', 'aux'].includes(subsys)) return;
  haptic('tick');
  activePowerFocus = activePowerFocus === subsys ? null : subsys;
  const conduitMap = { motor: 'flowMotor', heater: 'flowHeater', ac: 'flowAc', aux: 'flowAux' };
  const calloutMap = { motor: 'calloutMotor', heater: 'calloutHeater', ac: 'calloutAc', aux: 'calloutAux' };
  document.querySelectorAll('.consumer-row[data-subsys]').forEach((row) => {
    const key = row.dataset.subsys;
    row.classList.toggle('focused', activePowerFocus === key);
    row.classList.toggle('dimmed', Boolean(activePowerFocus) && activePowerFocus !== key);
  });
  Object.entries(calloutMap).forEach(([key, id]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle('focused', activePowerFocus === key);
    el.classList.toggle('dimmed', Boolean(activePowerFocus) && activePowerFocus !== key);
  });
  Object.entries(conduitMap).forEach(([key, id]) => {
    const pathEl = document.getElementById(id);
    if (!pathEl) return;
    pathEl.classList.toggle('focused', activePowerFocus === key);
    pathEl.classList.toggle('dimmed', Boolean(activePowerFocus) && activePowerFocus !== key);
  });
}

export function openFacePicker() {
  haptic('medium');
  populateFacePickerLive();
  document.body.classList.add('face-picking');
  const overlay = document.getElementById('facePickerOverlay');
  if (overlay) {
    overlay.classList.add('open');
    const activeCard = overlay.querySelector(`.face-card[data-face="${motionState.activeFace}"]`);
    if (activeCard && activeCard.scrollIntoView) {
      activeCard.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
    requestAnimationFrame(() => updateFaceCarouselDepth());
    setTimeout(() => updateFaceCarouselDepth(), 260);
  }
}

export function closeFacePicker(e) {
  if (e && e.target && e.currentTarget && e.target !== e.currentTarget && e !== true) return;
  document.body.classList.remove('face-picking');
  document.getElementById('facePickerOverlay')?.classList.remove('open');
}

export function selectFaceFromPicker(face) {
  setCockpitFace(face);
  closeFacePicker(true);
}

export function setCockpitFace(face) {
  if (!FACES.includes(face)) return;
  haptic('select');
  motionState.autoMorphedToGlance = false;
  motionState.parkedFace = face;
  storageSet('lp_cockpit_face', face);
  switchCockpitFace(motionState, face, applyCockpitFaceDom);
}

export function toggleAutoDriveMorph() {
  haptic('tick');
  motionState.autoDriveMorph = !motionState.autoDriveMorph;
  storageSet('lp_auto_morph', motionState.autoDriveMorph ? '1' : '0');
  if (!motionState.autoDriveMorph && motionState.autoMorphedToGlance) {
    motionState.autoMorphedToGlance = false;
    switchCockpitFace(motionState, motionState.parkedFace || 'studio', applyCockpitFaceDom);
  } else {
    applyCockpitFaceDom(motionState.activeFace);
  }
}

function renderProCellsCanvas(d) {
  const canvas = document.getElementById('proCellsCanvas');
  if (!canvas || !d || !Array.isArray(d.cells) || d.cells.length < 96) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(220, canvas.clientWidth || 300);
  const h = Math.max(48, canvas.clientHeight || 54);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);
  const floor = Math.min(d.vMin - 16, 3550);
  const span = Math.max((d.vMax + 12) - floor, 90);
  const slotW = (w - 8) / 96;
  for (let i = 0; i < 96; i++) {
    const mv = d.cells[i];
    if (mv === null || mv === undefined) continue;
    const norm = clampVal((mv - floor) / span, 0.06, 1);
    const bh = Math.max(3, norm * (h - 8));
    const isShunt = state.shuntCells.has(i);
    const isWeak = !isShunt && mv <= d.vMin + 10 && !d.isBalanced;
    ctx.fillStyle = isShunt ? '#b66cff' : (isWeak ? '#ff4757' : '#1fe886');
    ctx.fillRect(4 + i * slotW, h - 4 - bh, Math.max(1, slotW - 0.6), bh);
  }
  ctx.restore();
}

function renderProMatrixBoard(d, isCached) {
  if (!d) return;
  const vs = state.vehicleStats;
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt('pmSoh', fmtSoh(d.soh, d.sohSource));
  setTxt('pmHx', fmtHx(d.hx));
  setTxt('pmAh', `${d.ah} Ah`);
  setTxt('pmGids', d.gids !== null && d.gids !== undefined ? String(d.gids) : '--');
  setTxt('pmKwh', d.remainKwh !== null && d.remainKwh !== undefined ? `${d.remainKwh} kWh` : '--');
  setTxt('pmV12', state.volt12V !== null ? `${state.volt12V.toFixed(1)}V` : '--V');
  setTxt('pmSpread', `${d.spread} mV`);
  setTxt('pmTemp', d.avgF !== null && d.avgF !== undefined ? `${d.avgF}°F` : '--°F');
  setTxt('pmOdoBus', `${formatOdo(vs.odo).text} · ${isCached ? 'CACHE' : 'LIVE'}`);
  setTxt('pmMin', `MIN ${d.vMin} mV (#${d.weakIdx})`);
  setTxt('pmAvg', `AVG ${d.vAvg} mV`);
  setTxt('pmMax', `MAX ${d.vMax} mV`);
  setTxt('pmDelta', `Δ ${d.spread} mV`);
  const temps = Array.isArray(state.cachedTemps) && state.cachedTemps.length ? state.cachedTemps.map(t => (t !== null && t !== undefined) ? `${Math.round(t)}°` : '--') : ['--', '--', '--', '--'];
  setTxt('pmTemps4', `T1-4: ${temps.slice(0, 4).join('/')}`);
  setTxt('pmTpms4', `TPMS: ${state.tpmsPsi.fl ?? '--'}/${state.tpmsPsi.fr ?? '--'}/${state.tpmsPsi.rl ?? '--'}/${state.tpmsPsi.rr ?? '--'}`);
  renderProCellsCanvas(d);
}

function renderLabOscilloscopes(d) {
  const osc = document.getElementById('labOscCanvas');
  const dqdvc = document.getElementById('labDqDvCanvas');
  const pts = state.graphHistory || [];
  if (osc) {
    const ctx = osc.getContext('2d');
    if (ctx) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(140, osc.clientWidth || 180);
      const h = Math.max(32, osc.clientHeight || 36);
      if (osc.width !== Math.round(w * dpr) || osc.height !== Math.round(h * dpr)) {
        osc.width = Math.round(w * dpr); osc.height = Math.round(h * dpr);
      }
      ctx.save(); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(127,147,168,0.85)'; ctx.font = '600 8.5px "JetBrains Mono", monospace';
      ctx.fillText(`ECM ${d?.volts ?? '--'}V · ${(d?.system1?.ecm?.r0Mohm ? Math.round(d.system1.ecm.r0Mohm) + 'mΩ' : '--')}`, 4, 10);
      if (pts.length >= 2) {
        const kwMax = Math.max(20, ...pts.map(p => Math.abs(p.kw || 0)));
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const x = 4 + (idx / (pts.length - 1)) * (w - 8);
          const y = h - 4 - ((p.kw + kwMax) / (2 * kwMax)) * (h - 14);
          if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = '#24d2ff'; ctx.lineWidth = 1.4; ctx.stroke();
      }
      ctx.restore();
    }
  }
  if (dqdvc) {
    const ctx = dqdvc.getContext('2d');
    if (ctx) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(140, dqdvc.clientWidth || 180);
      const h = Math.max(32, dqdvc.clientHeight || 36);
      if (dqdvc.width !== Math.round(w * dpr) || dqdvc.height !== Math.round(h * dpr)) {
        dqdvc.width = Math.round(w * dpr); dqdvc.height = Math.round(h * dpr);
      }
      ctx.save(); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(127,147,168,0.85)'; ctx.font = '600 8.5px "JetBrains Mono", monospace';
      const ic = d?.system1?.electrochem?.peakMv ? `${d.system1.electrochem.peakMv}mV ICA` : 'dQ/dV Curve';
      ctx.fillText(ic, 4, 10);
      ctx.beginPath();
      const peakShift = clampVal((100 - (d?.soh ?? 85)) * 0.002, 0, 0.14);
      for (let i = 0; i <= 40; i++) {
        const u = i / 40;
        const v = 3.55 + u * 0.62;
        const p1 = Math.exp(-Math.pow((v - (3.86 - peakShift)) / 0.055, 2));
        const p2 = 0.72 * Math.exp(-Math.pow((v - (4.01 - peakShift)) / 0.048, 2));
        const y = h - 4 - Math.min(1, p1 + p2) * (h - 14);
        const x = 4 + u * (w - 8);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#10e8b8'; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.restore();
    }
  }
}

// Stage FX & SensorFusion lifecycle are coordinated by the unified unfreezeAndResume / handleAppPause controller below.
// --- Main Cockpit HUD Renderer ---
export function renderHUD(d, isCached = false) {
  const { pwr, chg } = d;
  const nowMs = Date.now();
  const dtSec = Math.max(0.05, Math.min(2.5, (nowMs - lastRenderMs) / 1000));
  lastRenderMs = nowMs;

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

  const instantSnap = isCached || lastHeroUnit !== state.heroUnit || (d.soc <= 12);
  lastHeroUnit = state.heroUnit;
  const hasMiles = d.milesSelected !== null && d.milesSelected !== undefined;

  if (state.heroUnit === 'mi') {
    const targetPri = hasMiles ? Math.round(d.milesSelected) : null;
    rolledHeroPrimary = targetPri !== null ? Math.round(interpolateNumericDisplay(rolledHeroPrimary, targetPri, 0.35, instantSnap)) : null;
    rolledHeroSecondary = interpolateNumericDisplay(rolledHeroSecondary, d.soc, 0.35, instantSnap);
    document.getElementById('heroPrimary').innerHTML = `${rolledHeroPrimary !== null ? rolledHeroPrimary : '--'}<span>mi</span>`;
    document.getElementById('heroPrimarySub').textContent = isCached ? 'STALE / LAST RANGE' : (isChargingLive ? 'EST. RANGE · CHARGING' : 'EST. RANGE');
    document.getElementById('heroSecondary').innerHTML = `${rolledHeroSecondary.toFixed(1)} <span>% SOC</span>`;
  } else {
    rolledHeroPrimary = interpolateNumericDisplay(rolledHeroPrimary, d.soc, 0.35, instantSnap);
    rolledHeroSecondary = hasMiles ? Math.round(interpolateNumericDisplay(rolledHeroSecondary, d.milesSelected, 0.35, instantSnap) * 10) / 10 : null;
    document.getElementById('heroPrimary').innerHTML = `${rolledHeroPrimary.toFixed(1)}<span>%</span>`;
    document.getElementById('heroPrimarySub').textContent = isCached ? 'STALE / LAST CHARGE' : (isChargingLive ? `CHARGING +${d.kw} KW` : (pwr.isRegen ? 'REGEN BRAKING' : 'TRUE CHARGE'));
    document.getElementById('heroSecondary').innerHTML = `${rolledHeroSecondary !== null ? rolledHeroSecondary : '--'} <span>mi</span>`;
  }

  const setGl = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setGl('glanceKwh', (d.remainKwh !== null && d.remainKwh !== undefined) ? `${d.remainKwh} kWh` : '-- kWh');
  setGl('glanceWatts', `${d.amps < 0 ? '+' : ''}${d.kw} kW`);
  setGl('glanceSoh', fmtSoh(d.soh, d.sohSource));
  setGl('glanceTemp', (d.avgF !== null && d.avgF !== undefined) ? `${d.avgF}°F` : '--°F');

  const visuals = resolveVehicleVisualAssets(d.spec || getCurrentModelSpec(), isChargingLive, Math.abs(Number(d.kw) || 0));
  const carImgEl = document.getElementById('heroCarImg');
  if (carImgEl && carImgEl.getAttribute('src') !== visuals.heroSrc) carImgEl.setAttribute('src', visuals.heroSrc);
  const sideImgEl = document.getElementById('tripSideCarImg');
  if (sideImgEl && sideImgEl.getAttribute('src') !== visuals.sideSrc) sideImgEl.setAttribute('src', visuals.sideSrc);
  const pwrImgEl = document.getElementById('pwrChassisImg');
  if (pwrImgEl && pwrImgEl.getAttribute('src') !== visuals.chassisSrc) pwrImgEl.setAttribute('src', visuals.chassisSrc);
  const cellsBgEl = document.getElementById('cellsChassisBg');
  if (cellsBgEl && cellsBgEl.getAttribute('src') !== visuals.chassisSrc) cellsBgEl.setAttribute('src', visuals.chassisSrc);

  const wrapEl = document.getElementById('carVisualWrap');
  if (wrapEl) {
    wrapEl.classList.remove('thermal-frost', 'thermal-nominal', 'thermal-amber', 'thermal-critical');
    if (d.avgF !== null && d.avgF !== undefined) {
      if (d.avgF < 36) wrapEl.classList.add('thermal-frost');
      else if (d.avgF <= 90) wrapEl.classList.add('thermal-nominal');
      else if (d.avgF <= 112) wrapEl.classList.add('thermal-amber');
      else wrapEl.classList.add('thermal-critical');
    }
  }

  const s1 = d.system1 || null;
  const speedKph = !isCached && state.canPower.lastSpeedMs > 0 && (nowMs - state.canPower.lastSpeedMs) <= 5000
    ? (state.canPower.speedKph || 0)
    : 0;
  const baroGrade = (latestSensorFusion && (nowMs - latestSensorFusion.ts) <= 6000 && Number.isFinite(latestSensorFusion.gradePct))
    ? latestSensorFusion.gradePct
    : (s1?.grade?.gradePct || 0);
  stepStageFx(stageFx, { speedKph, gradePct: baroGrade, dtSec });
  updateStageParticleMode(stageFx, {
    isCharging: isChargingLive,
    isDcfc: isChargingLive && Number(d.kw) >= 12,
    isRegen: !isCached && pwr.isRegen,
    kw: d.kw
  });
  if (carImgEl) {
    const glowColor = isChargingLive ? 'rgba(36, 210, 255, 0.34)' : (pwr.isRegen ? 'rgba(31, 232, 134, 0.38)' : 'rgba(36, 210, 255, 0.16)');
    carImgEl.style.transform = `rotate(${stageFx.gradeDeg}deg)`;
    carImgEl.style.filter = `drop-shadow(0 8px 18px ${glowColor})`;
  }
  const tiltEl = document.getElementById('tripChassisTilt');
  if (tiltEl) tiltEl.style.setProperty('--grade-deg', `${stageFx.gradeDeg}deg`);
  const wheelDeg = Math.round((stageFx.wheelAngleRad * 180) / Math.PI);
  document.getElementById('tripWheelFront')?.style.setProperty('--wheel-deg', `${wheelDeg}deg`);
  document.getElementById('tripWheelRear')?.style.setProperty('--wheel-deg', `${wheelDeg}deg`);

  if (!isCached) {
    tickAutoDriveMorph(motionState, {
      speedMph: speedKph * 0.621371,
      dtSec,
      isParked: vp.mode !== 'READY' || speedKph < 0.5
    }, applyCockpitFaceDom);
  }
  if (state.activeTab === 'tools') {
    renderVcStudioUI();
  }

  if (motionState.activeFace === 'pro' || motionState.activeFace === 'lab') {
    renderProMatrixBoard(d, isCached);
  }
  const labR0 = document.getElementById('labR0');
  if (labR0 && s1) {
    labR0.textContent = s1.ecm?.r0Mohm ? `${Math.round(s1.ecm.r0Mohm)} mΩ` : '-- mΩ';
    document.getElementById('labSafeKw').textContent = s1.sag?.safeMaxKw ? `${Math.round(s1.sag.safeMaxKw)} kW` : '-- kW';
    const band = s1.conformal?.arrivalSocBand;
    document.getElementById('labConf').textContent = band ? `${band[0]}–${band[1]}% (CVaR ${s1.conformal.cvarTailSoc}%)` : '--%';
    const gTxt = `${(baroGrade ?? 0).toFixed(1)}%`;
    const icTxt = s1.electrochem?.peakMv ? ` · ${s1.electrochem.peakMv} mV` : '';
    document.getElementById('labChem').textContent = `${gTxt}${icTxt}`;
  }
  if (motionState.activeFace === 'lab') {
    renderLabOscilloscopes(d);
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
  const activeSegs = hasKwh ? Math.round((d.remainKwh / Math.max(1, d.healthCapKwh)) * 10) : 0;
  for (let i = 0; i < 10; i++) {
    const seg = document.getElementById('ks' + i);
    seg.classList.toggle('on', i < activeSegs && d.soc > 20);
    seg.classList.toggle('warn', i < activeSegs && d.soc <= 20);
  }

  document.getElementById('mVolt').innerHTML = `${d.volts} <span>V</span>`;
  const vRatio = Math.max(0.05, Math.min(1, (d.volts - 310) / 95));
  document.getElementById('voltArc').style.strokeDashoffset = (92 * (1 - vRatio)).toFixed(1);

  const ampsEl = document.getElementById('mAmps');
  ampsEl.innerHTML = `${d.amps} <span>A</span>`;
  ampsEl.style.color = isChargingLive ? 'var(--cyan)' : (d.amps > 0 ? 'var(--amber)' : 'var(--green)');
  const pctFlow = Math.min(50, (Math.abs(d.amps) / 140) * 50);
  document.getElementById('ampBarNeg').style.width = d.amps < 0 ? pctFlow + '%' : '0%';
  document.getElementById('ampBarPos').style.width = d.amps > 0 ? pctFlow + '%' : '0%';

  renderInstSubtitles(d, isChargingLive);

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
  const ambInfo = getAmbientTempInfo(d.avgF);
  const tPackEl = document.getElementById('tPack');
  if (tPackEl) tPackEl.textContent = (d.avgF !== null && d.avgF !== undefined) ? `${d.avgF}°F` : '--°F';
  const tAmbEl = document.getElementById('tAmbTemp');
  if (tAmbEl) tAmbEl.textContent = ambInfo.source === 'default' ? '--°F' : `${Math.round(ambInfo.tempF)}°F`;
  const tCabEl = document.getElementById('tCabinTemp');
  if (tCabEl) tCabEl.textContent = state.canPower.cabinTempF !== null ? `${state.canPower.cabinTempF}°F` : '--°F';
  const elevLblEl = document.getElementById('elevLbl');
  const hasBaro = Boolean(latestSensorFusion && (nowMs - latestSensorFusion.ts) <= 10000 && Number.isFinite(latestSensorFusion.altM));
  if (elevLblEl) elevLblEl.textContent = hasBaro ? 'BARO Elev' : 'GPS Elev';
  const tElevEl = document.getElementById('tElev');
  if (tElevEl) {
    tElevEl.textContent = (state.latestCoords && state.latestCoords.alt !== null && state.latestCoords.alt !== undefined && !Number.isNaN(state.latestCoords.alt))
      ? `${Math.round(state.latestCoords.alt * 3.28084)} ft`
      : '-- ft';
  }

  // Power GLANCE strip + LAB Impedance Readouts
  const pgPack = document.getElementById('pgPackTemp');
  if (pgPack) pgPack.textContent = (d.avgF !== null && d.avgF !== undefined) ? `${d.avgF}°F` : '--°F';
  const pgCab = document.getElementById('pgCabinTemp');
  if (pgCab) pgCab.textContent = state.canPower.cabinTempF !== null ? `${state.canPower.cabinTempF}°F` : '--°F';
  const pgPeak = document.getElementById('pgPeakAmps');
  if (pgPeak) pgPeak.textContent = `${state.peakAmps || 0} A`;
  const pgSafe = document.getElementById('pgSafeKw');
  if (pgSafe) pgSafe.textContent = d.system1?.sag?.safeMaxKw ? `${d.system1.sag.safeMaxKw.toFixed(0)} kW` : '-- kW';

  const r0Val = d.system1?.ecm?.r0Mohm;
  const pwrLabR0 = document.getElementById('pwrLabR0');
  if (pwrLabR0) pwrLabR0.textContent = r0Val ? `${Math.round(r0Val)} mΩ` : '-- mΩ';
  const pwrLabLoss = document.getElementById('pwrLabLoss');
  if (pwrLabLoss) {
    const i2r = r0Val && Number.isFinite(d.amps) ? Math.round((d.amps * d.amps * r0Val) / 1000) : null;
    pwrLabLoss.textContent = i2r !== null ? `${i2r} W` : '-- W';
  }
  const pwrLabSlope = document.getElementById('pwrLabSlope');
  if (pwrLabSlope) {
    const slope = (state.vehicleStats.peakSpread > 0 && state.vehicleStats.peakSpreadAmps > 2)
      ? (state.vehicleStats.peakSpread / state.vehicleStats.peakSpreadAmps).toFixed(2)
      : null;
    pwrLabSlope.textContent = slope !== null ? `${slope} mV/A` : '-- mV/A';
  }
  const pwrLabCeiling = document.getElementById('pwrLabCeiling');
  if (pwrLabCeiling) pwrLabCeiling.textContent = d.system1?.sag?.safeMaxKw ? `${d.system1.sag.safeMaxKw.toFixed(1)} kW` : '-- kW';

  renderBrakeBlendingUI(d);
  document.getElementById('minmax').textContent = `Low: ${d.vMin} mV (#${d.weakIdx}) · High: ${d.vMax} mV`;
  document.getElementById('shuntSummary').textContent = `${d.hz} Hz · ${state.shuntCells.size} shunts`;
  const shuntInfo = summarizeCellShunts(d.cells, state.shuntCells);
  const shuntBadgeEl = document.getElementById('shuntBadgeLine');
  if (shuntBadgeEl) {
    shuntBadgeEl.textContent = shuntInfo.count > 0
      ? `Shunts (${shuntInfo.count}): ${shuntInfo.listLabel}`
      : `Shunts: ${shuntInfo.status}`;
  }
  document.getElementById('histMeta').textContent = `GIDs ${d.gids !== null && d.gids !== undefined ? d.gids : '--'} · ${d.vMin}–${d.vMax} mV`;
  document.getElementById('cAhr').textContent = d.ah + ' Ah';
  document.getElementById('cHx').textContent = fmtHx(d.hx);
  document.getElementById('cSpread').textContent = d.spread + ' mV';
  const balBadgeEl = document.getElementById('cBalanceBadge');
  balBadgeEl.textContent = d.isBalanced ? 'BALANCED' : 'SPREAD';
  balBadgeEl.classList.remove('muted');
  document.getElementById('cBalanceNote').textContent = d.balanceText;

  // Cells LAB Sigma & Anomaly Inspector
  const validCells = Array.isArray(d.cells) ? d.cells.filter(v => v !== null && v !== undefined) : [];
  if (validCells.length >= 16) {
    const mean = d.vAvg || (validCells.reduce((a, b) => a + b, 0) / validCells.length);
    const variance = validCells.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / validCells.length;
    const sigma = Math.sqrt(variance);
    const zWeak = sigma > 0.1 ? Math.abs((d.vMin - mean) / sigma) : 0;
    const cSigEl = document.getElementById('cellsLabSigma');
    if (cSigEl) cSigEl.textContent = `${sigma.toFixed(1)} mV`;
    const cZEl = document.getElementById('cellsLabZScore');
    if (cZEl) cZEl.textContent = `-#${d.weakIdx} (${zWeak.toFixed(1)}σ)`;
  }
  const cShuntEl = document.getElementById('cellsLabShunts');
  if (cShuntEl) cShuntEl.textContent = `${state.shuntCells.size} / 96`;
  const cPeakEl = document.getElementById('cellsLabPeakWeak');
  if (cPeakEl) {
    cPeakEl.textContent = state.vehicleStats.peakSpread > 0
      ? `#${state.vehicleStats.peakWeakIdx} (${state.vehicleStats.peakSpread} mV)`
      : '--';
  }

  if (!isCached) {
    analyzeLiveState({
      snap: d,
      vehicleVin: state.vehicleVin,
      vehicleYear: state.vehicleYear,
      vehicleStats: state.vehicleStats,
      lastFrameLen: state.lastFrameLen
    }, { recordToLedger: true });
  }
  updateBuyerVerdict(d);
  renderLiveSagGraph();
  renderTripIntelUI();
  renderTripCopilotChips();

  state.latestCells = d.cells;
  if (state.lastScrubIdx < 0) document.getElementById('scrubInfo').textContent = `Avg ${d.vAvg} mV`;
  const bins = new Array(12).fill(0);
  const hSpan = Math.max(12, d.vMax - d.vMin);

  for (let i = 0; i < 96; i++) {
    const mv = d.cells[i];
    const hm = document.getElementById('hm' + i);
    const isShunt = state.shuntCells.has(i);
    const activeSuffix = state.lastScrubIdx === i ? ' active' : '';

    if (mv === null || mv === undefined) {
      hm.className = 'hm-cell ' + (isShunt ? 'shunt' : 'na') + activeSuffix;
      continue;
    }

    const isWeak = !isShunt && mv <= d.vMin + 10 && !d.isBalanced;
    const diff = d.vAvg - mv;
    hm.className = 'hm-cell ' + (isShunt ? 'shunt' : (isWeak ? 'low' : (diff > 14 ? 'mid' : 'ok'))) + activeSuffix;

    const binIdx = Math.min(11, Math.max(0, Math.floor(((mv - d.vMin) / hSpan) * 12)));
    bins[binIdx]++;
  }
  applyCellHeatmapFilter(d);
  renderCellsChart(d);

  const maxBin = Math.max(1, ...bins);
  for (let b = 0; b < 12; b++) {
    const hb = document.getElementById('hb' + b);
    hb.style.height = Math.max(4, Math.round((bins[b] / maxBin) * 46)) + 'px';
  }
}

// --- Connection Lifecycle, Aggressive BLE Watchdog & Anti-Freeze Recovery ---
let lastAttachedDeviceId = null;
let lastServiceNoticeMs = 0;
let lastResumeAtMs = 0;

function flushContinuityAnchor(force = true) {
  const odoKm = getOdoKm();
  if (odoKm) {
    recordOdometerAnchor({
      odoKm,
      soc: state.latestSnap?.soc ?? null,
      remainKwh: state.latestSnap?.remainKwh ?? null,
      healthCapKwh: state.latestSnap?.healthCapKwh ?? null,
      lat: state.latestCoords?.lat ?? null,
      lon: state.latestCoords?.lon ?? null,
      altM: state.latestCoords?.alt ?? null,
      tempF: state.canPower?.outTempF ?? state.latestSnap?.avgF ?? null,
      vin: state.vehicleVin,
      qc: state.vehicleStats?.qc ?? null,
      l1l2: state.vehicleStats?.l1l2 ?? null,
      ts: Date.now()
    }, force);
  }
  persistActiveTrip(force);
}

const bleWatchdog = createBleWatchdog({
  isConnected: isBleConnected,
  primeScan: async () => {
    const savedId = storageGet('lp_last_dev_id');
    if (!savedId || savedId.startsWith('classic:') || savedId.startsWith('wifi:')) return false;
    return primeNativeBleDevice(savedId, 1300);
  },
  attemptConnect: async ({ timeoutMs }) => {
    const dev = await findPermittedDevice();
    if (!dev) throw new Error('No saved adapter');
    await attachAndStart(dev, { timeoutMs });
  },
  onStateChange: (s) => {
    state.watchdogStatus = s;
    renderContinuityStatusUI(s);
    if (s.active && state.bgServiceEnabled && s.attempts % 5 === 1) {
      updateNativeServiceStatus('LeafPulse Seeking OBD', `Reconnect attempt #${s.attempts} (${s.phase === 'STRIKE_BURST' ? 'Fast 30s Burst' : s.phase})`);
    }
  }
});

export async function wakeAndConnectPermitted(device, timeoutMs = 4500) {
  if (!device) throw new Error('No permitted device');
  if (device.gatt && device.gatt.connected) {
    await attachAndStart(device, { timeoutMs });
    return;
  }
  if (typeof device.watchAdvertisements === 'function') {
    document.getElementById('st').textContent = 'WAKING';
    logNote(`Listening for ${device.name || 'saved scanner'} signal...`);
    const ac = new AbortController();
    const seen = new Promise((resolve) => {
      const onAdv = () => { device.removeEventListener('advertisementreceived', onAdv); resolve(true); };
      device.addEventListener('advertisementreceived', onAdv, { once: true });
      setTimeout(() => { device.removeEventListener('advertisementreceived', onAdv); resolve(false); }, Math.min(2500, timeoutMs));
    });
    try { await device.watchAdvertisements({ signal: ac.signal }); await seen; } catch (e) {} finally { try { ac.abort(); } catch (e) {} }
  }
  await attachAndStart(device, { timeoutMs });
}

export async function attachAndStart(device, connectOpts = {}) {
  if (!device) throw new Error('No BLE device selected');
  state.userManuallyDisconnected = false;

  const savedDevId = storageGet('lp_last_dev_id');
  const devKey = device.id || 'default';
  const switchedAdapter = Boolean(
    (lastAttachedDeviceId && lastAttachedDeviceId !== devKey) ||
    (!lastAttachedDeviceId && savedDevId && device.id && savedDevId !== device.id)
  );
  lastAttachedDeviceId = devKey;

  if (switchedAdapter || !state.latestSnap) {
    resetVehicleSession();
    document.getElementById('vinStatusLbl').textContent = 'VIN / Hardware: Probing LBC...';
    renderTpmsUI();
    renderDtcs();
  } else {
    state.busDiagStatus = null;
    state.lbcFailStreak = 0;
    resetStateDebounce();
  }
  document.getElementById('lelinkZe1Banner')?.classList.remove('visible');
  renderAdapterInfo();
  renderLiveSagGraph();

  state.bleDevice = device;
  state.bleDevice.removeEventListener('gattserverdisconnected', onGattDisconnected);
  state.bleDevice.addEventListener('gattserverdisconnected', onGattDisconnected);

  document.getElementById('st').textContent = 'LINKING';
  logNote(`Connecting GATT to ${device.name || 'BLE scanner'}...`);

  let bound;
  try {
    state.bleServer = await device.gatt.connect(connectOpts);
    await sleep(140);

    logNote('Binding UART service...');
    bound = await bindBestProfile(state.bleServer);
    state.rxChar = bound.rx;
    state.txChar = bound.tx;

    logNote('Enabling BLE notifications...');
    state.rxChar.removeEventListener('characteristicvaluechanged', onBleNotify);
    state.rxChar.addEventListener('characteristicvaluechanged', onBleNotify);
    await state.rxChar.startNotifications();
  } catch (err) {
    try { state.rxChar?.removeEventListener('characteristicvaluechanged', onBleNotify); } catch (e) {}
    state.rxChar = null;
    state.txChar = null;
    state.bleServer = null;
    try { device.gatt?.disconnect?.(); } catch (e) {}
    updateConnButtons(false);
    throw err;
  }

  bleWatchdog.notifyConnected();
  if (device.id) storageSet('lp_last_dev_id', device.id);
  if (device.name) storageSet('lp_last_dev_name', device.name);

  updateConnButtons(true);
  renderContinuityStatusUI();
  acquireWakeLock();
  ensureGpsWatch();

  if (state.bgServiceEnabled) {
    startNativeBackgroundService('LeafPulse Live Link', `Connected to ${device.name || 'OBD-II'}`);
    getCapPlugin('SensorFusion')?.setKeepAlive?.({ enabled: true }).catch(() => {});
  }

  document.getElementById('st').textContent = 'INIT CAN';
  await withBusLock(async () => {
    await initCan();
    await pollVinOnce();
    await pollOdometerOnce();
    await pollGroup61();
    await pollChargeCountsOnce();
    await poll12V();
  });
  state.lastPollOkMs = Date.now();
  state.tripData.lastTickMs = Date.now();
  logNote(`Live on ${device.name || 'LELink²'} (${bound.label} · ${state.adapterInfo.label})`);
  startPollingLoop();
}

export function onGattDisconnected() {
  state.pollingActive = false;
  resetStateDebounce();
  flushContinuityAnchor(true);
  resetBusLockQueue('GATT Disconnected');
  releaseWakeLock();
  updateConnButtons(false);
  if (state.latestSnap) persistLastSession(state.latestSnap, true);
  renderVehiclePowerUI(computeVehiclePowerState(0, false, true));
  document.getElementById('st').textContent = state.latestSnap ? 'CACHED' : 'OFFLINE';
  document.getElementById('dot').style.background = 'var(--amber)';

  if (!state.userManuallyDisconnected && state.bleMode === 'auto') {
    logNote('OBD link dropped — aggressive watchdog armed for instant reconnect.');
    bleWatchdog.start('drop', true);
    if (state.bgServiceEnabled) {
      updateNativeServiceStatus('LeafPulse Reconnecting', 'Seeking OBD-II link + sensor trip guard');
    }
  } else {
    if (!state.userManuallyDisconnected) logNote('BLE link dropped. Tap Connect to reconnect.');
    if (!state.bgServiceEnabled) stopNativeBackgroundService();
  }
  renderContinuityStatusUI();
}

export async function disconnectBleCleanly() {
  state.userManuallyDisconnected = true;
  state.pollingActive = false;
  state.forceResetFlag = false;
  state.isResetting = false;
  state.busDiagStatus = null;
  bleWatchdog.stop('manual');
  resetStateDebounce();
  flushContinuityAnchor(true);
  resetBusLockQueue('User Disconnected');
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
  stopNativeBackgroundService();
  getCapPlugin('SensorFusion')?.setKeepAlive?.({ enabled: false }).catch(() => {});
  updateConnButtons(false);
  renderContinuityStatusUI();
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
          await wakeAndConnectPermitted(permittedDev, 4800);
          return;
        } catch (directErr) {
          if (state.bleMode === 'auto' && !state.userManuallyDisconnected) {
            bleWatchdog.start('manual_arm', true);
            logNote(`Adapter asleep (${directErr.message}) — watchdog striking in background.`);
          } else {
            logNote(`Saved adapter sleeping (${directErr.message}) — tap Connect when car is ON.`);
          }
          return;
        }
      }
    }
    const picked = await openFilteredScannerPicker();
    await attachAndStart(picked);
  } catch (err) {
    document.getElementById('st').textContent = state.latestSnap ? 'CACHED' : 'STANDBY';
    logNote(`Connect: ${err.message}`);
    updateConnButtons(false);
  }
}

export async function autoConnectOnLoad() {
  if (isBleConnected() || state.bleMode !== 'auto' || state.userManuallyDisconnected) return;
  const permittedDev = await findPermittedDevice();
  if (permittedDev) {
    if (state.bgServiceEnabled) {
      startNativeBackgroundService('LeafPulse Continuity Ready', `Watching for ${permittedDev.name || 'saved OBD'}`);
    }
    bleWatchdog.start('startup', true);
  }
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
  resetBusLockQueue('User Reset');
  await sleep(160);

  try {
    if (!state.bleDevice) throw new Error('No scanner linked');
    if (!isBleConnected()) {
      await wakeAndConnectPermitted(state.bleDevice, 4500);
    } else {
      await withBusLock(async () => {
        state.recoveries++;
        await initCan();
        await pollVinOnce();
        await pollOdometerOnce();
        await pollGroup61();
        await pollChargeCountsOnce();
        await poll12V();
      });
      state.lastPollOkMs = Date.now();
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

  try {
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
          const nowOk = Date.now();
          state.lastPollOkMs = nowOk;
          state.latestSnap = snap;
          persistLastSession(snap, false);
          appendTelemetryRow(snap);
          renderHUD(snap, false);
          maybePushAbrpTelemetry(snap);
          if (state.bgServiceEnabled && nowOk - lastServiceNoticeMs > 15000) {
            lastServiceNoticeMs = nowOk;
            const miStr = snap.milesSelected !== null && snap.milesSelected !== undefined ? `${Math.round(snap.milesSelected)} mi` : '-- mi';
            updateNativeServiceStatus('LeafPulse Live', `${snap.soc.toFixed(0)}% SOC · ${miStr} · ${snap.kw} kW`);
          }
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
  } finally {
    state.pollingActive = false;
  }
}

// --- Session Restore & Anti-Freeze Resume Recovery ---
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

function handleAppPause() {
  handleStageVisibility(stageFx, true);
  releaseWakeLock();
  flushContinuityAnchor(true);
  const sf = getCapPlugin('SensorFusion');
  if (sf) {
    sf.setKeepAlive?.({ enabled: Boolean(state.bgServiceEnabled) }).catch(() => {});
    sf.setIdlePaused?.({ paused: !state.bgServiceEnabled }).catch(() => {});
  }
}

async function unfreezeAndResume() {
  const now = Date.now();
  if (now - lastResumeAtMs < 250) return;
  lastResumeAtMs = now;

  handleStageVisibility(stageFx, false);
  getCapPlugin('SensorFusion')?.setIdlePaused?.({ paused: false }).catch(() => {});

  if (state.userManuallyDisconnected) return;
  state.pausedForTask = false;
  state.tripData.lastTickMs = now;
  acquireWakeLock();

  if (!isBleConnected()) {
    state.pollingActive = false;
    resetBusLockQueue('Resume reconnect');
    if (state.bleMode === 'auto') {
      const permitted = state.bleDevice || await findPermittedDevice();
      if (permitted) bleWatchdog.start('resume', true);
    }
    return;
  }

  const busStale = isBusLockStale(7000);
  const pollStale = state.lastPollOkMs > 0 && (now - state.lastPollOkMs) > 8500;
  if (busStale) {
    resetBusLockQueue('Recovered stuck bus on resume');
    state.pollingActive = false;
    try { state.bleDevice?.gatt?.disconnect?.(); } catch (e) {}
    if (state.bleMode === 'auto') bleWatchdog.start('resume', true);
    return;
  }

  if (pollStale || !state.pollingActive) {
    let pingOk = false;
    try {
      await Promise.race([
        withBusLock(async () => {
          const r = await sendCmd('AT', 900);
          pingOk = r !== null && r !== undefined;
        }),
        sleep(1250).then(() => { throw new Error('Stale socket ping timeout'); })
      ]);
    } catch (e) {
      pingOk = false;
    }

    if (!pingOk) {
      resetBusLockQueue('Dead GATT socket on resume');
      state.pollingActive = false;
      try { state.bleDevice?.gatt?.disconnect?.(); } catch (e) {}
      if (state.bleMode === 'auto') bleWatchdog.start('resume', true);
      return;
    }
    if (!state.pollingActive) startPollingLoop();
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') unfreezeAndResume();
  else handleAppPause();
});
window.addEventListener('pageshow', (ev) => { if (ev.persisted) unfreezeAndResume(); });
window.addEventListener('pagehide', () => handleAppPause());
window.addEventListener('leafpulse:appResume', () => unfreezeAndResume());
window.addEventListener('leafpulse:appPause', () => handleAppPause());

// --- Apple Visual-First Spatial Vehicle Control Studio Controller ---
const vcState = createDefaultControlState();
let vcHornTimer = null;
let vcHornLocateTimer = null;
let vcLockPulseTimer = null;
let vcMorphTimer = null;
let vcWinRafId = null;
let vcWinAbortCtrl = null;
let vcWinGen = 0;
let vcActivePopover = null;

function getVcSafetyCtx() {
  const speedFresh = state.canPower.lastSpeedMs > 0 && (Date.now() - state.canPower.lastSpeedMs) <= 5000;
  return {
    connected: isBleConnected(),
    speedKph: speedFresh ? (state.canPower.speedKph || 0) : 0,
    busDiagStatus: state.busDiagStatus,
    hasLiveCan: state.canPower.hasLiveCan,
    powerMode: state.vehiclePower?.mode || 'OFF'
  };
}

function getZoneDisplayPct() {
  if (vcState.selectedWindowZone === 'all') {
    const vals = WINDOW_CORNERS.map(c => vcState.windows[c] || 0);
    return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
  }
  return clampWindowPct(vcState.windows[vcState.selectedWindowZone] ?? 0);
}

function formatWinStatusLabel() {
  if (vcState.windowMoving) {
    const zLbl = vcState.selectedWindowZone === 'all' ? 'All' : vcState.selectedWindowZone.toUpperCase();
    return `Moving ${zLbl} -> ${vcState.windowTargetPct}%`;
  }
  const vals = WINDOW_CORNERS.map(c => vcState.windows[c] || 0);
  const allEqual = vals.every(v => v === vals[0]);
  if (allEqual) {
    if (vals[0] === 0) return 'All Closed · 0%';
    if (vals[0] === 100) return 'All Open · 100%';
    return `All · ${vals[0]}%`;
  }
  const openCount = vals.filter(v => v > 0).length;
  return `${openCount} Open · FL ${vals[0]}% / FR ${vals[1]}%`;
}

let lastVcRenderKey = '';

export function renderVcStudioUI() {
  const stage = document.getElementById('vcStage');
  if (!stage) return;

  const meta = getLeafControlModelMeta(
    state.selectedProfile,
    state.vehicleYear,
    state.vehicleChassis,
    state.detectedSpec
  );
  const safety = evaluateControlSafety(getVcSafetyCtx());
  const bcmCap = state.ecuCapabilities?.bcm;
  const w = vcState.windows || {};
  const vcKey = [
    meta.id, safety.mode, safety.label, state.carCanStatus,
    bcmCap?.probed, bcmCap?.sessionOk, bcmCap?.winAllSupported,
    vcState.viewMode, vcState.locked, vcState.unlockMode, vcState.lights,
    vcState.hazards, vcState.hornActive, vcState.selectedWindowZone,
    vcState.windowMoving, vcState.windowTargetPct,
    w.fl, w.fr, w.rl, w.rr,
    safety.blockedReason || vcState.lastFeedback
  ].join('|');
  if (vcKey === lastVcRenderKey) return;
  lastVcRenderKey = vcKey;

  const badge = document.getElementById('vcModeBadge');
  if (badge) badge.textContent = safety.label;

  const statusLine = document.getElementById('vcStatusLine');
  if (statusLine) {
    const busSuffix = state.carCanStatus === 'ev_only'
      ? 'EV-CAN Only (Needs 6/14)'
      : (bcmCap?.probed ? (bcmCap.sessionOk ? 'BCM Probed' : 'BCM Silent/NRC') : meta.tierLabel);
    statusLine.textContent = `${meta.yearLabel} · ${safety.label} · ${busSuffix}`;
    statusLine.classList.remove('is-live', 'is-blocked', 'is-caution');
    if (safety.mode === 'live_parked') statusLine.classList.add('is-live');
    else if (safety.mode === 'blocked_moving') statusLine.classList.add('is-blocked');
    else if (safety.mode === 'caution_bus_asleep') statusLine.classList.add('is-caution');
  }

  const viewSeg = document.getElementById('vcViewSeg');
  if (viewSeg) viewSeg.setAttribute('data-active', vcState.viewMode);
  document.getElementById('vcView3qBtn')?.classList.toggle('active', vcState.viewMode === '3q');
  document.getElementById('vcView3qBtn')?.setAttribute('aria-selected', vcState.viewMode === '3q' ? 'true' : 'false');
  document.getElementById('vcViewTopBtn')?.classList.toggle('active', vcState.viewMode === 'top');
  document.getElementById('vcViewTopBtn')?.setAttribute('aria-selected', vcState.viewMode === 'top' ? 'true' : 'false');

  stage.setAttribute('data-view', vcState.viewMode);
  stage.classList.toggle('is-lights-low', vcState.lights === 'low');
  stage.classList.toggle('is-lights-high', vcState.lights === 'high');
  stage.classList.toggle('is-hazards', Boolean(vcState.hazards));
  stage.classList.toggle('is-horn', Boolean(vcState.hornActive));

  // Proportional SVG glass aperture bars (0% = full glass closed scaleY(1); 100% = recessed scaleY(0.15))
  const scaleFor = (pct) => (1 - (clampWindowPct(pct) * 0.0085)).toFixed(3);
  const flTop = document.getElementById('vcFxWinFlTop');
  const frTop = document.getElementById('vcFxWinFrTop');
  const rlTop = document.getElementById('vcFxWinRlTop');
  const rrTop = document.getElementById('vcFxWinRrTop');
  const fl3q = document.getElementById('vcFxWinFl3q');
  const rl3q = document.getElementById('vcFxWinRl3q');
  if (flTop) flTop.style.transform = `scaleY(${scaleFor(vcState.windows.fl)})`;
  if (frTop) frTop.style.transform = `scaleY(${scaleFor(vcState.windows.fr)})`;
  if (rlTop) rlTop.style.transform = `scaleY(${scaleFor(vcState.windows.rl)})`;
  if (rrTop) rrTop.style.transform = `scaleY(${scaleFor(vcState.windows.rr)})`;
  if (fl3q) fl3q.style.transform = `scaleY(${scaleFor(vcState.windows.fl)})`;
  if (rl3q) rl3q.style.transform = `scaleY(${scaleFor(vcState.windows.rl)})`;

  // Spatial Car Control Nodes + Live Micro-Tags
  const capMap = { fl: 'Fl', fr: 'Fr', rl: 'Rl', rr: 'Rr' };
  let sumPct = 0;
  for (const c of WINDOW_CORNERS) {
    sumPct += clampWindowPct(vcState.windows[c] ?? 0);
  }
  const allAvg = Math.round(sumPct / WINDOW_CORNERS.length);
  const anyWindowOpen = WINDOW_CORNERS.some(c => (vcState.windows[c] || 0) > 0);

  document.getElementById('vcHsLights')?.classList.toggle('active', vcState.lights !== 'off');
  document.getElementById('vcHsLocks')?.classList.toggle('active', !vcState.locked);
  document.getElementById('vcHsLocks')?.classList.toggle('is-green', !vcState.locked);
  document.getElementById('vcHsWindows')?.classList.toggle('active', anyWindowOpen || vcState.windowMoving);
  document.getElementById('vcHsHorn')?.classList.toggle('active', vcState.hornActive);
  document.getElementById('vcHsHazards')?.classList.toggle('active', vcState.hazards);
  document.getElementById('vcHsHazards')?.classList.toggle('is-amber', vcState.hazards);

  const tagLights = document.getElementById('vcTagLights');
  if (tagLights) tagLights.textContent = vcState.lights === 'high' ? 'High' : (vcState.lights === 'low' ? 'Low' : 'Off');
  const tagHorn = document.getElementById('vcTagHorn');
  if (tagHorn) tagHorn.textContent = vcState.hornActive ? 'Active' : 'Horn';
  const tagLocks = document.getElementById('vcTagLocks');
  if (tagLocks) tagLocks.textContent = vcState.unlockMode === 'locked' ? 'Locked' : (vcState.unlockMode === 'driver' ? 'Driver' : 'Open');
  const tagWindows = document.getElementById('vcTagWindows');
  if (tagWindows) tagWindows.textContent = anyWindowOpen || vcState.windowMoving ? `${allAvg}%` : 'Closed';
  const tagHazards = document.getElementById('vcTagHazards');
  if (tagHazards) tagHazards.textContent = vcState.hazards ? 'On' : '4-Way';

  // Fluid Depth Popover Controls (Lights Fluid Track, Lock Orbs, Hazards Orbs, Horn)
  const lightLevel = vcState.lights === 'high' ? '2' : (vcState.lights === 'low' ? '1' : '0');
  const lightTrack = document.getElementById('vcLightFluidTrack');
  if (lightTrack) {
    lightTrack.setAttribute('data-level', lightLevel);
    lightTrack.setAttribute('aria-valuenow', lightLevel);
    lightTrack.querySelectorAll('.vc-fluid-stop[data-lmode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.lmode === vcState.lights);
    });
  }
  const popLightsVal = document.getElementById('vcPopLightsVal');
  if (popLightsVal) {
    popLightsVal.textContent = vcState.lights === 'high' ? 'High Beam' : (vcState.lights === 'low' ? 'Low Beam' : 'Off');
  }

  document.getElementById('vcActLock')?.classList.toggle('active', vcState.unlockMode === 'locked');
  document.getElementById('vcActUnlockDrv')?.classList.toggle('active', vcState.unlockMode === 'driver');
  document.getElementById('vcActUnlockAll')?.classList.toggle('active', vcState.unlockMode === 'all');
  const popLocksVal = document.getElementById('vcPopLocksVal');
  if (popLocksVal) {
    popLocksVal.textContent = vcState.unlockMode === 'locked' ? 'Locked' : (vcState.unlockMode === 'driver' ? 'Driver Open' : 'All Open');
  }

  document.getElementById('vcActHazards')?.classList.toggle('active-amber', vcState.hazards);
  document.getElementById('vcActHazardsOff')?.classList.toggle('active', !vcState.hazards);
  const popHazardsVal = document.getElementById('vcPopHazardsVal');
  if (popHazardsVal) popHazardsVal.textContent = vcState.hazards ? 'Flashing 4-Way' : 'Off';
  document.getElementById('vcActHorn')?.classList.toggle('active', vcState.hornActive);

  // Precision Power Windows UI (Apple Control Center Vertical Fill-Bar Sliders)
  const moveBadge = document.getElementById('vcWinMoveBadge');
  if (moveBadge) moveBadge.textContent = formatWinStatusLabel();

  document.querySelectorAll('#vcZoneRow .vc-zone-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.wzone === vcState.selectedWindowZone);
  });

  for (const c of WINDOW_CORNERS) {
    const suf = capMap[c];
    const pct = clampWindowPct(vcState.windows[c] ?? 0);
    const pctEl = document.getElementById(`vcWinPct${suf}`);
    const fillEl = document.getElementById(`vcWinFill${suf}`);
    const cardEl = document.getElementById(`vcCorner${suf}`);
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (fillEl) fillEl.style.height = `${pct}%`;
    if (cardEl) {
      cardEl.classList.toggle('selected', vcState.selectedWindowZone === 'all' || vcState.selectedWindowZone === c);
      cardEl.classList.toggle('is-filled', pct >= 28);
      cardEl.setAttribute('aria-valuenow', String(pct));
    }
  }
  const allFillEl = document.getElementById('vcWinFillAll');
  const allPctEl = document.getElementById('vcWinPctAll');
  const allCardEl = document.getElementById('vcCornerAll');
  if (allFillEl) allFillEl.style.height = `${allAvg}%`;
  if (allPctEl) allPctEl.textContent = `${allAvg}%`;
  if (allCardEl) {
    allCardEl.classList.toggle('selected', vcState.selectedWindowZone === 'all');
    allCardEl.classList.toggle('is-filled', allAvg >= 28);
    allCardEl.setAttribute('aria-valuenow', String(allAvg));
  }

  const targetShown = vcState.windowMoving ? vcState.windowTargetPct : getZoneDisplayPct();
  const sliderEl = document.getElementById('vcWinSlider');
  if (sliderEl && document.activeElement !== sliderEl) {
    sliderEl.value = String(targetShown);
  }
  const targetLbl = document.getElementById('vcWinTargetLbl');
  if (targetLbl) targetLbl.textContent = `${sliderEl ? sliderEl.value : targetShown}%`;

  const shownNum = Number(sliderEl ? sliderEl.value : targetShown);
  document.querySelectorAll('.vc-preset-btn').forEach(btn => {
    const m = btn.textContent.match(/(\d+)%/);
    btn.classList.toggle('active', Boolean(m && Number(m[1]) === shownNum));
  });

  const fbEl = document.getElementById('vcFeedbackLine');
  if (fbEl) {
    fbEl.textContent = safety.blockedReason || vcState.lastFeedback;
  }
}

function bindVcVerticalSliders() {
  const rack = document.getElementById('vcCcWinRack');
  if (!rack || rack.__lpSlidersBound) return;
  rack.__lpSlidersBound = true;
  const capMap = { fl: 'Fl', fr: 'Fr', rl: 'Rl', rr: 'Rr', all: 'All' };

  rack.querySelectorAll('.vc-vslider[data-vzone]').forEach((slider) => {
    const zone = slider.dataset.vzone;
    let dragging = false;
    let moved = false;
    let startY = 0;
    let lastPct = 0;
    let lastDetent = -1;

    const pctFromClientY = (clientY) => {
      const rect = slider.getBoundingClientRect();
      if (!rect.height) return 0;
      const ratio = (rect.bottom - clientY) / rect.height;
      return clampWindowPct(Math.round(ratio * 100));
    };

    const previewZoneFill = (pct) => {
      const targets = zone === 'all' ? [...WINDOW_CORNERS, 'all'] : [zone];
      for (const t of targets) {
        const suf = capMap[t];
        const f = document.getElementById(`vcWinFill${suf}`);
        const p = document.getElementById(`vcWinPct${suf}`);
        const c = document.getElementById(`vcCorner${suf}`);
        if (f) f.style.height = `${pct}%`;
        if (p) p.textContent = `${pct}%`;
        if (c) {
          c.classList.toggle('is-filled', pct >= 28);
          c.setAttribute('aria-valuenow', String(pct));
        }
      }
      const rangeEl = document.getElementById('vcWinSlider');
      if (rangeEl) rangeEl.value = String(pct);
      const targetLbl = document.getElementById('vcWinTargetLbl');
      if (targetLbl) targetLbl.textContent = `${pct}%`;
    };

    slider.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      dragging = true;
      moved = false;
      startY = e.clientY;
      vcState.selectedWindowZone = zone;
      lastPct = pctFromClientY(e.clientY);
      lastDetent = Math.floor(lastPct / 10);
      slider.classList.add('is-dragging');
      if (slider.setPointerCapture) {
        try { slider.setPointerCapture(e.pointerId); } catch (_) {}
      }
      document.querySelectorAll('#vcZoneRow .vc-zone-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.wzone === zone);
      });
    });

    slider.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      if (!moved && Math.abs(e.clientY - startY) < 6) return;
      moved = true;
      const pct = pctFromClientY(e.clientY);
      lastPct = pct;
      const detent = Math.floor(pct / 10);
      if (detent !== lastDetent) {
        lastDetent = detent;
        haptic('tick');
      }
      previewZoneFill(pct);
    });

    const finishDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      slider.classList.remove('is-dragging');
      if (slider.releasePointerCapture && e.pointerId !== undefined) {
        try { slider.releasePointerCapture(e.pointerId); } catch (_) {}
      }
      if (moved) {
        commitVcWindowSlider(lastPct);
      } else {
        selectVcWindowZone(zone);
      }
    };
    slider.addEventListener('pointerup', finishDrag);
    slider.addEventListener('pointercancel', finishDrag);

    slider.addEventListener('keydown', (e) => {
      const cur = zone === 'all'
        ? Math.round(WINDOW_CORNERS.reduce((s, c) => s + (vcState.windows[c] || 0), 0) / WINDOW_CORNERS.length)
        : (vcState.windows[zone] || 0);
      let next = null;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') next = clampWindowPct(cur + 5);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') next = clampWindowPct(cur - 5);
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = 100;
      if (next !== null) {
        e.preventDefault();
        vcState.selectedWindowZone = zone;
        commitVcWindowSlider(next);
      }
    });
  });
}

function triggerVcLockPulse() {
  const stage = document.getElementById('vcStage');
  if (!stage) return;
  stage.classList.remove('is-lock-pulse');
  void stage.offsetWidth;
  stage.classList.add('is-lock-pulse');
  clearTimeout(vcLockPulseTimer);
  vcLockPulseTimer = setTimeout(() => {
    stage.classList.remove('is-lock-pulse');
  }, 580);
}

function animateWindowsToTarget(plan, onComplete) {
  if (vcWinRafId) { cancelAnimationFrame(vcWinRafId); vcWinRafId = null; }
  const gen = ++vcWinGen;
  const startWindows = Object.assign({}, vcState.windows);
  const startTime = performance.now();
  const duration = Math.max(120, plan.durationMs);
  vcState.windowMoving = true;
  vcState.windowTargetPct = plan.targetPct;
  renderVcStudioUI();

  const step = (now) => {
    if (gen !== vcWinGen || !vcState.windowMoving) {
      vcWinRafId = null;
      return;
    }
    const progress = Math.min(1, (now - startTime) / duration);
    for (const c of plan.corners) {
      const from = startWindows[c] || 0;
      vcState.windows[c] = Math.round(from + (plan.targetPct - from) * progress);
    }
    renderVcStudioUI();
    if (progress < 1) {
      vcWinRafId = requestAnimationFrame(step);
    } else {
      vcWinRafId = null;
      vcState.windowMoving = false;
      for (const c of plan.corners) vcState.windows[c] = plan.targetPct;
      renderVcStudioUI();
      if (onComplete) onComplete();
    }
  };
  vcWinRafId = requestAnimationFrame(step);
}

export function openVcDepthPopover(part, originEl = null) {
  const stage = document.getElementById('vcStage');
  const layer = document.getElementById('vcDepthLayer');
  if (!stage || !layer) return;

  const validParts = ['lights', 'locks', 'windows', 'horn', 'hazards'];
  if (!validParts.includes(part)) return;

  const targetNode = originEl || stage.querySelector(`.vc-hotspot[data-vc-node="${part}"]`);
  if (targetNode) {
    const sRect = stage.getBoundingClientRect();
    const nRect = targetNode.getBoundingClientRect();
    if (sRect.width > 0 && sRect.height > 0) {
      const px = Math.max(12, Math.min(88, ((nRect.left + nRect.width / 2 - sRect.left) / sRect.width) * 100));
      const py = Math.max(12, Math.min(88, ((nRect.top + nRect.height / 2 - sRect.top) / sRect.height) * 100));
      stage.style.setProperty('--vc-pop-x', `${px.toFixed(1)}%`);
      stage.style.setProperty('--vc-pop-y', `${py.toFixed(1)}%`);
    }
  }

  vcActivePopover = part;
  vcState.activeHotspot = part;
  layer.querySelectorAll('.vc-pop-pane[data-vc-pop]').forEach((pane) => {
    pane.classList.toggle('active', pane.dataset.vcPop === part);
  });
  stage.classList.remove('is-pressing');
  stage.style.setProperty('--depth-p', '1');
  stage.classList.add('is-depth-open');
  layer.setAttribute('aria-hidden', 'false');
  haptic('select');
  renderVcStudioUI();
}

export function closeVcDepthPopover(e) {
  if (e && typeof e === 'object' && e.target && e.currentTarget && e.target !== e.currentTarget) return;
  const stage = document.getElementById('vcStage');
  const layer = document.getElementById('vcDepthLayer');
  if (!stage) return;
  vcActivePopover = null;
  stage.classList.remove('is-depth-open', 'is-pressing');
  stage.style.setProperty('--depth-p', '0');
  if (layer) layer.setAttribute('aria-hidden', 'true');
  haptic('tick');
}

export function runVcHornLocate() {
  clearTimeout(vcHornLocateTimer);
  runVcAction('horn_pulse');
  vcHornLocateTimer = setTimeout(() => {
    runVcAction('horn_pulse');
  }, 480);
}

export async function probeVcBcm() {
  haptic('select');
  vcState.lastFeedback = 'Probing BCM (0x745 → 0x765) extended session...';
  renderVcStudioUI();
  const res = await probeBcmCapabilities(getVcSafetyCtx());
  vcState.lastFeedback = res.message;
  renderVcStudioUI();
  renderServiceProStudioUI();
  haptic(res.ok ? 'success' : 'warn');
  logNote(res.message);
}

function bindVcSpatialStage() {
  const stage = document.getElementById('vcStage');
  if (!stage || stage.__lpSpatialBound) return;
  stage.__lpSpatialBound = true;

  // A) Touch-Sensitive Expanding Fluid Icons with Software Time-Depth Perception (260ms press-charge)
  const HOLD_MS = 260;
  stage.querySelectorAll('.vc-hotspot[data-vc-node]').forEach((node) => {
    const part = node.dataset.vcNode;
    let activePid = null;
    let startT = 0;
    let startX = 0;
    let startY = 0;
    let rafId = null;
    let popped = false;
    let canceled = false;

    const resetCharge = () => {
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
      node.style.setProperty('--node-p', '0');
      node.classList.remove('is-charging');
      stage.classList.remove('is-pressing');
      if (!stage.classList.contains('is-depth-open')) {
        stage.style.setProperty('--depth-p', '0');
      }
    };

    const tickCharge = (now) => {
      if (activePid === null || popped || canceled) return;
      const p = Math.min(1, Math.max(0, (now - startT) / HOLD_MS));
      node.style.setProperty('--node-p', p.toFixed(3));
      stage.style.setProperty('--depth-p', (p * 0.72).toFixed(3));
      if (p >= 1) {
        popped = true;
        rafId = null;
        node.style.setProperty('--node-p', '0');
        node.classList.remove('is-charging');
        stage.classList.remove('is-pressing');
        haptic('medium');
        openVcDepthPopover(part, node);
        return;
      }
      rafId = requestAnimationFrame(tickCharge);
    };

    node.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.stopPropagation();
      activePid = e.pointerId;
      startT = performance.now();
      startX = e.clientX;
      startY = e.clientY;
      popped = false;
      canceled = false;
      node.classList.add('is-charging');
      stage.classList.add('is-pressing');
      haptic('light');
      if (node.setPointerCapture) {
        try { node.setPointerCapture(e.pointerId); } catch (_) {}
      }
      rafId = requestAnimationFrame(tickCharge);
    });

    node.addEventListener('pointermove', (e) => {
      if (activePid !== e.pointerId || popped || canceled) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 14) {
        canceled = true;
        resetCharge();
      }
    });

    const endPress = (e) => {
      if (activePid !== e.pointerId) return;
      activePid = null;
      if (node.releasePointerCapture) {
        try { node.releasePointerCapture(e.pointerId); } catch (_) {}
      }
      const wasPopped = popped;
      const wasCanceled = canceled;
      resetCharge();
      if (!wasPopped && !wasCanceled) {
        tapVcHotspot(part);
      }
    };

    node.addEventListener('pointerup', endPress);
    node.addEventListener('pointercancel', (e) => {
      canceled = true;
      endPress(e);
    });
    node.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openVcDepthPopover(part, node);
    });
    node.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (e.shiftKey) openVcDepthPopover(part, node);
        else tapVcHotspot(part);
      }
    });
  });

  // B) Seamless Vertical Swipe on the Car to Tilt Perspective (3/4 <-> Top-Down)
  const world = document.getElementById('vcWorld');
  if (world) {
    let swiping = false;
    let sx = 0;
    let sy = 0;
    world.addEventListener('pointerdown', (e) => {
      if (e.target?.closest?.('.vc-hotspot') || stage.classList.contains('is-depth-open')) return;
      swiping = true;
      sx = e.clientX;
      sy = e.clientY;
    });
    world.addEventListener('pointerup', (e) => {
      if (!swiping) return;
      swiping = false;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      if (Math.abs(dy) >= 44 && Math.abs(dy) > Math.abs(dx) * 1.35) {
        if (dy < 0 && vcState.viewMode !== 'top') setVcViewMode('top');
        else if (dy > 0 && vcState.viewMode !== '3q') setVcViewMode('3q');
      }
    });
    world.addEventListener('pointercancel', () => { swiping = false; });
  }

  // C) Seamless Fluid Horizontal Drag on Headlight Beam Track (#vcLightFluidTrack)
  const lightTrack = document.getElementById('vcLightFluidTrack');
  if (lightTrack && !lightTrack.__lpFluidBound) {
    lightTrack.__lpFluidBound = true;
    const modes = ['off', 'low', 'high'];
    const actions = ['lights_off', 'lights_low', 'lights_high'];
    let dragging = false;
    let moved = false;
    let startX = 0;
    let lastIdx = 0;

    const idxFromClientX = (clientX) => {
      const rect = lightTrack.getBoundingClientRect();
      if (!rect.width) return 0;
      const r = Math.max(0, Math.min(0.999, (clientX - rect.left) / rect.width));
      return r < 0.333 ? 0 : (r < 0.666 ? 1 : 2);
    };

    lightTrack.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      lastIdx = idxFromClientX(e.clientX);
      if (lightTrack.setPointerCapture) {
        try { lightTrack.setPointerCapture(e.pointerId); } catch (_) {}
      }
    });
    lightTrack.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      if (!moved && Math.abs(e.clientX - startX) < 8) return;
      moved = true;
      const idx = idxFromClientX(e.clientX);
      if (idx !== lastIdx) {
        lastIdx = idx;
        haptic('tick');
        if (vcState.lights !== modes[idx]) {
          runVcAction(actions[idx]);
        }
      }
    });
    const finishLightDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      if (lightTrack.releasePointerCapture && e.pointerId !== undefined) {
        try { lightTrack.releasePointerCapture(e.pointerId); } catch (_) {}
      }
      if (moved && vcState.lights !== modes[lastIdx]) {
        runVcAction(actions[lastIdx]);
      }
    };
    lightTrack.addEventListener('pointerup', finishLightDrag);
    lightTrack.addEventListener('pointercancel', finishLightDrag);
    lightTrack.addEventListener('keydown', (e) => {
      const curIdx = modes.indexOf(vcState.lights);
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        runVcAction(actions[Math.min(2, Math.max(0, curIdx) + 1)]);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        runVcAction(actions[Math.max(0, (curIdx < 0 ? 0 : curIdx) - 1)]);
      }
    });
  }
}

export function setVcViewMode(mode) {
  const next = mode === 'top' ? 'top' : '3q';
  const changed = vcState.viewMode !== next;
  vcState.viewMode = next;
  if (vcActivePopover) closeVcDepthPopover(true);
  if (changed) {
    const stage = document.getElementById('vcStage');
    if (stage) {
      stage.classList.remove('is-morphing');
      void stage.offsetWidth;
      stage.classList.add('is-morphing');
      clearTimeout(vcMorphTimer);
      vcMorphTimer = setTimeout(() => stage.classList.remove('is-morphing'), 540);
    }
  }
  haptic('select');
  renderVcStudioUI();
}

export async function runVcAction(actionId) {
  haptic('select');
  const safety = evaluateControlSafety(getVcSafetyCtx());
  if (safety.blockedReason) {
    haptic('warn');
    vcState.lastFeedback = safety.blockedReason;
    renderVcStudioUI();
    return;
  }

  // Apply optimistic visual state immediately cleanly
  if (actionId === 'lock') {
    vcState.locked = true;
    vcState.unlockMode = 'locked';
    triggerVcLockPulse();
  } else if (actionId === 'unlock_driver') {
    vcState.locked = false;
    vcState.unlockMode = 'driver';
    triggerVcLockPulse();
  } else if (actionId === 'unlock_all') {
    vcState.locked = false;
    vcState.unlockMode = 'all';
    triggerVcLockPulse();
  } else if (actionId === 'lights_off') {
    vcState.lights = 'off';
  } else if (actionId === 'lights_low') {
    vcState.lights = 'low';
  } else if (actionId === 'lights_high') {
    vcState.lights = 'high';
  } else if (actionId === 'hazards_on') {
    vcState.hazards = true;
  } else if (actionId === 'hazards_off') {
    vcState.hazards = false;
  } else if (actionId === 'horn_pulse') {
    vcState.hornActive = true;
    clearTimeout(vcHornTimer);
    vcHornTimer = setTimeout(() => {
      vcState.hornActive = false;
      renderVcStudioUI();
    }, 420);
  }
  renderVcStudioUI();

  const res = await executeVehicleControlCommand(actionId, getVcSafetyCtx());
  vcState.lastFeedback = res.message;
  if (!res.ok) haptic('warn');
  else if (!res.preview) haptic('success');
  renderVcStudioUI();
}

export function cycleVcLights() {
  const nextAction = vcState.lights === 'off' ? 'lights_low' : (vcState.lights === 'low' ? 'lights_high' : 'lights_off');
  return runVcAction(nextAction);
}

export function toggleVcHazards() {
  return runVcAction(vcState.hazards ? 'hazards_off' : 'hazards_on');
}

export function tapVcHotspot(part) {
  vcState.activeHotspot = part;
  if (part === 'lights') return cycleVcLights();
  if (part === 'locks') return runVcAction(vcState.locked ? 'unlock_all' : 'lock');
  if (part === 'hazards') return toggleVcHazards();
  if (part === 'horn') return runVcAction('horn_pulse');
  if (part === 'windows') {
    openVcDepthPopover('windows', document.getElementById('vcHsWindows'));
    return;
  }
}

export function selectVcWindowZone(zone) {
  vcState.selectedWindowZone = ['all', 'fl', 'fr', 'rl', 'rr'].includes(zone) ? zone : 'all';
  const curPct = getZoneDisplayPct();
  vcState.windowTargetPct = curPct;
  const sliderEl = document.getElementById('vcWinSlider');
  if (sliderEl) sliderEl.value = String(curPct);
  haptic('tick');
  renderVcStudioUI();
}

export function previewVcWindowSlider(val) {
  const pct = clampWindowPct(val);
  vcState.windowTargetPct = pct;
  const targetLbl = document.getElementById('vcWinTargetLbl');
  if (targetLbl) targetLbl.textContent = `${pct}%`;
  haptic('tick');
}

export async function commitVcWindowSlider(val) {
  const targetPct = clampWindowPct(val);
  const plan = computeWindowActuationPlan(vcState.windows, vcState.selectedWindowZone, targetPct);
  if (!plan.maxDeltaPct) {
    vcState.lastFeedback = `${plan.zone.toUpperCase()} window already at ${targetPct}%.`;
    renderVcStudioUI();
    return;
  }

  const safety = evaluateControlSafety(getVcSafetyCtx());
  if (safety.blockedReason) {
    haptic('warn');
    vcState.lastFeedback = safety.blockedReason;
    renderVcStudioUI();
    return;
  }

  if (vcWinAbortCtrl) {
    vcWinAbortCtrl.abort();
  }
  vcWinAbortCtrl = new AbortController();
  const localAbort = vcWinAbortCtrl;

  animateWindowsToTarget(plan);

  const res = await executeWindowControlPlan(plan, getVcSafetyCtx(), localAbort.signal);
  if (localAbort.signal.aborted) {
    vcState.windowMoving = false;
    renderVcStudioUI();
    return;
  }

  if (res.ok && !res.preview) {
    haptic('success');
  } else if (!res.ok) {
    haptic('warn');
    vcWinGen++;
    vcState.windowMoving = false;
    if (vcWinRafId) { cancelAnimationFrame(vcWinRafId); vcWinRafId = null; }
  }
  vcState.lastFeedback = res.message;
  renderVcStudioUI();
}

export function stepVcWindowPct(delta) {
  const sliderEl = document.getElementById('vcWinSlider');
  const base = sliderEl ? Number(sliderEl.value) : getZoneDisplayPct();
  const next = clampWindowPct(base + Number(delta || 0));
  if (sliderEl) sliderEl.value = String(next);
  return commitVcWindowSlider(next);
}

export function setVcWindowPreset(pct) {
  const target = clampWindowPct(pct);
  const sliderEl = document.getElementById('vcWinSlider');
  if (sliderEl) sliderEl.value = String(target);
  return commitVcWindowSlider(target);
}

export async function stopVcAllTests() {
  haptic('heavy');
  vcWinGen++;
  if (vcWinAbortCtrl) {
    vcWinAbortCtrl.abort();
    vcWinAbortCtrl = null;
  }
  if (vcWinRafId) {
    cancelAnimationFrame(vcWinRafId);
    vcWinRafId = null;
  }
  clearTimeout(vcHornTimer);
  clearTimeout(vcHornLocateTimer);
  vcState.windowMoving = false;
  vcState.hornActive = false;
  vcState.lights = 'off';
  vcState.hazards = false;
  renderVcStudioUI();

  const res = await stopAllActiveVehicleTests(getVcSafetyCtx());
  vcState.lastFeedback = res.message;
  renderVcStudioUI();
}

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
  setLogCount: (txt) => {
    const el = document.getElementById('logCountLbl');
    if (el) el.textContent = txt;
    updateDiagDrawerSummary();
  },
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
  renderLiveGraph: renderLiveSagGraph,
  renderTripIntel: renderTripIntelUI,
  renderContinuityStatus: renderContinuityStatusUI,
  onTripCompleted: handleTripCompleted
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
  setReconnectMode,
  toggleBgKeepAlive,
  requestBatteryOptimizationExemption,
  saveAutoParkSpot,
  dismissAutoParkSpot,
  setEffMode,
  activateSmartEffMode,
  stepEff,
  resetTripRecorder,
  finishTripNow,
  quickPinPlace,
  openCustomPinModal,
  closePinModal,
  saveCustomPinFromModal,
  removeGeoPin,
  cycleInstCard,
  forgetSavedDevice,
  autoFixModelProfile,
  chooseZe1PackSize,
  openConnectHub,
  openNativeLocationSettings,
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
  installPwaApp,
  openCopilotModal,
  closeCopilotModal,
  sendCopilotPrompt,
  stopCopilotGeneration,
  expandCopilotResponse,
  sendTripCopilotPrompt,
  runCopilotAction,
  toggleCopilotVoiceInput,
  toggleCopilotSpeak,
  openLeafMindInspector,
  closeLeafMindInspector,
  setInspectorTab,
  refreshInspectorRuntime,
  setCoachingDepth,
  warmLeafMindIndex,
  runInspectorSleepConsolidation,
  renderVaultSearchResults,
  setVaultFilter,
  openLearnedInVault,
  reconnectOnlineBrain,
  setCockpitFace,
  toggleAutoDriveMorph,
  openFacePicker,
  closeFacePicker,
  selectFaceFromPicker,
  scrollFaceCarouselTo,
  toggleDiagDrawer,
  togglePowerSubsystemFocus,
  unlockCellScrub,
  setCellChartFilter,
  stepTpmsTarget,
  rotateTpmsMap,
  startTpmsRelearn,
  setBcmPref,
  toggleBcmBool,
  saveBcmProSettings,
  resetBcmProDefaults,
  toggleVspPref,
  saveVspProSettings,
  triggerEpbService,
  probeServiceEcus,
  probeVcBcm,
  setVcViewMode,
  tapVcHotspot,
  openVcDepthPopover,
  closeVcDepthPopover,
  runVcHornLocate,
  runVcAction,
  cycleVcLights,
  toggleVcHazards,
  stopVcAllTests,
  selectVcWindowZone,
  previewVcWindowSlider,
  commitVcWindowSlider,
  stepVcWindowPct,
  setVcWindowPreset
});

// --- LeafMind v20.0 Multi-MB Companion, Range Coach & Inspector ---
let copilotSpeakEnabled = false;
let copilotRec = null;
let copilotListening = false;

function getNativePlugin() {
  try {
    if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) {
      return window.Capacitor.Plugins?.LeafNativeTransport || null;
    }
  } catch (e) {}
  return null;
}

function getCopilotLiveContext() {
  return {
    obdConnected: isBleConnected(),
    snap: state.latestSnap,
    system1: state.latestSnap?.system1 || state.system1?.lastOutput || null,
    smartRange: state.smartRange,
    vehicleStats: state.vehicleStats,
    vehicleVin: state.vehicleVin,
    lastFrameLen: state.lastFrameLen,
    tpmsPsi: state.tpmsPsi,
    activeDtcs: state.activeDtcs,
    geoPins: state.geoPins,
    volt12V: state.volt12V,
    vehicleYear: state.vehicleYear,
    adapterName: state.bleDevice?.name || '',
    isCharging: Boolean(isBleConnected() && state.latestSnap && state.latestSnap.pwr && state.latestSnap.pwr.isCharging)
  };
}

let copilotWeather = null;
async function ensureCopilotReadyNonBlocking(timeoutMs = 2000) {
  try {
    await Promise.race([
      initCopilotEngine('./ai/models'),
      new Promise(res => setTimeout(res, timeoutMs))
    ]);
  } catch (e) {}
}

async function getCopilotContextFor(q) {
  const ctx = getCopilotLiveContext();
  if (/(today|weather|rain|snow|wind|outside|right now|conditions)/i.test(q)) {
    try {
      if (!copilotWeather || Date.now() - copilotWeather.ts > 15 * 60 * 1000) {
        let c = state.latestCoords;
        if (!c && typeof navigator !== 'undefined' && navigator.geolocation) {
          c = await Promise.race([
            new Promise(res => navigator.geolocation.getCurrentPosition(
              p => res({ lat: p.coords.latitude, lon: p.coords.longitude }), () => res(null),
              { timeout: 1200, maximumAge: 600000 }
            )),
            new Promise(res => setTimeout(() => res(null), 1300))
          ]);
        }
        if (c) copilotWeather = await fetchLocalWeather(c.lat, c.lon, 1800);
      }
      if (copilotWeather) ctx.weather = copilotWeather;
    } catch (e) {}
  }
  if (state.canPower && Number.isFinite(state.canPower.outTempF)) ctx.ambientF = state.canPower.outTempF;
  return ctx;
}

export function renderTripCopilotChips() {
  const chipsEl = document.getElementById('tripCpChips');
  const pillEl = document.getElementById('tripCpEnginePill');
  const ctx = getCopilotLiveContext();
  if (pillEl) {
    pillEl.textContent = ctx.snap ? 'OBD Live' : 'Trip AI';
  }
  if (!chipsEl) return;
  const tripPrompts = [];
  if (ctx.geoPins && ctx.geoPins.length > 0) tripPrompts.push(`Can I make it to ${ctx.geoPins[0].name}?`);
  tripPrompts.push('Compare 45 vs 55 vs 65 mph on a 35 mi trip');
  tripPrompts.push('How do I get max winter range?');
  tripPrompts.push('Common pack degradation easy fixes');
  chipsEl.innerHTML = tripPrompts.slice(0, 3).map(p =>
    `<button class="cp-chip" onclick="sendTripCopilotPrompt('${escHtml(p).replace(/'/g, '&#39;')}')">${escHtml(p)}</button>`
  ).join('');
}

let webLookupEnabled = true;

export function renderOnlineBrainStatus(net = getOnlineBrainState()) {
  const pills = ['cpNetPill', 'tripCpNetPill']
    .map(id => document.getElementById(id))
    .filter(Boolean);
  const corpusStats = getPureTextCorpusStats();
  const corpusLabel = corpusStats?.sectionCount ? `Multi-MB (${corpusStats.sectionCount})` : 'Multi-MB';
  const activeNames = [
    net.providers?.googleAi ? 'Google AI' : null,
    !net.providers?.googleAi && net.providers?.google ? 'Google' : null,
    !net.providers?.googleAi && net.providers?.grok ? 'Grok' : null,
    !net.providers?.googleAi && net.providers?.dict ? 'Dict' : null
  ].filter(Boolean);
  for (const el of pills) {
    el.classList.remove('online', 'checking');
    const txtSpan = el.querySelector('span:last-child');
    if (webLookupEnabled && net.status === 'online') {
      el.classList.add('online');
      if (txtSpan) txtSpan.textContent = `ONLINE · ${activeNames.slice(0, 2).join('+') || 'Google AI'}`;
      el.title = `Google AI live fact-checking active (${activeNames.join(', ') || 'HTTPS'}${net.latencyMs ? `, ${net.latencyMs}ms` : ''}) — tap to toggle 100% Offline Core`;
    } else if (webLookupEnabled && net.status === 'checking') {
      el.classList.add('checking');
      if (txtSpan) txtSpan.textContent = 'SYNCING...';
      el.title = 'Connecting Google AI verification...';
    } else {
      el.classList.add('online');
      if (txtSpan) txtSpan.textContent = 'Offline Core';
      el.title = '100% Offline LeafMind Core active — tap to enable live Google AI verification';
    }
  }
}

export async function reconnectOnlineBrain() {
  haptic('select');
  if (webLookupEnabled) {
    webLookupEnabled = false;
    renderOnlineBrainStatus(getOnlineBrainState());
    await refreshInspectorRuntime().catch(() => {});
    logNote('Switched to 100% Offline LeafMind mode');
    return;
  }
  webLookupEnabled = true;
  renderOnlineBrainStatus({ status: 'checking', providers: {} });
  const st = await probeOnlineSources({ force: true });
  renderOnlineBrainStatus(st);
  await refreshInspectorRuntime().catch(() => {});
  if (st.status === 'online') {
    logNote(`Online verification active (${st.latencyMs || '--'} ms)`);
  } else {
    renderOnlineBrainStatus(st);
    logNote('Network unreachable right now — will verify automatically when internet returns');
  }
}

function buildCopilotMetaStripHtml(ans) {
  const parts = [];
  const profile = getCoachingProfile();
  parts.push(ans?.tool ? String(ans.tool) : 'LeafMind Core');
  if (ans?.coachingMode || profile?.label) {
    parts.push(ans?.coachingMode ? ({ quick: 'Quick Answer', coach: 'Companion Coach', master: 'Master Tech' }[ans.coachingMode] || profile.label) : profile.label);
  }
  if (Number.isFinite(ans?.latencyMs) && ans.latencyMs > 0) {
    parts.push(`${ans.latencyMs.toFixed(1)} ms`);
  }
  if (!parts.length) return '';
  return `<div class="cp-meta-strip">${escHtml(parts.join(' · '))}</div>`;
}

function renderStreamingBubbleHtml({ phase = 'thinking', text = '', elapsedSec = 0, reasoningLabel = 'Companion Coach', modelLabel = 'LeafMind' } = {}) {
  const elapsedTxt = `${elapsedSec.toFixed(1)}s`;
  if (phase === 'thinking') {
    return `<div class="cp-stream-status thinking" role="status" aria-live="polite">`
      + `<span class="cp-stream-dot" aria-hidden="true"></span>`
      + `<span class="cp-stream-lbl">Synthesizing · ${escHtml(reasoningLabel)}</span>`
      + `<span class="cp-stream-elapsed">${escHtml(elapsedTxt)}</span>`
      + `</div>`
      + `<div class="cp-stream-bar" aria-hidden="true"><div class="cp-stream-bar-fill"></div></div>`;
  }
  const cleanText = String(text || '').trim();
  const lines = cleanText ? cleanText.split(/\n+/).map(l => l.trim()).filter(Boolean) : [];
  const head = lines[0] || '';
  const rest = lines.slice(1).map(l => `<li>${escHtml(l.replace(/^[-*•]\s*/, ''))}</li>`).join('');
  const statusHtml = `<div class="cp-stream-status answering" role="status" aria-live="polite">`
    + `<span class="cp-stream-dot" aria-hidden="true"></span>`
    + `<span class="cp-stream-lbl">Answering · ${escHtml(modelLabel)}</span>`
    + `<span class="cp-stream-elapsed">${escHtml(elapsedTxt)}</span>`
    + `</div>`;
  if (!head) {
    return `${statusHtml}<div class="cp-stream-bar" aria-hidden="true"><div class="cp-stream-bar-fill"></div></div>`;
  }
  return `${statusHtml}<div class="cp-headline">${escHtml(head)}<span class="cp-stream-caret" aria-hidden="true">▍</span></div>${rest ? `<ul class="cp-bullets">${rest}</ul>` : ''}`;
}

function updateCopilotChrome() {
  const ctx = getCopilotLiveContext();
  const strip = document.getElementById('cpContextStrip');
  const tripEngPill = document.getElementById('tripCpEnginePill');
  const profile = getCoachingProfile();
  if (tripEngPill) {
    tripEngPill.textContent = ctx.snap ? 'OBD Live' : 'Trip AI';
  }
  if (strip) {
    if (ctx.snap) {
      strip.textContent = `${profile.label} · SOC ${ctx.snap.soc}% · SOH ${ctx.snap.soh ?? '--'}% · Δ ${ctx.snap.spread} mV`;
    } else {
      strip.textContent = `${profile.label} · Offline Leaf Core + Google AI`;
    }
  }
  renderOnlineBrainStatus(getOnlineBrainState());
  const chipsEl = document.getElementById('cpQuickChips');
  if (chipsEl) {
    const prompts = getSuggestedPrompts(ctx);
    chipsEl.innerHTML = prompts.map(p =>
      `<button class="cp-chip" onclick="sendCopilotPrompt('${escHtml(p).replace(/'/g, '&#39;')}')">${escHtml(p)}</button>`
    ).join('');
  }
  renderTripCopilotChips();
}

function renderVerifyBarHtml(ans) {
  const st = ans?.verifyStatus || '';
  if (!st) return '';
  if (st === 'verifying') {
    return `<div class="cp-verify-bar verifying" role="status" aria-live="polite">`
      + `<span class="cp-verify-dot" aria-hidden="true"></span>`
      + `<span>Verifying with Google AI…</span>`
      + `<span class="cp-verify-rail" aria-hidden="true"></span>`
      + `</div>`;
  }
  const prov = ans.verifyProvider ? ` · ${escHtml(ans.verifyProvider)}` : '';
  const qType = ans.verifyQuestionType ? ` · ${escHtml(ans.verifyQuestionType)}` : '';
  const ms = Number.isFinite(ans.verifyLatencyMs) ? ` · ${Math.round(ans.verifyLatencyMs)} ms` : '';
  if (st === 'saved_verified') {
    return `<div class="cp-verify-bar saved" role="status">`
      + `<svg class="cp-verify-ico" viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`
      + `<span>Saved offline · Verified${prov}${qType}</span>`
      + `</div>`;
  }
  if (st === 'verified') {
    return `<div class="cp-verify-bar verified" role="status">`
      + `<svg class="cp-verify-ico" viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`
      + `<span>Verified online${prov}${qType}${ms}</span>`
      + `</div>`;
  }
  if (st === 'corrected') {
    return `<div class="cp-verify-bar corrected" role="status">`
      + `<svg class="cp-verify-ico" viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`
      + `<span>Fact-checked &amp; updated${prov}${qType} · Saved offline</span>`
      + `</div>`;
  }
  return `<div class="cp-verify-bar checked" role="status">`
    + `<svg class="cp-verify-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`
    + `<span>Offline answer · Google AI unavailable${ms}</span>`
    + `</div>`;
}

let copilotBubbleSeq = 0;
const copilotBubbleRegistry = new Map();

function registerCopilotBubble(query, answer, el, isTrip = false, existingId = null) {
  const id = existingId || `cpb_${++copilotBubbleSeq}`;
  copilotBubbleRegistry.set(id, { query: String(query || ''), answer, el, isTrip: Boolean(isTrip), busy: false });
  if (copilotBubbleRegistry.size > 40) {
    const oldest = copilotBubbleRegistry.keys().next().value;
    if (oldest) copilotBubbleRegistry.delete(oldest);
  }
  return id;
}

function doesAnswerLookCutOff(ans) {
  if (!ans) return false;
  if (ans.wasTruncated || ans.stoppedPartial) return true;
  if (/…$|\.\.\.$/.test(String(ans.headline || '').trim())) return true;
  if (Array.isArray(ans.bullets) && ans.bullets.some(b => /…$|\.\.\.$/.test(String(b || '').trim()))) return true;
  return false;
}

function renderLeafMindBotInnerHtml(ans, bubbleId = null) {
  const evHtml = ans.evidence && ans.evidence.length
    ? `<div class="cp-ev-row">${ans.evidence.map(e => `<span class="cp-ev-pill">${escHtml(e)}</span>`).join('')}</div>`
    : '';
  const speedHtml = Array.isArray(ans.speedTable) && ans.speedTable.length === 3
    ? `<div class="cp-speed-grid">${ans.speedTable.map(r => {
        const cls = !r.reachable ? 'short' : (r.arrivalSocPct < 15 ? 'tight' : '');
        return `<div class="cp-speed-cell ${cls}"><div class="sp-mph">${r.speedMph} MPH</div><div class="sp-soc">${r.arrivalSocPct}% SOC</div><div class="sp-wh">${r.whPerMi} Wh/mi</div></div>`;
      }).join('')}</div>`
    : '';
  const bulHtml = ans.bullets && ans.bullets.length
    ? `<ul class="cp-bullets">${ans.bullets.map(b => `<li>${escHtml(b)}</li>`).join('')}</ul>`
    : '';

  const isCutOff = doesAnswerLookCutOff(ans);
  const canExtend = Boolean(bubbleId)
    && ans.verifyStatus !== 'verifying'
    && (ans.expandedCount || 0) < 3
    && !ans.expandExhausted;
  const extendLabel = isCutOff
    ? 'Continue & Finish'
    : (ans.hasMore ? 'Continue More' : (ans.expandedCount > 0 ? 'Expand Further' : 'Continue / Expand'));
  const extendBtnHtml = canExtend
    ? `<button class="cp-extend-btn${(isCutOff || ans.hasMore) ? ' primary' : ''}" data-expand-btn="${escHtml(bubbleId)}" onclick="expandCopilotResponse('${escHtml(bubbleId)}')">${escHtml(extendLabel)}</button>`
    : '';
  const extendedNoteHtml = ans.expandedCount > 0
    ? `<div class="cp-meta-strip">Extended via ${escHtml(ans.expandedBy || 'Google AI')}${ans.savedVerified ? ' · Saved offline' : ''}${ans.expandExhausted ? ' · Complete' : ''}</div>`
    : (ans.expandExhausted ? `<div class="cp-meta-strip">Full response complete</div>` : '');

  const rawActions = Array.isArray(ans.actions) ? ans.actions : [];
  const actButtonsHtml = rawActions.map(a => `<button class="cp-act-btn" onclick="runCopilotAction('${escHtml(a.cmd)}')">${escHtml(a.label)}</button>`).join('');
  const actHtml = (actButtonsHtml || extendBtnHtml)
    ? `<div class="cp-act-row">${extendBtnHtml}${actButtonsHtml}</div>`
    : '';
  const citeHtml = ans.citations && ans.citations.length
    ? `<div class="cp-cite-row">${ans.citations.slice(0, 4).map(c => {
        const label = c.type === 'web_reference' ? (c.title || c.org || 'Web Source') : (c.docRef || c.title);
        const safeUrl = c.url && /^https?:\/\//i.test(String(c.url)) ? String(c.url) : '';
        const onClk = c.type === 'web_reference' && safeUrl
          ? `window.open('${escHtml(safeUrl).replace(/'/g, '&#39;')}', '_blank', 'noopener,noreferrer')`
          : `openLeafMindInspector('${escHtml(c.docRef || '').replace(/'/g, '&#39;')}')`;
        return `<button class="cp-cite-pill" onclick="${onClk}" title="${escHtml((c.org || '') + ': ' + (c.title || ''))}">${escHtml(label)}</button>`;
      }).join('')}</div>`
    : '';

  const pm = ans.proof?.physicsMath;
  const pmLine = pm
    ? `<div style="margin-top:4px;color:var(--cyan);">Physics/MLP: base ${pm.baseWhPerMi} Wh/mi → pred ${pm.predWhPerMi} Wh/mi (res ${(pm.residual * 100).toFixed(1)}%)</div>`
    : '';
  const hypLine = ans.proof?.hypotheses?.length
    ? ans.proof.hypotheses.map(h => `<div style="margin-top:3px;"><b>[${escHtml(h.severity)} ${h.confidencePct}%]</b> ${escHtml(h.title)}: ${escHtml(h.gist)}</div>`).join('')
    : '';
  const cardsLine = ans.sources && ans.sources.length
    ? ans.sources.map(s => `<div style="margin-top:4px;"><b>${escHtml(s.title)}</b> <span style="opacity:0.7;">(score ${s.score ?? '--'})</span>: ${escHtml(s.gist)}</div>`).join('')
    : '';
  const webCiteLine = ans.citations?.filter(c => c.type === 'web_reference').length
    ? ans.citations.filter(c => c.type === 'web_reference').map(c => `<div style="margin-top:3px;"><b>[${escHtml(c.org || 'Web')}]</b> ${escHtml(c.title || c.docRef)}</div>`).join('')
    : '';
  const bridgesLine = ans.proof?.hallucinationBridges?.length
    ? ans.proof.hallucinationBridges.map(b => `<div style="margin-top:3px;"><b>[Link ${escHtml(b.role)} · ${b.energy}]</b> ${escHtml(b.text)}</div>`).join('')
    : '';
  const techLine = Array.isArray(ans.technicalBullets) && ans.technicalBullets.length
    ? `<div style="margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid rgba(255,255,255,0.08);">${ans.technicalBullets.map(t => `<div style="margin-top:3px;">• ${escHtml(t)}</div>`).join('')}</div>`
    : '';
  const proofCount = (ans.sources?.length || 0) + (ans.proof?.hypotheses?.length || 0) + (ans.citations?.length || 0) + (ans.proof?.hallucinationBridges?.length || 0) + (ans.technicalBullets?.length || 0);
  const srcCountTxt = ans.sources?.length
    ? `${ans.sources.length} cards`
    : `${(ans.citations?.length || 0) + (ans.proof?.hypotheses?.length || 0) + (ans.proof?.hallucinationBridges?.length || 0) + (ans.technicalBullets?.length || 0)} sources`;
  const srcHtml = (proofCount > 0 || pmLine)
    ? `<details class="cp-proof"><summary>Sources &amp; Details (${srcCountTxt})</summary>${techLine}${pmLine}${hypLine}${bridgesLine}${cardsLine}${webCiteLine}</details>`
    : '';
  const verifyHtml = renderVerifyBarHtml(ans);
  const showToolPill = Boolean(ans.tool) && !verifyHtml && !/Metacognitive IDK/i.test(ans.tool);
  const toolHtml = showToolPill
    ? `<div class="cp-tool-pill"><svg class="lp-ico-xs" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg><span>${escHtml(ans.tool)}</span></div>`
    : '';
  const topBarHtml = (toolHtml || verifyHtml)
    ? `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">${toolHtml}${verifyHtml}</div>`
    : '';
  return `${topBarHtml}<div class="cp-headline">${escHtml(ans.headline)}</div>${speedHtml}${bulHtml}${extendedNoteHtml}${evHtml}${actHtml}${citeHtml}${srcHtml}`;
}

export async function expandCopilotResponse(bubbleId) {
  const entry = copilotBubbleRegistry.get(String(bubbleId || ''));
  if (!entry || entry.busy || !entry.el || !entry.el.isConnected) return;
  haptic('select');
  entry.busy = true;
  const btn = entry.el.querySelector(`[data-expand-btn="${bubbleId}"]`);
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Continuing response…';
  }
  try {
    const hasInternet = typeof navigator === 'undefined' || navigator.onLine !== false;
    const ctx = await getCopilotContextFor(entry.query);
    const res = await expandLeafMindAnswer(entry.query, entry.answer, ctx, {
      allowOnline: webLookupEnabled && hasInternet
    });
    if (res && res.ok && res.answer) {
      entry.answer = res.answer;
    } else {
      entry.answer = { ...entry.answer, expandExhausted: true, wasTruncated: false, hasMore: false };
    }
    if (entry.el && entry.el.isConnected) {
      entry.el.innerHTML = renderLeafMindBotInnerHtml(entry.answer, bubbleId);
      if (!entry.isTrip) {
        const thread = document.getElementById('cpThread');
        if (thread && isThreadNearBottom(thread)) {
          thread.scrollTo({ top: thread.scrollHeight, behavior: 'smooth' });
        }
      }
    }
    if (res?.savedToMemory) {
      updateInspectorCoreStats();
      renderLearnedMemoryCards();
      const vInp = document.getElementById('lmVaultSearchInput');
      renderVaultSearchResults(vInp ? vInp.value : '');
    }
  } catch (e) {
    if (btn && btn.isConnected) {
      btn.disabled = false;
      btn.textContent = 'Retry Continue';
    }
  } finally {
    entry.busy = false;
  }
}

let activeTripCpGenId = 0;

export async function sendTripCopilotPrompt(presetText = null) {
  const inp = document.getElementById('tripCpInput');
  const q = (presetText !== null ? String(presetText) : (inp ? inp.value : '')).trim();
  if (!q) return;
  if (inp && presetText === null) inp.value = '';
  haptic('light');

  const tripGenId = ++activeTripCpGenId;
  const outEl = document.getElementById('tripCpOut');
  const profile = getCoachingProfile();
  const rLbl = profile.label || 'Companion Coach';
  const mLbl = 'LeafMind';
  const startedAt = Date.now();
  if (outEl) {
    outEl.innerHTML = `<div class="cp-msg bot">${renderStreamingBubbleHtml({ phase: 'thinking', elapsedSec: 0, reasoningLabel: rLbl, modelLabel: mLbl })}</div>`;
  }

  if (!isCopilotVectorReady()) {
    await ensureCopilotReadyNonBlocking(1200);
    updateCopilotChrome();
  }
  const hasInternet = typeof navigator === 'undefined' || navigator.onLine !== false;
  const ans = await askLeafMindSmart(q, await getCopilotContextFor(q), {
    allowOnline: webLookupEnabled && hasInternet,
    coachingMode: profile.mode,
    hwProfile: latestHwProfile,
    onToken: ({ phase, text }) => {
      if (!outEl || tripGenId !== activeTripCpGenId) return;
      const elapsedSec = Math.max(0, (Date.now() - startedAt) / 1000);
      outEl.innerHTML = `<div class="cp-msg bot">${renderStreamingBubbleHtml({ phase, text, elapsedSec, reasoningLabel: rLbl, modelLabel: mLbl })}</div>`;
    }
  });
  if (outEl && tripGenId === activeTripCpGenId) {
    outEl.innerHTML = `<div class="cp-msg bot"></div>`;
    const tripBubble = outEl.firstElementChild;
    const tripBid = registerCopilotBubble(q, ans, tripBubble, true);
    tripBubble.innerHTML = renderLeafMindBotInnerHtml(ans, tripBid);
    if (ans && ans.verifyPromise && typeof ans.verifyPromise.then === 'function') {
      ans.verifyPromise.then((res) => {
        if (!outEl || tripGenId !== activeTripCpGenId || !res?.answer) return;
        registerCopilotBubble(q, res.answer, tripBubble, true, tripBid);
        tripBubble.innerHTML = renderLeafMindBotInnerHtml(res.answer, tripBid);
        updateCopilotChrome();
        updateInspectorCoreStats();
        if (res?.corrected) {
          renderLearnedMemoryCards();
          const vInp = document.getElementById('lmVaultSearchInput');
          renderVaultSearchResults(vInp ? vInp.value : '');
        }
      }).catch(() => {});
    }
  }
  updateCopilotChrome();
}

export function setInspectorTab(tab = 'engine') {
  haptic('tick');
  document.querySelectorAll('#lmInspTabs .insp-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.ltab === tab);
  });
  document.querySelectorAll('#leafMindInspectorModal .insp-pane').forEach((pane) => {
    pane.classList.toggle('active', pane.id === `lmPane-${tab}`);
  });
  if (tab === 'learning') {
    updateInspectorCoreStats();
    renderLearnedMemoryCards();
  } else if (tab === 'vault') {
    updateInspectorCoreStats();
    const vInp = document.getElementById('lmVaultSearchInput');
    renderVaultSearchResults(vInp ? vInp.value : '');
  }
}

let latestHwProfile = null;

function renderCoachingModeUi() {
  const profile = getCoachingProfile();
  const row = document.getElementById('lmCoachingRow');
  if (row) {
    row.querySelectorAll('button[data-coach]').forEach((btn) => {
      btn.classList.toggle('primary', btn.dataset.coach === profile.mode);
    });
  }
  const tierEl = document.getElementById('lmInspLlmTier');
  if (tierEl) {
    tierEl.textContent = `${profile.label} · ${profile.maxBullets} bullets max`;
  }
  const ramEl = document.getElementById('lmInspRamBudget');
  if (ramEl) {
    const corpusStats = getPureTextCorpusStats();
    const corpusMb = corpusStats?.sizeKb ? (corpusStats.sizeKb / 1024) : 2.0;
    const alloc = getEnvelopeAllocation({ corpusMb, coreMb: 5.2 });
    ramEl.textContent = `${alloc.usedMb.toFixed(1)} MB offline store ready`;
  }
}

export async function setCoachingDepth(mode = 'coach') {
  haptic('select');
  const profile = setCoachingMode(mode);
  renderCoachingModeUi();
  const noteEl = document.getElementById('lmInspEngineNote');
  if (noteEl) {
    noteEl.textContent = `Coaching Depth set to ${profile.label}: ${profile.desc}. Applies instantly to Co-Pilot and Trip AI.`;
  }
  updateCopilotChrome();
}

export async function warmLeafMindIndex() {
  haptic('select');
  const btn = document.getElementById('lmWarmCorpusBtn');
  const noteEl = document.getElementById('lmInspEngineNote');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Warming Index...';
  }
  try {
    await Promise.all([
      initCopilotEngine('./ai/models'),
      warmPureTextCorpus('./ai/models')
    ]);
    const st = getPureTextCorpusStats();
    if (noteEl) {
      noteEl.textContent = st.ready
        ? `Offline Leaf index ready (${st.sectionCount} manual sections) with live Google AI verification when online.`
        : 'Offline Leaf diagnostic cards ready.';
    }
  } catch (e) {
    if (noteEl) noteEl.textContent = `Index warm skipped: ${e?.message || 'offline core ready'}.`;
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Warm Encyclopedia Index';
    }
    updateInspectorCoreStats();
    await refreshInspectorRuntime().catch(() => {});
    updateCopilotChrome();
  }
}

export async function refreshInspectorRuntime() {
  try {
    const siliconEl = document.getElementById('lmInspSilicon');
    const guardEl = document.getElementById('lmInspGuard');
    const vaultEl = document.getElementById('lmInspVaultUsage');

    const dp = getCapPlugin('DeviceProfiler');
    const vault = getCapPlugin('VaultStorage');

    let hw = {
      hardwareModel: dp ? 'Android ARM64' : 'WebView / PWA',
      ramGb: (typeof navigator !== 'undefined' && navigator.deviceMemory) || 4,
      socClass: 'web',
      freeDiskMb: 4096,
      isNative: Boolean(dp),
      isArm64: true
    };
    if (dp && typeof dp.getHardwareProfile === 'function') {
      try {
        const p = await dp.getHardwareProfile();
        if (p) hw = normalizeNativeHardwareProfile(p);
      } catch (e) {}
    }
    latestHwProfile = hw;

    renderCoachingModeUi();

    const tier = resolveHardwareTier(hw);
    if (siliconEl) {
      const modelTxt = hw.hardwareModel || (hw.isNative ? 'Android ARM64' : 'WebView / PWA');
      const availStr = Number.isFinite(hw.availRamGb) ? ` · ${hw.availRamGb.toFixed(1)} GB avail` : '';
      const perfCores = Number(hw.perfCoreCount || 0);
      const coreStr = perfCores > 0 ? ` · ${perfCores} perf cores` : '';
      siliconEl.textContent = `${modelTxt} · ${Number(hw.ramGb || 4).toFixed(1)} GB${availStr}${coreStr}`;
    }
    const corpusStats = getPureTextCorpusStats();
    if (guardEl) {
      const net = getOnlineBrainState();
      const netTxt = (webLookupEnabled && net.status === 'online')
        ? `Google AI Active (${net.latencyMs ?? '--'} ms)`
        : 'Offline Leaf Core Ready';
      guardEl.textContent = `${netTxt} · Master Prompts`;
    }

    const webCache = getLearnedCacheStats();
    const inspStats = getLeafMindInspectorStats(state.vehicleVin, state.latestSnap);
    const learnedMb = (inspStats?.learnedSummary?.learnedBytes || 0) / (1024 * 1024);
    const combinedWebMb = Math.round((webCache.mb + learnedMb) * 100) / 100;
    const corpusMb = corpusStats?.sizeKb ? (corpusStats.sizeKb / 1024) : 2.0;
    const envAlloc = getEnvelopeAllocation({ webCacheMb: combinedWebMb, coreMb: 5.2, corpusMb });
    if (vaultEl) {
      vaultEl.textContent = `${combinedWebMb.toFixed(2)} / ${webCache.maxMb.toFixed(0)} MB Learned · ${envAlloc.usedMb.toFixed(1)} / 512 MB`;
    }
    const replayEl = document.getElementById('lmInspReplay');
    if (replayEl) {
      try {
        const hs = getHallucinationEngineStats();
        replayEl.textContent = `${hs.nodeCount} quotes · ${hs.edgeCount} bridges · ${hs.replayCycles}x replay`;
      } catch (e) {}
    }
    const statsFn = vault && (vault.stats || vault.getStats);
    if (typeof statsFn === 'function' && vaultEl) {
      try {
        const vs = await statsFn.call(vault);
        if (vs) {
          const totalBytes = (vs.backlogBytes || 0) + (vs.reflectionsBytes || 0) + (vs.stateBytes || 0) + (vs.historyBytes || 0);
          const totalMb = Number.isFinite(vs.totalMb) ? vs.totalMb : (totalBytes / (1024 * 1024));
          vaultEl.textContent = `${combinedWebMb.toFixed(2)} / ${webCache.maxMb.toFixed(0)} MB Learned · ${(envAlloc.usedMb + totalMb).toFixed(1)} / 512 MB`;
        }
      } catch (e) {}
    }
  } catch (e) {
    logNote('Inspector refresh fallback: ' + (e?.message || 'safe mode'));
  }
}

export async function runInspectorSleepConsolidation() {
  haptic('select');
  const sleepEl = document.getElementById('lmInspSleep');
  const noteEl = document.getElementById('lmInspSleepNote');
  const replayEl = document.getElementById('lmInspReplay');
  const ledger = getVinLedgerSync(state.vehicleVin);
  const wArr = Array.isArray(ledger?.mlpWeights) && ledger.mlpWeights.length ? ledger.mlpWeights : new Array(14).fill(0);
  const samples = Array.isArray(ledger?.samples) ? ledger.samples : [];
  const res = runSleepConsolidation({
    anchorWeights: wArr,
    reservoir: samples,
    holdoutSet: samples.slice(0, Math.max(0, Math.floor(samples.length * 0.2)))
  });
  let replayRes = null;
  try {
    replayRes = runRepetitiveReplay(48, { persist: true });
    if (replayEl && replayRes) {
      replayEl.textContent = `${replayRes.nodeCount} quotes · ${replayRes.edgeCount} bridges · ${replayRes.replayCycles}x replay`;
    }
  } catch (e) {}
  if (sleepEl) {
    sleepEl.textContent = res.accepted
      ? `Committed · MAE ${res.newMae ?? '--'}`
      : `Held (${res.reason || 'needs more trips'})`;
  }
  const vault = getCapPlugin('VaultStorage');
  if (vault && typeof vault.scheduleSleepConsolidation === 'function') {
    vault.scheduleSleepConsolidation({ cadence: 'manual' }).catch(() => {});
  }
  if (noteEl) {
    const rTxt = replayRes ? ` · Replay connected ${replayRes.bridgesFormed} bridges (${replayRes.edgeCount} total)` : '';
    noteEl.textContent = `Holdout Gate evaluated ${samples.length} reservoir trips (${res.accepted ? 'weights updated' : 'baseline preserved'})${rTxt}.`;
  }
}

let activeVaultFilter = 'all';

function formatVaultCardItemHtml(card) {
  const factsHtml = (card.facts || []).slice(0, 3).map(f => `<li>${escHtml(f)}</li>`).join('');
  const srcsHtml = (card.sourceIds || []).map(s => `<span class="cp-ev-pill">${escHtml(s)}</span>`).join('');
  const tierCls = card.tier === 'user_learned'
    ? ' user-learned'
    : (card.tier === 'preloaded_learned' ? ' preloaded-learned' : '');
  const catCls = card.tier === 'user_learned'
    ? ' user'
    : (card.tier === 'preloaded_learned' ? ' preloaded' : '');
  return `<div class="lm-vault-item${tierCls}">
    <div class="lm-vault-hdr"><span class="lm-vault-title">${escHtml(card.title)}</span><span class="lm-vault-cat${catCls}">${escHtml(card.category)}</span></div>
    <div class="lm-vault-gist">${escHtml(card.gist)}</div>
    ${factsHtml ? `<ul class="lm-vault-facts">${factsHtml}</ul>` : ''}
    <div class="cp-ev-row">${srcsHtml}</div>
  </div>`;
}

function updateVaultFilterCounts(ls) {
  const bar = document.getElementById('lmVaultFilters');
  if (!bar || !ls) return;
  const labels = {
    all: `All (${ls.totalVaultCardsCount})`,
    user: `Learned (${ls.userLearnedCardsCount})`,
    preloaded: `Preloaded (${ls.preloadedCardsCount})`,
    core: `Core (${ls.coreCardsCount})`
  };
  bar.querySelectorAll('.lm-vfilter-btn').forEach((btn) => {
    const k = btn.dataset.vfilter || 'all';
    if (labels[k]) btn.textContent = labels[k];
    btn.classList.toggle('active', k === activeVaultFilter);
  });
}

function renderLearnedMemoryCards() {
  const listEl = document.getElementById('lmLearnedCardsList');
  const titleEl = document.getElementById('lmLearnedSectionTitle');
  if (!listEl) return;
  const userCards = getLearnedVaultCards({ includeUser: true, includePreloaded: false });
  if (titleEl) {
    titleEl.textContent = `Logged Learned Cards (${userCards.length})`;
  }
  if (!userCards.length) {
    listEl.innerHTML = `<div class="safe-note">No custom learned cards logged yet. Whenever Google AI answers an offline gap or corrects an answer, it saves here and inside the Knowledge Vault automatically.</div>`;
    return;
  }
  listEl.innerHTML = userCards.slice(0, 12).map(formatVaultCardItemHtml).join('');
}

export function setVaultFilter(filter = 'all') {
  haptic('tick');
  activeVaultFilter = ['all', 'user', 'preloaded', 'core'].includes(filter) ? filter : 'all';
  const stats = getLeafMindInspectorStats(state.vehicleVin, state.latestSnap);
  updateVaultFilterCounts(stats?.learnedSummary);
  const inp = document.getElementById('lmVaultSearchInput');
  renderVaultSearchResults(inp ? inp.value : '');
}

export function openLearnedInVault() {
  haptic('select');
  const stats = getLeafMindInspectorStats(state.vehicleVin, state.latestSnap);
  const hasUser = (stats?.learnedSummary?.userLearnedCardsCount || 0) > 0;
  activeVaultFilter = hasUser ? 'user' : 'preloaded';
  const inp = document.getElementById('lmVaultSearchInput');
  if (inp) inp.value = '';
  setInspectorTab('vault');
}

function updateInspectorCoreStats() {
  try {
    const snap = state.latestSnap;
    const stats = getLeafMindInspectorStats(state.vehicleVin, snap);
    const ls = stats.learnedSummary || {
      coreCardsCount: stats.engine.cardCount || 434,
      preloadedCardsCount: stats.gapStats?.preloadedFactsCount || 0,
      userLearnedCardsCount: stats.gapStats?.userFactsCount || 0,
      totalVaultCardsCount: (stats.engine.cardCount || 434) + (stats.gapStats?.preloadedFactsCount || 0) + (stats.gapStats?.userFactsCount || 0),
      maxUserLearnedCards: stats.gapStats?.maxUserFacts || 3000,
      selfCorrectionsCount: stats.gapStats?.selfCorrectionsCount || 0,
      pendingGaps: stats.gapStats?.pendingGaps || 0,
      resolvedGaps: stats.gapStats?.resolvedGaps || 0
    };
    const encEl = document.getElementById('lmInspEncoder');
    const corpusStats = stats.corpus || getPureTextCorpusStats();
    const corpusKb = Number.isFinite(corpusStats?.sizeKb) ? Math.round(corpusStats.sizeKb) : 0;
    const corpusTxt = corpusStats?.sectionCount
      ? ` · ${corpusStats.sectionCount} manual secs${corpusKb > 0 ? ` (${corpusKb} KB)` : ''}`
      : '';
    if (encEl) {
      const preTxt = ls.preloadedCardsCount > 0 ? ` + ${ls.preloadedCardsCount} preloaded` : '';
      const usrTxt = ls.userLearnedCardsCount > 0 ? ` + ${ls.userLearnedCardsCount} learned` : '';
      encEl.textContent = `${ls.coreCardsCount} core${preTxt}${usrTxt} cards${corpusTxt}`;
    }
    const vaultBtn = document.getElementById('lmInspVaultTabBtn');
    if (vaultBtn) {
      vaultBtn.textContent = `Vault (${ls.totalVaultCardsCount})`;
    }
    const vaultInp = document.getElementById('lmVaultSearchInput');
    if (vaultInp) {
      const secCount = corpusStats?.sectionCount || 3493;
      vaultInp.placeholder = `Search ${ls.totalVaultCardsCount} cards (${ls.coreCardsCount} core, ${ls.preloadedCardsCount} preloaded, ${ls.userLearnedCardsCount} learned) & ${secCount} manual secs...`;
    }
    const learnedCardsEl = document.getElementById('lmInspLearnedCards');
    if (learnedCardsEl) {
      learnedCardsEl.textContent = `${ls.userLearnedCardsCount.toLocaleString()} / ${ls.maxUserLearnedCards.toLocaleString()} user · ${ls.preloadedCardsCount} preloaded`;
    }
    const learnedGapsEl = document.getElementById('lmInspLearnedGaps');
    if (learnedGapsEl) {
      learnedGapsEl.textContent = `${ls.selfCorrectionsCount} Google fixes · ${ls.resolvedGaps} resolved · ${ls.pendingGaps} pending`;
    }
    updateVaultFilterCounts(ls);
    const mlpEl = document.getElementById('lmInspMlp');
    if (mlpEl) {
      const maeTxt = stats.mlpStats.rollingMaePct !== null ? `${stats.mlpStats.rollingMaePct}% err` : '±35% clamp';
      mlpEl.textContent = `${stats.mlpStats.tripsTrained || 0} trips · ${maeTxt}`;
    }
    const slopeEl = document.getElementById('lmInspSlope');
    if (slopeEl) {
      slopeEl.textContent = stats.sohSlope.lossPctPerYr !== null
        ? `-${stats.sohSlope.lossPctPerYr}%/yr (vs -${stats.sohSlope.fleetBaselinePctPerYr}% Geotab)`
        : `Awaiting history (base -${stats.sohSlope.fleetBaselinePctPerYr}%/yr)`;
    }
    const cellsEl = document.getElementById('lmInspCells');
    if (cellsEl) {
      if (stats.persistentWeakCells.length > 0) {
        const p0 = stats.persistentWeakCells[0];
        cellsEl.textContent = `Cell #${p0.cell} (${p0.sessionsFlagged}x >2.8σ)`;
      } else if (stats.currentOutliers.length > 0) {
        cellsEl.textContent = `Cell #${stats.currentOutliers[0].cell} (${stats.currentOutliers[0].zScore}σ)`;
      } else {
        cellsEl.textContent = '0 recurring >2.8σ outliers';
      }
    }
    const r0El = document.getElementById('lmInspR0');
    if (r0El) {
      r0El.textContent = snap?.system1?.ecm?.r0Mohm ? `${Math.round(snap.system1.ecm.r0Mohm)} mΩ` : '-- mΩ';
    }
    const dqEl = document.getElementById('lmInspDqDv');
    if (dqEl) {
      dqEl.textContent = snap?.system1?.electrochem?.peakMv
        ? `Peak ${snap.system1.electrochem.peakMv} mV · ${snap.system1.electrochem.kneeRisk || 'Normal'}`
        : 'Awaiting charge/drive curve';
    }
    const shEl = document.getElementById('lmInspShadow');
    if (shEl) {
      const band = snap?.system1?.conformal?.arrivalSocBand;
      shEl.textContent = band ? `90% Band ${band[0]}–${band[1]}% · Shadow active` : '90% Conformal interval active';
    }
  } catch (e) {}
}

export async function openLeafMindInspector(initialQuery = '') {
  haptic('select');
  const q = String(initialQuery || '');
  const searchInp = document.getElementById('lmVaultSearchInput');
  if (searchInp) searchInp.value = q;
  if (q) activeVaultFilter = 'all';

  // Open immediately without blocking the UI thread for 2s before rendering
  updateInspectorCoreStats();
  try { renderLearnedMemoryCards(); } catch (e) {}
  try { renderVaultSearchResults(q); } catch (e) {}
  setInspectorTab(q ? 'vault' : 'engine');
  openOverlayModal('leafMindInspectorModal');
  refreshInspectorRuntime().catch(() => {});

  if (!isCopilotVectorReady()) {
    ensureCopilotReadyNonBlocking(2000).then(() => {
      updateCopilotChrome();
      updateInspectorCoreStats();
      try { renderLearnedMemoryCards(); } catch (e) {}
      try { renderVaultSearchResults(searchInp ? searchInp.value : q); } catch (e) {}
    }).catch(() => {});
  }
}

export function closeLeafMindInspector(e) {
  closeOverlayModal('leafMindInspectorModal', e);
}

export function renderVaultSearchResults(rawQuery = '') {
  const listEl = document.getElementById('lmVaultResults');
  if (!listEl) return;
  const results = searchKnowledgeVault(rawQuery, 18, { filter: activeVaultFilter });
  if (!results.length) {
    const emptyMsg = activeVaultFilter === 'user'
      ? 'No user-learned cards logged yet. Ask LeafMind an offline gap question while online to learn & save it here.'
      : 'No matching Knowledge Vault cards found.';
    listEl.innerHTML = `<div class="safe-note">${escHtml(emptyMsg)}</div>`;
    return;
  }
  listEl.innerHTML = results.map(({ card }) => formatVaultCardItemHtml(card)).join('');
}

let kbViewportBound = false;
function bindKeyboardInsetSync() {
  if (kbViewportBound || typeof window === 'undefined') return;
  kbViewportBound = true;
  const vv = window.visualViewport;
  const sync = () => {
    if (!vv) return;
    const isNative = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    if (!isNative) {
      const kbPx = Math.max(0, Math.round(window.innerHeight - vv.height - (vv.offsetTop || 0)));
      document.documentElement.style.setProperty('--kb', `${kbPx}px`);
    }
    if (document.body.classList.contains('copilot-open')) {
      window.scrollTo(0, 0);
      const thread = document.getElementById('cpThread');
      if (thread) thread.scrollTop = thread.scrollHeight;
    }
  };
  if (vv) {
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
  }
  const cpInp = document.getElementById('cpInput');
  if (cpInp) {
    cpInp.addEventListener('focus', () => setTimeout(sync, 180));
    cpInp.addEventListener('blur', () => setTimeout(() => {
      const isNative = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
      if (!isNative) document.documentElement.style.setProperty('--kb', '0px');
    }, 120));
  }
}

export function openCopilotModal() {
  haptic('select');
  bindKeyboardInsetSync();
  document.body.classList.add('copilot-open');
  Promise.all([
    initCopilotEngine('./ai/models'),
    warmPureTextCorpus('./ai/models')
  ]).then(() => updateCopilotChrome()).catch(() => {});
  updateCopilotChrome();
  const thread = document.getElementById('cpThread');
  if (thread && !thread.children.length) {
    const welcomeTxt = 'Ask anything about your Nissan Leaf — live battery health, range, warning codes, or everyday care. Answers load offline right away and are fact-checked with Google AI when online.';
    thread.innerHTML = `<div class="cp-msg bot"><div class="cp-headline">LeafMind Co-Pilot Ready</div><div>${escHtml(welcomeTxt)}</div></div>`;
  }
  openOverlayModal('copilotModal');
}

export function closeCopilotModal(e) {
  if (copilotRec && copilotListening) {
    try { copilotRec.stop(); } catch (err) {}
  }
  document.body.classList.remove('copilot-open');
  closeOverlayModal('copilotModal', e);
}

let copilotHandsFree = false;

function cleanTextForSpeech(raw = '') {
  return String(raw || '')
    .replace(/Wh\/mi/gi, 'watt hours per mile')
    .replace(/\bmV\b/g, 'millivolts')
    .replace(/\bmΩ\b/g, 'milliohms')
    .replace(/°F/g, ' degrees')
    .replace(/\bSOH\b/g, 'battery health')
    .replace(/\bSOC\b/g, 'charge level')
    .replace(/\bkWh\b/gi, 'kilowatt hours')
    .replace(/\bkW\b/gi, 'kilowatts')
    .replace(/\b12V\b/g, '12 volt')
    .replace(/→|->/g, ' gives ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickBestNeuralVoice() {
  try {
    if (typeof speechSynthesis === 'undefined') return null;
    const voices = speechSynthesis.getVoices() || [];
    return (
      voices.find(v => /en[-_]US/i.test(v.lang) && /network|neural|natural|tpf|iol|sfg/i.test(v.name)) ||
      voices.find(v => /en[-_]US/i.test(v.lang) && /google/i.test(v.name)) ||
      voices.find(v => /en/i.test(v.lang)) ||
      null
    );
  } catch (e) {
    return null;
  }
}

function stopCopilotAudio() {
  const nativePlugin = getNativePlugin();
  if (nativePlugin && typeof nativePlugin.stopSpeak === 'function') {
    nativePlugin.stopSpeak().catch(() => {});
  }
  if (typeof speechSynthesis !== 'undefined') {
    try { speechSynthesis.cancel(); } catch (e) {}
  }
}

export function toggleCopilotSpeak() {
  copilotSpeakEnabled = !copilotSpeakEnabled;
  haptic('tick');
  const btn = document.getElementById('cpSpeakBtn');
  if (btn) {
    btn.classList.toggle('on', copilotSpeakEnabled);
  }
  if (!copilotSpeakEnabled) {
    copilotHandsFree = false;
    stopCopilotAudio();
  }
}

export async function toggleCopilotVoiceInput(autoContinue = false) {
  const micBtn = document.getElementById('cpMicBtn');
  const nativePlugin = getNativePlugin();

  if (!autoContinue) {
    if (copilotListening || copilotHandsFree) {
      copilotHandsFree = false;
      copilotListening = false;
      stopCopilotAudio();
      if (copilotRec) { try { copilotRec.stop(); } catch (e) {} }
      if (micBtn) micBtn.classList.remove('listening');
      return;
    }
    copilotHandsFree = true;
    if (!copilotSpeakEnabled) {
      copilotSpeakEnabled = true;
      const spkBtn = document.getElementById('cpSpeakBtn');
      if (spkBtn) { spkBtn.classList.add('on'); }
    }
  }

  stopCopilotAudio();

  if (nativePlugin && typeof nativePlugin.startVoiceRecognition === 'function') {
    if (copilotListening) return;
    haptic('select');
    copilotListening = true;
    if (micBtn) micBtn.classList.add('listening');
    try {
      const res = await nativePlugin.startVoiceRecognition({ lang: 'en-US', silenceLengthMs: 2200 });
      copilotListening = false;
      if (micBtn) micBtn.classList.remove('listening');
      if (res && res.transcript) {
        const inp = document.getElementById('cpInput');
        if (inp) inp.value = '';
        await sendCopilotPrompt(res.transcript);
      } else {
        copilotHandsFree = false;
      }
    } catch (e) {
      copilotListening = false;
      copilotHandsFree = false;
      if (micBtn) micBtn.classList.remove('listening');
      haptic('warn');
      logNote('Voice recognition unavailable on this device — type your question below.');
    }
    return;
  }

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    copilotHandsFree = false;
    haptic('warn');
    logNote('Voice recognition is unavailable on this browser — type your question below.');
    return;
  }
  haptic('select');
  copilotRec = new SR();
  copilotRec.lang = 'en-US';
  copilotRec.interimResults = false;
  copilotRec.maxAlternatives = 1;
  copilotRec.onstart = () => {
    copilotListening = true;
    if (micBtn) micBtn.classList.add('listening');
  };
  copilotRec.onresult = (ev) => {
    const transcript = ev.results?.[0]?.[0]?.transcript || '';
    if (transcript) {
      const inp = document.getElementById('cpInput');
      if (inp) inp.value = transcript;
      sendCopilotPrompt(transcript);
    }
  };
  copilotRec.onerror = () => {
    copilotListening = false;
    copilotHandsFree = false;
    if (micBtn) micBtn.classList.remove('listening');
    haptic('warn');
  };
  copilotRec.onend = () => {
    copilotListening = false;
    if (micBtn) micBtn.classList.remove('listening');
  };
  try { copilotRec.start(); } catch (e) { copilotHandsFree = false; haptic('warn'); }
}

export function runCopilotAction(cmd) {
  haptic('select');
  if (typeof cmd === 'string' && cmd.startsWith('ask:')) {
    sendCopilotPrompt(cmd.slice(4));
    return;
  }
  closeCopilotModal();
  if (cmd === 'tab:trip') switchTab('trip');
  else if (cmd === 'tab:power') switchTab('power');
  else if (cmd === 'tab:cells') switchTab('cells');
  else if (cmd === 'tab:tools') switchTab('tools');
  else if (cmd === 'act:smart_eff') activateSmartEffMode();
  else if (cmd === 'act:pdf') downloadBuyerPdf();
  else if (cmd === 'act:connect' && typeof window.openConnectHub === 'function') window.openConnectHub();
  else if (cmd === 'act:scan_dtcs') { switchTab('tools'); scanDtcs(); }
}

let activeCopilotGenId = 0;
let copilotGenerating = false;
let copilotStreamTimer = null;
let copilotActiveBubble = null;
let copilotLastPartialText = '';

function clearCopilotStreamTimer() {
  if (copilotStreamTimer) {
    clearInterval(copilotStreamTimer);
    copilotStreamTimer = null;
  }
}

function setCopilotGeneratingUi(active) {
  copilotGenerating = Boolean(active);
  const askBtn = document.getElementById('cpAskBtn');
  const stopBtn = document.getElementById('cpStopBtn');
  const thread = document.getElementById('cpThread');
  if (askBtn) {
    askBtn.style.display = active ? 'none' : 'inline-flex';
    askBtn.disabled = active;
  }
  if (stopBtn) {
    stopBtn.style.display = active ? 'inline-flex' : 'none';
  }
  if (thread) {
    thread.setAttribute('aria-busy', active ? 'true' : 'false');
  }
}

function isThreadNearBottom(thread) {
  if (!thread) return true;
  return (thread.scrollHeight - thread.scrollTop - thread.clientHeight) < 72;
}

let copilotLastQuery = '';

export async function stopCopilotGeneration() {
  if (!copilotGenerating) return;
  haptic('select');
  activeCopilotGenId += 1;
  clearCopilotStreamTimer();
  stopCopilotAudio();
  setCopilotGeneratingUi(false);

  const bDiv = copilotActiveBubble;
  const partial = String(copilotLastPartialText || '').trim();
  const stoppedQuery = copilotLastQuery;
  copilotActiveBubble = null;
  copilotLastPartialText = '';

  if (bDiv) {
    if (partial) {
      const lines = partial.split(/\n+/).map(l => l.trim()).filter(Boolean);
      const head = lines[0] || partial;
      const restBullets = lines.slice(1).map(l => l.replace(/^[-*•]\s*/, '')).filter(Boolean);
      const partialAns = {
        headline: head,
        bullets: restBullets,
        stoppedPartial: true,
        wasTruncated: true,
        tool: 'Stopped · Partial Response'
      };
      const bid = stoppedQuery ? registerCopilotBubble(stoppedQuery, partialAns, bDiv, false) : null;
      bDiv.innerHTML = renderLeafMindBotInnerHtml(partialAns, bid);
    } else if (stoppedQuery) {
      const stoppedAns = {
        headline: 'Generation stopped before finishing.',
        bullets: [],
        stoppedPartial: true,
        wasTruncated: true
      };
      const bid = registerCopilotBubble(stoppedQuery, stoppedAns, bDiv, false);
      bDiv.innerHTML = renderLeafMindBotInnerHtml(stoppedAns, bid);
    } else {
      bDiv.innerHTML = `<div class="cp-headline">Generation stopped.</div><div class="cp-meta-strip">Cancelled by user</div>`;
    }
  }
}

export async function sendCopilotPrompt(presetText = null) {
  const inp = document.getElementById('cpInput');
  const q = (presetText !== null ? String(presetText) : (inp ? inp.value : '')).trim();
  if (!q) return;
  if (inp && presetText === null) inp.value = '';
  haptic('light');

  if (copilotGenerating) {
    await stopCopilotGeneration();
  }

  const genId = ++activeCopilotGenId;
  const startedAt = Date.now();
  const profile = getCoachingProfile();
  const reasoningLabel = profile.label || 'Companion Coach';
  const modelLabel = 'LeafMind';
  let streamPhase = 'thinking';
  copilotLastPartialText = '';
  copilotLastQuery = q;

  const thread = document.getElementById('cpThread');
  let bDiv = null;
  if (thread) {
    const uDiv = document.createElement('div');
    uDiv.className = 'cp-msg user';
    uDiv.textContent = q;
    thread.appendChild(uDiv);

    bDiv = document.createElement('div');
    bDiv.className = 'cp-msg bot';
    bDiv.innerHTML = renderStreamingBubbleHtml({
      phase: 'thinking',
      elapsedSec: 0,
      reasoningLabel,
      modelLabel
    });
    thread.appendChild(bDiv);
    thread.scrollTop = thread.scrollHeight;
  }

  copilotActiveBubble = bDiv;
  setCopilotGeneratingUi(true);
  clearCopilotStreamTimer();
  copilotStreamTimer = setInterval(() => {
    if (genId !== activeCopilotGenId || !bDiv) {
      clearCopilotStreamTimer();
      return;
    }
    const elapsedEl = bDiv.querySelector('.cp-stream-elapsed');
    if (elapsedEl) {
      elapsedEl.textContent = `${Math.max(0, (Date.now() - startedAt) / 1000).toFixed(1)}s`;
    }
  }, 200);

  if (!isCopilotVectorReady()) {
    await ensureCopilotReadyNonBlocking(1200);
    if (genId !== activeCopilotGenId) return;
    updateCopilotChrome();
  }

  let ans = null;
  try {
    const hasInternet = typeof navigator === 'undefined' || navigator.onLine !== false;
    ans = await askLeafMindSmart(q, await getCopilotContextFor(q), {
      allowOnline: webLookupEnabled && hasInternet,
      coachingMode: profile.mode,
      hwProfile: latestHwProfile,
      onToken: ({ phase, text }) => {
        if (genId !== activeCopilotGenId || !thread || !bDiv) return;
        const shouldFollow = isThreadNearBottom(thread);
        const elapsedSec = Math.max(0, (Date.now() - startedAt) / 1000);
        if (phase === 'thinking') {
          if (streamPhase !== 'thinking') {
            streamPhase = 'thinking';
            bDiv.innerHTML = renderStreamingBubbleHtml({
              phase: 'thinking',
              elapsedSec,
              reasoningLabel,
              modelLabel
            });
          }
          if (shouldFollow) thread.scrollTop = thread.scrollHeight;
          return;
        }
        if (text) {
          streamPhase = 'answering';
          copilotLastPartialText = text;
          bDiv.innerHTML = renderStreamingBubbleHtml({
            phase: 'answering',
            text,
            elapsedSec,
            reasoningLabel,
            modelLabel
          });
          if (shouldFollow) thread.scrollTop = thread.scrollHeight;
        }
      }
    });
  } finally {
    if (genId === activeCopilotGenId) {
      clearCopilotStreamTimer();
      setCopilotGeneratingUi(false);
      copilotActiveBubble = null;
      copilotLastPartialText = '';
    }
  }

  if (genId !== activeCopilotGenId || !ans) return;

  if (thread && bDiv) {
    const shouldFollow = isThreadNearBottom(thread);
    const bid = registerCopilotBubble(q, ans, bDiv, false);
    bDiv.innerHTML = renderLeafMindBotInnerHtml(ans, bid);
    if (shouldFollow) {
      const uPrev = bDiv.previousElementSibling;
      thread.scrollTo({ top: Math.max(0, (uPrev ? uPrev.offsetTop : bDiv.offsetTop) - thread.offsetTop - 6), behavior: 'smooth' });
    }
    if (ans.verifyPromise && typeof ans.verifyPromise.then === 'function') {
      ans.verifyPromise.then((res) => {
        if (!bDiv || !bDiv.isConnected || !res?.answer) return;
        registerCopilotBubble(q, res.answer, bDiv, false, bid);
        bDiv.innerHTML = renderLeafMindBotInnerHtml(res.answer, bid);
        updateCopilotChrome();
        updateInspectorCoreStats();
        if (res?.corrected) {
          renderLearnedMemoryCards();
          const vInp = document.getElementById('lmVaultSearchInput');
          renderVaultSearchResults(vInp ? vInp.value : '');
        }
      }).catch(() => {});
    }
  }
  updateCopilotChrome();

  if (copilotSpeakEnabled) {
    const firstBullet = (ans.bullets && ans.bullets[0]) || '';
    const spoken = cleanTextForSpeech(`${ans.headline} ${firstBullet}`);
    const resumeHandsFree = () => {
      if (copilotHandsFree && document.body.classList.contains('copilot-open')) {
        setTimeout(() => toggleCopilotVoiceInput(true), 450);
      }
    };
    const nativePlugin = getNativePlugin();
    if (nativePlugin && typeof nativePlugin.speakText === 'function') {
      nativePlugin.speakText({ text: spoken }).then(resumeHandsFree).catch(resumeHandsFree);
    } else if (typeof speechSynthesis !== 'undefined') {
      try {
        speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(spoken);
        const neuralVoice = pickBestNeuralVoice();
        if (neuralVoice) utter.voice = neuralVoice;
        utter.rate = 1.02;
        utter.pitch = 1.0;
        utter.onend = resumeHandsFree;
        utter.onerror = resumeHandsFree;
        speechSynthesis.speak(utter);
      } catch (e) {
        resumeHandsFree();
      }
    }
  }
}

// --- Android Back / Popstate Stack Handling ---
window.addEventListener('popstate', () => {
  const vcStageEl = document.getElementById('vcStage');
  if (vcStageEl && vcStageEl.classList.contains('is-depth-open')) {
    closeVcDepthPopover(true);
    return;
  }
  const pickerEl = document.getElementById('facePickerOverlay');
  if (pickerEl && pickerEl.classList.contains('open')) {
    closeFacePicker(true);
    return;
  }
  const modalClosers = {
    leafMindInspectorModal: closeLeafMindInspector,
    copilotModal: closeCopilotModal,
    pinModal: closePinModal,
    widgetModal: closeWidgetModal,
    autoConnectModal: closeAutoConnectModal,
    learnModal: closeLearn,
    controlsModal: closeControlsModal
  };
  for (const id of ['leafMindInspectorModal', 'copilotModal', ...MODAL_IDS]) {
    const el = document.getElementById(id);
    if (el && (el.classList.contains('open') || el.style.display === 'flex')) {
      modalClosers[id]?.(true);
      return;
    }
  }
  if (state.activeTab && state.activeTab !== 'overview') {
    switchTab('overview', true);
  }
});

window.addEventListener('leafpulse:trimMemory', () => {
  const guardEl = document.getElementById('lmInspGuard');
  if (guardEl) guardEl.textContent = 'Trimmed · Multi-MB offline cache lightened';
});

// --- Startup ---
const runStartup = () => {
  bindSheetDrag('controlsModal', closeControlsModal);
  bindSheetDrag('learnModal', closeLearn);
  bindSheetDrag('autoConnectModal', closeAutoConnectModal);
  bindSheetDrag('widgetModal', closeWidgetModal);
  bindSheetDrag('pinModal', closePinModal);
  bindSheetDrag('copilotModal', closeCopilotModal);
  bindSheetDrag('leafMindInspectorModal', closeLeafMindInspector);

  const faceTriggerEls = [
    document.getElementById('facePillBar'),
    document.getElementById('carVisualWrap'),
    document.getElementById('tripSideStage'),
    document.querySelector('.xray-canvas')
  ].filter(Boolean);
  for (const el of faceTriggerEls) {
    let holdTimer = null, sx = 0, sy = 0;
    el.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1 || e.target?.closest?.('.xray-callout')) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => { holdTimer = null; openFacePicker(); }, 350);
    }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      if (holdTimer && Math.hypot(e.touches[0].clientX - sx, e.touches[0].clientY - sy) > 10) {
        clearTimeout(holdTimer); holdTimer = null;
      }
    }, { passive: true });
    const cancelHold = () => { clearTimeout(holdTimer); holdTimer = null; };
    el.addEventListener('touchend', cancelHold, { passive: true });
    el.addEventListener('touchcancel', cancelHold, { passive: true });
    el.addEventListener('contextmenu', (e) => {
      if (e.target?.closest?.('.xray-callout')) return;
      e.preventDefault();
      openFacePicker();
    });
  }

  attachStageCanvas(stageFx, document.getElementById('studioFxCanvas'));
  ensureNativeSensorFusion();
  subscribeOnlineState(renderOnlineBrainStatus);
  initOnlineAutoConnect();
  setTimeout(() => {
    Promise.all([
      initCopilotEngine('./ai/models'),
      warmPureTextCorpus('./ai/models'),
      loadVinLedger(state.vehicleVin || 'DEFAULT_LEAF')
    ]).then(() => {
      updateCopilotChrome();
      updateInspectorCoreStats();
    }).catch(() => {});
  }, 80);

  syncControls();
  const savedFace = storageGet('lp_cockpit_face');
  if (savedFace && FACES.includes(savedFace)) {
    motionState.activeFace = savedFace;
    motionState.parkedFace = savedFace;
  }
  const savedAuto = storageGet('lp_auto_morph');
  if (savedAuto !== null) motionState.autoDriveMorph = savedAuto !== '0';
  applyCockpitFaceDom(motionState.activeFace);
  bindFaceCarouselScroll();
  bindHeroStageFaceSwipe();
  bindVcSpatialStage();
  bindVcVerticalSliders();
  window.addEventListener('resize', () => updateFacePillGlider(motionState.activeFace));
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => updateFacePillGlider(motionState.activeFace)).catch(() => {});
  }
  renderAdapterInfo();
  renderAbrpStatus();
  renderServicePanel();
  renderTpmsUI();
  renderServiceProStudioUI();
  renderVcStudioUI();
  if (!restoreLastSession()) {
    renderEmptyWidgets();
    renderVehiclePowerUI(computeVehiclePowerState(0, false, true));
    renderLiveSagGraph();
  }
  renderTripIntelUI();
  renderTripCopilotChips();
  if (typeof window.__lpFlushPendingCalls === 'function') {
    window.__lpFlushPendingCalls();
  }
  updateDockPill(state.activeTab || 'overview');
  requestAnimationFrame(() => {
    updateFacePillGlider(motionState.activeFace);
    setTimeout(dismissLaunchVeil, 280);
  });
  if (state.bleMode === 'auto') setTimeout(() => autoConnectOnLoad(), 220);
};
if (document.readyState === 'complete') {
  runStartup();
} else {
  window.addEventListener('load', runStartup, { once: true });
}

const isNativeCap = Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
if ('serviceWorker' in navigator && !isNativeCap) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
