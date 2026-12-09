import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'www');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const filesToCopy = [
  'index.html',
  'styles.css', 'styles-motion.css',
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
    fs.cpSync(srcDir, path.join(outDir, dir), { recursive: true });
  }
}

console.log('Synced LeafPulse web assets -> www/');
