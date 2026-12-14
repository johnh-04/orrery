import * as THREE from 'three';

/**
 * Unit sphere in body-fixed axes: +Z = north pole, +X = prime meridian (lon 0), +Y = 90° E.
 * UVs follow equirectangular maps centred on longitude 0 (u = 0 at 180° W) with v = 0 at the NORTH pole:
 * textures are uploaded without a Y flip (KTX2 cannot be flipped on upload), so image row 0 — the
 * top of the map, north — is v = 0.
 * Scale the mesh by the body's semi-axes to get an ellipsoid.
 */
export function bodySphere(segments: number): THREE.BufferGeometry {
  const lonSeg = segments;
  const latSeg = Math.max(8, Math.round(segments / 2));
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= latSeg; j++) {
    const v = j / latSeg;
    const lat = (v - 0.5) * Math.PI;
    for (let i = 0; i <= lonSeg; i++) {
      const u = i / lonSeg;
      const lon = (u - 0.5) * Math.PI * 2;
      const x = Math.cos(lat) * Math.cos(lon);
      const y = Math.cos(lat) * Math.sin(lon);
      const z = Math.sin(lat);
      pos.push(x, y, z);
      nor.push(x, y, z);
      uv.push(u, 1 - v);
    }
  }
  const row = lonSeg + 1;
  for (let j = 0; j < latSeg; j++)
    for (let i = 0; i < lonSeg; i++) {
      const a = j * row + i,
        b = a + 1,
        c = a + row,
        d = c + 1;
      if (j !== 0) idx.push(a, b, d);
      if (j !== latSeg - 1) idx.push(a, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** Annulus in the body's equatorial plane (XY), radii in km. */
export function ringGeometry(inner: number, outer: number, segments = 256): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(inner, outer, segments, 4);
  g.computeBoundingSphere();
  return g;
}

/** Cache so every body of a quality level shares geometry. */
const cache = new Map<number, THREE.BufferGeometry>();
export function sharedSphere(segments: number): THREE.BufferGeometry {
  let g = cache.get(segments);
  if (!g) cache.set(segments, (g = bodySphere(segments)));
  return g;
}
