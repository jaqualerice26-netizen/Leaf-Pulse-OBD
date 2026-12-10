// LeafPulse v10.2.0 — LeafMind Max Core: Weighted Log-Odds Causal Diagnostic Graph (36 Hypotheses)
// Deterministic, auditable Bayesian log-odds fusion across HV LBC, VCM/PDM/12V, Thermal, Fraud & NHTSA Recalls.

function logOddsToConfidencePct(logOdds) {
  // Calibrated logistic curve mapping log-odds [1.0 .. 5.5] -> [55% .. 99%]
  const p = 1.0 / (1.0 + Math.exp(-(logOdds - 0.85)));
  return Math.max(50, Math.min(99, Math.round(p * 100)));
}

export function evaluateDiagnosticGraph(ctx = {}) {
  const hyps = [];
  const soh = ctx.soh ?? null;
  const hx = ctx.hx ?? null;
  const soc = ctx.soc ?? null;
  const ah = ctx.ah ?? null;
  const spread = Number(ctx.spread ?? 0);
  const peakSpread = Math.max(spread, Number(ctx.peakSpread ?? 0));
  const peakAmps = Number(ctx.peakSpreadAmps ?? Math.abs(ctx.amps ?? 0));
  const weakIdx = ctx.peakWeakIdx || ctx.weakIdx || null;
  const vMin = ctx.vMin ?? null;
  const volt12V = ctx.volt12V ?? null;
  const yr = ctx.vehicleYear ?? null;
  const avgF = ctx.avgF ?? null;
  const ambientF = ctx.ambientF ?? avgF;
  const frameLen = ctx.frameLen ?? null;
  const odoKm = ctx.odoKm ?? null;
  const qc = ctx.qc ?? null;
  const l1l2 = ctx.l1l2 ?? null;
  const heaterW = Number(ctx.heaterW ?? 0);
  const speedMph = Number(ctx.speedMph ?? 0);
  const gradePct = Number(ctx.gradePct ?? 0);
  const isCharging = Boolean(ctx.isCharging);
  const chargeKw = Number(ctx.chargeKw ?? 0);
  const isReady = Boolean(ctx.isReady);
  const adapterName = String(ctx.adapterName || '');
  const tpmsPsi = ctx.tpmsPsi || null;
  const persistentWeakCells = ctx.persistentWeakCells || [];
  const sohSlope = ctx.sohSlope || null;
  const dtcs = (ctx.activeDtcs || []).map(d => String(typeof d === 'string' ? d : d.code || '').toUpperCase());

  const hasDtc = (prefix) => dtcs.some(c => c.startsWith(prefix));

  const pushHyp = (id, title, severity, logOdds, gist, evidence, actions, kbIds = []) => {
    hyps.push({
      id,
      title,
      severity,
      score: Math.round(logOdds * 100) / 100,
      confidencePct: logOddsToConfidencePct(logOdds),
      gist,
      evidence,
      actions,
      kbIds
    });
  };

  // 1. BMS Reset Tamper (SOH vs Hx divergence)
  if (soh !== null && hx !== null && ((soh > 85 && hx < 65) || (soh >= 80 && (soh - hx) >= 28))) {
    pushHyp(
      'bms_reset_tamper',
      'BMS Reset Suspected',
      'CRITICAL',
      4.8,
      `Reported SOH ${soh}% diverges sharply from internal conductance Hx ${hx}% (+${(soh - hx).toFixed(1)} pts), classic signature of cleared LBC capacity memory.`,
      [`SOH ${soh}% vs Hx ${hx}% divergence (+${(soh - hx).toFixed(1)} pts)`],
      ['Perform 25-30 A acceleration pull to expose Peak Load Sag >=80 mV', 'Price pack by Hx and load sag, never dash bars'],
      ['buy_bms_reset_hx', 'buy_12bar_illusion']
    );
  }

  // 2. BMS Reset / Hidden Weak Cell under Moderate Load
  if (soh !== null && soh >= 80 && peakSpread >= 80 && peakAmps > 0 && peakAmps <= 85) {
    pushHyp(
      'bms_reset_load_sag',
      'Hidden Weak Module Under Load',
      'ALERT',
      4.3,
      `Pack sags ${peakSpread} mV at ${peakAmps} A (Cell #${weakIdx || '?'}) despite ${soh}% reported SOH.`,
      [`Peak load sag ${peakSpread} mV @ ${peakAmps} A on Cell #${weakIdx || '?'}`],
      ['Inspect Cell #' + (weakIdx || '?') + ' in 96-Cell Map under 30 A throttle', 'Negotiate module repair or walk away'],
      ['buy_bms_reset_sag']
    );
  }

  // 3. Single Weak Module High-IR Sag
  if (peakSpread >= 80 || (persistentWeakCells.length > 0 && peakSpread >= 45)) {
    const pCell = persistentWeakCells[0]?.cell || weakIdx || '?';
    const sessTxt = persistentWeakCells[0] ? ` across ${persistentWeakCells[0].sessionsFlagged} sessions` : '';
    pushHyp(
      'single_weak_module_sag',
      'High-IR Weak Cell Module',
      peakSpread >= 120 ? 'CRITICAL' : 'ALERT',
      peakSpread >= 120 ? 4.4 : 3.8,
      `Cell #${pCell} exhibits ${peakSpread} mV voltage collapse${sessTxt}, risking premature 3.05 V Turtle cutoff above 25% SOC.`,
      [`Peak spread ${peakSpread} mV on Cell #${pCell}${sessTxt}`],
      ['Use ECO mode and keep speed <=58 mph on climbs below 30% SOC', 'Run 100% L2 top-balance soak for 2 hr'],
      ['res_turtle_floor']
    );
  }

  // 4. Turtle Imminent (vMin approaching 3.05 V)
  if (vMin !== null && vMin > 1500 && vMin <= 3180) {
    pushHyp(
      'turtle_imminent_low_vmin',
      '3.05 V Turtle Cutoff Imminent',
      'CRITICAL',
      4.9,
      `Lowest cell (#${weakIdx || '?'}) is at ${vMin} mV; LBC triggers Turtle power limit near 3,000-3,050 mV.`,
      [`vMin ${vMin} mV on Cell #${weakIdx || '?'}`],
      ['Reduce throttle draw below 15 kW immediately', 'Exit highway to nearest L2/DCFC charger'],
      ['res_turtle_floor']
    );
  }

  // 5. 12V Auxiliary Battery Brownout & U1000 Cascade
  if ((volt12V !== null && volt12V < 12.1) || (hasDtc('U1000') && (volt12V === null || volt12V < 12.4))) {
    pushHyp(
      '12v_brownout_cascade',
      '12V Auxiliary Brownout Cascade',
      volt12V !== null && volt12V < 11.7 ? 'CRITICAL' : 'ALERT',
      volt12V !== null && volt12V < 11.8 ? 4.5 : 3.6,
      `Low 12V bus (${volt12V !== null ? volt12V.toFixed(1) + ' V' : 'U1000 signature'}) starves VCM/ABS/BCM boot sequence, generating false U1000/C1109 cascades.`,
      [volt12V !== null ? `12V bus at ${volt12V.toFixed(2)} V (<12.1 V floor)` : 'Active U1000 multi-ECU CAN fault'],
      ['Load-test or replace auxiliary battery with Group 51R AGM', 'Clear 6-ECU ghost codes in IGN ON (unplugged) after 12V fix'],
      ['aux_u1000_cascade', 'aux_c1109_abs']
    );
  }

  // 6. HV Isolation Leakage (P0AA6 / P312F)
  if (hasDtc('P0AA6') || hasDtc('P312F')) {
    pushHyp(
      'hv_isolation_fault_p312f',
      'HV Chassis Isolation Leakage (P0AA6/P312F)',
      'CRITICAL',
      4.9,
      'HV-to-chassis insulation dropped below ~500 ohm/V, commonly from ZE0 liquid PTC heater intrusion, A/C compressor harness, or pack moisture.',
      [`Active HV isolation DTC (${dtcs.filter(c => c === 'P0AA6' || c.startsWith('P312F')).join(', ')})`],
      ['Split-test by unplugging HV PTC heater and A/C compressor leads with service plug pulled', 'Do not repeatedly clear P0AA6 without isolating ground leak'],
      ['dtc_p0aa6', 'dtc_p312f_iso']
    );
  }

  // 7. HV Interlock / Service Plug Open (P31E7 / P31E8)
  if (hasDtc('P31E7') || hasDtc('P31E8')) {
    pushHyp(
      'hv_interlock_p31e7',
      'HV Safety Interlock Loop Open (P31E7)',
      'CRITICAL',
      4.7,
      'High-voltage service disconnect plug under rear center console or PDM cover interlock switch is unlatched.',
      ['Active P31E7/P31E8 HV interlock circuit open'],
      ['Seat orange HV service plug handle firmly downward until secondary latch clicks', 'Verify PDM upper access cover interlock switch'],
      ['swp_hv_safety_prep']
    );
  }

  // 8. LBC Cell Sensing ASIC / Mux Fault (P3049..P3062)
  if (dtcs.some(c => /^P30(49|5[0-9]|6[0-2])/.test(c))) {
    pushHyp(
      'lbc_cell_asic_p3049',
      'LBC Cell Voltage Sense Harness / ASIC Fault',
      'CRITICAL',
      4.6,
      'LBC lost voltage sensing on one or more cell tap groups (P3049-P3062) due to corroded tap fuse or failed LBC sense IC.',
      [`Active cell-sense DTC (${dtcs.find(c => /^P30(49|5|6)/.test(c))})`],
      ['Inspect 96-Cell Map for 0xFFFF masked slots indicating exact module block', 'Check internal sense harness connector pins for corrosion'],
      ['dtc_p3049_asic1', 'dtc_p3061_sense']
    );
  }

  // 9. Weak Cell Self-Discharge DTC (P33E7 / P33E8)
  if (hasDtc('P33E7') || hasDtc('P33E8')) {
    pushHyp(
      'lbc_weak_cell_p33e7',
      'LBC Confirmed Bad Module Fault (P33E7)',
      'CRITICAL',
      4.8,
      'LBC flagged abnormal cell voltage collapse or internal self-discharge exceeding factory threshold.',
      ['Active P33E7/P33E8 module degradation fault'],
      ['Record lowest cell index in Cells tab under load', 'Match replacement module IR and resting mV within 10 mV'],
      ['swp_module_match']
    );
  }

  // 10. Main HV Contactor / Precharge Fault (P3102 / P30FD / P3176 / P3177)
  if (hasDtc('P3102') || hasDtc('P30FD') || hasDtc('P3176') || hasDtc('P3177')) {
    pushHyp(
      'contactor_weld_p3102',
      'HV Contactor / Precharge Circuit Fault',
      'CRITICAL',
      4.6,
      'Main HV relay weld check or precharge capacitor ramp failed during READY startup.',
      [`Active contactor/precharge DTC (${dtcs.find(c => /^P3102|^P30FD|^P317[67]/.test(c))})`],
      ['Verify 12V bus >=12.2 V so contactor coils pull cleanly', 'Inspect pack junction box precharge resistor & main relays'],
      ['dtc_p30fd_precharge']
    );
  }

  // 11. LBC Hall Current Sensor / Comm Fault (P3180..P3183)
  if (dtcs.some(c => /^P318[0-3]/.test(c))) {
    pushHyp(
      'current_sensor_p3180',
      'LBC Current Sensor / EV-CAN Comm Fault',
      'ALERT',
      4.3,
      'LBC detected implausible Hall current sensor offset or EV-CAN frame dropout.',
      [`Active LBC comm/sensor DTC (${dtcs.find(c => /^P318[0-3]/.test(c))})`],
      ['Inspect EV-CAN twisted pair and pack 36-pin bulkhead plug', 'Verify unloaded current drift <1.5 A in Power tab'],
      ['can_ze0_ev_car_split']
    );
  }

  // 12. PDM / On-Board Charger Diode & AC Fault (B2801..B29C1 / P3196 / P3197)
  if (dtcs.some(c => /^B28|^B29C1|^P319[67]/.test(c))) {
    pushHyp(
      'pdm_obc_diode_b29c1',
      'On-Board Charger / PDM Rectifier Fault',
      'ALERT',
      4.4,
      'PDM/OBC flagged AC pilot anomaly or blown rectifier diode (B29C1/B2820), blocking J1772 L1/L2 charging while CHAdeMO may still work.',
      [`Active OBC/PDM DTC (${dtcs.find(c => /^B28|^B29C1|^P319[67]/.test(c))})`],
      ['Test with known-good EVSE outlet first to rule out ground/GFCI fault', 'Test OBC HV output diode forward drop if L1/L2 draws 0.0 kW'],
      ['aux_b2801_obc', 'aux_b2820_b2821']
    );
  }

  // 13. Traction Inverter / Motor Resolver Fault (P0A90 / P0A94)
  if (hasDtc('P0A90') || hasDtc('P0A94')) {
    pushHyp(
      'inverter_resolve_p0a90',
      'Inverter / Traction Resolver Fault (P0A90)',
      'CRITICAL',
      4.5,
      'Inverter detected motor phase current or resolver angle discrepancy.',
      ['Active P0A90/P0A94 traction drive fault'],
      ['Inspect 6-pin motor resolver sub-harness for oil/water ingress', 'Check 12V supply stability to inverter control board'],
      ['aux_u1000_cascade']
    );
  }

  // 14. ABS Electromechanical Brake Booster (C1109)
  if (hasDtc('C1109')) {
    pushHyp(
      'brake_booster_c1109',
      'ABS Brake Actuator 12V Undervoltage (C1109)',
      'ALERT',
      4.2,
      'Electromechanical brake booster experienced <10.5 V sag during wake-up pump stroke.',
      ['Active C1109 ABS voltage fault'],
      ['Replace weak 12V battery with Group 51R AGM', 'Apply ZE0 brake booster TSB if pedal feels grabby in freezing cold'],
      ['aux_c1109_abs']
    );
  }

  // 15. DTC Clear Blocked by Closed Contactors (READY or Charging)
  if ((isReady || isCharging) && ctx.attemptingClear) {
    pushHyp(
      'dtc_clear_blocked_contactors',
      'DTC Erase Blocked — Contactors Closed',
      'CAUTION',
      4.1,
      'Nissan ECUs reject UDS 14FFFFFF erase while in READY driving mode or actively charging.',
      [isCharging ? 'Vehicle actively charging' : 'Vehicle in READY (HV contactors closed)'],
      ['Unplug EVSE, turn car OFF, then press Start 2x WITHOUT foot on brake (IGN ON)', 'Re-run Clear Faults once #readyPill reads IGN ON'],
      ['can_elm_init_seq']
    );
  }

  // 16. Pack Swap: 40/62 kWh ZE1 Pack in 2011-2017 ZE0/AZE0
  if (yr && yr <= 2017 && frameLen === 53) {
    pushHyp(
      'pack_swap_ze1_in_aze0',
      '40/62 kWh ZE1 Pack Swap Detected',
      'CAUTION',
      3.9,
      `VIN year ${yr} paired with 53-byte ZE1 LBC frame (${ah ?? '--'} Ah) indicates an upgraded 40/62 kWh battery + CAN bridge.`,
      [`VIN MY ${yr} vs 53-byte ZE1 2101 frame`],
      ['Verify CAN-bridge waterproofing and upgraded rear springs if 62 kWh (+150 lb)', 'Select matching 40 or 62 kWh profile for accurate kWh math'],
      ['buy_pack_swap_vin', 'swp_24_to_40_bridge', 'swp_24_to_62_springs']
    );
  }

  // 17. Pack Swap: 30 kWh Pack in 2011-2015 Leaf
  if (yr && yr <= 2015 && frameLen === 43) {
    pushHyp(
      'pack_swap_30kwh',
      '30 kWh Pack Swap Detected',
      'INFO',
      3.3,
      `VIN year ${yr} paired with 43-byte 30 kWh LBC frame indicates a transplanted 2016-17 30 kWh pack.`,
      [`VIN MY ${yr} vs 43-byte 30 kWh 2101 frame`],
      ['Confirm NTB18-039 firmware was applied to donor 30 kWh LBC'],
      ['gen_aze0_30_pack', 'rec_ntb18_039']
    );
  }

  // 18. Odometer vs Charge Counter Anomaly
  if (odoKm !== null && odoKm >= 25000 && (qc !== null || l1l2 !== null)) {
    const totalChg = (qc || 0) + (l1l2 || 0);
    if (totalChg < Math.floor(odoKm / 350)) {
      pushHyp(
        'charge_count_odo_anomaly',
        'Odometer vs Charge-Count Reset Anomaly',
        odoKm >= 40000 ? 'ALERT' : 'CAUTION',
        3.5,
        `Only ${totalChg} lifetime charges recorded at ${Math.round(odoKm).toLocaleString()} km, indicating VCM replacement or counter reset.`,
        [`${totalChg} charges (${qc ?? 0} QC + ${l1l2 ?? 0} L1/L2) at ${Math.round(odoKm)} km`],
        ['Cross-check service history for VCM or HV pack replacement'],
        ['buy_odo_charge_ratio']
      );
    }
  }

  // 19. 2016-2017 30 kWh False SOH Bug (NTB18-039)
  if (((yr === 2016 || yr === 2017) || frameLen === 43) && (soh === null || soh < 78)) {
    pushHyp(
      'ntb18_039_30kwh_false_soh',
      '30 kWh BMS Firmware Check (TSB NTB18-039)',
      'CAUTION',
      3.4,
      'Unpatched 2016-17 30 kWh LBC firmware under-reports SOH by 10-15% and drops 2-3 dash bars prematurely.',
      [`30 kWh AZE0 profile (MY ${yr || '2016-17'}, SOH ${soh ?? '--'}%)`],
      ['Read LBC firmware in Tools -> Service Backup', 'Apply dealer TSB NTB18-039 reprogram if firmware precedes 4NP4C/4NP4D'],
      ['rec_ntb18_039', 'gen_aze0_30_pack']
    );
  }

  // 20. NHTSA Recall 24V-700 (MY 2019-2020 L3 Fire Risk)
  if (yr >= 2019 && yr <= 2020) {
    pushHyp(
      'recall_24v700',
      'NHTSA Recall 24V-700 / R24B2 (MY 2019-20)',
      'ALERT',
      3.6,
      'MY 2019-2020 Leafs (25,704 US units) fall under NHTSA 24V-700 for Level 3 CHAdeMO overheating risk.',
      [`VIN Model Year ${yr} in 24V-700 range`],
      ['Verify R24B2 battery software remedy completion by 17-char VIN at nhtsa.gov/recalls', 'Avoid CHAdeMO DC fast charging until R24B2 is verified'],
      ['rec_24v700']
    );
  }

  // 21. NHTSA Recall 25V-655 (MY 2021-2022 L3 Lithium Deposits)
  if (yr >= 2021 && yr <= 2022) {
    pushHyp(
      'recall_25v655',
      'NHTSA Recall 25V-655 / R25C8 (MY 2021-22)',
      'ALERT',
      3.7,
      'MY 2021-2022 Leafs (19,077 units) carry recall 25V-655 for lithium deposits & L3 thermal runaway; Apr 2026 remedy installs protective diagnostic software + free pack if triggered.',
      [`VIN Model Year ${yr} in 25V-655 range`],
      ['Confirm R25C8 dealer software install at nhtsa.gov/recalls', 'Never clear P4A38/P5A22 codes before dealer warranty pack inspection'],
      ['rec_25v655', 'rec_p4a38_trigger']
    );
  }

  // 22. NHTSA Recall 26V-188 (MY 2026 Module Short)
  if (yr === 2026) {
    pushHyp(
      'recall_26v188',
      'NHTSA Recall 26V-188 / R25F1 (MY 2026)',
      'CRITICAL',
      4.4,
      '51 MY 2026 units carry park-outside & do-not-charge recall 26V-188 for internal cell short-circuit.',
      ['VIN Model Year 2026'],
      ['Check 17-char VIN on nhtsa.gov/recalls immediately before charging indoors'],
      ['rec_26v188']
    );
  }

  // 23. ZE0 EV-CAN vs CAR-CAN Pin Split (2011-2012)
  if (yr && yr <= 2012 && ctx.vcmSilent) {
    pushHyp(
      'ze0_bus_pin_split',
      '2011-12 ZE0 EV-CAN Pin 12/13 Split',
      'INFO',
      3.5,
      '2011-12 ZE0 isolates LBC/CHG on pins 12/13 (EV-CAN) while VCM/0x5C5/TPMS live on pins 6/14 (CAR-CAN).',
      [`MY ${yr} ZE0 with silent CAR-CAN VCM`],
      ['Use GPS distance fallback in Trip AI when wired exclusively to EV-CAN pins 12/13'],
      ['can_ze0_ev_car_split']
    );
  }

  // 24. LELink2 + 2018+ ZE1 Zero Power Mode Trap
  if ((frameLen === 53 || (yr && yr >= 2018)) && /lelink/i.test(adapterName)) {
    pushHyp(
      'lelink2_ze1_zeropower_trap',
      'LELink2 Zero-Power Mode ZE1 Guard',
      'CAUTION',
      3.1,
      'Enabling LELink2 Zero-Power sleep mode on 2018+ ZE1 Leafs permanently locks the dongle off until plugged into a 2011-17 car.',
      ['2018+ ZE1 paired with LELink BLE adapter'],
      ['Keep LELink2 auto-sleep / Zero Power Mode disabled in LELink config app'],
      ['can_lelink2_guard']
    );
  }

  // 25. Cold-Soak Impedance & Regen Clamping (< 38 F)
  if (ambientF !== null && ambientF <= 38) {
    pushHyp(
      'cold_soak_impedance_drop',
      'Cold-Soak Impedance & Regen Clamp',
      'CAUTION',
      3.2,
      `At ${ambientF}°F, cell internal resistance rises 1.5-2.0x and LBC clamps regenerative braking to prevent lithium plating, cutting range 20-35%.`,
      [`Pack/ambient temp ${ambientF}°F (<=38°F cold band)`],
      ['Preheat cabin 15 min while plugged into L2 EVSE', 'Coast early since cold regen kW is capped'],
      ['thm_cold_bands', 'phy_regen_clamping_cold']
    );
  }

  // 26. PTC Resistive Cabin Heater Drain
  if (heaterW >= 1800) {
    pushHyp(
      'ptc_heater_range_drain',
      'High PTC Cabin Heater Draw',
      'CAUTION',
      3.3,
      `Cabin PTC heater is pulling ${(heaterW / 1000).toFixed(1)} kW, adding ~${Math.round(heaterW / Math.max(20, speedMph || 35))} Wh/mi burn.`,
      [`Live 0x54F heater draw ${heaterW} W`],
      ['Use seat + steering-wheel heaters (80-150 W) and lower HVAC setpoint to 64-66°F'],
      ['thm_ptc_vs_hp']
    );
  }

  // 27. Heat Pump Cold Lockout (< 18 F on SV/SL)
  if (ambientF !== null && ambientF < 18 && yr && yr >= 2013) {
    pushHyp(
      'heatpump_cold_lockout',
      'Sub-18°F Heat Pump PTC Fallback',
      'INFO',
      2.6,
      `Below ~14-18°F (${ambientF}°F), SV/SL hybrid heat pump locks out and falls back to 2-4 kW resistive PTC heating.`,
      [`Ambient ${ambientF}°F (<18°F heat-pump COP floor)`],
      ['Budget full resistive winter Wh/mi penalty below 18°F'],
      ['thm_ptc_vs_hp']
    );
  }

  // 28. Rapidgate CHAdeMO Thermal Throttling (>= 112 F)
  if (avgF !== null && avgF >= 112) {
    pushHyp(
      'rapidgate_thermal_throttle',
      'Rapidgate Thermal Throttling Zone',
      avgF >= 124 ? 'ALERT' : 'CAUTION',
      avgF >= 120 ? 3.9 : 3.3,
      `Pack temperature is ${avgF}°F (>=112°F); passive air cooling retains heat 10-14 hr and throttles CHAdeMO to ~18-22 kW.`,
      [`Pack average temp ${avgF}°F`],
      ['Unplug DCFC at 75-80% SOC where I²R heat spikes', 'Cruise at 55-60 mph between summer fast-charge stops'],
      ['chg_rapidgate_detail', 'thm_rapidgate_115f']
    );
  }

  // 29. Shunt Top-Balance Opportunity (Spread >= 40 mV at Rest)
  if (spread >= 40 && spread < 80) {
    pushHyp(
      'shunt_imbalance_top_bleed',
      'Moderate Cell Imbalance (>=40 mV)',
      'CAUTION',
      2.9,
      `Resting/light-load cell spread is ${spread} mV; passive 2106 bleed shunts (~10-15 mA) require full L2 top-offs to equalize.`,
      [`Cell voltage spread ${spread} mV`],
      ['Charge to 100% on L1/L2 and leave plugged in 1-2 hr past completion for 2-3 cycles'],
      ['res_spread_under20']
    );
  }

  // 30. High-SOC + Heat Calendar Aging Risk
  if (soc !== null && soc >= 88 && avgF !== null && avgF >= 88 && !isCharging) {
    pushHyp(
      'high_soc_heat_storage_aging',
      'High-SOC Warm Storage Aging',
      'INFO',
      2.5,
      `Holding ${soc}% SOC at ${avgF}°F accelerates cathode oxidation & SEI growth (~2.0%+/yr in Geotab fleet data).`,
      [`SOC ${soc}% parked at ${avgF}°F`],
      ['Avoid letting pack sit >80% SOC in >85°F heat; depart soon after 100% charge'],
      ['deg_extreme_soc', 'deg_arrhenius']
    );
  }

  // 31. Frequent High-Share DCFC Cycle Aging
  if (qc !== null && l1l2 !== null && (qc + l1l2) >= 40 && (qc / (qc + l1l2)) >= 0.35) {
    const ratioPct = Math.round((qc / (qc + l1l2)) * 100);
    pushHyp(
      'frequent_dcfc_cycle_aging',
      'High Lifetime DCFC Ratio (>35%)',
      'CAUTION',
      2.8,
      `Quick charges represent ${ratioPct}% of lifetime sessions (${qc} QC / ${l1l2} L1-L2); >40% DCFC raises fade toward ~3.0%/yr.`,
      [`DCFC share ${ratioPct}% (${qc} QC vs ${l1l2} AC)`],
      ['Prefer overnight L2 charging for routine daily use', 'Inspect Hx and Peak Load Sag closely on high-QC cars'],
      ['deg_dcfc_frequency', 'deg_geotab_2026']
    );
  }

  // 32. Faster-Than-Fleet Longitudinal SOH Slope
  if (sohSlope && sohSlope.status === 'FASTER_THAN_FLEET' && sohSlope.lossPctPerYr !== null) {
    pushHyp(
      'accelerated_soh_slope',
      'Above-Fleet Annual SOH Fade Rate',
      'CAUTION',
      3.0,
      `Measured pack fade (${sohSlope.lossPctPerYr}%/yr) exceeds Geotab baseline (${sohSlope.fleetBaselinePctPerYr}%/yr) by +${sohSlope.deltaVsFleet}%/yr.`,
      [`SOH slope -${sohSlope.lossPctPerYr}%/yr vs -${sohSlope.fleetBaselinePctPerYr}%/yr baseline`],
      ['Cap daily charge at 80% in warm months and minimize hot back-to-back DCFC'],
      ['deg_geotab_2026']
    );
  }

  // 33. Low Tire Pressure Rolling Resistance Drag (0x385 TPMS)
  if (tpmsPsi) {
    const vals = [tpmsPsi.fl, tpmsPsi.fr, tpmsPsi.rl, tpmsPsi.rr].filter(v => Number.isFinite(v) && v > 10);
    if (vals.length > 0 && Math.min(...vals) < 32) {
      pushHyp(
        'low_tire_psi_drag',
        'Low Tire Pressure Range Penalty',
        'CAUTION',
        2.7,
        `Lowest tire is ${Math.min(...vals).toFixed(1)} PSI (<32 PSI), increasing rolling resistance Crr and cutting range 4-8%.`,
        [`0x385 TPMS min ${Math.min(...vals).toFixed(1)} PSI (target 36-38 PSI cold)`],
        ['Inflate all 4 tires to 36-38 PSI cold for optimal Leaf efficiency & shoulder wear'],
        ['phy_tire_psi_drag']
      );
    }
  }

  // 34. High-Speed Cubic Aero Drag Burn (>= 67 mph)
  if (speedMph >= 67) {
    pushHyp(
      'high_speed_aero_burn',
      'High-Speed Cubic Aero Burn (>=67 mph)',
      'INFO',
      2.6,
      `Cruising at ${Math.round(speedMph)} mph burns ~28-35% more aero power than 55 mph (P_aero ~ v³).`,
      [`Speed ${Math.round(speedMph)} mph`],
      ['Drop cruise from 68 -> 56 mph if arrival SOC buffer falls below 15%'],
      ['phy_aero_v3', 'phy_speed_curve_35_75']
    );
  }

  // 35. Steep Uphill Grade Climb Buffer
  if (gradePct >= 3.5) {
    pushHyp(
      'steep_grade_climb_buffer',
      'Sustained Uphill Climb Load',
      'INFO',
      2.5,
      `Climbing +${gradePct.toFixed(1)}% grade adds ~0.50 kWh per 1,000 ft elevation gain (~55-65% recoverable descending).`,
      [`Grade +${gradePct.toFixed(1)}%`],
      ['Maintain >=15% SOC crest buffer so cell sag does not trip Turtle near summit'],
      ['phy_grade_climb_math']
    );
  }

  // 36. Severe Degraded Commuter Pack (< 50% SOH)
  if (soh !== null && soh < 50) {
    pushHyp(
      'degraded_commuter_pack',
      'Severely Degraded Pack (<50% SOH)',
      'ALERT',
      3.7,
      `At ${soh}% SOH (~4/12 bars or fewer), internal resistance doubles and usable energy suits short local commutes only.`,
      [`SOH ${soh}% (<50% commuter threshold)`],
      ['Drive in ECO <=55 mph, preheat on wall power, and keep 15-20% reserve before hills'],
      ['deg_geotab_2026', 'res_turtle_floor']
    );
  }

  // 37. NHTSA Recall Pack-Replacement Trigger DTCs (P4A38 / P5A22)
  if (hasDtc('P4A38') || hasDtc('P5A22')) {
    const trigCodes = dtcs.filter(c => c.startsWith('P4A38') || c.startsWith('P5A22')).join(', ');
    pushHyp(
      'recall_pack_trigger_p4a38',
      'NHTSA Recall Warranty Pack Trigger (P4A38/P5A22)',
      'CRITICAL',
      5.0,
      `Active recall diagnostic code (${trigCodes}) flags internal lithium-deposit overheat signature under NHTSA 24V-700 / 25V-655 — DO NOT CLEAR before Nissan dealer inspection (qualifies for free warranty battery replacement).`,
      [`Active recall trigger DTC: ${trigCodes}`],
      ['DO NOT clear DTCs — clearing erases freeze-frame proof required for free dealer pack replacement', 'Avoid CHAdeMO fast charging and schedule Nissan recall service immediately'],
      ['rec_25v655', 'rec_p4a38_trigger', 'rec_24v700']
    );
  }

  // 38. Masked / Open 96-Cell Sense Tap (0xFFFF / out-of-range cell channel)
  if (Number(ctx.maskedCellCount || 0) > 0) {
    pushHyp(
      'cell_sense_tap_masked',
      'LBC Cell-Sense Tap Open / Masked (0xFFFF)',
      'CRITICAL',
      4.55,
      `${ctx.maskedCellCount} cell voltage channel(s) returned out-of-range/0xFFFF values, indicating an open balance fuse, corroded tap pin, or failed LBC sense ASIC rather than normal aging.`,
      [`${ctx.maskedCellCount} masked/invalid cell channel(s) in 96-cell scan`],
      ['Check for paired P3049-P3062 LBC sense codes', 'Inspect cell-sense harness connector and tap fuses before condemning cells'],
      ['dtc_p3049_asic1', 'dtc_p3061_sense']
    );
  }

  // Legacy short-ID aliases preserved in sort tie-break; sort descending by log-odds score
  hyps.sort((a, b) => b.score - a.score);
  return hyps;
}

const DO_NOT_CLEAR_PATTERNS = [
  { re: /^(?:P4A38|P5A22)/, reason: 'NHTSA 24V-700 / 25V-655 warranty pack-replacement proof — do NOT clear before dealer visit' },
  { re: /^(?:P0AA6|P312F)/, reason: 'HV chassis isolation leakage — isolate leaking HV load (PTC/AC/harness) before clearing' },
  { re: /^P31E7|^P31E8/, reason: 'HV safety interlock open — verify orange MSD plug / PDM cover latch first' }
];

const BROWNOUT_GHOST_RE = /^(?:U1000|U1001|U0100|U0101|U0111|C1109|C118C|B29C0)/;

/**
 * Multi-ECU DTC Root-Cause Cascade Triage:
 * Separates primary root-cause faults from 12V low-voltage CAN cascade ghosts (U1000 / C1109)
 * and flags do-not-clear warranty/safety codes (P4A38, P5A22, P0AA6, P312F).
 */
export function triageMultiEcuDtcs(activeDtcs = [], ctx = {}) {
  const list = (Array.isArray(activeDtcs) ? activeDtcs : [])
    .map((d) => {
      if (typeof d === 'string') {
        const code = d.trim().toUpperCase();
        return code ? { code, baseCode: code.split('-')[0], ecu: 'ECU', status: 'ACTIVE', desc: '' } : null;
      }
      const code = String(d?.code || '').trim().toUpperCase();
      if (!code) return null;
      return {
        code,
        baseCode: String(d?.baseCode || code.split('-')[0]).toUpperCase(),
        ecu: String(d?.ecu || 'ECU'),
        status: String(d?.status || 'ACTIVE'),
        desc: String(d?.desc || '')
      };
    })
    .filter(Boolean);

  if (list.length === 0) {
    return {
      totalCount: 0,
      severity: 'CLEAR',
      affectedEcus: [],
      is12vCascade: false,
      rootCauses: [],
      secondaryGhosts: [],
      doNotClearCodes: [],
      summary: 'No active DTCs stored.'
    };
  }

  const volt12V = ctx.volt12V !== null && ctx.volt12V !== undefined && Number.isFinite(Number(ctx.volt12V))
    ? Number(ctx.volt12V)
    : null;
  const affectedEcus = [...new Set(list.map(d => d.ecu))];
  const doNotClearCodes = [];
  const rootCauses = [];
  const secondaryGhosts = [];

  const ghostCandidates = list.filter(d => BROWNOUT_GHOST_RE.test(d.baseCode));
  const nonGhostHard = list.filter(d => !BROWNOUT_GHOST_RE.test(d.baseCode));
  const is12vCascade = Boolean(
    (volt12V !== null && volt12V < 12.1 && ghostCandidates.length >= 1) ||
    (ghostCandidates.length >= 2 && (volt12V === null || volt12V < 12.4))
  );

  for (const d of list) {
    for (const rule of DO_NOT_CLEAR_PATTERNS) {
      if (rule.re.test(d.baseCode)) {
        doNotClearCodes.push({ code: d.code, ecu: d.ecu, reason: rule.reason });
        break;
      }
    }
    if (is12vCascade && BROWNOUT_GHOST_RE.test(d.baseCode)) {
      secondaryGhosts.push(d);
    } else {
      rootCauses.push(d);
    }
  }

  if (is12vCascade) {
    rootCauses.unshift({
      code: '12V-AUX',
      baseCode: '12V-AUX',
      ecu: '12V Bus',
      status: 'ROOT_CAUSE',
      desc: volt12V !== null
        ? `12V auxiliary brownout (${volt12V.toFixed(1)} V < 12.1 V) triggering ${secondaryGhosts.length} CAN/ABS ghost code(s)`
        : `Probable 12V auxiliary sag triggering ${secondaryGhosts.length} multi-ECU U1000/C1109 ghost code(s)`
    });
  }

  let severity = 'CAUTION';
  if (doNotClearCodes.length > 0 || nonGhostHard.some(d => /^P(?:0AA6|312F|31E[78]|33E[78]|3102|30FD|0A9[04]|4A38|5A22)/.test(d.baseCode))) {
    severity = 'CRITICAL';
  } else if (is12vCascade || nonGhostHard.length > 0) {
    severity = 'ALERT';
  }

  const parts = [];
  if (doNotClearCodes.length > 0) {
    parts.push(`DO NOT CLEAR ${doNotClearCodes.map(x => x.code).join(', ')} (${doNotClearCodes[0].reason})`);
  }
  if (is12vCascade) {
    parts.push(`12V brownout root cause${volt12V !== null ? ` (${volt12V.toFixed(1)} V)` : ''} explains ${secondaryGhosts.length} ghost code(s): ${secondaryGhosts.map(g => `${g.code}/${g.ecu}`).slice(0, 4).join(', ')}`);
  } else {
    parts.push(`Primary DTC(s): ${rootCauses.map(r => `${r.code} (${r.ecu})`).slice(0, 4).join(', ')}`);
  }

  return {
    totalCount: list.length,
    severity,
    affectedEcus,
    is12vCascade,
    rootCauses,
    secondaryGhosts,
    doNotClearCodes,
    summary: parts.join('; ')
  };
}

/**
 * Composite 0-100 BMS Tamper & Used-Buyer Forensic Audit Scorer:
 * Combines SOH-vs-Hx divergence, Peak Load Sag vs SOH, Odometer-vs-Charge-Count ratio,
 * VIN-vs-FrameLen pack swap verification, and active recall/pack fault codes.
 */
export function evaluateBmsFraudAudit(ctx = {}) {
  const soh = ctx.soh !== null && ctx.soh !== undefined && Number.isFinite(Number(ctx.soh)) ? Number(ctx.soh) : null;
  const hx = ctx.hx !== null && ctx.hx !== undefined && Number.isFinite(Number(ctx.hx)) ? Number(ctx.hx) : null;
  const spread = Math.max(Number(ctx.spread || 0), Number(ctx.peakSpread || 0));
  const peakAmps = Number(ctx.peakSpreadAmps ?? Math.abs(ctx.amps ?? 0));
  const odoKm = ctx.odoKm !== null && ctx.odoKm !== undefined && Number.isFinite(Number(ctx.odoKm)) ? Number(ctx.odoKm) : null;
  const qc = ctx.qc !== null && ctx.qc !== undefined && Number.isFinite(Number(ctx.qc)) ? Number(ctx.qc) : null;
  const l1l2 = ctx.l1l2 !== null && ctx.l1l2 !== undefined && Number.isFinite(Number(ctx.l1l2)) ? Number(ctx.l1l2) : null;
  const yr = ctx.vehicleYear ? Number(ctx.vehicleYear) : null;
  const frameLen = ctx.frameLen ? Number(ctx.frameLen) : null;
  const dtcs = (ctx.activeDtcs || []).map(d => String(typeof d === 'string' ? d : d?.code || '').toUpperCase());

  let riskScore = 0;
  const flags = [];

  // Vector 1: SOH vs Hx Conductance Divergence (strongest BMS reset signature)
  if (soh !== null && hx !== null) {
    const gap = Math.round((soh - hx) * 10) / 10;
    if ((soh > 85 && hx < 65) || (soh >= 80 && gap >= 28)) {
      riskScore += 45;
      flags.push({ id: 'soh_hx_tamper', severity: 'CRITICAL', points: 45, detail: `SOH ${soh}% vs Hx ${hx}% (+${gap} pt divergence — classic BMS capacity reset)` });
    } else if (soh >= 78 && gap >= 18) {
      riskScore += 24;
      flags.push({ id: 'soh_hx_elevated_gap', severity: 'ALERT', points: 24, detail: `SOH ${soh}% outpaces Hx ${hx}% by +${gap} pts (elevated internal resistance)` });
    }
  }

  // Vector 2: High Reported SOH + Heavy Load Voltage Sag
  if (soh !== null && soh >= 80 && spread >= 80 && (peakAmps === 0 || peakAmps <= 95)) {
    riskScore += 32;
    flags.push({ id: 'hidden_weak_cell_sag', severity: 'CRITICAL', points: 32, detail: `${spread} mV cell sag despite ${soh}% reported SOH (hidden weak module)` });
  } else if (soh !== null && soh >= 82 && spread >= 50) {
    riskScore += 18;
    flags.push({ id: 'moderate_sag_high_soh', severity: 'CAUTION', points: 18, detail: `${spread} mV cell spread is high for ${soh}% SOH` });
  }

  // Vector 3: Odometer vs Lifetime Charge Counter Reset
  if (odoKm !== null && odoKm >= 25000 && (qc !== null || l1l2 !== null)) {
    const totalChg = (qc || 0) + (l1l2 || 0);
    const minExpected = Math.floor(odoKm / 350);
    if (totalChg < minExpected) {
      riskScore += 24;
      flags.push({ id: 'odo_charge_reset', severity: 'ALERT', points: 24, detail: `Only ${totalChg} charges at ${Math.round(odoKm).toLocaleString()} km (expected >=${minExpected})` });
    }
  }

  // Vector 4: Pack Transplant / Frame Length Mismatch (advisory — verify paperwork & CAN bridge)
  if (yr && yr <= 2017 && frameLen === 53) {
    riskScore += 12;
    flags.push({ id: 'pack_swap_ze1', severity: 'INFO', points: 12, detail: `MY ${yr} VIN with 53-byte ZE1 (40/62 kWh) LBC frame — verify swap documentation & CAN bridge` });
  } else if (yr && yr <= 2015 && frameLen === 43) {
    riskScore += 10;
    flags.push({ id: 'pack_swap_30kwh', severity: 'INFO', points: 10, detail: `MY ${yr} VIN with 43-byte 30 kWh LBC frame — verify donor pack & NTB18-039 firmware` });
  }

  // Vector 5: Severe Pack/Recall Fault Codes
  const severeFaults = dtcs.filter(c => /^(?:P33E7|P33E8|P0AA6|P312F|P4A38|P5A22)/.test(c));
  if (severeFaults.length > 0) {
    riskScore += 35;
    flags.push({ id: 'severe_hv_dtc', severity: 'CRITICAL', points: 35, detail: `Active HV/pack fault code(s): ${severeFaults.join(', ')}` });
  } else if (yr && yr >= 2019 && yr <= 2022) {
    riskScore += 10;
    flags.push({ id: 'open_recall_check', severity: 'CAUTION', points: 10, detail: `MY ${yr} falls in NHTSA 24V-700 / 25V-655 window — confirm dealer software remedy by VIN` });
  }

  riskScore = Math.max(0, Math.min(100, Math.round(riskScore)));
  const verdict = riskScore >= 65
    ? 'LIKELY_TAMPERED'
    : (riskScore >= 40 ? 'HIGH_RISK' : (riskScore >= 20 ? 'CAUTION' : 'PASS'));

  const fairPriceAdvice = verdict === 'LIKELY_TAMPERED'
    ? 'Walk away or price strictly by Hx & load-sag condition (expect a 15-30% true-SOH drop within 2-4 weeks of driving).'
    : (verdict === 'HIGH_RISK'
      ? 'Perform a 30 A acceleration pull at <=35% SOC and verify dealer records before buying.'
      : (verdict === 'CAUTION'
        ? 'Verify flagged item(s) and check full 6-ECU DTC scan before closing.'
        : 'Pack telemetry is consistent across SOH, Hx, cell balance, and counters.'));

  const summary = flags.length > 0
    ? `BMS Audit ${verdict} (${riskScore}/100): ${flags.slice(0, 3).map(f => f.detail).join('; ')}`
    : `BMS Audit PASS (0/100): Telemetry consistent across SOH, Hx, and cell balance.`;

  return {
    riskScore,
    verdict,
    flags,
    summary,
    fairPriceAdvice
  };
}
