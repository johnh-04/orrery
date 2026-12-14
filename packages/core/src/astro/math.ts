/** Small float64 vector/matrix helpers used by the simulation (independent of Three.js). */

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

export type Vec3 = [number, number, number];
/** Row-major 3×3 matrix: m[r*3+c]. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export const v3 = (x = 0, y = 0, z = 0): Vec3 => [x, y, z];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: Vec3): Vec3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const wrap360 = (d: number): number => ((d % 360) + 360) % 360;
export const wrap180 = (d: number): number => {
  const w = wrap360(d);
  return w > 180 ? w - 360 : w;
};

export const mul = (a: Mat3, b: Mat3): Mat3 => {
  const r = new Array(9).fill(0) as Mat3;
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return r;
};
export const mulVec = (m: Mat3, v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
export const transpose = (m: Mat3): Mat3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

/** Active rotations (rotate a vector counter-clockwise by `deg` about the axis). */
export const rotX = (deg: number): Mat3 => {
  const c = Math.cos(deg * DEG),
    s = Math.sin(deg * DEG);
  return [1, 0, 0, 0, c, -s, 0, s, c];
};
export const rotZ = (deg: number): Mat3 => {
  const c = Math.cos(deg * DEG),
    s = Math.sin(deg * DEG);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
};

/** Unit vector from right ascension / declination (degrees). */
export const radec = (raDeg: number, decDeg: number): Vec3 => {
  const a = raDeg * DEG,
    d = decDeg * DEG;
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
};

/**
 * Body-fixed → ICRF rotation for a pole (α0, δ0) and prime meridian angle W (IAU/WGCCRE convention).
 * Columns are: body x (prime meridian on the equator), body y (90°E), body z (north pole).
 */
export const iauMatrix = (a0: number, d0: number, W: number): Mat3 =>
  mul(mul(rotZ(90 + a0), rotX(90 - d0)), rotZ(W));

/** Matrix whose columns are the given vectors. */
export const fromColumns = (x: Vec3, y: Vec3, z: Vec3): Mat3 => [
  x[0],
  y[0],
  z[0],
  x[1],
  y[1],
  z[1],
  x[2],
  y[2],
  z[2],
];

/** Mean obliquity of the J2000 ecliptic (IAU 2006), degrees. */
export const OBLIQUITY_J2000 = 23.4392794444;
/** ICRF (J2000 equatorial) → J2000 mean ecliptic. */
export const EQJ_TO_ECL: Mat3 = rotX(-OBLIQUITY_J2000);
export const ECL_TO_EQJ: Mat3 = rotX(OBLIQUITY_J2000);
/** Ecliptic north pole expressed in ICRF. */
export const ECLIPTIC_POLE: Vec3 = mulVec(ECL_TO_EQJ, [0, 0, 1]);

/** ICRF → galactic (IAU 1958 / Hipparcos realisation). */
export const EQJ_TO_GAL: Mat3 = [
  -0.0548755604162, -0.8734370902349, -0.4838350155487, 0.4941094278756, -0.44482962996,
  0.7469822444972, -0.867666149019, -0.1980763734312, 0.4559837761751,
];
