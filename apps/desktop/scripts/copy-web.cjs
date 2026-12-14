// Copies the app build of packages/core (vite --mode app, relative base) into apps/desktop/web.
const fs = require('node:fs');
const path = require('node:path');

const src = path.resolve(__dirname, '../../../packages/core/dist');
const dst = path.resolve(__dirname, '../web');
if (!fs.existsSync(path.join(src, 'index.html'))) {
  console.error('packages/core/dist is missing — run `npm run build:app` at the repo root first.');
  process.exit(1);
}
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
console.log(`copied ${src} → ${dst}`);
