import * as Astronomy from 'astronomy-engine';

export const MS_PER_DAY = 86_400_000;
export const J2000_UNIX_MS = Date.UTC(2000, 0, 1, 12, 0, 0); // J2000.0 in UTC (≈ TT 12:00:00 − 64.184 s)

/** All simulation time derives from this UTC instant (ms since 1970). */
export interface SimTime {
  utcMs: number;
  /** astronomy-engine time: .ut = UT days since J2000, .tt = TT days since J2000 (TDB ≈ TT). */
  astro: Astronomy.AstroTime;
  /** TT days since J2000.0 */
  d: number;
  /** TT Julian centuries since J2000.0 */
  T: number;
}

export function makeSimTime(utcMs: number): SimTime {
  const astro = Astronomy.MakeTime(new Date(utcMs));
  return { utcMs, astro, d: astro.tt, T: astro.tt / 36525 };
}

export const jdUT = (t: SimTime): number => t.astro.ut + 2451545.0;
export const jdTT = (t: SimTime): number => t.astro.tt + 2451545.0;
/** ΔT = TT − UT in seconds. */
export const deltaT = (t: SimTime): number => (t.astro.tt - t.astro.ut) * 86400;

/** Earliest / latest supported instants (VSOP87 + astronomy-engine stay reliable well beyond). */
export const MIN_UTC = Date.UTC(1000, 0, 1);
export const MAX_UTC = Date.UTC(3000, 0, 1);

/**
 * The simulation clock. `rate` = simulated seconds per real second (negative = reverse).
 */
export class SimClock {
  utcMs = Date.now();
  rate = 1;
  paused = false;
  private listeners = new Set<() => void>();

  tick(realDtSeconds: number): boolean {
    if (this.paused || this.rate === 0) return false;
    this.set(this.utcMs + realDtSeconds * this.rate * 1000, false);
    return true;
  }

  set(utcMs: number, notify = true): void {
    this.utcMs = Math.min(MAX_UTC, Math.max(MIN_UTC, utcMs));
    if (notify) this.emit();
  }

  now(): void {
    this.set(Date.now());
    this.rate = 1;
    this.emit();
  }

  setRate(rate: number): void {
    this.rate = rate;
    this.emit();
  }

  togglePause(): void {
    this.paused = !this.paused;
    this.emit();
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(): void {
    this.listeners.forEach((fn) => fn());
  }
}

/** Human readable rate, e.g. "1 day/s". */
export function formatRate(rate: number): string {
  const a = Math.abs(rate);
  const sign = rate < 0 ? '−' : '';
  const units: [number, string][] = [
    [31_557_600, 'yr'],
    [2_629_800, 'mo'],
    [604_800, 'wk'],
    [86_400, 'day'],
    [3_600, 'h'],
    [60, 'min'],
    [1, 's'],
  ];
  if (a === 1) return `${sign}real time`;
  for (const [s, u] of units) {
    if (a >= s) {
      const v = a / s;
      return `${sign}${v >= 10 ? v.toFixed(0) : v.toFixed(v % 1 ? 1 : 0)} ${u}/s`;
    }
  }
  return `${sign}${a.toFixed(2)}×`;
}

export function formatUTC(utcMs: number): string {
  const d = new Date(utcMs);
  const y = d.getUTCFullYear();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${y}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(
    d.getUTCMinutes(),
  )}:${pad(d.getUTCSeconds())} UTC`;
}
