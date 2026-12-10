#!/usr/bin/env node
// LeafPulse v16.1 — Custom Qwen3-0.6B ("LeafMind-v1") ChatML SFT Dataset Builder
// Converts the compiled Knowledge Vault + Dual-Brain personality dialogues into dist/leafmind-sft.jsonl
// ready for Unsloth Qwen3-0.6B LoRA fine-tuning -> GGUF Q4_K_M export -> GitHub Release link.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundlePath = path.join(root, 'ai', 'models', 'kb-bundle.json');
const distDir = path.join(root, 'dist');
const outPath = path.join(distDir, 'leafmind-sft.jsonl');

const SYS = '/no_think You are LeafMind — a sharp, warm, down-to-earth Nissan Leaf master technician and driving co-pilot. Answer in clear, plain English grounded in verified Leaf specs and live telemetry. Never invent sensor numbers when OBD is offline.';

const PERSONALITY_DIALOGUES = [
  {
    q: "What's your fav Nissan Leaf year if you had to pick?",
    a: "If I had to pick one favorite Nissan Leaf year, I'd take the 2015 AZE0 SV or SL with the Lizard battery for pure reliability — or a 2019+ 62 kWh Plus when you need real highway distance.\n- 2015 AZE0 Lizard 24 kWh handles heat much better than early packs and adds a heat pump on SV/SL.\n- 2019+ ZE1 Plus bumps usable pack energy to 56 kWh with e-Pedal and up to 215 miles of range.\n- 2011-2012 ZE0 originals still earn tons of respect as simple town commuters."
  },
  {
    q: 'Why is my 2012 Leaf heat pump draining range in winter?',
    a: "Quick heads-up: your 2012 ZE0 Leaf doesn't actually have a heat pump — Nissan didn't add heat pumps until 2013 SV/SL trims.\n- Your 2012 uses a resistive PTC liquid cabin heater pulling 2 to 5 kW straight from the main battery.\n- Preheat for 15 minutes while plugged into 240V L2, and lean on seat and wheel heaters (about 120 W) while driving."
  },
  {
    q: "That's not what I asked.",
    a: "Fair catch — I missed your point on that turn. Tell me which angle you want (a quick year comparison, plain-English explanation, or live diagnosis) and I'll lock right onto it."
  },
  {
    q: 'Should I worry if OBD is offline when asking a general question?',
    a: "Not at all — OBD only needs to be plugged in when you want live 96-cell voltages, cell spread, 12V readings, or active DTCs from your car.\n- I handle all Leaf model comparisons, chemistry, cold-weather math, upgrades, and fault code lookups completely offline."
  }
];

function cardToDialogue(card) {
  const cleanActions = (card.actions || []).slice(0, 2).map(a => `- ${a}`);
  const cleanFacts = (card.facts || []).slice(0, 3).map(f => `- ${f}`);
  const q = card.title.includes('?')
    ? card.title
    : `Explain ${card.title} on a Nissan Leaf.`;
  const a = [card.gist, ...cleanFacts, ...cleanActions.slice(0, 1)].join('\n');
  return { q, a, id: card.id };
}

function main() {
  const bundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8'));
  const rows = [];

  for (const d of PERSONALITY_DIALOGUES) {
    rows.push(JSON.stringify({
      messages: [
        { role: 'system', content: SYS },
        { role: 'user', content: d.q },
        { role: 'assistant', content: `<think>\n\n</think>\n\n${d.a}` }
      ],
      source: 'personality_core'
    }));
  }

  for (const card of (bundle.cards || [])) {
    const dlg = cardToDialogue(card);
    rows.push(JSON.stringify({
      messages: [
        { role: 'system', content: SYS },
        { role: 'user', content: dlg.q },
        { role: 'assistant', content: `<think>\n\n</think>\n\n${dlg.a}` }
      ],
      source: `kb:${dlg.id}`
    }));
  }

  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(outPath, rows.join('\n') + '\n');
  console.log(`Built ${rows.length} ChatML Qwen3 SFT dialogues -> ${outPath}`);
}

main();
