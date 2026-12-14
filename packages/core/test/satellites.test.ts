import { describe, expect, it } from 'vitest';
import { getBody } from '../src/astro/bodies';
import { relativePosition } from '../src/astro/ephemeris';
import { dot, len, norm, type Vec3 } from '../src/astro/math';
import {
  SATELLITES_2025,
  SATELLITES_EPOCH_TDB_DAYS,
  SATELLITES_2026,
  SATELLITES_2026_EPOCH_TDB_DAYS,
} from './fixtures/horizons';

const angleTo = (id: string, d: number, ref: readonly number[]) => {
  const t = { d, T: d / 36525, utcMs: 0, astro: null } as never;
  const p = relativePosition(getBody(id), t);
  return {
    deg: (Math.acos(Math.min(1, dot(norm(p), norm(ref as unknown as Vec3)))) * 180) / Math.PI,
    radiusRatio: len(p) / len(ref as unknown as Vec3),
  };
};

/**
 * Mean-element moons: the tolerance reflects what mean elements can do (≈1–2°), not an ephemeris.
 * Galilean moons and the Moon use astronomy-engine and are tested in ephemeris.test.ts.
 */
describe('mean-element satellites vs JPL Horizons', () => {
  for (const [id, ref] of Object.entries(SATELLITES_2025)) {
    it(`${id} at the 2025-01-01 calibration epoch is within 3.5°`, () => {
      const r = angleTo(id, SATELLITES_EPOCH_TDB_DAYS, ref);
      expect(r.deg).toBeLessThan(3.5);
    });
  }
  for (const [id, ref] of Object.entries(SATELLITES_2026)) {
    it(`${id} at 2026-12-14 (independent epoch) is within 5°`, () => {
      const r = angleTo(id, SATELLITES_2026_EPOCH_TDB_DAYS, ref);
      expect(r.deg).toBeLessThan(5);
    });
  }
});
