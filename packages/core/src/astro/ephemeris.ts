import * as Astronomy from 'astronomy-engine';
import { BODIES, BODY_MAP, type BodyDef } from './bodies';
import { keplerICRF, keplerPosition, planeFrame } from './kepler';
import {
  ECL_TO_EQJ,
  type Mat3,
  type Vec3,
  add,
  iauMatrix,
  mulVec,
  norm,
  cross,
  sub,
  len,
  fromColumns,
  scale,
  radec,
} from './math';
import { makeSimTime, type SimTime } from './time';

export const KM_PER_AU = Astronomy.KM_PER_AU;
const au = (v: { x: number; y: number; z: number }): Vec3 => [
  v.x * KM_PER_AU,
  v.y * KM_PER_AU,
  v.z * KM_PER_AU,
];

export interface Orientation {
  /** body-fixed → ICRF */
  m: Mat3;
  /** north pole RA/Dec (deg) and prime-meridian angle W (deg) */
  poleRA: number;
  poleDec: number;
  W: number;
}

export interface BodyState {
  def: BodyDef;
  /** heliocentric position in ICRF/J2000, km (geometric, at TT of the simulation time) */
  pos: Vec3;
  orient: Orientation;
}

const planeCache = new Map<string, Mat3>();
function referencePlane(def: BodyDef): Mat3 {
  const cached = planeCache.get(def.id);
  if (cached) return cached;
  if (def.ephem.kind !== 'kepler') throw new Error('not a kepler body');
  const p = def.ephem.plane;
  let m: Mat3;
  if (p.type === 'laplace') m = planeFrame(p.ra, p.dec);
  else if (p.type === 'ecliptic') m = ECL_TO_EQJ;
  else {
    const axis = Astronomy.RotationAxis(
      parentAEBody(def.parent!),
      Astronomy.MakeTime(new Date(Date.UTC(2000, 0, 1, 12))),
    );
    m = p.flip ? planeFrame(axis.ra * 15 + 180, -axis.dec) : planeFrame(axis.ra * 15, axis.dec);
  }
  planeCache.set(def.id, m);
  return m;
}

function parentAEBody(id: string): Astronomy.Body {
  const d = BODY_MAP.get(id)!;
  if (d.ephem.kind === 'helio') return d.ephem.body;
  throw new Error(`Parent ${id} has no astronomy-engine body`);
}

/** Position of one body relative to its parent (km, ICRF). Heliocentric for top-level bodies. */
export function relativePosition(def: BodyDef, t: SimTime): Vec3 {
  const e = def.ephem;
  switch (e.kind) {
    case 'sun':
      return [0, 0, 0];
    case 'helio':
      return au(Astronomy.HelioVector(e.body, t.astro));
    case 'moon':
      return au(Astronomy.GeoMoon(t.astro));
    case 'jovian':
      return au(Astronomy.JupiterMoons(t.astro)[e.key]);
    case 'kepler':
      return keplerICRF(e.el, referencePlane(def), t.d);
    case 'helioKepler':
      return mulVec(ECL_TO_EQJ, keplerPosition(e.el, t.d));
  }
}

/** Heliocentric ICRF position, km. */
export function heliocentric(def: BodyDef, t: SimTime, cache?: Map<string, Vec3>): Vec3 {
  const hit = cache?.get(def.id);
  if (hit) return hit;
  let p = relativePosition(def, t);
  if (def.parent && def.parent !== 'sun')
    p = add(heliocentric(BODY_MAP.get(def.parent)!, t, cache), p);
  cache?.set(def.id, p);
  return p;
}

/** Velocity relative to the parent, km/s (central difference). */
export function relativeVelocity(def: BodyDef, utcMs: number): Vec3 {
  const h = 30_000;
  const a = relativePosition(def, makeSimTime(utcMs - h));
  const b = relativePosition(def, makeSimTime(utcMs + h));
  return scale(sub(b, a), 1 / ((2 * h) / 1000));
}

export function orientation(def: BodyDef, t: SimTime, relPos?: Vec3, relVel?: Vec3): Orientation {
  const r = def.rotation;
  switch (r.kind) {
    case 'ae': {
      const axis = Astronomy.RotationAxis(aeBodyOf(def), t.astro);
      const a0 = axis.ra * 15;
      return {
        m: iauMatrix(a0, axis.dec, axis.spin),
        poleRA: a0,
        poleDec: axis.dec,
        W: ((axis.spin % 360) + 360) % 360,
      };
    }
    case 'earth':
      return earthOrientation(t);
    case 'iau': {
      const { a0, d0, W } = r.f(t.d, t.T);
      return { m: iauMatrix(a0, d0, W), poleRA: a0, poleDec: d0, W: ((W % 360) + 360) % 360 };
    }
    case 'spin': {
      let ra: number, dec: number;
      if (r.pole === 'orbit') {
        const p = relPos ?? relativePosition(def, t);
        const v = relVel ?? relativeVelocity(def, t.utcMs);
        const hn = norm(cross(p, v));
        ra = (Math.atan2(hn[1], hn[0]) * 180) / Math.PI;
        dec = (Math.asin(hn[2]) * 180) / Math.PI;
      } else {
        ra = r.pole.ra;
        dec = r.pole.dec;
      }
      const W = r.W0 + r.rate * t.d;
      return {
        m: iauMatrix(ra, dec, W),
        poleRA: (ra + 360) % 360,
        poleDec: dec,
        W: ((W % 360) + 360) % 360,
      };
    }
  }
}

function aeBodyOf(def: BodyDef): Astronomy.Body {
  if (def.id === 'sun') return Astronomy.Body.Sun;
  if (def.id === 'moon') return Astronomy.Body.Moon;
  if (def.ephem.kind === 'helio') return def.ephem.body;
  throw new Error(`No astronomy-engine rotation for ${def.id}`);
}

/**
 * Earth's body-fixed (ITRS, ignoring polar motion) → ICRF: rotate by Greenwich apparent sidereal
 * time into the true equator & equinox of date, then precession–nutation back to J2000/ICRF.
 */
export function earthOrientation(t: SimTime): Orientation {
  const gast = Astronomy.SiderealTime(t.astro) * 15;
  const rot = Astronomy.Rotation_EQD_EQJ(t.astro);
  const g = gast * (Math.PI / 180);
  const col = (x: number, y: number, z: number): Vec3 => {
    const v = Astronomy.RotateVector(rot, new Astronomy.Vector(x, y, z, t.astro));
    return [v.x, v.y, v.z];
  };
  const X = col(Math.cos(g), Math.sin(g), 0);
  const Y = col(-Math.sin(g), Math.cos(g), 0);
  const Z = col(0, 0, 1);
  const m = fromColumns(X, Y, Z);
  const poleRA = ((Math.atan2(Z[1], Z[0]) * 180) / Math.PI + 360) % 360;
  const poleDec = (Math.asin(Z[2]) * 180) / Math.PI;
  // W: angle of the prime meridian from the ascending node of the equator on the ICRF equator
  const node = norm(cross([0, 0, 1], Z));
  const q = cross(Z, node);
  const W =
    ((Math.atan2(
      X[0] * q[0] + X[1] * q[1] + X[2] * q[2],
      X[0] * node[0] + X[1] * node[1] + X[2] * node[2],
    ) *
      180) /
      Math.PI +
      360) %
    360;
  return { m, poleRA, poleDec, W };
}

/** Evaluate every body at one instant. */
export function computeSystem(t: SimTime): Map<string, BodyState> {
  const cache = new Map<string, Vec3>();
  const out = new Map<string, BodyState>();
  for (const def of BODIES) {
    const pos = heliocentric(def, t, cache);
    out.set(def.id, { def, pos, orient: orientation(def, t) });
  }
  return out;
}

/** Planetocentric latitude/longitude (deg, east-positive) of an ICRF direction as seen from a body. */
export function subPoint(orient: Orientation, dirICRF: Vec3): { lat: number; lon: number } {
  const m = orient.m;
  // inverse rotation = transpose
  const x = m[0] * dirICRF[0] + m[3] * dirICRF[1] + m[6] * dirICRF[2];
  const y = m[1] * dirICRF[0] + m[4] * dirICRF[1] + m[7] * dirICRF[2];
  const z = m[2] * dirICRF[0] + m[5] * dirICRF[1] + m[8] * dirICRF[2];
  const l = Math.hypot(x, y, z);
  return { lat: (Math.asin(z / l) * 180) / Math.PI, lon: (Math.atan2(y, x) * 180) / Math.PI };
}

/** Sub-solar point of a body (geometric). */
export function subSolar(state: BodyState): { lat: number; lon: number } {
  return subPoint(state.orient, sub([0, 0, 0], state.pos));
}

export const distance = (a: Vec3, b: Vec3): number => len(sub(a, b));
export const poleVector = (o: Orientation): Vec3 => radec(o.poleRA, o.poleDec);
