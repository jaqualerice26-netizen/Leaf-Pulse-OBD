import {
  APP_VERSION,
  state,
  uiHooks,
  haptic,
  fmtHx,
  fmtSoh,
  formatOdo,
  getOdoKm,
  getCurrentModelSpec,
  isBleConnected
} from './state.js';

import { hasNativeMultiTransport, shareFileNative } from './ble-transport.js';
import { analyzeLiveState } from '../ai/brain.js';

export function triggerBlobDownload(blob, filename, title = 'Share LeafPulse File') {
  if (hasNativeMultiTransport()) {
    shareFileNative(filename, blob.type || 'application/octet-stream', blob, title)
      .catch((err) => {
        uiHooks.logNote(`Export error: ${err.message}`);
      });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const _auditSnapCache = new WeakMap();

// --- Automated BMS-Reset & Pack-Fraud Integrity Audit (Beats LeafSpy Pro) ---
export function runIntegrityAudit(d, precomputedLm = null) {
  if (!d) {
    return {
      status: 'PENDING',
      badge: 'AWAITING DATA',
      summary: 'Connect live to audit SOH vs Hx physics, under-load voltage sag, VIN vs LBC frame match, and odometer vs charge counts.',
      flags: []
    };
  }

  const vs = state.vehicleStats;
  const frameLen = d.frameLen || state.lastFrameLen;
  const cacheKey = `${state.vehicleVin || ''}|${state.vehicleYear || ''}|${frameLen || ''}|${vs.odo ?? ''}|${vs.qc ?? ''}|${vs.l1l2 ?? ''}|${vs.peakSpread || 0}|${vs.peakSpreadAmps || 0}|${d.soh ?? ''}|${d.hx ?? ''}`;
  const cached = _auditSnapCache.get(d);
  if (cached && cached.key === cacheKey) {
    return cached.result;
  }

  const flags = [];

  // 1. BMS Reset Suspected: SOH inflated sharply above internal conductance (Hx)
  if (d.soh !== null && d.hx !== null) {
    if ((d.soh > 85 && d.hx < 65) || (d.soh >= 80 && (d.soh - d.hx) >= 28)) {
      flags.push({
        code: 'BMS_RESET_SUSPECTED',
        severity: 'ALERT',
        title: 'BMS Reset Suspected (SOH / Hx Divergence)',
        detail: `Reported SOH (${d.soh}%) is abnormally high versus internal conductance Hx (${d.hx}%). A recent BMS reset can temporarily inflate dash bars & SOH while real cell resistance remains degraded.`
      });
    }
  }

  // 2. BMS Reset Suspected: Severe cell sag under moderate load despite high reported SOH
  if (d.soh !== null && d.soh >= 80 && vs.peakSpread >= 80 && vs.peakSpreadAmps > 0 && vs.peakSpreadAmps <= 85) {
    flags.push({
      code: 'BMS_RESET_LOAD_SAG',
      severity: 'ALERT',
      title: 'BMS Reset / Weak Cell Alert (Under-Load Sag)',
      detail: `Peak load sag hit ${vs.peakSpread} mV at just ${vs.peakSpreadAmps} A (Cell #${vs.peakWeakIdx}) despite ${d.soh}% reported SOH — inconsistent with a genuinely healthy pack.`
    });
  }

  // 3. Pack Swap / VIN-to-LBC Hardware Frame Mismatch
  if (state.vehicleYear && frameLen) {
    if (state.vehicleYear <= 2017 && frameLen === 53) {
      flags.push({
        code: 'PACK_SWAP_MISMATCH',
        severity: 'ALERT',
        title: 'Pack Swap / Controller Upgrade Detected',
        detail: `VIN reports a ${state.vehicleYear} Leaf, but LBC responded with a 53-byte 2018+ ZE1 frame (${d.ah} Ah). Verify pack swap paperwork and compatibility.`
      });
    } else if (state.vehicleYear >= 2018 && (frameLen === 41 || frameLen === 43)) {
      flags.push({
        code: 'PACK_SWAP_MISMATCH',
        severity: 'ALERT',
        title: 'VIN / LBC Frame Mismatch',
        detail: `VIN reports a ${state.vehicleYear} ZE1 Leaf, but LBC responded with an older ${frameLen}-byte frame (${d.ah} Ah).`
      });
    } else if (state.vehicleYear <= 2015 && frameLen === 43) {
      flags.push({
        code: 'PACK_SWAP_30KWH',
        severity: 'CAUTION',
        title: '30 kWh Pack Swap Detected',
        detail: `VIN reports a ${state.vehicleYear} Leaf, while LBC uses a 43-byte 30 kWh frame (${d.ah} Ah) — likely a warranty or upgraded pack.`
      });
    }
  }

  // 4. Implausibly Low Charge Counts Relative to 0x5C5 Odometer
  const odoKm = getOdoKm();
  if (odoKm !== null && odoKm >= 25000 && (vs.qc !== null || vs.l1l2 !== null)) {
    const totalCharges = (vs.qc || 0) + (vs.l1l2 || 0);
    const minPlausible = Math.floor(odoKm / 350);
    if (totalCharges < minPlausible) {
      flags.push({
        code: 'CHARGE_COUNT_ANOMALY',
        severity: odoKm >= 40000 ? 'ALERT' : 'CAUTION',
        title: 'Odometer vs Charge-Count Anomaly',
        detail: `Only ${totalCharges} total charges (${vs.qc ?? 0} QC + ${vs.l1l2 ?? 0} L1/L2) recorded at ${formatOdo(vs.odo).text} (${odoKm.toLocaleString()} km) — suggests VCM/BMS counter reset or replacement.`
      });
    }
  }

  // 5. LeafMind Max Core: VIN-Matched NHTSA Recalls, Longitudinal Recurring Weak Cells & Geotab SOH Slope
  const lm = precomputedLm || analyzeLiveState({
    snap: d,
    vehicleVin: state.vehicleVin,
    vehicleYear: state.vehicleYear,
    vehicleStats: vs,
    lastFrameLen: frameLen,
    odoKm
  }, { recordToLedger: false });

  if (state.vehicleYear >= 2019 && state.vehicleYear <= 2020) {
    flags.push({
      code: 'NHTSA_RECALL_24V700',
      severity: 'CAUTION',
      title: 'NHTSA Recall 24V-700 / R24B2 (MY 2019-20)',
      detail: 'MY 2019-2020 Leaf falls in NHTSA 24V-700 Level 3 CHAdeMO overheat campaign; verify R24B2 software completion by VIN.'
    });
  } else if (state.vehicleYear >= 2021 && state.vehicleYear <= 2022) {
    flags.push({
      code: 'NHTSA_RECALL_25V655',
      severity: 'CAUTION',
      title: 'NHTSA Recall 25V-655 / R25C8 (MY 2021-22)',
      detail: 'MY 2021-2022 Leaf falls in NHTSA 25V-655 L3 lithium-deposit recall; verify R25C8 protective software / pack remedy by VIN.'
    });
  } else if (state.vehicleYear === 2026) {
    flags.push({
      code: 'NHTSA_RECALL_26V188',
      severity: 'ALERT',
      title: 'NHTSA Recall 26V-188 / R25F1 (MY 2026)',
      detail: 'MY 2026 carries 51-unit internal module short recall 26V-188 (park outside / do not charge until VIN cleared).'
    });
  } else if ((state.vehicleYear === 2016 || state.vehicleYear === 2017) && frameLen === 43 && d.soh !== null && d.soh < 75) {
    flags.push({
      code: 'TSB_NTB18_039',
      severity: 'CAUTION',
      title: '30 kWh Firmware Check (TSB NTB18-039)',
      detail: `30 kWh pack reports ${d.soh}% SOH; verify dealer TSB NTB18-039 LBC update (4NP4C+) was applied.`
    });
  }

  if (lm.cellAnom.persistentWeakCells.length > 0) {
    const pw = lm.cellAnom.persistentWeakCells[0];
    flags.push({
      code: 'PERSISTENT_WEAK_CELL',
      severity: 'CAUTION',
      title: `Longitudinal Weak Cell #${pw.cell}`,
      detail: `Cell #${pw.cell} flagged >2.8 sigma weak across ${pw.sessionsFlagged} recorded sessions.`
    });
  }

  if (lm.sohSlope.method === 'linear_regression' && lm.sohSlope.status === 'FASTER_THAN_FLEET') {
    flags.push({
      code: 'SOH_SLOPE_ABOVE_FLEET',
      severity: 'CAUTION',
      title: 'Above-Fleet SOH Degradation Slope',
      detail: `Longitudinal fade -${lm.sohSlope.lossPctPerYr}%/yr exceeds Geotab baseline (-${lm.sohSlope.fleetBaselinePctPerYr}%/yr).`
    });
  }

  const slopeNote = lm.sohSlope.lossPctPerYr !== null
    ? ` Est. fade: -${lm.sohSlope.lossPctPerYr}%/yr vs -${lm.sohSlope.fleetBaselinePctPerYr}%/yr Geotab baseline.`
    : '';

  const hasAlert = flags.some(f => f.severity === 'ALERT');
  const hasCaution = flags.some(f => f.severity === 'CAUTION');

  let result;
  if (hasAlert) {
    result = {
      status: 'ALERT',
      badge: 'TAMPER ALERT',
      summary: flags.map(f => `${f.title}: ${f.detail}`).join(' | ') + slopeNote,
      flags
    };
  } else if (hasCaution) {
    result = {
      status: 'CAUTION',
      badge: 'AUDIT NOTE',
      summary: flags.map(f => `${f.title}: ${f.detail}`).join(' | ') + slopeNote,
      flags
    };
  } else {
    result = {
      status: 'CLEAN',
      badge: 'INTEGRITY PASS',
      summary: `No BMS-reset divergence, load-collapse anomaly, or VIN/pack-frame mismatch detected.${slopeNote}`,
      flags: []
    };
  }
  _auditSnapCache.set(d, { key: cacheKey, result });
  return result;
}

// --- Buyer Report Insight + Pure-JS Vector PDF Maker ---
export function getVerdict(d, precomputedAudit = null) {
  if (!d) {
    return {
      title: 'AWAITING LIVE CAN TELEMETRY',
      color: 'var(--gold)',
      desc: 'Connect your scanner with the Leaf ON to score SOH, Hx, cell balance, 12V health, BMS integrity, and fault codes. Last live session stays cached offline for PDF export.'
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

  const audit = precomputedAudit || runIntegrityAudit(d);
  if (audit.status === 'ALERT') {
    return {
      title: 'CAUTION — INTEGRITY / BMS TAMPER FLAG',
      color: 'var(--red)',
      desc: audit.flags[0].detail
    };
  }

  const dtcVerifiedClean = state.dtcScanState.scanned && state.dtcScanState.respondedEcus.length > 0 && state.activeDtcs.length === 0;
  const dtcFailed = state.dtcScanState.scanned && state.dtcScanState.respondedEcus.length === 0;
  if (d.soh >= 75 && d.spread <= 35 && state.activeDtcs.length === 0) {
    if (dtcVerifiedClean) {
      return {
        title: 'STRONG BUY',
        color: 'var(--green)',
        desc: `Healthy ${fmtSoh(d.soh, d.sohSource)} SOH pack with balanced cells (${d.spread} mV spread), clean BMS audit, and verified 0 fault codes.`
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

  // BMS Integrity & Tamper Audit Section (clears footer at y = 50 with generous room for DTCs)
  let fy = ty - 20;
  if (report.auditBadge && report.auditSummary) {
    const auditRgb = report.auditStatus === 'ALERT'
      ? '0.75 0.12 0.18'
      : (report.auditStatus === 'CAUTION' ? '0.68 0.42 0.04' : '0.06 0.44 0.26');
    textAt('F2', 11.5, 42, fy, `BMS Tamper & Integrity Audit: ${report.auditBadge}`, auditRgb);
    fy -= 16;
    for (const al of wrapPdfLines(report.auditSummary, 88).slice(0, 3)) {
      if (fy < 110) break;
      textAt('F1', 9.4, 42, fy, al, '0.18 0.24 0.30');
      fy -= 13;
    }
    fy -= 8;
  }

  textAt('F2', 11.5, 42, fy, 'Multi-ECU Diagnostic Trouble Codes (DTC)', '0.05 0.10 0.18');
  fy -= 16;
  for (const dl of wrapPdfLines(report.dtcSummary, 88)) {
    if (fy < 66) break;
    textAt('F1', 9.4, 42, fy, dl, '0.18 0.24 0.30');
    fy -= 13;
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
  const odoStr = formatOdo(vs.odo).text;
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
  const audit = runIntegrityAudit(d);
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
    auditStatus: audit.status,
    auditBadge: audit.badge,
    auditSummary: audit.summary,
    rows,
    dtcSummary
  });

  triggerBlobDownload(
    new Blob([pdfBytes], { type: 'application/pdf' }),
    `leafpulse_buyers_report_${Date.now()}.pdf`,
    'Share LeafPulse Buyer Report PDF'
  );
  uiHooks.logNote('Generated & shared Dealership PDF Buyer Report.');
}

export async function shareBuyerReport() {
  haptic(18);
  const d = state.latestSnap;
  const v = getVerdict(d);
  const audit = runIntegrityAudit(d);
  const vs = state.vehicleStats;
  const extraParts = [];
  if (vs.odo !== null) extraParts.push(`Odo: ${formatOdo(vs.odo).text}`);
  if (vs.qc !== null || vs.l1l2 !== null) extraParts.push(`Charges: ${vs.qc ?? '--'} QC / ${vs.l1l2 ?? '--'} L1-L2`);
  if (vs.peakSpread > 0) extraParts.push(`Peak Sag: ${vs.peakSpread} mV @ ${vs.peakSpreadAmps}A (#${vs.peakWeakIdx})`);
  extraParts.push(`Audit: ${audit.badge}`);
  const extraLine = `\n${extraParts.join(' | ')}`;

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
  triggerBlobDownload(new Blob([csv], { type: 'text/csv' }), `leafpulse_cells_${Date.now()}.csv`, 'Share 96-Cell Voltage CSV');
  uiHooks.logNote('96-cell CSV exported.');
}

export function exportServiceBackupJson() {
  haptic(18);
  if (!state.serviceBackup) {
    uiHooks.logNote('Tap Read ECU Firmware & TPMS IDs first to create a backup.');
    return;
  }
  const vinTag = state.serviceBackup.vin ? state.serviceBackup.vin.slice(-6) : 'novin';
  triggerBlobDownload(
    new Blob([JSON.stringify(state.serviceBackup, null, 2)], { type: 'application/json' }),
    `leafpulse_service_backup_${vinTag}_${Date.now()}.json`,
    'Share ECU & TPMS Backup JSON'
  );
  uiHooks.logNote('Exported VIN-stamped ECU & TPMS service backup JSON.');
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
            lon: pos.coords.longitude.toFixed(6),
            alt: pos.coords.altitude,
            speed: pos.coords.speed,
            ts: Date.now()
          };
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 2000 }
      );
    }
    uiHooks.setGpsStatus('Recording 1 Hz snapshots + GPS elevation to memory...');
    uiHooks.logNote('Telemetry + GPS logging started.');
  } else {
    uiHooks.setRecLogBtn(false);
    const tripNeedsGps = Boolean(isBleConnected() || state.abrp?.enabled || state.activeTrip?.active);
    if (state.gpsWatchId && !tripNeedsGps && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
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
  const altM = (state.latestCoords && state.latestCoords.alt !== null && state.latestCoords.alt !== undefined)
    ? Number(state.latestCoords.alt).toFixed(1)
    : '';
  state.telemetryRows.push([
    new Date().toISOString(),
    state.latestCoords ? state.latestCoords.lat : '',
    state.latestCoords ? state.latestCoords.lon : '',
    altM,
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
  const header = 'Timestamp,Lat,Lon,Alt_m,Speed_MPH,SOC_Pct,SOH_Pct,GIDs,Pack_V,Amps,KW,Min_mV,Max_mV,Spread_mV,Pack_F\n';
  triggerBlobDownload(
    new Blob([header + state.telemetryRows.join('\n')], { type: 'text/csv' }),
    `leafpulse_trip_${Date.now()}.csv`,
    'Share LeafPulse Trip CSV'
  );
  uiHooks.logNote(`Exported ${state.telemetryRows.length} telemetry rows to CSV.`);
}

export function clearTelemetryLog() {
  haptic(16);
  state.telemetryRows = [];
  uiHooks.setLogCount('0 pts');
  uiHooks.setGpsStatus('Cleared logged rows.');
}
