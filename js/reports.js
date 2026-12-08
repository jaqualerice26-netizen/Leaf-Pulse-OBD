// LeafPulse v7.1 — Buyer Verdict Engine, Vector PDF Generator, & CSV/GPS Exports

import {
  APP_VERSION,
  state,
  uiHooks,
  haptic,
  fmtHx,
  fmtSoh,
  getCurrentModelSpec
} from './state.js';

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// --- Buyer Report Insight + Pure-JS Vector PDF Maker ---
export function getVerdict(d) {
  if (!d) {
    return {
      title: 'AWAITING LIVE CAN TELEMETRY',
      color: 'var(--gold)',
      desc: 'Connect your scanner with the Leaf ON to score SOH, Hx, cell balance, 12V health, and fault codes. Last live session stays cached offline for PDF export.'
    };
  }
  if (d.mismatchReason) {
    return {
      title: 'MODEL MISMATCH — FIX PROFILE FIRST',
      color: 'var(--red)',
      desc: `${d.mismatchReason} Tap Auto-Fix to generate an accurate Buyer's Report.`
    };
  }
  if (d.ze1HoldAmbiguous || d.soh === null) {
    return {
      title: 'AWAITING 2161 SOH / PACK CONFIRMATION',
      color: 'var(--amber)',
      desc: `Measured ${d.ah} Ah with ${d.spread} mV spread. Confirm 40 vs 62 kWh or let group 2161 SOH complete before scoring SOH.`
    };
  }
  const dtcVerifiedClean = state.dtcScanState.scanned && state.dtcScanState.respondedEcus.length > 0 && state.activeDtcs.length === 0;
  const dtcFailed = state.dtcScanState.scanned && state.dtcScanState.respondedEcus.length === 0;
  if (d.soh >= 75 && d.spread <= 35 && state.activeDtcs.length === 0) {
    if (dtcVerifiedClean) {
      return {
        title: 'STRONG BUY',
        color: 'var(--green)',
        desc: `Healthy ${fmtSoh(d.soh, d.sohSource)} SOH pack with balanced cells (${d.spread} mV spread) and verified 0 fault codes.`
      };
    }
    return {
      title: dtcFailed ? 'PACK HEALTHY — FAULT SCAN FAILED' : 'STRONG PACK — RUN ECU SCAN',
      color: 'var(--amber)',
      desc: `Healthy ${fmtSoh(d.soh, d.sohSource)} SOH pack with balanced cells (${d.spread} mV spread). Run a successful Multi-ECU DTC scan before final purchase.`
    };
  }
  if (d.soh >= 50 && d.spread <= 60) {
    return {
      title: 'NEGOTIATE PRICE',
      color: 'var(--amber)',
      desc: `Moderate wear (${fmtSoh(d.soh, d.sohSource)} SOH, ${d.healthCapKwh ?? '--'} kWh max) with ${d.spread} mV spread. Price for ~${d.fullSelectedMiles ?? '--'} mi full range.`
    };
  }
  return {
    title: 'DEGRADED PACK — SHORT COMMUTE / SWAP',
    color: 'var(--red)',
    desc: `Pack is degraded (${fmtSoh(d.soh, d.sohSource)} SOH, ${d.healthCapKwh ?? '--'} kWh max, Hx ${fmtHx(d.hx)}), though cells are ${d.isBalanced ? 'well balanced' : 'showing spread'}. Best for short local trips (~${d.fullSelectedMiles ?? '--'} mi full) or pack swap.`
  };
}

export function pdfEscape(str) {
  return String(str || '')
    .replace(/[^\x20-\x7E]/g, '-')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export function wrapPdfLines(text, maxChars = 76) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    if (!line) line = w;
    else if ((line + ' ' + w).length <= maxChars) line += ' ' + w;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  return lines;
}

export function buildStyledPdfBytes(report) {
  const ops = [];
  const textAt = (font, size, x, y, txt, rgb = '0.1 0.14 0.18') => {
    ops.push(`${rgb} rg BT /${font} ${size} Tf ${x} ${y} Td (${pdfEscape(txt)}) Tj ET`);
  };

  ops.push('0.03 0.06 0.10 rg 0 712 612 80 re f');
  ops.push('0.14 0.82 1.00 rg 0 708 612 4 re f');
  textAt('F2', 20, 42, 754, 'LeafPulse Pre-Purchase Battery Inspection', '1 1 1');
  textAt('F1', 9.5, 42, 732, `Generated: ${new Date().toLocaleString()}  |  Pack: ${report.packLabel}${report.vin ? '  |  VIN: ' + report.vin : ''}`, '0.68 0.82 0.92');

  ops.push('0.94 0.96 0.98 rg 40 606 532 82 re f');
  ops.push('0.80 0.85 0.90 RG 0.8 w 40 606 532 82 re S');
  textAt('F2', 12.5, 54, 666, `INSPECTION VERDICT: ${report.verdictTitle}`, '0.06 0.12 0.22');
  let vy = 648;
  for (const wl of wrapPdfLines(report.verdictDesc, 84).slice(0, 3)) {
    textAt('F1', 9.8, 54, vy, wl, '0.20 0.26 0.34');
    vy -= 14;
  }

  textAt('F2', 12, 42, 578, 'CAN / LBC High-Voltage Pack Telemetry', '0.05 0.10 0.18');
  let ty = 548;
  const rowH = 26;
  for (const row of report.rows) {
    ops.push(`0.84 0.88 0.92 RG 0.6 w 40 ${ty} 532 ${rowH} re S`);
    ops.push(`0.84 0.88 0.92 RG 0.6 w 306 ${ty} m 306 ${ty + rowH} l S`);
    textAt('F2', 9, 48, ty + 9, row[0], '0.32 0.40 0.48');
    textAt('F1', 9.5, 162, ty + 9, row[1], '0.05 0.08 0.12');
    textAt('F2', 9, 314, ty + 9, row[2], '0.32 0.40 0.48');
    textAt('F1', 9.5, 428, ty + 9, row[3], '0.05 0.08 0.12');
    ty -= rowH;
  }

  // With 8 rows x 26 pt from y = 548, ty lands at 340 -> fy starts at 316, leaving ~250 pt above footer at y = 50.
  let fy = ty - 24;
  textAt('F2', 12, 42, fy, 'Multi-ECU Diagnostic Trouble Codes (DTC)', '0.05 0.10 0.18');
  fy -= 18;
  for (const dl of wrapPdfLines(report.dtcSummary, 84)) {
    if (fy < 68) break;
    textAt('F1', 9.8, 42, fy, dl, '0.18 0.24 0.30');
    fy -= 14;
  }

  ops.push('0.85 0.89 0.93 RG 0.5 w 40 50 m 572 50 l S');
  textAt('F1', 8.5, 42, 34, `Generated directly from Nissan Leaf CAN/LBC telemetry via LeafPulse ${APP_VERSION}.`, '0.45 0.52 0.60');

  const streamContent = ops.join('\n');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n'
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

export function buildBuyerPdfRows(d) {
  const fPsi = (p) => (p !== null && p !== undefined && p >= 15) ? Math.round(p) : '--';
  const tpmsStr = `${fPsi(state.tpmsPsi.fl)}/${fPsi(state.tpmsPsi.fr)}/${fPsi(state.tpmsPsi.rl)}/${fPsi(state.tpmsPsi.rr)} PSI`;
  const vs = state.vehicleStats;
  const sagStr = vs.peakSpread > 0
    ? `${vs.peakSpread} mV @ ${vs.peakSpreadAmps}A (#${vs.peakWeakIdx})`
    : '-- (<15A load)';
  const odoStr = vs.odo !== null ? vs.odo.toLocaleString() : '--';
  const chgCountStr = (vs.qc !== null || vs.l1l2 !== null)
    ? `${vs.qc ?? '--'} QC / ${vs.l1l2 ?? '--'} L1-L2`
    : '--';

  if (d) {
    return [
      ['Battery Health (SOH)', `${fmtSoh(d.soh, d.sohSource)} (${d.ah} Ah)`, 'True Charge (SOC)', `${d.soc.toFixed(1)}% (${d.remainKwh !== null ? d.remainKwh + ' kWh' : '--'})`],
      ['Conductance (Hx)', fmtHx(d.hx), 'Energy GIDs', `${d.gids !== null ? d.gids : '--'} (Cap ${d.healthCapKwh !== null ? d.healthCapKwh + ' kWh' : '--'})`],
      ['HV Pack Voltage', `${d.volts} V (Avg ${d.vAvg} mV)`, 'Live Current', `${d.amps} A (${d.kw} kW)`],
      ['ECO / Drive Range', `${d.milesEcoModel ?? '--'} / ${d.milesDrvModel ?? '--'} mi`, 'Full-Charge Est.', `~${d.fullSelectedMiles ?? '--'} mi (${d.activeEff.toFixed(2)} mi/kWh)`],
      ['96-Cell Spread', `${d.spread} mV (${d.isBalanced ? 'Balanced' : 'Spread'})`, 'Low / High Cell', `#${d.weakIdx} ${d.vMin} / ${d.vMax} mV`],
      ['Pack Temp / Shunts', `${d.avgF !== null ? d.avgF : '--'} F (${state.shuntCells.size} active)`, '12V Aux Battery', state.volt12V !== null ? `${state.volt12V.toFixed(1)} V` : 'N/A'],
      ['TPMS (FL/FR/RL/RR)', tpmsStr, 'Peak Load Sag', sagStr],
      ['Odometer (0x5C5)', odoStr, 'QC / L1-L2 Count', chgCountStr]
    ];
  }
  return [
    ['Selected Profile', getCurrentModelSpec().label, '12V Aux Battery', state.volt12V !== null ? `${state.volt12V.toFixed(1)} V` : 'N/A'],
    ['TPMS (FL/FR/RL/RR)', tpmsStr, 'Peak Load Sag', sagStr],
    ['Odometer (0x5C5)', odoStr, 'QC / L1-L2 Count', chgCountStr]
  ];
}

export function downloadBuyerPdf() {
  haptic(22);
  const d = state.latestSnap;
  const v = getVerdict(d);
  let dtcSummary;
  if (!state.dtcScanState.scanned) {
    dtcSummary = 'Multi-ECU DTC scan has not been run yet.';
  } else if (state.dtcScanState.respondedEcus.length === 0) {
    dtcSummary = 'Multi-ECU DTC scan failed (0/6 ECUs responded) — fault status unverified.';
  } else if (state.activeDtcs.length) {
    dtcSummary = state.activeDtcs.map(x => `[${x.ecu}] ${x.code} (${x.status || 'STORED'}): ${x.desc}`).join(' | ');
  } else {
    dtcSummary = `Verified 0 active fault codes in: ${state.dtcScanState.respondedEcus.join(', ')}.` +
      (state.dtcScanState.silentEcus.length ? ` (No reply from: ${state.dtcScanState.silentEcus.join(', ')})` : '');
  }

  const rows = buildBuyerPdfRows(d);
  const pdfBytes = buildStyledPdfBytes({
    packLabel: d ? d.packLabel : getCurrentModelSpec().label,
    vin: state.vehicleVin,
    verdictTitle: v.title,
    verdictDesc: v.desc,
    rows,
    dtcSummary
  });

  triggerBlobDownload(new Blob([pdfBytes], { type: 'application/pdf' }), `leafpulse_buyers_report_${Date.now()}.pdf`);
  uiHooks.logNote('Generated & downloaded Dealership PDF Buyer Report.');
}

export async function shareBuyerReport() {
  haptic(18);
  const d = state.latestSnap;
  const v = getVerdict(d);
  const vs = state.vehicleStats;
  const extraParts = [];
  if (vs.odo !== null) extraParts.push(`Odo: ${vs.odo.toLocaleString()}`);
  if (vs.qc !== null || vs.l1l2 !== null) extraParts.push(`Charges: ${vs.qc ?? '--'} QC / ${vs.l1l2 ?? '--'} L1-L2`);
  if (vs.peakSpread > 0) extraParts.push(`Peak Sag: ${vs.peakSpread} mV @ ${vs.peakSpreadAmps}A (#${vs.peakWeakIdx})`);
  const extraLine = extraParts.length ? `\n${extraParts.join(' | ')}` : '';

  const txt = d
    ? `LeafPulse ${APP_VERSION} Report (${d.packLabel})\nVerdict: ${v.title}\n${v.desc}\nSOH: ${fmtSoh(d.soh, d.sohSource)} (${d.ah} Ah) | Hx: ${fmtHx(d.hx)} | GIDs: ${d.gids ?? '--'}\nTrue SOC: ${d.soc.toFixed(1)}% (${d.remainKwh !== null ? d.remainKwh + ' kWh' : '--'}) | HV: ${d.volts}V\nRange: ${d.milesEcoModel ?? '--'} mi ECO / ${d.milesDrvModel ?? '--'} mi Drive\n96-Cell Spread: ${d.spread} mV | 12V: ${state.volt12V ? state.volt12V.toFixed(1) + 'V' : 'N/A'}${extraLine}`
    : `LeafPulse ${APP_VERSION} Report (${getCurrentModelSpec().label})\nVerdict: ${v.title}\n${v.desc}${extraLine}`;

  if (navigator.share) {
    try {
      await navigator.share({ title: 'LeafPulse Battery Report', text: txt });
      return;
    } catch (e) {}
  }
  try {
    await navigator.clipboard.writeText(txt);
    uiHooks.logNote('Report copied to clipboard.');
  } catch (e) {}
}

export function exportCellsCsv() {
  haptic(18);
  if (!state.latestSnap) {
    uiHooks.logNote('Connect to your Leaf first to export 96-cell CSV.');
    return;
  }
  let csv = 'Cell,Voltage_mV,Shunt_Active\n';
  state.latestSnap.cells.forEach((mv, i) => {
    csv += `${i + 1},${mv === null ? 'FFFF' : mv},${state.shuntCells.has(i) ? 1 : 0}\n`;
  });
  triggerBlobDownload(new Blob([csv], { type: 'text/csv' }), `leafpulse_cells_${Date.now()}.csv`);
  uiHooks.logNote('96-cell CSV exported.');
}

// --- Continuous 1 Hz Trip + GPS CSV Logger ---
export function toggleTelemetryLog() {
  haptic(18);
  state.loggingActive = !state.loggingActive;
  if (state.loggingActive) {
    uiHooks.setRecLogBtn(true);
    if ('geolocation' in navigator && !state.gpsWatchId) {
      state.gpsWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          state.latestCoords = {
            lat: pos.coords.latitude.toFixed(6),
            lon: pos.coords.longitude.toFixed(6)
          };
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 2000 }
      );
    }
    uiHooks.setGpsStatus('Recording 1 Hz snapshots + GPS to memory...');
    uiHooks.logNote('Telemetry + GPS logging started.');
  } else {
    uiHooks.setRecLogBtn(false);
    if (state.gpsWatchId && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(state.gpsWatchId);
      state.gpsWatchId = null;
    }
    uiHooks.setGpsStatus(`Paused (${state.telemetryRows.length} rows ready for CSV export).`);
    uiHooks.logNote('Telemetry logging paused.');
  }
}

export function appendTelemetryRow(d) {
  if (!state.loggingActive) return;
  const now = Date.now();
  if (now - state.lastLogRowMs < 950) return;
  state.lastLogRowMs = now;
  if (state.telemetryRows.length >= 20000) state.telemetryRows.shift();
  const mph = (state.canPower.speedKph * 0.621371).toFixed(1);
  state.telemetryRows.push([
    new Date().toISOString(),
    state.latestCoords ? state.latestCoords.lat : '',
    state.latestCoords ? state.latestCoords.lon : '',
    mph,
    d.soc.toFixed(1),
    d.soh !== null ? d.soh.toFixed(1) : '',
    d.gids !== null ? d.gids : '',
    d.volts.toFixed(1),
    d.amps.toFixed(1),
    d.kw.toFixed(2),
    d.vMin,
    d.vMax,
    d.spread,
    d.avgF !== null ? d.avgF : ''
  ].join(','));
  uiHooks.setLogCount(`${state.telemetryRows.length} pts`);
}

export function exportTelemetryCsv() {
  haptic(18);
  if (!state.telemetryRows.length) {
    uiHooks.logNote('No logged trip rows yet—tap Start Logging first.');
    return;
  }
  const header = 'Timestamp,Lat,Lon,Speed_MPH,SOC_Pct,SOH_Pct,GIDs,Pack_V,Amps,KW,Min_mV,Max_mV,Spread_mV,Pack_F\n';
  triggerBlobDownload(new Blob([header + state.telemetryRows.join('\n')], { type: 'text/csv' }), `leafpulse_trip_${Date.now()}.csv`);
  uiHooks.logNote(`Exported ${state.telemetryRows.length} telemetry rows to CSV.`);
}

export function clearTelemetryLog() {
  haptic(16);
  state.telemetryRows = [];
  uiHooks.setLogCount('0 pts');
  uiHooks.setGpsStatus('Cleared logged rows.');
}
