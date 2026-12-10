#!/usr/bin/env node
// LeafPulse v16.1 — Curated Knowledge Vault Expansion Generator -> ai/kb/14-leaf-deep-corpus.json
// Expands LeafPulse offline flashcards across generations, CAN/OBD, DTCs, DIY maintenance, EV engineering, and charging.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kbDir = path.join(root, 'ai', 'kb');
const outPath = path.join(kbDir, '14-leaf-deep-corpus.json');

function card(id, title, category, appliesTo, sourceIds, keywords, gist, facts, actions, triggers = {}) {
  return {
    id,
    title,
    category,
    appliesTo,
    evidenceType: 'oem_and_field',
    sourceIds,
    triggers: {
      maxAmbientF: null,
      minAmbientF: null,
      maxSoh: null,
      minSpreadMv: null,
      dtcPrefixes: [],
      frameLen: null,
      ...triggers
    },
    keywords,
    gist,
    facts,
    actions,
    relatedIds: []
  };
}

const RAW_CARDS = [
  // === 1. GENERATIONS, TRIMS & CHASSIS DIFFERENCES ===
  card('exp_2011_launch_specs', '2011 Leaf Launch Edition Architecture', 'generations', ['ze0_24'], ['nissan_ze0_fsm'],
    ['2011', 'launch', 'ze0', 'oppama', 'sv', 'sl', 'solar spoiler'],
    'All 2011 US Nissan Leafs shipped from Oppama Japan (VIN starts JT) with 24 kWh packs and trunk-mounted 3.6 kW chargers.',
    ['Early 2011 SV/SL cars output 107 hp and 207 lb-ft without heated seats unless cold-weather equipped.', 'SL trim included a 50 W hatch spoiler solar panel trickle-charging only the 12V battery.'],
    ['Check VIN digit 11 for J (Oppama) on 2011 listings.']),

  card('exp_2012_cold_pkg', '2012 Leaf Standard Cold Weather Equipment', 'generations', ['ze0_24'], ['nissan_ze0_fsm'],
    ['2012', 'cold weather', 'heated steering wheel', 'seat heaters', 'battery warmer'],
    'Nissan standardized heated front/rear seats, heated steering wheel, and a 300 W pack warmer on all 2012 US Leafs.',
    ['Thermistor battery warmer blanket switches ON below -17 F (-27 C) and shuts OFF near -10 F.', 'Still relies on a 5 kW liquid resistive PTC heater without a heat pump.'],
    ['Run 120 W heated seats and steering wheel instead of 4 kW cabin heat.']),

  card('exp_2013_s_vs_sv', '2013 Smyrna AZE0 S vs SV/SL Hardware Split', 'generations', ['aze0_24'], ['nissan_aze0_fsm'],
    ['2013', 's trim', 'sv', 'sl', 'smyrna', 'charge package'],
    '2013 US Smyrna AZE0 Leafs cut weight ~175 lbs, added the affordable S trim without heat pump, and moved PDM under the hood.',
    ['2013 S trim ships with 3.6 kW charging unless optioned with the Charge Package (6.6 kW + CHAdeMO).', 'SV and SL gained the hybrid heat pump trimming mild winter cabin draw by 40-50%.'],
    ['Confirm CHAdeMO port presence on 2013 S trim before purchase.']),

  card('exp_2014_lizard_cutover', 'Mid-2014 Lizard Chemistry Build Date Split', 'generations', ['aze0_24'], ['nissan_aze0_fsm', 'geotab_2026_ev'],
    ['2014', 'lizard', 'build date', '04/14', 'heat resistant'],
    'US Leafs manufactured from April 2014 onward received heat-resistant Lizard cathode cells halving desert aging rates.',
    ['Check the black B-pillar manufacture stamp for 04/14 or newer on 2014 model-year vehicles.', '2015 models carry Lizard cells universally across S, SV, and SL trims.'],
    ['Inspect driver door jamb build month on any 2014 Leaf listing.']),

  card('exp_2015_golden_year', '2015 AZE0 Lizard Peak Longevity Reputation', 'generations', ['aze0_24'], ['nissan_aze0_fsm', 'recurrent_leaf_guide'],
    ['2015', 'favorite', 'best', 'lizard', 'reliable', 'longevity'],
    'The 2015 AZE0 24 kWh stands out as the most durable first-gen Leaf year thanks to factory Lizard cells and debugged PDM.',
    ['Mild-climate 2015 examples frequently hold 78-86% SOH (11-12 dash bars) past 10 years.', 'Avoids both 2011-12 early LMO fade and 2016-17 30 kWh high-impedance drift.'],
    ['Favor 2015 SV/SL for reliable low-cost urban commuting.']),

  card('exp_2016_24_vs_30_vin', '2016 Model Year 24 kWh S vs 30 kWh SV/SL Split', 'generations', ['aze0_24', 'aze0_30'], ['nissan_aze0_fsm'],
    ['2016', '30kwh', '24kwh', 'trim split', '79 ah'],
    'In 2016, US Leaf S kept the 24 kWh (66 Ah) pack while SV and SL stepped up to 30 kWh (79 Ah, 107 mi EPA).',
    ['Only 30 kWh packs got the 8-year / 100,000-mile capacity warranty and TSB NTB18-039 firmware fix.', 'VIN digit 4 indicates B on many 30 kWh SV/SL builds vs A on earlier configurations.'],
    ['Verify 79 Ah vs 66 Ah capacity via OBD Group 2161 on 2016 cars.']),

  card('exp_2017_warranty_40_swap', '2017 30 kWh Warranty Upgrade to 40 kWh Packs', 'generations', ['aze0_30', 'ze1_40'], ['nissan_aze0_fsm', 'nz_flux_283_leafs'],
    ['2017', '30kwh', 'warranty replacement', '40kwh upgrade', '112 ah'],
    'Every 2017 Leaf carried a 30 kWh pack whose 8-year warranty replacements frequently upgraded dead packs to brand-new 40 kWh units.',
    ['Dealers unable to source discontinued 30 kWh modules installed factory-compatible 40 kWh kits.', 'A 2017 Leaf showing 53-byte 2101 frames and ~112 Ah holds an OEM 40 kWh swap worth much more.'],
    ['Scan Ah capacity and 12-bar SOH on used 2017 Leafs to spot hidden 40 kWh upgrades.']),

  card('exp_2018_ze1_redesign', '2018 ZE1 Redesign: 40 kWh, e-Pedal & ProPilot', 'generations', ['ze1_40'], ['nissan_ze1_fsm'],
    ['2018', 'ze1', 'epedal', 'propilot', '147hp', '40kwh'],
    'The 2018 ZE1 boosted power to 147 hp (110 kW), capacity to 40 kWh (151 mi), and added e-Pedal one-pedal braking.',
    ['e-Pedal seamlessly blends 0.2g motor regen with hydraulic holds down to a complete hill stop.', 'ProPilot Assist combines adaptive radar cruise and steering lane-centering on highway commutes.'],
    ['Check right steering-wheel spoke for the blue ProPilot icon button.']),

  card('exp_2019_plus_62kwh', '2019-2025 Leaf Plus 62 kWh & 214 HP Powertrain', 'generations', ['ze1_62'], ['nissan_ze1_fsm'],
    ['62kwh', 'plus', '2019', '214hp', '100kw', '226 miles'],
    'Leaf Plus models deliver 160 kW (214 hp), ~56 kWh usable energy (212-226 mi EPA), and 100 kW CHAdeMO peaks.',
    ['Higher 3P96S cell stack hits ~403 V peak, reducing current stress per pouch under highway speed.', 'Extra pack depth (~35 mm taller) adds ~340 lbs curb weight requiring stiffer rear springs.'],
    ['Confirm Recall 24V-700 remedy on 2019-2020 Plus units before Level 3 trips.']),

  card('exp_2023_2025_trim_simplification', '2023-2025 Simplified US Lineup (S 40 vs SV Plus)', 'generations', ['ze1_40', 'ze1_62'], ['nissan_ze1_fsm'],
    ['2023', '2024', '2025', 'sv plus', 'illuminated emblem'],
    'From 2023 through 2025, Nissan offered two US Leafs: S (40 kWh, 149 mi) and SV Plus (60 kWh net, 212 mi).',
    ['Distinguished visually by backlit front Nissan emblem, black air dam trim, and 5-spoke machined alloys.', 'Both trims keep J1772 AC and CHAdeMO DC quick charging ahead of 2026 NACS shift.'],
    ['Compare used 2022 SL Plus feature content (leather/Bose) against 2023+ SV Plus.']),

  card('exp_2026_gen3_nacs', '2026 Third-Gen Leaf Crossover & Native NACS', 'generations', ['ze1_62'], ['nhtsa_26v188', 'nissan_ze1_fsm'],
    ['2026', 'nacs', 'gen3', 'liquid cooled', 'crossover'],
    'The 2026 Leaf Gen 3 transitions to an aerodynamic crossover body with liquid battery cooling and native NACS fast charging.',
    ['Active thermal coolant loop finally prevents highway fast-charge Rapidgate throttling.', 'Early 2026 units recalled under NHTSA 26V-188 (51 cars) for internal module short monitoring.'],
    ['Treat 2026 Gen 3 hardware separately from 2011-2025 air-cooled hatchbacks.']),

  card('exp_leaf_vs_bolt_comparison', 'Nissan Leaf vs Chevy Bolt EV Ownership Tradeoffs', 'buyer', ['ze1_40', 'ze1_62'], ['recurrent_leaf_guide', 'geotab_2026_ev'],
    ['bolt', 'compare', 'vs bolt', 'liquid cooling', 'ccs'],
    'Compared with Chevy Bolt EV, the Leaf rides quieter with softer seats and ProPilot, while Bolt wins road trips via CCS + liquid cooling.',
    ['Bolt caps DC fast charging at ~55 kW CCS while Leaf 62 Plus hits ~75-100 kW early on compatible CHAdeMO/CCS adapters.', 'Leaf avoids Bolt multi-year LG battery recall delays on clean 2015/2018-2025 VINs.'],
    ['Match vehicle cooling type to daily commute vs multi-hundred-mile summer travel.']),

  // === 2. OBD / CAN BUS PIDS & HIDDEN SETTINGS ===
  card('exp_can_2101_lbc', 'OBD Group 2101 Primary LBC Telemetry Frame', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['2101', '79b', '7bb', 'pack volts', 'amps', 'ah'],
    'Polling 79B with Mode 21 PID 01 returns pack volts, amps, SOH, Hx, Gids, and Ah in one 41- or 53-byte ISO-TP burst.',
    ['Signed 32-bit current reads negative during charging and positive during motor draw.', 'Frame length jumps from ~41 bytes on 24/30 kWh packs to ~53 bytes on 40/62 kWh units.'],
    ['Verify response byte length to catch 40 kWh pack swaps automatically.']),

  card('exp_can_2102_cells', 'OBD Group 2102 96-Cell Millivolt Burst', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['2102', '96 cells', '29 frames', 'millivolts', 'stn'],
    'PID 2102 outputs 29 sequential CAN frames containing all 96 series cell voltages scaled directly in 1 mV units.',
    ['Each 16-bit big-endian word reads nominal ~3,200-4,180 mV (~307.2-401.3 V pack total).', 'Slow knockoff ELM327 chips drop trailing frames beyond frame #14 under bus load.'],
    ['Select STN11xx/22xx adapters (OBDLink CX/MX+ or vLinker MC+) for drop-free polling.']),

  card('exp_can_2103_temps', 'OBD Group 2103 Pack Thermistor Layout', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['2103', 'thermistor', '4 sensors', '3 sensors', 'pack temp'],
    'PID 2103 decodes internal battery thermistor temperatures across front, mid-left, mid-right, and rear module stacks.',
    ['ZE0 2011-12 packs populate 4 sensors; 2013+ packs deleted sensor #3 (reporting 0xFFFF unused).', 'Rear passenger stack typically runs 3-7 F warmer after sustained highway speed.'],
    ['Watch sensor spread delta during multi-stop DC fast charging.']),

  card('exp_can_2106_shunts', 'OBD Group 2106 Active Passive-Shunt Bitmask', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['2106', 'shunt', 'balancing', 'bleed', 'bitmask'],
    'PID 2106 reveals which high cell groups have internal ~15 mA passive bleed resistors switched closed by the LBC.',
    ['Bleed dissipation is tiny (~0.06 W per cell), requiring repeated overnight 100% rests to trim >30 mV delta.', 'Lowest weak cell pair stays bit 0 while top cells blink active shunt flags.'],
    ['Inspect 2106 mask after 1-hour L2 top-balance charge soak.']),

  card('exp_can_vcm_charge_counts', 'VCM PID 221203 QC & L1/L2 Lifetime Charge Counts', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['qc count', 'l1 l2 count', '221203', 'charge counter', 'tamper'],
    'VCM counters 221203/221205 record cumulative DC Quick Charges and AC L1/L2 plug-ins separately from LBC SOH.',
    ['Mismatch like 85,000 odometer miles with <15 total L1/L2 charges proves wiped ECU memory.', 'Exceeding ~500 Quick Charges signals heavy heat-cycle exposure on air-cooled packs.'],
    ['Audit lifetime charge counters alongside Hx on every used-car inspection.']),

  card('exp_can_0x5bc_gids', 'Passive Frame 0x5BC Real Energy Gids (80 Wh/unit)', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['0x5bc', 'gid', 'gids', '80 wh', 'lbw', 'vlbw'],
    'Frame 0x5BC streams exact battery Gids (~80 Wh each), giving far steadier range telemetry than the nonlinear dash bars.',
    ['Low Battery Warning chimes firmly at 49 Gids (~3.9 kWh) and Very Low hits near 24 Gids (~1.9 kWh).', 'Healthy full Gids equal ~281 (24 kWh), ~365 (30 kWh), ~502 (40 kWh), and ~775 (62 kWh).'],
    ['Track kWh and Gids rather than trusting recent downhill GOM optimism.']),

  card('exp_can_0x54f_hvac', 'Passive Frame 0x54F Climate Compressor & PTC Watts', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['0x54f', 'heater watts', 'ac watts', 'hvac', 'climate power'],
    'CAR-CAN frame 0x54F reports real-time A/C compressor and resistive PTC heater wattage at 250 W granularity.',
    ['Initial winter cabin warmup draws 3,000-5,000 W PTC until coolant hits target (~130 F), dropping to ~1,000 W steady.', 'Summer A/C draws ~450-1,600 W depending on sun intensity and blower speed.'],
    ['Monitor Power Flow HVAC tile to minimize cabin accessory kW burn.']),

  card('exp_can_0x5c5_odometer', 'Passive Frame 0x5C5 Kilometers vs US Miles Scaling', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['0x5c5', 'odometer', 'km', 'miles', 'scaling'],
    'CAN ID 0x5C5 broadcasts raw odometer count in kilometers on ZE0/AZE0 cars but pre-converted miles on US-spec ZE1 clusters.',
    ['Multiplying a US ZE1 frame by 0.621371 produces a false 38% lower reading unless cluster units match.', 'Odometer lives inside the Combination Meter cluster separate from LBC memory.'],
    ['Cross-check live app distance against instrument cluster digits once.']),

  card('exp_can_1da_motor_temp', 'Inverter IGBT & Motor Stator Thermal Telemetry (0x55A)', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['0x55a', 'inverter temp', 'motor temp', 'igbt', 'glycol loop'],
    'CAN frame 0x55A monitors motor stator, inverter board, and OBC glycol temperatures on the under-hood liquid loop.',
    ['Steady highway temps average 95-155 F; coolant pump failure drives inverter above ~195 F triggering torque limit.', 'Under-hood coolant cools ONLY electronics — zero coolant touches traction battery modules.'],
    ['Listen for soft coolant pump hum in IGN-ON under the hood if P0A90 appears.']),

  card('exp_bcm_vsp_settings', 'BCM Service Routines: VSP Sound, Auto-Lock & Lights', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'leafspy_pro_can'],
    ['bcm', 'vsp', 'auto lock', 'pedestrian sound', 'headlight timer'],
    'UDS settings in the Body Control Module toggle auto door locking, exit light delay (0-90s), and pre-2018 VSP pedestrian hum.',
    ['2018+ ZE1 locked pedestrian acoustic VSP ON to satisfy federal FMVSS 141 silent-EV rules.', 'Selective driver-door unlock vs all-doors unlock toggles cleanly over CAN 745/765.'],
    ['Read BCM backup 22C001 prior to writing customization bytes.']),

  card('exp_tire_circumference_can', 'Correcting Speedometer & Range When Fitting Taller Tires', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['tire size', 'speedometer', 'calibration', '205/55r16', '215/50r17'],
    'Swapping between 205/55R16 (S trim) and 215/50R17 (SV/SL) changes rolling circumference ~2.3%, shifting speedo and trip miles.',
    ['Taller winter tires (~25.5 inch diameter) make dash speed read 2-3 mph slower than GPS.', '16-inch alloys with higher-sidewall rubber soften pothole harshness and weigh ~4 lbs less per corner.'],
    ['Adjust tire circumference factor or confirm speed against GPS on new rims.']),

  // === 3. CHASSIS, BRAKES, DRIVETRAIN & DIY MAINTENANCE ===
  card('exp_reduction_gear_oil', 'Single-Speed Reduction Gearbox ATF Service (1.3 L)', 'swaps', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'leaf_owner_field_logs'],
    ['gear oil', 'transmission', 'matic s', 'reduction gear', 'drain'],
    'The Leaf fixed-ratio gearbox (7.94:1 ZE0, 8.19:1 ZE1) holds ~1.3 liters of Nissan Matic-S ATF with magnetic plugs.',
    ['First drain at 30k-50k miles often reveals heavy metallic paste stuck to factory magnets.', 'Always remove the upper 24mm fill plug FIRST before cracking the bottom drain plug.'],
    ['Change 1.3 L Matic-S or Red Line D6 ATF every 50,000 miles.']),

  card('exp_axle_click_tsb', 'Fixing Front Drive-Regen Axle Click (TSB NTB12-055)', 'recalls', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40'], ['nissan_ntb12_055'],
    ['click', 'clunk', 'axle', 'spline', 'hub', 'ntb12-055'],
    'A sharp single click switching between throttle and regen points to dry front CV hub splines rather than gearbox failure.',
    ['High instant electric torque micro-shifts splines against the wheel hub bearing flange.', 'TSB NTB12-055 cures the click by lubricating spline faces with Molykote M77 and setting axle nut ~92 ft-lbs.'],
    ['Apply Molykote grease at hub face and install a fresh axle nut cotter pin.']),

  card('exp_brake_fluid_flush', 'Preventing Seized Caliper Pins & Brake Fluid Moisture', 'degradation', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm'],
    ['brake fluid', 'dot 3', 'caliper', 'rust', 'slide pins', 'rotors'],
    'Regen braking spares pads for 100k+ miles, leaving mechanical caliper slide pins unmoved and prone to rust seizure.',
    ['Hygroscopic DOT 3 brake fluid absorbs water over 24 months, risking internal electric booster corrosion.', 'Executing a firm 40-0 mph stop in Neutral monthly scrubs surface rust off rear discs cleanly.'],
    ['Flush DOT 3 fluid every 2 years and grease caliper pins with silicone paste annually.']),

  card('exp_ze0_park_actuator', 'Electric Park-Lock Motor Stall on Low 12V Voltage', 'dtc_aux', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40'], ['nissan_ze0_fsm'],
    ['park actuator', 'p3191', 'won\'t shift', 'pawl', 'parking brake'],
    'Instead of a shift cable, a 12V electric motor drives the transmission parking pawl — low 12V stalls it in gear lock.',
    ['Parking on hills without engaging the parking brake loads mechanical tension against the pawl tooth.', 'Dash warns "Apply parking brake" with U1000/P31xx until 12V rises above ~12.4 V.'],
    ['Set parking brake before powering off on slopes to unload the park pawl.']),

  card('exp_12v_group51r_agm', 'Group 51R AGM 12V Upgrade & DC-DC Charge Behavior', 'dtc_aux', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'leaf_owner_field_logs'],
    ['51r', 'agm', '12v battery', 'group 51r', 'sulfation'],
    'Leaf short-cycle DC-DC float voltages (~13.1 V with wipers off on early models) sulfate cheap flooded 51R lead-acid cells rapidly.',
    ['Group 51R holds ~45 Ah; verify terminal polarity carefully (51 vs 51R reversed posts) before clamping.', 'An AGM battery resists deep standby depletion far better and eliminates spurious CAN boot faults.'],
    ['Measure 12V after 4 hours rest: <12.2 V signals imminent brownout failure.']),

  card('exp_strut_top_corrosion', 'Preventing Rainwater Rust Inside Front Strut Tower Hats', 'degradation', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leaf_owner_field_logs'],
    ['strut', 'rust', 'cowl', 'water', '54330-ed000', 'shock nut'],
    'Cowl rainwater drips straight into recessed front strut mount bowls lacking factory rubber caps on many US/UK Leafs.',
    ['Standing water seizes the top strut shaft nut within 3-5 winters, complicating future shock swaps.', 'Installing ~$8 OEM rubber caps (54330-ED000) or silicone plugs over marine grease seals the bowl permanently.'],
    ['Inspect under windshield cowl corners and pack strut nuts with marine grease.']),

  card('exp_pdm_diode_failure', 'PDM AC Charger Diode Failure vs Working CHAdeMO', 'charging', ['aze0_24', 'aze0_30', 'ze1_40'], ['nissan_aze0_fsm', 'leaf_owner_field_logs'],
    ['pdm', 'diode', 'b29c1', 'won\'t ac charge', 'chademo works'],
    'When a 2013-2022 Leaf refuses L1/L2 AC charging but still quick-charges on CHAdeMO, an internal PDM diode or IGBT failed.',
    ['Lightning surges or noisy backup generators spike the PDM AC bridge while DC CHAdeMO bypasses it directly.', '2013+ PDM combines onboard charger, DC-DC converter, and HV junction relay box in one aluminum assembly.'],
    ['Test both J1772 AC and CHAdeMO DC ports to separate PDM faults from LBC faults.']),

  card('exp_cabin_air_filter', 'Replacing the Contorted Leaf Cabin Air Filter', 'degradation', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm'],
    ['cabin filter', 'airflow', 'smell', 'footwell', 'defrost'],
    'Leaf cabin air filters slip vertically behind the lower center console without removing the glovebox, though they pinch inward slightly.',
    ['Fold the pleated frame gently into an S-curve while sliding it into the narrow footwell slot.', 'A dust-caked filter forces higher blower RPM and leaves winter windshields fogged longer.'],
    ['Swap activated-charcoal cabin filter annually every spring or 15,000 miles.']),

  card('exp_cowl_drain_clogs', 'Clearing Pine Needles From Wiper Cowl & Flood Drains', 'degradation', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leaf_owner_field_logs'],
    ['cowl', 'leaves', 'drain', 'water leak', 'wiper', 'rust'],
    'Wet leaves rotting under the plastic windshield cowl block drainage holes, flooding cabin blower intakes and ground bolts.',
    ['Pop the black plastic cowl push-clips twice yearly if parking beneath oak or pine trees.', 'Clear standing debris away from fender corner drains and the 12V negative chassis ground lug.'],
    ['Flush fender cowl drains during autumn leaf fall.']),

  card('exp_lower_control_arm_clunk', 'Front Lower Control Arm Bushing & Sway Bar Clunks', 'degradation', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leaf_owner_field_logs'],
    ['clunk', 'bump', 'suspension', 'control arm', 'sway bar', 'bushing'],
    'Because heavy traction batteries add weight over the front MacPherson struts, Leaf sway-bar links and control-arm bushings wear around 70k-90k miles.',
    ['Rattling over small driveway cracks points to cheap $25 sway-bar end links.', 'Loose clunking during hard braking points to torn rear compliance bushings on lower control arms.'],
    ['Inspect front sway links and lower arm bushings on jack stands at 75k miles.']),

  // === 4. CHARGING, HOME WIRING, EVSES & V2H ===
  card('exp_nema1450_wiring', '240V EVSE Wiring: 40A Breaker Rule & Industrial Outlets', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['sae_j1772_chademo'],
    ['nema 14-50', '50 amp', '40 amp', '240v', 'hubbell', 'wiring'],
    'Continuous EV loads cap at 80% breaker capacity: a 40 A breaker supplies 32 A (7.7 kW), saturating Leaf 6.6 kW (27.5 A) fully.',
    ['Cheap $12 residential NEMA 14-50 dryer outlets overheat and melt under 4-hour EV currents; buy $60 Hubbell/Bryant industrial receptacles.', 'An existing 20 A 240V NEMA 6-20 line still delivers 16 A (3.8 kW), refilling ~100 miles overnight.'],
    ['Torque copper lugs tightly and hardwire outdoor chargers where possible.']),

  card('exp_gfci_breaker_trip', 'Solving Double-GFCI Breaker False Trips on Plug-In EVSEs', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['sae_j1772_chademo', 'leaf_owner_field_logs'],
    ['gfci', 'breaker trip', 'ccid20', 'leakage', 'nuisance trip'],
    'Plug-in EVSE cords running on NEC 210.8(F) GFCI breakers frequently trip because both devices inject competing 5 mA ground checks.',
    ['Switching from a NEMA 14-50 plug to a hardwired J1772 wall station eliminates the panel GFCI requirement in most US codes.', 'Normal Leaf EMI input capacitors leak ~2-3 mA to ground during initial contactor pull-in.'],
    ['Prefer hardwired wall units outdoors to bypass nuisance dual-GFCI trips.']),

  card('exp_chademo_ccs_adapter', 'Using Active CHAdeMO-to-CCS1 Road-Trip Adapters', 'charging', ['aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['sae_j1772_chademo', 'leaf_owner_field_logs'],
    ['ccs adapter', 'chademo to ccs', 'a2z', 'electway', 'fast charge'],
    'Powered CHAdeMO-to-CCS1 adapters bridge HomePlug PLC over CAN to unlock thousands of modern CCS fast-charging stalls.',
    ['Adapter houses an internal rechargeable 12V cell powering protocol translation prior to car handshake.', 'Delivers ~48 kW on 40 kWh Leafs and ~70-85 kW on 62 kWh Plus packs cleanly.'],
    ['Keep adapter firmware current and top its internal USB-C cell monthly.']),

  card('exp_v2h_v2l_bi_dir', 'Leaf Bidirectional V2H/V2L Home Backup via CHAdeMO', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['sae_j1772_chademo', 'leafspy_pro_can'],
    ['v2h', 'v2l', 'bidirectional', 'home backup', 'outage', 'quasar'],
    'All CHAdeMO Leafs wire HV DC directly to pins 5/6, enabling 6-10 kW home backup via approved bidirectional inverters.',
    ['A 40 kWh Leaf carries enough energy (~36 kWh) to run refrigerators, lights, and Wi-Fi for 3-5 days.', 'Portable CHAdeMO-to-120V/240V inverters pull clean DC straight from the pack without touching the 12V DC-DC rail.'],
    ['Leave 60-80% charge parked ahead of severe weather outages if running V2L.']),

  card('exp_120v_l1_overhead', 'Why Level 1 120V Trickle Wastes ~300 W Pump Overhead', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['sae_j1772_chademo'],
    ['level 1', '120v', 'overhead', 'pump', 'efficiency'],
    'At 120 V (1.44 kW wall draw), fixed ~300 W car pumps and ECUs steal ~20% overhead, dropping net pack efficiency near 78%.',
    ['At 240 V (6.6 kW), that same 300 W overhead drops below 5%, pushing net efficiency near ~90-92%.', 'Adds ~4-5 miles/hr at 120 V vs ~22-25 miles/hr on a 240 V 30 A wall unit.'],
    ['Use 240V L2 when possible to cut kWh waste and finish charging faster.']),

  card('exp_l2_three_blue_lights', 'Decoding the Three Blue Windshield Dash Charging LEDs', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm'],
    ['blue lights', 'blinking', 'dash', 'charge timer', 'override'],
    'The three blue dashboard LEDs broadcast live charging thirds, waiting timers, or automatic 12V auxiliary maintenance.',
    ['Sweeping sequentially back-and-forth warns that Charge Timer is holding power off until tonight.', 'Center LED blinking alone for 5 minutes means the HV pack is waking briefly to recharge the 12V battery.'],
    ['Tap Timer Override button by left knee if plugged in outside scheduled hours.']),

  card('exp_j1772_latch_freeze', 'Clearing Frozen J1772 Handles & Stuck Port Locks', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leaf_owner_field_logs'],
    ['frozen handle', 'j1772', 'stuck plug', 'port lock', 'winter'],
    'Freezing rain locks J1772 thumb releases solid; 2013+ Auto-Lock motor pins inside the port can also jam mechanically.',
    ['Inside the trunk/under-hood emergency manual pull tab releases jammed electric charge-port lock pins.', 'Silicone weather boots or foam port bibs keep blowing sleet out of latch hinges overnight.'],
    ['Use a cheap magnetic charge-port snow sock before overnight freezing rain.']),

  card('exp_j1772_pilot_resistors', 'How J1772 Proximity & Pilot Resistors Negotiate Amps', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['sae_j1772_chademo'],
    ['j1772', 'pilot', 'pwm', 'proximity', '150 ohm', '2740 ohm'],
    'J1772 communicates max station current via a 1 kHz square wave duty cycle (10% = 6 A, 50% = 30 A) and drops voltage 12V->9V->6V.',
    ['Car switches a 2.74 kOhm / 1.3 kOhm network onto Control Pilot CP to signal connected vs ready-to-charge.', 'Pressing the thumb button shifts Proximity PP resistance from 150 Ohm to 480 Ohm, opening AC contactors safely before unplugging.'],
    ['Wait half a second after pressing J1772 thumb latch before pulling out.']),

  card('exp_evse_ground_tester', 'Floating Ground Faults When Charging on Portable Generators', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['sae_j1772_chademo', 'leaf_owner_field_logs'],
    ['generator', 'ground fault', 'neutral bond', 'portable', 'won\'t charge'],
    'Most Nissan OEM EVSE bricks flash Fault Red when plugged into floating-neutral gas generators missing a ground-neutral bond.',
    ['CCID safety checks see voltage floating between neutral and chassis ground and refuse closing relays.', 'Inserting a $12 neutral-ground bonding plug into the spare generator outlet satisfies the EVSE test cleanly.'],
    ['Carry a neutral-ground bonding plug if keeping an emergency generator backup.']),

  // === 5. THERMAL PHYSICS, WEATHER & DRIVING TECHNIQUE ===
  card('exp_aero_drag_cube', 'Speed Cube Law: 55 MPH vs 70 MPH Range Cliff', 'physics', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['geotab_2026_ev', 'nissan_ze1_fsm'],
    ['speed', 'mph', 'aerodynamic', 'drag', '55', '70', 'freeway'],
    'Air resistance power grows with speed cubed: accelerating from 55 mph to 70 mph cuts real Leaf highway range ~30%.',
    ['Steady consumption shifts from ~255 Wh/mi at 55 mph up to ~355 Wh/mi at 70 mph on level road.', 'Cd = 0.28 means cruising just 7 mph slower saves more kWh than turning off the radio and lights combined.'],
    ['Drop cruise to 55-60 mph whenever arrival prediction slips below 15%.']),

  card('exp_elevation_grade_math', 'Mountain Grade Energy: 1.8 kWh Per 1,000 Ft Climb', 'physics', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['hill', 'elevation', 'mountain', 'grade', 'regen'],
    'Lifting a 3,500-lb Leaf 1,000 vertical feet requires ~1.8 kWh potential energy; coasting back down recovers ~1.0-1.1 kWh via regen.',
    ['Cold or >90% full packs restrict downward regen amps, forcing friction brake heat dissipation instead.', 'Barometer + accelerometer slope tracking catches grade burn in real time before SOC sags.'],
    ['Leave 10-15% headroom at mountaintop homes so morning descents use full regen.']),

  card('exp_winter_heat_pump_limit', 'SV/SL Hybrid Heat Pump Gain vs Sub-15°F Falloff', 'thermal', ['aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['recurrent_winter_ev', 'nissan_aze0_fsm'],
    ['heat pump', '15f', 'freezing', 'ptc', 'cop', 'efficiency'],
    'SV/SL heat pumps run ~2.5x efficiency at 35-45 F (~850 W) before dropping back onto resistive PTC coils below ~15 F.',
    ['Base S trim lacks the heat pump hardware entirely, pulling 2,500-4,500 W PTC in crisp 35 F mornings.', 'Pre-warming on 240V plug heat-soaks cabin seats and dash so cruising wattage stabilizes low.'],
    ['Schedule 15-minute plugged-in preheating on cold mornings before unplugging.']),

  card('exp_defrost_recirc_fog', 'Clearing Foggy Windshields Without Full PTC Wattage', 'thermal', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['recurrent_winter_ev', 'leaf_owner_field_logs'],
    ['defrost', 'fog', 'windshield', 'recirculation', 'dry air'],
    'Dedicated Front Defrost forces max compressor + heater watts; manual Floor/Defrost at fan 2 dries glass on ~50% fewer watts.',
    ['Briefly toggling A/C ON without high heat strips interior moisture cleanly (~350 W).', 'Recirculation traps wet boot/coat humidity inside, guaranteeing faster windshield fogging.'],
    ['Run fresh-air Floor+Defrost at low fan speed rather than full blast AUTO.']),

  card('exp_rain_slush_rolling_drag', 'Wet Asphalt, Standing Rain & Headwind Range Loss', 'physics', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leaf_owner_field_logs', 'recurrent_winter_ev'],
    ['rain', 'wet', 'puddles', 'slush', 'headwind'],
    'Pushing water out of tire treads in heavy rain increases rolling drag ~40-55 Wh/mi even without cold temperatures.',
    ['15 mph headwinds shift effective aero drag as though cruising 15 mph faster (60 mph feels like 75 mph).', 'Wipers, headlights, and rear window grid defrost pull ~400 W steady DC-DC power.'],
    ['Budget an extra 15-20% energy cushion for stormy or windy highway legs.']),

  card('exp_tire_psi_eco_rr', '38-40 PSI Tire Inflation & Low-Rolling-Resistance Rubber', 'range', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'leaf_owner_field_logs'],
    ['psi', 'tire pressure', 'ecopia', 'crossclimate', 'tires'],
    'Door-placard 36 PSI rides soft; 38-40 PSI cold trims rolling drag ~4-5%, while sticky all-weather tread costs ~10% miles.',
    ['Air pressure drops ~1 PSI per 10 F temperature drop every autumn — triggering cold-morning TPMS lights.', 'Rotate front drive tires every 7,500 miles as 236 lb-ft instant torque wears fronts 2x faster than rears.'],
    ['Verify 38 PSI cold monthly and skip sluggish knobby tread tires if range is tight.']),

  card('exp_climate_timer_no_app', 'Preheating 2011-2017 Leafs After 2G/3G Cell Shutdown', 'thermal', ['ze0_24', 'aze0_24', 'aze0_30'], ['nissan_ze0_fsm', 'nissan_aze0_fsm'],
    ['nissanconnect', 'app discontinued', '2g', '3g', 'climate timer', 'preheat'],
    'AT&T retired 2G/3G networks killing early Leaf remote phone apps, but the in-dash Zero Emission Climate Timer works offline forever.',
    ['Two built-in departure timers heat cabin air and defrost glass automatically using wall outlet power.', 'Plugged into 120V L1, the 3-5 kW heater pulls ~2 kW extra from the HV battery; on 240V L2 it stays net zero drain.'],
    ['Set your weekday morning departure directly on the center dash Climate Timer.']),

  // === 6. CELL HEALTH, DEGRADATION, SWAPS & FAULTS ===
  card('exp_even_wear_vs_bad_module', 'Even Low-SOH Aging vs Failing Weak Cell Module', 'reserves', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can', 'evsenhanced_30kwh'],
    ['dead cell', 'bad module', 'even wear', 'low soh', 'spread'],
    'Low SOH (~40%) with tight <25 mV balance drives smoothly and predictably, whereas one weak cell >90 mV triggers sudden cutouts.',
    ['Weak modules look innocent at rest (~3.7 V) until a 40+ A hill pull plunges that cell toward 3.05 V Turtle.', 'Uniformly aged 24 kWh packs easily serve 20-30 mile town loops reliably for years.'],
    ['Test cell spread under full throttle before assuming you have a dead module.']),

  card('exp_hx_conductance_meaning', 'Conductance Hx vs SOH: Detecting Hidden Resistance', 'degradation', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can', 'electrochem_ic_lit'],
    ['hx', 'conductance', 'internal resistance', 'r0', 'impedance'],
    'Hx reflects internal cell conductance inversely proportional to resistance; Hx below 45% causes heavy throttle sag and fast-charge heat.',
    ['Healthy new cells read ~95-105% Hx (~65 mOhm pack DCIR); heavily aged packs drop toward ~25-40% Hx (>140 mOhm).', 'Hx updates smoothly from real drive current pulses and exposes spoofed BMS capacity resets immediately.'],
    ['Never buy a used Leaf where SOH >85% sits alongside Hx <60%.']),

  card('exp_quarterly_bms_recal', '90-Day Periodic LBC Capacity Recalibration Jumps', 'degradation', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['quarterly', '90 days', 'sudden drop', 'soh step', 'recalibration'],
    'Every ~90 days the Leaf LBC reconciles internal resistance and temperature history, frequently dropping SOH 1.5% overnight.',
    ['This discrete math step catches up gradual summer aging rather than signaling sudden physical cell damage.', 'Cold winter -> spring transitions can even briefly nudge apparent SOH up +0.2% before dropping back.'],
    ['Judge battery health via 6-12 month trend slopes rather than one week snapshots.']),

  card('exp_100pct_vs_80pct_storage', '100% Charge Heat Stress vs Daily Commuter Routine', 'degradation', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['geotab_2026_ev', 'nissan_ze1_fsm'],
    ['storage', 'vacation', '80%', '100%', '4.18v', 'sei'],
    'Charging to 100% right before leaving causes negligible wear; leaving a pack baking at 100% (~4.18 V) in summer heat ages cells rapidly.',
    ['For multi-week parking or storage, leave SOC between 40% and 60% in cool shade.', 'Monthly 100% L2 overnight charges keep passive shunts aligned without harming summer longevity.'],
    ['Time 100% finishes near departure rather than sitting full all afternoon in >85 F sun.']),

  card('exp_ze1_swollen_pouch_short', '2018-2022 ZE1 Bouncing SOC Percentage Symptom', 'reserves', ['ze1_40', 'ze1_62'], ['evpros_40kwh', 'leaf_owner_field_logs'],
    ['ze1', '40kwh', 'drop to 0%', 'bouncing', 'swollen cell'],
    'If a 40/62 kWh ZE1 plunges from 50% SOC to 5% on highway hills and rebounds when coasting, one swollen pouch has high impedance.',
    ['The LBC calculates instant remaining SOC from the single lowest sagging cell under load rather than pack mean.', 'Logging a 60 mph merge recording >120 mV delta proves module failure for 8yr/100k dealer repair.'],
    ['Capture a high-load highway snapshot in LeafPulse to document ZE1 warranty claims.']),

  card('exp_swap_24_to_40_mechanics', 'Upgrading 2011-2017 Leafs With 40/62 kWh ZE1 Packs', 'swaps', ['ze0_24', 'aze0_24', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['pack swap', '40kwh swap', '62kwh swap', 'can bridge', 'dala', 'muxsan'],
    'Identical chassis bolt mounts across 2011-2025 allow dropping 40 or 62 kWh packs into old Leafs using a CAN translator bridge.',
    ['62 kWh swaps add ~340 lbs and 35 mm extra depth, requiring aluminum spacer plates and upgraded rear coil springs.', '2011-12 ZE0 builds need a small harness adapter translating older BMS plugs to AZE0/ZE1 pinouts.'],
    ['Pair mechanical pack swap with CAN bridge firmware scaled to match new Gids.']),

  card('exp_hv_ppe_safety', 'Safe HV Pack Opening: Class 0 Gloves & 5-Min Bleed', 'swaps', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'nissan_ze1_fsm'],
    ['ppe', '1000v', 'gloves', 'service plug', 'interlock', 'discharge'],
    'Servicing inside the 400 V enclosure requires Class 0 (1,000 V) tested rubber gloves with leather over-gloves and 5-minute capacitor bleed.',
    ['Pulling the orange center service plug splits the 96S pack into two isolated ~195 V halves for safety.', 'Confirm <10 V across inverter terminals using a CAT III 1,000 V multimeter before removing covers.'],
    ['Never probe energized 400 V busbars with unrated hobby meters or bare hands.']),

  card('exp_second_life_14s_solar', 'Building 48V 14S Solar Storage From Retired Leaf Modules', 'swaps', ['ze0_24', 'aze0_24', 'aze0_30'], ['leafspy_pro_can', 'leaf_owner_field_logs'],
    ['second life', 'solar', '48v', '14s', 'off grid', 'stationary'],
    'Each Leaf module contains two 3.7 V pouches in series (7.4 V nominal), making 7 stacked modules an ideal 14S 48V solar bank.',
    ['Restrain aluminum-clad modules firmly using 3/8-inch threaded rods and rigid steel plates to suppress pouch expansion.', 'Limit off-grid voltage between 47.6 V (3.40 V/cell) and 56.7 V (4.05 V/cell) under full active BMS control.'],
    ['Clamp every solar stack physically and install redundant contactor overvoltage cutoff.']),

  card('exp_single_module_match', 'Balancing Donor Modules Within 10 mV Before Pack Rebuild', 'swaps', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40'], ['evsenhanced_30kwh', 'nissan_aze0_fsm'],
    ['replace module', 'match voltage', 'balancing', 'donor', 'busbar'],
    'Inserting one replacement Leaf module requires matching BOTH half-cell voltages within <=10 mV AND matching internal resistance/SOH.',
    ['A mismatched 90% donor in a 55% pack trips top-charge overvoltage errors well before neighbor cells reach 4.1 V.', 'Torque busbar flange nuts evenly (~75 in-lbs) onto clean anti-ox treated copper tabs to prevent arcing heat.'],
    ['Measure all 3 pins on donor modules after 12-hour rest prior to assembly.']),

  // === 7. DTC CODES, TOWING & EMERGENCY WORKFLOWS ===
  card('exp_dtc_p3000', 'P3000 LBC Battery Control Module System Fault', 'dtc_hv', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'leafspy_pro_can'],
    ['p3000', 'lbc', 'battery fault', 'dtc'],
    'P3000 flags a primary LBC battery controller internal check or paired traction fault blocking normal drive.',
    ['Rarely appears alone — read trailing P3xxx/P0AA6/P33xx subcodes to pinpoint cell vs sensor faults.', 'Verify solid 12.6 V bus and tight orange BMS harness locks before condemning LBC hardware.'],
    ['Run full 6-ECU scan to expose companion P3xxx subcodes behind P3000.'], { dtcPrefixes: ['P3000'] }),

  card('exp_dtc_p3060', 'P3060 / P3050 Single Cell Group Overvoltage Alert', 'dtc_hv', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'leafspy_pro_can'],
    ['p3060', 'p3050', 'overvoltage', '4.2v', 'imbalance'],
    'P3060 logs when an individual cell pair peaks past ~4.23 V at top-of-charge due to severe pack imbalance.',
    ['Happens most often after module swaps where one cell hits 100% long before pack average finishes charging.', 'Also triggers if charging to 100% immediately before descending a steep mountain grade.'],
    ['Inspect Group 2102 max cell voltage and charge only to 80-90% if atop a hill.'], { dtcPrefixes: ['P3060', 'P3050'] }),

  card('exp_dtc_p3091', 'P3091 / P3183 Hall Current Sensor Drift Fault', 'dtc_hv', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'leafspy_pro_can'],
    ['p3091', 'p3183', 'current sensor', 'hall sensor', 'phantom amps'],
    'P3091 logs when the junction-box Hall current transducer reports nonzero amps while contactors sit completely open.',
    ['Drifted current readings skew SOC percentage predictions and trick the car into thinking AC is plugged in.', 'Often traces back to corroded 12V reference pins inside the battery junction box plug.'],
    ['Check live zero-amp resting baseline with car OFF vs IGN-ON in LeafPulse.'], { dtcPrefixes: ['P3091', 'P3183'] }),

  card('exp_dtc_p316c', 'P316C / P316D Battery Pack Thermal Sensor Open/Short', 'dtc_hv', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'leafspy_pro_can'],
    ['p316c', 'p316d', 'temp sensor', 'thermistor', '-40f'],
    'P316C indicates one internal battery thermistor harness opened (-40 F bogus reading) or shorted (+212 F bogus reading).',
    ['A false +212 F reading immediately locks out CHAdeMO fast charging and clips motor power to protect nonexistent heat.', 'Moisture corrosion or pinched wires during previous pack assembly typically breaks sensor leads.'],
    ['Open 2103 temperature diagnostics to identify which sensor #1-#4 reads extreme.'], { dtcPrefixes: ['P316C', 'P316D'] }),

  card('exp_dtc_p31e7_interlock', 'P31E7 High-Voltage Service Plug Interlock Latch', 'dtc_hv', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'nissan_ze1_fsm'],
    ['p31e7', 'p31e8', 'interlock', 'service plug', 'slide lock'],
    'P31E7 opens main HV startup if the rear center orange safety plug or PDM interlock connector fails its slide-lock click.',
    ['Pushing the orange disconnect straight down engages HV pins, while sliding sideways closes the tiny 12V interlock micro-loop.', 'Forgot slide-lock is the #1 DIY mistake after rear-carpet or HV battery inspection.'],
    ['Push orange plug down firmly, then slide sideways until mechanical click locks.'], { dtcPrefixes: ['P31E7', 'P31E8'] }),

  card('exp_dtc_p3176_contactor', 'P3176 / P3177 Main Contactor Weld or Precharge Failure', 'dtc_hv', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'nissan_aze0_fsm'],
    ['p3176', 'p3177', 'p3102', 'contactor', 'precharge', 'weld'],
    'P3176/P3177 locks out READY mode when the junction-box precharge resistor opens or main copper contactors stick welded.',
    ['Repeated low-12V relay chatter welds contactor tips shut under high inverter capacitance inrush.', 'Service requires dropping the pack and replacing the junction box relay assembly or resistor.'],
    ['Rule out 12V droop (<12.0 V) before pulling the junction box relay plate.'], { dtcPrefixes: ['P3176', 'P3177', 'P3102'] }),

  card('exp_dtc_p3196_evse', 'P3196 / P3197 Dirty AC EVSE Waveform or Pilot Fault', 'dtc_aux', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'sae_j1772_chademo'],
    ['p3196', 'p3197', 'evse', 'won\'t charge', 'public charger'],
    'P3196/P3197 stores in the charger controller when an external wall charger drops AC voltage or sends noisy pilot PWM.',
    ['Common after unplugging mid-charge during public station hiccups or unbonded generators — not a dead PDM.', 'If the code clears and charges fine at home, ignore the offending public pedestal.'],
    ['Test on a known reliable 240V J1772 unit and clear stored charger codes.'], { dtcPrefixes: ['P3196', 'P3197'] }),

  card('exp_dtc_b2840_dcdc', 'B2840 DC-DC Converter Overtemp or No 14V Output', 'dtc_aux', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm'],
    ['b2840', 'dc-dc', 'not charging 12v', '11.5v ready', 'coolant'],
    'B2840 warns the DC-DC buck converter inside the PDM stopped stepping 360 V down to ~14.4 V while driving.',
    ['Without 14 V output, the car drains the tiny 51R 12V battery flat within 30-60 minutes of driving and stalls.', 'Verify electric coolant pump flow and positive battery fusible-link fuses immediately.'],
    ['Measure 12V post voltage in READY: must exceed 13.0 V or park safely immediately.'], { dtcPrefixes: ['B2840'] }),

  card('exp_dtc_p0a90_motor', 'P0A90 / P0A94 Traction Motor Inverter & Resolver Fault', 'dtc_aux', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm'],
    ['p0a90', 'p0a94', 'inverter', 'resolver', 'motor'],
    'P0A90/P0A94 signals motor magnetic resolver position mismatch, low inverter coolant, or transient IGBT overcurrent.',
    ['Water intrusion in lower orange motor harness plugs or low 12V spikes trigger intermittent trips cleanly.', 'Check coolant level in the clear under-hood inverter bottle before swapping hardware.'],
    ['Inspect inverter coolant tank, pump circulation, and motor plug seals.'], { dtcPrefixes: ['P0A90', 'P0A94'] }),

  card('exp_towing_flatbed_rule', 'Flatbed & Front-Dolly Mandatory Rule for Leaf Towing', 'swaps', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'nissan_ze1_fsm'],
    ['tow', 'towing', 'flatbed', 'dolly', 'back emf'],
    'Leaf front wheels stay permanently geared to the traction motor; spinning them at road speed generates raw back-EMF destroying the inverter.',
    ['Always insist on a flatbed truck or lift front drive wheels off pavement onto tow dollies.', 'Short garage pushes in Neutral under 2 mph are safe, but rope-towing >10 mph causes severe electrical damage.'],
    ['Verify front wheels stay completely off asphalt on every tow dispatch.']),

  card('exp_carwash_neutral', 'How to Hold Conveyor Carwash Neutral (2-Second Hold)', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm'],
    ['carwash', 'neutral', 'shifter', 'auto hold', 'roller'],
    'To keep a Nissan Leaf rolling smoothly on carwash tracks, hold the shift mouse left toward N for ~2 full seconds.',
    ['Quick taps stay in Drive; holding left >1.5 sec illuminates dash N without locking the parking pawl.', 'Disable Auto-Hold (ZE1) and rain-sensing wipers before entering conveyor rails.'],
    ['Leave power READY in N throughout conveyor washes; never press OFF mid-track.']),

  card('exp_dongle_drain_lelink', 'Choosing Sleep-Safe OBD Adapters to Stop 12V Drain', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can', 'leaf_owner_field_logs'],
    ['lelink', 'obdlink', 'drain', '12v drain', 'sleep mode'],
    'OBD pin 16 carries unswitched 12V 24/7; cheap always-on ELM327 clones pull 60-120 mA capable of flattening 51R batteries in days.',
    ['OBDLink CX/MX+ and vLinker MC+ enter <2 mA deep sleep cleanly after bus inactivity.', 'Unplug non-sleeping dongles if leaving your Leaf parked >48 hours at airport lots.'],
    ['Use genuine auto-sleep STN hardware or unplug cheap adapters when parked.']),

  // === 8. MATH, COST, SCIENCE & PRACTICAL CONVERSIONS ===
  card('exp_kw_vs_kwh', 'Charging Power (kW) vs Pack Storage Energy (kWh)', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['sae_j1772_chademo'],
    ['kw', 'kwh', 'power', 'energy', 'formula'],
    'kW measures flow speed (pump rate) while kWh measures tank volume: dividing kWh needed by station kW estimates charge hours.',
    ['Example: refilling 12 kWh at a 6.6 kW charger (~5.8 kW net after loss) takes just over 2.0 hours.', 'Cruising steadily draws ~14-18 kW at highway speeds, draining ~15 kWh every 55-60 miles.'],
    ['Use kW for speed math and kWh for total distance reserves.']),

  card('exp_cc_cv_taper', 'CC-CV Fast-Charging Taper Physics Above 75-80% SOC', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['sae_j1772_chademo', 'electrochem_ic_lit'],
    ['taper', '80%', 'cc-cv', 'constant voltage', 'chademo curve'],
    'Fast charging switches from max Constant Current to voltage-capped taper around ~75-80% SOC as cells approach 4.18 V.',
    ['Charging 20%->75% takes ~22 minutes on CHAdeMO while dragging 80%->98% eats another 25+ minutes for tiny miles.', 'High internal resistance (aged low-Hx packs) hits the 4.18 V voltage ceiling sooner, throttling kW earlier.'],
    ['Unplug fast chargers near 75-80% SOC and hop to the next station faster.']),

  card('exp_ghost_drain_vampire', 'Near-Zero Parked HV Vampire Drain on Passive Leafs', 'degradation', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'geotab_2026_ev'],
    ['vampire drain', 'phantom drain', 'parked', 'storage'],
    'With contactors physically open at rest, parked Nissan Leafs suffer <0.5% per month HV self-discharge vs 1-3%/day on camera-active EVs.',
    ['All parked clock, keyless-entry RF, and telemetry sleep loads pull strictly from the 12V battery (~20 mA).', 'Long 3-month storage risks flat 12V long before touching high-voltage traction charge.'],
    ['Leave HV around 50% and hook a smart 12V tender for multi-month storage.']),

  card('exp_lmo_vs_nmc_vs_lfp', 'Cathode Comparison: LMO vs NMC vs LFP Cell Rules', 'generations', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'geotab_2026_ev'],
    ['lmo', 'nmc', 'lfp', 'cathode', 'chemistry'],
    '2011-2025 Leafs use LMO/NMC pouch cells rather than LFP, meaning 40-80% daily windows beat constant 100% heat parking.',
    ['LMO (2011-12) trades high-heat shelf stability for crisp cold discharge punch.', 'NMC532/622 (2018-25) packs 40-62 kWh into the exact footprint once holding 24 kWh.'],
    ['Avoid daily 100% charging unless heading out on maximum-range trips soon.']),

  card('exp_never_jump_gas_car', 'Why a Leaf Must Never Jump-Start a Gas Vehicle', 'dtc_aux', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'leaf_owner_field_logs'],
    ['jump gas car', 'give jump', 'starter surge', 'fusible link'],
    'Gas engine starters pull 400-700 A cranking surges that overload a Leaf 100 A DC-DC converter and small Group 51R posts.',
    ['Alternator load dumps when a dead truck catches can spike >20 V into sensitive PDM/VCM electronics.', 'Help stranded friends safely using an isolated pocket lithium booster instead.'],
    ['Refuse direct jumper-cable boosts out of your Leaf 12V terminals.']),

  card('exp_v2l_12v_inverter_limit', 'Emergency 1,000 W Camping Inverter Off Leaf 12V Bus', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'leaf_owner_field_logs'],
    ['inverter', '12v inverter', 'camping', 'power outage', '1000w'],
    'Clamping a pure-sine 12V inverter onto Leaf posts while in READY mode pulls clean ~14.4 V DC-DC power capped safely around ~1,000 W.',
    ['Switch headlights, HVAC, and heated seats OFF to preserve full ~100-120 A DC-DC output budget.', 'Running 500 W of fridge + router draws ~42 kWh over 3+ days silently on a 40 kWh Leaf.'],
    ['Cap direct 12V terminal inverter draws at <=1,000 W with Leaf left in READY.']),

  card('exp_range_matrix_24_40_62', 'Pack Size vs Real-World Highway Miles Cheat Sheet', 'range', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['recurrent_leaf_guide', 'geotab_2026_ev'],
    ['24kwh vs 40kwh', '62kwh', 'real range', 'highway miles', 'commute'],
    'Healthy usable miles scale cleanly: ~60 highway mi (24 kWh), ~85 mi (30 kWh), ~120 mi (40 kWh), and ~180 mi (62 kWh Plus).',
    ['Subtract current SOH percentage directly (e.g. 50% SOH 24 kWh = ~30 highway / ~40 city mi).', 'Subfreezing 20 F winter highway air cuts all sizes roughly 30-35% compared with 70 F mild drives.'],
    ['Pick 40+ kWh for >60-mile round trips; save cheap 24 kWh cars for <35-mile towns.']),

  card('exp_used_ev_tax_credit', 'Checking Used EV Rebate Eligibility & Documentation', 'buyer', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['recurrent_leaf_guide'],
    ['tax credit', 'used ev', 'dealer', 'price', 'discount', 'rebate'],
    'Used Nissan Leafs often qualify for state/utility EV incentives or federal clean-vehicle point-of-sale credits when bought from licensed dealers.',
    ['Eligibility typically requires transaction price caps, income limits, 2+ model years old, and first qualified transfer.', 'Always obtain an IRS/state dealer time-of-sale report at closing rather than assuming retro credit.'],
    ['Confirm dealer portal registration before signing used-Leaf purchase paperwork.']),

  card('exp_leaf_regen_b_vs_eco_vs_d', 'Drive Modes Explained: D vs B vs ECO vs e-Pedal', 'physics', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'nissan_ze1_fsm'],
    ['eco mode', 'b mode', 'd mode', 'epedal', 'coasting', 'efficiency'],
    'Coasting in D maximizes momentum efficiency on flat roads, B increases lift-off regen on hills, and ECO softens throttle + trims HVAC.',
    ['All modes yield nearly identical peak range when modulated gently with your right foot.', 'On 2018+ ZE1, e-Pedal adds friction blending at low speeds (~0-10 mph) for smooth single-pedal city stops.'],
    ['Use D on open highways for clean coasting and B or e-Pedal in stop-and-go hills.']),

  card('exp_flood_inspection_leaf', 'Spotting Flood-Damaged HV Packs on Salvage Auctions', 'buyer', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'leaf_owner_field_logs'],
    ['flood', 'water damage', 'corrosion', 'salvage', 'silt', 'p0aa6'],
    'Floodwater wicks inside rear cabin carpet seam plugs straight onto LBC HV pins, triggering permanent P0AA6/P312F isolation faults.',
    ['Check seat rail bolts, under-dash aluminum steering columns, and spare tire tool cavities for dried chalky silt lines.', 'Even if cleaned superficially, green verdigris corrosion inside orange HV harnesses rots out months later.'],
    ['Walk away immediately from flood-branded EVs showing isolation errors or silt stains.']),

  // === 9. HARDWARE, TIRES, FLUIDS, SAFETY & DEEP EV ENGINEERING ===
  card('exp_hitch_bike_rack_drag', 'Rear Hitch Bike Tray vs Roof Rack Efficiency Tradeoff', 'range', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leaf_owner_field_logs', 'electrochem_ic_lit'],
    ['bike rack', 'hitch', 'torklift', 'bicycle', 'tow hitch', 'wake'],
    'A Class-1 1.25-inch rear receiver tray tucked inside the hatchback slipstream loses ~6-10% highway range vs ~22-28% for rooftop racks.',
    ['Torklift EcoHitch bolts cleanly onto existing Leaf rear bumper beam holes rated for ~200-300 lbs tongue weight.', 'Never exceed hitch bike weight specs because Leaf front-wheel-drive traction unloads steeply on wet hills.'],
    ['Pick a Class-1 rear hitch carrier over rooftop crossbars for weekend bike trips.']),

  card('exp_lug_torque_and_jack_points', 'Wheel Lug Torque, Hub Bore & Pinch-Weld Jack Safety', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'nissan_ze1_fsm'],
    ['lug torque', 'jack point', 'pinch weld', 'tire rotation', 'bolt pattern'],
    'All 2011-2025 Leafs use 5x114.3 mm hubs with 66.1 mm center bore and 83 ft-lbs (113 Nm) wheel lug torque.',
    ['Never lift under the flat floor battery rails; position floor jacks strictly inside notched steel rocker pinch-weld arrows.', 'Rotate front drive tires every 5,000-7,500 miles because instant motor torque wears front tread 2x faster than rears.'],
    ['Torque lugs to 83 ft-lbs in a star pattern and use pinch-weld jack adapters.']),

  card('exp_snow_chains_clearance', 'Front Tire Snow Chains & Winter Studless Clearance Rules', 'range', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze1_fsm', 'leaf_owner_field_logs'],
    ['snow chains', 'tire chains', 'winter tires', 'ice', 'clearance', 'strut'],
    'Nissan requires low-profile Class-S cable chains strictly on front 205/55R16 or 215/50R17 tires because spring struts sit tight inside wheel wells.',
    ['Dedicated studless winter tires (Blizzak/X-Ice) add huge grip on slush while cutting ~8-12% highway range vs bald all-seasons.', 'Never fit thick steel link chains onto 17-inch alloys or drive faster than 30 mph chained.'],
    ['Mount Class-S tension cables only on front tires below 30 mph in chain zones.']),

  card('exp_propilot_radar_snow_ice', 'ProPILOT Bumper Radar & Windshield Camera Icing Limits', 'can_hw', ['ze1_40', 'ze1_62'], ['nissan_ze1_fsm'],
    ['propilot', 'radar', 'sonar', 'camera', 'snow', 'unavailable'],
    'Slushy road spray coating the front Nissan emblem radome or frosty glass blocks ProPILOT Assist and Automatic Emergency Braking.',
    ['Wait-for-clear dashboard warnings resolve once plastic front emblem slush is wiped off cleanly.', 'Traditional non-adaptive Cruise Control remains usable by pressing and holding Cruise ON for ~1.5 seconds.'],
    ['Wipe the front emblem cover clean in sleet or long-press Cruise for standard speed hold.']),

  card('exp_dashcam_vampire_12v', 'Hardwired Dashcams & GPS Trackers Flattening 12V Packs', 'dtc_aux', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leaf_owner_field_logs'],
    ['dashcam', 'parking mode', 'gps tracker', 'parasitic', 'fuse tap'],
    'Always-on parking-mode dashcams pull 250-450 mA continuous load, draining a healthy 45 Ah Leaf 12V battery flat within ~48 hours.',
    ['Because HV contactors sleep OFF when parked, the Leaf never auto-charges its 12V unless plugged into J1772 or scheduled.', 'Use ignition-switched ACC fuse taps or set dashcam low-voltage cutoff >=12.2 V.'],
    ['Wire dashcams to ACC switched fuses only or disable overnight parking recording.']),

  card('exp_12v_ibs_current_sensor', 'Negative-Post 12V Current Sensor & Charging Algorithm', 'dtc_aux', ['aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'nissan_ze1_fsm'],
    ['current sensor', 'negative terminal', '13.1v', '14.4v', 'variable voltage'],
    '2013+ Leafs read a Hall sensor on the negative 12V clamp to drop DC-DC output from 14.4 V down to ~13.0 V float.',
    ['Seeing ~13.1 V mid-drive is normal smart float modulation once the 12V is full, not a broken converter.', 'Turning headlights ON forces the PDM back up to 14.4 V steady charge immediately when testing voltage.'],
    ['Verify 14.4 V under headlight load; keep negative clamp shunt plugged in cleanly.']),

  card('exp_reduction_gearbox_fluid', 'Single-Speed Reduction Gearbox Oil Change Interval', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'leaf_owner_field_logs'],
    ['gearbox oil', 'atf', 'matic s', 'differential', 'transmission'],
    'Although Nissan schedules inspection only, the single-speed reduction gear holds ~1.4-1.6 L Nissan Matic-S ATF that benefits from 45k-mile swaps.',
    ['Fresh Matic-S flushes fine break-in aluminum/steel shimmer off the drain magnet, reducing gear whine cleanly.', 'Refill capacity is ~1.5 quarts (~1.4 L) until fluid drips level from the side fill plug on flat ground.'],
    ['Refresh reduction gear oil (~1.5 L Matic-S) around 45,000-60,000 miles for quiet bearings.']),

  card('exp_clockspring_steering_u1000', 'Failing Steering Spiral Cable & Dead Cruise/Airbag Buttons', 'dtc_aux', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'leaf_owner_field_logs'],
    ['spiral cable', 'clockspring', 'airbag light', 'steering buttons', 'horn', 'cruise'],
    'A fatigued steering column spiral cable breaks ribbon traces, triggering flashing airbag lights and dead cruise, horn, or volume buttons.',
    ['Symptoms often appear only at certain wheel lock angles before failing permanently around 80k-130k miles.', 'Always disconnect the 12V negative post for 10 minutes before unbolting the driver airbag module safely.'],
    ['Confirm intermittent steering buttons or SRS B1049 codes before swapping the spiral cable.']),

  card('exp_cabin_air_filter_access', 'Replacing the Leaf Cabin Air Filter Behind Glovebox', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'nissan_ze1_fsm'],
    ['cabin filter', 'airflow', 'hvac smell', 'musty', 'defrost'],
    'Clogged cabin filters choke blower airflow, hurt defroster clearing in rain, and overwork PTC/heat-pump coils drawing extra watts.',
    ['Access requires squeezing a tight lower-left passenger kick-panel slot and sliding compressed pleated media upward.', 'Annual replacement every 12 months (~15 USD part) prevents damp leaf mold odors in climate vents.'],
    ['Swap the cabin filter yearly and check arrow airflow direction toward the rear.']),

  card('exp_ze0_rear_trunk_obc', '2011-2012 ZE0 Rear Cargo Charger (OBC) Cooling & Noise', 'generations', ['ze0_24'], ['nissan_ze0_fsm'],
    ['ze0 charger', 'trunk hump', '3.3kw', 'obc coolant', 'ze0'],
    '2011-2012 ZE0 Leafs mount the 3.3 kW onboard charger inside a metal cargo hump behind the rear seatbacks instead of underhood.',
    ['High-pitched whine (~10 kHz) and coolant pump hum from the rear trunk during L2 charging is completely normal on ZE0.', 'Unlike underhood 2013+ PDMs, the rear ZE0 unit loses ~18% total flat trunk floor space but stays protected in front collisions.'],
    ['Verify underhood blue coolant reservoir stays above MIN when troubleshooting ZE0 L2 charging.']),

  card('exp_chademo_isolation_check', 'CHAdeMO Pre-Charge 500V Isolation Test Handshake', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['sae_j1772_chademo'],
    ['chademo handshake', 'isolation test', 'stopped', 'evse fail', 'latched'],
    'Every CHAdeMO session pulses 450-500 V onto the unplugged car leads for ~3 seconds to verify zero ground leakage before closing contactors.',
    ['Dirty, loose, or worn station trigger latches break pin proximity micro-switches and abort handshake at ~10 seconds.', 'Upward pressure on heavy CHAdeMO cable weight until locking solenoid clicks cures ~70% of public station start aborts.'],
    ['Hold the CHAdeMO handle slightly lifted until contactor clunk and kW ramp begins.']),

  card('exp_evse_thermal_nema_1450', 'Preventing Melted NEMA 14-50 Outlets on 32A EVSEs', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['sae_j1772_chademo', 'leaf_owner_field_logs'],
    ['nema 14-50', 'outlet melt', '240v', 'torque', 'continuous load'],
    'Continuous 27.5-32 A Leaf charging for 6+ hours melts cheap $10 builder-grade NEMA 14-50 sockets through loose brass blade spring fatigue.',
    ['NEC 80% continuous rule mandates a 40 A or 50 A breaker and industrial-grade Bryant/Hubbell 9450FR receptacles.', 'Torque terminal screws to ~75 in-lbs using #6 or #8 copper wire—never backstab or reuse worn dryer plugs.'],
    ['Upgrade garage 240 V sockets to Hubbell/Bryant industrial receptacles or hardwire directly.']),

  card('exp_pothole_abs_regen_cutout', 'Temporary Regen Cutout Over Potholes & Wet Railroad Tracks', 'physics', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'nissan_ze1_fsm'],
    ['regen cutout', 'pothole', 'lurch', 'slip', 'abs', 'brake'],
    'Hitting a bump during regenerative braking triggers instant front wheel slip, prompting ABS to drop electric regen and restore hydraulic feel.',
    ['The brief 0.3-second sensation feels like sudden forward surge, though real brakes immediately stop the car cleanly.', 'Nissan tuned this safety cut to keep front tires from locking on wet steel grates or gravel patches.'],
    ['Keep steady pedal pressure over potholes; avoid startled throttle release on icy bridges.']),

  card('exp_sl_spoiler_solar_truth', 'Truth About the SL Rear Spoiler Solar Panel Output', 'generations', ['ze0_24', 'aze0_24', 'aze0_30'], ['nissan_ze0_fsm', 'nissan_aze0_fsm'],
    ['solar panel', 'spoiler', 'trickle', 'sl trim', 'watts'],
    'The small photovoltaic panel atop 2011-2017 SL spoilers produces ~5 W peak and trickle-charges ONLY the 12V lead-acid battery.',
    ['It adds zero miles to the main high-voltage traction pack and outputs <0.4 A only under direct midday sunshine.', 'Still, it offsets ~20 mA parked standby drain nicely for outdoor sunny airport parking lots.'],
    ['Never pay extra on used listings expecting solar spoiler range gains—it only nudges 12V.']),

  card('exp_undertray_belly_pan_clip', 'Missing Plastic Belly-Pan Shield & Inverter Water Splash', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'leaf_owner_field_logs'],
    ['belly pan', 'splash shield', 'undertray', 'puddle', 'plastic'],
    'Torn or missing front plastic splash shields lift highway drag by ~3-5% and splash puddle spray straight onto lower HV orange connectors.',
    ['Deep puddle splashes without an intact undertray frequently trigger transient P0AA6 isolation or P0A90 inverter warnings.', 'Secure loose push-pins cleanly with nylon zip ties or replace damaged belly trays under ~$90 aftermarket.'],
    ['Inspect front plastic undertray fasteners after every snowbank scrape or curb bump.']),

  card('exp_c_rate_chemistry_basics', 'Understanding Battery C-Rate Stress Across Pack Capacities', 'physics', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['electrochem_ic_lit'],
    ['c-rate', 'charge rate', 'current', 'stress', 'internal resistance'],
    'C-rate equals power divided by pack kWh: a 46 kW CHAdeMO session stresses a small 24 kWh pack at ~2.0C vs only ~0.75C on 62 kWh.',
    ['Twice the C-rate generates 4x resistive I2R heat inside cell foil tabs and spikes lithium plating risk when cold.', 'This explains why 62 kWh Plus packs handle highway fast-charging far cooler than tiny 24 kWh packs.'],
    ['Lower C-rate (longer L2 or cooler stops) markedly slows internal ohmic resistance growth.']),

  card('exp_sei_layer_aging_physics', 'Solid Electrolyte Interphase (SEI) Growth & Capacity Fade', 'degradation', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['electrochem_ic_lit'],
    ['sei layer', 'chemistry', 'fade', 'why degrade', 'calendar aging'],
    'Normal Leaf battery fade happens as electrolyte gradually forms a thicker SEI crust on graphite anodes, permanently trapping active lithium ions.',
    ['Reaction rate doubles roughly every 10 C (Arrhenius law) and climbs steeply when resting near 100% full voltage (4.18 V).', 'Cool shade parking at 40-75% SOC minimizes SEI thickening far better than babying accelerator pedals.'],
    ['Store your Leaf cool and near 50-75% SOC rather than hot at 100% full charge.']),

  card('exp_butler_volmer_cold_sag', 'Why Freezing Cells Recover Range When Warmed Back Up', 'physics', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['electrochem_ic_lit'],
    ['cold recovery', 'temporary loss', 'electrolyte viscosity', 'voltage rebound'],
    'Cold weather slows lithium-ion diffusion through viscous liquid electrolyte, causing temporary voltage sag without destroying real capacity.',
    ['A 40 kWh pack parked at 15 F reads ~15% less temporary kWh, yet rebounds completely once warmed back above 60 F.', 'Only high-power DC fast charging at subzero temps causes permanent metallic lithium plating on cold anodes.'],
    ['Expect spring warmup to restore cold winter temporary range dip automatically.']),

  card('exp_pack_weights_and_cg', 'Leaf Curb Weights (3,350-3,900 lbs) & Low Center of Gravity', 'generations', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'nissan_ze1_fsm'],
    ['weight', 'curb weight', 'battery weight', 'lbs', 'kg', 'center of gravity'],
    'The underfloor HV pack anchors ~648 lbs (24 kWh) to ~970 lbs (62 kWh) below axle height, giving Leafs nimble flat cornering.',
    ['Total curb weights run ~3,350 lbs (24 kWh ZE0), ~3,480 lbs (40 kWh ZE1), and ~3,870 lbs (62 kWh Plus).', 'Despite added Plus weight, higher torque (214 hp vs 107/147 hp) cuts 0-60 mph down to ~6.5 seconds.'],
    ['Use heavy-load XL-rated tires (91H/95H) on 62 kWh Plus trims to match extra curb mass.']),

  card('exp_passive_cooling_mod_truth', 'Why Aftermarket Cabin-Vent Battery Cooling Mods Fail Physics', 'degradation', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'leaf_owner_field_logs'],
    ['cooling mod', 'fan mod', 'thermal mod', 'waterproof pack', 'rapidgate fix'],
    'Leaf HV packs sit sealed in bolted IP67 steel pans—blowing cabin AC onto outer painted sheetmetal transfers negligible internal cell heat.',
    ['Only ~2-3 kW of thermal rejection reaches outside air across flat pack bottoms, overwhelmed by ~15-30 kW highway + CHAdeMO heating.', 'Breaking pack perimeter seals invites moisture corrosion far worse than #Rapidgate speed limits.'],
    ['Keep OEM IP67 battery seals intact; use overnight shade and slower legs to cool cells.']),

  card('exp_smart_wallbox_80_stop', 'Scheduling Wallbox Timers to Stop Near 80% on 2018+ ZE1', 'charging', ['ze1_40', 'ze1_62'], ['nissan_ze1_fsm', 'leaf_owner_field_logs'],
    ['80% timer', 'stop at 80', 'ze1 80', 'smart charger', 'end timer'],
    'Nissan removed the onboard 80% charge cap on 2014-2025 Leafs, making external EVSE kWh limits or End-Timer math the cleanest daily workaround.',
    ['On 6.6 kW L2 (~16% SOC/hr on 40 kWh, ~10%/hr on 62 kWh), setting an End Timer 1-2 hours past departure yields ~75-85% stops.', 'Wi-Fi wallboxes (Emporia, ChargePoint, OpenEVSE) automate exact kWh cutoffs or scheduled morning finish cleanly.'],
    ['Use wallbox kWh budgets or a delayed off-peak End Timer instead of sitting overnight at 100%.']),

  card('exp_wiper_linkage_and_cowl_water', 'Clogged Windshield Cowl Drains & Strut-Top Rust Prevention', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leaf_owner_field_logs'],
    ['strut bolt', 'rust', 'cowl drain', 'water', 'wiper', 'cap'],
    'Leaf front shock-tower strut nuts sit uncovered in rainy cowl recesses where pooled leaves hold standing water and seize threads rusty.',
    ['Pop-on $3 rubber/plastic dome caps or silicone-greased drain covers keep strut top threads dry for years.', 'Clear fallen leaves out of both left/right cowl vents every autumn so rainwater never backs into cabin blowers.'],
    ['Fit protective rubber caps on both front strut top nuts and clear cowl leaf grates.']),

  card('exp_headlight_h13_led_upgrades', 'Halogen vs LED Headlights (H13 / H11) & Voltage Sensitivity', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'nissan_ze1_fsm'],
    ['headlight', 'h13', 'h11', 'led', 'dim lights', 'bulb'],
    'Base S/SV Leafs ship with 55 W halogen bulbs (~110 W total vs ~35 W on factory LED trims), pulling only ~0.1 kWh/hr extra.',
    ['ZE0/AZE0 S trims use dual-filament H13 bulbs; ZE1 halogens use H11 low beams and H9 highs.', 'Switching halogens saves minimal range (<0.5 mi/hr), so choose DOT-pattern bulbs purely for clearer night beam cutoffs.'],
    ['Avoid cheap unshielded drop-in LEDs that scatter glare; clean oxidized lenses first.']),

  card('exp_independent_pack_swap_economics', '40 / 62 kWh Independent Battery Upgrade Economics vs Sale', 'swaps', ['ze0_24', 'aze0_24', 'aze0_30'], ['leaf_owner_field_logs'],
    ['worth swapping', 'upgrade cost', '40kwh swap', 'salvage pack', 'economics'],
    'Replacing a degraded 24 kWh pack with a salvaged 40 kWh pack costs ~$6,500-$8,800 installed with CAN bridge, tripling usable range.',
    ['Selling the old 24 kWh pack modules to solar/off-grid DIY buyers often recoups $1,200-$2,000 of total outlay.', 'Verify clean rust-free rocker panels and strong suspension first so the chassis outlasts the upgraded cells.'],
    ['Compare swap quote (~$7.5k net) against buying a 2019+ 40 kWh SV before wrenching.']),

  card('exp_calendar_vs_mileage_aging', 'Why 70% of Leaf Pack Fade Comes From Age + Heat, Not Miles', 'degradation', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['geotab_2026_ev', 'recurrent_leaf_guide'],
    ['calendar age', 'high miles', 'low miles', 'climate', 'hot city'],
    'Fleet telemetry shows calendar years in hot climates explain ~70% of Nissan Leaf SOH loss while odometer miles drive only ~30%.',
    ['A garage-kept 95,000-mile Seattle Leaf regularly shows ~10-15% higher SOH than a 22,000-mile Phoenix car of identical year.', 'Never assume a low-odometer sunny-state Leaf has a fresh battery without inspecting CAN SOH and Hx directly.'],
    ['Prioritize cool climate history and SOH% telemetry over low odometer numbers.']),

  card('exp_ev_drivetrain_efficiency_90', '90% Wall-to-Wheel Motor Efficiency vs 22% Gas Engine Heat', 'physics', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['electrochem_ic_lit'],
    ['efficiency', 'mpg', 'mpge', 'heat waste', '90%', 'why no heat'],
    'Electric traction motors convert ~88-92% of battery energy into wheel force, leaving tiny ~300-500 W waste heat—unlike gas engines.',
    ['That extreme efficiency equals ~105-120 MPGe (33.7 kWh = 1 gallon energy), yet means winter cabin heat must come directly from the pack.', 'That is why a Leaf loses ~25-35% winter range heating passengers while gas cars just tap free exhaust warmth.'],
    ['Remember cold range loss reflects electric efficiency doing real cabin work, not battery damage.']),

  card('exp_warranty_buyback_waitlists', 'Navigating Nissan 8-Year Battery Warranty Claims & Backorders', 'buyer', ['aze0_30', 'ze1_40', 'ze1_62'], ['recurrent_leaf_guide', 'leaf_owner_field_logs'],
    ['warranty claim', 'buyback', 'dealer', '9 bars', 'backorder', '40kwh upgrade'],
    'Dropping below 9 of 12 capacity bars inside 8 years / 100,000 miles qualifies 30/40/62 kWh packs for free dealer battery replacement.',
    ['Shortages of legacy 30 kWh cells mean Nissan frequently installs brand-new 40 kWh warranty packs or offers cash buybacks.', 'Confirm 12-month EV service software updates (especially P3227/LBC patch) were logged cleanly so claims sail through.'],
    ['Photograph 8-bar dash display + odometer immediately and schedule an EV-certified Nissan dealer.']),

  card('exp_120v_trickle_cold_preheat', 'Why 120V L1 Trickle Charging Struggles in Subzero Garages', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_aze0_fsm', 'leaf_owner_field_logs'],
    ['120v', 'trickle', 'l1 cold', 'pack heater', 'winter charge'],
    'A standard 120 V / 12 A cord delivers ~1.4 kW (only ~1.1 kW net into cells), leaving barely enough margin in deep winter freeze.',
    ['If the automatic battery warmer kicks on (~300-500 W) below -4 F, L1 slows down to ~2 miles gained per hour.', 'Pre-heating the cabin while plugged into 120 V also pulls ~1-3 kW from the pack because 120 V lacks output capacity.'],
    ['Install 240 V L2 if freezing outdoors regularly, or plug in warm right after driving.']),

  card('exp_regen_disabled_at_100_soc', 'Zero Regen Braking Notice Right After Unplugging at 100% SOC', 'physics', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'nissan_ze1_fsm'],
    ['no regen', '100% full', 'downhill', 'friction brakes', 'top of hill'],
    'At 97-100% SOC or subfreezing pack temps, the LBC locks out regenerative braking bubbles so cells cannot overcharge past 4.20 V.',
    ['Living atop a steep hill and charging to 100% forces hydraulic pads to absorb all descent energy, wasting free gravity.', 'Charge only to ~85-90% before hilltop starts so regen catches ~1-2 kWh cleanly on the ride down.'],
    ['Leave 5-10% headroom in the pack whenever starting mornings with a long downhill grade.']),

  card('exp_leafspy_hx_meaning', 'Decoding Pack Hx % Conductance Health vs SOH % Capacity', 'diagnostics', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can'],
    ['hx', 'conductance', 'internal resistance', 'hx vs soh', 'healthy hx'],
    'SOH measures amp-hour capacity stored, whereas Hx tracks low internal resistance—predicting highway voltage sag, power, and rapidgate sensitivity.',
    ['Healthy new Leafs start around ~95-102% Hx; falling below 55% Hx triggers visible uphill turtle risk and slower DC charging.', 'On 30/40 kWh packs, Hx dropping faster than SOH often reveals early weak pouch groups before bars disappear.'],
    ['Read Hx alongside SOH when inspecting used packs; beware SOH 85% paired with Hx <50%.']),

  card('exp_two_tone_paint_and_keyless', 'Smart Key Antennas, Handle Button Locks & Walk-Away Safety', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['nissan_ze0_fsm', 'nissan_ze1_fsm'],
    ['door button', 'keyless', 'beep', 'lock', 'cr2025', 'cr2032'],
    'Pressing the black rubber square on front door handles locks/unlocks via low-frequency proximity antennas without touching the fob.',
    ['Leafs never auto-lock on walk-away; double-chirp warnings alert if the fob stays inside the trunk or motor remains ON.', 'Weak CR2025/CR2032 fob batteries cause slow dash key-detect delays—swap fresh name-brand coin cells every 18-24 months.'],
    ['Keep spare CR2032/CR2025 fob coin cells handy and confirm chime/mirror lock visually.']),

  card('exp_charge_port_door_freeze', 'Preventing Charge Port Door Icing & Solenoid Jamming in Sleet', 'charging', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leaf_owner_field_logs'],
    ['frozen door', 'charge flap', 'ice', 'stuck latch', 'seal'],
    'Forward nose positioning exposes the hinged Leaf charge flap directly to freezing sleet, welding rubber lip seals or latch pins solid.',
    ['Smearing a thin coat of silicone dielectric grease along the perimeter gasket prevents ice bonding overnight.', 'If frozen shut, press gently around the outer seam—never pry with metal screwdrivers—or pour lukewarm water carefully.'],
    ['Disable auto plug-lock in snowstorms and wipe dielectric silicone onto charge door seals.']),

  card('exp_abrp_live_calibration', 'Calibrating A Better Routeplanner (ABRP) With Live OBD Data', 'can_hw', ['ze0_24', 'aze0_24', 'aze0_30', 'ze1_40', 'ze1_62'], ['leafspy_pro_can', 'leaf_owner_field_logs'],
    ['abrp', 'route planner', 'reference consumption', 'live telemetry', 'soh calibration'],
    'Feeding real LeafPulse CAN SOC%, SOH%, pack temp, and GPS speed into ABRP trims highway arrival prediction error under ~2%.',
    ['Default ABRP profiles assume factory 100% SOH; degraded 75% SOH cars must sync live capacity or set manual reference degradation.', 'Verify ABRP shows green Live Connected status before trusting tight winter mountain charger hops.'],
    ['Link your ABRP token cleanly inside LeafPulse Settings so degradation auto-updates live.'])
];

fs.writeFileSync(outPath, JSON.stringify(RAW_CARDS, null, 2));
console.log(`Wrote ${RAW_CARDS.length} curated Knowledge Vault flashcards -> ${outPath}`);
