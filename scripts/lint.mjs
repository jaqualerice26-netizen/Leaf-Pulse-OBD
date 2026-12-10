import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const files = ['server.js'];

for (const dir of ['js', 'ai', 'scripts']) {
  const fullDir = path.join(root, dir);
  if (!fs.existsSync(fullDir)) continue;
  for (const entry of fs.readdirSync(fullDir)) {
    if (entry.endsWith('.js') || entry.endsWith('.mjs')) {
      files.push(path.join(dir, entry));
    }
  }
}

for (const file of files) {
  execFileSync(process.execPath, ['--check', file], { cwd: root, stdio: 'inherit' });
}

console.log(`Syntax check passed for ${files.length} JS/MJS files.`);
