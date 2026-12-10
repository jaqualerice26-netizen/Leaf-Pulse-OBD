#!/usr/bin/env node
// LeafPulse v16.1 — Pure-Node Knowledge Vault Compiler & Hard Linter
// Reuses ai/models/vocab.json + blink8m.int8.bin + blink8m_scales.f32.bin (zero Python deps required).

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kbDir = path.join(root, 'ai', 'kb');
const modelsDir = path.join(root, 'ai', 'models');

const BANNED_RE = /\b(it is important to note|generally speaking|in conclusion|remember that|many owners find|many owners|as you can see|overall,|simply put|keep in mind|please note)\b/i;
const QUANT_RE = /(\d|0x[0-9a-fA-F]+|\b[PCBU][0-9A-F]{4}\b|\b2[12][0-9A-F]{2}\b|\b\d{2}V-\d{3}\b|\bNTB\d{2}-\d{3}\b|\bkWh\b|\bmV\b|\bAh\b|\bSOH\b|\bHx\b|\bPSI\b|\bkm\/h\b|\bmph\b|\bWh\/mi\b)/;
const WORD_RE = /[a-z0-9]+/g;

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function tokenizeWordPiece(text, vocab) {
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/\bnissan\s+lethal\b/g, 'nissan leaf')
    .replace(/\blethal\b/g, 'leaf')
    .replace(/\bstate\s+of\s+help\b/g, 'state of health');
  const words = cleaned.match(WORD_RE);
  if (!words) return [];
  const unkId = vocab['[UNK]'];
  const ids = [];

  for (const word of words) {
    if (vocab[word] !== undefined) {
      ids.push(vocab[word]);
      continue;
    }
    const spDirect = vocab['▁' + word] ?? vocab['Ġ' + word];
    if (spDirect !== undefined) {
      ids.push(spDirect);
      continue;
    }
    let start = 0;
    let failed = false;
    const subIds = [];
    while (start < word.length) {
      let end = word.length;
      let matched = null;
      while (end > start) {
        const sub = word.slice(start, end);
        const cand = start === 0 ? sub : ('##' + sub);
        if (vocab[cand] !== undefined) {
          matched = vocab[cand];
          break;
        }
        end--;
      }
      if (matched === null) {
        failed = true;
        break;
      }
      subIds.push(matched);
      start = end;
    }
    if (!failed && subIds.length > 0) ids.push(...subIds);
    else if (unkId !== undefined) ids.push(unkId);
  }
  return ids;
}

function encodeInt8Text(text, vocab, embI8, scales, dim) {
  const ids = tokenizeWordPiece(text, vocab);
  const vec = new Float32Array(dim);
  let valid = 0;
  const maxId = scales.length;
  for (const id of ids) {
    if (id < 0 || id >= maxId) continue;
    const base = id * dim;
    const sc = scales[id];
    for (let d = 0; d < dim; d++) vec[d] += embI8[base + d] * sc;
    valid++;
  }
  if (!valid) return vec;
  let normSq = 0;
  for (let d = 0; d < dim; d++) normSq += vec[d] * vec[d];
  const inv = normSq > 1e-18 ? 1.0 / Math.sqrt(normSq) : 0;
  if (inv > 0) for (let d = 0; d < dim; d++) vec[d] *= inv;
  return vec;
}

function encodeCardVector(card, vocab, embI8, scales, dim) {
  const vHead = encodeInt8Text(`${card.title} ${(card.keywords || []).join(' ')}`, vocab, embI8, scales, dim);
  const vGist = encodeInt8Text(card.gist, vocab, embI8, scales, dim);
  const vBody = encodeInt8Text(`${(card.facts || []).join(' ')} ${(card.actions || []).join(' ')}`, vocab, embI8, scales, dim);
  const mix = new Float32Array(dim);
  let normSq = 0;
  for (let d = 0; d < dim; d++) {
    mix[d] = 0.35 * vHead[d] + 0.40 * vGist[d] + 0.25 * vBody[d];
    normSq += mix[d] * mix[d];
  }
  const inv = normSq > 1e-18 ? 1.0 / Math.sqrt(normSq) : 0;
  if (inv > 0) for (let d = 0; d < dim; d++) mix[d] *= inv;
  return mix;
}

function main() {
  const manifestPrev = JSON.parse(fs.readFileSync(path.join(modelsDir, 'manifest.json'), 'utf8'));
  const prevBundle = JSON.parse(fs.readFileSync(path.join(modelsDir, 'kb-bundle.json'), 'utf8'));
  const vocabJson = JSON.parse(fs.readFileSync(path.join(modelsDir, 'vocab.json'), 'utf8'));
  const vocab = vocabJson.vocab || vocabJson;
  const dim = manifestPrev.dim || 256;

  const scaleBuf = fs.readFileSync(path.join(modelsDir, 'blink8m_scales.f32.bin'));
  const scales = new Float32Array(scaleBuf.buffer, scaleBuf.byteOffset, scaleBuf.byteLength / 4);
  const embBuf = fs.readFileSync(path.join(modelsDir, 'blink8m.int8.bin'));
  const embI8 = new Int8Array(embBuf.buffer, embBuf.byteOffset, embBuf.byteLength);

  const sources = JSON.parse(fs.readFileSync(path.join(kbDir, 'sources.json'), 'utf8'));
  const kbFiles = fs.readdirSync(kbDir).filter(f => /^\d{2}-.*\.json$/.test(f)).sort();

  const cards = [];
  for (const fn of kbFiles) {
    const arr = JSON.parse(fs.readFileSync(path.join(kbDir, fn), 'utf8'));
    cards.push(...arr);
  }
  console.log(`Loaded ${cards.length} KB cards from ${kbFiles.length} files in ai/kb/`);

  // Linter
  const errors = [];
  const seenIds = new Set();
  let totalFacts = 0;
  let quantFacts = 0;

  for (const c of cards) {
    if (seenIds.has(c.id)) errors.push(`Duplicate id: ${c.id}`);
    seenIds.add(c.id);

    const blob = [c.title, c.gist, ...(c.facts || []), ...(c.actions || [])].join(' ');
    if (blob.includes('!')) errors.push(`[${c.id}] contains exclamation mark`);
    const mFluff = blob.match(BANNED_RE);
    if (mFluff) errors.push(`[${c.id}] banned fluff phrase: ${mFluff[0]}`);
    if (c.gist.split(/\s+/).length > 28) errors.push(`[${c.id}] gist > 28 words (${c.gist.split(/\s+/).length})`);
    if (!Array.isArray(c.facts) || c.facts.length < 2 || c.facts.length > 6) errors.push(`[${c.id}] facts count must be 2..6`);
    for (let i = 0; i < (c.facts || []).length; i++) {
      totalFacts++;
      if (QUANT_RE.test(c.facts[i])) quantFacts++;
      if (c.facts[i].split(/\s+/).length > 26) errors.push(`[${c.id}] fact[${i}] > 26 words`);
    }
    if (!Array.isArray(c.actions) || c.actions.length < 1 || c.actions.length > 4) errors.push(`[${c.id}] actions count must be 1..4`);
    for (let i = 0; i < (c.actions || []).length; i++) {
      if (c.actions[i].split(/\s+/).length > 20) errors.push(`[${c.id}] action[${i}] > 20 words`);
    }
    if (typeof c.triggers !== 'object' || Array.isArray(c.triggers)) errors.push(`[${c.id}] invalid triggers`);
    for (const sid of (c.sourceIds || [])) {
      if (!sources[sid]) errors.push(`[${c.id}] unresolved sourceId ${sid}`);
    }
  }

  const quantDensity = quantFacts / Math.max(1, totalFacts);
  if (quantDensity < 0.78) errors.push(`Quantitative density ${quantDensity.toFixed(4)} < 0.78`);

  // Compute quantized card vectors
  const kbVecsI8 = new Int8Array(cards.length * dim);
  for (let i = 0; i < cards.length; i++) {
    const vf = encodeCardVector(cards[i], vocab, embI8, scales, dim);
    const base = i * dim;
    for (let d = 0; d < dim; d++) {
      kbVecsI8[base + d] = Math.max(-127, Math.min(127, Math.round(vf[d] * 127.0)));
    }
  }

  // Pairwise cosine dedup check (< 0.88 on exact quantized runtime vectors)
  let maxCos = -1;
  const dupPairs = [];
  for (let i = 0; i < cards.length; i++) {
    const b1 = i * dim;
    for (let j = i + 1; j < cards.length; j++) {
      const b2 = j * dim;
      let dot = 0;
      for (let d = 0; d < dim; d++) dot += (kbVecsI8[b1 + d] / 127.0) * (kbVecsI8[b2 + d] / 127.0);
      if (dot > maxCos) maxCos = dot;
      if (dot >= 0.88) dupPairs.push(`${cards[i].id} ~ ${cards[j].id} (${dot.toFixed(4)})`);
    }
  }
  if (dupPairs.length > 0) {
    errors.push(`Found ${dupPairs.length} duplicate pairs >= 0.88:\n  ` + dupPairs.slice(0, 20).join('\n  '));
  }

  if (errors.length > 0) {
    console.error('KB COMPILER LINTER FAILED:');
    for (const e of errors.slice(0, 30)) console.error(' -', e);
    process.exit(1);
  }

  // Write outputs
  fs.writeFileSync(path.join(modelsDir, 'kb-vectors.int8.bin'), Buffer.from(kbVecsI8.buffer));
  const nextBundle = {
    version: '16.1.0',
    sources,
    intentPrototypes: prevBundle.intentPrototypes || [],
    cards
  };
  fs.writeFileSync(path.join(modelsDir, 'kb-bundle.json'), JSON.stringify(nextBundle));

  const allFiles = [
    'vocab.json',
    'blink8m.int8.bin',
    'blink8m_scales.f32.bin',
    'kb-vectors.int8.bin',
    'intent-prototypes.int8.bin',
    'kb-bundle.json'
  ];
  const checksums = {};
  let totalBytes = 0;
  for (const fn of allFiles) {
    const fp = path.join(modelsDir, fn);
    const sz = fs.statSync(fp).size;
    totalBytes += sz;
    if (sz > 10 * 1024 * 1024) throw new Error(`File ${fn} exceeds 10 MB (${sz})`);
    checksums[fn] = { bytes: sz, sha256: sha256File(fp) };
  }
  if (totalBytes > 16 * 1024 * 1024) throw new Error(`Total size exceeds 16 MB (${totalBytes})`);

  const nextManifest = {
    ...manifestPrev,
    kbVersion: '16.1.0',
    cardCount: cards.length,
    intentPrototypeCount: nextBundle.intentPrototypes.length,
    quantDensity: Math.round(quantDensity * 10000) / 10000,
    maxPairwiseCosine: Math.round(maxCos * 10000) / 10000,
    totalBytes,
    files: checksums
  };
  fs.writeFileSync(path.join(modelsDir, 'manifest.json'), JSON.stringify(nextManifest, null, 2));

  console.log(
    `KB COMPILED OK: ${cards.length} cards, quantDensity=${(quantDensity * 100).toFixed(1)}%, ` +
    `maxCos=${maxCos.toFixed(4)}, total=${(totalBytes / (1024 * 1024)).toFixed(2)} MB`
  );
}

main();
