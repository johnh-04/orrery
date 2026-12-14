#!/usr/bin/env node
/**
 * Texture pipeline: source maps → two tiers of runtime textures.
 *
 *   npm run textures            # every source in assets/textures-src/
 *   npm run textures -- moon    # only keys containing "moon"
 *
 * Tiers
 *   hi  JPEG, 4096 px wide (8192 for Earth's day map) — desktop and tablets: sharp, no block artefacts
 *   lo  KTX2 / Basis ETC1S, 2048 px — phones: GPU-compressed, a fraction of the memory
 *
 * Sources: assets/textures-src/<key>.<jpg|png|tif>, equirectangular. The renderer's convention is
 * east-positive longitude with 0° at the centre of the image and north at the top; the per-key
 * corrections below bring each NASA/USGS product to it (see CREDITS.md for every source):
 *   ROLL     maps centred on 180° (Cassini/Schenk mosaics, New Horizons Pluto, USGS Galilean mosaics)
 *   DESAT    Schenk 2014 "enhanced colour" mosaics (and the over-saturated Saturn map), pulled back toward grey
 *   GAPS     unimaged regions (black in the source) filled with the map's mean colour, feathered
 *   earth_night  city lights extracted from the Black Marble (dim land removed, warm tint)
 *   earth_spec   ocean mask derived from earth_day when no source exists
 *
 * Output: packages/core/public/textures/{hi,lo}/ + textures/manifest.json
 */
import sharp from 'sharp';
import { existsSync, mkdirSync, readdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { dirname, resolve, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeToKTX2 } from 'ktx2-encoder';

sharp.cache(false);
sharp.concurrency(2);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = resolve(root, 'assets/textures-src');
const OUT = resolve(root, 'packages/core/public/textures');
const filter = process.argv[2];

const HI_WIDTH = (k) => (k === 'earth_day' ? 8192 : 4096);
const LO_WIDTH = 2048;
const LINEAR = (k) => k.endsWith('_spec') || k.endsWith('_clouds');
const ROLL = new Set([
  'pluto_day',
  'iapetus_day',
  'mimas_day',
  'enceladus_day',
  'tethys_day',
  'dione_day',
  'rhea_day',
  'triton_day',
  'europa_day',
  'ganymede_day',
  'callisto_day',
]);
// saturn_day: the NASA 3D Resources map is strongly over-saturated; real Saturn is a pale beige
const DESAT = {
  saturn_day: 0.65,
  mimas_day: 0.5,
  enceladus_day: 0.5,
  tethys_day: 0.5,
  dione_day: 0.5,
  rhea_day: 0.5,
  iapetus_day: 0.5,
  triton_day: 0.5,
};
const GAPS = {
  pluto_day: 12,
  mercury_day: 8,
  europa_day: 8,
  ganymede_day: 8,
  callisto_day: 8,
  triton_day: 10,
  miranda_day: 10,
  ariel_day: 10,
  umbriel_day: 10,
  titania_day: 10,
  oberon_day: 10,
};

if (!existsSync(SRC)) {
  console.error(`No sources: create ${SRC} (see CREDITS.md).`);
  process.exit(1);
}

const pot = (w) => 2 ** Math.ceil(Math.log2(w));

/** Decode a source to RGBA at `width` (2:1), applying the per-key corrections. */
async function load(key, file, width) {
  const meta = await sharp(file, { limitInputPixels: false }).metadata();
  const w = Math.min(width, pot(meta.width));
  const h = w / 2;
  let { data } = await sharp(file, { limitInputPixels: false })
    .resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
    .toColourspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (key === 'earth_night') {
    for (let i = 0; i < data.length; i += 4) {
      const l = (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) / 255;
      const v = Math.max(0, Math.min(1, (l - 0.2) / 0.5));
      data[i] = 255 * v;
      data[i + 1] = 205 * v;
      data[i + 2] = 130 * v;
    }
  }
  if (DESAT[key]) {
    const k = DESAT[key];
    for (let i = 0; i < data.length; i += 4) {
      const l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      for (let c = 0; c < 3; c++) data[i + c] = data[i + c] + (l - data[i + c]) * k;
    }
  }
  if (GAPS[key] !== undefined) {
    const floor = GAPS[key] * 3;
    let r = 0,
      g = 0,
      b = 0,
      n = 0;
    for (let i = 0; i < data.length; i += 4)
      if (data[i] + data[i + 1] + data[i + 2] > floor) {
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
        n++;
      }
    r /= n;
    g /= n;
    b /= n;
    for (let i = 0; i < data.length; i += 4) {
      const t = Math.min(1, (data[i] + data[i + 1] + data[i + 2]) / (floor * 2));
      data[i] = data[i] * t + r * (1 - t);
      data[i + 1] = data[i + 1] * t + g * (1 - t);
      data[i + 2] = data[i + 2] * t + b * (1 - t);
    }
  }
  if (ROLL.has(key)) {
    const rolled = Buffer.alloc(data.length);
    const row = w * 4,
      half = (w / 2) * 4;
    for (let y = 0; y < h; y++) {
      const o = y * row;
      data.copy(rolled, o + half, o, o + half);
      data.copy(rolled, o, o + half, o + row);
    }
    data = rolled;
  }
  return { data, width: w, height: h };
}

/** Ocean mask from a Blue Marble day map: dark, blue-dominant pixels. */
function specFromDay(day) {
  const out = Buffer.alloc(day.data.length);
  for (let i = 0; i < day.data.length; i += 4) {
    const [r, g, b] = [day.data[i], day.data[i + 1], day.data[i + 2]];
    const water = b > r * 1.1 && b >= g * 0.9 && r + g + b < 300 ? 255 : 0;
    out[i] = out[i + 1] = out[i + 2] = water;
    out[i + 3] = 255;
  }
  return { data: out, width: day.width, height: day.height };
}

const raw = (img) =>
  sharp(img.data, {
    raw: { width: img.width, height: img.height, channels: 4 },
    limitInputPixels: false,
  });

async function writeHi(key, img) {
  const w = Math.min(HI_WIDTH(key), img.width);
  mkdirSync(resolve(OUT, 'hi'), { recursive: true });
  const out = resolve(OUT, 'hi', `${key}.jpg`);
  let s = raw(img)
    .resize(w, w / 2, { kernel: 'lanczos3' })
    .removeAlpha();
  if (LINEAR(key)) s = s.greyscale();
  await s
    .jpeg({ quality: LINEAR(key) ? 85 : 90, mozjpeg: true, chromaSubsampling: '4:4:4' })
    .toFile(out);
  return { w, bytes: readFileSync(out).length };
}

async function writeLo(key, img) {
  const w = Math.min(LO_WIDTH, img.width);
  const png = await raw(img)
    .resize(w, w / 2, { kernel: 'lanczos3' })
    .png({ compressionLevel: 1 })
    .toBuffer();
  mkdirSync(resolve(OUT, 'lo'), { recursive: true });
  const out = resolve(OUT, 'lo', `${key}.ktx2`);
  const ktx = await encodeToKTX2(new Uint8Array(png), {
    isUASTC: false,
    qualityLevel: 220,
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
  return { w, bytes: ktx.length };
}

const manifestPath = resolve(OUT, 'manifest.json');
const manifest = { formats: { hi: 'jpg', lo: 'ktx2' }, hi: [], lo: [] };
if (filter && existsSync(manifestPath)) {
  const prev = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.hi = prev.hi ?? [];
  manifest.lo = prev.lo ?? [];
}
if (!filter)
  for (const t of ['hi', 'lo']) rmSync(resolve(OUT, t), { recursive: true, force: true });

const files = readdirSync(SRC).filter((f) =>
  ['.jpg', '.jpeg', '.png', '.tif', '.tiff'].includes(extname(f).toLowerCase()),
);
const jobs = files.map((f) => ({ key: basename(f, extname(f)), file: resolve(SRC, f) }));
const dayFile = jobs.find((j) => j.key === 'earth_day')?.file;
if (dayFile && !jobs.some((j) => j.key === 'earth_spec'))
  jobs.push({ key: 'earth_spec', derivedFrom: dayFile });

for (const job of jobs) {
  if (filter && !job.key.includes(filter)) continue;
  const t0 = Date.now();
  const img = job.derivedFrom
    ? specFromDay(await load('earth_day', job.derivedFrom, 4096))
    : await load(job.key, job.file, HI_WIDTH(job.key));
  const hi = await writeHi(job.key, img);
  const lo = await writeLo(job.key, img);
  for (const t of ['hi', 'lo']) if (!manifest[t].includes(job.key)) manifest[t].push(job.key);
  console.log(
    `${job.key.padEnd(16)} hi ${hi.w}px ${(hi.bytes / 1e6).toFixed(2)} MB · lo ${lo.w}px ${(lo.bytes / 1e6).toFixed(2)} MB (${((Date.now() - t0) / 1000).toFixed(0)} s)`,
  );
}
manifest.hi.sort();
manifest.lo.sort();
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`manifest: ${manifest.hi.length} textures per tier`);
