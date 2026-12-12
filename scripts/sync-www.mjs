import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'www');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const filesToCopy = [
  'index.html',
  'privacy.html',
  'styles.css',
  'styles-motion.css',
  'sw.js',
  'manifest.json',
  'icon-192.png',
  'icon-512.png'
];

for (const f of filesToCopy) {
  const src = path.join(root, f);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(outDir, f));
  }
}

for (const dir of ['js', 'assets']) {
  const srcDir = path.join(root, dir);
  if (fs.existsSync(srcDir)) {
    fs.cpSync(srcDir, path.join(outDir, dir), {
      recursive: true,
      filter: (src) => !src.includes(`${path.sep}assets${path.sep}v11${path.sep}raw`)
    });
  }
}

// Sync ai/*.js runtime modules + compiled ai/models/ (excluding build-only ai/kb sources)
const aiSrcDir = path.join(root, 'ai');
const aiOutDir = path.join(outDir, 'ai');
if (fs.existsSync(aiSrcDir)) {
  fs.mkdirSync(aiOutDir, { recursive: true });
  for (const entry of fs.readdirSync(aiSrcDir)) {
    if (entry.endsWith('.js')) {
      fs.copyFileSync(path.join(aiSrcDir, entry), path.join(aiOutDir, entry));
    }
  }
  const modelsSrc = path.join(aiSrcDir, 'models');
  if (fs.existsSync(modelsSrc)) {
    fs.cpSync(modelsSrc, path.join(aiOutDir, 'models'), { recursive: true });
  }
}

// Mandatory verification pass over www/: resolve every ES module import & sw.js PRECACHE_URLS
const missing = [];
for (const dirName of ['js', 'ai']) {
  const dirPath = path.join(outDir, dirName);
  if (!fs.existsSync(dirPath)) {
    missing.push(`Missing directory in www: ${dirName}/`);
    continue;
  }
  for (const file of fs.readdirSync(dirPath).filter(x => x.endsWith('.js'))) {
    const filePath = path.join(dirPath, file);
    const src = fs.readFileSync(filePath, 'utf8');
    for (const m of src.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      const imp = m[1];
      if (!imp.startsWith('.')) continue;
      const resolved = path.resolve(dirPath, imp);
      if (!fs.existsSync(resolved)) {
        missing.push(`Broken import in www/${dirName}/${file}: ${imp}`);
      }
    }
  }
}

const swPath = path.join(outDir, 'sw.js');
if (!fs.existsSync(swPath)) {
  missing.push('Missing www/sw.js');
} else {
  const swSrc = fs.readFileSync(swPath, 'utf8');
  const m = swSrc.match(/PRECACHE_URLS\s*=\s*\[([\s\S]*?)\]/);
  if (m) {
    for (const u of [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1])) {
      if (u === './') continue;
      const target = path.join(outDir, u.replace(/^\.\//, ''));
      if (!fs.existsSync(target)) {
        missing.push(`Missing sw.js precache target in www: ${u}`);
      }
    }
  }
}

if (missing.length) {
  console.error('sync-www verification FAILED:\n  - ' + missing.join('\n  - '));
  process.exit(1);
}

console.log('Synced & verified LeafPulse web assets (js, assets, ai/*.js, ai/models) -> www/');
