import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const devDir = path.join(root, 'icons-dev');
const prodIconsDir = path.join(root, 'icons');
const branch = (process.env.VERCEL_GIT_COMMIT_REF || '').trim().toLowerCase();

if (branch !== 'dev') {
  console.log(`[vercel-build] Branch "${branch || 'unknown'}" uses production icons.`);
  process.exit(0);
}

if (!fs.existsSync(devDir)) {
  console.log('[vercel-build] icons-dev directory not found; skipping Dev icon swap.');
  process.exit(0);
}

fs.mkdirSync(prodIconsDir, { recursive: true });
for (const entry of fs.readdirSync(devDir)) {
  const src = path.join(devDir, entry);
  if (!fs.statSync(src).isFile()) continue;
  const dest = entry === 'logo.png'
    ? path.join(root, 'logo.png')
    : path.join(prodIconsDir, entry);
  fs.copyFileSync(src, dest);
}

console.log('[vercel-build] Applied Dev branch icons from icons-dev/.');
