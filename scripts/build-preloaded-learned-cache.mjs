#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

import {
  MASTER_PROMPTS,
  QUESTION_TYPES,
  classifyQuestionType
} from '../ai/master-prompts.js';
import { extractConstraintTokens } from '../ai/gap-learner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const fixturePath = path.join(root, 'tests/fixtures/leafmind-550-stress.json');
const outPath = path.join(root, 'ai/models/preloaded-learned-cache.json');

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.error('GEMINI_API_KEY is missing in environment.');
  process.exit(1);
}

const ai = new GoogleGenAI({
  apiKey,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build'
    }
  }
});

function sanitizeClean(str = '', maxLen = 190) {
  let s = String(str || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/^\s*[-*•]\s*/, '')
    .replace(/^(?:actually|as an ai|note:)[^:.\-]*[:.\-\s]+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length > maxLen) {
    const cut = s.slice(0, maxLen);
    const idx = cut.lastIndexOf(' ');
    s = `${(idx > 40 ? cut.slice(0, idx) : cut).replace(/[,;:\-]+$/, '')}…`;
  }
  return s;
}

const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const allItems = fixture.sections.flatMap(sec =>
  sec.questions.map(q => {
    const qType = classifyQuestionType(q);
    return {
      query: q,
      norm: q.trim().toLowerCase().replace(/\s+/g, ' '),
      sectionId: sec.id,
      questionType: qType
    };
  })
);

const existingMap = new Map();
if (fs.existsSync(outPath)) {
  try {
    const prev = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    for (const rec of (prev.items || [])) {
      if (rec?.norm && rec?.headline && rec.headline.length >= 30 && Array.isArray(rec.plainBullets) && rec.plainBullets.length >= 2) {
        existingMap.set(rec.norm, rec);
      }
    }
  } catch {}
}

const pending = allItems.filter(it => !existingMap.has(it.norm));
console.log(`Total questions: ${allItems.length} | Already cached: ${existingMap.size} | Pending: ${pending.length}`);

// Group pending by questionType so each batch uses that exact Domain Master Prompt
const byType = new Map();
for (const it of pending) {
  if (!byType.has(it.questionType)) byType.set(it.questionType, []);
  byType.get(it.questionType).push(it);
}

const maxBatchesArg = process.argv.find(a => a.startsWith('--max-batches='));
const MAX_BATCHES = maxBatchesArg ? Math.max(1, parseInt(maxBatchesArg.split('=')[1], 10)) : Infinity;

const BATCH_SIZE = 8;
const allBatches = [];
for (const [qType, list] of byType.entries()) {
  for (let i = 0; i < list.length; i += BATCH_SIZE) {
    allBatches.push({ qType, slice: list.slice(i, i + BATCH_SIZE) });
  }
}
const batches = allBatches.slice(0, MAX_BATCHES);

function saveProgress() {
  const ordered = [];
  for (const item of allItems) {
    const found = existingMap.get(item.norm);
    if (found) ordered.push(found);
  }
  ordered.sort((a, b) =>
    String(a.topicBucket || '').localeCompare(String(b.topicBucket || '')) ||
    String(a.query || '').localeCompare(String(b.query || ''))
  );
  const payload = {
    version: '20.4.0',
    source: 'google_ai_master_prompts',
    generatedAt: new Date().toISOString(),
    count: ordered.length,
    items: ordered
  };
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
}

function parseBatchJson(rawText = '') {
  const txt = String(rawText || '').trim();
  if (!txt) return [];
  let candidate = txt;
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidate = fenced[1].trim();
  try {
    const obj = JSON.parse(candidate);
    if (Array.isArray(obj)) return obj;
    if (obj && Array.isArray(obj.items)) return obj.items;
    if (obj && Array.isArray(obj.answers)) return obj.answers;
  } catch {
    const s = candidate.indexOf('{');
    const e = candidate.lastIndexOf('}');
    if (s >= 0 && e > s) {
      try {
        const obj2 = JSON.parse(candidate.slice(s, e + 1));
        if (Array.isArray(obj2?.items)) return obj2.items;
      } catch {}
    }
    // Recover complete objects even if the trailing JSON was truncated
    const recovered = [];
    const objRe = /\{\s*"idx"\s*:\s*(\d+)\s*,\s*"headline"\s*:\s*"((?:\\.|[^"\\])*)"\s*,\s*"bullets"\s*:\s*\[([\s\S]*?)\]\s*\}/g;
    let m;
    while ((m = objRe.exec(candidate)) !== null) {
      try {
        recovered.push(JSON.parse(m[0]));
      } catch {}
    }
    if (recovered.length) return recovered;
  }
  return [];
}

async function callModelForBatch(systemInstruction, contents) {
  return ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents,
    config: { systemInstruction, responseMimeType: 'application/json' }
  });
}

async function processBatch(batch, batchIdx) {
  const meta = MASTER_PROMPTS[batch.qType] || MASTER_PROMPTS[QUESTION_TYPES.GENERAL_LEAF];
  const systemInstruction = [
    `You are the LeafPulse Fact-Check Brain (Master Prompt Profile: ${meta.label} [${meta.id}]).`,
    'Answer each numbered Nissan Leaf question accurately in strict JSON so the verified answer can be stored permanently in the offline preloaded learned cache.',
    '',
    'OUTPUT FORMAT (STRICT JSON ONLY):',
    '{"items":[{"idx":0,"headline":"One complete direct answer sentence.","bullets":["Practical detail 1.","Practical detail 2."]}]}',
    '',
    'UNIVERSAL CLEANLINESS RULES:',
    '- Return one item per input idx (0 through N-1). Keep answers accurate and crisp.',
    '- headline: MUST be 1 complete plain-English answer sentence (45–175 chars) directly answering the exact question — NEVER write a short topic heading/title!',
    '- bullets: EXACTLY 2 short actionable plain-English bullet sentences (20–160 chars each).',
    '- NEVER use markdown (**, *, #, backticks), NEVER include URLs, NEVER say "connect OBD" or "OBD offline" for general questions, and NEVER use meta-commentary.',
    '- If a question embeds a false premise or ICE myth (motor oil, spark plugs, native Supercharger with passive adapter, flat-towing), refute it clearly in the headline.',
    '',
    `DOMAIN RULES (${meta.label.toUpperCase()}):`,
    ...meta.domainRules.map((r, i) => `${i + 1}. ${r}`)
  ].join('\n');

  const promptLines = batch.slice.map((it, idx) => `${idx}: ${it.query}`).join('\n');
  const contents = `Return strict JSON {"items":[...]} answering ALL ${batch.slice.length} questions below:\n${promptLines}`;

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const resp = await callModelForBatch(systemInstruction, contents);
      const rawText = resp.text || '';
      const arr = parseBatchJson(rawText);
      if (!arr.length) {
        console.warn(`Batch ${batchIdx + 1} attempt ${attempt + 1} parsed 0 rows (len=${rawText.length}), retrying...`);
        await new Promise(r => setTimeout(r, 1200));
        continue;
      }
      let added = 0;
      for (let k = 0; k < arr.length; k++) {
        const row = arr[k];
        const idx = Number.isInteger(row?.idx) ? row.idx : k;
        const orig = batch.slice[idx];
        if (!orig) continue;
        const headline = sanitizeClean(row.headline || '', 185);
        const bullets = Array.isArray(row.bullets)
          ? row.bullets.map(b => sanitizeClean(b, 175)).filter(b => b.length >= 12).slice(0, 3)
          : [];
        if (headline.length < 25 || bullets.length < 2) continue;

        const tokens = extractConstraintTokens(orig.query);
        existingMap.set(orig.norm, {
          id: `preload_${batch.qType}_${existingMap.size + 1}`,
          query: orig.query,
          norm: orig.norm,
          sectionId: orig.sectionId,
          category: 'self_corrections',
          questionType: batch.qType,
          questionTypeLabel: meta.label,
          topicBucket: meta.offlineBucket,
          triggerTokens: tokens,
          chassisScope: /\b(2011|2012|ze0)\b/i.test(orig.query)
            ? 'ze0_24'
            : /\b(2013|2014|2015|aze0)\b/i.test(orig.query)
              ? 'aze0_24'
              : /\b(2016|2017|30\s*kwh)\b/i.test(orig.query)
                ? 'aze0_30'
                : /\b(62\s*kwh|plus)\b/i.test(orig.query)
                  ? 'ze1_62'
                  : /\b(2018|2019|2020|2021|2022|2023|2024|2025|ze1|40\s*kwh)\b/i.test(orig.query)
                    ? 'ze1_40'
                    : 'universal',
          headline,
          plainBullets: bullets,
          technicalBullets: [`Preloaded Google AI · ${meta.label} (${meta.offlineBucket}).`],
          provider: 'google_verify',
          sourceLabel: `Google AI · ${meta.label}`,
          preloaded: true
        });
        added++;
      }
      console.log(`Batch ${batchIdx + 1}/${batches.length} [${batch.qType}]: +${added}/${batch.slice.length} (total cached: ${existingMap.size})`);
      if (added > 0) {
        saveProgress();
        return added;
      }
    } catch (err) {
      const code = Number(err?.status || err?.code || 0);
      const waitMs = code === 429 ? 4000 * (attempt + 1) : 1800 * (attempt + 1);
      console.warn(`Batch ${batchIdx + 1} attempt ${attempt + 1} retry (${code || err.message}), waiting ${waitMs}ms...`);
      await new Promise(r => setTimeout(r, waitMs));
    }
  }
  return 0;
}

const CONCURRENCY = 1;
let cursor = 0;
async function worker() {
  while (cursor < batches.length) {
    const myIdx = cursor++;
    await processBatch(batches[myIdx], myIdx);
    await new Promise(r => setTimeout(r, 900));
  }
}

await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, batches.length)) }, () => worker()));

saveProgress();
console.log(`DONE: Preloaded offline learned cache contains ${existingMap.size}/${allItems.length} verified entries at ${outPath}`);
