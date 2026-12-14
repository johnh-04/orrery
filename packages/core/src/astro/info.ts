import * as Astronomy from 'astronomy-engine';
import { BODY_MAP, SUN_GM, type BodyDef } from './bodies';
import {
  relativePosition,
  relativeVelocity,
  subSolar,
  KM_PER_AU,
  type BodyState,
  poleVector,
} from './ephemeris';
import { osculating, type OsculatingElements } from './kepler';
import { EQJ_TO_ECL, ECLIPTIC_POLE, RAD, dot, len, mulVec, norm, sub, type Vec3 } from './math';
import type { SimTime } from './time';

export interface DerivedInfo {
  distSunKm: number;
  distEarthKm: number;
  lightTimeEarthS: number;
  speedKmS: number;
  orbit?: OsculatingElements & { centre: string; percent: number; inclinationRef: string };
  eclLon: number;
  eclLat: number;
  distParentKm: number;
  subSolar: { lat: number; lon: number };
  gravity: number;
  seasons?: { north: string; south: string };
  /** RA/Dec (deg) of the body as seen from Earth's centre, geometric J2000 */
  geoRA: number;
  geoDec: number;
}

export function derive(state: BodyState, system: Map<string, BodyState>, t: SimTime): DerivedInfo {
  const def = state.def;
  const earth = system.get('earth')!;
  const rel = relativePosition(def, t);
  const vel = def.id === 'sun' ? ([0, 0, 0] as Vec3) : relativeVelocity(def, t.utcMs);
  const parent = def.parent ? BODY_MAP.get(def.parent)! : undefined;

  let orbit: DerivedInfo['orbit'];
  if (parent) {
    const mu = (parent.id === 'sun' ? SUN_GM : parent.gm) + def.gm;
    // heliocentric orbits: angles relative to the J2000 ecliptic; satellites: parent's equator
    let r = rel,
      v = vel,
      ref = 'J2000 ecliptic';
    if (parent.id === 'sun') {
      r = mulVec(EQJ_TO_ECL, rel);
      v = mulVec(EQJ_TO_ECL, vel);
    } else {
      const ps = system.get(parent.id)!;
      const mT = ps.orient.m; // body → ICRF; use transpose for ICRF → parent equator
      const tr = (x: Vec3): Vec3 => [
        mT[0] * x[0] + mT[3] * x[1] + mT[6] * x[2],
        mT[1] * x[0] + mT[4] * x[1] + mT[7] * x[2],
        mT[2] * x[0] + mT[5] * x[1] + mT[8] * x[2],
      ];
      r = tr(rel);
      v = tr(vel);
      ref = `${parent.name}'s equator`;
    }
    const o = osculating(r, v, mu);
    orbit = { ...o, centre: parent.name, percent: (o.M / 360) * 100, inclinationRef: ref };
  }

  const ecl = mulVec(EQJ_TO_ECL, state.pos);
  const eclLon = (Math.atan2(ecl[1], ecl[0]) * RAD + 360) % 360;
  const eclLat = Math.asin(ecl[2] / (len(ecl) || 1)) * RAD;
  const geo = sub(state.pos, earth.pos);
  const dE = len(geo);
  return {
    distSunKm: len(state.pos),
    distEarthKm: def.id === 'earth' ? 0 : dE,
    lightTimeEarthS: def.id === 'earth' ? 0 : dE / 299792.458,
    speedKmS: len(vel),
    orbit,
    eclLon,
    eclLat,
    distParentKm: len(rel),
    subSolar: def.id === 'sun' ? { lat: 0, lon: 0 } : subSolar(state),
    gravity: (def.gm / (def.radius * def.radius)) * 1000,
    seasons: def.id === 'sun' ? undefined : seasons(state, t),
    geoRA: (Math.atan2(geo[1], geo[0]) * RAD + 360) % 360,
    geoDec: Math.asin(geo[2] / (dE || 1)) * RAD,
  };
}

/**
 * Seasons from geometry: the sub-solar latitude and whether it is moving north or south.
 */
export function seasons(state: BodyState, t: SimTime): { north: string; south: string } {
  const pole = poleVector(state.orient);
  const sunDir = norm(sub([0, 0, 0], state.pos));
  const lat = Math.asin(dot(pole, sunDir)) * RAD;
  // trend: compare with the direction a small fraction of an orbit later
  const def = state.def;
  const tiltSmall = Math.abs(lat) < 0.05 && Math.abs(def.tilt) < 1;
  if (tiltSmall || def.category === 'comet')
    return { north: 'No marked seasons', south: 'No marked seasons' };
  const ahead = def.parent === 'sun' ? 5 : 30;
  const later = relativePosition(
    def.parent && def.parent !== 'sun' ? BODY_MAP.get(def.parent)! : def,
    {
      ...t,
      d: t.d + ahead,
      T: (t.d + ahead) / 36525,
      astro: Astronomy.MakeTime(new Date(t.utcMs + ahead * 86400000)),
    },
  );
  const lat2 = Math.asin(dot(pole, norm(sub([0, 0, 0], later)))) * RAD;
  const rising = lat2 > lat;
  const northSeason = lat >= 0 ? (rising ? 'Spring' : 'Summer') : rising ? 'Winter' : 'Autumn';
  const opposite: Record<string, string> = {
    Spring: 'Autumn',
    Summer: 'Winter',
    Autumn: 'Spring',
    Winter: 'Summer',
  };
  const fmt = (s: string) => `${s} (Sun at ${lat >= 0 ? '+' : ''}${lat.toFixed(1)}°)`;
  return { north: fmt(northSeason), south: fmt(opposite[northSeason]) };
}

export const auOf = (km: number) => km / KM_PER_AU;
export const ECLIPTIC_NORTH = ECLIPTIC_POLE;

/** Category label for the UI */
export const categoryLabel = (d: BodyDef): string =>
  ({ star: 'Star', planet: 'Planet', dwarf: 'Dwarf planet', moon: 'Moon', comet: 'Comet' })[
    d.category
  ];
