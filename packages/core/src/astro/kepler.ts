import {
  DEG,
  RAD,
  type Vec3,
  type Mat3,
  cross,
  dot,
  len,
  norm,
  mulVec,
  fromColumns,
  radec,
  sub,
  wrap360,
} from './math';

/** Solve Kepler's equation M = E − e sin E for elliptic orbits (radians). */
export function solveKepler(M: number, e: number): number {
  M = Math.atan2(Math.sin(M), Math.cos(M));
  let E = e < 0.8 ? M : Math.PI * Math.sign(M || 1);
  for (let i = 0; i < 30; i++) {
    const f = E - e * Math.sin(E) - M;
    const dE = f / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-13) break;
  }
  return E;
}

export interface KeplerElements {
  /** semi-major axis, km */
  a: number;
  e: number;
  /** inclination, deg (to the reference plane) */
  i: number;
  /** longitude of ascending node, deg (measured in the reference plane from its x-axis) */
  node: number;
  /** argument of periapsis, deg */
  w: number;
  /** mean anomaly at epoch, deg */
  M0: number;
  /** epoch, TT days since J2000 */
  epoch: number;
  /** sidereal mean motion (rate of mean longitude), deg/day; retrograde orbits use i > 90° */
  n: number;
  /** apsidal precession period, years (0 = none); periapsis advances */
  Pw?: number;
  /** nodal precession period, years (0 = none); node regresses */
  Pnode?: number;
}

/** Position in the orbit's reference frame (x toward reference x-axis, z = reference pole), km. */
export function keplerPosition(el: KeplerElements, dTT: number): Vec3 {
  const dt = dTT - el.epoch;
  const years = dt / 365.25;
  // oblateness-driven precession: for prograde orbits the periapsis advances and the node regresses;
  // for retrograde orbits (i > 90°, e.g. Triton) the node advances in the reference frame
  const retro = el.i > 90 ? -1 : 1;
  const wDot = el.Pw ? 360 / el.Pw : 0; // deg/yr
  const nodeDot = el.Pnode ? (-retro * 360) / el.Pnode : 0; // deg/yr
  const w = (el.w + wDot * years) * DEG;
  const node = (el.node + nodeDot * years) * DEG;
  const i = el.i * DEG;
  // n is the sidereal mean motion (mean longitude rate), so the mean anomaly advances by n − ϖ̇
  const M = (el.M0 + (el.n - (wDot + nodeDot) / 365.25) * dt) * DEG;
  const E = solveKepler(M, el.e);
  const xv = el.a * (Math.cos(E) - el.e);
  const yv = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E);
  const cw = Math.cos(w),
    sw = Math.sin(w),
    cn = Math.cos(node),
    sn = Math.sin(node),
    ci = Math.cos(i),
    si = Math.sin(i);
  // perifocal → reference
  const x = (cn * cw - sn * sw * ci) * xv + (-cn * sw - sn * cw * ci) * yv;
  const y = (sn * cw + cn * sw * ci) * xv + (-sn * sw + cn * cw * ci) * yv;
  const z = sw * si * xv + cw * si * yv;
  return [x, y, z];
}

/**
 * Reference frame of a plane with pole (RA, Dec) in ICRF: x = ascending node of the plane on the
 * ICRF equator, z = pole. Returns the matrix reference → ICRF.
 */
export function planeFrame(poleRA: number, poleDec: number): Mat3 {
  const z = radec(poleRA, poleDec);
  let x = cross([0, 0, 1], z);
  if (len(x) < 1e-9) x = [1, 0, 0];
  x = norm(x);
  const y = cross(z, x);
  return fromColumns(x, y, z);
}

export function keplerICRF(el: KeplerElements, frame: Mat3, dTT: number): Vec3 {
  return mulVec(frame, keplerPosition(el, dTT));
}

export interface OsculatingElements {
  a: number;
  e: number;
  i: number;
  node: number;
  w: number;
  /** true anomaly, deg */
  nu: number;
  /** mean anomaly, deg */
  M: number;
  /** period, days (Infinity if unbound) */
  period: number;
  /** perifocal unit vectors in the input frame */
  P: Vec3;
  Q: Vec3;
  /** orbit normal */
  h: Vec3;
}

/**
 * Osculating elements from a state vector (km, km/s) about a centre with gravitational parameter
 * mu (km³/s²). The angles are measured in the frame of the vectors given.
 */
export function osculating(r: Vec3, v: Vec3, mu: number): OsculatingElements {
  const rl = len(r);
  const hv = cross(r, v);
  const h = len(hv);
  const ev = sub(
    [
      (v[1] * hv[2] - v[2] * hv[1]) / mu,
      (v[2] * hv[0] - v[0] * hv[2]) / mu,
      (v[0] * hv[1] - v[1] * hv[0]) / mu,
    ],
    [r[0] / rl, r[1] / rl, r[2] / rl],
  );
  const e = len(ev);
  const energy = dot(v, v) / 2 - mu / rl;
  const a = -mu / (2 * energy);
  const i = Math.acos(Math.max(-1, Math.min(1, hv[2] / h))) * RAD;
  const nv: Vec3 = [-hv[1], hv[0], 0];
  const nl = len(nv);
  let node = nl > 1e-12 ? Math.atan2(nv[1], nv[0]) * RAD : 0;
  node = wrap360(node);
  const hn = norm(hv);
  const P: Vec3 = e > 1e-10 ? norm(ev) : norm(r);
  const Q = cross(hn, P);
  let w = 0;
  if (nl > 1e-12 && e > 1e-10) {
    w = Math.acos(Math.max(-1, Math.min(1, dot(nv, ev) / (nl * e)))) * RAD;
    if (ev[2] < 0) w = 360 - w;
  }
  const nu = wrap360(Math.atan2(dot(r, Q), dot(r, P)) * RAD);
  let M = 0;
  if (e < 1) {
    const E = 2 * Math.atan(Math.sqrt((1 - e) / (1 + e)) * Math.tan((nu * DEG) / 2));
    M = wrap360((E - e * Math.sin(E)) * RAD);
  }
  const period = a > 0 ? (2 * Math.PI * Math.sqrt((a * a * a) / mu)) / 86400 : Infinity;
  return { a, e, i, node, w, nu, M, period, P, Q, h: hn };
}

/** Sample an osculating conic (elliptic) as points relative to its focus, in the input frame. */
export function sampleConic(el: OsculatingElements, n = 256): Float32Array {
  const out = new Float32Array(n * 3);
  const b = el.a * Math.sqrt(Math.max(0, 1 - el.e * el.e));
  for (let k = 0; k < n; k++) {
    const E = (k / (n - 1)) * Math.PI * 2;
    const x = el.a * (Math.cos(E) - el.e);
    const y = b * Math.sin(E);
    out[k * 3] = el.P[0] * x + el.Q[0] * y;
    out[k * 3 + 1] = el.P[1] * x + el.Q[1] * y;
    out[k * 3 + 2] = el.P[2] * x + el.Q[2] * y;
  }
  return out;
}

/** Elements from perihelion time (comets / distant dwarf planets), heliocentric. */
export function elementsFromPerihelion(o: {
  aAU: number;
  e: number;
  i: number;
  node: number;
  w: number;
  tpJD: number;
  muSun: number;
}): KeplerElements {
  const a = o.aAU * 149597870.7;
  const n = Math.sqrt(o.muSun / (a * a * a)) * 86400 * RAD; // deg/day
  const epoch = o.tpJD - 2451545.0;
  return { a, e: o.e, i: o.i, node: o.node, w: o.w, M0: 0, epoch, n };
}
