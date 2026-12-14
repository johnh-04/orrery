#!/usr/bin/env node
/**
 * Texture pipeline: source images → KTX2 (Basis Universal ETC1S, with mipmaps) in two tiers.
 *
 *   1. Put the source maps (equirectangular, longitude 0 at the centre) in assets/textures-src/
 *      named <key>.<jpg|png|tif>, e.g. earth_day.jpg, earth_night.jpg, earth_clouds.png,
 *      earth_spec.png (white = water), moon_day.jpg, saturn_rings.png (1-pixel-high radial strip,
 *      alpha = opacity, inner edge on the left). See CREDITS.md for the public-domain sources.
 *   2. Install KTX-Software (toktx): https://github.com/KhronosGroup/KTX-Software/releases
 *   3. npm run textures
 *
 * Output: packages/core/public/textures/{hi,lo}/<key>.ktx2 and textures/manifest.json.
 * "hi" = 8K for Earth's day map, 4K for everything else (desktop); "lo" = 2K (phones).
 * The .ktx2 files are stored with Git LFS (see .gitattributes).
 */
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, resolve, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = resolve(root, 'assets/textures-src');
const OUT = resolve(root, 'packages/core/public/textures');
const TIERS = {
  hi: (key) => (key === 'earth_day' || key === 'earth_night' ? 8192 : 4096),
  lo: () => 2048,
};
const LINEAR = (key) => key.endsWith('_spec') || key.endsWith('_clouds');

try {
  execFileSync('toktx', ['--version'], { stdio: 'ignore' });
} catch {
  console.error(
    'toktx not found. Install KTX-Software: https://github.com/KhronosGroup/KTX-Software/releases',
  );
  process.exit(1);
}
if (!existsSync(SRC)) {
  console.error(`No sources: create ${SRC} and add images (see CREDITS.md).`);
  process.exit(1);
}

const manifest = { hi: [], lo: [] };
const files = readdirSync(SRC).filter((f) =>
  ['.jpg', '.jpeg', '.png', '.tif', '.tiff'].includes(extname(f).toLowerCase()),
);
const tmp = resolve(tmpdir(), 'orrery-tex');
mkdirSync(tmp, { recursive: true });

for (const f of files) {
  const key = basename(f, extname(f));
  const isRing = key.endsWith('_rings');
  for (const [tier, width] of Object.entries(TIERS)) {
    const w = isRing ? 2048 : width(key);
    const png = resolve(tmp, `${key}-${tier}.png`);
    const img = sharp(resolve(SRC, f), { limitInputPixels: false });
    const meta = await img.metadata();
    const targetW = Math.min(w, meta.width ?? w);
    await img
      .resize(targetW, isRing ? 1 : Math.round(targetW / 2), { fit: 'fill', kernel: 'lanczos3' })
      .png()
      .toFile(png);
    mkdirSync(resolve(OUT, tier), { recursive: true });
    const out = resolve(OUT, tier, `${key}.ktx2`);
    execFileSync(
      'toktx',
      [
        '--t2',
        '--encode',
        'etc1s',
        '--clevel',
        '4',
        '--qlevel',
        '200',
        '--genmipmap',
        '--assign_oetf',
        LINEAR(key) ? 'linear' : 'srgb',
        out,
        png,
      ],
      { stdio: 'inherit' },
    );
    manifest[tier].push(key);
    console.log(`${tier}/${key}.ktx2 (${targetW}px)`);
  }
}
writeFileSync(resolve(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
rmSync(tmp, { recursive: true, force: true });
console.log(`manifest: ${manifest.hi.length} textures per tier`);
