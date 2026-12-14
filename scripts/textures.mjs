#!/usr/bin/env node
/**
 * Texture pipeline: source maps → KTX2 (Basis Universal ETC1S + mipmaps) in two tiers.
 *
 *   npm run textures            # all sources in assets/textures-src/
 *   npm run textures -- moon    # only keys containing "moon"
 *
 * Sources: assets/textures-src/<key>.<jpg|png|tif> — equirectangular, longitude 0 at the centre
 * (see CREDITS.md for where each one comes from). Derived maps:
 *   earth_spec   ← computed from earth_day (white = ocean) when no earth_spec source exists
 *   earth_night  ← city lights extracted from the Black Marble (the dim land is removed)
 *   partial maps (Voyager coverage: Uranian moons, Triton) → unmapped black areas are filled with the
 *                 mean surface colour, so they look neutral instead of black
 * Output: packages/core/public/textures/{hi,lo}/<key>.ktx2 + textures/manifest.json
 * "hi" = 4K (8K for Earth when toktx is installed), desktop; "lo" = 2K (phones).
 *
 * Encoder: KTX-Software's `toktx` when installed, otherwise the bundled WASM encoder (ktx2-encoder).
 */
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, resolve, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

sharp.cache(false);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = resolve(root, 'assets/textures-src');
const OUT = resolve(root, 'packages/core/public/textures');
const filter = process.argv[2];
const LINEAR = (k) => k.endsWith('_spec') || k.endsWith('_clouds');
const PARTIAL = new Set([
  'miranda_day',
  'ariel_day',
  'umbriel_day',
  'titania_day',
  'oberon_day',
  'triton_day',
]);

let toktx = false;
try {
  execFileSync('toktx', ['--version'], { stdio: 'ignore' });
  toktx = true;
} catch {
  /* fall back to WASM */
}
const { encodeToKTX2 } = toktx ? {} : await import('ktx2-encoder');
// the WASM encoder accepts at most ~12 Mpix, so 8K Earth maps need toktx
const MAX = { hi: (k) => (k.startsWith('earth_') && toktx ? 8192 : 4096), lo: () => 2048 };

if (!existsSync(SRC)) {
  console.error(`No sources: create ${SRC} (see CREDITS.md).`);
  process.exit(1);
}

/** Returns raw RGBA for a key, applying the derivations described above. */
async function load(key, file) {
  const img = sharp(file, { limitInputPixels: false });
  if (key === 'earth_night') {
    // keep only the lights: luminance above the land glow, warm sodium tint
    const { data, info } = await img.removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const out = Buffer.alloc(info.width * info.height * 4);
    for (let i = 0, j = 0; i < data.length; i += 3, j += 4) {
      const l = (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) / 255;
      const v = Math.max(0, Math.min(1, (l - 0.22) / 0.55));
      out[j] = 255 * v;
      out[j + 1] = 200 * v;
      out[j + 2] = 120 * v;
      out[j + 3] = 255;
    }
    return { data: out, width: info.width, height: info.height };
  }
  const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (PARTIAL.has(key)) {
    let r = 0,
      g = 0,
      b = 0,
      n = 0;
    for (let i = 0; i < data.length; i += 4)
      if (data[i] + data[i + 1] + data[i + 2] > 30) {
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
        n++;
      }
    r /= n;
    g /= n;
    b /= n;
    for (let i = 0; i < data.length; i += 4) {
      const s = data[i] + data[i + 1] + data[i + 2];
      const t = Math.min(1, s / 30); // soft blend at the coverage edge
      data[i] = data[i] * t + r * (1 - t);
      data[i + 1] = data[i + 1] * t + g * (1 - t);
      data[i + 2] = data[i + 2] * t + b * (1 - t);
    }
  }
  return { data, width: info.width, height: info.height };
}

/** Ocean mask from a Blue Marble day map: dark, blue-dominant pixels. */
function specFromDay(day) {
  const out = Buffer.alloc(day.width * day.height * 4);
  for (let i = 0; i < day.data.length; i += 4) {
    const [r, g, b] = [day.data[i], day.data[i + 1], day.data[i + 2]];
    const water = b > r * 1.15 && b > g * 0.95 && r + g + b < 330 ? 255 : 0;
    out[i] = out[i + 1] = out[i + 2] = water;
    out[i + 3] = 255;
  }
  return { data: out, width: day.width, height: day.height };
}

async function encode(key, rgba, tier) {
  // power-of-two sizes (2:1): block-compressed GPU formats need multiples of 4, and mipmaps stay clean
  const pot = 2 ** Math.ceil(Math.log2(rgba.width));
  const w = Math.min(MAX[tier](key), pot);
  const h = w / 2;
  const png = await sharp(rgba.data, {
    raw: { width: rgba.width, height: rgba.height, channels: 4 },
    limitInputPixels: false,
  })
    .resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
    .png({ compressionLevel: 1 })
    .toBuffer();
  mkdirSync(resolve(OUT, tier), { recursive: true });
  const out = resolve(OUT, tier, `${key}.ktx2`);
  if (toktx) {
    const tmp = resolve(tmpdir(), `orrery-${key}-${tier}.png`);
    writeFileSync(tmp, png);
    execFileSync(
      'toktx',
      [
        '--t2',
        '--encode',
        'etc1s',
        '--clevel',
        '2',
        '--qlevel',
        '160',
        '--genmipmap',
        '--assign_oetf',
        LINEAR(key) ? 'linear' : 'srgb',
        out,
        tmp,
      ],
      { stdio: 'inherit' },
    );
  } else {
    const ktx = await encodeToKTX2(new Uint8Array(png), {
      isUASTC: false,
      qualityLevel: 160,
      compressionLevel: 2,
      generateMipmap: true,
      isSetKTX2SRGBTransferFunc: !LINEAR(key),
      isPerceptual: !LINEAR(key),
      imageDecoder: async (buf) => {
        const { data, info } = await sharp(buf)
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        return { data: new Uint8Array(data), width: info.width, height: info.height };
      },
    });
    writeFileSync(out, ktx);
  }
  return { w, bytes: readFileSync(out).length };
}

const manifestPath = resolve(OUT, 'manifest.json');
const manifest = existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, 'utf8'))
  : { hi: [], lo: [] };
const add = (tier, key) => {
  if (!manifest[tier].includes(key)) manifest[tier].push(key);
};

const files = readdirSync(SRC).filter((f) =>
  ['.jpg', '.jpeg', '.png', '.tif', '.tiff'].includes(extname(f).toLowerCase()),
);
const jobs = files.map((f) => ({ key: basename(f, extname(f)), file: resolve(SRC, f) }));
if (jobs.some((j) => j.key === 'earth_day') && !jobs.some((j) => j.key === 'earth_spec'))
  jobs.push({ key: 'earth_spec', derived: 'earth_day' });

for (const job of jobs) {
  if (filter && !job.key.includes(filter)) continue;
  const t0 = Date.now();
  const rgba = job.derived
    ? specFromDay(
        await load(
          'earth_day',
          resolve(
            SRC,
            files.find((f) => f.startsWith('earth_day')),
          ),
        ),
      )
    : await load(job.key, job.file);
  for (const tier of ['hi', 'lo']) {
    const r = await encode(job.key, rgba, tier);
    add(tier, job.key);
    console.log(`${tier}/${job.key}.ktx2  ${r.w}px  ${(r.bytes / 1e6).toFixed(2)} MB`);
  }
  console.log(`  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
manifest.hi.sort();
manifest.lo.sort();
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`manifest: ${manifest.hi.length} textures per tier`);
