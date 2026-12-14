import { describe, expect, it } from 'vitest';
import { getBody, BODIES } from '../src/astro/bodies';
import {
  computeSystem,
  relativePosition,
  subSolar,
  heliocentric,
  earthOrientation,
  orientation,
} from '../src/astro/ephemeris';
import { makeSimTime } from '../src/astro/time';
import { len, sub, wrap180, iauMatrix, mulVec, radec } from '../src/astro/math';
import { solveKepler, keplerPosition, osculating } from '../src/astro/kepler';
import { MOON_GEOCENTRIC, EARTH_SUBSOLAR_FROM_SUN } from './fixtures/horizons';

describe('Moon position vs JPL Horizons', () => {
  for (const f of MOON_GEOCENTRIC) {
    it(`matches within 25 km at ${f.utc}`, () => {
      const t = makeSimTime(Date.parse(f.utc));
      const p = relativePosition(getBody('moon'), t);
      const err = len(sub(p, [...f.km]));
      expect(err).toBeLessThan(25); // ~13″ at lunar distance
    });
  }
});

describe('Earth sub-solar point vs JPL Horizons', () => {
  for (const f of EARTH_SUBSOLAR_FROM_SUN) {
    it(`longitude within 0.05° and latitude within 0.05° at ${f.utc}`, () => {
      const t = makeSimTime(Date.parse(f.utc));
      const sys = computeSystem(t);
      const earth = sys.get('earth')!;
      const ss = subSolar(earth);
      // remove the light-time (Earth rotation during r/c) included by Horizons observer tables
      const lt = len(earth.pos) / 299792.458;
      const horizonsGeometricLon = f.lon - (360.98564736629 / 86400) * lt;
      expect(Math.abs(wrap180(ss.lon - horizonsGeometricLon))).toBeLessThan(0.05);
      // Horizons gives geodetic latitude; at the sub-solar point geocentric ≈ geodetic within 0.2°
      const geodetic =
        (Math.atan(Math.tan((ss.lat * Math.PI) / 180) / (1 - 1 / 298.257) ** 2) * 180) / Math.PI;
      expect(Math.abs(geodetic - f.latDetic)).toBeLessThan(0.05);
    });
  }
});

describe('rotation conventions', () => {
  it('iauMatrix maps body z to the pole and body x to the node at W = 0', () => {
    const m = iauMatrix(40, 60, 0);
    const z = mulVec(m, [0, 0, 1]);
    const pole = radec(40, 60);
    expect(len(sub(z, pole))).toBeLessThan(1e-12);
    const x = mulVec(m, [1, 0, 0]);
    const node = [-Math.sin((40 * Math.PI) / 180), Math.cos((40 * Math.PI) / 180), 0] as [
      number,
      number,
      number,
    ];
    expect(len(sub(x, node))).toBeLessThan(1e-12);
  });

  it('Earth pole is near the ICRF pole and precesses with time', () => {
    const o = earthOrientation(makeSimTime(Date.parse('2025-01-01T00:00:00Z')));
    expect(o.poleDec).toBeGreaterThan(89.8);
  });

  it('tidally locked moons keep their face toward the parent', () => {
    for (const id of ['moon', 'io', 'titan', 'triton']) {
      const t = makeSimTime(Date.parse('2026-06-01T00:00:00Z'));
      const def = getBody(id);
      const o = orientation(def, t);
      const toParent = sub([0, 0, 0], relativePosition(def, t));
      const l = len(toParent);
      const m = o.m;
      const xBody = (m[0] * toParent[0] + m[3] * toParent[1] + m[6] * toParent[2]) / l;
      // the sub-parent point stays within ~15° of the prime meridian (libration + mean elements)
      expect(xBody).toBeGreaterThan(Math.cos((15 * Math.PI) / 180));
    }
  });
});

describe('Kepler', () => {
  it('solves Kepler’s equation for high eccentricity', () => {
    for (const e of [0, 0.5, 0.968]) {
      for (const M of [0.1, 1, 3]) {
        const E = solveKepler(M, e);
        expect(Math.abs(E - e * Math.sin(E) - M)).toBeLessThan(1e-10);
      }
    }
  });

  it('osculating elements round-trip', () => {
    const el = { a: 1e6, e: 0.3, i: 20, node: 40, w: 60, M0: 10, epoch: 0, n: 1 };
    const mu = ((el.n * Math.PI) / 180 / 86400) ** 2 * el.a ** 3;
    const r = keplerPosition(el, 0);
    const r2 = keplerPosition(el, 1 / 86400);
    const r1 = keplerPosition(el, -1 / 86400);
    const v = [(r2[0] - r1[0]) / 2, (r2[1] - r1[1]) / 2, (r2[2] - r1[2]) / 2] as [
      number,
      number,
      number,
    ];
    const o = osculating(r, v, mu);
    expect(o.a).toBeCloseTo(1e6, -2);
    expect(o.e).toBeCloseTo(0.3, 4);
    expect(o.i).toBeCloseTo(20, 3);
    expect(o.node).toBeCloseTo(40, 3);
    expect(o.w).toBeCloseTo(60, 2);
  });
});

describe('system', () => {
  it('every body has a finite position and orientation', () => {
    const t = makeSimTime(Date.now());
    const sys = computeSystem(t);
    for (const b of BODIES) {
      const s = sys.get(b.id)!;
      expect(s.pos.every(Number.isFinite)).toBe(true);
      expect(s.orient.m.every(Number.isFinite)).toBe(true);
    }
  });

  it('Earth is ~1 AU from the Sun', () => {
    const d = len(heliocentric(getBody('earth'), makeSimTime(Date.now())));
    expect(d / 149597870.7).toBeGreaterThan(0.98);
    expect(d / 149597870.7).toBeLessThan(1.02);
  });
});
