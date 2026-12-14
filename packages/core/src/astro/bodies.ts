/**
 * Body catalogue: physical data, ephemeris source, rotation model and presentation hints.
 *
 * Physical data: NASA/NSSDCA planetary fact sheets and JPL SSD physical parameters.
 * Satellite mean elements: JPL SSD "Planetary Satellite Mean Elements" (epoch 2000-01-01.5 TDB unless
 * noted) — mean elements, accurate to roughly a degree, NOT a substitute for a full ephemeris.
 * Small-body osculating elements: JPL Small-Body Database (SBDB).
 * Rotation: IAU WGCCRE 2009/2015 reports (Archinal et al.), via astronomy-engine where it supports
 * the body, otherwise implemented below.
 */
import { Body as AEBody } from 'astronomy-engine';
import { DEG } from './math';
import type { KeplerElements } from './kepler';

export type Category = 'star' | 'planet' | 'dwarf' | 'moon' | 'comet';

export type EphemerisSpec =
  | { kind: 'sun' }
  | { kind: 'helio'; body: AEBody }
  | { kind: 'moon' }
  | { kind: 'jovian'; key: 'io' | 'europa' | 'ganymede' | 'callisto' }
  /** satellite mean elements relative to the parent */
  | {
      kind: 'kepler';
      el: KeplerElements;
      /** reference plane: Laplace plane pole, the parent's equator at J2000, or the J2000 ecliptic */
      plane:
        | { type: 'laplace'; ra: number; dec: number }
        /** parent's IAU equator at J2000; `flip` uses the rotational (right-hand) pole, as for Uranus */
        | { type: 'equator'; flip?: boolean }
        | { type: 'ecliptic' };
    }
  /** heliocentric elements referred to the J2000 ecliptic */
  | { kind: 'helioKepler'; el: KeplerElements };

export interface IAUAngles {
  a0: number;
  d0: number;
  W: number;
}

export type RotationSpec =
  | { kind: 'ae' } // astronomy-engine RotationAxis (IAU 2015)
  | { kind: 'earth' } // precession–nutation + Greenwich apparent sidereal time
  | { kind: 'iau'; f: (d: number, T: number) => IAUAngles }
  /** uniform spin about a fixed pole; pole 'orbit' = normal of the current orbit (pole unknown) */
  | { kind: 'spin'; pole: { ra: number; dec: number } | 'orbit'; W0: number; rate: number };

export interface Procedural {
  style:
    | 'sun'
    | 'rocky'
    | 'cratered'
    | 'earth'
    | 'gas'
    | 'ice-giant'
    | 'volcanic'
    | 'icy'
    | 'venus'
    | 'mars'
    | 'titan'
    | 'comet';
  colors: [string, string, string];
  seed: number;
}

export interface BodyDef {
  id: string;
  name: string;
  category: Category;
  parent?: string;
  /** mean radius, km */
  radius: number;
  /** semi-axes (x along prime meridian, y, z = pole), km — omit for spheres */
  axes?: [number, number, number];
  /** kg */
  mass: number;
  /** km³/s² */
  gm: number;
  /** Bond/geometric albedo (geometric where known) */
  albedo: number;
  ephem: EphemerisSpec;
  rotation: RotationSpec;
  /** Sidereal rotation period, hours (negative = retrograde) — informative */
  rotationHours: number;
  /** obliquity to orbit, deg — informative */
  tilt: number;
  temperature: string;
  atmosphere: string;
  facts: string[];
  /** texture slots available as KTX2 files (see scripts/textures.mjs) */
  textures?: { day?: boolean; night?: boolean; clouds?: boolean; spec?: boolean; rings?: boolean };
  procedural: Procedural;
  atmosphereShell?: { color: [number, number, number]; strength: number; height: number };
  rings?: { inner: number; outer: number; style: 'saturn' | 'uranus' | 'neptune' };
  /** keyboard shortcut 1–8 */
  key?: number;
}

const MU_SUN = 132712440041.93938;
export const SUN_GM = MU_SUN;
const J2000_EPOCH = 0;

// ---------- IAU WGCCRE rotation models for satellites (d = TDB days, T = centuries) ----------
const s = (deg: number) => Math.sin(deg * DEG);
const c = (deg: number) => Math.cos(deg * DEG);

const marsM = (d: number, T: number) => ({
  M1: 169.51 - 0.435764 * d,
  M2: 192.93 + 1128.40967 * d + 8.864 * T * T,
  M3: 53.47 - 0.018151 * d,
});
const jupJ = (T: number) => ({
  J1: 73.32 + 91472.9 * T,
  J3: 283.9 + 4850.7 * T,
  J4: 355.8 + 1191.3 * T,
  J5: 119.9 + 262.1 * T,
  J6: 229.8 + 64.3 * T,
  J7: 352.25 + 2382.6 * T,
  J8: 113.35 + 6070.0 * T,
});
const satS = (T: number) => ({
  S3: 177.4 - 36505.5 * T,
  S4: 300.0 - 7225.9 * T,
  S5: 316.45 + 506.2 * T,
  S6: 345.2 - 1016.3 * T,
});
const uraU = (T: number) => ({
  U11: 102.23 - 2024.22 * T,
  U12: 316.41 + 2863.96 * T,
  U13: 304.01 - 51.94 * T,
  U14: 308.71 - 93.17 * T,
  U15: 340.82 - 75.32 * T,
  U16: 259.14 - 504.81 * T,
});

const ROT = {
  phobos: (d: number, T: number): IAUAngles => {
    const { M1, M2 } = marsM(d, T);
    return {
      a0: 317.68 - 0.108 * T + 1.79 * s(M1),
      d0: 52.9 - 0.061 * T - 1.08 * c(M1),
      W: 35.06 + 1128.844585 * d + 8.864 * T * T - 1.42 * s(M1) - 0.78 * s(M2),
    };
  },
  deimos: (d: number, T: number): IAUAngles => {
    const { M3 } = marsM(d, T);
    return {
      a0: 316.65 - 0.108 * T + 2.98 * s(M3),
      d0: 53.52 - 0.061 * T - 1.78 * c(M3),
      W: 79.41 + 285.161897 * d - 0.52 * T * T - 2.58 * s(M3) + 0.19 * c(M3),
    };
  },
  amalthea: (d: number, T: number): IAUAngles => {
    const { J1 } = jupJ(T);
    return {
      a0: 268.05 - 0.009 * T - 0.84 * s(J1) + 0.01 * s(2 * J1),
      d0: 64.49 + 0.003 * T - 0.36 * c(J1),
      W: 231.67 + 722.631456 * d + 0.76 * s(J1) - 0.01 * s(2 * J1),
    };
  },
  io: (d: number, T: number): IAUAngles => {
    const { J3, J4 } = jupJ(T);
    return {
      a0: 268.05 - 0.009 * T + 0.094 * s(J3) + 0.024 * s(J4),
      d0: 64.5 + 0.003 * T + 0.04 * c(J3) + 0.011 * c(J4),
      W: 200.39 + 203.4889538 * d - 0.085 * s(J3) - 0.022 * s(J4),
    };
  },
  europa: (d: number, T: number): IAUAngles => {
    const { J4, J5, J6, J7 } = jupJ(T);
    return {
      a0: 268.08 - 0.009 * T + 1.086 * s(J4) + 0.06 * s(J5) + 0.015 * s(J6) + 0.009 * s(J7),
      d0: 64.51 + 0.003 * T + 0.468 * c(J4) + 0.026 * c(J5) + 0.007 * c(J6) + 0.002 * c(J7),
      W: 36.022 + 101.3747235 * d - 0.98 * s(J4) - 0.054 * s(J5) - 0.014 * s(J6) - 0.008 * s(J7),
    };
  },
  ganymede: (d: number, T: number): IAUAngles => {
    const { J4, J5, J6 } = jupJ(T);
    return {
      a0: 268.2 - 0.009 * T - 0.037 * s(J4) + 0.431 * s(J5) + 0.091 * s(J6),
      d0: 64.57 + 0.003 * T - 0.016 * c(J4) + 0.186 * c(J5) + 0.039 * c(J6),
      W: 44.064 + 50.3176081 * d + 0.033 * s(J4) - 0.389 * s(J5) - 0.082 * s(J6),
    };
  },
  callisto: (d: number, T: number): IAUAngles => {
    const { J5, J6, J8 } = jupJ(T);
    return {
      a0: 268.72 - 0.009 * T - 0.068 * s(J5) + 0.59 * s(J6) + 0.01 * s(J8),
      d0: 64.83 + 0.003 * T - 0.029 * c(J5) + 0.254 * c(J6) - 0.004 * c(J8),
      W: 259.51 + 21.5710715 * d + 0.061 * s(J5) - 0.533 * s(J6) - 0.009 * s(J8),
    };
  },
  mimas: (d: number, T: number): IAUAngles => {
    const { S3, S5 } = satS(T);
    return {
      a0: 40.66 - 0.036 * T + 13.56 * s(S3),
      d0: 83.52 - 0.004 * T - 1.53 * c(S3),
      W: 333.46 + 381.994555 * d - 13.48 * s(S3) - 44.85 * s(S5),
    };
  },
  enceladus: (d: number, T: number): IAUAngles => ({
    a0: 40.66 - 0.036 * T,
    d0: 83.52 - 0.004 * T,
    W: 6.32 + 262.7318996 * d,
  }),
  tethys: (d: number, T: number): IAUAngles => {
    const { S4, S5 } = satS(T);
    return {
      a0: 40.66 - 0.036 * T + 9.66 * s(S4),
      d0: 83.52 - 0.004 * T - 1.09 * c(S4),
      W: 8.95 + 190.6979085 * d - 9.6 * s(S4) + 2.23 * s(S5),
    };
  },
  dione: (d: number, T: number): IAUAngles => ({
    a0: 40.66 - 0.036 * T,
    d0: 83.52 - 0.004 * T,
    W: 357.6 + 131.5349316 * d,
  }),
  rhea: (d: number, T: number): IAUAngles => {
    const { S6 } = satS(T);
    return {
      a0: 40.38 - 0.036 * T + 3.1 * s(S6),
      d0: 83.55 - 0.004 * T - 0.35 * c(S6),
      W: 235.16 + 79.6900478 * d - 3.08 * s(S6),
    };
  },
  titan: (d: number): IAUAngles => ({ a0: 39.4827, d0: 83.4279, W: 186.5855 + 22.5769768 * d }),
  iapetus: (d: number, T: number): IAUAngles => ({
    a0: 318.16 - 3.949 * T,
    d0: 75.03 - 1.143 * T,
    W: 355.2 + 4.5379572 * d,
  }),
  miranda: (d: number, T: number): IAUAngles => {
    const { U11, U12 } = uraU(T);
    return {
      a0: 257.43 + 4.41 * s(U11) - 0.04 * s(2 * U11),
      d0: -15.08 + 4.25 * c(U11) - 0.02 * c(2 * U11),
      W:
        30.7 -
        254.6906892 * d -
        1.27 * s(U12) +
        0.15 * s(2 * U12) +
        1.15 * s(U11) -
        0.09 * s(2 * U11),
    };
  },
  ariel: (d: number, T: number): IAUAngles => {
    const { U12, U13 } = uraU(T);
    return {
      a0: 257.43 + 0.29 * s(U13),
      d0: -15.1 + 0.28 * c(U13),
      W: 156.22 - 142.8356681 * d + 0.05 * s(U12) + 0.08 * s(U13),
    };
  },
  umbriel: (d: number, T: number): IAUAngles => {
    const { U12, U14 } = uraU(T);
    return {
      a0: 257.43 + 0.21 * s(U14),
      d0: -15.1 + 0.2 * c(U14),
      W: 108.05 - 86.8688923 * d - 0.09 * s(U12) + 0.06 * s(U14),
    };
  },
  titania: (d: number, T: number): IAUAngles => {
    const { U15 } = uraU(T);
    return {
      a0: 257.43 + 0.29 * s(U15),
      d0: -15.1 + 0.28 * c(U15),
      W: 77.74 - 41.3514316 * d + 0.08 * s(U15),
    };
  },
  oberon: (d: number, T: number): IAUAngles => {
    const { U16 } = uraU(T);
    return {
      a0: 257.43 + 0.16 * s(U16),
      d0: -15.1 + 0.16 * c(U16),
      W: 6.77 - 26.7394932 * d + 0.04 * s(U16),
    };
  },
  triton: (d: number, T: number): IAUAngles => {
    const N7 = 177.85 + 52.316 * T;
    return {
      a0:
        299.36 -
        32.35 * s(N7) -
        6.28 * s(2 * N7) -
        2.08 * s(3 * N7) -
        0.74 * s(4 * N7) -
        0.28 * s(5 * N7) -
        0.11 * s(6 * N7) -
        0.07 * s(7 * N7) -
        0.02 * s(8 * N7) -
        0.01 * s(9 * N7),
      d0:
        41.17 +
        22.55 * c(N7) +
        2.1 * c(2 * N7) +
        0.55 * c(3 * N7) +
        0.16 * c(4 * N7) +
        0.05 * c(5 * N7) +
        0.02 * c(6 * N7) +
        0.01 * c(7 * N7),
      W:
        296.53 -
        61.2572637 * d +
        22.25 * s(N7) +
        6.73 * s(2 * N7) +
        2.05 * s(3 * N7) +
        0.74 * s(4 * N7) +
        0.28 * s(5 * N7) +
        0.11 * s(6 * N7) +
        0.05 * s(7 * N7) +
        0.02 * s(8 * N7) +
        0.01 * s(9 * N7),
    };
  },
  charon: (d: number): IAUAngles => ({ a0: 132.993, d0: -6.163, W: 122.695 + 56.3625225 * d }),
  ceres: (d: number): IAUAngles => ({ a0: 291.418, d0: 66.764, W: 170.65 + 952.1532 * d }),
};

/**
 * Satellite mean elements (JPL SSD); n derived from the tabulated period.
 * Periods are precise sidereal periods; the mean anomaly at epoch (and, for Miranda and Triton, the
 * node) was re-fitted so that the model matches JPL Horizons geometric positions at 2025-01-01 and
 * 2026-12-14 TDB (test/fixtures/horizons.ts). a, e, i, ω and the precession periods are the
 * published mean elements. Expect errors of ~0.1–3° along the orbit (Mimas and Triton the worst).
 */
const sat = (
  a: number,
  e: number,
  w: number,
  M0: number,
  i: number,
  node: number,
  Pdays: number,
  Pw = 0,
  Pnode = 0,
  epoch = J2000_EPOCH,
): KeplerElements => ({ a, e, w, M0, i, node, n: 360 / Pdays, Pw, Pnode, epoch });

const tp = (o: {
  aAU: number;
  e: number;
  i: number;
  node: number;
  w: number;
  tpJD: number;
}): KeplerElements => {
  const a = o.aAU * 149597870.7;
  const n = (Math.sqrt(MU_SUN / (a * a * a)) * 86400 * 180) / Math.PI;
  return { a, e: o.e, i: o.i, node: o.node, w: o.w, M0: 0, n, epoch: o.tpJD - 2451545.0 };
};

const P = (
  style: Procedural['style'],
  c1: string,
  c2: string,
  c3: string,
  seed: number,
): Procedural => ({
  style,
  colors: [c1, c2, c3],
  seed,
});

export const BODIES: BodyDef[] = [
  {
    id: 'sun',
    name: 'Sun',
    category: 'star',
    radius: 695700,
    mass: 1.9885e30,
    gm: MU_SUN,
    albedo: 0,
    ephem: { kind: 'sun' },
    rotation: { kind: 'ae' },
    rotationHours: 609.12,
    tilt: 7.25,
    temperature: '5,772 K photosphere; ~15.7 million K core',
    atmosphere: 'Chromosphere and corona (1–3 million K)',
    facts: [
      'Contains 99.86% of the Solar System’s mass.',
      'Light from its surface takes about 8 min 20 s to reach Earth.',
      'Rotates faster at the equator (~25 days) than near the poles (~35 days).',
    ],
    procedural: P('sun', '#fff4d6', '#ffb347', '#ff7a1a', 1),
  },
  {
    id: 'mercury',
    name: 'Mercury',
    category: 'planet',
    parent: 'sun',
    key: 1,
    radius: 2439.7,
    mass: 3.3011e23,
    gm: 22031.86,
    albedo: 0.142,
    ephem: { kind: 'helio', body: AEBody.Mercury },
    rotation: { kind: 'ae' },
    rotationHours: 1407.6,
    tilt: 0.034,
    temperature: '−173 °C (night) to 427 °C (day)',
    atmosphere: 'Tenuous exosphere (O, Na, H, He, K)',
    facts: [
      'Rotates exactly three times for every two orbits (3:2 spin–orbit resonance).',
      'A solar day on Mercury lasts 176 Earth days.',
      'Its iron core spans about 85% of its radius.',
    ],
    textures: { day: true },
    procedural: P('cratered', '#8c8680', '#5f5a55', '#b5aea6', 2),
  },
  {
    id: 'venus',
    name: 'Venus',
    category: 'planet',
    parent: 'sun',
    key: 2,
    radius: 6051.8,
    mass: 4.8675e24,
    gm: 324858.59,
    albedo: 0.689,
    ephem: { kind: 'helio', body: AEBody.Venus },
    rotation: { kind: 'ae' },
    rotationHours: -5832.6,
    tilt: 177.36,
    temperature: '464 °C mean surface',
    atmosphere: 'CO₂ 96.5%, N₂ 3.5% — 92 bar at the surface',
    facts: [
      'Spins backwards, and its day is longer than its year.',
      'The hottest planet, because of a runaway greenhouse effect.',
      'Its clouds are made of sulfuric-acid droplets.',
    ],
    procedural: P('venus', '#e8d3a2', '#c9a56b', '#f3e6c4', 3),
    atmosphereShell: { color: [1.0, 0.85, 0.55], strength: 1.2, height: 0.03 },
  },
  {
    id: 'earth',
    name: 'Earth',
    category: 'planet',
    parent: 'sun',
    key: 3,
    radius: 6371.0,
    axes: [6378.137, 6378.137, 6356.752],
    mass: 5.9724e24,
    gm: 398600.4418,
    albedo: 0.367,
    ephem: { kind: 'helio', body: AEBody.Earth },
    rotation: { kind: 'earth' },
    rotationHours: 23.9345,
    tilt: 23.44,
    temperature: '15 °C mean surface',
    atmosphere: 'N₂ 78%, O₂ 21%, Ar 0.9% — 1.013 bar',
    facts: [
      'The only world known to host life.',
      'About 71% of the surface is covered by ocean.',
      'Its seasons come from the 23.4° axial tilt, not from its distance to the Sun.',
    ],
    textures: { day: true, night: true, clouds: true, spec: true },
    procedural: P('earth', '#1f4e8c', '#3f7a3a', '#c8b98a', 4),
    atmosphereShell: { color: [0.35, 0.6, 1.0], strength: 1.5, height: 0.025 },
  },
  {
    id: 'moon',
    name: 'Moon',
    category: 'moon',
    parent: 'earth',
    radius: 1737.4,
    mass: 7.346e22,
    gm: 4902.8001,
    albedo: 0.12,
    ephem: { kind: 'moon' },
    rotation: { kind: 'ae' },
    rotationHours: 655.72,
    tilt: 6.68,
    temperature: '−173 °C (night) to 127 °C (day)',
    atmosphere: 'Exosphere (He, Ar, Ne)',
    facts: [
      'Tidally locked: the same hemisphere always faces Earth, apart from libration (~59% visible over time).',
      'Recedes from Earth by about 3.8 cm per year.',
      'Twelve people walked on its surface between 1969 and 1972.',
    ],
    textures: { day: true },
    procedural: P('cratered', '#9a9a96', '#6b6b68', '#c4c4bf', 5),
  },
  {
    id: 'mars',
    name: 'Mars',
    category: 'planet',
    parent: 'sun',
    key: 4,
    radius: 3389.5,
    axes: [3396.19, 3396.19, 3376.2],
    mass: 6.4171e23,
    gm: 42828.37,
    albedo: 0.17,
    ephem: { kind: 'helio', body: AEBody.Mars },
    rotation: { kind: 'ae' },
    rotationHours: 24.6229,
    tilt: 25.19,
    temperature: '−65 °C mean surface',
    atmosphere: 'CO₂ 95%, N₂ 2.8%, Ar 2% — ~0.006 bar',
    facts: [
      'Olympus Mons is about 22 km high — the tallest volcano known in the Solar System.',
      'Valles Marineris is over 4,000 km long.',
      'Its two small moons are probably captured or re-accreted debris.',
    ],
    textures: { day: true },
    procedural: P('mars', '#c1784a', '#8a5236', '#e0b080', 6),
    atmosphereShell: { color: [0.95, 0.65, 0.45], strength: 0.6, height: 0.02 },
  },
  {
    id: 'phobos',
    name: 'Phobos',
    category: 'moon',
    parent: 'mars',
    radius: 11.08,
    axes: [13.0, 11.4, 9.1],
    mass: 1.0659e16,
    gm: 0.0007087,
    albedo: 0.071,
    ephem: {
      kind: 'kepler',
      el: sat(9375, 0.015, 216.3, 192.726, 1.1, 169.2, 0.31891023, 1.1, 2.3),
      plane: { type: 'laplace', ra: 317.671, dec: 52.885 },
    },
    rotation: { kind: 'iau', f: ROT.phobos },
    rotationHours: 7.65,
    tilt: 0,
    temperature: '−4 °C (day) to −112 °C (night)',
    atmosphere: 'None',
    facts: [
      'Orbits Mars three times a day.',
      'Spirals inward ~1.8 m per century; it will break up in ~50 million years.',
    ],
    textures: { day: true },
    procedural: P('cratered', '#6e655c', '#4c453f', '#8a8178', 7),
  },
  {
    id: 'deimos',
    name: 'Deimos',
    category: 'moon',
    parent: 'mars',
    radius: 6.2,
    axes: [7.8, 6.0, 5.1],
    mass: 1.4762e15,
    gm: 0.0000962,
    albedo: 0.068,
    ephem: {
      kind: 'kepler',
      el: sat(23457, 0.0002, 0.0, 204.945, 1.8, 54.3, 1.2624407, 0, 56.2),
      plane: { type: 'laplace', ra: 316.657, dec: 53.529 },
    },
    rotation: { kind: 'iau', f: ROT.deimos },
    rotationHours: 30.3,
    tilt: 0,
    temperature: '−40 °C mean',
    atmosphere: 'None',
    facts: [
      'From Mars it looks like a bright star.',
      'Its surface is smoothed by a thick regolith blanket.',
    ],
    textures: { day: true },
    procedural: P('cratered', '#7a7066', '#5a524a', '#95897d', 8),
  },
  {
    id: 'jupiter',
    name: 'Jupiter',
    category: 'planet',
    parent: 'sun',
    key: 5,
    radius: 69911,
    axes: [71492, 71492, 66854],
    mass: 1.89819e27,
    gm: 126686531.9,
    albedo: 0.538,
    ephem: { kind: 'helio', body: AEBody.Jupiter },
    rotation: { kind: 'ae' },
    rotationHours: 9.925,
    tilt: 3.13,
    temperature: '−110 °C at the 1-bar level',
    atmosphere: 'H₂ ~90%, He ~10%, traces of CH₄, NH₃',
    facts: [
      'More than twice as massive as all the other planets combined.',
      'The Great Red Spot is a storm larger than Earth, observed since at least 1831.',
      'Has the shortest day of any planet: under 10 hours.',
    ],
    textures: { day: true },
    procedural: P('gas', '#d9b38c', '#a8714a', '#f2e6d0', 9),
    rings: undefined,
  },
  {
    id: 'io',
    name: 'Io',
    category: 'moon',
    parent: 'jupiter',
    radius: 1821.6,
    mass: 8.9319e22,
    gm: 5959.916,
    albedo: 0.63,
    ephem: { kind: 'jovian', key: 'io' },
    rotation: { kind: 'iau', f: ROT.io },
    rotationHours: 42.46,
    tilt: 0,
    temperature: '−143 °C mean; lava up to 1,600 °C',
    atmosphere: 'Thin SO₂',
    facts: [
      'The most volcanically active body in the Solar System.',
      'Tidal heating from Jupiter, Europa and Ganymede drives its eruptions.',
    ],
    textures: { day: true },
    procedural: P('volcanic', '#e8d36a', '#b5852b', '#f4f0c8', 10),
  },
  {
    id: 'europa',
    name: 'Europa',
    category: 'moon',
    parent: 'jupiter',
    radius: 1560.8,
    mass: 4.7998e22,
    gm: 3202.739,
    albedo: 0.67,
    ephem: { kind: 'jovian', key: 'europa' },
    rotation: { kind: 'iau', f: ROT.europa },
    rotationHours: 85.23,
    tilt: 0.1,
    temperature: '−160 °C mean',
    atmosphere: 'Very thin O₂',
    facts: [
      'A global salt-water ocean lies beneath its ice shell.',
      'Its surface is one of the smoothest in the Solar System.',
    ],
    textures: { day: true },
    procedural: P('icy', '#d8cbb5', '#a77b55', '#f2ece2', 11),
  },
  {
    id: 'ganymede',
    name: 'Ganymede',
    category: 'moon',
    parent: 'jupiter',
    radius: 2634.1,
    mass: 1.4819e23,
    gm: 9887.834,
    albedo: 0.43,
    ephem: { kind: 'jovian', key: 'ganymede' },
    rotation: { kind: 'iau', f: ROT.ganymede },
    rotationHours: 171.71,
    tilt: 0.2,
    temperature: '−163 °C mean',
    atmosphere: 'Very thin O₂',
    facts: [
      'The largest moon in the Solar System — bigger than Mercury.',
      'The only moon known to have its own magnetic field.',
    ],
    textures: { day: true },
    procedural: P('icy', '#8f8577', '#5f574c', '#c9c0b0', 12),
  },
  {
    id: 'callisto',
    name: 'Callisto',
    category: 'moon',
    parent: 'jupiter',
    radius: 2410.3,
    mass: 1.0759e23,
    gm: 7179.289,
    albedo: 0.22,
    ephem: { kind: 'jovian', key: 'callisto' },
    rotation: { kind: 'iau', f: ROT.callisto },
    rotationHours: 400.54,
    tilt: 0,
    temperature: '−139 °C mean',
    atmosphere: 'Very thin CO₂',
    facts: [
      'The most heavily cratered surface in the Solar System.',
      'Lies outside Jupiter’s main radiation belts.',
    ],
    textures: { day: true },
    procedural: P('cratered', '#5a5048', '#3a332d', '#8e8273', 13),
  },
  {
    id: 'amalthea',
    name: 'Amalthea',
    category: 'moon',
    parent: 'jupiter',
    radius: 83.5,
    axes: [125, 73, 64],
    mass: 2.08e18,
    gm: 0.138,
    albedo: 0.09,
    ephem: {
      kind: 'kepler',
      el: sat(181400, 0.003, 180.1, 315.304, 0.4, 282.9, 0.49817943, 0.196, 0.393),
      plane: { type: 'laplace', ra: 268.1, dec: 64.5 },
    },
    rotation: { kind: 'iau', f: ROT.amalthea },
    rotationHours: 11.99,
    tilt: 0,
    temperature: '−153 °C mean',
    atmosphere: 'None',
    facts: [
      'The reddest object in the Solar System.',
      'Radiates more heat than it receives from the Sun.',
    ],
    procedural: P('cratered', '#a35a3a', '#6e3a26', '#c98a63', 14),
  },
  {
    id: 'saturn',
    name: 'Saturn',
    category: 'planet',
    parent: 'sun',
    key: 6,
    radius: 58232,
    axes: [60268, 60268, 54364],
    mass: 5.6834e26,
    gm: 37931206.2,
    albedo: 0.499,
    ephem: { kind: 'helio', body: AEBody.Saturn },
    rotation: { kind: 'ae' },
    rotationHours: 10.656,
    tilt: 26.73,
    temperature: '−140 °C at the 1-bar level',
    atmosphere: 'H₂ ~96%, He ~3%',
    facts: [
      'Its density is lower than water’s.',
      'The main rings span ~280,000 km but are mostly only ~10 m thick.',
      'The ring tilt toward the Sun changes over its 29.5-year orbit, giving ring-plane crossings every ~15 years.',
    ],
    textures: { day: true, rings: true },
    procedural: P('gas', '#e3cf9e', '#b8955f', '#f4ead0', 15),
    rings: { inner: 66900, outer: 140300, style: 'saturn' },
  },
  {
    id: 'mimas',
    name: 'Mimas',
    category: 'moon',
    parent: 'saturn',
    radius: 198.2,
    mass: 3.7493e19,
    gm: 2.5026,
    albedo: 0.96,
    ephem: {
      kind: 'kepler',
      el: sat(186000, 0.02, 160.4, 252.483, 1.6, 66.2, 0.942421959, 0.493, 0.986),
      plane: { type: 'laplace', ra: 40.6, dec: 83.5 },
    },
    rotation: { kind: 'iau', f: ROT.mimas },
    rotationHours: 22.62,
    tilt: 0,
    temperature: '−209 °C mean',
    atmosphere: 'None',
    facts: [
      'Herschel crater is a third of Mimas’ diameter.',
      'Clears the Cassini Division through a 2:1 resonance.',
    ],
    textures: { day: true },
    procedural: P('cratered', '#c9c7c2', '#9a9893', '#e5e3de', 16),
  },
  {
    id: 'enceladus',
    name: 'Enceladus',
    category: 'moon',
    parent: 'saturn',
    radius: 252.1,
    mass: 1.08022e20,
    gm: 7.2027,
    albedo: 1.375,
    ephem: {
      kind: 'kepler',
      el: sat(238400, 0.005, 119.5, 62.452, 0.0, 0.0, 1.370217855, 2.916, 0),
      plane: { type: 'laplace', ra: 40.6, dec: 83.5 },
    },
    rotation: { kind: 'iau', f: ROT.enceladus },
    rotationHours: 32.89,
    tilt: 0,
    temperature: '−198 °C mean',
    atmosphere: 'Water-vapour plumes near the south pole',
    facts: [
      'The most reflective body in the Solar System.',
      'Geysers at its south pole feed Saturn’s E ring.',
    ],
    textures: { day: true },
    procedural: P('icy', '#f4f6f8', '#cfd8e0', '#ffffff', 17),
  },
  {
    id: 'tethys',
    name: 'Tethys',
    category: 'moon',
    parent: 'saturn',
    radius: 531.1,
    mass: 6.17449e20,
    gm: 41.2067,
    albedo: 1.229,
    ephem: {
      kind: 'kepler',
      el: sat(295000, 0.001, 335.3, 301.877, 1.1, 273.0, 1.88780216, 0.005, 4.982),
      plane: { type: 'laplace', ra: 40.6, dec: 83.5 },
    },
    rotation: { kind: 'iau', f: ROT.tethys },
    rotationHours: 45.31,
    tilt: 0,
    temperature: '−187 °C mean',
    atmosphere: 'None',
    facts: [
      'Made almost entirely of water ice.',
      'Ithaca Chasma runs three-quarters of the way around it.',
    ],
    textures: { day: true },
    procedural: P('icy', '#e6e4df', '#bdbab3', '#f7f5f0', 18),
  },
  {
    id: 'dione',
    name: 'Dione',
    category: 'moon',
    parent: 'saturn',
    radius: 561.4,
    mass: 1.095452e21,
    gm: 73.1146,
    albedo: 0.998,
    ephem: {
      kind: 'kepler',
      el: sat(377700, 0.002, 116.0, 60.695, 0.0, 0.0, 2.736914742, 11.698, 0),
      plane: { type: 'laplace', ra: 40.6, dec: 83.5 },
    },
    rotation: { kind: 'iau', f: ROT.dione },
    rotationHours: 65.69,
    tilt: 0,
    temperature: '−186 °C mean',
    atmosphere: 'Trace O₂⁺',
    facts: [
      'Bright ice cliffs streak its trailing hemisphere.',
      'Shares its orbit with two small Trojan moons.',
    ],
    textures: { day: true },
    procedural: P('icy', '#d6d3cd', '#a9a59e', '#efece6', 19),
  },
  {
    id: 'rhea',
    name: 'Rhea',
    category: 'moon',
    parent: 'saturn',
    radius: 763.8,
    mass: 2.306518e21,
    gm: 153.9426,
    albedo: 0.949,
    ephem: {
      kind: 'kepler',
      el: sat(527200, 0.001, 44.3, 233.772, 0.3, 133.7, 4.517500436, 33.939, 35.775),
      plane: { type: 'laplace', ra: 40.6, dec: 83.5 },
    },
    rotation: { kind: 'iau', f: ROT.rhea },
    rotationHours: 108.42,
    tilt: 0,
    temperature: '−174 °C (day) to −220 °C (night)',
    atmosphere: 'Very thin O₂/CO₂',
    facts: ['Saturn’s second-largest moon.', 'An icy body with a small rocky fraction.'],
    textures: { day: true },
    procedural: P('cratered', '#cfcbc4', '#a29d95', '#e8e5df', 20),
  },
  {
    id: 'titan',
    name: 'Titan',
    category: 'moon',
    parent: 'saturn',
    radius: 2574.7,
    mass: 1.3452e23,
    gm: 8978.1382,
    albedo: 0.22,
    ephem: {
      kind: 'kepler',
      el: sat(1221900, 0.029, 78.3, 212.992, 0.3, 78.6, 15.94542068, 346.68, 687.37),
      plane: { type: 'laplace', ra: 36.4, dec: 84.0 },
    },
    rotation: { kind: 'iau', f: ROT.titan },
    rotationHours: 382.69,
    tilt: 0.3,
    temperature: '−179 °C mean surface',
    atmosphere: 'N₂ ~95%, CH₄ ~5% — 1.5 bar',
    facts: [
      'The only moon with a thick atmosphere.',
      'Has lakes and seas of liquid methane and ethane.',
      'Huygens landed there in 2005.',
    ],
    textures: { day: true },
    procedural: P('titan', '#d39a4a', '#9a6a2c', '#e8c27a', 21),
    atmosphereShell: { color: [1.0, 0.7, 0.3], strength: 1.6, height: 0.08 },
  },
  {
    id: 'iapetus',
    name: 'Iapetus',
    category: 'moon',
    parent: 'saturn',
    radius: 734.5,
    mass: 1.805635e21,
    gm: 120.5038,
    albedo: 0.6,
    ephem: {
      kind: 'kepler',
      el: sat(3561700, 0.028, 254.5, 219.08, 7.6, 86.5, 79.3301825, 1662.9, 3130.302),
      plane: { type: 'laplace', ra: 288.7, dec: 78.9 },
    },
    rotation: { kind: 'iau', f: ROT.iapetus },
    rotationHours: 1903.94,
    tilt: 0,
    temperature: '−143 °C (dark side) to −173 °C',
    atmosphere: 'None',
    facts: [
      'One hemisphere is as dark as coal, the other as bright as snow.',
      'An equatorial ridge up to 20 km high wraps around it.',
    ],
    textures: { day: true },
    procedural: P('icy', '#e0dcd2', '#2e241b', '#b0a796', 22),
  },
  {
    id: 'uranus',
    name: 'Uranus',
    category: 'planet',
    parent: 'sun',
    key: 7,
    radius: 25362,
    axes: [25559, 25559, 24973],
    mass: 8.681e25,
    gm: 5793951.3,
    albedo: 0.488,
    ephem: { kind: 'helio', body: AEBody.Uranus },
    rotation: { kind: 'ae' },
    rotationHours: -17.24,
    tilt: 97.77,
    temperature: '−195 °C at the 1-bar level',
    atmosphere: 'H₂ 83%, He 15%, CH₄ 2.3%',
    facts: [
      'Rotates on its side, so each pole gets 42 years of continuous sunlight.',
      'The coldest planetary atmosphere measured: −224 °C.',
    ],
    procedural: P('ice-giant', '#9fd8de', '#7cc0c9', '#c4ecef', 23),
    atmosphereShell: { color: [0.55, 0.85, 0.9], strength: 1.1, height: 0.03 },
    rings: { inner: 38000, outer: 51600, style: 'uranus' },
  },
  {
    id: 'miranda',
    name: 'Miranda',
    category: 'moon',
    parent: 'uranus',
    radius: 235.8,
    mass: 6.4e19,
    gm: 4.3,
    albedo: 0.32,
    ephem: {
      kind: 'kepler',
      el: sat(129846, 0.001, 154.8, 72.778, 4.4, 100.719, 1.413479408, 8.939, 17.787),
      plane: { type: 'equator', flip: true },
    },
    rotation: { kind: 'iau', f: ROT.miranda },
    rotationHours: 33.92,
    tilt: 0,
    temperature: '−187 °C mean',
    atmosphere: 'None',
    facts: [
      'Verona Rupes may be the tallest cliff in the Solar System (~20 km).',
      'A patchwork surface of grooved “coronae”.',
    ],
    textures: { day: true },
    procedural: P('icy', '#b9b8b4', '#8b8a86', '#d6d5d0', 24),
  },
  {
    id: 'ariel',
    name: 'Ariel',
    category: 'moon',
    parent: 'uranus',
    radius: 578.9,
    mass: 1.251e21,
    gm: 83.43,
    albedo: 0.53,
    ephem: {
      kind: 'kepler',
      el: sat(190929, 0.001, 9.6, 193.642, 0.0, 0.0, 2.520379052, 28.901, 0),
      plane: { type: 'equator', flip: true },
    },
    rotation: { kind: 'iau', f: ROT.ariel },
    rotationHours: 60.49,
    tilt: 0,
    temperature: '−213 °C mean',
    atmosphere: 'None',
    facts: ['The brightest and possibly youngest surface among Uranus’ large moons.'],
    textures: { day: true },
    procedural: P('icy', '#c8c6c1', '#9a9893', '#e0dfda', 25),
  },
  {
    id: 'umbriel',
    name: 'Umbriel',
    category: 'moon',
    parent: 'uranus',
    radius: 584.7,
    mass: 1.275e21,
    gm: 85.09,
    albedo: 0.26,
    ephem: {
      kind: 'kepler',
      el: sat(265986, 0.004, 183.4, 252.926, 0.1, 174.8, 4.14417646, 64.126, 129.945),
      plane: { type: 'equator', flip: true },
    },
    rotation: { kind: 'iau', f: ROT.umbriel },
    rotationHours: 99.46,
    tilt: 0,
    temperature: '−198 °C mean',
    atmosphere: 'None',
    facts: ['The darkest of Uranus’ large moons.', 'A bright ring, Wunda, sits on its equator.'],
    textures: { day: true },
    procedural: P('cratered', '#6e6c69', '#4d4b48', '#8c8a86', 26),
  },
  {
    id: 'titania',
    name: 'Titania',
    category: 'moon',
    parent: 'uranus',
    radius: 788.4,
    mass: 3.4e21,
    gm: 226.94,
    albedo: 0.35,
    ephem: {
      kind: 'kepler',
      el: sat(436298, 0.002, 184.0, 67.923, 0.1, 29.5, 8.705866741, 579.928, 1644.649),
      plane: { type: 'equator', flip: true },
    },
    rotation: { kind: 'iau', f: ROT.titania },
    rotationHours: 208.94,
    tilt: 0,
    temperature: '−203 °C mean',
    atmosphere: 'None detected',
    facts: ['The largest moon of Uranus.', 'Huge fault valleys cut across its surface.'],
    textures: { day: true },
    procedural: P('cratered', '#a9a39b', '#7b766f', '#c8c2ba', 27),
  },
  {
    id: 'oberon',
    name: 'Oberon',
    category: 'moon',
    parent: 'uranus',
    radius: 761.4,
    mass: 3.076e21,
    gm: 205.32,
    albedo: 0.31,
    ephem: {
      kind: 'kepler',
      el: sat(583511, 0.002, 132.2, 143.549, 0.1, 76.8, 13.463234, 158.604, 192.798),
      plane: { type: 'equator', flip: true },
    },
    rotation: { kind: 'iau', f: ROT.oberon },
    rotationHours: 323.12,
    tilt: 0,
    temperature: '−198 °C mean',
    atmosphere: 'None',
    facts: [
      'The outermost of Uranus’ major moons.',
      'Many craters have dark material on their floors.',
    ],
    textures: { day: true },
    procedural: P('cratered', '#9c948b', '#6f6860', '#bdb5ab', 28),
  },
  {
    id: 'neptune',
    name: 'Neptune',
    category: 'planet',
    parent: 'sun',
    key: 8,
    radius: 24622,
    axes: [24764, 24764, 24341],
    mass: 1.02413e26,
    gm: 6835099.5,
    albedo: 0.442,
    ephem: { kind: 'helio', body: AEBody.Neptune },
    rotation: { kind: 'ae' },
    rotationHours: 16.11,
    tilt: 28.32,
    temperature: '−200 °C at the 1-bar level',
    atmosphere: 'H₂ 80%, He 19%, CH₄ 1.5%',
    facts: [
      'Has the fastest winds measured in the Solar System: ~2,100 km/h.',
      'Was found by mathematics (Le Verrier, Adams) before it was observed in 1846.',
    ],
    textures: { day: true },
    procedural: P('ice-giant', '#3f66d6', '#2a48a8', '#6d8ff0', 29),
    atmosphereShell: { color: [0.35, 0.55, 1.0], strength: 1.1, height: 0.03 },
    rings: { inner: 40900, outer: 63000, style: 'neptune' },
  },
  {
    id: 'triton',
    name: 'Triton',
    category: 'moon',
    parent: 'neptune',
    radius: 1353.4,
    mass: 2.139e22,
    gm: 1427.6,
    albedo: 0.76,
    ephem: {
      kind: 'kepler',
      el: sat(354800, 0.0, 0.0, 104.024, 157.3, 160.899, 5.876854, 675.2, 299.4),
      plane: { type: 'equator' },
    },
    rotation: { kind: 'iau', f: ROT.triton },
    rotationHours: -141.05,
    tilt: 0,
    temperature: '−235 °C — among the coldest surfaces measured',
    atmosphere: 'Thin N₂ (~14 µbar)',
    facts: [
      'Orbits backwards — almost certainly a captured Kuiper-belt object.',
      'Voyager 2 saw nitrogen geysers in 1989.',
    ],
    textures: { day: true },
    procedural: P('icy', '#d8c9c2', '#a99088', '#eee3dd', 30),
  },
  {
    id: 'nereid',
    name: 'Nereid',
    category: 'moon',
    parent: 'neptune',
    radius: 170,
    mass: 3.1e19,
    gm: 2.06,
    albedo: 0.155,
    ephem: {
      kind: 'kepler',
      el: sat(
        5513900,
        0.751,
        296.8,
        319.249,
        5.1,
        319.5,
        360.13619,
        7990.433,
        9426.334,
        2458849.5 - 2451545.0,
      ),
      plane: { type: 'ecliptic' },
    },
    rotation: { kind: 'spin', pole: 'orbit', W0: 0, rate: 360 / (11.594 / 24) },
    rotationHours: 11.594,
    tilt: 0,
    temperature: '−222 °C mean',
    atmosphere: 'None',
    facts: ['One of the most eccentric orbits of any moon (e ≈ 0.75).'],
    procedural: P('cratered', '#9c9893', '#6f6b66', '#bcb7b0', 31),
  },
  {
    id: 'pluto',
    name: 'Pluto',
    category: 'dwarf',
    parent: 'sun',
    radius: 1188.3,
    mass: 1.303e22,
    gm: 869.6,
    albedo: 0.52,
    ephem: { kind: 'helio', body: AEBody.Pluto },
    rotation: { kind: 'ae' },
    rotationHours: -153.29,
    tilt: 119.6,
    temperature: '−229 °C mean',
    atmosphere: 'Thin N₂, CH₄, CO (~10 µbar)',
    facts: [
      'New Horizons flew past in July 2015.',
      'Its heart-shaped Sputnik Planitia is a glacier of nitrogen ice.',
      'Pluto and Charon are mutually tidally locked.',
    ],
    textures: { day: true },
    procedural: P('icy', '#d9c3a5', '#8a5a3c', '#f2e6d6', 32),
    atmosphereShell: { color: [0.55, 0.7, 1.0], strength: 0.4, height: 0.04 },
  },
  {
    id: 'charon',
    name: 'Charon',
    category: 'moon',
    parent: 'pluto',
    radius: 606,
    mass: 1.586e21,
    gm: 105.88,
    albedo: 0.38,
    ephem: {
      kind: 'kepler',
      el: sat(19600, 0.0, 0.0, 304.798, 0.0, 0.0, 6.3872304),
      plane: { type: 'equator' },
    },
    rotation: { kind: 'iau', f: ROT.charon },
    rotationHours: 153.29,
    tilt: 0,
    temperature: '−220 °C mean',
    atmosphere: 'None',
    facts: [
      'Half the size of Pluto — the pair is often called a double dwarf planet.',
      'Its reddish north pole, Mordor Macula, is stained by gas escaping Pluto.',
    ],
    textures: { day: true },
    procedural: P('cratered', '#a8a39d', '#6f625a', '#c6c1ba', 33),
  },
  {
    id: 'ceres',
    name: 'Ceres',
    category: 'dwarf',
    parent: 'sun',
    radius: 469.7,
    axes: [482.1, 482.1, 445.9],
    mass: 9.38e20,
    gm: 62.6284,
    albedo: 0.09,
    ephem: {
      kind: 'helioKepler',
      el: tp({ aAU: 2.77, e: 0.0797, i: 10.6, node: 80.2, w: 73.3, tpJD: 2461599.841 }),
    },
    rotation: { kind: 'iau', f: ROT.ceres },
    rotationHours: 9.07417,
    tilt: 4,
    temperature: '−105 °C mean',
    atmosphere: 'Transient water vapour',
    facts: [
      'The largest object in the main asteroid belt.',
      'Bright salt deposits shine in Occator crater.',
      'Visited by NASA’s Dawn (2015–2018).',
    ],
    procedural: P('cratered', '#7b7670', '#56514c', '#a29c95', 34),
  },
  {
    id: 'eris',
    name: 'Eris',
    category: 'dwarf',
    parent: 'sun',
    radius: 1163,
    mass: 1.6466e22,
    gm: 1108,
    albedo: 0.96,
    ephem: {
      kind: 'helioKepler',
      el: tp({ aAU: 67.9, e: 0.438, i: 43.9, node: 36.0, w: 151.0, tpJD: 2545407.717 }),
    },
    rotation: { kind: 'spin', pole: 'orbit', W0: 0, rate: 360 / 15.786 },
    rotationHours: 378.9,
    tilt: 0,
    temperature: '−243 °C to −217 °C',
    atmosphere: 'Frozen N₂/CH₄ surface; collapses near aphelion',
    facts: [
      'Almost the same size as Pluto but 27% more massive.',
      'Its discovery in 2005 led to the definition of “dwarf planet”.',
    ],
    procedural: P('icy', '#efede8', '#c9c5bd', '#ffffff', 35),
  },
  {
    id: 'haumea',
    name: 'Haumea',
    category: 'dwarf',
    parent: 'sun',
    radius: 798,
    axes: [1161, 852, 513],
    mass: 4.006e21,
    gm: 267.4,
    albedo: 0.51,
    ephem: {
      kind: 'helioKepler',
      el: tp({ aAU: 43.1, e: 0.194, i: 28.2, node: 122.0, w: 241.0, tpJD: 2500416.6 }),
    },
    rotation: { kind: 'spin', pole: 'orbit', W0: 0, rate: 360 / (3.9154 / 24) },
    rotationHours: 3.9154,
    tilt: 0,
    temperature: '−241 °C',
    atmosphere: 'None',
    facts: [
      'Spins every 3.9 hours, stretching it into an ellipsoid.',
      'Has a ring and two moons, Hiʻiaka and Namaka.',
    ],
    procedural: P('icy', '#e9e6e2', '#c3bcb5', '#ffffff', 36),
  },
  {
    id: 'makemake',
    name: 'Makemake',
    category: 'dwarf',
    parent: 'sun',
    radius: 715,
    mass: 3.1e21,
    gm: 206.9,
    albedo: 0.81,
    ephem: {
      kind: 'helioKepler',
      el: tp({ aAU: 45.6, e: 0.159, i: 29.0, node: 79.3, w: 297.0, tpJD: 2408158.694 }),
    },
    rotation: { kind: 'spin', pole: 'orbit', W0: 0, rate: 360 / (22.8266 / 24) },
    rotationHours: 22.8266,
    tilt: 0,
    temperature: '−239 °C',
    atmosphere: 'None detected (possible seasonal N₂)',
    facts: [
      'Named after the creator god of the Rapa Nui people.',
      'Its reddish surface is rich in methane ice.',
    ],
    procedural: P('icy', '#c98f6a', '#9a6243', '#e3b796', 37),
  },
  {
    id: 'halley',
    name: "Halley's Comet",
    category: 'comet',
    parent: 'sun',
    radius: 5.5,
    axes: [7.5, 4, 4],
    mass: 2.2e14,
    gm: 0.0000147,
    albedo: 0.04,
    ephem: {
      kind: 'helioKepler',
      el: tp({ aAU: 17.9, e: 0.968, i: 162.0, node: 59.1, w: 112.0, tpJD: 2446469.974 }),
    },
    rotation: { kind: 'spin', pole: 'orbit', W0: 0, rate: 360 / 2.2 },
    rotationHours: 52.8,
    tilt: 0,
    temperature: '~ −70 °C near perihelion',
    atmosphere: 'Coma and tails near the Sun',
    facts: [
      'Returns every ~76 years; next perihelion in July 2061.',
      'Giotto photographed its nucleus in 1986.',
      'Source of the Eta Aquariid and Orionid meteor showers.',
    ],
    procedural: P('comet', '#3a3531', '#221f1c', '#5a524b', 38),
  },
];

export const BODY_MAP = new Map(BODIES.map((b) => [b.id, b]));
export const getBody = (id: string): BodyDef => {
  const b = BODY_MAP.get(id);
  if (!b) throw new Error(`Unknown body ${id}`);
  return b;
};
export const childrenOf = (id: string): BodyDef[] => BODIES.filter((b) => b.parent === id);
export const PLANET_KEYS = BODIES.filter((b) => b.key).sort((a, b) => a.key! - b.key!);
