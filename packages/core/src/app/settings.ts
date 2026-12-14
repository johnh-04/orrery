import type { QualityName } from '../render/quality';

export interface Settings {
  scale: 'true' | 'visual';
  quality: 'auto' | QualityName;
  /** exposure bias in EV */
  exposure: number;
  /** night-side fill light (0 = physically dark night side) */
  nightFill: number;
  units: 'km' | 'au';
  sensitivity: number;
  gyro: boolean;
  fpsCap: 30 | 60 | 120;
  batterySaver: boolean;
  showOrbits: boolean;
  showLabels: boolean;
  showConstellations: boolean;
  showEcliptic: boolean;
  showDebug: boolean;
  muted: boolean;
  filters: {
    planet: boolean;
    dwarf: boolean;
    moon: boolean;
    belt: boolean;
    comet: boolean;
    star: boolean;
  };
  /** last place used for the surface view on Earth */
  homeLat: number;
  homeLon: number;
}

export const DEFAULT_SETTINGS: Settings = {
  scale: 'true',
  quality: 'auto',
  exposure: 0,
  nightFill: 0.08,
  units: 'km',
  sensitivity: 1,
  gyro: false,
  fpsCap: 60,
  batterySaver: false,
  showOrbits: true,
  showLabels: true,
  showConstellations: false,
  showEcliptic: false,
  showDebug: false,
  muted: true,
  filters: { planet: true, dwarf: true, moon: true, belt: true, comet: true, star: true },
  homeLat: 41.0,
  homeLon: 16.9,
};

/** Visual-scale factors: radii and satellite distances are enlarged together so moons stay outside their planets. */
export const VISUAL = { radius: 50, sunRadius: 10, satelliteDistance: 50 };
