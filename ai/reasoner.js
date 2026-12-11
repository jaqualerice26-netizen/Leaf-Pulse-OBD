// LeafPulse v11.0.14 — Multi-Turn Reasoning Cortex, Subsystem Power-Rail Graph & Pack-Aware Chemistry

export const SUBSYSTEM_SPECS = {
  seat_heaters: {
    name: 'Heated Seats & Steering Wheel',
    rail: '12V auxiliary bus (supplied by the HV pack via the DC-DC converter in READY)',
    watts: '80–150 W total (~45–60 W per seat + ~35 W wheel)',
    readyBehavior: 'In READY mode, the DC-DC converter steps ~360 V HV down to 13.4–14.4 V to supply them, so net energy ultimately comes from the HV pack.',
    offBehavior: 'If used briefly in Accessory without READY, draw pulls straight from the 12V battery; in READY it costs <2–3% range vs 25%+ for PTC cabin heat.'
  },
  ptc_heater: {
    name: 'PTC Cabin Heater',
    rail: 'Direct 360–400 V High-Voltage (HV) pack (blower fan runs on 12V)',
    watts: '2.0–5.0 kW surge / 1.5–2.5 kW steady (ZE0 resistive liquid heater)',
    readyBehavior: 'Draws directly from the HV traction bus (~6–14 A at 360 V); only disabled in Accessory/OFF because HV contactors must be closed.',
    offBehavior: 'Uses ~15–25x more HV power than 12V seat/wheel heaters — preheat on wall plug to save winter miles.'
  },
  heat_pump: {
    name: 'Hybrid Heat Pump HVAC',
    rail: 'Direct 360–400 V High-Voltage (HV) compressor (controls & blower on 12V)',
    watts: '0.8–1.5 kW steady above ~20°F (falls back to PTC resistance below 14–20°F)',
    readyBehavior: 'Standard on 2013+ SV/SL trims; cuts winter heating burn roughly 40–55% vs ZE0 pure PTC.',
    offBehavior: 'HV contactors must be closed (READY or plugged charging preheat) to operate.'
  },
  ac_compressor: {
    name: 'HV A/C Compressor',
    rail: 'Direct 360–400 V High-Voltage (HV) inverter-driven compressor (cabin blower on 12V)',
    watts: '0.5–1.8 kW depending on ambient sun load & cabin delta',
    readyBehavior: 'Powered straight from the HV pack via dedicated inverter; minimal range hit (~5–8%) in normal 80–90°F weather.',
    offBehavior: 'A/C cannot chill in 12V Accessory mode because it requires HV contactor closure.'
  },
  blower_fan: {
    name: 'HVAC Cabin Blower Fan',
    rail: '12V auxiliary bus (backed by HV DC-DC converter in READY)',
    watts: '40–220 W depending on fan speed',
    readyBehavior: 'Runs on 12V even with climate compressor OFF; negligible range penalty (~0.2–0.5 mi/hr) when PTC/A/C is off.',
    offBehavior: 'Can run directly off the 12V battery in Accessory/ON — avoid leaving fan high while parked OFF.'
  },
  obc_charger: {
    name: 'Onboard Charger (OBC / PDM)',
    rail: 'Bridges AC EVSE (120V/240V) -> HV pack (400 V) + maintains 12V via DC-DC',
    watts: '1.44 kW (L1 120V) · 3.6 kW (ZE0) · 6.6 kW (AZE0/ZE1 L2)',
    readyBehavior: 'HV charge control boards wake on 12V pilot signal first — a dead 12V (<11 V) prevents L1/L2 charging from starting.',
    offBehavior: 'Trunk-mounted on 2011–12 ZE0; moved under-hood into PDM stack on 2013+ AZE0/ZE1.'
  },
  chademo: {
    name: 'CHAdeMO DC Fast Charge Port',
    rail: 'Direct DC path from external EVSE -> 360–400 V HV pack (12V powers contactors/ECU)',
    watts: 'Up to 50 kW (24/30/40 kWh) or 70–100 kW peak (62 kWh Plus)',
    readyBehavior: 'Bypassing the OBC, the station regulates voltage directly onto the HV bus while LBC reports SOC/temp limits over CAN.',
    offBehavior: 'Always relies on a healthy 12V bus to latch the HV fast-charge contactors.'
  },
  dcdc_converter: {
    name: 'HV-to-12V DC-DC Converter',
    rail: 'Steps 360–400 V HV traction pack down to 13.0–14.4 V to charge & run the 12V bus',
    watts: 'Up to ~1.5–1.8 kW 12V output (~110–130 A max)',
    readyBehavior: 'Eliminates a belt alternator: anytime the Leaf is in READY (or actively HV charging), DC-DC powers all 12V accessories and recharges the 12V AGM/lead-acid battery.',
    offBehavior: 'In IGN ON (brake off) or OFF, DC-DC output drops/sleeps so the 12V battery carries every 12V load alone.'
  },
  brake_booster: {
    name: 'Electro-Hydraulic Brake Booster',
    rail: '12V auxiliary bus (supplied by HV DC-DC converter in READY)',
    watts: '150–450 W peak during pump pressurization',
    readyBehavior: 'High-draw 12V safety load — weak 12V batteries frequently trigger C1109/U1000 brake warnings before press-to-READY completes.',
    offBehavior: 'Pressurizes when opening driver door / pressing brake pedal strictly off the 12V battery.'
  },
  lights_infotainment: {
    name: 'Headlights, Screen, Infotainment & 12V Outlets',
    rail: '12V auxiliary bus (backed by HV DC-DC converter in READY)',
    watts: '50–250 W combined (~0.1–0.25 kW)',
    readyBehavior: 'Supplied continuously via DC-DC converter from the HV pack in READY (~13.4–14.4 V); practically zero impact on driving range (<1%).',
    offBehavior: 'Running accessories with the car OFF/Accessory drains only the small 12V Group 51R battery.'
  },
  traction_motor: {
    name: 'EM57/EM61 Traction Motor & Inverter',
    rail: 'Direct 360–400 V High-Voltage (HV) pack',
    watts: '80 kW (24/30 kWh) · 110 kW (40 kWh) · 160 kW (62 kWh Plus)',
    readyBehavior: 'Three-phase AC inverter draws directly from HV bus during acceleration and feeds regen back above ~5 mph.',
    offBehavior: 'Control logic runs on 12V IGN; HV contactors remain open unless READY.'
  }
};

export const PACK_CHEMISTRY_PROFILES = {
  ze0_24: {
    name: '2011–2012 ZE0 24 kWh',
    chemistry: 'Gen-1 LMO/NCA (Lithium Manganese Oxide with Nickel Cobalt Aluminum additive)',
    architecture: '48 laminated pouch modules (2P2S per module = 192 cells in 96S2P), ~66 Ah new, 3.75 V nominal/cell',
    notes: [
      'Early 2011–12 LMO chemistry tolerates cold well but loses capacity rapidly in sustained >85–95°F heat without active liquid cooling.',
      'Some ZE0 cars later received Nissan warranty replacement packs (~2014–2017 Lizard chemistry) with much slower heat fade.'
    ]
  },
  aze0_24: {
    name: '2013–2017 AZE0 24 kWh',
    chemistry: 'LMO/NCA (2013–early 2014) or Heat-Resistant "Lizard" LMO/NMC blend (mid-2014/2015–17)',
    architecture: '48 pouch modules (96S2P = 192 cells), ~66 Ah new, ~21.3 kWh usable, 3.75 V nominal',
    notes: [
      'Mid-2014 ("Lizard") cells added heat-stabilizing electrolyte additives that roughly halved calendar fade in warm climates vs 2011–12 ZE0.',
      'All 2013–17 24 kWh Leafs are passively air-cooled; check VIN build date (04/2014+) or Hx/SOH slope to confirm Lizard endurance.'
    ]
  },
  aze0_30: {
    name: '2016–2017 AZE0 30 kWh',
    chemistry: 'Higher-density NCM/LMO lithium-ion laminated pouch cells',
    architecture: '48 modules (96S2P = 192 cells), ~79.5–80 Ah new, ~27.5 kWh usable',
    notes: [
      'Requires NTB18-039 BMS firmware update — pre-update firmware over-reported degradation and caused premature capacity bar drops.',
      'Eligible 30 kWh packs failing warranty thresholds were commonly replaced by Nissan with 40 kWh packs (53-byte 2101 frame).'
    ]
  },
  ze1_40: {
    name: '2018+ ZE1 40 kWh',
    chemistry: 'NMC 523 (Nickel Manganese Cobalt, high-energy pouch chemistry)',
    architecture: '24 modules / 192 cells (2P96S), ~115 Ah new, ~36–37 kWh usable, 3.65 V nominal/cell',
    notes: [
      'Higher thermal mass slows passive heat loss; repeated consecutive CHAdeMO L3 charges in summer can trigger Rapidgate thermal throttling.',
      'MY 2019–22 40 kWh units are covered by NHTSA recalls 24V-700 / 25V-655 (L3 lithium-deposit overheat protection).'
    ]
  },
  ze1_62: {
    name: '2019+ ZE1 Plus 62 kWh',
    chemistry: 'High-Nickel NMC 622 / 712 laminated pouch cells',
    architecture: '288 cells in 3P96S (mixed 4S3P / 7S3P / 9S3P blocks), ~176 Ah new, ~56–59 kWh usable',
    notes: [
      'Higher pack voltage window (up to ~403 V full) + 3-parallel cell groups deliver up to 160 kW drive & 70–100 kW CHAdeMO peak.',
      'Monitor NHTSA 25V-655 / 24V-700 recall compliance before fast charging MY 2019–22 packs.'
    ]
  }
};

export function detectSubsystemInQuery(ql = '') {
  if (/\b(seat heat\w*|heated seat\w*|steering wheel heat\w*|heated steering|seat warmer\w*)\b/.test(ql)) return 'seat_heaters';
  if (/\b(ptc|resistive heat\w*|liquid heat\w*|cabin heat\w*|defrost)\b/.test(ql)) return 'ptc_heater';
  if (/\b(heat pump|hybrid heat)\b/.test(ql)) return 'heat_pump';
  if (/\b(a\/c|air condition\w*|ac compressor|cooling compressor)\b/.test(ql)) return 'ac_compressor';
  if (/\b(blower|vent fan|cabin fan)\b/.test(ql)) return 'blower_fan';
  if (/\b(dc[\s-]?dc|dcdc|alternator|charges? (?:the )?12v)\b/.test(ql)) return 'dcdc_converter';
  if (/\b(obc|onboard charg\w*|pdm|j1772|evse|l1|l2|level 1|level 2)\b/.test(ql)) return 'obc_charger';
  if (/\b(chademo|fast charg\w*|quick charg\w*|dcfc|l3)\b/.test(ql)) return 'chademo';
  if (/\b(brake booster|abs pump|ecb|brake pump)\b/.test(ql)) return 'brake_booster';
  if (/\b(headlight\w*|headlamp\w*|radio|stereo|infotainment|nav|screen|wiper\w*|usb)\b/.test(ql)) return 'lights_infotainment';
  if (/\b(traction motor|drive motor|em57|em61|inverter)\b/.test(ql)) return 'traction_motor';
  return null;
}

export function isPowerRailQuestion(ql = '', hasLastSubsystem = false) {
  if (/\b(from .*12v|12v or (?:the )?(?:hv|high)|(?:hv|high[\s-]?volt\w*) or (?:the )?12v|which battery|powered (?:by|from)|run(?:s)? (?:off|on|from)|draw(?:s)? from)\b/.test(ql)) {
    return true;
  }
  if (hasLastSubsystem && ql.split(/\s+/).length <= 10 && /\b(hv|high[\s-]?volt\w*|12v|12[\s-]?volt)\b/.test(ql) && !/\b(fault|dtc|code|dead|bad|weak|replace|test|low)\b/.test(ql)) {
    return true;
  }
  return false;
}

export function isChemistryQuestion(ql = '') {
  const mentionsLeafOrBattery = /\b(battery|batteries|pack|cells?|leaf|nissan|ze0|aze0|ze1|kwh|lmo|nmc|lizard|pouch|cathode|anode)\b/.test(ql);
  if (!mentionsLeafOrBattery) return false;
  if (/\b(chemistry|cathode|anode|made of|chemical|composition|materials?|lmo|nmc|lizard|pouch cell)\b/.test(ql)) {
    return !/\b(spread|sag|mv|dtc|fault|tamper|reset)\b/.test(ql);
  }
  return false;
}

export function isLifespanQuestion(ql = '') {
  const asksDurationOrEnd = /\b(how (?:many years|long)|years? left|years? remaining|lifespan|longevity|how much longer|last (?:for|me|another)?|when (?:do you estimate|will)|so low (?:that )?i can(?:'|’)t use|unusable|too degraded to (?:use|drive)|end of (?:useful )?life|retire)\b/.test(ql);
  const mentionsPack = /\b(battery|pack|cell|leaf|ev|last|years?|degrad\w*|soh|car)\b/.test(ql);
  if (asksDurationOrEnd && mentionsPack) {
    return !/\b(12v|aux|wiper|tire|brake)\b/.test(ql);
  }
  return false;
}

function inferPackProfile(liveCtx = {}, slots = {}) {
  const snap = liveCtx.snap || null;
  const specId = slots?.spec?.id || snap?.spec?.id || liveCtx.packId || null;
  if (specId && PACK_CHEMISTRY_PROFILES[specId]) return { id: specId, prof: PACK_CHEMISTRY_PROFILES[specId], liveMatched: Boolean(snap) };
  const yr = liveCtx.vehicleYear || slots?.year || null;
  if (yr) {
    if (yr <= 2012) return { id: 'ze0_24', prof: PACK_CHEMISTRY_PROFILES.ze0_24, liveMatched: Boolean(snap) };
    if (yr <= 2015) return { id: 'aze0_24', prof: PACK_CHEMISTRY_PROFILES.aze0_24, liveMatched: Boolean(snap) };
    if (yr <= 2017) return { id: 'aze0_30', prof: PACK_CHEMISTRY_PROFILES.aze0_30, liveMatched: Boolean(snap) };
    if (yr >= 2019 && (snap?.spec?.id === 'ze1_62' || slots?.packKwh === 62)) return { id: 'ze1_62', prof: PACK_CHEMISTRY_PROFILES.ze1_62, liveMatched: Boolean(snap) };
    if (yr >= 2018) return { id: 'ze1_40', prof: PACK_CHEMISTRY_PROFILES.ze1_40, liveMatched: Boolean(snap) };
  }
  return null;
}

export function evaluateReasoningCortex({ query = '', ql = '', liveCtx = {}, slots = {}, convState = {} } = {}) {
  const detectedSubsystem = detectSubsystemInQuery(ql);
  const snap = liveCtx.snap || null;
  const v12 = liveCtx.volt12V ?? null;

  // 1) Power-Rail Reasoning (HV traction battery vs 12V auxiliary rail + multi-turn follow-up resolution)
  if (isPowerRailQuestion(ql, Boolean(convState.lastSubsystem))) {
    const subKey = detectedSubsystem || convState.lastSubsystem || 'dcdc_converter';
    const sub = SUBSYSTEM_SPECS[subKey] || SUBSYSTEM_SPECS.dcdc_converter;
    const bullets = [
      `Draw & Architecture: ${sub.watts}. ${sub.readyBehavior}`,
      sub.offBehavior
    ];
    if (v12 !== null && Number.isFinite(v12) && v12 < 12.1 && subKey !== 'dcdc_converter') {
      bullets.push(`Live 12V Check: your 12V aux currently reads ${v12.toFixed(1)} V (<12.1 V) — verify READY/DC-DC steps it up to >=13.2 V or service the 12V AGM.`);
    }
    return {
      handled: true,
      detectedSubsystem: subKey,
      answer: {
        headline: `${sub.name}: runs on ${sub.rail}.`,
        bullets: bullets.slice(0, 3),
        actions: [{ label: 'Open Power Flow', cmd: 'tab:power' }],
        sourceIds: ['nissan_aze0_fsm', 'leafspy_pro_can'],
        tool: 'Subsystem Rail Reasoner'
      }
    };
  }

  // 2) Pack-Aware Chemistry & Cell Construction Reasoner
  if (isChemistryQuestion(ql)) {
    const inferred = inferPackProfile(liveCtx, slots);
    if (inferred) {
      const { prof, liveMatched } = inferred;
      const prefix = liveMatched ? `Your ${prof.name}` : prof.name;
      const bullets = [
        `Architecture: ${prof.architecture}.`,
        ...prof.notes
      ];
      if (snap && snap.soh !== null && snap.soh !== undefined) {
        bullets.splice(1, 0, `Current state: ${snap.soh}% SOH${snap.hx !== null ? ` · Hx ${snap.hx}%` : ''}${snap.spread !== null ? ` · ${snap.spread} mV spread` : ''}.`);
      }
      return {
        handled: true,
        detectedSubsystem: 'pack_chemistry',
        answer: {
          headline: `${prefix} uses ${prof.chemistry}.`,
          bullets: bullets.slice(0, 3),
          actions: [{ label: 'Open 96-Cell Map', cmd: 'tab:cells' }],
          sourceIds: ['pushevs_24v30', 'recurrent_leaf_guide', 'nissan_ze0_fsm'],
          tool: 'Pack Chemistry Reasoner'
        }
      };
    }
  }

  // 3) Pack Lifespan & Remaining Useful Years Estimator
  if (isLifespanQuestion(ql)) {
    const inferred = inferPackProfile(liveCtx, slots) || { id: 'ze0_24', prof: PACK_CHEMISTRY_PROFILES.ze0_24, liveMatched: Boolean(snap) };
    const { id: packId, prof, liveMatched } = inferred;
    if (liveMatched && snap && snap.soh !== null && snap.soh !== undefined) {
      const yr = liveCtx.vehicleYear || (packId === 'ze0_24' ? 2012 : (packId.startsWith('aze0') ? 2015 : 2019));
      const age = Math.max(1, new Date().getFullYear() - yr);
      const isBalanced = snap.spread === null || snap.spread <= 30;
      const avgLossPerYr = Math.round(((100 - snap.soh) / age) * 10) / 10;
      // Late-life Leaf fade stabilizes slower than initial hot-climate years unless a cell group diverges (>60 mV)
      const projectedAnnualLoss = snap.soh < 50 ? 2.0 : 2.3;
      const usableFloorSoh = 25;
      const lowYrs = Math.max(1, Math.floor((snap.soh - usableFloorSoh) / (projectedAnnualLoss + 0.8)));
      const highYrs = Math.max(lowYrs + 1, Math.ceil((snap.soh - usableFloorSoh) / Math.max(1.2, projectedAnnualLoss - 0.5)));
      const fullMilesNow = Math.round((snap.soh / 100) * (packId === 'ze1_62' ? 220 : packId === 'ze1_40' ? 148 : packId === 'aze0_30' ? 107 : 80));

      const headline = snap.soh <= 28
        ? `At ${snap.soh}% SOH (~${fullMilesNow} mi full), your ${prof.name} is already in late-life territory — expect ~1–3 more years for short errands if cells stay balanced.`
        : isBalanced
          ? `Realistically ~${lowYrs}–${highYrs} more years of reliable short-trip use on your ${prof.name} (currently ${snap.soh}% SOH, tight ${snap.spread ?? '--'} mV spread).`
          : `Watch closely: ${snap.spread} mV spread at ${snap.soh}% SOH means one weak cell group limits real lifespan more than average fade (~1–${lowYrs} yrs unless rebalanced/swapped).`;

      const bullets = [
        `Degradation Pace: ~${avgLossPerYr}%/yr historical average over ${age} yrs; late-life slope typically tapers to ~1.5–2.5%/yr unless a single cell diverges (>60 mV under load).`,
        isBalanced
          ? `Balance Health: Your ${snap.spread ?? '--'} mV spread${snap.hx !== null ? ` & ${snap.hx}% Hx` : ''} show all 96 cells aging evenly together (~${fullMilesNow} mi city range on full charge) — balanced old packs usually outlast sudden-failure expectations.`
          : `Cell-Spread Risk: Monitor peak acceleration sag at low SOC (<25%); high spread trips premature Turtle Mode before calendar fade does.`,
        `How to Stretch It Further: Keep heat exposure low in summer (avoid sitting at 100% SOC above 85°F), favor L1/L2 over back-to-back fast charges, and keep your 12V battery healthy.`
      ];
      return {
        handled: true,
        detectedSubsystem: 'pack_lifespan',
        answer: {
          headline,
          bullets,
          actions: [{ label: 'Open 96-Cell Map', cmd: 'tab:cells' }, { label: 'Check BMS Audit', cmd: 'act:pdf' }],
          sourceIds: ['geotab_2026_ev', 'recurrent_leaf_guide', 'nissan_ze0_fsm'],
          tool: 'Pack Longevity Estimator'
        }
      };
    }

    return {
      handled: true,
      detectedSubsystem: 'pack_lifespan',
      answer: {
        headline: 'Nissan Leaf packs typically deliver 10–18 years of useful service — the limiter is pack temperature & cell balance, not a sudden calendar timer.',
        bullets: [
          'Gen-1 (2011–12 ZE0) packs in hot climates fade fastest (~3–6%/yr early), yet balanced packs commonly keep running 12–15+ years as 25–45 mile city commuters.',
          'Mid-2014–17 ("Lizard") & 2018+ ZE1 (40/62 kWh) packs hold ~2%/yr fleet average loss and routinely run 15+ years when kept out of extreme summer fast-charge heat.',
          'Connect your OBD scanner or tell me your Leaf year & SOH% (e.g. "2012 Leaf 38% SOH") and I’ll calculate your exact remaining years.'
        ],
        actions: [{ label: 'Connect OBD Scanner', cmd: 'act:connect' }],
        sourceIds: ['geotab_2026_ev', 'recurrent_leaf_guide'],
        tool: 'Pack Longevity Estimator'
      }
    };
  }

  return {
    handled: false,
    detectedSubsystem: detectedSubsystem || (isChemistryQuestion(ql) ? 'pack_chemistry' : null),
    answer: null
  };
}
