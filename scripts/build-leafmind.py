#!/usr/bin/env python3
"""
LeafPulse v11.0-p1 — LeafMind Compiler & Hard Fluff/Dedup Linter
Pulls minishlab/blink-8M, quantizes to symmetric int8, enforces all 5 hard linter rules,
verifies >= 0.992 fp32-vs-int8 cosine parity, and compiles ai/models/* (<= 16 MB total).
"""

import hashlib
import json
import os
import re
import sys
from pathlib import Path

import numpy as np
from huggingface_hub import HfApi, hf_hub_download
from safetensors import safe_open

ROOT = Path(__file__).resolve().parent.parent
KB_DIR = ROOT / "ai" / "kb"
MODELS_DIR = ROOT / "ai" / "models"
REPO_ID = "minishlab/blink-8M"

BANNED_PHRASES = [
    "it is important to note",
    "generally speaking",
    "in conclusion",
    "remember that",
    "many owners",
    "keep in mind",
    "simply put",
    "please note",
    "overall,",
    "!",
]

QUANT_RE = re.compile(
    r"(\d|0x[0-9a-fA-F]+|\b[PCBU][0-9A-F]{4}\b|\b2[12][0-9A-F]{2}\b|\b\d{2}V-\d{3}\b|\bNTB\d{2}-\d{3}\b|\bkWh\b|\bmV\b|\bAh\b|\bSOH\b|\bHx\b|\bPSI\b|\bkm/h\b|\bmph\b|\bWh/mi\b)"
)

INTENT_PROTOTYPES = [
    ("range_highway", "highway range speed aero drag 65 mph 55 mph"),
    ("winter_cold", "winter cold weather freezing range loss heater ptc heat pump"),
    ("cell_sag_turtle", "weak cell voltage sag turtle mode spread mv 3.0v cutoff"),
    ("bms_tamper", "bms reset fraud tampered soh hx 12 bars used car inspection"),
    ("recalls_safety", "nhtsa recall 24v-700 25v-655 26v-188 fire risk chademo"),
    ("charging_l1_l2", "level 1 120v level 2 240v obc pdm charging efficiency taper"),
    ("chademo_rapidgate", "chademo fast charge rapidgate overheating thermal throttle"),
    ("dtc_hv_lbc", "lbc dtc p3049 p3061 p312f p0aa6 p31e7 p33e7 isolation interlock"),
    ("dtc_12v_u1000", "12v battery brownout u1000 c1109 group 51r agm dc-dc"),
    ("can_hardware", "ze0 ev-can car-can pins 12 13 lelink2 stn obdlink vlinker"),
    ("tpms_tires", "tpms 0x385 tire pressure psi c1711 rolling resistance"),
    ("pack_swap_repair", "pack swap 40 kwh 62 kwh can bridge module replacement second life"),
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def load_blink8m():
    api = HfApi()
    info = api.model_info(REPO_ID)
    rev_sha = info.sha
    tok_path = hf_hub_download(REPO_ID, "tokenizer.json", revision=rev_sha)
    st_path = hf_hub_download(REPO_ID, "model.safetensors", revision=rev_sha)

    with open(tok_path, "r", encoding="utf-8") as f:
        tok_json = json.load(f)

    # Extract vocab map from tokenizer.json
    model_cfg = tok_json.get("model", {})
    raw_vocab = model_cfg.get("vocab", {})
    if isinstance(raw_vocab, list):
        vocab = {item[0]: idx for idx, item in enumerate(raw_vocab)}
    else:
        vocab = {str(k): int(v) for k, v in raw_vocab.items()}

    with safe_open(st_path, framework="numpy") as f:
        keys = list(f.keys())
        emb_key = next((k for k in keys if "embed" in k.lower() or "weight" in k.lower()), keys[0])
        emb_f32 = f.get_tensor(emb_key).astype(np.float32)

    if emb_f32.ndim != 2:
        raise RuntimeError(f"Unexpected embedding tensor shape: {emb_f32.shape}")

    return rev_sha, vocab, emb_f32, tok_json.get("normalizer", {})


def tokenize_text(text: str, vocab: dict) -> list[int]:
    cleaned = re.sub(r"[^a-z0-9./+-]+", " ", text.lower()).strip()
    ids = []
    for word in cleaned.split():
        if word in vocab:
            ids.append(vocab[word])
            continue
        # WordPiece / subword greedy match
        for prefix in ("▁", "Ġ", ""):
            if (prefix + word) in vocab:
                ids.append(vocab[prefix + word])
                break
        else:
            # Subword fallback
            start = 0
            while start < len(word):
                end = len(word)
                matched = None
                while end > start:
                    sub = word[start:end]
                    cand = sub if start == 0 else ("##" + sub)
                    if cand in vocab:
                        matched = vocab[cand]
                        break
                    if sub in vocab:
                        matched = vocab[sub]
                        break
                    end -= 1
                if matched is not None:
                    ids.append(matched)
                    start = end
                else:
                    start += 1
    return ids


def encode_f32(text: str, vocab: dict, emb_f32: np.ndarray) -> np.ndarray:
    ids = [i for i in tokenize_text(text, vocab) if 0 <= i < emb_f32.shape[0]]
    if not ids:
        return np.zeros(emb_f32.shape[1], dtype=np.float32)
    vec = emb_f32[ids].mean(axis=0)
    norm = np.linalg.norm(vec)
    return vec / norm if norm > 1e-9 else vec


def encode_int8(text: str, vocab: dict, emb_i8: np.ndarray, scales: np.ndarray) -> np.ndarray:
    ids = [i for i in tokenize_text(text, vocab) if 0 <= i < emb_i8.shape[0]]
    if not ids:
        return np.zeros(emb_i8.shape[1], dtype=np.float32)
    rows = emb_i8[ids].astype(np.float32) * scales[ids, None]
    vec = rows.mean(axis=0)
    norm = np.linalg.norm(vec)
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

        # Rule 1: Zero Fluff
        blob = " ".join([c["title"], c["gist"]] + c["facts"] + c["actions"]).lower()
        for phrase in BANNED_PHRASES:
            if phrase in blob:
                errors.append(f"[{cid}] Banned fluff phrase: {phrase!r}")

        # Rule 2: Strict Caps
        gist_words = c["gist"].split()
        if len(gist_words) > 26:
            errors.append(f"[{cid}] gist exceeds 26 words ({len(gist_words)})")
        if not (2 <= len(c["facts"]) <= 6):
            errors.append(f"[{cid}] facts count must be 2..6 (got {len(c['facts'])})")
        for idx, fact in enumerate(c["facts"]):
            total_facts += 1
            if QUANT_RE.search(fact):
                quant_facts += 1
            if len(fact.split()) > 24:
                errors.append(f"[{cid}] fact[{idx}] exceeds 24 words ({len(fact.split())})")
        if not (1 <= len(c["actions"]) <= 4):
            errors.append(f"[{cid}] actions count must be 1..4 (got {len(c['actions'])})")
        for idx, act in enumerate(c["actions"]):
            if len(act.split()) > 18:
                errors.append(f"[{cid}] action[{idx}] exceeds 18 words ({len(act.split())})")

        # Rule 4: Provenance
        if not c.get("sourceIds"):
            errors.append(f"[{cid}] missing sourceIds")
        for sid in c.get("sourceIds", []):
            if sid not in sources:
                errors.append(f"[{cid}] unresolved sourceId: {sid}")
        for rid in c.get("relatedIds", []):
            if rid not in all_ids:
                errors.append(f"[{cid}] broken relatedId: {rid}")

    # Rule 3: Quantitative Density >= 78%
    density = (quant_facts / max(1, total_facts))
    if density < 0.78:
        errors.append(f"Quantitative density {density:.3f} < 0.78 ({quant_facts}/{total_facts})")

    # Rule 5: Semantic Deduplication (pairwise cosine < 0.88)
    sim = card_vecs @ card_vecs.T
    np.fill_diagonal(sim, -1.0)
    dup_pairs = np.argwhere(sim >= 0.88)
    unique_dups = [(int(i), int(j), float(sim[i, j])) for i, j in dup_pairs if i < j]
    if unique_dups:
        sample = ", ".join(f"{cards[i]['id']}~{cards[j]['id']}({s:.3f})" for i, j, s in unique_dups[:5])
        errors.append(f"Found {len(unique_dups)} duplicate pairs with cosine >= 0.88: {sample}")

    return errors, density


def main():
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    with open(KB_DIR / "sources.json", "r", encoding="utf-8") as f:
        sources = json.load(f)

    cards = []
    for p in sorted(KB_DIR.glob("*.json")):
        if p.name == "sources.json":
            continue
        with open(p, "r", encoding="utf-8") as f:
            cards.extend(json.load(f))

    print(f"Loaded {len(cards)} KB cards from {KB_DIR}")
    if len(cards) < 300:
        print(f"ERROR: Need >= 300 cards, got {len(cards)}", file=sys.stderr)
        sys.exit(1)

    print(f"Pulling {REPO_ID} from HuggingFace...")
    rev_sha, vocab, emb_f32, norm_cfg = load_blink8m()
    vocab_size, dim = emb_f32.shape
    print(f"Loaded blink-8M rev={rev_sha[:12]} shape=({vocab_size}, {dim})")

    # Symmetric per-row int8 quantization
    max_abs = np.max(np.abs(emb_f32), axis=1)
    scales = np.where(max_abs > 1e-12, max_abs / 127.0, 1.0).astype(np.float32)
    emb_i8 = np.clip(np.round(emb_f32 / scales[:, None]), -127, 127).astype(np.int8)

    # Verify >= 0.992 cosine parity vs fp32 across 50 Leaf queries
    sample_queries = [f"{c['title']} {c['gist']}" for c in cards[:50]]
    parities = []
    for q in sample_queries:
        v_f = encode_f32(q, vocab, emb_f32)
        v_q = encode_int8(q, vocab, emb_i8, scales)
        parities.append(float(np.dot(v_f, v_q)))
    min_parity = min(parities)
    avg_parity = sum(parities) / len(parities)
    print(f"Int8 vs FP32 cosine parity (50 Leaf queries): avg={avg_parity:.5f}, min={min_parity:.5f}")
    if avg_parity < 0.992:
        print(f"ERROR: Cosine parity {avg_parity:.5f} < 0.992", file=sys.stderr)
        sys.exit(1)

    # Embed all KB cards using quantized int8 encoder
    card_vecs = np.zeros((len(cards), dim), dtype=np.float32)
    for idx, c in enumerate(cards):
        txt = f"{c['title']} | {' '.join(c['keywords'])} | {c['gist']} | {' '.join(c['facts'])}"
        card_vecs[idx] = encode_int8(txt, vocab, emb_i8, scales)

    # Run hard build-fail linter
    errors, density = lint_kb(cards, sources, card_vecs)
    if errors:
        print("HARD LINTER FAILED:", file=sys.stderr)
        for e in errors[:20]:
            print("  -", e, file=sys.stderr)
        sys.exit(1)
    print(f"Hard Linter PASSED: {len(cards)} unique cards, density={density*100:.1f}%, 0 fluff, 0 dups >=0.88")

    # Quantize KB vectors & intent prototypes to int8 (unit-norm -> scale = 1/127)
    kb_vecs_i8 = np.clip(np.round(card_vecs * 127.0), -127, 127).astype(np.int8)
    intent_vecs = np.zeros((len(INTENT_PROTOTYPES), dim), dtype=np.float32)
    for idx, (_, proto_txt) in enumerate(INTENT_PROTOTYPES):
        intent_vecs[idx] = encode_int8(proto_txt, vocab, emb_i8, scales)
    intent_vecs_i8 = np.clip(np.round(intent_vecs * 127.0), -127, 127).astype(np.int8)

    # Write compiled artifacts
    (MODELS_DIR / "blink8m.int8.bin").write_bytes(emb_i8.tobytes())
    (MODELS_DIR / "blink8m_scales.f32.bin").write_bytes(scales.tobytes())
    (MODELS_DIR / "kb-vectors.int8.bin").write_bytes(kb_vecs_i8.tobytes())
    (MODELS_DIR / "intent-prototypes.int8.bin").write_bytes(intent_vecs_i8.tobytes())

    with open(MODELS_DIR / "vocab.json", "w", encoding="utf-8") as f:
        json.dump({"vocab": vocab, "normalizer": norm_cfg}, f, separators=(",", ":"))

    with open(MODELS_DIR / "kb-bundle.json", "w", encoding="utf-8") as f:
        json.dump({
            "version": "11.0-p1",
            "sources": sources,
            "intents": [k for k, _ in INTENT_PROTOTYPES],
            "cards": cards
        }, f, separators=(",", ":"))

    files = [
        "vocab.json",
        "blink8m.int8.bin",
        "blink8m_scales.f32.bin",
        "kb-vectors.int8.bin",
        "intent-prototypes.int8.bin",
        "kb-bundle.json",
    ]
    checksums = {}
    total_bytes = 0
    for fn in files:
        p = MODELS_DIR / fn
        sz = p.stat().st_size
        total_bytes += sz
        if sz > 10 * 1024 * 1024:
            print(f"ERROR: Single file {fn} exceeds 10 MB ({sz} bytes)", file=sys.stderr)
            sys.exit(1)
        checksums[fn] = {"bytes": sz, "sha256": sha256_file(p)}

    if total_bytes > 16 * 1024 * 1024:
        print(f"ERROR: Total ai/models/ size {total_bytes} exceeds 16 MB", file=sys.stderr)
        sys.exit(1)

    manifest = {
        "kbVersion": "11.0-p1",
        "modelRepo": REPO_ID,
        "modelRevision": rev_sha,
        "vocabSize": int(vocab_size),
        "dim": int(dim),
        "cardCount": len(cards),
        "intentCount": len(INTENT_PROTOTYPES),
        "quantDensity": round(density, 4),
        "int8CosineParityAvg": round(avg_parity, 5),
        "totalBytes": total_bytes,
        "files": checksums,
    }
    with open(MODELS_DIR / "manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print(f"Compiled LeafMind Core -> {MODELS_DIR} ({total_bytes / (1024*1024):.2f} MB total)")


if __name__ == "__main__":
    main()
