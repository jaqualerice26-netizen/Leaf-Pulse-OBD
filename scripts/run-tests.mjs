import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const testsDir = path.join(root, 'tests');
const files = fs.readdirSync(testsDir).filter((x) => x.endsWith('.test.mjs')).sort();

for (const file of files) {
  execFileSync(process.execPath, [path.join(testsDir, file)], { cwd: root, stdio: 'inherit' });
}
