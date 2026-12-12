import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const files = ['server.js', 'server-billing.js'];

for (const dir of ['js', 'ai', 'scripts']) {
  const fullDir = path.join(root, dir);
  if (!fs.existsSync(fullDir)) continue;
  for (const entry of fs.readdirSync(fullDir)) {
    if (entry.endsWith('.js') || entry.endsWith('.mjs')) {
      files.push(path.join(dir, entry));
    }
  }
}

// 1. Node V8 syntax verification for every JS/MJS file
for (const file of files) {
  execFileSync(process.execPath, ['--check', file], { cwd: root, stdio: 'inherit' });
}

// 2. Static ES module relative import/export graph verification
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

const exportCache = new Map();

function collectExports(absPath, visiting = new Set()) {
  const norm = path.resolve(absPath);
  if (exportCache.has(norm)) return exportCache.get(norm);
  if (visiting.has(norm) || !fs.existsSync(norm)) return new Set();
  visiting.add(norm);

  const src = stripComments(fs.readFileSync(norm, 'utf8'));
  const names = new Set();

  // export [async] function name / export class name / export const|let|var name
  const declRe = /\bexport\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g;
  for (const m of src.matchAll(declRe)) names.add(m[1]);

  // export const { a, b: alias } = ...
  const destructRe = /\bexport\s+(?:const|let|var)\s*\{([^}]+)\}\s*=/g;
  for (const m of src.matchAll(destructRe)) {
    for (const part of m[1].split(',')) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const pieces = cleaned.split(':');
      const local = (pieces[1] || pieces[0]).trim().replace(/=.*$/, '').trim();
      if (/^[A-Za-z_$][\w$]*$/.test(local)) names.add(local);
    }
  }

  // export default ...
  if (/\bexport\s+default\b/.test(src)) names.add('default');

  // export { a, b as c } [from '...']
  const braceRe = /\bexport\s*\{([^}]+)\}(?:\s*from\s*['"]([^'"]+)['"])?/g;
  for (const m of src.matchAll(braceRe)) {
    for (const part of m[1].split(',')) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const asMatch = cleaned.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (asMatch) names.add(asMatch[2]);
      else if (/^[A-Za-z_$][\w$]*$/.test(cleaned)) names.add(cleaned);
    }
  }

  // export * from './other.js'
  const starRe = /\bexport\s*\*\s*from\s*['"]([^'"]+)['"]/g;
  for (const m of src.matchAll(starRe)) {
    if (m[1].startsWith('.')) {
      const target = path.resolve(path.dirname(norm), m[1]);
      for (const n of collectExports(target, visiting)) names.add(n);
    }
  }

  exportCache.set(norm, names);
  return names;
}

const graphErrors = [];
let checkedImports = 0;

for (const relFile of files) {
  const absFile = path.resolve(root, relFile);
  const src = stripComments(fs.readFileSync(absFile, 'utf8'));

  // Match static ES imports with relative paths (single statement only; never span across semicolons)
  const importRe = /(?:^|[\r\n;])\s*import\s+(?:([^;'"]+?)\s+from\s+)?['"](\.[^'"]+)['"]/g;
  for (const m of src.matchAll(importRe)) {
    const clause = (m[1] || '').trim();
    const spec = m[2];
    const targetAbs = path.resolve(path.dirname(absFile), spec);
    checkedImports++;

    if (!fs.existsSync(targetAbs)) {
      graphErrors.push(`${relFile}: broken relative import '${spec}' (file not found)`);
      continue;
    }

    if (!clause || clause.startsWith('*')) continue;

    const targetExports = collectExports(targetAbs);

    // Check named imports inside { ... }
    const braceMatch = clause.match(/\{([\s\S]*?)\}/);
    if (braceMatch) {
      for (const item of braceMatch[1].split(',')) {
        const trimmed = item.trim();
        if (!trimmed) continue;
        const asMatch = trimmed.match(/^([A-Za-z_$][\w$]*)\s+as\s+[A-Za-z_$][\w$]*$/);
        const importedName = asMatch ? asMatch[1] : trimmed;
        if (!targetExports.has(importedName)) {
          graphErrors.push(`${relFile}: imported symbol '${importedName}' is not exported by '${spec}'`);
        }
      }
    }

    // Check default import if present (e.g. `import Foo from './foo.js'` or `import Foo, { a } from './foo.js'`)
    const beforeBrace = clause.split('{')[0].replace(/,/g, '').trim();
    if (beforeBrace && !beforeBrace.startsWith('*')) {
      if (!targetExports.has('default')) {
        graphErrors.push(`${relFile}: default import '${beforeBrace}' has no default export in '${spec}'`);
      }
    }
  }
}

if (graphErrors.length > 0) {
  console.error('Static ES module import/export verification failed:');
  for (const err of graphErrors) console.error(`  - ${err}`);
  process.exit(1);
}

console.log(`Syntax & ES module graph check passed for ${files.length} JS/MJS files (${checkedImports} relative imports verified).`);
