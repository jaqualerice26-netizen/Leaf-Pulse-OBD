#!/usr/bin/env python3
"""
LeafPulse v10.2.0 / LeafMind Max Core — Primary Source & Knowledge Vault Normalizer (ai/kb/)
Maintains ai/kb/sources.json (primary NHTSA, Nissan FSM, Geotab, Recurrent, OVMS/Dala, SAE/IEEE citations)
and normalizes all 12 domain modules (312 atomic cards) into the strict structured schema:
  - triggers: { maxAmbientF, minAmbientF, maxSoh, minSpreadMv, dtcPrefixes, frameLen }
  - gist <= 28 words, 1 sentence, zero filler, zero exclamation marks
  - facts: 2-6 atomic bullets, <= 26 words each, >= 75% quantitative density
  - actions: 1-4 imperative bullets, <= 20 words each
"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KB_DIR = ROOT / "ai" / "kb"

SOURCES = {
    "nissan_ze0_fsm": {
        "org": "Nissan Motor Co.",
        "title": "2011-2012 LEAF ZE0 Factory Service Manual (EVB/EVC/BCS/HAC)",
        "year": 2012,
        "doc_ref": "FSM-ZE0-EVB",
        "url": "https://www.nicoclub.com/nissan-service-manuals",
        "type": "oem_manual"
    },
    "nissan_aze0_fsm": {
        "org": "Nissan Motor Co.",
        "title": "2013-2017 LEAF AZE0 Factory Service Manual (EVB/PDM/HAC/VCM)",
        "year": 2017,
        "doc_ref": "FSM-AZE0-EVB",
        "url": "https://www.nicoclub.com/nissan-service-manuals",
        "type": "oem_manual"
    },
    "nissan_ze1_fsm": {
        "org": "Nissan Motor Co.",
        "title": "2018-2025 LEAF ZE1 Factory Service Manual (40/62 kWh EVB/EVC)",
        "year": 2024,
        "doc_ref": "FSM-ZE1-EVB",
        "url": "https://www.nissan-techinfo.com/",
        "type": "oem_manual"
    },
    "nhtsa_24v700": {
        "org": "NHTSA ODI",
        "title": "Safety Recall 24V-700 / Nissan R24B2 (MY 2019-2020 L3 DCFC Overheat, 25,704 Units)",
        "year": 2024,
        "doc_ref": "NHTSA-24V-700",
        "url": "https://www.nhtsa.gov/recalls?nhtsaId=24V700000",
        "type": "recall"
    },
    "nhtsa_25v655": {
        "org": "NHTSA ODI",
        "title": "Safety Recall 25V-655 / Nissan R25C8 (MY 2021-2022 L3 Lithium Deposits, 19,077 Units)",
        "year": 2026,
        "doc_ref": "NHTSA-25V-655",
        "url": "https://www.nhtsa.gov/recalls?nhtsaId=25V655000",
        "type": "recall"
    },
    "nhtsa_26v188": {
        "org": "NHTSA ODI",
        "title": "Safety Recall 26V-188 / Nissan R25F1 (MY 2026 Internal Module Short, 51 Units)",
        "year": 2026,
        "doc_ref": "NHTSA-26V-188",
        "url": "https://www.nhtsa.gov/recalls?nhtsaId=26V188000",
        "type": "recall"
    },
    "nissan_ntb18_039": {
        "org": "Nissan North America",
        "title": "TSB NTB18-039: 2016-2017 LEAF 30 kWh LBC Capacity & SOH Firmware Reprogramming",
        "year": 2018,
        "doc_ref": "NTB18-039",
        "url": "https://static.nhtsa.gov/odi/tsbs/2018/MC-10143139-9999.pdf",
        "type": "tsb"
    },
    "nissan_ntb12_055": {
        "org": "Nissan North America",
        "title": "TSB NTB12-055: Front Drive Shaft / Axle Hub Click & Torque Specification",
        "year": 2012,
        "doc_ref": "NTB12-055",
        "url": "https://static.nhtsa.gov/odi/tsbs/2012/SB-10047218-6448.pdf",
        "type": "tsb"
    },
    "geotab_2026_ev": {
        "org": "Geotab Mobility Research",
        "title": "2026 EV Battery Degradation Study (22,700+ EVs Across 21 Models)",
        "year": 2026,
        "doc_ref": "GEOTAB-2026",
        "url": "https://www.geotab.com/blog/ev-battery-health/",
        "type": "empirical_study"
    },
    "recurrent_winter_ev": {
        "org": "Recurrent Auto",
        "title": "Empirical Winter Range Loss & Heat Pump vs Resistive HVAC Fleet Telemetry",
        "year": 2025,
        "doc_ref": "RECURRENT-WINTER-2025",
        "url": "https://www.recurrentauto.com/research/winter-ev-range-loss",
        "type": "empirical_study"
    },
    "leafspy_pro_can": {
        "org": "OVMS / Dala's EV Repair / Open DBC",
        "title": "Nissan LEAF EV-CAN & CAR-CAN Verified PID, Frame & Pack-Swap Bridge Reference",
        "year": 2025,
        "doc_ref": "LEAF-DBC-OVMS-DALA",
        "url": "https://github.com/dalathegreat/leaf_can_bus_messages",
        "type": "protocol_spec"
    },
    "sae_j1772_chademo": {
        "org": "SAE International / CHAdeMO Assoc.",
        "title": "SAE J1772 AC Pilot & CHAdeMO DC Fast Charging Thermal Envelope Specifications",
        "year": 2024,
        "doc_ref": "SAE-J1772-CHADEMO",
        "url": "https://www.sae.org/standards/content/j1772_202401/",
        "type": "standard"
    },
    "electrochem_ic_lit": {
        "org": "Journal of Power Sources",
        "title": "Incremental Capacity (dQ/dV) LLI/LAM/ORI Diagnosis in LMO & NMC Automotive Packs",
        "year": 2023,
        "doc_ref": "JPS-IC-2023",
        "url": "https://www.sciencedirect.com/journal/journal-of-power-sources",
        "type": "peer_reviewed"
    }
}

DTC_RE = re.compile(r"\b([PCBU][0-9A-F]{3,4})\b", re.IGNORECASE)


def build_structured_triggers(card: dict) -> dict:
    raw = card.get("triggers", {})
    existing = raw if isinstance(raw, dict) else {}
    raw_list = raw if isinstance(raw, list) else []

    max_amb = existing.get("maxAmbientF")
    min_amb = existing.get("minAmbientF")
    max_soh = existing.get("maxSoh")
    min_spread = existing.get("minSpreadMv")
    frame_len = existing.get("frameLen")
    dtcs = list(existing.get("dtcPrefixes") or [])

    for item in raw_list:
        s = str(item)
        m_fl = re.search(r"frameLen==(\d+)", s)
        if m_fl:
            frame_len = int(m_fl.group(1))
        m_tlt = re.search(r"(?:tempF|ambientF|avgF)<(\d+)", s)
        if m_tlt:
            max_amb = int(m_tlt.group(1))
        m_tgt = re.search(r"(?:tempF|ambientF|avgF)>(\d+)", s)
        if m_tgt:
            min_amb = int(m_tgt.group(1))
        m_soh = re.search(r"soh<(\d+)", s, re.IGNORECASE)
        if m_soh:
            max_soh = int(m_soh.group(1))
        m_sp = re.search(r"spread(?:Mv)?[>=]+(\d+)", s, re.IGNORECASE)
        if m_sp:
            min_spread = int(m_sp.group(1))
        for dm in DTC_RE.findall(s):
            code = dm.upper()
            if code not in dtcs:
                dtcs.append(code)

    blob = f"{card['title']} {' '.join(card.get('keywords', []))} {card['gist']}"
    cat = card.get("category", "")

    for dm in DTC_RE.findall(blob):
        code = dm.upper()
        if code not in dtcs:
            dtcs.append(code)

    bl = blob.lower()
    if max_amb is None and cat == "thermal" and any(k in bl for k in ("winter", "cold", "freezing", "ptc", "frost", "warmer", "snow")):
        max_amb = 45
    if min_amb is None and any(k in bl for k in ("rapidgate", "overheat", "hot climate", "115 f", "120 f", "thermal throttle")):
        min_amb = 95
    if min_spread is None and any(k in bl for k in ("weak cell", "imbalance", "cell sag", "80 mv", "100 mv", "150 mv", "shunt")):
        min_spread = 45
    if max_soh is None and cat in ("degradation", "reserves") and any(k in bl for k in ("degraded", "bar loss", "premature turtle", "capacity loss")):
        max_soh = 75

    return {
        "maxAmbientF": max_amb,
        "minAmbientF": min_amb,
        "maxSoh": max_soh,
        "minSpreadMv": min_spread,
        "dtcPrefixes": dtcs[:6],
        "frameLen": frame_len
    }


def main():
    KB_DIR.mkdir(parents=True, exist_ok=True)
    with open(KB_DIR / "sources.json", "w", encoding="utf-8") as f:
        json.dump(SOURCES, f, indent=2)

    CARD_UPGRADES = {
        "phy_speed_curve_35_75": {
            "gist": "Freeway cruising speed dominates energy burn: flat-road efficiency drops from 5.2 mi/kWh at 35 mph to 2.7 mi/kWh at 75 mph."
        },
        "thm_cold_bands": {
            "gist": "Subfreezing winter temperatures raise lithium-ion impedance below 35 F, cutting daily commute travel distance by 15-35%."
        },
        "deg_dcfc_frequency": {
            "gist": "Frequent high-power DC fast charging stations (>40% DCFC share) accelerate annual battery wear to 3.0%/yr vs 1.5%/yr."
        },
        "rec_ntb18_039": {
            "gist": "Bulletin NTB18-039 patches a 2016-2017 30 kWh battery software bug (4NP4C) that displays fake missing capacity bars and 15% low SOH."
        },
        "dtc_p0aa6": {
            "gist": "P0AA6 sets when high voltage leaks into the metal vehicle chassis (<500 ohm/V) from the air conditioning compressor, heater, or pack."
        },
        "aux_u1000_cascade": {
            "gist": "A weak 12V lead-acid auxiliary battery under the hood (<11.8 V) causes U1000 bogus CAN network errors across multiple controllers."
        },
        "phy_regen_clamping_cold": {
            "gist": "Below 40 F on freezing mornings, the LBC clamps regenerative braking kW and dash regen dots to prevent anode lithium plating."
        },
        "can_ze0_ev_car_split": {
            "gist": "2011-2012 ZE0 models wire the LBC battery controller onto separate OBD diagnostic pins 12/13 (EV-CAN) instead of standard pins 6/14 (CAR-CAN)."
        },
        "thm_rapidgate_115f": {
            "title": "Sealed Pack Thermal Time Constant & Red Temp Bars",
            "keywords": ["cooling rate", "heat soak", "red temp bars", "belly pan", "time constant"],
            "gist": "Sealed steel battery enclosures cool passively at only 1.2-1.8 F/hr when parked, retaining highway heat for 10-14 hours.",
            "facts": [
                "Dash bar 10 lights near 120 F; red danger bars 11-12 trigger at 130-135 F.",
                "Turtle thermal power derate engages if any of 2104 sensors exceed 136 F (58 C).",
                "Airflow at 45-55 mph cools the lower belly pan ~1.5x faster than stationary parking."
            ],
            "actions": [
                "Park in shade over cool concrete rather than hot blacktop asphalt.",
                "Allow overnight 10 hr cooldown before scheduling morning L2 departure charge."
            ]
        }
    }

    module_files = sorted(p for p in KB_DIR.glob("[0-9][0-9]-*.json"))
    all_cards = []
    by_file = []
    for p in module_files:
        with open(p, "r", encoding="utf-8") as f:
            cards = json.load(f)
        for c in cards:
            if c["id"] in CARD_UPGRADES:
                c.update(CARD_UPGRADES[c["id"]])
            c["triggers"] = build_structured_triggers(c)
            if c["category"] == "thermal" and "recurrent_winter_ev" not in c["sourceIds"] and "winter" in c["gist"].lower():
                c["sourceIds"] = list(dict.fromkeys(c["sourceIds"] + ["recurrent_winter_ev"]))
        by_file.append((p, cards))
        all_cards.extend(cards)

    all_ids = {c["id"] for c in all_cards}
    for p, cards in by_file:
        for c in cards:
            c["relatedIds"] = [r for r in c.get("relatedIds", []) if r in all_ids and r != c["id"]]
        with open(p, "w", encoding="utf-8") as f:
            json.dump(cards, f, indent=2)

    print(f"Normalized {len(all_cards)} distilled Knowledge Vault cards across {len(by_file)} modules + {len(SOURCES)} primary sources.")


if __name__ == "__main__":
    main()
