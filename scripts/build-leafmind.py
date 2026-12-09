#!/usr/bin/env python3
"""
LeafPulse v10.2.0 / LeafMind Max Core — 32M 512-Dim Neural Compiler & Hard Fluff/Dedup Linter
- Pulls minishlab/potion-retrieval-32M (pinned SHA 6fc8051fab2a1e0ee76689cf08c853792ac285e7, 512-dim)
- Symmetric per-row int8 quantization (preserves baked-in IDF/PCA token magnitudes)
- Shards embeddings into 4 git-safe files: emb_00.int8.bin .. emb_03.int8.bin (~7.7 MB each, <= 10 MB)
- Enforces Zero-Fluff, Compression Caps, >=75% Quantitative Density, Provenance & <0.88 Cosine Dedup Gate
- Pre-embeds all KB cards (kb-vectors.int8.bin) and 160 intent/symptom prototypes (intent-prototypes.int8.bin)
"""

import hashlib
import json
import math
import re
import sys
from pathlib import Path

import numpy as np
from huggingface_hub import HfApi, hf_hub_download
from safetensors import safe_open

ROOT = Path(__file__).resolve().parent.parent
KB_DIR = ROOT / "ai" / "kb"
MODELS_DIR = ROOT / "ai" / "models"

PRIMARY_REPO = "minishlab/potion-retrieval-32M"
PINNED_SHA = "6fc8051fab2a1e0ee76689cf08c853792ac285e7"
FALLBACK_REPO = "minishlab/potion-base-8M"
NUM_SHARDS = 4

BANNED_FLUFF_RE = re.compile(
    r"\b(it is important to note|generally speaking|in conclusion|remember that|many owners find|many owners|as you can see|overall,|simply put|keep in mind|please note)\b",
    re.IGNORECASE,
)

QUANT_RE = re.compile(
    r"(\d|0x[0-9a-fA-F]+|\b[PCBU][0-9A-F]{4}\b|\b2[12][0-9A-F]{2}\b|\b\d{2}V-\d{3}\b|\bNTB\d{2}-\d{3}\b|\bkWh\b|\bmV\b|\bAh\b|\bSOH\b|\bHx\b|\bPSI\b|\bkm/h\b|\bmph\b|\bWh/mi\b)"
)

BERT_PRE_RE = re.compile(r"[a-z0-9]+")

# 160 Domain Intent & Symptom Prototypes across 14 canonical intent families
INTENT_FAMILY_SEEDS = {
    "range_trip": [
        "can i make it to my destination arrival soc range miles",
        "highway range at 65 mph vs 55 mph aerodynamic drag speed penalty",
        "freeway speed battery drain fast driving miles per kwh",
        "climbing steep hill mountain grade elevation gain kwh per 1000 ft",
        "downhill regeneration energy recovery mountain descent",
        "headwind rain wet road rolling resistance range loss",
        "how far can i drive on remaining battery charge",
        "commute round trip distance home work arrival buffer",
        "guess o meter gom inflated false miles after downhill",
        "eco mode vs b mode vs drive mode efficiency difference",
        "optimal cruising speed to stretch remaining battery miles",
        "true usable drivable range before low battery warning",
    ],
    "hypothetical_spec": [
        "how many miles can you expect from a 2012 nissan leaf with 37% soh",
        "expected range of a 2015 leaf with 8 capacity bars",
        "what range does a 2016 30 kwh leaf get at 70% state of health",
        "2018 40 kwh leaf expected city and highway miles at 85% soh",
        "2019 2020 62 kwh leaf plus real world range miles",
        "how many capacity bars is 65 percent state of health",
        "usable kilowatt hours left on a 24 kwh pack with 50% health",
        "4 bar degraded 2011 leaf neighborhood commuter range",
        "10 bar 2014 lizard battery expected driving range",
        "9 bar 2017 leaf usable kwh and miles per charge",
        "compare 24 kwh vs 30 kwh vs 40 kwh vs 62 kwh usable capacity",
        "2013 leaf 7 bars city miles vs winter highway miles",
    ],
    "winter_thermal": [
        "freezing cold winter morning range drop loss",
        "ptc resistive liquid cabin heater 4 kw power draw",
        "hybrid heat pump sv sl winter efficiency below 20 degrees",
        "heated seats and heated steering wheel watts vs cabin heat",
        "preheating cabin while plugged into 240v wall charger",
        "cold soaked battery high internal resistance missing regen bubbles",
        "battery warmer blanket trigger temperature negative 17 celsius",
        "snow slush dense cold air winter wh per mile penalty",
        "reversible cold capacity shrinkage vs permanent degradation",
        "defrost windshield fogging without burning 3 kw heater",
        "how to get maximum winter range in subfreezing weather",
        "parked outside overnight in 15f freezing temperatures",
    ],
    "cell_sag_turtle": [
        "sudden soc percentage drop on highway hill climb",
        "early premature turtle mode power limited at 25% soc",
        "weak cell voltage sag under acceleration load",
        "high cell voltage spread millivolts imbalance delta mv",
        "lowest cell hitting 3.0 volts cutoff under throttle",
        "passive balancing shunt resistors 2106 top balance bleed",
        "why is cell pair sagging 120 mv during hard pull",
        "cell spread over 80 mv at rest vs under load",
        "low battery warning lbw and very low battery warning vlbw gids",
        "swollen pouch module sudden hx conductance collapse",
        "pack stops charging early before reaching 100 percent",
        "how to balance uneven cells with l2 top off soak",
    ],
    "degradation_health": [
        "common issues problems from battery pack degradation easy fixes",
        "geotab 2026 ev battery degradation rate percent per year",
        "hot climate phoenix arizona passive air cooling calendar aging",
        "lmo chemistry 2011 2012 vs lizard 2015 heat degradation",
        "frequent dcfc fast charging cycle degradation impact",
        "storing battery at 100 percent charge in summer heat",
        "hx internal conductance vs soh state of health meaning",
        "ahr amp hour capacity decline per year fleet average",
        "arrhenius temperature aging solid electrolyte interphase sei",
        "incremental capacity dq dv peak shift lithium inventory loss",
        "sudden 1.5 percent soh step drop quarterly bms recalibration",
        "how to slow down battery degradation and extend pack life",
    ],
    "bms_tamper_buyer": [
        "audit this used leaf for bms reset fraud tampering",
        "seller reset bms fake 12 capacity bars high soh low hx",
        "used nissan leaf dealership pre purchase inspection checklist",
        "soh 92 percent but hx 55 percent mismatch divergence",
        "odometer 0x5c5 miles vs unusually low charge counts",
        "vin model year mismatch with lbc 2101 frame byte length",
        "under load cell sag test 25 amps before buying used leaf",
        "is this degraded used leaf worth buying at this price",
        "generate download dealership pdf buyer inspection report",
        "how long until fake reset capacity bars drop back down",
        "spot hidden weak module on a freshly charged dealer car",
        "check qc fast charge count vs l1 l2 ac charge counter",
    ],
    "recalls_tsb": [
        "nhtsa safety recall 24v-700 r24b2 2019 2020 chademo fire risk",
        "nhtsa recall 25v-655 r25c8 2021 2022 lithium deposits level 3",
        "2026 leaf recall 26v-188 r25f1 module short park outside",
        "30 kwh bms firmware update tsb ntb18-039 false bar loss",
        "front axle hub clicking noise tsb ntb12-055 torque grease",
        "check my vin recall status and free dealer battery remedy",
        "p4a38 p5a22 recall diagnostic software replacement pack",
        "ze0 electromechanical brake booster firmware tsb cold pedal",
        "pdm onboard charger diode failure tsb b29c1",
        "8 year 100000 mile capacity warranty below 9 bars",
        "do not clear recall fault codes before dealer inspection",
        "proudfoot class action dismissal april 2026 repurchase remedy",
    ],
    "charging_l1_l2": [
        "how long to charge to 80 percent and 100 percent",
        "level 1 120v trickle charger 1.4 kw efficiency overhead",
        "level 2 240v 6.6 kw vs 3.6 kw onboard charger speed",
        "cc cv charging taper above 85 percent state of charge",
        "evse j1772 pilot signal amps duty cycle",
        "dc dc converter charging 12v battery at 14.4v vs 13.1v",
        "charge timer climate timer 80 percent longevity setting",
        "car plugged in three blue dash lights blinking sequence",
        "unloaded hall current sensor drift false charging status",
        "cost and kwh wall draw to charge from 20 to 100 percent",
        "obc onboard charger cooling pump flow during ac charging",
    ],
    "chademo_rapidgate": [
        "chademo dc fast charge slows down overheating rapidgate",
        "40 kwh leaf thermal throttling above 115 degrees pack temp",
        "second fast charge on road trip stuck at 20 kw",
        "100 kw chademo peak rate on 62 kwh leaf plus",
        "red battery temperature bars danger zone cooling time",
        "unplugging fast charger at 75 to 80 percent to avoid heat",
        "passive air cooled pack heat retention overnight highway trip",
        "chademo handshake isolation check failure station abort",
        "i2r internal heat generation during 125 amp dc fast charge",
        "maximum safe pack temperature for road trip fast charging",
        "dcfc session counter vcm 221203 high quick charge count",
    ],
    "dtc_lbc_hv": [
        "explain lbc high voltage battery fault code p3049 p3060",
        "p312f p0aa6 high voltage isolation ground leakage fault",
        "split test ac compressor vs ptc heater hv isolation short",
        "p31e7 p31e8 service plug hv interlock loop open",
        "p33e7 p33e8 cell voltage abnormal weak module fault",
        "p3102 p3176 p3177 main hv contactor weld precharge failure",
        "p3180 p3183 lbc communication hall current sensor error",
        "red ev system warning light car with exclamation point",
        "lbc 79b 7bb multi frame diagnostic trouble code subcode",
        "high voltage battery locked out will not enter ready mode",
        "moisture water intrusion hv battery case connector corrosion",
    ],
    "dtc_vcm_12v": [
        "12v auxiliary battery dead low voltage u1000 can comm cascade",
        "c1109 abs electromechanical brake booster 12v brownout",
        "replace aging 12v battery with group 51r agm",
        "b2801 b2820 b29c1 pdm onboard charger fault code",
        "p3196 p3197 charge system evse abnormal waveform",
        "p0a90 p0a94 traction motor inverter resolver fault",
        "car flashes dash lights clicks and refuses ready mode",
        "ghost fault codes caused by weak 11.7v auxiliary battery",
        "how to clear fault codes ign on two presses brake off unplugged",
        "uds 10c0 14ffffff 7f 14 78 response pending 54 erase",
        "parasitic 12v drain obd dongle left plugged in",
    ],
    "can_obd_hw": [
        "2011 2012 ze0 ev-can pins 12 13 vs car-can pins 6 14",
        "lelink2 zero power mode locks dongle on 2018 ze1 leaf",
        "obdlink cx lx mx+ vlinker mc+ stn fast flow control",
        "clone elm327 drops multi frame 2102 29 frame burst",
        "bluetooth classic spp rfcomm vs ble vs wifi tcp elm327",
        "car-can 0x11a ready bit 0x284 speed 0x5bc gids 0x54f hvac",
        "odometer 0x5c5 kilometers vs miles us ze1 unit quirk",
        "raw can console manual at command header restore 79b 7bb",
        "no lbc response timeout check ignition ready state",
        "bcm 22c001 service backup gate before write routines",
        "elm327 at caf1 iso-tp colon frame reassembly parser",
    ],
    "tpms_tires": [
        "tpms tire pressure 0x385 psi low tire warning light",
        "underinflated tires rolling resistance range penalty",
        "recommended 36 to 40 psi eco tire pressure for nissan leaf",
        "dead tpms wheel sensor battery c1708 c1711 BCM code",
        "winter temperature drop loses 1 psi per 10 degrees",
        "seasonal winter snow tires vs low rolling resistance eco tires",
        "rotate tires front torque steer wear on electric leaf",
        "tpms sensor id backup before summer winter wheel swap",
        "uneven tire pressure pulling aero and efficiency drag",
        "bcm tire pressure frame raw 0.25 psi resolution",
        "spare tire kit inflator sealant weight trunk",
        "wheel alignment toe drag wh per mile loss",
    ],
    "pack_swap_secondlife": [
        "upgrade swap 40 kwh or 62 kwh pack into older 2011 2017 leaf",
        "can bridge translator dala muxsan 24 kwh to 40 kwh swap",
        "62 kwh swap heavy rear springs spacer clearance brackets",
        "replace single bad module match internal resistance and soc",
        "pairing new lbc battery controller consult 3hv card",
        "second life off grid 48v 14s solar stationary storage modules",
        "safe 3.4v to 4.05v per cell voltage window for solar bank",
        "40 kwh warranty replacement installed in 2016 2017 30 kwh car",
        "ze0 adapter harness adaptor for newer aze0 ze1 battery case",
        "balancing replacement module voltage within 10 mv before install",
        "500v megger insulation test after opening hv battery case",
    ],
}


def build_intent_prototypes() -> list[tuple[str, str]]:
    protos = []
    for intent_id, phrases in INTENT_FAMILY_SEEDS.items():
        for p in phrases:
            protos.append((intent_id, p))
    return protos


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def load_model2vec():
    api = HfApi()
    repo_used = PRIMARY_REPO
    try:
        try:
            tok_path = hf_hub_download(PRIMARY_REPO, "tokenizer.json", revision=PINNED_SHA)
            st_path = hf_hub_download(PRIMARY_REPO, "model.safetensors", revision=PINNED_SHA)
            rev_sha = PINNED_SHA
        except Exception:
            info = api.model_info(PRIMARY_REPO)
            rev_sha = info.sha
            tok_path = hf_hub_download(PRIMARY_REPO, "tokenizer.json", revision=rev_sha)
            st_path = hf_hub_download(PRIMARY_REPO, "model.safetensors", revision=rev_sha)

        with open(tok_path, "r", encoding="utf-8") as f:
            tok_json = json.load(f)
        with safe_open(st_path, framework="numpy") as f:
            keys = list(f.keys())
            emb_key = next((k for k in keys if "embed" in k.lower() or "weight" in k.lower()), keys[0])
            emb_f32 = f.get_tensor(emb_key).astype(np.float32)
    except MemoryError:
        print(f"LOUD FALLBACK WARNING: Container OOM on {PRIMARY_REPO}; falling back to {FALLBACK_REPO}", file=sys.stderr)
        repo_used = FALLBACK_REPO
        info = api.model_info(FALLBACK_REPO)
        rev_sha = info.sha
        tok_path = hf_hub_download(FALLBACK_REPO, "tokenizer.json", revision=rev_sha)
        st_path = hf_hub_download(FALLBACK_REPO, "model.safetensors", revision=rev_sha)
        with open(tok_path, "r", encoding="utf-8") as f:
            tok_json = json.load(f)
        with safe_open(st_path, framework="numpy") as f:
            keys = list(f.keys())
            emb_key = next((k for k in keys if "embed" in k.lower() or "weight" in k.lower()), keys[0])
            emb_f32 = f.get_tensor(emb_key).astype(np.float32)

    model_cfg = tok_json.get("model", {})
    raw_vocab = model_cfg.get("vocab", {})
    if isinstance(raw_vocab, list):
        vocab = {item[0]: idx for idx, item in enumerate(raw_vocab)}
    else:
        vocab = {str(k): int(v) for k, v in raw_vocab.items()}

    if emb_f32.ndim != 2:
        raise RuntimeError(f"Unexpected embedding tensor shape: {emb_f32.shape}")

    return repo_used, rev_sha, vocab, emb_f32


def tokenize_wordpiece(text: str, vocab: dict) -> list[int]:
    tokens = BERT_PRE_RE.findall(text.lower())
    unk_id = vocab.get("[UNK]")
    ids = []
    for word in tokens:
        if word in vocab:
            ids.append(vocab[word])
            continue
        # Greedy WordPiece subword decomposition
        start = 0
        sub_ids = []
        failed = False
        while start < len(word):
            end = len(word)
            matched = None
            while end > start:
                sub = word[start:end]
                cand = sub if start == 0 else ("##" + sub)
                if cand in vocab:
                    matched = vocab[cand]
                    break
                end -= 1
            if matched is None:
                failed = True
                break
            sub_ids.append(matched)
            start = end
        if not failed and sub_ids:
            ids.extend(sub_ids)
        elif unk_id is not None:
            ids.append(unk_id)
    return ids


def encode_f32(text: str, vocab: dict, emb_f32: np.ndarray) -> np.ndarray:
    ids = [i for i in tokenize_wordpiece(text, vocab) if 0 <= i < emb_f32.shape[0]]
    if not ids:
        return np.zeros(emb_f32.shape[1], dtype=np.float32)
    vec = emb_f32[ids].mean(axis=0)
    norm = float(np.linalg.norm(vec))
    return vec / norm if norm > 1e-9 else vec


def encode_int8(text: str, vocab: dict, emb_i8: np.ndarray, scales: np.ndarray) -> np.ndarray:
    ids = [i for i in tokenize_wordpiece(text, vocab) if 0 <= i < emb_i8.shape[0]]
    if not ids:
        return np.zeros(emb_i8.shape[1], dtype=np.float32)
    rows = emb_i8[ids].astype(np.float32) * scales[ids, None]
    vec = rows.mean(axis=0)
    norm = float(np.linalg.norm(vec))
    return vec / norm if norm > 1e-9 else vec


def lint_kb(cards: list[dict], sources: dict, card_vecs: np.ndarray):
    errors = []
    seen_ids = set()
    all_ids = {c["id"] for c in cards}
    total_facts = 0
    quant_facts = 0

    for c in cards:
        cid = c["id"]
        if cid in seen_ids:
            errors.append(f"Duplicate card id: {cid}")
        seen_ids.add(cid)

        # Rule 1: Zero Fluff + No Exclamation Marks
        blob = " ".join([c["title"], c["gist"]] + c["facts"] + c["actions"])
        if "!" in blob:
            errors.append(f"[{cid}] Contains exclamation mark")
        m_fluff = BANNED_FLUFF_RE.search(blob)
        if m_fluff:
            errors.append(f"[{cid}] Banned fluff phrase: {m_fluff.group(0)!r}")

        # Rule 2: Tight Compression Caps (gist <= 28w, facts 2..6 <= 26w, actions 1..4 <= 20w)
        gist_words = c["gist"].split()
        if len(gist_words) > 28:
            errors.append(f"[{cid}] gist exceeds 28 words ({len(gist_words)})")
        if not (2 <= len(c["facts"]) <= 6):
            errors.append(f"[{cid}] facts count must be 2..6 (got {len(c['facts'])})")
        for idx, fact in enumerate(c["facts"]):
            total_facts += 1
            if QUANT_RE.search(fact):
                quant_facts += 1
            if len(fact.split()) > 26:
                errors.append(f"[{cid}] fact[{idx}] exceeds 26 words ({len(fact.split())})")
        if not (1 <= len(c["actions"]) <= 4):
            errors.append(f"[{cid}] actions count must be 1..4 (got {len(c['actions'])})")
        for idx, act in enumerate(c["actions"]):
            if len(act.split()) > 20:
                errors.append(f"[{cid}] action[{idx}] exceeds 20 words ({len(act.split())})")

        # Structured triggers check
        if not isinstance(c.get("triggers"), dict):
            errors.append(f"[{cid}] triggers must be structured object")

        # Rule 4: Provenance Integrity
        if not c.get("sourceIds"):
            errors.append(f"[{cid}] missing sourceIds")
        for sid in c.get("sourceIds", []):
            if sid not in sources:
                errors.append(f"[{cid}] unresolved sourceId: {sid}")
        for rid in c.get("relatedIds", []):
            if rid not in all_ids:
                errors.append(f"[{cid}] broken relatedId: {rid}")

    # Rule 3: Quantitative Density >= 75%
    density = quant_facts / max(1, total_facts)
    if density < 0.75:
        errors.append(f"Quantitative density {density:.3f} < 0.75 ({quant_facts}/{total_facts})")

    # Rule 5: Semantic Deduplication Gate (pairwise cosine < 0.88)
    sim = card_vecs @ card_vecs.T
    np.fill_diagonal(sim, -1.0)
    max_sim = float(np.max(sim))
    dup_pairs = np.argwhere(sim >= 0.88)
    unique_dups = [(int(i), int(j), float(sim[i, j])) for i, j in dup_pairs if i < j]
    if unique_dups:
        sample = ", ".join(f"{cards[i]['id']}~{cards[j]['id']}({s:.3f})" for i, j, s in unique_dups[:8])
        errors.append(f"Found {len(unique_dups)} duplicate pairs with cosine >= 0.88: {sample}")

    return errors, density, max_sim


def main():
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    # Clean legacy blink-8M artifacts if present
    for old_file in ("blink8m.int8.bin", "blink8m_scales.f32.bin"):
        old_p = MODELS_DIR / old_file
        if old_p.exists():
            old_p.unlink()

    with open(KB_DIR / "sources.json", "r", encoding="utf-8") as f:
        sources = json.load(f)

    cards = []
    for p in sorted(KB_DIR.glob("[0-9][0-9]-*.json")):
        with open(p, "r", encoding="utf-8") as f:
            cards.extend(json.load(f))

    print(f"Loaded {len(cards)} KB cards from {KB_DIR}")
    if len(cards) < 250:
        print(f"ERROR: Need >= 250 cards, got {len(cards)}", file=sys.stderr)
        sys.exit(1)

    print(f"Pulling {PRIMARY_REPO} (pinned {PINNED_SHA[:12]})...")
    repo_used, rev_sha, vocab, emb_f32 = load_model2vec()
    vocab_size, dim = emb_f32.shape
    print(f"Loaded {repo_used} rev={rev_sha[:12]} shape=({vocab_size}, {dim})")

    # Symmetric per-row int8 quantization (preserves Model2Vec IDF/PCA row norms)
    max_abs = np.max(np.abs(emb_f32), axis=1)
    scales = np.where(max_abs > 1e-12, max_abs / 127.0, 1.0).astype(np.float32)
    emb_i8 = np.clip(np.round(emb_f32 / scales[:, None]), -127, 127).astype(np.int8)

    # Verify >= 0.990 cosine parity vs fp32 across 50 domain sentences
    sample_queries = [f"{c['title']}: {c['gist']}" for c in cards[:50]]
    parities = []
    for q in sample_queries:
        v_f = encode_f32(q, vocab, emb_f32)
        v_q = encode_int8(q, vocab, emb_i8, scales)
        parities.append(float(np.dot(v_f, v_q)))
    min_parity = min(parities)
    avg_parity = sum(parities) / len(parities)
    print(f"Int8 vs FP32 cosine parity (50 Leaf domain sentences): avg={avg_parity:.5f}, min={min_parity:.5f}")
    if avg_parity < 0.990:
        print(f"ERROR: Cosine parity {avg_parity:.5f} < 0.990", file=sys.stderr)
        sys.exit(1)

    # Pre-embed all KB cards in 512-dim space (field-weighted so numeric dense facts don't drown semantic gist)
    card_vecs = np.zeros((len(cards), dim), dtype=np.float32)
    for idx, c in enumerate(cards):
        v_head = encode_int8(f"{c['title']} {' '.join(c['keywords'])}", vocab, emb_i8, scales)
        v_gist = encode_int8(c["gist"], vocab, emb_i8, scales)
        v_body = encode_int8(f"{' '.join(c['facts'])} {' '.join(c['actions'])}", vocab, emb_i8, scales)
        v_mix = 0.35 * v_head + 0.40 * v_gist + 0.25 * v_body
        v_norm = float(np.linalg.norm(v_mix))
        card_vecs[idx] = v_mix / v_norm if v_norm > 1e-9 else v_mix

    # Run Hard Build-Fail Linter
    errors, density, max_sim = lint_kb(cards, sources, card_vecs)
    if errors:
        print("HARD LINTER FAILED:", file=sys.stderr)
        for e in errors[:25]:
            print("  -", e, file=sys.stderr)
        sys.exit(1)
    print(
        f"Hard Linter PASSED: {len(cards)} unique cards, quant_density={density*100:.1f}%, "
        f"0 fluff, 0 dups >=0.88 (max pairwise cosine={max_sim:.4f})"
    )

    # Shard embedding matrix into 4 files (<= 10 MB each, git-safe without LFS)
    rows_per_shard = math.ceil(vocab_size / NUM_SHARDS)
    shard_meta = []
    shard_files = []
    for s_idx in range(NUM_SHARDS):
        r0 = s_idx * rows_per_shard
        r1 = min(vocab_size, (s_idx + 1) * rows_per_shard)
        fn = f"emb_{s_idx:02d}.int8.bin"
        (MODELS_DIR / fn).write_bytes(emb_i8[r0:r1].tobytes())
        shard_meta.append({"file": fn, "rowStart": r0, "rowEnd": r1, "rows": r1 - r0})
        shard_files.append(fn)

    (MODELS_DIR / "emb_scales.f32.bin").write_bytes(scales.tobytes())

    # Quantize KB vectors & 160 intent prototypes to int8 (unit-norm -> scale 1/127)
    kb_vecs_i8 = np.clip(np.round(card_vecs * 127.0), -127, 127).astype(np.int8)
    (MODELS_DIR / "kb-vectors.int8.bin").write_bytes(kb_vecs_i8.tobytes())

    protos = build_intent_prototypes()
    intent_vecs = np.zeros((len(protos), dim), dtype=np.float32)
    for idx, (_, p_txt) in enumerate(protos):
        intent_vecs[idx] = encode_int8(p_txt, vocab, emb_i8, scales)
    intent_vecs_i8 = np.clip(np.round(intent_vecs * 127.0), -127, 127).astype(np.int8)
    (MODELS_DIR / "intent-prototypes.int8.bin").write_bytes(intent_vecs_i8.tobytes())

    with open(MODELS_DIR / "vocab.json", "w", encoding="utf-8") as f:
        json.dump({"vocab": vocab}, f, separators=(",", ":"))

    with open(MODELS_DIR / "kb-bundle.json", "w", encoding="utf-8") as f:
        json.dump(
            {
                "version": "10.2.0-max",
                "sources": sources,
                "intentPrototypes": [{"intent": k, "phrase": p} for k, p in protos],
                "cards": cards,
            },
            f,
            separators=(",", ":"),
        )

    all_files = [
        "vocab.json",
        *shard_files,
        "emb_scales.f32.bin",
        "kb-vectors.int8.bin",
        "intent-prototypes.int8.bin",
        "kb-bundle.json",
    ]

    checksums = {}
    total_bytes = 0
    for fn in all_files:
        p = MODELS_DIR / fn
        sz = p.stat().st_size
        total_bytes += sz
        if sz > 12 * 1024 * 1024:
            print(f"ERROR: Single file {fn} exceeds 12 MB ({sz} bytes)", file=sys.stderr)
            sys.exit(1)
        checksums[fn] = {"bytes": sz, "sha256": sha256_file(p)}

    if total_bytes > 45 * 1024 * 1024:
        print(f"ERROR: Total ai/models/ size {total_bytes} exceeds 45 MB", file=sys.stderr)
        sys.exit(1)

    manifest = {
        "kbVersion": "10.2.0-max",
        "modelRepo": repo_used,
        "modelRevision": rev_sha,
        "vocabSize": int(vocab_size),
        "dim": int(dim),
        "numShards": NUM_SHARDS,
        "rowsPerShard": rows_per_shard,
        "shards": shard_meta,
        "cardCount": len(cards),
        "intentPrototypeCount": len(protos),
        "quantDensity": round(density, 4),
        "maxPairwiseCosine": round(max_sim, 4),
        "int8CosineParityAvg": round(avg_parity, 5),
        "int8CosineParityMin": round(min_parity, 5),
        "totalBytes": total_bytes,
        "files": checksums,
    }
    with open(MODELS_DIR / "manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print(
        f"Compiled LeafMind Max Core ({repo_used} {dim}-dim, {NUM_SHARDS} shards, "
        f"{len(protos)} intent prototypes) -> {MODELS_DIR} ({total_bytes / (1024*1024):.2f} MB total)"
    )


if __name__ == "__main__":
    main()
