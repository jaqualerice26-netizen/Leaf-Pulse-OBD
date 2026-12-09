#!/usr/bin/env python3
"""Web -> LeafMind card distiller.

Fetches pages, keeps only sentences that carry numbers AND Leaf/battery terms,
compresses them to <=26 words, and writes DRAFT cards for human review into
ai/kb/drafts/<slug>.json. Reviewed cards are moved into ai/kb/NN-*.json and
compiled by scripts/build-leafmind.py (which enforces the fluff/dedup/density linter).

Usage: python3 scripts/distill-web.py <source_id> <url> [<url> ...]
"""
import html
import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DRAFTS = ROOT / "ai" / "kb" / "drafts"
TERMS = re.compile(r"\b(leaf|battery|pack|soh|kwh|cell|range|charg\w*|degrad\w*|capacity|bars?|mi/kwh|lizard|ze0|aze0|ze1|chademo|heater|winter|rain)\b", re.I)
NUM = re.compile(r"\d")
FLUFF = re.compile(r"\b(amazing|incredible|click here|subscribe|in this article|we will|let's|stay tuned|game.?changer)\b", re.I)


def fetch(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "LeafMind-Distiller/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        raw = r.read().decode("utf-8", "ignore")
    raw = re.sub(r"(?is)<(script|style|nav|footer|header)[^>]*>.*?</\1>", " ", raw)
    text = html.unescape(re.sub(r"(?s)<[^>]+>", " ", raw))
    return re.sub(r"\s+", " ", text)


def compress(sentence: str) -> str:
    s = re.sub(r"\b(actually|basically|really|very|just|quite|that said|in fact|of course)\b", "", sentence, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip(" .")
    words = s.split()
    return " ".join(words[:26]) + "."


def distill(text: str, max_facts: int = 40):
    out, seen = [], set()
    for sent in re.split(r"(?<=[.!?])\s+", text):
        if len(sent) < 30 or len(sent) > 400 or not NUM.search(sent) or not TERMS.search(sent) or FLUFF.search(sent):
            continue
        c = compress(sent.replace("!", "."))
        key = re.sub(r"\W+", "", c.lower())[:60]
        if key in seen:
            continue
        seen.add(key)
        out.append(c)
        if len(out) >= max_facts:
            break
    return out


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    source_id, urls = sys.argv[1], sys.argv[2:]
    facts = []
    for u in urls:
        try:
            facts += distill(fetch(u))
        except Exception as e:  # noqa: BLE001
            print(f"skip {u}: {e}", file=sys.stderr)
    DRAFTS.mkdir(parents=True, exist_ok=True)
    cards = [{
        "id": f"draft_{source_id}_{i // 4}",
        "title": "DRAFT — edit title",
        "category": "field",
        "appliesTo": ["all"],
        "evidenceType": "field_study",
        "sourceIds": [source_id],
        "triggers": {"maxAmbientF": None, "minAmbientF": None, "maxSoh": None, "minSpreadMv": None, "dtcPrefixes": [], "frameLen": None},
        "keywords": [],
        "gist": facts[i],
        "facts": facts[i + 1:i + 4] or [facts[i]],
        "actions": ["DRAFT — add one driver action."],
    } for i in range(0, len(facts), 4)]
    out = DRAFTS / f"{source_id}.json"
    out.write_text(json.dumps(cards, indent=2))
    print(f"{len(facts)} numeric facts -> {len(cards)} draft cards -> {out}")


if __name__ == "__main__":
    main()
