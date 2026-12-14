import * as Astronomy from 'astronomy-engine';

export interface AstroEvent {
  label: string;
  utcMs: number;
  /** body to focus when jumping to the event */
  focus: string;
  /** where to look from */
  from?: string;
}

const ms = (t: Astronomy.AstroTime) => t.date.getTime();

/** Upcoming notable events after `fromMs`, computed with astronomy-engine searches. */
export function upcomingEvents(fromMs: number): AstroEvent[] {
  const start = Astronomy.MakeTime(new Date(fromMs));
  const out: AstroEvent[] = [];
  try {
    let e = Astronomy.SearchGlobalSolarEclipse(start);
    for (let k = 0; k < 20 && e.kind !== Astronomy.EclipseKind.Total; k++)
      e = Astronomy.NextGlobalSolarEclipse(e.peak);
    const where =
      e.latitude !== undefined ? ` (${e.latitude.toFixed(1)}°, ${e.longitude!.toFixed(1)}°)` : '';
    out.push({
      label: `Next total solar eclipse${where}`,
      utcMs: ms(e.peak),
      focus: 'earth',
      from: 'moon',
    });
    let a = Astronomy.SearchGlobalSolarEclipse(start);
    for (let k = 0; k < 20 && a.kind !== Astronomy.EclipseKind.Annular; k++)
      a = Astronomy.NextGlobalSolarEclipse(a.peak);
    out.push({
      label: 'Next annular solar eclipse',
      utcMs: ms(a.peak),
      focus: 'earth',
      from: 'moon',
    });
  } catch {
    /* ignore */
  }
  try {
    let l = Astronomy.SearchLunarEclipse(start);
    for (let k = 0; k < 20 && l.kind !== Astronomy.EclipseKind.Total; k++)
      l = Astronomy.NextLunarEclipse(l.peak);
    out.push({
      label: 'Next total lunar eclipse',
      utcMs: ms(l.peak),
      focus: 'moon',
      from: 'earth',
    });
  } catch {
    /* ignore */
  }
  for (const body of [Astronomy.Body.Mercury, Astronomy.Body.Venus]) {
    try {
      const tr = Astronomy.SearchTransit(body, start);
      out.push({ label: `Transit of ${body}`, utcMs: ms(tr.peak), focus: 'sun', from: 'earth' });
    } catch {
      /* ignore */
    }
  }
  for (const body of [Astronomy.Body.Mars, Astronomy.Body.Jupiter, Astronomy.Body.Saturn]) {
    try {
      const t = Astronomy.SearchRelativeLongitude(body, 0, start);
      out.push({
        label: `${body} at opposition`,
        utcMs: ms(t),
        focus: body.toLowerCase(),
        from: 'earth',
      });
    } catch {
      /* ignore */
    }
  }
  const year = new Date(fromMs).getUTCFullYear();
  for (const y of [year, year + 1]) {
    const s = Astronomy.Seasons(y);
    const list: [Astronomy.AstroTime, string][] = [
      [s.mar_equinox, 'March equinox'],
      [s.jun_solstice, 'June solstice'],
      [s.sep_equinox, 'September equinox'],
      [s.dec_solstice, 'December solstice'],
    ];
    for (const [t, label] of list)
      if (ms(t) > fromMs) out.push({ label, utcMs: ms(t), focus: 'earth' });
  }
  try {
    const fm = Astronomy.SearchMoonPhase(180, start, 40);
    if (fm) out.push({ label: 'Next full Moon', utcMs: ms(fm), focus: 'moon', from: 'earth' });
    const nm = Astronomy.SearchMoonPhase(0, start, 40);
    if (nm) out.push({ label: 'Next new Moon', utcMs: ms(nm), focus: 'moon', from: 'earth' });
  } catch {
    /* ignore */
  }
  out.push({
    label: "Halley's Comet perihelion (2061)",
    utcMs: Date.UTC(2061, 6, 28),
    focus: 'halley',
  });
  out.push({
    label: 'Apollo 11 landing (1969)',
    utcMs: Date.UTC(1969, 6, 20, 20, 17),
    focus: 'moon',
    from: 'earth',
  });
  return out.filter((e) => Number.isFinite(e.utcMs)).sort((a, b) => a.utcMs - b.utcMs);
}
