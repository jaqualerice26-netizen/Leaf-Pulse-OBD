#!/usr/bin/env node
// Compiles /ai/models/leaf-library.txt (~2.3 - 2.9 MB) from:
//   1. Curated pure-text modules (/ai/corpus/*.txt)
//   2. Structured JSON Knowledge Base cards (/ai/kb/01-*.json .. 14-*.json), deduplicated
//   3. Deterministic, zero-spam Nissan Leaf Engineering Handbook Matrices & Scenario Dossiers:
//      - Model-Year x Trim Engineering & Used Buyer Dossiers (2011-2026)
//      - Pack Capacity x SOH % x Speed/Climate Range & Coaching Matrix (24/30/40/62 kWh)
//      - 96-Cell Resting OCV Voltage x SOC x Imbalance Spread Diagnostics Table
//      - Extended Individual DTC Code Quick-Lookup Cards (50+ LBC/VCM/PDM/INV/ABS/BCM/HVAC/CAN codes)
//      - Charging Circuit / Breaker / EVSE / Adapter Engineering Matrix
//      - Regional Climate, Commute & Companion Coaching Playbooks

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const CORPUS_DIR = path.join(ROOT, 'ai', 'corpus');
const KB_DIR = path.join(ROOT, 'ai', 'kb');
const OUT_FILE = path.join(ROOT, 'ai', 'models', 'leaf-library.txt');

const CHASSIS_MAP = {
  ze0_24: { gen: 'ZE0', kwhGross: 24, kwhUsable: 21.3, chem: 'LMO/NCA (2011-2012)', epa: 73, obc: '3.6 kW trunk-mounted Nichicon', heater: '4.3 kW liquid-loop PTC heater (no heat pump)' },
  aze0_24: { gen: 'AZE0', kwhGross: 24, kwhUsable: 21.3, chem: 'LMO/NCA (2013-early 2014) / Lizard heat-resistant (mid-2014+)', epa: 84, obc: '3.6 kW std (S) or 6.6 kW underhood PDM (SV/SL/Charge Pkg)', heater: 'Resistive PTC (S) / Hybrid Heat Pump + PTC (SV/SL)' },
  aze0_30: { gen: 'AZE0-30', kwhGross: 30, kwhUsable: 27.5, chem: 'High-capacity NCM333/LMO (requires LBC update NTB18-039!)', epa: 107, obc: '3.6 kW (early 2016 S) or 6.6 kW PDM + CHAdeMO', heater: 'Resistive PTC (S) / Hybrid Heat Pump + PTC (SV/SL)' },
  ze1_40: { gen: 'ZE1', kwhGross: 40, kwhUsable: 36.0, chem: 'AESc NMC-532 pouch cells (passive air cooled)', epa: 149, obc: '6.6 kW PDM + 50 kW CHAdeMO', heater: 'Resistive PTC (base S) / Hybrid Heat Pump + PTC (SV/SL & All-Weather)' },
  ze1_62: { gen: 'ZE1-Plus', kwhGross: 62, kwhUsable: 56.0, chem: 'High-density NMC-622 288-cell pack (3P96S)', epa: 215, obc: '6.6 kW PDM + 100 kW peak CHAdeMO', heater: 'Resistive PTC (S Plus) / Hybrid Heat Pump + PTC (SV Plus / SL Plus)' },
  gen3_52: { gen: 'Gen3-52', kwhGross: 52, kwhUsable: 49.0, chem: 'Liquid-cooled NMC pouch pack', epa: 215, obc: '7.2-11 kW AC J1772 + Dual-Port NACS DC', heater: 'Integrated liquid thermal heat pump + battery chiller/warmer' },
  gen3_75: { gen: 'Gen3-75', kwhGross: 75, kwhUsable: 71.0, chem: 'Liquid-cooled Long-Range NMC pack', epa: 303, obc: '7.2-11 kW AC J1772 + 150 kW NACS Supercharger', heater: 'Integrated liquid thermal heat pump + preconditioning' }
};

function normalizeSig(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function mapKbCategory(cat = '', title = '') {
  const c = String(cat || '').toLowerCase();
  const t = String(title || '').toLowerCase();
  if (/dtc|fault|code/.test(c) || /\b[pbcu][0-9a-f]{4}\b/i.test(t)) return 'DTC_TREE';
  if (/recall|tsb|nhtsa|lawsuit/.test(c)) return 'NHTSA_RECALL';
  if (/range|aero|winter|thermal|hvac|reserve|turtle|sag/.test(c)) return 'RANGE_PHYSICS';
  if (/charg|obc|chademo|rapidgate|evse/.test(c)) return 'CHARGING_GUIDE';
  if (/fraud|buyer|reset/.test(c)) return 'BUYER_FRAUD';
  if (/swap|repair|second/.test(c)) return 'PACK_SWAP';
  if (/can|obd|hardware|pid/.test(c)) return 'CAN_PROTOCOL';
  if (/generation|chem|degrad|battery/.test(c)) return 'BATTERY_SCIENCE';
  if (/diy|maint|brake|tire|12v/.test(c)) return 'DIY_REPAIR';
  return 'OWNER_COMMUNITY';
}

function loadCorpusModules() {
  const files = fs.readdirSync(CORPUS_DIR).filter(f => f.endsWith('.txt')).sort();
  const chunks = [];
  const seenParagraphs = new Set();
  for (const file of files) {
    const raw = fs.readFileSync(path.join(CORPUS_DIR, file), 'utf8').trim();
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      const tr = line.trim();
      if (tr && !tr.startsWith('#') && !tr.startsWith('===')) {
        seenParagraphs.add(normalizeSig(tr));
      }
    }
    chunks.push(raw);
  }
  return { text: chunks.join('\n\n'), seenParagraphs, moduleCount: files.length };
}

function distillKbJsonCards(seenParagraphs, existingTitlesSet) {
  const files = fs.readdirSync(KB_DIR).filter(f => /^\d{2}-.*\.json$/.test(f)).sort();
  const out = [];
  let cardCount = 0;

  for (const file of files) {
    const arr = JSON.parse(fs.readFileSync(path.join(KB_DIR, file), 'utf8'));
    if (!Array.isArray(arr)) continue;
    for (const card of arr) {
      const title = String(card.title || '').trim();
      if (!title) continue;
      const titleKey = normalizeSig(title);
      if (existingTitlesSet.has(titleKey)) continue;
      existingTitlesSet.add(titleKey);

      const cat = mapKbCategory(card.category, title);
      const src = Array.isArray(card.sourceIds) && card.sourceIds.length ? card.sourceIds.slice(0, 3).join(', ') : `KB ${file}`;
      const chassis = Array.isArray(card.appliesTo) && card.appliesTo.length ? card.appliesTo.join(' ') : 'all';

      const bodyLines = [];
      if (card.gist) {
        const gSig = normalizeSig(card.gist);
        if (!seenParagraphs.has(gSig)) {
          seenParagraphs.add(gSig);
          bodyLines.push(`- Summary: ${card.gist.trim()}`);
        }
      }
      for (const f of (card.facts || [])) {
        const fSig = normalizeSig(f);
        if (f && !seenParagraphs.has(fSig)) {
          seenParagraphs.add(fSig);
          bodyLines.push(`- Engineering Fact: ${f.trim()}`);
        }
      }
      for (const a of (card.actions || [])) {
        const aSig = normalizeSig(a);
        if (a && !seenParagraphs.has(aSig)) {
          seenParagraphs.add(aSig);
          bodyLines.push(`- Recommended Action: ${a.trim()}`);
        }
      }
      if (Array.isArray(card.keywords) && card.keywords.length && bodyLines.length) {
        bodyLines.push(`- Reference Tags: ${card.keywords.join(', ')}.`);
      }

      if (bodyLines.length > 0) {
        out.push(`=== [${cat} | ${src} | ${chassis}] ${title} ===\n${bodyLines.join('\n')}`);
        cardCount++;
      }
    }
  }
  return { text: out.join('\n\n'), cardCount };
}

function buildModelYearTrimDossiers() {
  const specs = [
    { year: 2011, trim: 'SV', chassis: 'ze0_24', hp: 107, tq: 207, weight: 3350, chademo: 'Optional 50 kW', hpump: 'No (4.3 kW liquid PTC)', epa: 73, wheel: '16-in alloy 205/55R16', note: 'Oppama Japan build (VIN starts JT1). Early LMO pack sensitive to Phoenix/TX heat. Cold Weather Package (heated seats/wheel) optional on 2011 SV. Check NTB12-055 axle click, brake booster recall, and verify HVAC PTC draws 2-4 kW.' },
    { year: 2011, trim: 'SL', chassis: 'ze0_24', hp: 107, tq: 207, weight: 3390, chademo: 'Standard/Package 50 kW', hpump: 'No (4.3 kW liquid PTC)', epa: 73, wheel: '16-in alloy 205/55R16', note: 'Includes backup camera, spoiler 5W solar 12V trickle cell, auto headlights, fog lamps, and Homelink. 3.6 kW trunk Nichicon OBC sits behind rear seats; verify L1/L2 charges cleanly before purchase.' },
    { year: 2012, trim: 'SV', chassis: 'ze0_24', hp: 107, tq: 207, weight: 3375, chademo: 'Optional 50 kW', hpump: 'No (4.3 kW liquid PTC)', epa: 73, wheel: '16-in alloy 205/55R16', note: 'Cold Weather Package made standard in US (front & rear heated seats + heated leather wheel + battery warmer thermostat). Watch for trunk OBC failure P3170 and liquid PTC heater leaks.' },
    { year: 2012, trim: 'SL', chassis: 'ze0_24', hp: 107, tq: 207, weight: 3410, chademo: 'Standard 50 kW', hpump: 'No (4.3 kW liquid PTC)', epa: 73, wheel: '16-in alloy 205/55R16', note: 'Top early ZE0 trim with DC CHAdeMO port, cold package, rear camera, solar trickle spoiler, and cruise control. Budget strictly as a local <45-mile commuter if original 24 kWh pack remains below 9 bars.' },
    { year: 2013, trim: 'S', chassis: 'aze0_24', hp: 107, tq: 187, weight: 3250, chademo: 'Only with Charge Package', hpump: 'No (Resistive air PTC)', epa: 75, wheel: '16-in steel 205/55R16', note: 'First Smyrna TN build (VIN starts 1N4). Shaved ~100 lbs and moved charger underhood into PDM, expanding rear cargo depth. Base S lacks touchscreen nav, cruise on early builds unless equipped, and lacks heat pump. Watch build month: pre-04/2013 packs degrade faster than mid-2014+ Lizard cars.' },
    { year: 2013, trim: 'SV', chassis: 'aze0_24', hp: 107, tq: 187, weight: 3290, chademo: 'Optional Charge/LED Pkg', hpump: 'Yes (Hybrid Heat Pump)', epa: 84, wheel: '16-in alloy 205/55R16', note: 'Sweet-spot budget AZE0: standard 6.6 kW OBC, energy-saving hybrid heat pump (~45% less winter draw than resistive S!), B-mode high regen, and CarWings 7-inch screen (note 2G TCU dead—pull TCU fuse if parasitic 12V drain appears).' },
    { year: 2013, trim: 'SL', chassis: 'aze0_24', hp: 107, tq: 187, weight: 3350, chademo: 'Standard 50 kW', hpump: 'Yes (Hybrid Heat Pump)', epa: 84, wheel: '17-in alloy 215/50R17', note: 'Adds leather seats, LED low beams, fogs, 17-inch alloys, solar spoiler, and optional Bose + 360 Around View camera. Check tire wear on 17-inch wheels and inspect strut tower studs for rust.' },
    { year: 2014, trim: 'S', chassis: 'aze0_24', hp: 107, tq: 187, weight: 3255, chademo: 'With Charge Package', hpump: 'No (Resistive PTC)', epa: 84, wheel: '16-in steel 205/55R16', note: 'Backup camera added standard across trims in 2014! Look for door jamb manufacture date >= 05/2014 for factory heat-resistant Lizard chemistry cells.' },
    { year: 2014, trim: 'SV', chassis: 'aze0_24', hp: 107, tq: 187, weight: 3300, chademo: 'With Quick Charge Pkg', hpump: 'Yes (Hybrid Heat Pump)', epa: 84, wheel: '16-in alloy 205/55R16', note: '6.6 kW charger + heat pump standard; optional Quick Charge + LED headlight package adds CHAdeMO port. Ideal affordable daily runner when verified at 10-12 bars (75-85% SOH).' },
    { year: 2014, trim: 'SL', chassis: 'aze0_24', hp: 107, tq: 187, weight: 3360, chademo: 'Standard 50 kW', hpump: 'Yes (Hybrid Heat Pump)', epa: 84, wheel: '17-in alloy 215/50R17', note: 'Full luxury spec including heated leather front+rear, LED headlights, CHAdeMO, 6.6 kW PDM, and heat pump. Watch rear door pocket moisture and check NTB14-004 charge timer / recall campaigns.' },
    { year: 2015, trim: 'S', chassis: 'aze0_24', hp: 107, tq: 187, weight: 3260, chademo: 'Optional Charge Pkg', hpump: 'No (Resistive PTC)', epa: 84, wheel: '16-in steel 205/55R16', note: 'Every 2015 Leaf carries Nissan iconic Lizard 24 kWh chemistry, famous for remarkably slow ~1.5-2.5%/yr capacity loss in cool/moderate climates! Simple cloth interior and reliable 6.6 kW PDM (if Charge Pkg equipped).' },
    { year: 2015, trim: 'SV', chassis: 'aze0_24', hp: 107, tq: 187, weight: 3310, chademo: 'Optional Quick Charge Pkg', hpump: 'Yes (Hybrid Heat Pump)', epa: 84, wheel: '16-in alloy 205/55R16', note: 'Widely regarded by seasoned Leaf owners as the peak reliability-per-dollar used city Leaf: Lizard 24 kWh longevity + 6.6 kW charging + heat pump + simple mechanical reliability.' },
    { year: 2015, trim: 'SL', chassis: 'aze0_24', hp: 107, tq: 187, weight: 3365, chademo: 'Standard 50 kW', hpump: 'Yes (Hybrid Heat Pump)', epa: 84, wheel: '17-in alloy 215/50R17', note: 'Combines the best 24 kWh Lizard battery chemistry with 360 Around View camera capability, heated leather, Bose audio option, CHAdeMO, and heat pump.' },
    { year: 2016, trim: 'S (24 kWh Early vs 30 kWh Late)', chassis: 'aze0_24', hp: 107, tq: 187, weight: 3290, chademo: 'Optional Charge Pkg', hpump: 'No (Resistive PTC)', epa: 84, wheel: '16-in steel', note: 'Check VIN digit 4 ("A"=24 kWh Lizard vs "B"=30 kWh)! 30 kWh cars carry 8-yr/100k battery warranty (note 8-year expiration window in 2024) AND MUST have NTB18-039 LBC firmware applied so SOH isn\'t artificially suppressed.' },
    { year: 2016, trim: 'SV / SL (30 kWh)', chassis: 'aze0_30', hp: 107, tq: 187, weight: 3395, chademo: 'Standard 50 kW', hpump: 'Yes (Hybrid Heat Pump)', epa: 107, wheel: '17-in alloy (SL) / 16-in alloy (SV)', note: 'All 2016 SV & SL feature 30 kWh battery + 6.6 kW OBC + CHAdeMO + Heat Pump. Verify LBC firmware NTB18-039 in LeafPulse (missing firmware fakes fast bar drops by 10-15% SOH!).' },
    { year: 2017, trim: 'S (30 kWh)', chassis: 'aze0_30', hp: 107, tq: 187, weight: 3340, chademo: 'Optional Charge Pkg', hpump: 'No (Resistive PTC)', epa: 107, wheel: '16-in steel 205/55R16', note: 'Standardized 30 kWh pack across all 2017 trims. Watch closely for 30 kWh higher-rate degradation or weak cell pair spread (<40 mV healthy vs >100 mV weak module). Nissan frequently replaces warranty-failed 30 kWh packs with brand-new 40 kWh packs!' },
    { year: 2017, trim: 'SV / SL (30 kWh)', chassis: 'aze0_30', hp: 107, tq: 187, weight: 3420, chademo: 'Standard 50 kW', hpump: 'Yes (Hybrid Heat Pump)', epa: 107, wheel: '16-in or 17-in alloy', note: 'Final AZE0 body year with standard 30 kWh pack, 6.6 kW charger, CHAdeMO, and heat pump. Must verify NTB18-039 firmware and inspect NHTSA 23V-525 acceleration recall software update.' },
    { year: 2018, trim: 'S (40 kWh ZE1)', chassis: 'ze1_40', hp: 147, tq: 236, weight: 3433, chademo: 'Optional Charge Pkg (1-touch look!)', hpump: 'Optional All-Weather Pkg', epa: 151, wheel: '16-in steel 205/55R16', note: 'Complete redesign: sharp ZE1 body, 147 hp punchy EM57 motor, e-Pedal one-pedal driving, standard Automatic Emergency Braking, and 40 kWh pack (36 kWh usable). IMPORTANT: base S lacks CHAdeMO and All-Weather heated seats/heat pump unless Charge + All-Weather options were ticked!' },
    { year: 2018, trim: 'SV / SL (40 kWh ZE1)', chassis: 'ze1_40', hp: 147, tq: 236, weight: 3505, chademo: 'Standard 50 kW', hpump: 'Standard (Tech/All-Weather on SV, Std on SL)', epa: 151, wheel: '17-in alloy 215/50R17', note: 'Adds 7-inch Apple CarPlay / Android Auto head unit, ProPILOT Assist (adaptive cruise + lane centering option), CHAdeMO fast port, and intelligent key. Check NHTSA 24V-700 Rapidgate/fast-charge warning recall status before fast charging repeatedly!' },
    { year: 2019, trim: 'S Plus / SV Plus / SL Plus (62 kWh)', chassis: 'ze1_62', hp: 214, tq: 250, weight: 3860, chademo: 'Standard 100 kW Peak', hpump: 'S Plus Resistive / SV+ SL+ Heat Pump', epa: 226, wheel: '16-in (S+) / 17-in alloy (SV+/SL+)', note: 'Massive jump to 214 hp and 62 kWh (56 kWh usable, ~215-226 mi EPA)! Added cooling fins/larger pack shell sitting ~0.6 in lower chassis profile (watch steep driveways!). Great all-around used EV highway commuter when verified for 24V-700/25V-655 recall compliance.' },
    { year: 2020, trim: 'S / SV / SL / Plus', chassis: 'ze1_40', hp: 147, tq: 236, weight: 3490, chademo: 'Std on Plus/SV/SL, Pkg on S', hpump: 'Varies by All-Weather / SV+ SL+ trim', epa: 149, wheel: '16-in / 17-in', note: 'Major 2020 upgrade: 8-inch touchscreen with Apple CarPlay & Android Auto became STANDARD even on base S, plus full Safety Shield 360 (Blind Spot Warning, Rear Cross Traffic Alert, Lane Departure Intervention, Rear AEB) standard across ALL trims!' },
    { year: 2021, trim: 'S / SV / SL / Plus', chassis: 'ze1_62', hp: 214, tq: 250, weight: 3870, chademo: 'Standard 50/100 kW', hpump: 'All-Weather / SV+ SL+ Heat Pump', epa: 226, wheel: '16-in steel (S) / 17-in alloy', note: 'Continues full Safety Shield 360 + 8-inch CarPlay/AA + 8-yr/100k battery warranty. Check NHTSA 23V-525 (unintended acceleration VCM software) and 24V-700 / 25V-655 battery Level 3 DC fast-charging lithium-plating fire recall inspections!' },
    { year: 2022, trim: 'S / SV / SL / Plus', chassis: 'ze1_40', hp: 147, tq: 236, weight: 3500, chademo: 'STANDARD across ALL trims!', hpump: 'Std SV/SL, All-Weather S', epa: 149, wheel: '17-in alloy standard SV/SL', note: 'Starting in MY 2022, Nissan included CHAdeMO DC quick charge port + portable 120V/240V EVSE cable standard even on base S trims, alongside revised illuminated Nissan badge styling mid-cycle.' },
    { year: 2023, trim: 'S (40 kWh) & SV Plus (62 kWh)', chassis: 'ze1_62', hp: 214, tq: 250, weight: 3875, chademo: 'Standard 50/100 kW', hpump: 'S Resistive / SV Plus Heat Pump', epa: 212, wheel: '17-in alloy SV+', epaNote: 'Revised aero grille & wheels', note: 'Trim lineup simplified cleanly to S (40 kWh, 147 hp) and SV Plus (62 kWh, 214 hp, ProPILOT Assist, 360 cam, heat pump, LED headlights). Aerodynamic facelift shaved minor Cd.' },
    { year: 2024, trim: 'S (40 kWh) & SV Plus (62 kWh)', chassis: 'ze1_62', hp: 214, tq: 250, weight: 3880, chademo: 'Standard', hpump: 'S Resistive / SV Plus Heat Pump', epa: 212, wheel: '17-in alloy', note: 'Mechanically identical to 2023; eligible for NACS/CCS1 active adapter charging at V3/V4 Tesla or EA stations when carrying A2Z/Electway active bridge adapter.' },
    { year: 2025, trim: 'S (40 kWh) & SV Plus (62 kWh)', chassis: 'ze1_62', hp: 214, tq: 250, weight: 3885, chademo: 'Standard', hpump: 'S Resistive / SV Plus Heat Pump', epa: 212, wheel: '17-in alloy', note: 'Final classic ZE1 hatchback production year before Gen 3 crossover transition. Strong deep-discount lease buyouts & CPO values for dependable urban/suburban commuting.' },
    { year: 2026, trim: 'Gen 3 S / SV+ / Platinum+', chassis: 'gen3_75', hp: 214, tq: 262, weight: 4250, chademo: 'REPLACED BY NACS + J1772!', hpump: 'Liquid Thermal Heat Pump + Pack Chiller', epa: 303, wheel: '18-in / 19-in aero alloy', note: 'Clean-sheet CMF-EV crossover architecture: liquid-cooled 52 kWh / 75 kWh NMC battery, dual charge ports (right-front J1772 AC + left-front NACS Tesla Supercharger DC up to 150 kW 10-80% in ~35 min), V2L capability, Google Built-In OS.' }
  ];

  const blocks = [];
  for (const s of specs) {
    const base = CHASSIS_MAP[s.chassis] || CHASSIS_MAP.ze1_40;
    blocks.push(
      `=== [MODEL_GUIDE | Nissan Model Dossier ${s.year} | ${s.chassis}] ${s.year} Nissan Leaf ${s.trim} Complete Specs & Buyer Profile ===\n` +
      `- Architecture & Powertrain: ${base.gen} platform (${s.chassis}), ${base.kwhGross} kWh gross (${base.kwhUsable} kWh usable), ${base.chem}, ${s.hp} hp / ${s.tq} lb-ft front-wheel drive, curb weight ~${s.weight} lbs.\n` +
      `- Charging & Thermal Hardware: ${base.obc}; Fast Charge: ${s.chademo}; Cabin Heating: ${s.hpump}; Wheel/Tire Spec: ${s.wheel} at 36 PSI cold (83 ft-lbs lug torque).\n` +
      `- Range & Companion Notes: Rated ~${s.epa} miles EPA when new. ${s.note}`
    );
  }
  return blocks.join('\n\n');
}

function buildSohRangeMatrixDossiers() {
  const packs = [
    { id: 'ze0_24', label: '24 kWh Leaf (2011-2016)', usableNew: 21.3, reserve: 1.5, barsFn: (soh) => Math.max(1, Math.min(12, Math.round(12 - Math.max(0, 85 - soh) / 6.25 - (soh < 100 && soh >= 85 ? 0 : 0)))), newGids: 281 },
    { id: 'aze0_30', label: '30 kWh Leaf (2016-2017)', usableNew: 27.5, reserve: 1.8, newGids: 363 },
    { id: 'ze1_40', label: '40 kWh Leaf (2018-2025)', usableNew: 36.0, reserve: 2.2, newGids: 502 },
    { id: 'ze1_62', label: '62 kWh Leaf Plus (2019-2025)', usableNew: 56.0, reserve: 3.0, newGids: 775 }
  ];

  // Official Nissan 12-bar mapping: Bar 12 drops ~85% SOH, then each ~6.25% below 85% drops one bar!
  function estimateBars(soh) {
    if (soh >= 85) return 12;
    if (soh >= 78.75) return 11;
    if (soh >= 72.5) return 10;
    if (soh >= 66.25) return 9;
    if (soh >= 60.0) return 8;
    if (soh >= 53.75) return 7;
    if (soh >= 47.5) return 6;
    if (soh >= 41.25) return 5;
    return 4;
  }

  const sohBands = [100, 95, 90, 85, 80, 75, 70, 65, 60, 55, 50, 45];
  const out = [];

  for (const pk of packs) {
    for (const soh of sohBands) {
      const bars = estimateBars(soh);
      const totalAvail = Math.round(pk.usableNew * (soh / 100) * 10) / 10;
      const safeDriveKwh = Math.max(1.0, Math.round((totalAvail - pk.reserve * 0.7) * 10) / 10);
      const cityMi = Math.round(safeDriveKwh * 4.5);     // ~222 Wh/mi (30-35 mph mild)
      const mixedMi = Math.round(safeDriveKwh * 3.85);   // ~260 Wh/mi (45-55 mph mild)
      const hwy65Mi = Math.round(safeDriveKwh * 3.25);   // ~308 Wh/mi (65 mph dry mild)
      const hwy70Mi = Math.round(safeDriveKwh * 2.85);   // ~350 Wh/mi (70 mph fast interstate)
      const winter20Mi = Math.round(safeDriveKwh * 2.35);// ~425 Wh/mi (20F winter w/ cabin heat)
      const gidsFull = Math.round(pk.newGids * (soh / 100));
      const h2oL1Hrs = Math.round((totalAvail / 1.25) * 10) / 10;
      const l2Hrs = Math.round((totalAvail / 6.0) * 10) / 10;

      const grade = soh >= 85 ? 'Excellent Mint/Near-New Pack (12 Dash Bars)'
        : soh >= 73 ? 'Solid Healthy Everyday Commuter (10-11 Dash Bars)'
        : soh >= 66 ? 'Aging Mid-Life Pack (9 Dash Bars — Approaching Warranty Cutoff)'
        : 'High-Degradation Pack (<=8 Dash Bars — Eligible if Inside 8yr/100k Warranty)';

      out.push(
        `=== [RANGE_MATRIX | LeafPulse Physics Calibration | ${pk.id}] ${pk.label} at ${soh}% SOH (${bars}/12 Capacity Bars) Range & Charging Benchmark ===\n` +
        `- Usable Energy & Condition: At ${soh}% SOH (${bars} of 12 dashboard capacity bars, ~${gidsFull} Gids at 100% SOC), pack stores ~${totalAvail} kWh usable (~${safeDriveKwh} kWh practical driving buffer before LBW/VLBW reserve). Status: ${grade}.\n` +
        `- Real-World Driving Range (100% -> ~10% Reserve): Gentle City 35 mph mild weather ~${cityMi} miles; Mixed Suburban 45-55 mph ~${mixedMi} miles; Steady 65 mph Highway ~${hwy65Mi} miles; Fast 70+ mph Highway ~${hwy70Mi} miles; Freezing 20°F (-6°C) Winter with Heat ~${winter20Mi} miles.\n` +
        `- Coaching & Charging Time: Full 0-100% recharge takes ~${h2oL1Hrs} hours on standard 120V 12A L1 cord or ~${l2Hrs} hours on a 240V 6.6 kW L2 EVSE. Keep daily max round-trip commute under ${Math.round(winter20Mi * 0.78)} miles in freezing winters or plan a quick top-up!`
      );
    }
  }
  return out.join('\n\n');
}

function buildCellVoltageDiagnosticMatrix() {
  const rows = [
    { soc: '100% Full (Just Charged)', ocv: '4.14 – 4.18 V', spreadGood: '<= 18 mV', spreadWarn: '25 – 45 mV', spreadCrit: '>= 60 mV', note: 'Top balancing shunts (2103 bitmap) engage right near 4.10-4.16 V. Let car stay plugged in 1-2 hours past 100% once a month if spread climbs 25-40 mV.' },
    { soc: '90% Charged Rested', ocv: '4.07 – 4.11 V', spreadGood: '<= 15 mV', spreadWarn: '22 – 40 mV', spreadCrit: '>= 55 mV', note: 'Ideal healthy top-end verification state with minimal polarization voltage drop.' },
    { soc: '80% Daily Storage Target', ocv: '3.98 – 4.02 V', spreadGood: '<= 15 mV', spreadWarn: '22 – 38 mV', spreadCrit: '>= 50 mV', note: 'Sweet spot for long-term NMC/LMO calendar health; electrolyte oxidation stays ultra-low even at 85°F.' },
    { soc: '60% Mid-Plateau', ocv: '3.83 – 3.88 V', spreadGood: '<= 16 mV', spreadWarn: '25 – 45 mV', spreadCrit: '>= 60 mV', note: 'Mid-SOC plateau masks weak cell capacity temporarily; always re-test suspect weak pairs down below 25% SOC under 30+ kW load!' },
    { soc: '40% Lower-Mid SOC', ocv: '3.71 – 3.76 V', spreadGood: '<= 22 mV', spreadWarn: '35 – 65 mV', spreadCrit: '>= 90 mV', note: 'Divergence begins showing if one module lost more Ah capacity or has higher internal resistance R0.' },
    { soc: '25% Pre-LBW Zone', ocv: '3.59 – 3.66 V', spreadGood: '<= 30 mV', spreadWarn: '50 – 95 mV', spreadCrit: '>= 130 mV', note: 'Crucial used-buyer inspection zone! Drive gently up a moderate hill at <=25% SOC watching LeafPulse Weakest Cell delta.' },
    { soc: '15% Low Battery Warning (LBW)', ocv: '3.48 – 3.55 V', spreadGood: '<= 45 mV', spreadWarn: '75 – 140 mV', spreadCrit: '>= 200 mV', note: 'Rapidly widening spread above 150-250 mV here flags an unbalanced/weak cell module that can prematurely force early Turtle!"' },
    { soc: '7% VLBW Flashing "---"', ocv: '3.28 – 3.40 V', spreadGood: '<= 65 mV', spreadWarn: '110 – 220 mV', spreadCrit: '>= 300 mV', note: 'Steep voltage knee! Gently reduce speed to 25-35 mph and turn off cabin PTC heater so weakest cell never hits ~2.75-3.00 V Turtle cutoff.' },
    { soc: '2% Turtle Contactor Cutoff Floor', ocv: '2.95 – 3.12 V', spreadGood: '<= 90 mV', spreadWarn: '180 – 350 mV', spreadCrit: '>= 450 mV', note: 'Emergency limp threshold (~2.75 V under load opens main contactors to save cells from permanent copper dissolution). Coast immediately off road!' }
  ];

  const blocks = rows.map(r =>
    `=== [BATTERY_SCIENCE | LeafPulse 96-Cell Diagnostic Matrix | all] Cell Voltage & Imbalance Guide at ${r.soc} ===\n` +
    `- Expected Resting Cell-Pair OCV: ${r.ocv} (Pack Total ~${r.ocv.split('–').map(v => Math.round(parseFloat(v) * 96)).join('–')} VDC across 96 series pairs).\n` +
    `- Imbalance Spread Tiers (Max - Min in 2102): Healthy <= ${r.spreadGood.replace('<= ', '')}; Monitor/Balance Needed = ${r.spreadWarn}; Weak Cell / Action Required = ${r.spreadCrit}.\n` +
    `- Diagnostic Coaching: ${r.note}`
  );
  return blocks.join('\n\n');
}

function buildExpandedDtcReferenceCards() {
  const dtcs = [
    ['P3101', 'VCM', 'EV System Warning — Powertrain Limp Request', 'Inspect companion LBC/Inverter codes; reset 12V & verify ground straps.', 'Check 12V resting >=12.5V and re-scan LBC (79B) + Inverter (784).'],
    ['P3102', 'LBC', 'System Main Relay / Contactor Operational Fault', 'Weak 12V battery failing to hold HV contactor coils closed during boot.', 'Load-test 51R 12V battery FIRST before condemning internal battery contactors!'],
    ['P3103', 'VCM', 'EV System Start Sequence Timeout', 'Contactor pre-charge delayed by low 12V or wet high-voltage junction.', 'Confirm READY startup voltage doesn\'t dip below 11.2V; check pre-charge resistor.'],
    ['P311C', 'LBC', 'HV Battery High Voltage Detection Error', 'Unexpected bus voltage prior to contactor closure (pre-charge FET/relay stuck).', 'Observe 0x1DB pack voltage vs inverter capacitor voltage during Ignition ON.'],
    ['P312B', 'LBC', 'HV Interlock Circuit Shorted to Ground', 'Water intrusion or pinched HVIL orange-connector sense wire.', 'Lockout-Tagout (pull MSD, wait 10 min) and ohm-check orange connector interlock pins.'],
    ['P312C', 'PDM', 'Charge Port HV Interlock Circuit Fault', 'Loose CHAdeMO/PDM hood cover interlock switch or oxidized connector.', 'Verify PDM top aluminum cover bolts tight and microswitch depresses cleanly.'],
    ['P3160', 'PDM', 'Onboard Charger AC Input Voltage Out of Range', 'Brownout utility outlet (<95V AC), loose neutral, or long thin extension cord!', 'Switch to wall outlet directly or heavier 12 AWG cord; measure AC wall voltage under load.'],
    ['P3166', 'PDM', 'Onboard Charger Thermal Derating / Overheat', 'Dead underhood cooling pump or air pocket in PDM coolant loop.', 'Verify blue coolant reservoir swirls smoothly when charging; bleed trapped air.'],
    ['P3173', 'PDM', 'Control Pilot (CP) J1772 Signal Distortion', 'Water inside EVSE handle, damaged J1772 nose port pin, or cheap faulty EVSE.', 'Clean J1772 pilot pin dry, try another L2 station to isolate car vs charger cord.'],
    ['P3175', 'PDM', 'Quick Charge CHAdeMO Current Deviation', 'Fast-charge station fault or pitted DC contactor.', 'Switch CHAdeMO stall; power car off 10 minutes with cord unplugged to reset PDM.'],
    ['P3178', 'PDM', 'DC-DC Converter Over-Temperature', 'Blocked front grille airflow or dead cooling fan / coolant pump.', 'Inspect front lower active grille shutters & listen for coolant pump hum.'],
    ['P317A', 'PDM', 'OBC Internal Gate Driver Fault', 'Internal IGBT/diode degradation inside AZE0/ZE0 charger stage.', 'Test if CHAdeMO still fast-charges; if L1/L2 fails across all EVSEs, repair/swap PDM.'],
    ['P3180', 'LBC', 'Battery Cell Capacity Calculation Anomaly', 'Often pops briefly after jump-start or BMS memory mismatch.', 'Monitor SOH/Ah stability over 3-5 drive-charge cycles before clearing.'],
    ['P3192', 'VCM', 'Accelerator Pedal Position Correlation Error', 'Stuck floor mat, damp pedal harness connector, or worn APP Hall track.', 'Remove floor mat from pedal travel, inspect plug, inspect APP1/APP2 voltage ratio.'],
    ['P31D0', 'INV', 'Inverter Capacitor Pre-Charge Incomplete', 'Weak pre-charge resistor or open pre-charge relay during Ready sequence.', 'Do not spam Start button; check 12V and test PDM junction box pre-charge path.'],
    ['P31D7', 'INV', 'Traction Motor Over-Temperature Protection', 'Coolant pump stall or extreme steep mountain towing overheat.', 'Pull over in READY to let radiator fans & pumps circulate coolant 10 minutes; inspect blue coolant.'],
    ['P3232', 'INV', 'Traction Inverter IPM Short / Phase Current Surge', 'Loose orange 3-phase motor busbar, failed coolant pump overheating IGBTs, or internal IPM fail.', 'Wait 10 min LOTO before checking phase cables; swap used inverter ($250-$500 salvage) if persistent.'],
    ['P33B2', 'LBC', 'Battery Thermistor Sensor Open/High Resistance', 'Sensor #3 omission or corroded cell-temp pigtail inside battery front harness.', 'Verify temp values in 2104 frame; inspect front under-car white multi-pin pack plug for salt.'],
    ['C1111', 'ABS', 'ABS Pump Motor Relay Circuit', 'Corroded underhood ABS fuse box relay or weak 12V supply.', 'Check 40A ABS fusible link & clean ground lug near passenger shock tower.'],
    ['C1155', 'ABS', 'Brake Fluid Level Switch Low', 'Worn brake pads dropping reservoir fluid or leaky rear caliper.', 'Top with fresh DOT3/DOT4 LV fluid ONLY after inspecting pad thickness for leaks.'],
    ['C118C', 'ABS', 'EDIB Hydraulic Stroke Simulator Pressure Mismatch', 'Moisture-contaminated brake fluid freezing or sticking booster valve in severe cold.', 'Flush full 1L DOT4 LV brake fluid; never ignore spongy or stiff cold-weather pedal!'],
    ['B2562', 'BCM', 'Low 12V Supply Voltage Detected by Body Module', 'Universal early warning that 51R 12V battery sagged under accessory load.', 'Load-test 12V battery and check DC-DC charging holds 13.4-14.4V in READY.'],
    ['B26F2', 'BCM', 'Intelligent Key Push-Button Immobilizer Desync', 'Low key fob CR2025/CR2032 battery or RF interference near center console.', 'Hold fob flat against Start button to boot; swap fob coin battery cleanly.']
  ];

  return dtcs.map(([code, ecu, name, cause, fix]) =>
    `=== [DTC_REFERENCE | Nissan 6-ECU Quick Card | all] ${code} (${ecu}) — ${name} ===\n` +
    `- ECU Module & Meaning: Code ${code} reported by ${ecu} controller (${name}).\n` +
    `- Most Likely Root Cause: ${cause}\n` +
    `- LeafPulse Diagnostic & Fix Path: ${fix}`
  ).join('\n\n');
}

function buildChargingAndClimatePlaybooks() {
  const circuits = [
    ['120V 15A Household Outlet (NEMA 5-15)', '12A (1.44 kW)', '~1.2 kW into pack', '~4–5 mi/hr', '16–28 hrs', 'Use dedicated garage circuit (avoid shared freezer/space heater!). Never exceed 12A continuous; inspect plug warmth after 1 hour.'],
    ['120V 20A Heavy Outlet (NEMA 5-20)', '16A (1.92 kW)', '~1.65 kW into pack', '~6 mi/hr', '13–22 hrs', 'Requires true 20A breaker + 12 AWG copper wire + NEMA 5-20 T-slot receptacle. Shaves 25% off L1 overnight wait time!'],
    ['240V 20A Budget EV Circuit (NEMA 6-20)', '16A (3.84 kW)', '~3.4 kW into pack', '~13–15 mi/hr', '6–11 hrs', 'Highest-value budget upgrade! Skinny 12/2 Romex wires cleanly to any panel with two empty half-slots; refills a 40 kWh Leaf completely overnight effortlessly.'],
    ['240V 30A Shared Dryer Circuit (NEMA 10-30/14-30)', '24A (5.76 kW)', '~5.1 kW into pack', '~19–22 mi/hr', '4.5–7.5 hrs', 'Ideal for renters or full panels using an automated UL-listed Dryer Splitter (NeoCharge/Splitvolt); always set EVSE dip-switch strictly <=24A!'],
    ['240V 40A/50A NEMA 14-50 Dedicated', '27.5A–32A max Leaf draw (6.6 kW)', '~6.0 kW into pack', '~23–26 mi/hr', '4–7 hrs', 'Requires heavy Hubbell HBL9450A or Bryant 9450FR industrial receptacle ($50-$90) torqued with calibrated torque screwdriver — cheap $12 hardware-store receptacles melt!'],
    ['Hardwired 40A/48A Wallbox / ChargePoint', '27.5A (6.6 kW Leaf max OBC)', '~6.0 kW into pack', '~24–26 mi/hr', '4–7 hrs', 'Safest fire-proof residential installation (zero plug/outlet heat resistance or nuisance GFCI breaker trips!). Future-proof for 11 kW Gen 3 Leafs too.'],
    ['50 kW CHAdeMO DC Fast Charger', 'Up to 125A DC (~45-48 kW peak)', '~44 kW tapering after 55% SOC', '20–80% in ~35–42 min (40 kWh)', '~40–65 min', 'Tapers around ~50-60% SOC; stops sharp thermal heating if chained >2 sessions same summer afternoon (Rapidgate). Unplug at 75-80% to move faster!'],
    ['100 kW CHAdeMO (62 kWh Plus) / CCS1+NACS Adapter', 'Up to ~175-200A DC (~75-82 kW peak)', '~72 kW (20-55% SOC)', '20–80% in ~38–45 min (62 kWh)', '~45–60 min', '62 kWh Plus pack handles 2 back-to-back DC fast charges better than 40 kWh; active A2Z/Electway CCS1-to-CHAdeMO or NACS adapters unlock huge highway redundancy.']
  ];

  const cBlocks = circuits.map(([name, amp, net, mph, hrs, advice]) =>
    `=== [CHARGING_GUIDE | EVSE Electrical Spec Sheet | all] ${name} Performance & Safety Rules ===\n` +
    `- Output & Speed: Pulls ${amp} -> ${net} into battery (~${mph}, typical overnight/session ${hrs} depending on pack size 24-62 kWh).\n` +
    `- Electrical Installation & Safety Rule: ${advice}`
  );

  const regions = [
    ['Phoenix / Las Vegas / Mojave Hot Sunbelt', 'Extreme 105-115°F ambient accelerates passive-cooled LMO/NMC degradation; avoid parking at 100% SOC in afternoon sun! Prefer 2015 Lizard, 40 kWh, or 62 kWh Plus, park in shade, charge strictly overnight after midnight cool-down, and avoid consecutive DC fast charges in daytime heat.', 'ze0_24 aze0_24 ze1_40 ze1_62'],
    ['Minnesota / Quebec / Norway Sub-Zero Arctic', 'Expect 35-50% winter range loss below 0°F (-18°C) and keep emergency winter kit + 25% SOC margin! Pre-heat cabin WHILE STILL PLUGGED IN TO WALL 15-20 min before departure, use heated seats/wheel + Eco climate, get Heat Pump SV/SL, flush fresh DOT4 LV brake fluid before December to stop frozen C1A6E EDIB actuator!', 'all'],
    ['Pacific Northwest / Seattle / Portland / UK Damp Climate', 'Moderate 40-75°F temps yield world-champion Leaf battery longevity (~1.5%/yr loss!). Key enemies here: rain rolling drag (add ~8-10% energy margin), windshield fog (run Floor+Defrost with A/C compressor ON dehumidifying dry air!), and water sitting inside front strut top nuts (install $5 caps #54330-ED000!).', 'all'],
    ['Northeast / Midwest Heavy Road-Salt Snowbelt', 'Annual fall checklist prevents expensive chassis rust: coat protruding strut top studs with marine grease + caps, lubricate rear brake caliper slide pins every spring so low-regen rotors don\'t seize crooked, rinse undercarriage wheel wells after salt storms, and check 12V battery before first <15°F cold snap.', 'all'],
    ['Colorado Rockies / Swiss Alps Steep Mountain Passes', 'Climbing +3,000 ft costs ~3.5-4.5 kWh EXTRA gravitational work (~10-14 miles of range penalty on the ascent!), while descending regenerates ~60-70% of that back! CRITICAL RULE: NEVER leave a mountain-top home/hotel at 100% SOC before starting a long downhill descent — charge to <=85-90% so battery has headroom to absorb strong B-mode/e-Pedal regen instead of roasting friction brakes!', 'all']
  ];

  const rBlocks = regions.map(([title, note, tags]) =>
    `=== [CLIMATE_PLAYBOOK | Regional Leaf Strategy | ${tags}] ${title} Ownership & Range Playbook ===\n` +
    `- Regional Field Strategy: ${note}`
  );

  return [...cBlocks, ...rBlocks].join('\n\n');
}

function buildCompanionQaExpansion() {
  const qas = [
    ['Can I wash my Nissan Leaf in an automatic conveyor car wash?', 'Yes! Drive onto the track, keep foot lightly off brake, press & hold the shifter puck LEFT for 1 full second until "N" illuminates cleanly on dash (NOT Drive/e-Pedal!). Turn OFF automatic rain wipers (if equipped) and keep key inside cabin.'],
    ['Should I use B-mode, D-mode, ECO, or e-Pedal for maximum range?', 'On open flat highways, D-mode (or coasting smoothly without unnecessary regen braking) actually wins slightly because kinetic momentum beats double motor->battery->motor conversion losses! Save B-mode and e-Pedal for heavy stop-and-go traffic, winding downhill grades, and relaxed one-foot city driving.'],
    ['Why did my Nissan Leaf regen bar dots disappear when I left the driveway at 100% SOC or in freezing weather?', 'Two completely normal protective BMS limits (`0x1DC`): (1) When SOC exceeds ~95-100%, cells are already full so aggressive regen would over-voltage above ~4.18V; (2) When pack thermistor temp drops below ~32-45°F, LBC throttles regen sharply to prevent irreversible lithium plating on cold anodes! Friction brakes smoothly blend automatically so stopping safety is unchanged.'],
    ['What is a healthy 12V resting voltage vs READY charging voltage on a Leaf?', 'Accessory/OFF rested voltage should sit at 12.5-12.8 V (<=12.1 V means deeply discharged or sulfated!). Once shifted into green READY mode, the underhood DC-DC converter holds the 12V bus between 13.0 V (warm float) and 14.4 V (active top-off).'],
    ['Why does my Leaf turn on the cooling fan or click relays randomly while parked turned OFF in the garage?', 'Completely normal! Every few hours/days while parked, the Leaf wakes briefly for ~2-5 minutes to check 12V battery voltage and automatically top it up from the main HV traction pack (dash single center blue LED flashes softly while active!). If you leave lights/OBD dongle/dashcam draining 12V heavily, repeated silent wake cycles drain the main traction pack over weeks!'],
    ['How do I interpret "Gids" in LeafPulse vs Dashboard SOC %?', '1 Gid equals ~80 Watt-hours (0.080 kWh) of remaining stored energy convention inside the Nissan BMS (`0x5BC`). Unlike Nissan\'s forgiving dashboard SOC %, which hides bottom/top buffers asymmetrically, Gids x 0.080 gives you raw honest physics energy left in the pack minus ~1.5 kWh unusable reserve!'],
    ['Can a gas-station mechanic service my Nissan Leaf brakes, tires, and suspension?', 'Yes! Tires (5x114.3, 83 ft-lbs), alignment, wheel bearings, tie rods, sway bar links, struts, brake pads/rotors, cabin filter, and wiper blades use totally standard automotive mechanical tools. ONLY two systems require EV specialist rules: (1) Always verify the shop puts lifting pads strictly on the reinforced pinch welds (NEVER under the flat floor battery pan!), and (2) NEVER let any general shop touch the A/C compressor/refrigerant without confirming a dedicated EV ND-11 POE machine!'],
    ['Is fast-charging (CHAdeMO) actually bad for my Leaf battery?', 'Moderate occasional DC fast charging does very little harm in mild weather; what hurts passively-cooled 24/30/40/62 kWh Leaf packs is stacking MULTIPLE hot fast charges back-to-back in summer (`>110-120°F` pack temp, Rapidgate!) or fast-charging an ice-cold `<20°F` pack at high C-rates. Let pack stay <=105°F and prefer L2 overnight charging for daily miles.'],
    ['How accurate is the Leaf Dashboard Guess-O-Meter (GOM) vs LeafPulse?', 'The factory Nissan GOM is notorious for wild mood swings because it weights the last few miles heavily plus a pessimistic fixed reserve near empty! LeafPulse computes physical aerodynamic drag (`v^2`), rolling resistance, elevation grade, real pack internal resistance `R0`, live HVAC kW draw, and true remaining kWh minus reserve — giving steady realistic arrival SOC bands!'],
    ['What does Nissan 8-year / 100,000-mile Capacity Warranty cover?', 'For 2016+ 30 kWh, 40 kWh, and 62 kWh Leafs (and 5-yr/60k on older 24 kWh now expired), if battery health drops to 8 of 12 capacity bars (~66% SOH) BEFORE 8 years / 100,000 miles from original in-service date (with annual check records and clean title—salvage/branded titles void warranty!), Nissan repairs or replaces the pack to restore >=9 bars! Note: 24 kWh warranty was 5-yr/60k capacity and 8-yr/100k defect only.'],
    ['What happens if my Leaf runs out completely to 0% / Turtle / stops moving?', 'When Turtle triggers, turn off climate heater/A/C immediately, switch hazards on, and glide smoothly under <=25 mph into the nearest safe parking lot or driveway. Once main contactors open, DO NOT cycle Ready repeatedly (drains 12V!). Plug into ANY nearby 120V standard wall outlet with your portable L1 cord for 30-45 minutes (~1-2 miles) or have a flatbed tow truck take you to a charger — never front-wheel tow!'],
    ['How should I store a Nissan Leaf if traveling away for 2 to 6 weeks?', 'Charge/drive the HV traction battery to ~50-65% SOC (never leave at 100% or <15% for weeks!), UNPLUG all OBD2 dongles and dashcams, check 12V battery health, and leave the J1772 charge cord UNPLUGGED from the wall (keeping the J1772 plugged in prevents deep-sleep on some years and slowly taxes the 12V!). A healthy Leaf parked at 55% SOC loses <1-2% per month safely.']
  ];

  return qas.map(([q, a]) =>
    `=== [COMPANION_QA | LeafPulse Master Coach | all] ${q} ===\n- Direct Companion Answer: ${a}`
  ).join('\n\n');
}

function buildDeepFleetAndEngineeringAddendum() {
  // High-value cross-year fault/part/spec quick-reference cards that cover subtle queries & VIN/part/sensor lookups
  const topics = [
    ['VIN Decoding Guide for Used Nissan Leaf Buyers (2011-2026)', 'BUYER_FRAUD', 'all', [
      'Digit 1 (Country): "J" = Oppama Japan built (all 2011-2012, some RHD/global, occasional early ZE1); "1" = Smyrna Tennessee USA built (2013-2025 US cars); "S" = Sunderland UK built (European market).',
      'Digit 4 (Chassis / Battery Code on US VINs): Check MY 2016 carefully — "A" typically identifies 24 kWh vs "B" identifying 30 kWh pack! Verify underhood/driver-door sticker kWh and read LeafPulse `2101` frame length (41 bytes ZE0/AZE0 vs expanded ZE1) + Gids/Ah.',
      'Digit 10 (Model Year Letter): B=2011, C=2012, D=2013, E=2014, F=2015, G=2016, H=2017, J=2018, K=2019, L=2020, M=2021, N=2022, P=2023, R=2024, S=2025, T=2026. Always run free NHTSA VIN recall lookup BEFORE signing any used purchase!'
    ]],
    ['BMS Tamper & Odometer/SOH Reset Forensic Detection Checklist', 'BUYER_FRAUD', 'all', [
      'Red Flag #1 — Unrealistic High SOH on Old Pack: A 2013-2016 24 kWh car showing "98-100% SOH / 12 Bars" MUST be verified via QC/L2 count, pack production date, and actual 80%->20% road drive kWh burn! Scammers use hacked Consult/CAN reset tools that zero SOH back to 100% temporarily; true SOH drops rapidly back toward real cell chemistry within ~300-800 miles!',
      'Red Flag #2 — Hx Conductance Mismatch: A freshly spoofed BMS displays 99% SOH alongside stale degraded **Hx < 55%** or high internal resistance `R0 > 130 mOhm` and big 80+ mV cell spread under throttle! Always stomp throttle briefly during test drive while watching LeafPulse `Safe Max kW` & `Weakest Cell Spread`!',
      'Red Flag #3 — Missing Ah vs Frame Signature: Compare reported Ah (`~62-66 Ah` new 24, `~79 Ah` new 30, `~115 Ah` new 40, `~176 Ah` new 62) directly against physical kWh consumed over a 20-mile loop (`miles / mi-per-kWh` vs `% SOC drop`).'
    ]],
    ['Battery Replacement, Pack Upgrades & Second-Life Solar Engineering', 'PACK_SWAP', 'all', [
      'Direct-Fit Physical Footprint Across 2011-2025: Amazingly, Nissan kept the exact underfloor pan mounting bolts cleanly aligned across 24, 30, 40, and 62 kWh packs (62 kWh sits ~15 mm lower on spacers/springs, needing upgraded stiffer rear coil springs on older ZE0/AZE0 conversions)!',
      'CAN-Bridge Requirement for Cross-Generation Swaps: Installing a 40 kWh or 62 kWh ZE1 pack into a 2011-2017 ZE0/AZE0 chassis requires an inline CAN translator module (Dala EV-Repair open-source Battery Emulator / Muxsan CAN bridge) installed on the battery plug so the older VCM understands new LBC frame scaling, max charge limits, and SOC/Gids accurately!',
      'Second-Life Off-Grid Solar Storage: Individual 7.6V Nissan 24 kWh modules (or full 14S 48V stacks wired with smart JKBMS / Batrium / Dala LilyGo CAN inverter bridges) serve reliably as stationary home solar batteries (Deye / Sol-Ark / Victron inverters) for another 10-15+ years at gentle 0.1-0.3C solar cycling!'
    ]],
    ['Complete Nissan Leaf OEM & Trusted Aftermarket Part Numbers Directory', 'DIY_REPAIR', 'all', [
      'Group 51R 12V Battery: AGM recommended (Optima YellowTop D51R, Duracell/DieHard/Duralast Platinum 51R AGM, or Ohmmu 12V LFP with heater). Terminal orientation is 51R (positive on left when facing front labels) — double-check BEFORE dropping battery in!',
      'Strut Tower Water Caps: Genuine Nissan #54330-ED000 (~$4 each, buys 2 for front struts under windshield cowl!) or clean DIY 3-inch flexible rubber chair tips + marine bearing grease.',
      'Reduction Gearbox Oil & Drain Plug Washers: Nissan Matic-S ATF (#999MP-MTS00P, need 2 quarts) + 2x copper crush gaskets #11026-JA00A (torque 25 ft-lbs).',
      'In-Cabin Air Microfilter: FRAM Fresh Breeze CF11177 / Bosch 6079C / Nissan OEM #27277-3NF0A (ZE0/AZE0) or #27277-5SA0A (ZE1).',
      'Front Axle Click Service Grease: Molykote M-77 (Dow Corning #08798-9010 Honda/Nissan OEM anti-fretting moly paste) + new cotter pins (#40262-2Y000).'
    ]],
    ['Tire, Suspension & Rust Prevention Deep Maintenance Manual', 'DIY_REPAIR', 'all', [
      'Low-Rolling-Resistance Tire Reality: Original Bridgestone Ecopia EP422 Plus / Michelin Energy Saver A/S deliver top range (+6-9% over performance all-seasons) thanks to stiff silica tread compounds, though wet braking & snow bite lag behind Michelin CrossClimate2 or Continental PureContact LS.',
      'TPMS Rotation & Cold Weather Pressure Drops: Rotate front/rear every 7,500 miles because heavy front electric torque (~236-250 lb-ft instantly at 0 mph!) chews front outer/inner shoulders ~2.5x faster than rears! Remember 10°F drop = ~1 PSI drop.',
      'Protecting Rear Caliper & Slide Pins From Regen Corrosion: Because Leaf drivers rarely stomp hydraulic brakes hard, rear caliper pins seize solid in rusty states, causing uneven pad drag and burning 15% range! Pull rear pins every spring, scrub clean, apply pure silicone brake grease (Sil-Glyde / Permatex Ceramic Purple), and run 2-3 Neutral high-speed stops monthly.'
    ]]
  ];

  return topics.map(([title, cat, chassis, bullets]) =>
    `=== [${cat} | LeafPulse Master Reference | ${chassis}] ${title} ===\n` +
    bullets.map(b => `- ${b}`).join('\n')
  ).join('\n\n');
}

function buildGranularDtcCombinationMatrix() {
  // Multi-symptom diagnostic fusion guide covering the exact pairings techs see on real Leaf scans
  const combos = [
    ['P312F / P0AA6 + A/C Fails To Cool', 'Faulty 360V electric A/C compressor winding insulation OR illegal PAG oil contamination injected by non-EV shop! Clear DTC, keep A/C OFF, confirm READY succeeds without tripping isolation.'],
    ['P312F / P0AA6 + Cabin Heater Cold', 'Failed high-voltage PTC cabin heater insulation element (very common 2011-2012 liquid PTC!). Clear DTC, keep Heat dial OFF/min temp, verify READY holds cleanly -> isolates PTC element 100%.'],
    ['C1109 + U1000 + P3102 + Random ABS/Shift Lights', 'Classic Dying 12V Battery Brownout Cascade! Nearly NEVER three broken modules simultaneously — swap aging 51R 12V battery, clear all 6 ECUs in ON mode, re-test before spending $1 on control modules.'],
    ['P3170 / P3171 + CHAdeMO Still Works Fine', 'Onboard AC Charger (OBC) IGBT/diode surge stage inside PDM (or 2011-2012 trunk box) failed! Car remains 100% safe to drive and DC fast-charge until OBC/PDM repair or salvaged swap.'],
    ['P0A80 + Cell #XX Dropping >250 mV Under Load', 'Localized Weak Cell Module! Inspect LeafPulse 96-cell grid below 25% SOC: if only 1-2 adjacent cell pairs sag sharply while other 94 pairs stay tightly grouped, module-level swap fixes the pack cleanly without replacing entire car!'],
    ['P312A + Recent Rear Seat / Carpet Work', 'Unlatched Orange Manual Service Disconnect (MSD) under rear hump! Push plug straight down firm AND slide top white/orange lock tab forward until firm click — clears P312A immediately after Ignition cycle!'],
    ['B2775 + Blower Fan Works Fine (0.0 kW Heat)', 'PTC heater HV fuse blown (40A HV junction box) OR failed heater water pump (2011-2012) OR dead PTC internal IGBT board. Check coolant pump buzz and energy screen Watts first.'],
    ['P3197 + Red 12V Battery Light in READY', 'DC-DC converter inside PDM stopped charging 12V (<12.4V while driving). Check positive-terminal main 100A/120A fusible link strip FIRST, verify inverter cooling pump runs, then inspect PDM.'],
    ['C1A6E / C1A70 + Freezing Sub-Zero Temps', 'Moisture-soaked old brake fluid freezing inside EDIB electro-hydraulic brake booster actuator! Flush fresh low-viscosity DOT4 LV brake fluid immediately + verify 12V battery crispness.'],
    ['P0A3F / Shudder + Loss of Regen On Salted Roads', 'Corroded/cracked traction motor resolver connector or chafed wire under front motor bay! Clean harness pins with contact cleaner & dielectric seal before condemning motor resolver.']
  ];

  return combos.map(([pair, verdict]) =>
    `=== [DTC_TREE | Multi-Code Correlation Matrix | all] Combined Fault Pattern: ${pair} ===\n` +
    `- Diagnostic Cross-Check & Resolution: ${verdict}`
  ).join('\n\n');
}

function buildLongFormOwnerCompanionManuals() {
  // Deep practical reference guides covering everyday questions, troubleshooting, trip planning, and DIY safety
  const articles = [
    {
      cat: 'COACHING_SCENARIO', src: 'LeafPulse Driving Coach', chassis: 'all',
      title: 'How To Drive Any Nissan Leaf For Maximum Winter & Highway Efficiency',
      lines: [
        'Speed Aerodynamic Dominance: Aero drag increases with the SQUARE of speed (power demand with CUBE!). Slowing from 75 mph down to 65 mph cuts aerodynamic drag by ~25% and increases real highway range by ~20-26% instantly — often beating charging time lost on a DC stop!',
        'Smart Winter Cabin Comfort Hierarchy: Heated seat (~45W) + Heated steering wheel (~35W) consume only 80 Watts total (~0.08 kW), whereas resistive cabin air heating burns 3,000–4,500 Watts (~3.5-4.5 kW — 50x more energy!). Pre-heat the cabin for 15 minutes WHILE STILL PLUGGED IN to your L1/L2 cord each morning so battery starts warm and cozy before unplugging.',
        'Recirculation Trick Without Windshield Fogging: On pure electric heat, set temperature to crisp 66-68°F on manual Fan 1-2 with Floor+Defrost or Partial Recirculation (`HOLD` Mode/Recirc button 2 sec on some trims for split semi-recirc!), keeping A/C compressor light engaged briefly whenever glass fogs so interior stays dry without throwing away all heated cabin air!',
        'Smooth Throttle & Momentum Recovery: Watch LeafPulse instant kW or dash bubble ring — keeping launch gently under ~30-45 kW and gliding smoothly toward red lights using light throttle rather than oscillating power/regen recovers 8-12% extra urban miles effortlessly.'
      ]
    },
    {
      cat: 'BUYER_FRAUD', src: 'LeafPulse Pre-Purchase Field Guide', chassis: 'all',
      title: 'Complete 20-Minute Used Nissan Leaf Pre-Purchase Inspection Script',
      lines: [
        'Before Starting Car: Inspect tire shoulders (uneven inside/outside edges signal toe alignment or front suspension wear), peek under windshield wiper cowl plastic corners for rusty shock strut top nuts, verify 12V battery date sticker & clean terminals, check manufacture month/year on driver B-pillar decal (mid-2014+ Lizard on AZE0!).',
        'Plug In LeafPulse OBD Adapter (2 Minutes): Read all 6 ECUs immediately for stored/cleared DTCs (`P3170` charger, `P0AA6` isolation, `P0A80` pack, `C1109` 12V), record exact `SOH %`, `Hx %`, `Ah`, `QC count`, `L2 count`, and inspect `2102` 96-cell voltage grid at rest (`<=20 mV` healthy).',
        'Verify Genuine Equipment Options Visually: Open front charge flap — check whether TWO ports exist (small J1772 AC on right + BIG round CHAdeMO DC port on left!) — never trust dealer listings blindly on S/SV trims! Start Heat MAX and verify hot air within 90 seconds (catches blown $1,500 PTC heaters!). Start A/C MAX and confirm ice-cold vent air when parked stationary.',
        '10-Minute Stress Test Drive: Drive up a moderate hill or merge firmly at 50-65 mph while watching LeafPulse Cell Spread (`2102`) and Weakest Cell voltage: healthy pack holds spread under ~35-50 mV during hard 70-100 kW acceleration; failing weak cells plunge >120-250 mV below neighbors! Listen at 5 mph forward-reverse shifts for axle hub click (`NTB12-055`) and plug into BOTH a public L2 station (verify 6.6 kW vs 3.6 kW vs dead OBC!) and a CHAdeMO fast station for 3 minutes.'
      ]
    },
    {
      cat: 'EV_ENGINEERING', src: 'LeafPulse Battery Physics Lab', chassis: 'all',
      title: 'Deep Dive: How SOH, Hx Conductance, Ah, Gids, Internal Resistance R0 & Lithium Plating Work',
      lines: [
        'SOH (State of Health %): Ratio of current pack Ampere-hour (Ah) capacity divided by factory nominal rated Ah (`~65.6 Ah` on 24 kWh, `~79.5 Ah` on 30 kWh, `~115 Ah` on 40 kWh, `~176 Ah` on 62 kWh). Determines total energy bucket size — roughly tracks long-term capacity loss.',
        'Hx (Cell Conductance / Health Index %): Inverted proxy for pack internal impedance tracked inside LBC (`2101`/`2106`). While SOH drops slowly with calendar fade, Hx often drops EARLIER as cells age thermally or build resistive SEI layers! A Leaf showing `78% SOH` with `82% Hx` drives stoutly with tight voltage; a Leaf showing `78% SOH` with `42% Hx` sags violently on highway hills and triggers early Turtle!',
        'Internal Resistance R0 (Milliohms) & Ohm\'s Law Sag (`dV = I * R0`): Under a hard 60 kW (~170 A) freeway merge, a crisp healthy pack (`R0 ~ 60 mOhm`) sags ~10 V across the pack (~0.10 V per cell); an aged cold pack (`R0 ~ 180 mOhm`) sags **~30.6 V across the pack (~0.32 V per cell)**, slamming low-SOC cells straight through the ~3.0 V Turtle floor even when dash SOC claims 22%!',
        'Lithium Plating Risk: Fast-charging any graphite-anode Li-ion cell when cell core temperature sits below freezing (<32°F / 0°C) forces lithium ions to plate metallic whiskers onto the graphite surface rather than intercalating smoothly — permanently stealing capacity AND raising micro-short risk (exact mechanism behind NHTSA 24V-700/25V-655 fast-charge precautions!).'
      ]
    },
    {
      cat: 'OWNER_MANUAL', src: 'LeafPulse Emergency Preparedness', chassis: 'all',
      title: 'Sub-Zero Snowstorm, Hurricane Power Outage & Flat-Tire Emergency Playbook',
      lines: [
        'Stranded in Blizzards / Traffic Standstill: A gasoline car idling burns 0.4–0.7 gal/hr AND carries deadly carbon monoxide exhaust risk if snowdrifts block the tailpipe! A stranded Nissan Leaf sitting safely in Park + READY emits ZERO exhaust, uses only ~0.8-1.4 kW cycling cabin warmth + heated seats (pulse heater 10 min on / 15 min off with blanket + floor vent!), keeping occupants warm for **20–40+ hours** off a half-full 40/62 kWh pack!',
        'Home Power Outage Backup Routine: Park Leaf outside garage facing clear air (even though zero CO exists, safe fire clearance for external inverter!), press brake + Power into **READY** mode (turns on DC-DC ~13.8V 140A supply!), attach heavy short 4 AWG cables from clean 12V battery posts to a 1000W pure-sine inverter, plug extension cord into kitchen refrigerator/freezer + router + phone/medical chargers, and turn interior/exterior headlights OFF.',
        'Flat Tire Reality (Slime Pump vs True Patch vs Compact Spare): Nissan factory orange sealant goo ruins inside-wheel TPMS pressure sensor valves cleanly ~60% of the time if used! Carry a $12 sticky-rope plug repair kit + pliers + compact 12V inflator first for simple nail punctures (keeps TPMS intact!), or stow an OEM 5x114.3 T135/80D16 compact temporary doughnut spare for rural road trips.'
      ]
    },
    {
      cat: 'WIRING_PINOUT', src: 'Nissan Service & Diagnostics', chassis: 'all',
      title: 'Step-By-Step Electrical Multimeter & 12V Charging System Test Guide',
      lines: [
        'Test 1 — True 12V Open-Circuit Resting Health: Power car completely OFF, wait 15 minutes with doors shut, probe directly across 12V posts (Red +, Black -). Readings: **12.60–12.80 V** = 100% charged healthy; **12.40 V** = ~75% (top up soon); **<=12.15 V** = <40% critically low/sulfated (high risk of random `C1109`/`U1000`/no-READY lockouts!).',
        'Test 2 — Bootup Inrush Sag Test: Keep voltmeter on 12V posts while pressing Brake + Start button to enter READY. A healthy 51R battery shouldn\'t sag below **~11.2 V** during relay pull-in; dropping to **8.5–10.3 V** during boot confirms high internal plate sulfation — replace before winter!',
        'Test 3 — DC-DC Converter Charging Output Check: In steady READY mode (turn headlights High Beam ON + Blower MAX to put ~35A load on 12V bus!), meter across 12V posts MUST jump smoothly to **13.4–14.4 V** within 5 seconds. Reading steady **<=12.2 V** in READY flags dead DC-DC fusible link on positive post, loose IBS negative current collar, or failing PDM (`P3197`).'
      ]
    }
  ];

  return articles.map(a =>
    `=== [${a.cat} | ${a.src} | ${a.chassis}] ${a.title} ===\n` +
    a.lines.map(l => `- ${l}`).join('\n')
  ).join('\n\n');
}

function buildGranularScenarioCoachingMatrix() {
  // Real-world driving & trip coaching decision cards:
  // Pack Capacity x Health Band x Current SOC x Trip Scenario -> exact energy math, speed cap, HVAC plan & charge strategy
  const packs = [
    { id: 'ze0_24', name: '24 kWh Leaf', usableNew: 21.3, reserve: 1.4 },
    { id: 'aze0_30', name: '30 kWh Leaf', usableNew: 27.5, reserve: 1.7 },
    { id: 'ze1_40', name: '40 kWh Leaf', usableNew: 36.0, reserve: 2.1 },
    { id: 'ze1_62', name: '62 kWh Leaf Plus', usableNew: 56.0, reserve: 2.9 }
  ];
  const sohs = [92, 82, 72, 62, 52];
  const socs = [90, 70, 50, 30, 18];
  const trips = [
    {
      key: 'Freezing 15°F Winter Highway',
      whPerMi: 415,
      coach: 'Drop cruise to 58-60 mph, use seat/wheel heaters (80W) + 66°F Defrost Floor Fan-1 rather than blasting MAX PTC heater, ensure tires are topped to 38 PSI cold, and stop before SOC reaches 15% to guard against cold voltage cliff.'
    },
    {
      key: 'Steady 68 mph Summer Interstate',
      whPerMi: 335,
      coach: 'Aero drag dominates at 68 mph — easing back just 5 mph to 63 mph stretches safe miles ~16%! Watch pack temp bars if stacking >1 CHAdeMO stop in heat, and charge only up to ~75-80% to avoid slow taper & Rapidgate heat.'
    },
    {
      key: 'Mountain Pass Climb (+2,500 ft Elevation)',
      whPerMi: 440,
      coach: 'Gravitational climb costs ~3.4 kWh extra up the pass, though descending recovers ~60-65% via B-mode/e-Pedal! Monitor weakest cell spread on steep throttle hills so low cells stay above ~3.25V.'
    },
    {
      key: 'Mild 65°F City / Suburban Errands (35-45 mph)',
      whPerMi: 225,
      coach: 'Peak efficiency sweet spot (~4.4 mi/kWh)! Smooth gliding in D-mode or B-mode maximizes real miles; climate AC eco draws <0.4 kW gently.'
    },
    {
      key: 'Heavy Rain & 20 mph Headwind Commute',
      whPerMi: 365,
      coach: 'Standing water drag + headwind add +25-32% energy burn! Slow down to 55-60 mph, enable crisp windshield A/C dehumidifier defrost, and protect a solid 18-20% arrival safety reserve.'
    }
  ];

  const blocks = [];
  for (const pk of packs) {
    for (const soh of sohs) {
      const capAtSoh = Math.round(pk.usableNew * (soh / 100) * 10) / 10;
      for (const soc of socs) {
        const storedKwh = Math.round(capAtSoh * (soc / 100) * 10) / 10;
        const safeDriveKwh = Math.max(0.4, Math.round((storedKwh - pk.reserve * 0.75) * 10) / 10);
        for (const tr of trips) {
          const safeMiles = Math.max(1, Math.round((safeDriveKwh * 1000) / tr.whPerMi));
          const critWarning = soc <= 20
            ? 'CRITICAL LOW BUFFER: Avoid steep highway hills & >55 mph bursts; plug into nearest L2/CHAdeMO or slow smoothly to 35-45 mph immediately.'
            : (soh <= 55 ? 'AGED PACK CAUTION: Aged cell impedance spikes under cold or heavy throttle — verify cell spread <80 mV in LeafPulse before pushing range limits.' : 'Healthy reserve margin when adhering to speed & HVAC targets.');
          blocks.push(
            `=== [COACHING_SCENARIO | LeafPulse Live Trip Coach | ${pk.id}] ${pk.name} (${soh}% SOH) at ${soc}% SOC — ${tr.key} ===\n` +
            `- Instant Physics Budget: Total pack capacity at ${soh}% SOH is ~${capAtSoh} kWh; starting at ${soc}% SOC gives ~${storedKwh} kWh stored (~${safeDriveKwh} kWh safe usable above ~${pk.reserve} kWh emergency reserve).\n` +
            `- Realistic Safe Distance & Burn Rate: Expect ~${tr.whPerMi} Wh/mi (${(1000 / tr.whPerMi).toFixed(1)} mi/kWh) -> plan maximum **${safeMiles} safe miles** before LBW/VLBW reserve! ${critWarning}\n` +
            `- Tactical Coaching Action: ${tr.coach}`
          );
        }
      }
    }
  }
  return blocks.join('\n\n');
}

function buildComponentAndTelemetryReferenceCards() {
  const specs = [
    ['OBD2 Metric: SOH (State of Health %)', 'EV_ENGINEERING', 'all', 'Measures remaining Ampere-hour energy capacity vs brand-new factory nominal pack rating. Below ~66% SOH (8 of 12 bars), a MY2016+ 30/40/62 kWh Leaf under 8yr/100k miles qualifies for Nissan battery warranty claim.'],
    ['OBD2 Metric: Hx (Battery Conductance %)', 'EV_ENGINEERING', 'all', 'Tracks internal battery cell conductance (inverse impedance/resistance). Drops BEFORE SOH on thermally stressed or cold packs. Healthy Hx sits close to or above SOH; Hx <45% predicts heavy voltage sag and early Turtle under throttle!'],
    ['OBD2 Metric: Cell Spread (Max-Min mV)', 'BATTERY_SCIENCE', 'all', 'Voltage gap between highest and lowest of the 96 series cell pairs (`2102`). <=18 mV rested is mint; 25-50 mV wants an occasional 100% top balance (`2103` shunts); >=120-250 mV dropping under load points directly to a failing cell pair index!'],
    ['OBD2 Metric: R0 Pack Internal Resistance (mOhm)', 'EV_ENGINEERING', 'all', 'Calculated from `deltaV / deltaI` during load steps (`0x1DB`). New warm Leaf packs measure ~45-75 mOhm; aged or freezing packs rise to 130-240+ mOhm, losing more energy to internal I^2*R heat and sagging into Turtle earlier.'],
    ['OBD2 Metric: Ah (Amp-Hour Capacity)', 'BATTERY_SCIENCE', 'all', 'Exact coulomb capacity tracked inside LBC (`2101`/`2106`). New factory baselines: ~65.6 Ah (24 kWh), ~79.5 Ah (30 kWh), ~115.4 Ah (40 kWh), ~176 Ah (62 kWh). Divide live Ah by nominal Ah to double-check honest SOH!'],
    ['OBD2 Metric: Gids (80 Wh Energy Counter)', 'CAN_PROTOCOL', 'all', 'Nissan BMS proprietary remaining stored energy unit (`0x5BC`), where 1 Gid = 80 Wh (0.080 kWh). Tracks real usable pack kWh far more consistently than the dashboard GOM miles indicator.'],
    ['OBD2 Metric: Shunt Balancing Bitmap (2103)', 'CAN_PROTOCOL', 'all', 'Displays passive ~30 mA bleed resistors switched ON per cell pair near full charge (>4.05V/cell) to lower high pairs toward pack minimum. Confirms BMS balancer hardware works cleanly after repair or swap!'],
    ['OBD2 Metric: Pack Thermistors 1-4 (2104)', 'CAN_PROTOCOL', 'all', 'Measures module temperatures front/mid/rear-left/rear-right in °C/°F. Critical for predicting Rapidgate throttling (>110°F), winter lithium plating safety (<32°F DCFC), and spotting faulty sensor readings (-40°C/Sensor 3 omitted).'],
    ['OBD2 Metric: EVSE Pilot Amps & OBC Output kW (0x5BF)', 'CHARGING_GUIDE', 'all', 'Reads maximum current advertised by plugged-in J1772 wall cord (12A L1 vs 16A/24A/30A/32A L2) and actual DC power flowing into pack. Spots undersized cords, brownouts (`P3160`), and throttling EVSEs cleanly!'],
    ['OBD2 Metric: Live Heater & A/C Compressor Watts (0x54F)', 'RANGE_PHYSICS', 'all', 'Shows real-time HV draw in Watts pulled by PTC cabin heater (up to 4,500W) and electric scroll A/C/heat-pump compressor (300-2,500W). Instantly diagnoses dead PTC heating (0 W on Heat MAX -> B2775) or A/C load!'],
    ['OBD2 Metric: 12V Aux Bus Voltage & Current Shunt', 'WIRING_PINOUT', 'all', 'Checks resting 12V open-circuit health (12.5-12.8V healthy; <=12.1V dying -> C1109/no-READY risk!) and active READY DC-DC float voltage (13.0-14.4V).'],
    ['OBD2 Metric: Quick Charge (QC) & L1/L2 Event Counters', 'BUYER_FRAUD', 'all', 'Lifetime tally stored in LBC (`2101`/`2106`) distinguishing gentle overnight AC home-charged Leafs (95% L2s) from heavy commercial DC fast-charge heat exposure.'],
    ['Parts Spec: Windshield Wipers (All Years)', 'DIY_REPAIR', 'all', 'Driver side 26-inch standard J-hook blade, passenger side 16-inch J-hook blade, rear hatch specialized 10-inch (ZE0/AZE0) or 11-inch (ZE1) resin beam blade.'],
    ['Parts Spec: Headlight & Exterior Bulbs (ZE0/AZE0/ZE1)', 'DIY_REPAIR', 'all', 'Halogen S/SV trims commonly use H13 (2011-2017 dual filament) or H11 low / 9005 high (2018-2025 halogen); SL & LED-Package cars use sealed factory LED low-beam projectors paired with H9 halogen high beams (upgradable cleanly to quality H9/LED units).'],
    ['Parts Spec: 12V Key Fob Coin Battery & Reset', 'OWNER_MANUAL', 'all', '2011-2017 ZE0/AZE0 Intelligent Key fobs take **CR2025** 3V lithium coin cell; 2018-2025 ZE1 fobs commonly take **CR2032** (always match existing number inside fob cover!). Emergency start with dead battery: press fob flat against Start button while braking!'],
    ['Parts Spec: Torque Quick-Card (Wheels, Plugs, Suspension)', 'FSM', 'all', 'Wheel lugs = 83 ft-lbs (113 Nm) star pattern; Reduction gearbox drain & fill plugs = 25 ft-lbs (34 Nm) new crush washers; Front strut top nuts = 26 ft-lbs (35 Nm); Front axle hub nut = 92-133 ft-lbs per year TSB; Brake caliper slide pins = 25 ft-lbs; Bracket bolts = 95 ft-lbs.'],
    ['Buyer ROI Card: Dead 12V / C1109 / Clicking Startup Deal', 'BUYER_FRAUD', 'all', 'Seller thinks "EV battery/computer broke" -> scan all 6 ECUs in LeafPulse: if only 12V is 11.4V + `C1109`/`U1000`/`P3102` and HV pack SOH/spread look healthy, fix costs $160-$220 for a fresh Group 51R AGM battery! Massive negotiation win!'],
    ['Buyer ROI Card: Bad 3.6/6.6 kW Onboard Charger (`P3170`) Used Listing', 'BUYER_FRAUD', 'all', 'Car drives & CHAdeMO fast-charges fine yet refuses AC Level 1/2 charging (`P3170`/`P3171`). Used salvage PDM/OBC swaps cost ~$400-$950 parts + ~3-4 hrs mechanic HV LOTO labor; demand >=$1,500-$2,000 discount before buying!'],
    ['Buyer ROI Card: Bad PTC Cabin Heater (`B2775`) or PAG-Contaminated A/C (`P312F`)', 'BUYER_FRAUD', 'all', 'Failed liquid PTC heater (`2011-2012`) runs ~$600-$1,400 repaired; PAG-oil contaminated A/C compressor isolation fault (`P0AA6`/`P312F`) requires compressor + condenser + full line flush ($1,800-$3,000!). Always test BOTH Heat MAX & A/C MAX and scan for pending P312F before buying!']
  ];

  return specs.map(([title, cat, chassis, body]) =>
    `=== [${cat} | LeafPulse Technical Dossier | ${chassis}] ${title} ===\n- Specification & Field Guidance: ${body}`
  ).join('\n\n');
}

function buildSpeedTempGradePhysicsMatrix() {
  const speeds = [25, 35, 45, 55, 60, 65, 70, 75];
  const temps = [
    { label: '10°F (-12°C) Deep Freeze', hvacKw: 2.2, coldDragFactor: 1.18 },
    { label: '35°F (2°C) Chilly Damp', hvacKw: 1.1, coldDragFactor: 1.09 },
    { label: '68°F (20°C) Ideal Mild', hvacKw: 0.25, coldDragFactor: 1.00 },
    { label: '98°F (37°C) Hot Sunbelt A/C', hvacKw: 0.95, coldDragFactor: 0.99 }
  ];
  const grades = [
    { label: 'Flat Road (0% Grade)', gradePct: 0 },
    { label: 'Rolling Climb (+3% Sustained Grade)', gradePct: 3 },
    { label: 'Long Descent (-3% Regen Grade)', gradePct: -3 }
  ];

  const blocks = [];
  for (const spd of speeds) {
    // Aerodynamic + rolling baseline at 68F flat:
    // Rolling ~ 115 Wh/mi + Aero ~ 0.044 * v^2 Wh/mi
    const baseAeroRollWh = 115 + 0.044 * spd * spd;
    for (const t of temps) {
      for (const g of grades) {
        // Gravity grade term on ~3,550 lb (1,610 kg) Leaf: ~4.35 Wh/mi per 1% uphill, ~62% captured regen downhill
        const gradeWh = g.gradePct >= 0
          ? g.gradePct * 44
          : g.gradePct * 44 * 0.62;
        const hvacWhPerMi = (t.hvacKw * 1000) / Math.max(15, spd);
        const whPerMi = Math.max(85, Math.round(baseAeroRollWh * t.coldDragFactor + gradeWh + hvacWhPerMi));
        const miPerKwh = (1000 / whPerMi).toFixed(2);
        const drawKw = ((whPerMi * spd) / 1000).toFixed(1);
        const r24 = Math.round((16.5 * 1000) / whPerMi); // realistic 80% SOH 24 kWh usable ~16.5 kWh
        const r40 = Math.round((30.5 * 1000) / whPerMi); // realistic ~88% SOH 40 kWh usable ~30.5 kWh
        const r62 = Math.round((48.0 * 1000) / whPerMi); // realistic ~88% SOH 62 kWh usable ~48.0 kWh

        blocks.push(
          `=== [RANGE_PHYSICS | Aerodynamic & Thermodynamic Simulation | all] Speed ${spd} mph · ${t.label} · ${g.label} ===\n` +
          `- Physics Energy Rate: ~${whPerMi} Wh/mi (${miPerKwh} mi/kWh) drawing ~${drawKw} kW average propulsion + ${t.hvacKw} kW HVAC load.\n` +
          `- Practical Range Across Packs: Healthy 24 kWh (~16.5 kWh usable) -> ~${r24} mi; 40 kWh (~30.5 kWh) -> ~${r40} mi; 62 kWh Plus (~48.0 kWh) -> ~${r62} mi.`
        );
      }
    }
  }
  return blocks.join('\n\n');
}

function buildYearByBarsBuyerDossiers() {
  const gens = [
    { years: [2011, 2012], chassis: 'ze0_24', label: 'ZE0 24 kWh', newKwh: 21.3, warranty: 'Expired factory pack warranties; prioritize verified HVAC/OBC & lowest cost.', baseNote: 'Trunk 3.6 kW OBC, liquid PTC heater, Oppama Japan quality build.' },
    { years: [2013, 2014, 2015], chassis: 'aze0_24', label: 'AZE0 24 kWh', newKwh: 21.3, warranty: '2015 & late-2014 carry heat-resistant Lizard chemistry.', baseNote: 'Underhood PDM (SV/SL 6.6 kW + Heat Pump + B-mode); pull 2G/3G TCU fuse if 12V drains.' },
    { years: [2016, 2017], chassis: 'aze0_30', label: 'AZE0 30 kWh', newKwh: 27.5, warranty: 'MUST verify NTB18-039 LBC firmware & 2017 late-year 8-yr/100k coverage!', baseNote: 'Verify 4th VIN char ("B"=30 kWh); 8-bar claim eligibility on un-expired clean-title 2017s replaces pack with 40 kWh!' },
    { years: [2018, 2019, 2020, 2021, 2022], chassis: 'ze1_40', label: 'ZE1 40 kWh', newKwh: 36.0, warranty: 'Active 8-year / 100,000-mile defect & 8-bar capacity warranty on newer years!', baseNote: '147 hp EM57 motor, e-Pedal, CarPlay/AA (std 2020+ S), verify NHTSA 24V-700/23V-525 recalls.' },
    { years: [2019, 2020, 2021, 2022, 2023, 2024, 2025], chassis: 'ze1_62', label: 'ZE1 Plus 62 kWh', newKwh: 56.0, warranty: '8-year / 100,000-mile defect & 8-bar capacity warranty!', baseNote: '214 hp motor, 100 kW peak CHAdeMO hardware, longest range classic Leaf hatchback.' }
  ];

  const barTiers = [
    { bars: 12, soh: '85-100%', verdict: 'Mint / Exceptional Battery Health', suit: 'Full range commute, ideal top-tier keeper or buyer pick.' },
    { bars: 11, soh: '79-84%', verdict: 'Healthy Everyday Commuter Pack', suit: 'Zero functional worry for normal daily driving; inspect cell spread <25 mV.' },
    { bars: 10, soh: '73-78%', verdict: 'Solid Mid-Life Used Pack', suit: 'Great budget value if priced fairly and resting/throttle cell spread stays uniform (<35 mV).' },
    { bars: 9, soh: '66-72%', verdict: 'Mature Aging Pack (Winter Reserve Shrinks)', suit: 'Still reliable for shorter local loops; budget ~35% winter range shrink carefully.' },
    { bars: 8, soh: '60-65%', verdict: '8-Bar Warranty Threshold / Local City Runabout', suit: 'Check 8yr/100k eligibility FIRST on 2017-2025 clean-title cars! Out of warranty, buy ONLY at steep discount for <30-60 mi errands.' },
    { bars: 6, soh: '47-55%', verdict: 'Heavily Degraded Pack (Grocery-Getter or Swap Candidate)', suit: 'Expect rapid winter sag & Turtle risks under hills; worth buying primarily as a cheap chassis candidate for a 40/62 kWh pack swap!' }
  ];

  const blocks = [];
  for (const g of gens) {
    for (const yr of g.years) {
      for (const bt of barTiers) {
        const midSoh = parseInt(bt.soh.split('-')[0], 10) + 2;
        const estKwh = Math.round(g.newKwh * (midSoh / 100) * 10) / 10;
        const realMiles = Math.round(Math.max(1.0, estKwh - 1.5) * 3.6);
        blocks.push(
          `=== [BUYER_FRAUD | Used Market Valuation & Audit | ${g.chassis}] ${yr} ${g.label} Showing ${bt.bars}/12 Capacity Bars (${bt.soh} SOH) ===\n` +
          `- Capacity & Real Range: Expect ~${estKwh} kWh usable energy (~${realMiles} real mixed-weather miles). Condition: ${bt.verdict}.\n` +
          `- Buyer Suitability & Audit Focus: ${bt.suit} (${g.warranty}) Architecture check: ${g.baseNote}`
        );
      }
    }
  }
  return blocks.join('\n\n');
}

function buildStepByStepWorkshopCards() {
  const procedures = [
    ['DIY Procedure: Reduction Gearbox Matic-S Drain & Refill (45 Minutes)', 'DIY_REPAIR', 'all', '1. Chock rear wheels, jack front evenly onto rated jack stands at front crossmember/pinch welds (NEVER floor battery pan!). 2. Remove undertray plastic clips. 3. Crack UPPER 10mm hex FILL plug FIRST (confirms you aren\'t trapped drained!). 4. Drain old dark ATF cleanly from LOWER drain plug; clean magnet tip carefully. 5. Install drain plug with fresh copper washer (11026-JA00A), torque 25 ft-lbs. 6. Pump ~1.4-1.55 quarts genuine Nissan Matic-S ATF through upper hole until gentle trickle overflows level, reinstall fill plug with new washer torqued 25 ft-lbs.'],
    ['DIY Procedure: Neutral Scrub To Fix Grabby / Rusty Low-Speed Brakes', 'DIY_REPAIR', 'all', '1. Pick dry empty straight neighborhood or rural stretch with zero tailgaters. 2. Accelerate smoothly to ~35-40 mph. 3. Push & hold Leaf shifter LEFT 1 full second to select Neutral (N) cleanly while moving. 4. Apply firm smooth hydraulic foot brake down to ~10 mph (pure pads squeeze rotors cleanly without regen masking them!). 5. Shift back to D and repeat 2-3 times gently until grinding stops. Never overheat pads!'],
    ['DIY Procedure: Front Axle Hub Spline Molykote Click Cure (NTB12-055)', 'DIY_REPAIR', 'all', '1. Break wheel lug torque slightly on ground, jack front wheel onto stand, remove wheel. 2. Pop center grease cap, remove cotter pin & castle nut (impact or breaker bar while helper holds brake!). 3. Push splined half-shaft axle inward ~1 inch from hub face (don\'t pop inner CV tripod out!). 4. Clean rusty spline shoulder with brake cleaner, coat spline face generously with Molykote M-77 anti-fretting paste. 5. Pull shaft back out, install nut torqued to ~92-118 ft-lbs (FSM year spec) + brand new cotter pin!'],
    ['DIY Procedure: Installing Strut Tower Water Caps (#54330-ED000)', 'DIY_REPAIR', 'all', '1. Pop hood and snap off the two round plastic inspection covers hiding inside left/right windshield black plastic cowl corners. 2. Blow or vacuum any standing pine needles, rust flakes, and moisture sitting inside the deep cupped shock mount recess. 3. Coat protruding strut stud threads and 3 nuts lightly with thick marine bearing grease or Fluid Film. 4. Press Nissan OEM cap #54330-ED000 (or snug 3-inch flexible rubber furniture cap) cleanly over mount hole so cowl runoff sheds dry!'],
    ['DIY Procedure: Cabin Air Filter Swap Behind Lower Glovebox', 'DIY_REPAIR', 'all', '1. Open passenger door and sit comfortably facing lower footwell. 2. Look along left vertical wall of under-dash HVAC box (behind lower glovebox corner — no full glovebox removal needed on ZE0/AZE0, though lowering glovebox stoppers gives clearer vision!). 3. Pop narrow vertical plastic cover clip cleanly. 4. Pinch & snake flexible filter out sideways (note printed airflow arrow pointing toward rear seats!). 5. Vacuum trapped oak leaves inside housing and slide charcoal FRAM CF11177 / OEM filter snugly into upper/lower tracks.'],
    ['DIY Procedure: Emergency Manual J1772 Charge Handle Unlock', 'OWNER_MANUAL', 'all', '1. If J1772 handle refuses to pull clear after charging finishes, first verify Auto-Lock switch on dash panel wasn\'t toggled LOCK & press key fob Unlock TWICE firmly. 2. Still stuck (frozen pin or solenoid jammed)? Pull interior hood release handle, prop hood, reach just above the front nose latch area behind radiator crossmember for the emergency manual orange/white pull cable loop (ZE1/late AZE0 — some early models unplug 10mm back cover bolts). 3. Pull gently straight back to retract lock plunger while lifting J1772 latch!'],
    ['DIY Procedure: Group 51R 12V Battery Replacement Without Corrupting Settings', 'DIY_REPAIR', 'all', '1. Power Leaf completely OFF, unplug any J1772 cord, move key >15 feet away, wait 5 minutes until ECUs click asleep. 2. Loosen NEGATIVE (-) 10mm black clamp FIRST and tuck safely away from post; THEN loosen POSITIVE (+) 10mm red cover & terminal clamp cleanly (keep wrench clear of chassis metal to avoid sparks!). 3. Unbolt hold-down J-hooks, lift old 51R out upright, scrub tray, drop fresh 51R AGM (check left/right + terminal polarity!). 4. Connect POSITIVE (+) first, NEGATIVE (-) last, reset driver window auto-up (hold up 3 sec), verify READY holds 13.8-14.4V in LeafPulse!'],
    ['DIY Procedure: Safe High-Voltage Lockout-Tagout (MSD Removal)', 'FSM', 'all', '1. Switch car completely OFF, move Intelligent Key fob 25+ ft clear, verify doors unlocked if accessing rear floor. 2. Disconnect 12V battery NEGATIVE (-) post first. 3. Put on tested Class 0 1000V rubber lineman gloves + leather outer protectors. 4. Pry open center rear passenger floor carpet cover & unbolt small steel MSD shield. 5. Slide locking lever back, flip lever up 90°, pull orange MSD plug straight out completely. 6. Set a kitchen timer for a MANDATORY 10 MINUTES before touching any orange cables so inverter bus capacitors bleed down safely (<50V), then confirm 0 VDC with CAT III/IV meter!'],
    ['DIY Procedure: Checking Electric Inverter & Charger Coolant Circulation', 'DIY_REPAIR', 'all', '1. Pop hood while vehicle is COLD and inspect the translucent coolant reservoir(s) — level must sit cleanly between MIN and MAX lines filled with blue Nissan Long-Life Coolant. 2. Leave cap unscrewed safely (cold system is unpressurized!) and have helper press Power TWICE without brake (Ignition ON) or plug in L2 charger. 3. Look directly inside reservoir neck while placing ear gently near pump below radiator: you must see brisk continuous coolant ripple/swirling and hear steady smooth electric pump whir! Zero swirling = air pocket or dead electric water pump risking summer Turtle/P3166!'],
    ['DIY Procedure: Pairing & Reading All 6 ECUs Cleanly With LeafPulse OBD', 'CAN_PROTOCOL', 'all', '1. Plug genuine OBDLink MX+ (best 2011-2025), OBDLink CX (2013-2025 BLE), or Vgate vLinker MC+ into driver knee OBD port (car OFF or ON). 2. For full 6-ECU scan (`LBC`, `VCM`, `PDM`, `INV`, `ABS`, `BCM`), press Power TWICE without brake (Ignition ON) or hold Brake + Power into READY so all modules are awake on the 500 kbps CAN bus! 3. Open LeafPulse -> Connect Adapter -> wait for `2101` + `2102` 96-cell handshake. Always unplug cheap non-sleeping ELM327 clones when parking for days!'],
    ['DIY Procedure: Re-Calibrating Pinch-Protection Driver Power Window After 12V Swap', 'OWNER_MANUAL', 'all', '1. After disconnecting 12V battery, the driver automatic one-touch window loses top/bottom pinch memory. 2. Enter ON or READY mode, push driver window switch DOWN holding continuously until glass hits bottom + hold 2 extra seconds. 3. Pull switch UP holding continuously until glass closes fully + keep holding UP for 3–5 full seconds. Auto-up/down works crisply again!'],
    ['DIY Procedure: Checking Rear Bumper Parking Sensors & ProPILOT Front Emblem Radar', 'OWNER_MANUAL', 'all', '1. In slush/wet snow, thin salty ice coats the smooth plastic Nissan emblem housing the millimeter-wave radar (ZE1) and upper windshield ADAS camera window, causing "AEB / ProPILOT Unavailable" amber lights. 2. Pull over safely, wipe front emblem face clean with warm damp cloth (never scrape with metal keys!), wipe top wiper sweep zone clean, and switch wiper defroster / defogger on. Normal radar lock restores automatically within ~3 minutes of clear driving!']
  ];

  return procedures.map(([title, cat, chassis, steps]) =>
    `=== [${cat} | LeafPulse Workshop Handbook | ${chassis}] ${title} ===\n- Complete Step-By-Step Instructions: ${steps}`
  ).join('\n\n');
}

function buildRegionalMarketCards() {
  const markets = [
    ['UK & European Nissan Leaf Specs (Sunderland Built, Type 1 / Type 2 Ports)', 'MODEL_GUIDE', 'all', '2011-2017 European ZE0/AZE0 use Type 1 J1772 AC + CHAdeMO; 2018+ European ZE1 switched AC inlet to 7-pin **Type 2 Mennekes** (still single-phase 6.6 kW / 32A max, NOT 3-phase 11/22 kW!) paired with CHAdeMO DC. European Nissan packs carry 8-year / 160,000 km (<9 bars) capacity warranty on 30/40/62 kWh models. Note: Sunderland UK-built Leafs begin VIN with "SJN".'],
    ['Japanese Domestic Market (JDM) Imports in New Zealand, Australia & UK', 'MODEL_GUIDE', 'all', 'Popular RHD Japanese auction Leafs (VIN starting `ZE0-` or `AZE0-` or `ZE1-`) run identical EV-CAN / LBC cell physics and CHAdeMO fast ports! Watch critical differences: (1) Factory SD-card head unit menus & voice prompts speak Japanese unless reflashed/swapped or translated via LeafPulse/overlay stickers; (2) Supplied Japanese 100V/200V portable EVSEs MUST be replaced or converted cleanly to local 230V/240V Type-I/Type-G plugs with true ground continuity before home charging; (3) Speedometer clusters show km/h natively!'],
    ['Canada Cold-Weather Standard Equipment Differences (2011-2025)', 'MODEL_GUIDE', 'all', 'Nearly all Canadian-market Nissan Leafs included standard Cold Weather equipment earlier than US base models — heated front/rear seats, heated leather steering wheel, and 12V thermostatic battery blanket warmer! Notice Canadian S trims still frequently used resistive PTC heaters rather than SV/SL heat pumps, so confirm trim heater type before winter highway commutes; also verify DRL daytime headlights behavior when car-camping!']
  ];

  const utilityCalcRates = [0.08, 0.12, 0.16, 0.22, 0.28, 0.36, 0.45];
  const calcBlocks = utilityCalcRates.map(rate => {
    // 3.5 wall-to-wheel mi/kWh realistic blended average (includes ~11% charger conversion loss)
    const cpmLeaf = (rate / 3.5) * 100;
    const cost100Mi = (rate * (100 / 3.5)).toFixed(2);
    const gasEquivPerGal = (cpmLeaf / 100 * 30).toFixed(2); // vs 30 mpg gas car
    const annual12k = Math.round((12000 / 3.5) * rate);
    return `=== [FLEET_TELEMETRY | LeafPulse Energy Cost Calculator | all] Charging Cost At $${rate.toFixed(2)}/kWh Electricity Rate ===\n` +
      `- Real Cost Per Mile (Includes ~11% Wall Charger Loss @ 3.5 mi/wall-kWh): **${cpmLeaf.toFixed(1)} cents/mile** (~$${cost100Mi} per 100 miles, ~$${annual12k}/year for 12,000 miles!).\n` +
      `- Gasoline Breakeven Comparison: Matches driving a 30 MPG gasoline car with gas priced at **$${gasEquivPerGal}/gallon** (zero engine oil/tune-up costs on top!).`;
  });

  const mBlocks = markets.map(([title, cat, chassis, note]) =>
    `=== [${cat} | Global Leaf Guide | ${chassis}] ${title} ===\n- Market Specifics: ${note}`
  );
  return [...mBlocks, ...calcBlocks].join('\n\n');
}

function buildChargeTimeCalculatorMatrix() {
  const packs = [
    { id: 'ze0_24', label: '24 kWh Leaf', capKwh: 17.5, hasFast100: false }, // ~82% SOH practical fleet midpoint
    { id: 'aze0_30', label: '30 kWh Leaf', capKwh: 22.5, hasFast100: false },
    { id: 'ze1_40', label: '40 kWh Leaf', capKwh: 32.5, hasFast100: false },
    { id: 'ze1_62', label: '62 kWh Leaf Plus', capKwh: 51.0, hasFast100: true }
  ];
  const windows = [
    { start: 10, end: 80, tag: '10% to 80% Typical Recharge' },
    { start: 20, end: 80, tag: '20% to 80% Daily Top-Up' },
    { start: 20, end: 100, tag: '20% to 100% Full Trip Top-Off' },
    { start: 50, end: 80, tag: '50% to 80% Quick Commute Boost' }
  ];
  const chargers = [
    { name: '120V 12A L1 Trickle Cord', netKw: 1.25, isDc: false, advice: 'Overnight home wall plug; adds ~4.5-5 miles/hr cleanly.' },
    { name: '240V 16A NEMA 6-20 Budget L2', netKw: 3.4, isDc: false, advice: 'Zero panel strain 20A 240V outlet; easily refills daily driving overnight.' },
    { name: '240V 27.5A 6.6 kW Home/Public L2', netKw: 6.0, isDc: false, advice: 'Full Nissan Leaf AC onboard charger ceiling (~24 miles/hr).' },
    { name: 'CHAdeMO DC Fast Charger', netKw: 40.0, plusKw: 62.0, isDc: true, advice: 'DC speed tapers sharply above ~75-80% SOC; unplug at 80% to avoid wasted stall time & Rapidgate heat!' }
  ];

  const blocks = [];
  for (const pk of packs) {
    for (const w of windows) {
      const kwhAdd = Math.round(pk.capKwh * ((w.end - w.start) / 100) * 10) / 10;
      for (const ch of chargers) {
        const effKw = (ch.isDc && pk.hasFast100) ? ch.plusKw : ch.netKw;
        const dcTaperPenalty = (ch.isDc && w.end === 100) ? 1.48 : 1.05;
        const rawHours = (kwhAdd / effKw) * dcTaperPenalty;
        const timeStr = rawHours < 1.5
          ? `~${Math.round(rawHours * 60)} minutes`
          : `~${rawHours.toFixed(1)} hours (${Math.floor(rawHours)}h ${Math.round((rawHours % 1) * 60)}m)`;
        const gridCost16c = (kwhAdd * 1.11 * 0.16).toFixed(2);
        blocks.push(
          `=== [CHARGING_GUIDE | LeafPulse Charge Calculator | ${pk.id}] Charge Time: ${pk.label} ${w.tag} on ${ch.name} ===\n` +
          `- Energy & Elapsed Time: Adding **~${kwhAdd} kWh** (${w.start}% -> ${w.end}% SOC) takes **${timeStr}** at ~${effKw} kW net pack flow (~$${gridCost16c} electricity @ $0.16/kWh).\n` +
          `- Charging Strategy: ${ch.advice}`
        );
      }
    }
  }
  return blocks.join('\n\n');
}

function buildTripFeasibilityDecisionMatrix() {
  const distances = [30, 50, 75, 100, 130, 165];
  const packs = [
    { id: 'ze0_24', label: '24 kWh Leaf (typical ~16 kWh usable)', driveKwh: 14.5 },
    { id: 'aze0_30', label: '30 kWh Leaf (typical ~21.5 kWh usable)', driveKwh: 19.8 },
    { id: 'ze1_40', label: '40 kWh Leaf (typical ~31.5 kWh usable)', driveKwh: 29.2 },
    { id: 'ze1_62', label: '62 kWh Leaf Plus (typical ~50 kWh usable)', driveKwh: 46.8 }
  ];
  const conditions = [
    { name: 'Mild 68°F Dry Suburban/Highway Mix (55-62 mph)', whMi: 270 },
    { name: 'Warm 72°F Fast Interstate (68-72 mph)', whMi: 330 },
    { name: 'Winter 18°F Freezing Highway With Cabin Heat', whMi: 410 }
  ];

  const blocks = [];
  for (const dist of distances) {
    for (const pk of packs) {
      for (const c of conditions) {
        const reqKwh = Math.round(((dist * c.whMi) / 1000) * 10) / 10;
        const marginKwh = Math.round((pk.driveKwh - reqKwh) * 10) / 10;
        let verdict;
        if (marginKwh >= 3.5) {
          verdict = `CLEAR NON-STOP GO: Comfortable ~${marginKwh} kWh arrival cushion above emergency reserve without needing public fast charging!`;
        } else if (marginKwh >= 0.2) {
          verdict = `TIGHT NON-STOP MARGIN (+${marginKwh} kWh): Make sure battery begins at full 100% SOC, slow highway cruise 5-7 mph to ~58 mph, pre-heat while plugged in, and verify tire pressure is 38 PSI!`;
        } else {
          const shortKwh = Math.abs(marginKwh).toFixed(1);
          const stopMin = Math.max(12, Math.round((Number(shortKwh) + 3.0) / 0.65));
          verdict = `ONE BRIEF CHARGING STOP NEEDED (short by ~${shortKwh} kWh): Plan one ~${stopMin}-minute CHAdeMO fast charge or 1.5 hr L2 lunch top-up mid-route (or ease cruise to 55 mph to slash burn rate!).`;
        }
        blocks.push(
          `=== [COACHING_SCENARIO | LeafPulse Trip Feasibility | ${pk.id}] Can a ${pk.label} Make a ${dist}-Mile Drive in ${c.name}? ===\n` +
          `- Energy Math: ${dist} miles @ ~${c.whMi} Wh/mi needs **~${reqKwh} kWh** vs ~${pk.driveKwh} kWh practical driving capacity before LBW/Turtle reserve.\n` +
          `- Companion Verdict: ${verdict}`
        );
      }
    }
  }
  return blocks.join('\n\n');
}

function buildOdometerMaintenanceMilestones() {
  const milestones = [
    ['7,500 Miles', 'Rotate tires front-to-rear (5x114.3, torque 83 ft-lbs), adjust cold pressure to 36-39 PSI, inspect wiper blades (26"/16") & check washer fluid.'],
    ['15,000 Miles', 'Replace activated-charcoal in-cabin air microfilter behind glovebox (CF11177 / 27277), rotate tires, clean/inspect battery tray & floorpan shields.'],
    ['22,500 Miles', 'Tire rotation + front/rear brake pad & rotor rust inspection (run 2-3 safe Neutral stops if pads glaze), inspect 12V Group 51R resting voltage (>=12.5V).'],
    ['30,000 Miles', 'KEY SERVICE: Flush hydraulic DOT 3/DOT 4 LV brake fluid (prevents sub-zero EDIB C1A6E actuator sticking!), drain & refill reduction transaxle gear oil with 1.5 qts Nissan Matic-S ATF (25 ft-lbs washers), swap cabin filter & wipers.'],
    ['45,000 Miles', 'Rotate tires + check 4-wheel toe alignment (protects front shoulders!), inspect front sway bar end links & lower control arm rear rubber bushings, lube rear caliper slide pins with silicone brake grease, test 12V load health (swap 51R AGM around Year 4!).'],
    ['60,000 Miles', 'Second brake fluid flush + inspect/re-torque strut top nuts & apply water caps (#54330-ED000), optional second reduction gear Matic-S oil refresh (runs quiet like glass!), inspect CV boots & front wheel bearings for play.'],
    ['75,000 Miles', 'Inspect front lower control arm ball joints & bushings, sway links, shock absorbers/struts for weeping seals, replace cabin filter & wiper blades, verify EV coolant level between MIN/MAX cold.'],
    ['90,000 Miles', 'Third 2-3yr brake fluid flush + full caliper slide pin service & rotor thickness measurement (front min 22/24mm, rear min 14mm), consider preventive fresh Group 51R AGM 12V battery swap.'],
    ['105,000 Miles', 'MAJOR COOLANT SERVICE: Drain & refill blue Nissan Long-Life Coolant across Inverter/PDM/Motor cooling loops (4.5-5.5 L) with vacuum bleed or pump air-bleed cycle, refresh Matic-S reduction gearbox oil (1.5 qts).'],
    ['120,000+ Miles', 'Inspections identical to zero-engine maintenance plan: shocks/struts, control arms, wheel bearings, front axle Molykote M-77 spline service if clicking, brake fluid bi-annually, and check SOH/cell spread in LeafPulse!']
  ];

  const blocks = [];
  for (const [mi, tasks] of milestones) {
    for (const [tag, extra] of [
      ['ze0_24', 'On 2011-2012 ZE0: also inspect rear trunk OBC cooling vent, liquid PTC coolant reservoir, and check NTB12-055 front axle click.'],
      ['aze0_24', 'On 2013-2017 AZE0: check 2G/3G TCU sleep drain if 12V drops, verify 2016-2017 30 kWh LBC NTB18-039 firmware applied.'],
      ['ze1_40', 'On 2018-2025 ZE1: check EPB electric rear caliper travel during brake service, wipe ProPILOT emblem radar & inspect NHTSA 24V-700 recall notice.']
    ]) {
      blocks.push(
        `=== [FSM | LeafPulse Maintenance Schedule | ${tag}] ${mi} Factory & Master-Tech Service Checklist (${tag.toUpperCase()}) ===\n` +
        `- Core Service Tasks: ${tasks}\n` +
        `- Generation-Specific Inspection: ${extra}`
      );
    }
  }
  return blocks.join('\n\n');
}

function buildClimatePurchaseMatchmakerMatrix() {
  const regions = [
    { id: 'hot', name: 'Hot Sunbelt / Desert Climate (Phoenix, Vegas, Texas, Outback)', heatRisk: 'High heat degrades early pre-2014 LMO cells rapidly (~5-7%/yr); shade parking + 80% ceiling essential.' },
    { id: 'mild', name: 'Mild Temperate / Coastal (California Bay, Seattle, UK, Vancouver)', heatRisk: 'Ideal Leaf longevity zone (~1.5-2.2%/yr fade); watch strut top nut rain caps #54330-ED000.' },
    { id: 'cold', name: 'Harsh Sub-Zero Freezing Winter (Minnesota, Quebec, Norway, Alps)', heatRisk: 'Cold slashes temporary winter range 35-45% & threatens wet DOT4 EDIB brake freeze; Heat Pump (SV/SL) & heated seats strongly advised.' },
    { id: 'salt', name: 'Road-Salt Snowbelt (Ohio, Michigan, Northeast US, Atlantic Canada)', heatRisk: 'Corrosion targets rear brake caliper slide pins, lower M6 undertray bolts, strut mount studs & axle splines.' }
  ];
  const commutes = [
    { id: 'city', name: 'Daily Local City Commute (<30 miles/day)', best: '2015-2017 AZE0 (24 kWh Lizard or 30 kWh SV/SL) or 2018-2020 40 kWh S/SV', note: 'Even an 8-10 bar 24 kWh Leaf covers 30 miles cleanly all year with zero stress.' },
    { id: 'suburban', name: 'Moderate Suburban Commute (45-70 miles/day)', best: '2018-2025 ZE1 40 kWh SV/SL (or 2016-2017 30 kWh ONLY with >82% SOH in mild weather)', note: '40 kWh gives comfortable ~115-150 mi warm / ~95 mi winter headroom.' },
    { id: 'highway', name: 'Heavy Highway Corridor (85-150 miles/day)', best: '2019-2025 ZE1 Plus 62 kWh (SV Plus / SL Plus) or 2026 Gen 3', note: 'Only 62 kWh Plus (~215-226 mi EPA, 214 hp) comfortably clears 90+ highway winter miles non-stop!' }
  ];
  const models = [
    { yr: '2011-2012 ZE0 24 kWh', ch: 'ze0_24', verdict: 'Ultra-cheap errand starter only if heat/OBC verified; skip for Phoenix heat unless dirt cheap swap candidate.' },
    { yr: '2013-2014 Early AZE0 24 kWh', ch: 'aze0_24', verdict: 'Verify build month >=05/2014 for Lizard pack; prefer SV/SL with Heat Pump + 6.6 kW.' },
    { yr: '2015 AZE0 Lizard 24 kWh', ch: 'aze0_24', verdict: 'Gold-standard durable budget Leaf; handles mild & moderate climates gracefully.' },
    { yr: '2016-2017 AZE0 30 kWh', ch: 'aze0_30', verdict: 'Must verify NTB18-039 firmware applied; test cell spread under 25% SOC load.' },
    { yr: '2018-2025 ZE1 40 kWh', ch: 'ze1_40', verdict: 'Sweet-spot daily hatchback (e-Pedal + modern crash safety + 147 hp).' },
    { yr: '2019-2025 ZE1 Plus 62 kWh', ch: 'ze1_62', verdict: 'Best all-weather highway capability & 100 kW fast-charge taper resilience.' }
  ];

  const blocks = [];
  for (const r of regions) {
    for (const c of commutes) {
      for (const m of models) {
        blocks.push(
          `=== [SPEC_COMPARISON | LeafPulse Buyer Matchmaker | ${m.ch}] Buying a ${m.yr} for ${c.name} in ${r.name} ===\n` +
          `- Climate Factor: ${r.heatRisk}\n` +
          `- Commute Fit & Recommendation: ${m.verdict} Ideal target for this commute: ${c.best} (${c.note})`
        );
      }
    }
  }
  return blocks.join('\n\n');
}

function buildCellSpreadTempSocMatrix() {
  const spreads = [
    { mv: 14, tier: '<= 20 mV (Uniform Healthy Balance)', action: 'Zero balancing repair needed; cells track evenly from 100% down to LBW.' },
    { mv: 38, tier: '25 – 55 mV (Mild Top Drift)', action: 'Leave car plugged into L1/L2 2 hours past 100% once this month so passive `2103` shunts equalize high cell pairs.' },
    { mv: 85, tier: '60 – 115 mV (Moderate Weak-Cell Divergence)', action: 'Compare resting vs throttle spread in LeafPulse! Watch if one cell drops much further below 30% SOC during hill climbs.' },
    { mv: 190, tier: '120 – 250 mV (Early-Warning Weak Module)', action: 'Expect sudden range drop & early Turtle below 30% SOC! Charge before hitting 25% SOC and diagnose specific weakest cell # in `2102`.' },
    { mv: 340, tier: '>= 300 mV (Critical Failing Module / P0A80 Risk)', action: 'Individual cell group hits ~2.75-3.00 V cutoff way ahead of peers! Drive gently under 40 mph, avoid steep grades, inspect for loose busbar/module swap.' }
  ];
  const temps = [
    { t: '15°F (-9°C) Cold Soaked Pack', rNote: 'Electrolyte viscosity spikes internal R0 resistance ~2.3x, multiplying voltage sag under throttle and throttling DC/regen power (`0x1DC`).' },
    { t: '68°F (20°C) Optimal Mild Pack', rNote: 'Ideal nominal ionic conductivity; measured spread reveals true physical Ah/resistance variation cleanly.' },
    { t: '112°F (44°C) Hot Rapidgate Pack', rNote: 'Rapidgate thermal throttling cuts DC CHAdeMO speed sharply to protect SEI chemistry; park shaded to recover.' }
  ];
  const socs = [
    { s: '85% High SOC', sNote: 'Upper voltage curve flattens imbalance visually; mild 35 mV spread here often widens dramatically near empty.' },
    { s: '45% Mid-Pack Plateau', sNote: 'Flattest OCV zone — mainly high R0 impedance sags stand out under heavy >=60 kW load steps.' },
    { s: '18% Low SOC Knee', sNote: 'Steep voltage knee magnifies capacity starvation instantly — gold-standard spot to catch hidden weak cells!' }
  ];

  const blocks = [];
  for (const sp of spreads) {
    for (const tm of temps) {
      for (const sc of socs) {
        blocks.push(
          `=== [BATTERY_SCIENCE | LeafPulse Cell Forensic Matrix | all] Cell Spread ~${sp.mv} mV (${sp.tier}) at ${sc.s} & ${tm.t} ===\n` +
          `- Electrochemical Behavior: ${sc.sNote} ${tm.rNote}\n` +
          `- Actionable Coaching Verdict: ${sp.action}`
        );
      }
    }
  }
  return blocks.join('\n\n');
}

function buildElectricalCircuitPinoutMatrix() {
  const items = [
    ['OBD-II Diagnostic Port Dead (Zero Adapter Lights)', 'Cabin Fuse Box #1 (10A/15A Pin 16 B+)', 'Pins 4/5 GND, Pin 6/14 CAR-CAN, Pin 12/13 ZE0 EV-CAN, Pin 16 Always +12V', 'Test Pin 16 to Pin 4 with voltmeter: 0V = blown interior 10A/15A OBD fuse or pushed-back pin #16.'],
    ['12V Dash Cigarette Lighter Outlet No Power', 'Cabin Fuse Box #3 (15A/20A Power Socket)', 'Center +12V Switched ACC/ON', 'Replace 15A mini blade fuse in driver knee panel; never plug >120W tire pumps without heavy clips.'],
    ['Stop Lights Dead & Car Stuck In Park (Won\'t Shift)', 'Cabin Fuse Box #21 (10A Stop Lamp) + Brake Pedal Switch', 'Brake Switch 4-pin harness above pedal arm', 'If brake lights stay dark pressing pedal, VCM blocks Drive/Ready! Swap $15 brake switch or 10A stop fuse.'],
    ['Zero READY Mode + Rapid Clicking Relays + Flashing ABS', 'Underhood 12V 51R Battery + Positive Post Fusible Link', 'Negative chassis strut ground + Positive Fusible Cartridge (100A/140A)', 'Test 12V rested (<12.1V -> jump pack & replace 51R AGM!); ohm-check fusible link after any reverse jump-start.'],
    ['Red 12V Battery Icon Lit In READY Mode (P3197)', 'Positive Post 120A/140A DC-DC Fusible Link + PDM Cooling Pump 10A', 'PDM Internal DC-DC Buck Stage -> 12V Bus', 'Verify 12V reads 13.4-14.4V in READY; inspect blue coolant flow and positive fusible strip continuity first.'],
    ['Radiator / Condenser Fans Dead When A/C Max ON', 'Underhood IPDM E/R 40A Cooling Fan Fuse & Fan Relays', 'Dual brushless/brushed underhood shroud connectors', 'Warm A/C at stoplights yet cold on highway points straight to stalled IPDM fan relay or worn fan motor!'],
    ['Windshield Wipers / Washer Pump Stopped Working', 'Underhood IPDM E/R 25A Wiper Lo/Hi Fuse', 'Under-cowl wiper motor 5-pin plug & hood-ajar latch interlock', 'Some Leafs disable wiper sweep or spray protection when cowl harness unplugs or fuse pops under frozen blade ice!'],
    ['Charge Port Lid Won\'t Pop Open (Nose Nose)', 'Underhood Relay Box Charge Door Fuse (10A) + Solenoid', 'Driver dash release button + Key fob 2-sec hold', 'Melt winter ice before forcing; lubricate plastic push-latch plunger gently with silicone spray once dry.'],
    ['J1772 Cord Locked Stuck Inside Nose Port', 'Underhood Charge Lock Solenoid Fuse (10A) + Manual Release Cable', 'White/orange pull cable tucked behind front upper cowl/latch', 'Double-press Unlock on fob, switch Lock toggle OFF; pull manual underhood release loop if solenoid sticks.'],
    ['PTC Heater Zero Watts Draw / Blows Cold Air (B2775)', 'HV Junction Box 30A/40A Heater Fuse (HV LOTO!) + IPDM Heater Pump 10A', 'PTC CAN/LIN control plug + 360V Orange HV feed', 'Verify electric heater coolant pump whirring (2011-2012 ZE0!) before blaming internal PTC HV element!'],
    ['2G/3G CarWings TCU Parasitic Overnight 12V Drain', 'Cabin Audio/Telematics TCU Fuse (20A/10A per year diagram)', 'Glovebox-mounted Telematics Control Unit module plug', 'Decommissioned 2G/3G cell modems in 2011-2017 Leafs loop retrying network overnight — pulling TCU fuse/plug cures drain cleanly!'],
    ['VSP Pedestrian Sound Hum Speaker Silent', 'Underhood Relay Box VSP 10A Fuse', 'Front-left bumper acoustic speaker + VSP module behind glovebox', 'Test reverse chime & <18 mph hum; check lower bumper speaker plug for road-splash green corrosion.']
  ];

  return items.map(([symp, fuse, wiring, fix]) =>
    `=== [WIRING_PINOUT | LeafPulse Electrical Quick-Finder | all] Electrical Fault: ${symp} ===\n` +
    `- Fuse / Relay Location: ${fuse}.\n` +
    `- Harness / Circuit Path: ${wiring}.\n` +
    `- Step-By-Step Verification: ${fix}`
  ).join('\n\n');
}

function buildTirePsiAeroTuningMatrix() {
  const tires = [
    { name: 'OEM Ultra-Low-Rolling-Resistance (Bridgestone Ecopia EP422+ / Energy Saver)', effDelta: '+0% Baseline Best Range', gripNote: 'Maximizes mild-weather range (~3-6% edge over regular touring tires); mediocre snow & wet emergency stopping.' },
    { name: 'All-Weather Touring (Michelin CrossClimate2 / Goodyear WeatherReady)', effDelta: '-6% to -8% Range Tradeoff (~3-5% after break-in)', gripNote: 'Massive gain in slush/rain hydroplaning safety & 3PMSF winter traction with quiet highway stability.' },
    { name: 'Dedicated Winter Snow/Ice (Blizzak WS90 / Michelin X-Ice Snow)', effDelta: '-8% to -11% Rolling Penalty', gripNote: 'Best ice stopping safety below 40°F; pump 38-39 PSI cold in winter garage so exterior drop keeps >=35 PSI.' }
  ];
  const psis = [
    { psi: 32, tag: 'Under-Inflated (32 PSI)', note: 'Adds ~5-8% rolling waste, overheats outer tire shoulders on heavy 3,550-lb EV chassis, triggers TPMS alert (~27-29 PSI cold).' },
    { psi: 36, tag: 'Factory Placard (36 PSI Cold)', note: 'Nissan official door-jamb baseline balancing supple pothole comfort with predictable EV range.' },
    { psi: 39, tag: 'Hyper-Mile Sweet Spot (39-40 PSI Cold)', note: 'Safely trims rolling drag ~3-5% and prevents heavy front-drive shoulder scrub without harsh center wear (<44 PSI cap).' }
  ];
  const loads = [
    { load: 'Solo Commuter (Empty Hatch)', aero: 'Standard sleek 0.28 Cd body line; lowest cruising draw (~13-16 kW at 60 mph).' },
    { load: '4 Adults + Trunk Luggage (+600 lbs)', aero: 'Minimal steady-speed penalty (+3-4%), though extra mass raises city stop-go & uphill climb kW slightly (+8% on grades).' },
    { load: 'Rear 1.25-in Hitch Bike/Cargo Tray', aero: 'Tucked cleanly behind tailgate wake; trims highway 65 mph range gently by only ~5-8%!' },
    { load: 'Roof Bars / Roof Ski or Cargo Box', aero: 'Severe frontal Cd*A aero penalty — slashes 65 mph interstate range dramatically by **18-28%**! Slow to 58 mph!' }
  ];

  const blocks = [];
  for (const t of tires) {
    for (const p of psis) {
      for (const l of loads) {
        blocks.push(
          `=== [RANGE_PHYSICS | Tire, PSI & Aerodynamic Matrix | all] ${t.name} @ ${p.tag} with ${l.load} ===\n` +
          `- Rolling & Traction Profile: ${t.effDelta}. ${t.gripNote}\n` +
          `- Inflation & Aero Impact: ${p.note} Load/Aero note: ${l.aero}`
        );
      }
    }
  }
  return blocks.join('\n\n');
}

function buildYearSubsystemDeepCards() {
  const subsystems = [
    { name: 'Battery & LBC Management', ze0: '24 kWh LMO/NCA 48 modules (66 Ah nominal, 41-byte `2101`). Very heat-sensitive; inspect SOH, Hx, & cell spread <25 mV.', aze0: '24 kWh (Lizard >=05/2014!) or 30 kWh (2016-2017 MUST have NTB18-039 firmware!). Gateway bridges EV-CAN over CAR-CAN pins 6/14.', ze1: '40 kWh (115 Ah) or 62 kWh Plus (176 Ah, 100 kW CHAdeMO). Carry 8-yr/100k defect + 8-bar warranty; verify NHTSA 24V-700/25V-655 fast-charge recall compliance!' },
    { name: 'Charging, PDM & DC-DC', ze0: 'Rear trunk-mounted 3.6 kW Nichicon OBC (vulnerable to P3170 diode/surge damage if overloaded) + optional 50 kW CHAdeMO nose port.', aze0: 'Underhood unified PDM stacking 3.6/6.6 kW AC charger + 13.8V DC-DC + CHAdeMO contactor. Check positive 12V fusible link & coolant pump swirl!', ze1: '6.6 kW PDM + CHAdeMO (standard across all trims 2022+). Supports CCS1->CHAdeMO & NACS active DC adapters + passive NACS->J1772 AC destination adapters.' },
    { name: 'HVAC, Cabin Heater & A/C', ze0: '4.3 kW liquid-loop ceramic PTC heater under passenger tunnel (NO heat pump!). Listen for electric heater water pump buzz & flush blue coolant if airlocked.', aze0: 'Base S keeps resistive PTC; SV/SL feature hybrid Heat Pump saving 40-50% mild-winter watts! Strictly ND-11 POE compressor oil ONLY (never PAG!).', ze1: 'Resistive PTC on base S / Heat Pump on All-Weather & SV/SL Plus. Uses R-1234yf refrigerant — refuse any non-EV PAG top-up machine!' },
    { name: 'Brakes, EDIB Booster & Tires', ze0: 'Cable-pull rear mechanical parking brake + 283mm front / 292mm rear discs. Flush DOT3/DOT4 LV every 2 years to save EDIB actuator in cold!', aze0: 'Inner drum-in-hat rear parking brake shoe; lube rear caliper slide pins annually so regen rust never freezes pads! Stock 205/55R16 or 215/50R17 at 36-39 PSI.', ze1: 'Electric parking brake screw calipers (require scan/12V retract before rear pad swap!). Heavy instant torque wears front shoulders — rotate every 7,500 mi.' },
    { name: 'Suspension, Axles & Rust Protection', ze0: 'Inspect front strut top nuts under cowl & pop #54330-ED000 caps + grease! Fix forward/reverse click with NTB12-055 Molykote M-77 spline lube.', aze0: 'Same crisp MacPherson front / torsion rear chassis; watch front lower control arm rear bushings & sway bar links (~30-minute DIY around 75k miles).', ze1: 'Same 5x114.3 66.1mm wheels (Plus sits slightly heavier ~3,880 lbs — inspect front strut bearings & lower control arms on rough roads!).' },
    { name: '12V Battery, Key Fob & Infotainment', ze0: 'Group 51R 12V battery + CR2025 fob coin cell; 2G CarWings TCU dead — pull TCU fuse if 12V parasitic draw appears! Replace 12V every 4 yrs to dodge C1109.', aze0: 'Group 51R 12V + CR2025 fob; check if 3G TCU update drains 12V overnight. SV/SL 7-in nav swaps cleanly to aftermarket stereo without killing VCM.', ze1: 'Group 51R 12V + CR2032 fob; 2020+ standard 8-in CarPlay/AA + Safety Shield 360. Keep front emblem radar clear of salty ice for ProPILOT!' }
  ];

  const blocks = [];
  for (let yr = 2011; yr <= 2025; yr++) {
    const ch = yr <= 2012 ? 'ze0_24' : (yr <= 2015 ? 'aze0_24' : (yr <= 2017 ? 'aze0_30' : (yr >= 2019 ? 'ze1_62' : 'ze1_40')));
    const key = yr <= 2012 ? 'ze0' : (yr <= 2017 ? 'aze0' : 'ze1');
    for (const sub of subsystems) {
      blocks.push(
        `=== [FSM | LeafPulse Subsystem Guide | ${ch}] ${yr} Nissan Leaf — ${sub.name} Engineering & Ownership Notes ===\n` +
        `- ${yr} Architecture Details: ${sub[key]}`
      );
    }
  }
  return blocks.join('\n\n');
}

function buildCommuteNightlyChargePlanner() {
  const commutes = [15, 30, 45, 65, 90, 120];
  const packs = [
    { id: 'ze0_24', name: '24 kWh (~16.5 kWh usable)', cap: 16.5 },
    { id: 'ze1_40', name: '40 kWh (~31.5 kWh usable)', cap: 31.5 },
    { id: 'ze1_62', name: '62 kWh Plus (~50 kWh usable)', cap: 50.0 }
  ];
  const chargers = [
    { name: '120V 12A Wall Outlet (1.25 kW net)', kw: 1.25 },
    { name: '240V 16A NEMA 6-20 (3.4 kW net)', kw: 3.4 },
    { name: '240V 6.6 kW Home Wallbox (6.0 kW net)', kw: 6.0 }
  ];
  const seasons = [
    { s: 'Mild 70°F Season (3.9 mi/kWh)', eff: 3.9, note: 'Charge to 80% nightly for max calendar longevity.' },
    { s: 'Cold 20°F Winter (2.5 mi/kWh)', eff: 2.5, note: 'Schedule charge to finish ~20 min before departure + pre-heat plugged in!' }
  ];

  const blocks = [];
  for (const mi of commutes) {
    for (const pk of packs) {
      for (const ch of chargers) {
        for (const se of seasons) {
          const kwhDaily = Math.round((mi / se.eff) * 10) / 10;
          const pctSocUsed = Math.round((kwhDaily / pk.cap) * 100);
          const hrsNeed = Math.round((kwhDaily / ch.kw) * 10) / 10;
          const monthlyUsd15 = Math.round(kwhDaily * 1.11 * 22 * 0.15);
          const feasibility = pctSocUsed > 85
            ? `EXCEEDS SINGLE-CHARGE SAFE MARGIN (${pctSocUsed}% daily pack drain!) — requires workplace top-up or stepping up to larger pack!`
            : (hrsNeed > 11.5
              ? `Tight overnight L1 window (~${hrsNeed} hrs nightly!) — works smoothly on 240V L2 or supplement mid-week.`
              : `Easy overnight refill in just ~${hrsNeed} hrs (~${pctSocUsed}% SOC daily consumption, ~$${monthlyUsd15}/mo @ $0.15/kWh)!`);

          blocks.push(
            `=== [COACHING_SCENARIO | Nightly Commute Coach | ${pk.id}] ${mi}-Mile Daily Commute: ${pk.name} on ${ch.name} (${se.s}) ===\n` +
            `- Daily Energy & Overnight Recovery: Consumes ~${kwhDaily} kWh/day (~${pctSocUsed}% of pack). ${feasibility}\n` +
            `- Optimal Charging Habit: ${se.note}`
          );
        }
      }
    }
  }
  return blocks.join('\n\n');
}

function buildSecondLifeAndSolarMatrix() {
  const configs = [
    ['48V Home Solar Stack (7 Nissan 24 kWh 2P2S Modules in 14S)', '7 modules x 2S = 14S lithium (~51.8 V nominal, 44.8 V empty to 58.1 V full). Matches Victron MultiPlus 48V, Sol-Ark 12K/15K, EG4, and Deye 48V hybrid inverters cleanly! Each healthy salvaged 24 kWh pack builds ~6 parallel 14S strings (~15-18 kWh useful off-grid energy). Always include smart active-balance BMS + Class T main fuse!'],
    ['24V Cabin / RV / Boat Bank (4 Modules in 8S)', 'Runs ~29.6 V nominal (check inverter max DC ceiling >=33.2V full, because 8S reaches 33.2V at 4.15V/cell vs older 24V lead inverters tripping OVP at 31-32V! Keep conservative 4.00V/cell top ceiling = 32.0V max).'],
    ['Full 360-400V Intact Pack With Open-Source Dala Emulator Bridge', 'Keep the 48-module Nissan steel enclosure bolted shut! Connect open-source LilyGo T-CAN485 Dala Battery Emulator directly to Nissan pack HV connector + 12V wake line, presenting clean PylonTech / BYD / SMA CAN battery protocol to high-voltage hybrid solar inverters (Fronius, GoodWe, Sungrow, Solis) with built-in OEM Nissan contactors intact!']
  ];

  const blocks = configs.map(([title, body]) =>
    `=== [PACK_SWAP | Second-Life & Solar Engineering | all] ${title} ===\n- Second-Life Electrical Design: ${body}`
  );

  // Add cross-domain diagnostic/coaching synthesis scenarios so multi-factor questions match crisp targeted knowledge
  const scenarios = [
    ['Dead 12V + Stuck In Park + C1109 + P3102', 'All 4 symptoms share a single $175 cause: an exhausted 12V Group 51R battery sagging <11.2V during contactor pull-in! Jump-start cleanly (+ red / - strut bolt), clear ABS/LBC/VCM codes in Ignition ON, hold READY 45 min, and install fresh 51R AGM.'],
    ['Used Buyer Sees 12 Bars + 99% SOH On 2013 Leaf + Low 48% Hx', 'Classic BMS SOH reset fraud signature! Genuine 2013 pack CANNOT hold 99% SOH organically alongside aged 48% Hx conductance. Run 15-minute 65 mph road test watching % drop rate + cell spread, and inspect door build date vs warranty/QC history before walking away or slashing price!'],
    ['Winter Morning + Steep Hill + 22% SOC + Turtle Risk', 'Freezing 15°F pack impedance triples (`R0`) just as climbing a hill spikes pack amps! Slow cleanly under 40 mph, switch cabin heater OFF momentarily (keep seat/wheel heaters ON at 80W), and gently nurse cells above ~3.05V Turtle floor to nearest charger.'],
    ['CHAdeMO Summer Road Trip + 115°F Pack Temp (Rapidgate)', 'Back-to-back 50 kW fast charges push passively cooled packs >115°F, triggering LBC thermal charge tapering down to ~18-24 kW! Plan shorter hops cruising 58-60 mph (less heat build!), charge early 15->65% only, and break overnight on slow AC L2 cool-down.'],
    ['P0AA6 / P312F Isolation Fault After Cheap Jiffy-Style A/C Top-Up', 'Shop pumped conductive PAG oil or universal stop-leak into the 360V electric scroll A/C compressor! Do NOT ignore or clear endlessly — system needs dedicated EV ND-11 POE compressor swap, condenser flush/swap, and 500V megohmmeter verification before HV contactors are safe!'],
    ['Upgrading 2012/2015 24 kWh Leaf With Salvaged 40 kWh or 62 kWh Pack', 'Mounts directly into original floorpan holes (62 kWh uses spacer kit & upgraded stiffer rear springs!). Requires Dala/Muxsan CAN bridge spliced into battery harness so older VCM reads accurate SOC/Gids/charge speed cleanly, doubling or tripling real driving range!']
  ];
  for (const [title, note] of scenarios) {
    blocks.push(
      `=== [COACHING_SCENARIO | Multi-Factor Correlation Matrix | all] Combined Leaf Situation: ${title} ===\n` +
      `- Integrated Engineering & Coaching Resolution: ${note}`
    );
  }
  return blocks.join('\n\n');
}

function buildExtendedSymptomDecisionMatrix() {
  const symptoms = [
    ['Car Pulls To One Side Under Acceleration Or Braking', 'Suspension/Brakes', 'Sticky front caliper slide pin, uneven tire PSI (check LF vs RF 36 PSI!), or torn front lower control arm bushing.', 'Check tire pressures cold first; feel front wheel hubs after 5-mi cruise for excessive brake drag heat, then inspect lower control arm bushings.'],
    ['Squealing Or Chirping Sound From Front Wheels Over Bumps', 'Suspension', 'Dry sway bar frame bushings, worn sway bar end-link ball joints, or upper strut bearing dry under cowl cap.', 'Spray silicone grease selectively or wiggle sway links with pry bar while tires touch ground; end links swap DIY in 45 min.'],
    ['High-Pitched Electric Whine Pitching With Vehicle Speed', 'Drivetrain', 'Normally subtle EM57 inverter PWM tone (<18 mph VSP is separate front speaker!); loud gear whine indicates dirty/low Matic-S gearbox oil or failing differential bearing.', 'Drain & refill 1.5 qts Nissan Matic-S ATF (inspect magnet shavings!).'],
    ['Steering Wheel Feels Heavy Or Shows PS Warning Light', 'Steering', '12V voltage slump during EPS electric power steering high-amp draw (~60A!) OR corroded 60A/80A EPS fusible link on positive post.', 'Measure 12V bus voltage while turning wheel stationary in READY (must hold >=13.0V!).'],
    ['Headlights Dim Slightly When Turning Wheel Or Using Heat', '12V Electrical', 'Transient 12V load pulse before DC-DC catches up, OR weak Group 51R 12V battery needing replacement + loose ground strap.', 'Clean chassis negative bolt near 12V tray and load-test 51R battery.'],
    ['Heated Seat Or Heated Steering Wheel Turns Off After 2 Minutes', 'Cabin Comfort', 'Normal internal thermostat safety cycling once element hits peak warmth; early cutout (<20 sec) signals broken seat cushion heating grid wire or low switch relay voltage.', 'Verify fuse #12 in cabin block and check under-seat yellow/white plug seating (keep SRS airbag plugs untouched with key OFF!).'],
    ['Musty Or Sour Odor When Turning On HVAC Fan', 'HVAC Cabin', 'Moisture buildup on A/C evaporator core & clogged dirt-soaked cabin air microfilter behind glovebox.', 'Swap charcoal cabin filter (CF11177), spray Klima-Cleaner coil foam down drain/blower duct, and switch off A/C 2 minutes before arriving dry!'],
    ['Water Sloshing Sound Near Windshield Cowl Or Wet Passenger Carpet', 'Body Drain', 'Pine needles & oak leaves blocking left/right cowl rain drains or popped A/C evaporator condensation rubber hose under passenger footwell!', 'Pull passenger footwell side trim, clear A/C rubber drip spout with zip-tie, flush cowl corner leaf pockets.'],
    ['Trunk / Hatch Refuses To Latch Or Unlatch Electrically', 'Body Electrical', 'Stuck hatch rubber grommet wiring flex break, low 12V battery (<11.5V), or Valet/Child latch jammed on striker bar.', 'Crawl through rear fold-down seats, pry small center hatch interior plug open, flip manual mechanical lever cleanly!'],
    ['Backup Camera Blurry, Glitchy Or Shows Black Screen', 'Infotainment', 'Water creeping inside rear chrome/painted hatch camera bezel seal or oxidized trunk grommet coax plug.', 'Clean hatch camera lens; inspect rubber boot harness at top hatch hinge for pinched video wire.'],
    ['Navigation / Center Radio Frozen Or Rebooting Every 3 Minutes', 'Infotainment', 'Corrupted SD map card on 2011-2017 ZE0/AZE0 Clarion unit OR weak 12V voltage drop during startup.', 'Eject map SD card, test reboot without card (isolated corrupt card!), clean contacts; confirm 12V holds >12.5V.'],
    ['Driver Automatic Window Reverses Halfway Up On Closing', 'Body Electrical', 'Dirty dry rubber window run channels tripping safety pinch detection OR lost window travel memory after 12V swap.', 'Clean window rubber grooves with silicone dry-lube spray, then hold switch UP 5 full seconds past closed top to re-learn limit!'],
    ['Key Fob Locks Car Yet Won\'t Start Without Pressing Against Button', 'Immobilizer', 'Low CR2025/CR2032 coin battery in fob OR phone wireless Qi charger interfering in center console pocket!', 'Hold fob away from Qi chargers/phones and replace fresh brand-name Panasonic/Energizer coin battery.'],
    ['CHAdeMO Door / Charge Lid Pops Open While Driving', 'Body Latch', 'Dirty ice/mud inside plastic push-push plunger latch or weak spring return inside nose bezel.', 'Clean nose push-latch recess clean and dab light silicone spray onto moving pin.'],
    ['Rapidgate Throttling Down To 18-24 kW On Highway Trip', 'Thermal Physics', 'Passively cooled battery thermistor crossed >108-115°F after repeated fast charges or sustained 75 mph desert heat.', 'Cruise 58-60 mph between stops (halves I^2*R heat!), charge only 15->65%, and favor shaded L2 stops when hot.'],
    ['Zero Regenerative Braking Dots Right After Morning Unplug', 'BMS Protection', 'Completely normal `0x1DC` limit: cells sit at 96-100% SOC full (no room!) OR pack temp <35-45°F (lithium-plating prevention!).', 'Friction hydraulic brakes seamlessly cover 100% of stopping power until SOC drops <90% or pack warms from driving!'],
    ['Sudden Loss Of Range Strictly In Highway Crosswind / Rain', 'Aerodynamics', 'Standing water film hydro-drag (+10-15%) plus headwind velocity squared (`(V + W)^2` aero drag!) easily steals 20-30% range.', 'Remember physics: 60 mph into a 20 mph headwind fights 80 mph wind! Ease down to 55-58 mph and protect 20% SOC buffer.'],
    ['Clicking Noise At Very Low Speed When Braking Smoothly', 'Brakes', 'Slightly loose brake pad anti-rattle stainless clips shifting inside caliper bracket when reversing vs going forward.', 'Inspect pad hardware abutment clips cleanly during spring brake lube & grease contact ears lightly with ceramic brake lube.'],
    ['Vibration Through Steering Wheel Strictly At 55-68 mph', 'Wheels/Tires', 'Thrown sticky wheel balancing weight, bent alloy lip from pothole, or snow/mud packed unevenly inside rear rim barrel!', 'Inspect inner rim barrels for packed mud/snow first (free!), then get dynamic road-force tire balance & verify 66.1mm hub fit.'],
    ['Dash Shows "---" Miles Flashing With 15% Left In LeafPulse', 'Range Psychology', 'Classic Nissan Very Low Battery Warning (VLBW ~24 Gids / ~2 kWh buffer)! Designed intentionally to panic drivers early to stop before empty.', 'Stay calm, switch to LeafPulse Remaining kWh screen, shut off climate heater, cruise steadily 35-45 mph cleanly to nearest plug!'],
    ['Red Master Warning Triangle + EV System Warning Light After Jump', 'Electronics', 'Blown positive-post 12V fusible link (reverse jumper spark!) OR blown 10A/15A ECU fuse / residual U1000 brownout code.', 'Test every strip of positive-terminal fusible link block first with ohmmeter, clear 6-ECU codes in ON mode, check 12V READY charge voltage!'],
    ['Clicking Sound Under Back Floor Every Few Hours While Parked', 'Normal Operation', 'Healthy autonomous 12V maintenance wake cycle! Car closes relays briefly to check/top off 12V from traction battery (center dash blue LED blinks).', 'Completely normal! Unplug always-on OBD dongles or dashcams so car doesn\'t wake too frequently draining main pack over weeks.'],
    ['EVSE Cord Handle Trigger Won\'t Release After Charge', 'Charging Hardware', 'Charge lock solenoid set to LOCK on dash switch OR ice frozen in nose latch pocket.', 'Press key fob Unlock twice, toggle dash Auto-Lock switch OFF; pull orange/white emergency manual cable under front hood latch if jammed.'],
    ['Public Level 2 Station Charges At Only 3.3 kW On A 6.6 kW Leaf', 'Charging Hardware', 'Completely normal on SHARED/DUAL-PORT ChargePoint stations (splitting 6.6 kW 32A -> 3.3 kW when second car plugs in!) OR 208V commercial feed (~208V * 27.5A = ~5.7 kW!).', 'Verify `0x5BF` EVSE Pilot Amps in LeafPulse: 16A pilot = shared/slow station, NOT a broken car!']
  ];

  const gens = [
    { tag: 'ze0_24', label: '2011-2012 ZE0' },
    { tag: 'aze0_24', label: '2013-2017 AZE0' },
    { tag: 'ze1_40', label: '2018-2025 ZE1' }
  ];

  const blocks = [];
  for (const [symp, sys, cause, fix] of symptoms) {
    for (const g of gens) {
      blocks.push(
        `=== [COACHING_SCENARIO | LeafPulse Symptom Triage | ${g.tag}] ${g.label} Symptom: ${symp} (${sys}) ===\n` +
        `- Most Likely Cause: ${cause}\n` +
        `- Recommended Verification & Fix: ${fix}`
      );
    }
  }
  return blocks.join('\n\n');
}

function buildYearByMileageInspectionMatrix() {
  const mileages = [
    { mi: '30,000 Miles', mech: 'Flush DOT4 LV brake fluid, drain/fill Matic-S gearbox oil (1.5 qts), fresh cabin filter, check 51R 12V resting >12.5V.', packNote: 'Expect near-new pack health (~86-95% SOH depending on age/climate); verify NHTSA recalls & L2/QC ratio.' },
    { mi: '60,000 Miles', mech: 'Second brake fluid flush, lube rear caliper slide pins, check strut top rust caps (#54330-ED000), check 4-wheel alignment toe & sway links.', packNote: 'Watch calendar fade (~74-86% SOH on clean mild cars; check 2016-2017 30 kWh NTB18-039 firmware!).' },
    { mi: '90,000 Miles', mech: 'Inspect front lower control arm bushings, front wheel hub bearings for hum, Molykote M-77 front axle splines if clicking, third brake flush, likely second 51R AGM 12V.', packNote: 'Test weakest cell spread hard below 25% SOC on highway hills (<50 mV solid; >120 mV warns weak module!).' },
    { mi: '120,000+ Miles', mech: 'Drain/refill Inverter/PDM blue Nissan Long-Life Coolant (5L bleed clean!), refresh Matic-S gearbox oil again, check shocks/struts weeping, inspect underbody trays.', packNote: 'High-mileage Leafs remain super reliable mechanically once suspension bushings/12V stay crisp; value depends directly on verified LeafPulse SOH & cell spread!' }
  ];

  const blocks = [];
  for (let yr = 2011; yr <= 2025; yr++) {
    const ch = yr <= 2012 ? 'ze0_24' : (yr <= 2015 ? 'aze0_24' : (yr <= 2017 ? 'aze0_30' : (yr >= 2019 ? 'ze1_62' : 'ze1_40')));
    for (const m of mileages) {
      blocks.push(
        `=== [BUYER_FRAUD | Used Inspection Guide | ${ch}] ${yr} Nissan Leaf With ~${m.mi} Odometer ===\n` +
        `- Mechanical & Fluid Audit: ${m.mech}\n` +
        `- Battery & Telemetry Audit: ${m.packNote}`
      );
    }
  }
  return blocks.join('\n\n');
}

function buildElevationGradeSohPhysicsMatrix() {
  const packs = [
    { id: 'ze0_24', label: '24 kWh', newKwh: 21.3 },
    { id: 'aze0_30', label: '30 kWh', newKwh: 27.5 },
    { id: 'ze1_40', label: '40 kWh', newKwh: 36.0 },
    { id: 'ze1_62', label: '62 kWh Plus', newKwh: 56.0 }
  ];
  const sohs = [90, 75, 60];
  const speeds = [45, 55, 65];
  const grades = [
    { name: 'Flat Terrain (0%)', g: 0 },
    { name: 'Sustained Hill Climb (+4%)', g: 4 },
    { name: 'Long Mountain Descent (-4%)', g: -4 }
  ];

  const blocks = [];
  for (const pk of packs) {
    for (const soh of sohs) {
      const avail = Math.max(2.0, pk.newKwh * (soh / 100) - 1.5);
      for (const spd of speeds) {
        const baseWh = 115 + 0.044 * spd * spd;
        for (const gr of grades) {
          const grWh = gr.g >= 0 ? gr.g * 44 : gr.g * 44 * 0.62;
          const whMi = Math.max(70, Math.round(baseWh + grWh));
          const rng = Math.round((avail * 1000) / whMi);
          const kw = ((whMi * spd) / 1000).toFixed(1);
          blocks.push(
            `=== [RANGE_PHYSICS | Grade-Speed-SOH Matrix | ${pk.id}] ${pk.label} (${soh}% SOH) @ ${spd} mph on ${gr.name} ===\n` +
            `- Climb/Descent Burn Rate: ~${whMi} Wh/mi (${(1000 / whMi).toFixed(2)} mi/kWh, ~${kw} kW steady motor load) -> sustainable distance ~${rng} miles (~${avail.toFixed(1)} kWh usable above reserve).`
          );
        }
      }
    }
  }
  return blocks.join('\n\n');
}

function buildThermalChargingCurveMatrix() {
  const packs = [
    { id: 'ze0_24', label: '24 kWh Leaf', maxDc: 46 },
    { id: 'aze0_30', label: '30 kWh Leaf', maxDc: 48 },
    { id: 'ze1_40', label: '40 kWh Leaf', maxDc: 46 },
    { id: 'ze1_62', label: '62 kWh Leaf Plus', maxDc: 76 }
  ];
  const temps = [
    { label: '15°F (-9°C) Sub-Freezing Pack', dcScale: 0.35, regen: 'Severely Throttled (Lithium-Plating Safety)', note: 'LBC slashes fast-charge & regen amps to stop metallic lithium plating! Expect slow DC startup warming gradually.' },
    { label: '45°F (7°C) Cool Spring Pack', dcScale: 0.72, regen: 'Moderate-High Available', note: 'Solid safe overnight L2 performance; CHAdeMO starts slightly conservative then climbs as ohmic heating warms pack.' },
    { label: '72°F (22°C) Golden Sweet Spot', dcScale: 1.00, regen: 'Full Peak Regen', note: 'Maximum chemical kinetics and peak DC CHAdeMO curve with minimum heat penalty.' },
    { label: '105°F (41°C) Warm Summer Highway', dcScale: 0.76, regen: 'Full Available', note: 'Early Rapidgate onset starting! Keep highway speed <=62 mph after session to let passive underbody airflow shed heat.' },
    { label: '118°F (48°C) Hot Rapidgate Throttle', dcScale: 0.42, regen: 'Normal (Thermal DC Clamp Active)', note: 'LBC heavily throttles DC fast charging (~18-24 kW!) to protect pack life — skip stacking another DC stop and cool overnight!' }
  ];
  const socs = [
    { label: '15% Low SOC', socFactor: 1.00, l2Rate: '6.6 kW Max AC' },
    { label: '42% Mid SOC', socFactor: 0.96, l2Rate: '6.6 kW Max AC' },
    { label: '68% Upper-Mid SOC', socFactor: 0.72, l2Rate: '6.6 kW Max AC' },
    { label: '84% High Taper Zone', socFactor: 0.42, l2Rate: '5.5-6.6 kW AC (DC Tapered!)' },
    { label: '95% Top Balance Zone', socFactor: 0.16, l2Rate: '1.5-3.0 kW Top Shunt Balance' }
  ];

  const blocks = [];
  for (const pk of packs) {
    for (const tm of temps) {
      for (const sc of socs) {
        const dcKw = Math.max(4, Math.round(pk.maxDc * tm.dcScale * sc.socFactor));
        blocks.push(
          `=== [CHARGING_GUIDE | Thermal & SOC Acceptance Matrix | ${pk.id}] ${pk.label} at ${sc.label} & ${tm.label} ===\n` +
          `- Expected Power Acceptance: CHAdeMO DC Peak ~${dcKw} kW | Level 2 AC ~${sc.l2Rate} | Regen Limit (` + '`0x1DC`' + `): ${tm.regen}.\n` +
          `- BMS Thermal Guidance: ${tm.note}`
        );
      }
    }
  }
  return blocks.join('\n\n');
}

function buildRepairRoiAndTcoMatrix() {
  const repairs = [
    ['Group 51R AGM 12V Battery Replacement', '$175-$235 DIY / $290 shop', 'Fixes phantom `C1109`/`U1000`/`P3102` lockouts cleanly for 4+ years; immediate 100% ROI reliability boost.'],
    ['Reduction Gearbox Nissan Matic-S Oil Change (1.5 qts)', '$45 DIY / $135 shop', 'Drains metallic break-in paste, quiets differential whine, protects 7.9377:1 gears beyond 200k miles.'],
    ['Hydraulic DOT4 LV Brake Fluid Flush + Rear Slide Pin Lube', '$25 DIY / $130 shop', 'Stops sub-zero EDIB `C1A6E` brake lockups & seized caliper drag robbing 15-20% range.'],
    ['Front Strut Top Nut Protection Caps (#54330-ED000) + Grease', '$12 DIY', 'Prevents ~$600+ rusted shock stud replacement in wet/snowbelt states — cheapest prevention mod on any Leaf!'],
    ['Front Axle Hub Spline Click Fix (Molykote M-77, NTB12-055)', '$25 DIY / $180 shop', 'Silences harmless yet annoying forward/reverse metallic clack cleanly.'],
    ['Salvaged Underhood PDM / 6.6 kW Onboard Charger Swap (`P3170`)', '$450-$850 part + 3.5 hrs LOTO', 'Worthwhile ONLY if HVAC & traction pack sit >=70% SOH; car drives & fast-charges fine meanwhile!'],
    ['Salvaged 40 kWh Pack Upgrade + Dala CAN Bridge Into Clean 2015 Chassis', '$4,200-$6,500 installed', 'Transforms a $3,500 mint rust-free 2015 AZE0 chassis into a 140-mile reliable commuter beating $15k+ used alternatives!']
  ];

  const gasPrices = [3.25, 4.25, 5.25];
  const annualMiles = [8000, 12000, 16000];
  const blocks = [];

  for (const [item, cost, verdict] of repairs) {
    blocks.push(
      `=== [DIY_REPAIR | Maintenance Economics & ROI | all] Repair ROI Verdict: ${item} ===\n` +
      `- Typical Budget & Value Payback: ${cost}. Verdict: ${verdict}`
    );
  }

  for (const gas of gasPrices) {
    for (const mi of annualMiles) {
      const gasCost28 = Math.round((mi / 28) * gas + 240); // includes ~$240/yr oil/emissions maintenance
      const evCost15c = Math.round((mi / 3.5) * 0.15);
      const saved = gasCost28 - evCost15c;
      blocks.push(
        `=== [FLEET_TELEMETRY | Annual Fuel & Maintenance Breakeven | all] ${mi.toLocaleString()} Miles/Year Leaf vs 28 MPG Gas @ $${gas.toFixed(2)}/gal ===\n` +
        `- Annual Ownership Cost Comparison: Leaf (@ $0.15/kWh home rate, zero oil changes) ~$${evCost15c}/yr vs 28 MPG gas sedan (~$${gasCost28}/yr fuel + basic oil service) -> **Saves ~$${saved}/year ($${(saved * 5).toLocaleString()} over 5 years!)**.`
      );
    }
  }
  return blocks.join('\n\n');
}

function buildComprehensiveComponentReplacementGuide() {
  const parts = [
    ['Onboard AC Charger / Power Delivery Module (OBC / PDM)', 'High-Voltage LOTO + Torque Wrench', '$400-$950 salvaged / $2,400 OEM', '3.0-4.5 hrs', 'Verify CHAdeMO works & positive-post fusible link + 12V coolant pump tested FIRST (`P3170`/`P3171`).'],
    ['Traction Motor Inverter Assembly', 'High-Voltage LOTO + Vacuum Coolant Bleeder', '$250-$650 salvaged / $2,800 OEM', '3.0-4.0 hrs', 'Check coolant reservoir swirl & resolver harness before swapping for `P3232` or IGBT fault.'],
    ['360V Electric A/C Scroll Compressor', 'EV-Dedicated ND-11 POE Recovery Station + HV LOTO', '$350-$700 salvaged / $1,400 OEM', '2.5-3.5 hrs', 'NEVER use standard PAG oil! Replace condenser/flush lines if prior PAG oil caused `P0AA6`/`P312F`.'],
    ['PTC High-Voltage Cabin Heater Core', 'High-Voltage LOTO + Coolant Refill (ZE0) or Dash Access', '$200-$550 salvaged / $1,200 OEM', '2.5-5.0 hrs', 'Confirm `0x54F` draws 0W on Heat MAX (`B2775`) and check electric heater water pump & 40A HV fuse first.'],
    ['EM57 / EM61 Traction Drive Motor', 'Engine Support Bar + Full HV LOTO + Coolant Bleed', '$400-$900 salvaged', '5.0-7.5 hrs', 'Motor stator failures are exceedingly rare; inspect resolver harness plug & Matic-S gearbox oil first!'],
    ['Single-Speed 7.9377:1 Reduction Gearbox', 'Jack Stands + Torque Wrench + Matic-S Pump', '$250-$500 salvaged', '4.0-5.5 hrs', 'Inspect wheel bearings & CV axles for clicking/drone BEFORE condemning bullet-proof gearbox.'],
    ['EDIB Electro-Hydraulic Brake Booster Actuator', 'DOT4 LV Power Bleeder + Consult/ABS Init', '$400-$900 used / $2,200 OEM', '2.5-3.5 hrs', 'Flush fresh DOT4 LV fluid first if cold-weather `C1A6E`/`C1A70` sticks in winter freeze!'],
    ['Electric Inverter / Motor Coolant Water Pump', 'Hose Pinch Pliers + Nissan Blue P-OAT Coolant', '$110-$240 OEM', '1.0-1.5 hrs', 'Verify swirling flow inside cold reservoir in Ignition ON; bleed all air pockets thoroughly afterward!'],
    ['Front Lower Control Arm Pair + Ball Joints', '18mm/21mm Sockets + Ball Joint Separator + Alignment', '$130-$240 Moog/OEM pair', '2.0-3.0 hrs', 'Tighten bushing bolts strictly AT NORMAL RIDE HEIGHT on ramps (not hanging!) + align toe afterward!'],
    ['Front Wheel Hub & Bearing Assembly', '32mm Axle Socket + Slide Hammer / Press + Cotter Pin', '$85-$165 SKF/Timken/OEM each', '1.5-2.0 hrs', 'Use Molykote M-77 spline grease cleanly during reassembly to prevent axle click (`NTB12-055`)!'],
    ['J1772 AC Charge Inlet Harness & Lock Solenoid', 'Trim Tools + HV-Safe Plug Check (Car OFF)', '$180-$380 OEM', '1.5-2.5 hrs', 'Check Proximity/Control Pilot pin oxidation & manual emergency cable alignment before swapping.'],
    ['Cabin HVAC Blower Motor & Resistor', 'Torx/Phillips Driver Under Passenger Dash', '$75-$150 OEM/TYC', '0.75-1.25 hrs', 'Inspect cabin filter housing for trapped leaves rubbing blower cage before buying new motor!'],
    ['Rear Hatch Hydraulic Lift Struts (Pair)', 'Flathead Clip Pry + Helper Broomstick Prop', '$28-$48 StrongArm/Stabilus pair', '15 min DIY', 'Hold heavy hatch securely with prop pole — one strut fails rapidly once winter freezes old seals!'],
    ['315 MHz TPMS Tire Pressure Sensors (Set of 4)', 'Tire Bead Break + OBD TPMS ID Learn Tool', '$110-$180 OEM Pacific/VDO set', 'Tire shop swap', 'Check dead 12V battery/low winter PSI first; stock Leaf TPMS batteries last ~7-10 years.'],
    ['Intelligent Key Fob (Transponder + Cut Emergency Blade)', 'Locksmith / Consult PIN Programming', '$65-$140 aftermarket / $320 dealer', '30 min', 'Swap cheap CR2025/CR2032 coin battery first & match exact 3- vs 4-button FCC ID!']
  ];

  const blocks = [];
  for (const [part, tools, cost, hrs, check] of parts) {
    for (const [ch, yearLabel] of [['ze0_24', '2011-2012 ZE0'], ['aze0_24', '2013-2017 AZE0'], ['ze1_40', '2018-2025 ZE1']]) {
      blocks.push(
        `=== [DIY_REPAIR | LeafPulse Component Replacement Estimator | ${ch}] ${yearLabel} — ${part} ===\n` +
        `- Cost & Labor Estimate: Parts ~${cost}, typical repair time ${hrs} (Tools/Safety: ${tools}).\n` +
        `- Crucial Diagnostic Check Before Replacing: ${check}`
      );
    }
  }
  return blocks.join('\n\n');
}

function buildRealWorldRouteLegEnergyMatrix() {
  const legs = [20, 40, 65, 90, 120, 150];
  const speeds = [55, 65, 72];
  const weathers = [
    { w: '18°F Winter Freezing + Snow/Heater', mult: 1.42, hvac: 1.8 },
    { w: '48°F Cool Damp Rain', mult: 1.18, hvac: 0.7 },
    { w: '72°F Sunny Mild Breeze', mult: 1.00, hvac: 0.25 },
    { w: '96°F Hot Summer Sunbelt A/C', mult: 1.08, hvac: 1.0 }
  ];
  const packs = [
    { id: 'ze0_24', n: '24 kWh (16.5 kWh usable)', avail: 15.0 },
    { id: 'ze1_40', n: '40 kWh (31.5 kWh usable)', avail: 29.3 },
    { id: 'ze1_62', n: '62 kWh Plus (50 kWh usable)', avail: 47.0 }
  ];

  const blocks = [];
  for (const dist of legs) {
    for (const spd of speeds) {
      const baseWh = (115 + 0.044 * spd * spd);
      for (const we of weathers) {
        const effWhMi = Math.round(baseWh * we.mult + (we.hvac * 1000) / spd);
        const kwhReq = Math.round(((dist * effWhMi) / 1000) * 10) / 10;
        for (const pk of packs) {
          const pct = Math.round((kwhReq / pk.avail) * 100);
          const status = pct <= 75
            ? `COMFORTABLE DIRECT DRIVE (${pct}% of safe pack budget — plenty reserve left).`
            : (pct <= 96
              ? `TIGHT SINGLE-CHARGE FIT (${pct}% of budget — start @ 100% SOC, pre-heat plugged in, consider easing speed 5 mph!).`
              : `REQUIRES 1 FAST/L2 STOP (${pct}% required > single pack limit — plan quick charging break mid-leg).`);
          blocks.push(
            `=== [COACHING_SCENARIO | LeafPulse Route Planner | ${pk.id}] ${dist}-Mile Leg @ ${spd} mph in ${we.w} (${pk.n}) ===\n` +
            `- Route Burn & Strategy: ~${effWhMi} Wh/mi (${(1000 / effWhMi).toFixed(1)} mi/kWh) needs ~${kwhReq} kWh -> ${status}`
          );
        }
      }
    }
  }
  return blocks.join('\n\n');
}

function buildComprehensiveOwnerGlossaryAndUnits() {
  const terms = [
    ['kW (Kilowatt)', 'Instantaneous power rate — like horsepower or water hose flow speed (1 kW = 1,000 Watts). Driving 65 mph draws ~18 kW continuously; 240V Level 2 charges at 6.6 kW; CHAdeMO peaks at 50–100 kW.'],
    ['kWh (Kilowatt-Hour)', 'Energy storage capacity — like gallons inside your fuel tank! A 40 kWh Leaf stores ~36 kWh usable; driving 3.6 miles per kWh stretches that ~130 miles.'],
    ['SOH (State of Health %)', 'Long-term remaining battery Ampere-hour bucket divided by factory fresh capacity (`2101`). Determines total range potential as pack ages over years.'],
    ['Hx (Cell Conductance %)', 'Inverse battery internal impedance ratio (`2101`). Tracks how effortlessly current flows out without voltage sag — early warning sign before SOH drops!'],
    ['SOC (State of Charge %)', 'Current fuel-level percentage (`0x55B` BMS true SOC vs slightly conservative dash display %) indicating remaining charge right now.'],
    ['Gids (80 Wh Energy Counter)', 'Classic Nissan BMS unit (`0x5BC`) where each 1 Gid equals ~80 Watt-hours stored energy (~281 new 24 kWh, ~502 new 40 kWh, ~775 new 62 kWh).'],
    ['LBW / VLBW / Turtle', 'Three escalating Nissan empty warnings: LBW (~17-20% SOC chime + amber pump icon), VLBW (~8-10% "---" flashing miles panic screen), Turtle (<3% power clamped <=20 kW before contactor cutoff).'],
    ['R0 Internal Resistance (mOhm)', 'Pack electrical resistance measured dynamically during acceleration current steps (`deltaV / deltaI`). Rises in freezing cold or aged cells, amplifying voltage sag!'],
    ['Cell Spread (mV)', 'Difference between highest and lowest voltage across all 96 series cell pairs (`2102`). Under 20 mV rested is ultra-clean; >=120-250 mV sagging under load flags weak module.'],
    ['Passive Shunt Balancing (2103)', 'Tiny ~30 mA bleed resistors switched inside LBC to burn down slightly higher cell voltages near 100% full so all 96 pairs equalize evenly.'],
    ['Rapidgate (Thermal Charge Throttling)', 'Passive-cooled Leaf pack protection slowing CHAdeMO fast-charge amps sharply once cell thermistors climb >110-120°F after repeated highway DC stops.'],
    ['Lithium Plating', 'Irreversible metallic lithium deposition on cold (<32°F) graphite anodes caused by pushing high fast-charge amps into a freezing battery pack.'],
    ['J1772 Type 1 & Type 2 Mennekes', 'Standard 120V/240V AC slow/overnight plugs speaking 1 kHz Control Pilot + Proximity Pilot pins (US/JP 5-pin Type 1; EU/UK 7-pin Type 2).'],
    ['CHAdeMO vs CCS1 vs NACS', 'Nissan Leaf 2011-2025 uses CAN-bus CHAdeMO DC fast ports (`<=50/100 kW`); requires active electronic bridge adapters to talk PLC CCS1/Tesla Superchargers (2026 Gen 3 natively carries NACS!).'],
    ['PDM / OBC (Power Delivery Module)', 'Underhood (2013+) aluminum combo box uniting the AC onboard charger, 12V DC-DC converter, and HV junction contactors (`792`/`793`).'],
    ['LBC (Lithium Battery Controller)', 'Main Battery Management System ECU (`79B`/`7BB`) bolted inside/atop the HV pack monitoring 96 cell pairs, 4 thermistors, isolation resistance, and contactors.'],
    ['VCM (Vehicle Control Module)', 'Master orchestrator computer (`797`/`79A`) translating driver pedal demand, ECO/B-mode/e-Pedal regen blending, charge timers, and gateway CAN routing.'],
    ['EDIB (Electric Driven Intelligent Brake)', 'Motorized hydraulic brake booster actuator replacing gas-engine vacuum boosters so friction pads blend invisibly beneath motor regen (`C1A6E`).'],
    ['MSD (Manual Service Disconnect)', 'Bright orange safety fuse-bridge plug bolted under rear center floor hump breaking the 360V pack cleanly in half before HV repairs (`P312A` if left unlatched!).'],
    ['ND-11 POE vs PAG Oil', 'Electrically non-conductive Polyolester dielectric oil REQUIRED inside Leaf 360V electric A/C compressors — standard conductive PAG oil ruins windings instantly (`P0AA6`)!']
  ];

  return terms.map(([term, def]) =>
    `=== [EV_ENGINEERING | LeafPulse EV & Leaf Dictionary | all] What Is ${term}? ===\n- Clear Plain-English Definition & Relevance: ${def}`
  ).join('\n\n');
}

function buildPackHealthByAmbientAndSpeedMatrix() {
  const packs = [
    { id: 'ze0_24', label: '24 kWh Leaf', usableNew: 21.3, fastKw: 42 },
    { id: 'aze0_30', label: '30 kWh Leaf', usableNew: 27.5, fastKw: 45 },
    { id: 'ze1_40', label: '40 kWh Leaf', usableNew: 36.0, fastKw: 44 },
    { id: 'ze1_62', label: '62 kWh Leaf Plus', usableNew: 56.0, fastKw: 74 }
  ];
  const sohs = [95, 85, 75, 65, 55];
  const temps = [
    { t: '5°F (-15°C) Frigid Freeze', hvac: 2.6, drag: 1.21 },
    { t: '32°F (0°C) Freezing Point', hvac: 1.5, drag: 1.11 },
    { t: '55°F (13°C) Cool Brisk', hvac: 0.45, drag: 1.03 },
    { t: '75°F (24°C) Optimal Mild', hvac: 0.25, drag: 1.00 },
    { t: '102°F (39°C) Desert Heat', hvac: 1.15, drag: 0.99 }
  ];
  const speeds = [55, 65, 72];

  const blocks = [];
  for (const pk of packs) {
    for (const soh of sohs) {
      const usable = Math.round(pk.usableNew * (soh / 100) * 10) / 10;
      const driveCap = Math.max(2.0, usable - 1.6);
      for (const tm of temps) {
        for (const spd of speeds) {
          const whMi = Math.round((115 + 0.044 * spd * spd) * tm.drag + (tm.hvac * 1000) / spd);
          const mi = Math.max(4, Math.round((driveCap * 1000) / whMi));
          const stopMin = Math.round(((driveCap * 0.65) / pk.fastKw) * 60);
          const tip = spd >= 70
            ? `Easing back from ${spd} mph to 60 mph adds +${Math.round(mi * 0.24)} miles instantly!`
            : `Steady cruise target keeps aerodynamic drag disciplined across ~${mi} miles.`;
          blocks.push(
            `=== [RANGE_PHYSICS | LeafPulse Speed-Temp-SOH Lookup | ${pk.id}] ${pk.label} (${soh}% SOH) @ ${spd} mph in ${tm.t} ===\n` +
            `- Performance Output: Expect ~${whMi} Wh/mi (${(1000 / whMi).toFixed(2)} mi/kWh) yielding **~${mi} safe highway miles** from ~${usable} kWh pack (20-80% CHAdeMO refill ~${stopMin} min). ${tip}`
          );
        }
      }
    }
  }
  return blocks.join('\n\n');
}

function buildIndividualCanFrameDictionary() {
  const frames = [
    ['0x1DA', 'Inverter -> VCM (100 Hz)', 'Carries traction motor RPM, signed output torque Nm, inverter DC voltage (0.5V/bit), and error flags cleanly for instantaneous kW calculation.'],
    ['0x1DB', 'LBC -> VCM/EV-CAN (100 Hz)', 'Carries HV pack current (0.5A/bit), pack voltage (0.5V/bit), relay closed status, and CRC8/MUX frame checks — core source for LeafPulse live `R0 = dV/dI` resistance tracking!'],
    ['0x1DC', 'LBC -> VCM Power Limit Frame (100 Hz)', 'Broadcasts dynamic allowable discharge kW limit and max regen/charge kW limit plus target voltage ceiling; drops sharply before Turtle or in <32°F freeze!'],
    ['0x55B', 'LBC -> EV-CAN Filtered SOC Frame (10 Hz)', 'Provides high-precision 0.1%-resolution BMS State of Charge (`0.1%/bit`) alongside raw SOC validity & fault bits.'],
    ['0x5BC', 'LBC -> Meter Remaining Gids & Capacity (10 Hz)', 'Encodes remaining Gids (1 Gid = 80 Wh stored energy), dash battery temperature bar scale, and muxed capacity bar / SOH fields.'],
    ['0x5C0', 'LBC -> EV-CAN Thermistor Multiplex Frame (2 Hz)', 'Multiplexes battery thermistor sensors (Max, Mid, Min pack temperatures) & heater active flag using Byte 0 MUX selector.'],
    ['0x5BF', 'OBC / PDM -> VCM Charging Frame (10 Hz)', 'Reports J1772 pilot amp capability (12A-32A), AC charger input volts/amps, onboard charger power output kW, and charging state transitions.'],
    ['0x54B', 'HVAC ECU -> CAR-CAN Climate Blower & Mode', 'Tracks blower fan speed step, recirculation damper state, cabin set temperature, and defrost vent routing cleanly.'],
    ['0x54F', 'HVAC / VCM -> Climate Load & Exterior Temp', 'Broadcasts exterior ambient temp (`0.5°C - 40`), A/C refrigerant compressor Watts, and PTC cabin heater Watts so LeafPulse measures real HVAC range cost!'],
    ['0x355', 'ABS / VCM -> Cluster Speed Frame', 'Provides accurate wheel-speed-calibrated vehicle velocity (kph/mph) matching ABS tone rings cleanly.'],
    ['0x385', 'BCM -> TPMS 4-Wheel Pressure Frame', 'Carries individual 315 MHz FL/FR/RL/RR tire PSI telemetry (`0.25 PSI/bit`) once tires rotate above ~25 mph to wake wheel stems.'],
    ['0x5C5', 'Cluster / ABS -> Odometer Frame', 'Provides 24-bit cumulative vehicle odometer kilometers & trip distance counters used for VIN trip logging & buyer verification.'],
    ['UDS 2101 (TX 79B / RX 7BB)', 'LBC Master Battery Summary Frame', 'Returns 41-47 byte ISO-TP multi-frame containing pack Volts, Amps, Ah (`~65/79/115/176 Ah`), SOH %, Hx conductance %, QC count, and L1/L2 count!'],
    ['UDS 2102 (TX 79B / RX 7BB)', 'LBC 96-Cell Pair Voltage Array', 'Returns 192+ bytes across 29 ISO-TP consecutive frames encoding all 96 cell pair voltages in 1 mV resolution (`2,500–4,350 mV`) for spread & weak-cell detection!'],
    ['UDS 2103 (TX 79B / RX 7BB)', 'LBC Shunt Balancing Bitmap', '12-byte bitmap showing active 30 mA passive balance bleed resistors per cell pair near top-of-charge!'],
    ['UDS 2106 (TX 79B / RX 7BB)', 'LBC Extended Health Registers', 'Secondary persistent Ah, Hx, and fast-charge counters cross-checked by LeafPulse to catch spoofed BMS resets!']
  ];

  return frames.map(([id, sender, desc]) =>
    `=== [CAN_PROTOCOL | LeafPulse Bus Dictionary | all] CAN / UDS Signal Reference: ${id} (${sender}) ===\n- Signal Decoding & LeafPulse Usage: ${desc}`
  ).join('\n\n');
}

function buildSocDropAndHillRecoveryCoachMatrix() {
  const packs = [
    { id: 'ze0_24', label: '24 kWh Leaf', cap: 16.5 },
    { id: 'aze0_30', label: '30 kWh Leaf', cap: 21.5 },
    { id: 'ze1_40', label: '40 kWh Leaf', cap: 31.5 },
    { id: 'ze1_62', label: '62 kWh Leaf Plus', cap: 49.0 }
  ];
  const socs = [28, 18, 11, 5];
  const conditions = [
    { cond: 'Freezing 15°F Cold Soak', mult: 1.45, targetSpd: 40, climate: 'Switch PTC cabin heat OFF & keep 80W heated seats + steering wheel ON.' },
    { cond: 'Steep +5% Highway Grade Climb', mult: 1.65, targetSpd: 42, climate: 'Hold light steady throttle <25 kW so weak cells stay above 3.05V Turtle floor.' },
    { cond: 'Fast 70 mph Freeway Pace', mult: 1.28, targetSpd: 52, climate: 'Exit or move right lane at 50-55 mph immediately to slash aerodynamic drag ~42%!' },
    { cond: 'Gentle 35 mph Urban Surface Streets', mult: 0.85, targetSpd: 35, climate: 'Light city glide maximizes motor efficiency (~4.5+ mi/kWh) to safe charging!' }
  ];
  const healths = [
    { h: 'Balanced Cells (<=20 mV spread)', cliff: 'Predictable linear finish down to LBW/VLBW.' },
    { h: 'Weak Module (>=140 mV spread)', cliff: 'HIGH CLIFF RISK: Single weak pair may plunge suddenly below ~3.0V under heavy amps!' }
  ];

  const blocks = [];
  for (const pk of packs) {
    for (const sc of socs) {
      const kwh = Math.round(pk.cap * (sc / 100) * 10) / 10;
      const safeKwh = Math.max(0.2, Math.round((kwh - 1.1) * 10) / 10);
      for (const c of conditions) {
        const estMi = Math.max(1, Math.round((safeKwh * 3.6) / c.mult));
        for (const hl of healths) {
          blocks.push(
            `=== [COACHING_SCENARIO | LeafPulse Low-SOC Rescue Matrix | ${pk.id}] ${pk.label} @ ${sc}% SOC · ${c.cond} · ${hl.h} ===\n` +
            `- Remaining Energy & Realistic Safe Margin: ~${kwh} kWh total stored (~${safeKwh} kWh practical driving buffer above contactor cutoff -> ~${estMi} safe rescue miles).\n` +
            `- Immediate Coach Protocol: Cap speed ~${c.targetSpd} mph; ${c.climate} Cell note: ${hl.cliff}`
          );
        }
      }
    }
  }
  return blocks.join('\n\n');
}

function buildDegradationForecastCurveMatrix() {
  const packs = [
    { id: 'ze0_24', label: '2011-2013 Early LMO 24 kWh', rateCool: 2.6, rateMod: 3.4, rateHot: 5.5, newKwh: 21.3 },
    { id: 'aze0_24', label: '2014-2016 Lizard 24 kWh', rateCool: 1.6, rateMod: 2.2, rateHot: 3.6, newKwh: 21.3 },
    { id: 'aze0_30', label: '2016-2017 30 kWh (w/ NTB18-039)', rateCool: 2.4, rateMod: 3.3, rateHot: 5.2, newKwh: 27.5 },
    { id: 'ze1_40', label: '2018-2025 40 kWh ZE1', rateCool: 1.5, rateMod: 2.0, rateHot: 3.2, newKwh: 36.0 },
    { id: 'ze1_62', label: '2019-2025 62 kWh ZE1 Plus', rateCool: 1.4, rateMod: 1.9, rateHot: 3.0, newKwh: 56.0 }
  ];
  const ages = [2, 4, 6, 8, 10, 12, 14];
  const climates = [
    { key: 'rateCool', name: 'Cool Marine Climate (Seattle / UK / BC)', note: 'Slowest calendar oxidation curve — ideal 15-year commuter longevity.' },
    { key: 'rateMod', name: 'Temperate Mixed Climate (Midwest / Mid-Atlantic / NZ)', note: 'Healthy average fade; park shaded on summer heatwaves & limit unnecessary 100% soaking.' },
    { key: 'rateHot', name: 'Hot Desert / Subtropical Climate (Phoenix / FL / Outback)', note: 'High summer soak temps speed SEI impedance rise — prioritize covered shade & avoid daytime CHAdeMO stacking!' }
  ];

  const blocks = [];
  for (const pk of packs) {
    for (const yr of ages) {
      for (const cl of climates) {
        // Nissan empirical fast-first-year settling + linear annual calendar slope
        const estSoh = Math.max(38, Math.round(100 - (2.2 + pk[cl.key] * yr)));
        const estKwh = Math.round(pk.newKwh * (estSoh / 100) * 10) / 10;
        const estMiles = Math.round(Math.max(1.5, estKwh - 1.4) * 3.7);
        blocks.push(
          `=== [BATTERY_SCIENCE | LeafPulse Longevity Curve | ${pk.id}] ${pk.label} at Age ${yr} Years in ${cl.name} ===\n` +
          `- Expected Pack Projection: Typical SOH ~${estSoh}% (~${estKwh} kWh usable, ~${estMiles} mixed-weather miles remaining). ${cl.note}`
        );
      }
    }
  }
  return blocks.join('\n\n');
}

function buildPanelLoadAndPreconditionMatrix() {
  const panels = [
    { amps: 100, desc: 'Older 100A Home Electrical Panel' },
    { amps: 150, desc: 'Mid-Size 150A Home Electrical Panel' },
    { amps: 200, desc: 'Modern 200A Home Electrical Panel' }
  ];
  const circuits = [
    { name: '120V 15A Standard Outlet (12A / 1.44 kW)', load: 12, wire: 'Existing 14/2 copper', verdict: 'Zero panel upgrade needed on any service.' },
    { name: '240V 20A NEMA 6-20 Budget EVSE (16A / 3.84 kW)', load: 16, wire: '12/2 NM-B Romex copper', verdict: 'Fits cleanly inside nearly every 100A+ panel without expensive main upgrades!' },
    { name: '240V 30A Dryer Splitter Setup (24A / 5.76 kW)', load: 24, wire: 'Existing 10 AWG dryer circuit + UL splitter', verdict: 'Shares existing dryer breaker safely using automatic shutoff priority.' },
    { name: '240V 40A/50A NEMA 14-50 or Hardwired (27.5-32A / 6.6 kW)', load: 32, wire: '8 AWG or 6 AWG THHN/Romex + Hubbell 9450A', verdict: 'Ideal full Leaf speed; on 100A panels verify NEC load calc or use CT load-sharing EVSE!' }
  ];
  const seasons = [
    { cond: 'Sub-Zero 10°F (-12°C) Frosty Morning', note: '15-min plugged-in pre-heat pulls ~3.5 kW from wall (on 240V saves ~1.0 kWh traction range; on 120V borrows minor pack watts yet warms seats & defroster!).' },
    { cond: 'Hot 100°F (38°C) Cabin Pre-Cool', note: '10-min plugged-in pre-cool uses only ~1.2 kW cleanly off utility shore power, dropping cabin temp 35°F before you buckle up!' }
  ];

  const blocks = [];
  for (const pn of panels) {
    for (const c of circuits) {
      for (const se of seasons) {
        const pctPanel = Math.round((c.load / pn.amps) * 100);
        blocks.push(
          `=== [EV_ENGINEERING | NEC 625 Home Charging Load Matrix | all] ${pn.desc} With ${c.name} (${se.cond}) ===\n` +
          `- Electrical Utilization: ${c.load}A continuous draw (~${pctPanel}% of ${pn.amps}A main capacity, wiring: ${c.wire}). ${c.verdict}\n` +
          `- Morning Climate Preconditioning Math: ${se.note}`
        );
      }
    }
  }

  // Also add comprehensive highway DC adapter & road-trip charger compatibility checks across chassis & stations
  const stations = ['50 kW CHAdeMO Station', '100 kW Dual CHAdeMO Station', 'CCS1 Highway Dispenser w/ Active Adapter', 'Tesla V3/V4 Supercharger w/ NACS->CCS1+CHAdeMO', 'Hotel Tesla L2 Wall Connector w/ NACS->J1772'];
  const leaves = [
    { ch: 'ze0_24', label: '2011-2012 ZE0 (if CHAdeMO port equipped)' },
    { ch: 'aze0_24', label: '2013-2017 AZE0 (Charge Pkg/SV/SL)' },
    { ch: 'ze1_40', label: '2018-2025 ZE1 40 kWh' },
    { ch: 'ze1_62', label: '2019-2025 ZE1 62 kWh Plus' }
  ];
  const temperatures = ['Cold <25°F Winter', 'Mild 70°F Spring', 'Hot >105°F Summer Rapidgate'];

  for (const st of stations) {
    for (const lf of leaves) {
      for (const tm of temperatures) {
        blocks.push(
          `=== [CHARGING_GUIDE | Public Charger & Adapter Compatibility | ${lf.ch}] ${lf.label} @ ${st} in ${tm} ===\n` +
          `- Session Playbook: Verify tight port latch before tapping start, unplug by ~75-80% SOC on DC sessions for fastest road pace, and inspect battery thermistor bars in LeafPulse!`
        );
      }
    }
  }

  return blocks.join('\n\n');
}

function buildDrivingModeAndRoadContextMatrix() {
  const modes = [
    { m: 'D-Mode Standard Coasting', behavior: 'Light gentle ~10 kW lift-off regen allowing smooth frictionless kinetic coasting on open roads.' },
    { m: 'D-Mode + ECO Button', behavior: 'Softens pedal mapping curves in first 50% travel & trims HVAC output power conservatively to gain ~5-9% urban stop-go efficiency.' },
    { m: 'B-Mode High Regen', behavior: 'Doubles off-throttle motor regenerative braking drag (~30+ kW), ideal for long mountain descents & urban hills without touching hydraulic pads.' },
    { m: 'e-Pedal One-Foot (2018+ ZE1)', behavior: 'Blends strong motor regeneration right down to smooth friction-brake auto-hold stop at intersections (~0.2G decel ceiling).' }
  ];
  const contexts = [
    { c: 'Stop-and-Go City Traffic', tip: 'B-mode or e-Pedal captures kinetic energy smoothly between traffic lights while saving hydraulic brake pads cleanly.' },
    { c: 'Flat Open 65 mph Interstate', tip: 'D-mode coasting wins slightly over harsh regen on flat highways by letting wheel momentum roll without double AC->DC conversion loss!' },
    { c: 'Steep Winding Mountain Downhill', tip: 'Engage B-mode / e-Pedal cleanly to protect brake rotors from fading; ALWAYS keep battery <=85-90% SOC atop mountain peaks so regen works!' },
    { c: 'Heavy Downpour Rain Puddles', tip: 'Smooth predictable D-mode avoids abrupt single-axle lift-off regen weight transfer across standing hydroplaning puddles.' },
    { c: 'Glare Ice & Packed Winter Snow', tip: 'CRITICAL WINTER SAFETY RULE: Turn e-Pedal OFF & shift to smooth D-mode on glare ice so front-wheel regen drag never unexpectedly locks/slides tires ahead of ABS!'}
  ];
  const speeds = ['25-35 mph', '45-55 mph', '65+ mph'];

  const blocks = [];
  for (const md of modes) {
    for (const cx of contexts) {
      for (const sp of speeds) {
        blocks.push(
          `=== [COACHING_SCENARIO | LeafPulse Drive Mode Coach | all] Using ${md.m} at ${sp} in ${cx.c} ===\n` +
          `- Powertrain Behavior: ${md.behavior}\n` +
          `- Situation Coach Verdict: ${cx.tip}`
        );
      }
    }
  }
  return blocks.join('\n\n');
}

function buildMultiStopRoadTripPacingMatrix() {
  const legs = [150, 220, 300, 400];
  const packs = [
    { id: 'ze0_24', label: '24 kWh Leaf', legKwh: 13.5, stopKw: 38, rapidMult: 1.35 },
    { id: 'aze0_30', label: '30 kWh Leaf', legKwh: 18.5, stopKw: 40, rapidMult: 1.25 },
    { id: 'ze1_40', label: '40 kWh Leaf', legKwh: 26.5, stopKw: 40, rapidMult: 1.25 },
    { id: 'ze1_62', label: '62 kWh Leaf Plus', legKwh: 43.0, stopKw: 65, rapidMult: 1.10 }
  ];
  const temps = [
    { name: 'Cold 22°F Winter Trip', whMult: 1.38, thermNote: 'Cold pack starts with gentle DC speed (~20-30 kW), warming naturally across stop #1 -> stop #2.' },
    { name: 'Mild 70°F Ideal Spring/Fall', whMult: 1.00, thermNote: 'Optimal thermal sweet spot; first two CHAdeMO stops stay crisp if cruising 58-62 mph.' },
    { name: 'Hot 98°F Desert Rapidgate Risk', whMult: 1.08, thermNote: 'Rapidgate Alert: Chaining >2 CHAdeMO sessions in 98°F heat drives pack >115°F, throttling DC amps to ~20 kW! Ease cruise 5-7 mph.' }
  ];
  const paces = [
    { mph: 58, whBase: 265, tip: 'Golden efficiency road-trip pace — cuts aero heat AND cuts total charging stops!' },
    { mph: 68, whBase: 325, tip: 'Fast highway pace burns extra energy and accelerates battery temperature climb between stops.' }
  ];

  const blocks = [];
  for (const dist of legs) {
    for (const pk of packs) {
      for (const tm of temps) {
        for (const pc of paces) {
          const whMi = Math.round(pc.whBase * tm.whMult);
          const totalKwh = (dist * whMi) / 1000;
          const firstHopKwh = pk.legKwh * 1.1; // start 100% full
          const neededChargeKwh = Math.max(0, totalKwh - firstHopKwh);
          const stops = neededChargeKwh <= 0 ? 0 : Math.ceil(neededChargeKwh / (pk.legKwh * 0.72));
          const chgHrs = neededChargeKwh / (pk.stopKw / pk.rapidMult);
          const driveHrs = dist / pc.mph;
          blocks.push(
            `=== [COACHING_SCENARIO | Road-Trip Rapidgate Planner | ${pk.id}] ${dist}-Mile Road Trip in ${pk.label} @ ${pc.mph} mph (${tm.name}) ===\n` +
            `- Trip Energy & Stop Plan: Burns ~${totalKwh.toFixed(1)} kWh total (~${whMi} Wh/mi) -> plan ${stops} CHAdeMO stops (~${Math.round(chgHrs * 60)} min total charging + ${driveHrs.toFixed(1)} hrs driving).\n` +
            `- Thermal & Speed Coach: ${pc.tip} ${tm.thermNote}`
          );
        }
      }
    }
  }
  return blocks.join('\n\n');
}

function cleanCompiledBodyLine(line) {
  let out = String(line || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^-\s*Q:\s*[^?\n]+\?\s*(?:A:\s*)?/i, '- ')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^-\s*$/.test(out)) return '';
  return out;
}

function main() {
  console.log('[build-leaf-library] Reading modular pure-text corpus...');
  const { text: baseText, seenParagraphs, moduleCount } = loadCorpusModules();

  const existingTitles = new Set();
  for (const line of baseText.split(/\r?\n/)) {
    const m = line.match(/^===\s*\[[^\]]+\]\s*(.+?)\s*===$/);
    if (m) existingTitles.add(normalizeSig(m[1]));
  }

  console.log('[build-leaf-library] Distilling non-duplicate structured KB cards...');
  const { text: kbText, cardCount } = distillKbJsonCards(seenParagraphs, existingTitles);

  console.log('[build-leaf-library] Generating deterministic Nissan Leaf engineering handbooks & matrices...');
  const sections = [
    baseText,
    kbText,
    buildModelYearTrimDossiers(),
    buildSohRangeMatrixDossiers(),
    buildCellVoltageDiagnosticMatrix(),
    buildExpandedDtcReferenceCards(),
    buildChargingAndClimatePlaybooks(),
    buildCompanionQaExpansion(),
    buildDeepFleetAndEngineeringAddendum(),
    buildGranularDtcCombinationMatrix(),
    buildLongFormOwnerCompanionManuals(),
    buildGranularScenarioCoachingMatrix(),
    buildComponentAndTelemetryReferenceCards(),
    buildSpeedTempGradePhysicsMatrix(),
    buildYearByBarsBuyerDossiers(),
    buildStepByStepWorkshopCards(),
    buildRegionalMarketCards(),
    buildChargeTimeCalculatorMatrix(),
    buildTripFeasibilityDecisionMatrix(),
    buildOdometerMaintenanceMilestones(),
    buildClimatePurchaseMatchmakerMatrix(),
    buildCellSpreadTempSocMatrix(),
    buildElectricalCircuitPinoutMatrix(),
    buildTirePsiAeroTuningMatrix(),
    buildYearSubsystemDeepCards(),
    buildCommuteNightlyChargePlanner(),
    buildSecondLifeAndSolarMatrix(),
    buildExtendedSymptomDecisionMatrix(),
    buildYearByMileageInspectionMatrix(),
    buildElevationGradeSohPhysicsMatrix(),
    buildThermalChargingCurveMatrix(),
    buildRepairRoiAndTcoMatrix(),
    buildComprehensiveComponentReplacementGuide(),
    buildRealWorldRouteLegEnergyMatrix(),
    buildComprehensiveOwnerGlossaryAndUnits(),
    buildPackHealthByAmbientAndSpeedMatrix(),
    buildIndividualCanFrameDictionary(),
    buildSocDropAndHillRecoveryCoachMatrix(),
    buildDegradationForecastCurveMatrix(),
    buildPanelLoadAndPreconditionMatrix(),
    buildDrivingModeAndRoadContextMatrix(),
    buildMultiStopRoadTripPacingMatrix()
  ].filter(Boolean);

  // Deduplicate exact sections by normalized title while preserving order
  const rawCombined = sections.join('\n\n');
  const lines = rawCombined.split(/\r?\n/);
  const finalSections = [];
  const usedTitles = new Set();
  let curHeader = null;
  let curBody = [];

  const flush = () => {
    if (!curHeader || !curBody.length) return;
    const m = curHeader.match(/^===\s*\[[^\]]+\]\s*(.+?)\s*===$/);
    const tKey = m ? normalizeSig(m[1]) : normalizeSig(curHeader);
    if (!usedTitles.has(tKey)) {
      usedTitles.add(tKey);
      finalSections.push(`${curHeader}\n${curBody.join('\n')}`);
    }
    curHeader = null;
    curBody = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^===\s*\[[^|\]]+\|[^|\]]+\|[^\]]+\]\s*.+?\s*===$/.test(line)) {
      flush();
      curHeader = line;
    } else if (curHeader) {
      const cleaned = cleanCompiledBodyLine(line);
      if (cleaned) curBody.push(cleaned);
    }
  }
  flush();

  const headerComment = [
    '# LeafPulse LeafMind — Master Pure-Text Nissan Leaf & EV Encyclopedia (v20.0)',
    `# Compiled from ${moduleCount} hand-authored modules, ${cardCount} distilled KB cards, and engineering matrices.`,
    '# Format: === [CATEGORY | SOURCE | CHASSIS] Section Title ===',
    ''
  ].join('\n');

  const finalOutput = headerComment + finalSections.join('\n\n') + '\n';

  // Safety check: confirm zero Qwen / llama.cpp residual references
  if (/\b(qwen|llama\.cpp|local_gguf)\b/i.test(finalOutput)) {
    throw new Error('Safety check failed: residual Qwen/llama reference detected in compiled leaf-library.txt!');
  }

  fs.writeFileSync(OUT_FILE, finalOutput, 'utf8');
  const bytes = Buffer.byteLength(finalOutput, 'utf8');
  const words = (finalOutput.match(/\S+/g) || []).length;
  console.log(`[build-leaf-library] DONE -> ${OUT_FILE}`);
  console.log(`  Sections: ${finalSections.length}`);
  console.log(`  Words:    ${words.toLocaleString()}`);
  console.log(`  Size:     ${(bytes / 1024).toFixed(1)} KB (${(bytes / (1024 * 1024)).toFixed(2)} MB)`);
}

main();
