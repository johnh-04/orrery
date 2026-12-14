#!/usr/bin/env node
/**
 * Builds packages/core/public/data/{stars,names,constellations}.json from the d3-celestial data set
 * (BSD-3-Clause, © Olaf Frohn; stars.8.json is derived from the HYG database, i.e. Hipparcos +
 * Yale Bright Star + Gliese catalogues). Only stars to V = 6.5 are kept.
 *
 *   npm run stars
 *
 * stars.json  : flat array [raDeg, decDeg, mag, bv, ...] for every star to mag 6.5
 * names.json  : proper names of bright stars  { "<index>": "Sirius", ... }
 * constellations.json : { lines: [[[ra,dec],...],...], labels: [{ name, ra, dec }] }
 */
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = 'https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/';
const OUT = new URL('../packages/core/public/data/', import.meta.url);
mkdirSync(OUT, { recursive: true });

const get = async (f) => {
  const r = await fetch(BASE + f);
  if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
  return r.json();
};

const toRA = (lon) => (lon < 0 ? lon + 360 : lon);
const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

const stars = await get('stars.8.json');
const names = await get('starnames.json').catch(() => ({}));
const flat = [];
const starNames = {};
let i = 0;
for (const f of stars.features) {
  const mag = Number(f.properties.mag);
  if (!(mag <= 6.5)) continue;
  const [lon, lat] = f.geometry.coordinates;
  const bv = Number.isFinite(Number(f.properties.bv)) ? Number(f.properties.bv) : 0.6;
  flat.push(round(toRA(lon), 4), round(lat, 4), round(mag, 2), round(bv, 2));
  const n = names[f.id]?.name;
  if (n && mag < 2.6) starNames[i] = n;
  i++;
}
writeFileSync(new URL('stars.json', OUT), JSON.stringify(flat));
writeFileSync(new URL('names.json', OUT), JSON.stringify(starNames));

const lines = await get('constellations.lines.json');
const cons = await get('constellations.json');
const out = { lines: [], labels: [] };
for (const f of lines.features)
  for (const seg of f.geometry.coordinates)
    out.lines.push(seg.map(([l, b]) => [round(toRA(l), 3), round(b, 3)]));
for (const f of cons.features) {
  const [l, b] = f.geometry.coordinates;
  out.labels.push({
    name: f.properties.name ?? f.properties.en ?? f.id,
    ra: round(toRA(l), 2),
    dec: round(b, 2),
  });
}
writeFileSync(new URL('constellations.json', OUT), JSON.stringify(out));
console.log(
  `stars: ${i}, named: ${Object.keys(starNames).length}, line segments: ${out.lines.length}, labels: ${out.labels.length}`,
);
