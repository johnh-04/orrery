import './styles.css';
import { BODIES, childrenOf, type BodyDef } from '../astro/bodies';
import { categoryLabel, type DerivedInfo } from '../astro/info';
import type { AstroEvent } from '../astro/events';
import type { BodyState } from '../astro/ephemeris';
import { formatRate, formatUTC, type SimClock } from '../astro/time';
import { KM_PER_AU } from '../astro/ephemeris';
import type { Settings } from '../app/settings';

export interface UiApi {
  clock: SimClock;
  settings: Settings;
  version: string;
  touch: boolean;
  select(id: string | null): void;
  flyTo(id: string): void;
  follow(id: string): void;
  surface(id: string): void;
  freeFrom(id: string): void;
  overview(): void;
  updateSettings(patch: Partial<Settings>): void;
  photoMode(on: boolean): void;
  shoot(): void;
  events(): AstroEvent[];
  jump(e: AstroEvent): void;
  useMyLocation(): void;
}

const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  html = '',
): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};
const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export const FILTERS: { key: keyof Settings['filters']; label: string }[] = [
  { key: 'planet', label: 'Planets' },
  { key: 'dwarf', label: 'Dwarf planets' },
  { key: 'moon', label: 'Moons' },
  { key: 'belt', label: 'Belts' },
  { key: 'comet', label: 'Comets' },
  { key: 'star', label: 'Stars' },
];

const RATES = [
  -31557600, -2629800, -604800, -86400, -3600, -60, -1, 1, 60, 3600, 86400, 604800, 2629800,
  31557600,
];

export class UI {
  readonly root = h('div', 'ui');
  private info = h('section', 'info glass');
  private filters = h('nav', 'filters glass');
  private quick = h('nav', 'quickbar glass');
  private card = h('section', 'card glass');
  private tree = h('section', 'tree glass collapsed');
  private timebar = h('section', 'timebar glass');
  private modes = h('nav', 'modes glass');
  private hud = h('div', 'hud glass');
  private debug = h('section', 'debug glass');
  private settingsModal = h('div', 'modal');
  private aboutModal = h('div', 'modal');
  private toasts = h('div', 'toasts');
  private shutter = h('button', 'shutter');
  private photoExit = h('button', 'btn photo-exit glass', 'Exit photo');
  readonly crosshair = h('div', 'crosshair');
  readonly labels = h('div', 'labels');
  private selected: string | null = null;
  private sheetState: 'peek' | 'half' | 'full' = 'peek';
  private dateEl!: HTMLDivElement;
  private rateEl!: HTMLDivElement;
  private playBtn!: HTMLButtonElement;
  private slider!: HTMLInputElement;
  private eventsSel!: HTMLSelectElement;
  private dateInput!: HTMLInputElement;
  private infoBody = h('div', 'info-body');
  private infoActions = h('div', 'info-actions');
  private infoFor = '';
  private lastInfoHtml = '';
  private fadeTimer = 0;
  layout: 'desktop' | 'phone' = 'desktop';

  constructor(private api: UiApi) {
    document.body.append(
      this.labels,
      this.crosshair,
      this.root,
      this.settingsModal,
      this.aboutModal,
      this.toasts,
      this.shutter,
      this.photoExit,
    );
    if (api.touch) document.documentElement.classList.add('touch');
    const treeToggle = h('button', 'btn tree-toggle glass', '☰ Bodies');
    const wordmark = h('div', 'wordmark', '<b>◉</b> Orrery');
    const fab = h('button', 'btn fab glass', '⋯');
    const searchFab = h('button', 'btn search-fab glass', '⌕');
    this.root.append(
      this.info,
      this.filters,
      this.quick,
      this.card,
      this.tree,
      treeToggle,
      this.timebar,
      this.modes,
      wordmark,
      fab,
      searchFab,
      this.hud,
      this.debug,
    );
    treeToggle.onclick = () => this.toggleTree(true);
    fab.onclick = () => this.modes.classList.toggle('open');
    searchFab.onclick = () => this.toggleTree();
    this.shutter.onclick = () => api.shoot();
    this.photoExit.onclick = () => api.photoMode(false);
    this.buildFilters();
    this.buildQuickbar();
    this.buildTree();
    this.buildTimebar();
    this.buildModes();
    this.buildSettings();
    this.buildAbout();
    this.buildSheet();
    this.card.style.display = 'none';
    api.clock.onChange(() => this.updateTime());
  }

  setLayout(l: 'desktop' | 'phone'): void {
    this.layout = l;
    // desktop: the quick bar is the first row of the time bar (never overlaps); phone: top chip row
    if (l === 'desktop') this.timebar.prepend(this.quick);
    else this.root.append(this.quick);
    this.root.classList.toggle('layout-desktop', l === 'desktop');
    this.root.classList.toggle('layout-phone', l === 'phone');
  }

  // ---------- filters ----------
  private buildFilters() {
    this.filters.innerHTML = '';
    for (const f of FILTERS) {
      const b = h('button', 'btn', f.label);
      b.classList.toggle('active', this.api.settings.filters[f.key]);
      b.onclick = () => {
        const filters = {
          ...this.api.settings.filters,
          [f.key]: !this.api.settings.filters[f.key],
        };
        this.api.updateSettings({ filters });
        b.classList.toggle('active', filters[f.key]);
      };
      this.filters.append(b);
    }
  }

  // ---------- quick navigation: one click to the Sun, the planets and Pluto ----------
  private buildQuickbar() {
    const all = h('button', 'btn quick-btn', '☰ All');
    all.title = 'All bodies and search (⌘F / Ctrl+F)';
    all.onclick = () => this.toggleTree();
    this.quick.append(all);
    const ids = [
      'sun',
      'mercury',
      'venus',
      'earth',
      'mars',
      'jupiter',
      'saturn',
      'uranus',
      'neptune',
      'pluto',
    ];
    for (const id of ids) {
      const b = BODIES.find((x) => x.id === id)!;
      const btn = h('button', 'btn quick-btn', esc(b.name));
      btn.dataset.id = id;
      btn.title = b.key ? `${b.name} (${b.key})` : b.name;
      btn.onclick = () => this.api.flyTo(id);
      this.quick.append(btn);
    }
    const home = h('button', 'btn quick-btn', '⌂ Overview');
    home.title = 'Whole Solar System (Esc)';
    home.onclick = () => this.api.overview();
    this.quick.append(home);
  }

  // ---------- system tree + search ----------
  private buildTree() {
    const input = h('input');
    input.type = 'search';
    input.placeholder = 'Search bodies…';
    input.setAttribute('aria-label', 'Search bodies');
    const list = h('ul');
    const close = h('button', 'btn', 'Close');
    close.style.marginTop = '8px';
    close.onclick = () => this.toggleTree(false);
    this.tree.append(input, list, close);
    const render = () => {
      const q = input.value.trim().toLowerCase();
      list.innerHTML = '';
      const add = (b: BodyDef, child: boolean) => {
        if (q && !b.name.toLowerCase().includes(q)) return;
        const li = h(
          'li',
          child ? 'child' : '',
          `<span>${esc(b.name)}</span><span class="k">${b.key ?? categoryLabel(b)}</span>`,
        );
        li.classList.toggle('sel', b.id === this.selected);
        li.onclick = () => {
          this.api.flyTo(b.id);
          if (this.layout === 'phone') this.toggleTree(false);
        };
        list.append(li);
      };
      for (const b of BODIES.filter((x) => !x.parent || x.parent === 'sun')) {
        add(b, false);
        for (const c of childrenOf(b.id)) add(c, true);
      }
    };
    input.oninput = render;
    input.onkeydown = (e) => {
      if (e.key === 'Enter') {
        const first = list.querySelector('li') as HTMLLIElement | null;
        first?.click();
      }
    };
    this.renderTree = render;
    render();
  }
  private renderTree = () => {};
  toggleTree(open?: boolean): void {
    const isOpen = !this.tree.classList.contains('collapsed');
    const next = open ?? !isOpen;
    this.tree.classList.toggle('collapsed', !next);
    if (next) (this.tree.querySelector('input') as HTMLInputElement).focus();
  }
  focusSearch(): void {
    this.toggleTree(true);
  }

  // ---------- time bar ----------
  private buildTimebar() {
    const c = this.api.clock;
    const row = h('div', 'tb-row');
    const rev = h('button', 'btn icon', '⇆');
    rev.title = 'Reverse';
    const slower = h('button', 'btn icon', '«');
    this.playBtn = h('button', 'btn icon play', '❚❚');
    const faster = h('button', 'btn icon', '»');
    this.dateEl = h('div', 'tb-date');
    this.rateEl = h('div', 'tb-rate');
    const now = h('button', 'btn', 'Now');
    row.append(rev, slower, this.playBtn, faster, this.dateEl, this.rateEl, now);
    const extra = h('div', 'tb-extra');
    this.slider = h('input');
    this.slider.type = 'range';
    this.slider.min = '-7.5';
    this.slider.max = '7.5';
    this.slider.step = '0.01';
    this.slider.title = 'Fine speed (logarithmic)';
    const presets = h('select');
    presets.innerHTML =
      '<option value="">Speed…</option>' +
      RATES.map((r) => `<option value="${r}">${formatRate(r)}</option>`).join('');
    const date = (this.dateInput = h('input'));
    date.type = 'datetime-local';
    date.step = '60';
    date.title = 'Date and time (UTC)';
    this.eventsSel = h('select');
    this.eventsSel.innerHTML = '<option value="">Events…</option>';
    extra.append(presets, this.slider, date, this.eventsSel);
    this.timebar.append(row, extra);

    rev.onclick = () => c.setRate(-c.rate);
    this.playBtn.onclick = () => c.togglePause();
    faster.onclick = () => c.setRate(stepRate(c.rate, 1));
    slower.onclick = () => c.setRate(stepRate(c.rate, -1));
    now.onclick = () => c.now();
    presets.onchange = () => {
      if (presets.value) c.setRate(Number(presets.value));
      if (c.paused) c.togglePause();
      presets.value = '';
    };
    this.slider.oninput = () => {
      const v = Number(this.slider.value);
      c.setRate(Math.sign(v || 1) * Math.pow(10, Math.abs(v)) * (Math.abs(v) < 0.01 ? 0 : 1));
    };
    this.dateEl.onclick = () => {
      if (this.layout === 'phone') this.timebar.classList.toggle('expanded');
      else {
        date.value = new Date(c.utcMs).toISOString().slice(0, 19);
        date.showPicker?.();
      }
    };
    date.onchange = () => {
      const t = Date.parse(date.value + 'Z');
      if (Number.isFinite(t)) c.set(t);
    };
    this.eventsSel.onfocus = () => this.fillEvents();
    this.eventsSel.onpointerdown = () => this.fillEvents();
    this.eventsSel.onchange = () => {
      const ev = this.events[Number(this.eventsSel.value)];
      if (ev) this.api.jump(ev);
      this.eventsSel.value = '';
    };
    this.updateTime();
  }
  private events: AstroEvent[] = [];
  private eventsFor = 0;
  private fillEvents() {
    const c = this.api.clock;
    if (this.events.length && Math.abs(this.eventsFor - c.utcMs) < 86400000) return;
    this.events = this.api.events();
    this.eventsFor = c.utcMs;
    this.eventsSel.innerHTML =
      '<option value="">Events…</option>' +
      this.events
        .map(
          (e, i) =>
            `<option value="${i}">${esc(e.label)} — ${new Date(e.utcMs).toISOString().slice(0, 10)}</option>`,
        )
        .join('');
  }
  updateTime(): void {
    const c = this.api.clock;
    this.dateEl.textContent = formatUTC(c.utcMs);
    this.rateEl.textContent = c.paused ? 'paused' : formatRate(c.rate);
    this.playBtn.textContent = c.paused ? '▶' : '❚❚';
    // the date field always shows the simulation time (today by default), unless being edited
    if (document.activeElement !== this.dateInput)
      this.dateInput.value = new Date(c.utcMs).toISOString().slice(0, 16);
    const lv = c.rate === 0 ? 0 : Math.sign(c.rate) * Math.log10(Math.abs(c.rate));
    if (document.activeElement !== this.slider) this.slider.value = String(lv);
  }

  // ---------- modes ----------
  private modeButtons: Record<string, HTMLButtonElement> = {};
  private buildModes() {
    const s = this.api.settings;
    const mk = (key: string, label: string, on: boolean, fn: () => void) => {
      const b = h('button', 'btn', label);
      b.classList.toggle('active', on);
      b.onclick = fn;
      this.modeButtons[key] = b;
      this.modes.append(b);
    };
    mk('orbits', 'Orbits', s.showOrbits, () =>
      this.api.updateSettings({ showOrbits: !this.api.settings.showOrbits }),
    );
    mk('labels', 'Labels', s.showLabels, () =>
      this.api.updateSettings({ showLabels: !this.api.settings.showLabels }),
    );
    mk('const', 'Constellations', s.showConstellations, () =>
      this.api.updateSettings({ showConstellations: !this.api.settings.showConstellations }),
    );
    mk('sound', s.muted ? '♪ Sound off' : '♪ Sound on', !s.muted, () =>
      this.api.updateSettings({ muted: !this.api.settings.muted }),
    );
    mk('photo', 'Photo', false, () => this.api.photoMode(true));
    mk('settings', 'Settings', false, () => this.openSettings());
  }
  refreshModes(): void {
    const s = this.api.settings;
    this.modeButtons.orbits.classList.toggle('active', s.showOrbits);
    this.modeButtons.labels.classList.toggle('active', s.showLabels);
    this.modeButtons.const.classList.toggle('active', s.showConstellations);
    this.modeButtons.sound.classList.toggle('active', !s.muted);
    this.modeButtons.sound.textContent = s.muted ? '♪ Sound off' : '♪ Sound on';
  }

  // ---------- settings ----------
  private buildSettings() {
    const box = h('div', 'glass');
    this.settingsModal.append(box);
    this.settingsModal.onclick = (e) =>
      e.target === this.settingsModal && this.settingsModal.classList.remove('open');
    this.renderSettings = () => {
      const s = this.api.settings;
      box.innerHTML = '<h2>Settings</h2>';
      const select = (
        label: string,
        value: string,
        opts: [string, string][],
        fn: (v: string) => void,
      ) => {
        const r = h('div', 'row', `<span>${label}</span>`);
        const sel = h('select');
        sel.innerHTML = opts
          .map(([v, t]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${t}</option>`)
          .join('');
        sel.onchange = () => fn(sel.value);
        r.append(sel);
        box.append(r);
      };
      const toggle = (label: string, on: boolean, fn: (v: boolean) => void) => {
        const r = h('div', 'row', `<span>${label}</span>`);
        const t = h('button', 'toggle' + (on ? ' on' : ''));
        t.setAttribute('aria-pressed', String(on));
        t.onclick = () => {
          fn(!on);
          this.renderSettings();
        };
        r.append(t);
        box.append(r);
      };
      const range = (
        label: string,
        value: number,
        min: number,
        max: number,
        step: number,
        fn: (v: number) => void,
      ) => {
        const r = h('div', 'row', `<span>${label}</span>`);
        const i = h('input');
        i.type = 'range';
        i.min = String(min);
        i.max = String(max);
        i.step = String(step);
        i.value = String(value);
        i.oninput = () => fn(Number(i.value));
        r.append(i);
        box.append(r);
      };
      const up = (p: Partial<Settings>) => this.api.updateSettings(p);
      select(
        'Scale',
        s.scale,
        [
          ['true', 'True scale'],
          ['visual', 'Visual scale'],
        ],
        (v) => up({ scale: v as Settings['scale'] }),
      );
      select(
        'Graphics quality',
        s.quality,
        [
          ['auto', 'Automatic'],
          ['low', 'Low'],
          ['medium', 'Medium'],
          ['high', 'High'],
          ['ultra', 'Ultra'],
        ],
        (v) => up({ quality: v as Settings['quality'] }),
      );
      range('Exposure', s.exposure, -3, 3, 0.1, (v) => up({ exposure: v }));
      range('Night-side visibility', s.nightFill, 0, 0.3, 0.01, (v) => up({ nightFill: v }));
      select(
        'Units',
        s.units,
        [
          ['km', 'Kilometres'],
          ['au', 'Astronomical units'],
        ],
        (v) => up({ units: v as Settings['units'] }),
      );
      range('Sensitivity', s.sensitivity, 0.25, 3, 0.05, (v) => up({ sensitivity: v }));
      select(
        'Frame-rate cap',
        String(s.fpsCap),
        [
          ['30', '30 fps'],
          ['60', '60 fps'],
          ['120', '120 fps (ProMotion)'],
        ],
        (v) => up({ fpsCap: Number(v) as Settings['fpsCap'] }),
      );
      toggle('Gyroscope look-around', s.gyro, (v) => up({ gyro: v }));
      toggle('Battery saver', s.batterySaver, (v) => up({ batterySaver: v }));
      toggle('Ecliptic plane', s.showEcliptic, (v) => up({ showEcliptic: v }));
      toggle('Debug panel', s.showDebug, (v) => up({ showDebug: v }));
      toggle('Ambient soundtrack', !s.muted, (v) => up({ muted: !v }));
      const loc = h('div', 'row', '<span>Surface view on Earth</span>');
      const lb = h('button', 'btn', 'Use my location');
      lb.onclick = () => this.api.useMyLocation();
      loc.append(lb);
      box.append(loc);
      const foot = h('div', 'row');
      const about = h('button', 'btn', 'About & credits');
      about.onclick = () => {
        this.settingsModal.classList.remove('open');
        this.aboutModal.classList.add('open');
      };
      const close = h('button', 'btn primary', 'Done');
      close.onclick = () => this.settingsModal.classList.remove('open');
      foot.append(about, close);
      box.append(foot);
    };
  }
  private renderSettings = () => {};
  openSettings(): void {
    this.renderSettings();
    this.settingsModal.classList.add('open');
  }

  private buildAbout() {
    const box = h('div', 'glass about');
    box.innerHTML = `
      <h2>Orrery <span style="color:var(--muted);font-size:13px">v${esc(this.api.version)}</span></h2>
      <p>An immersive, scientifically accurate explorer of the real Solar System. Positions and
      orientations are computed for the simulation date: planets, the Moon and the Galilean moons with
      <a href="https://github.com/cosinekitty/astronomy" target="_blank" rel="noopener">Astronomy Engine</a>
      (VSOP87 / ELP / L1.2 theories, IAU 2015 rotation), other moons from JPL mean elements, bodies'
      orientation from the IAU WGCCRE reports.</p>
      <h3 class="section">Credits</h3>
      <ul>
        <li>Planetary and satellite images: NASA, JPL-Caltech, USGS Astrogeology, NASA Goddard SVS,
        Space Science Institute — public domain (see CREDITS.md for each file).</li>
        <li>Star catalogue: HYG database (Hipparcos, Yale Bright Star, Gliese) via d3-celestial
        (BSD-3-Clause, © Olaf Frohn).</li>
        <li>Satellite mean elements and reference values: JPL Solar System Dynamics.</li>
        <li>Rendering: three.js (MIT). Ephemerides: astronomy-engine (MIT).</li>
      </ul>
      <p>Code: MIT licence · <a href="https://github.com/johnh-04/orrery" target="_blank" rel="noopener">github.com/johnh-04/orrery</a></p>`;
    const close = h('button', 'btn primary', 'Close');
    close.onclick = () => this.aboutModal.classList.remove('open');
    box.append(close);
    this.aboutModal.append(box);
    this.aboutModal.onclick = (e) =>
      e.target === this.aboutModal && this.aboutModal.classList.remove('open');
  }
  openAbout(): void {
    this.aboutModal.classList.add('open');
  }

  // ---------- bottom sheet (phone) ----------
  private buildSheet() {
    let startY = 0,
      startT = 0,
      dragging = false;
    const states: ('peek' | 'half' | 'full')[] = ['peek', 'half', 'full'];
    this.info.addEventListener('pointerdown', (e) => {
      if (this.layout !== 'phone') return;
      if ((e.target as HTMLElement).closest('button')) return;
      if (this.sheetState !== 'peek' && this.info.scrollTop > 0) return;
      dragging = true;
      startY = e.clientY;
      startT = performance.now();
    });
    window.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      const dy = e.clientY - startY;
      const fast = performance.now() - startT < 250;
      let i = states.indexOf(this.sheetState);
      if (Math.abs(dy) < 6) i = i === 0 ? 1 : i;
      else if (dy < 0) i = Math.min(2, i + (fast || dy < -120 ? 1 : 1));
      else i = Math.max(0, i - (dy > 250 ? 2 : 1));
      this.setSheet(states[i]);
    });
  }
  setSheet(s: 'peek' | 'half' | 'full'): void {
    this.sheetState = s;
    this.info.classList.toggle('half', s === 'half');
    this.info.classList.toggle('full', s === 'full');
    this.root.classList.toggle('sheet-open', s !== 'peek');
  }

  // ---------- selection ----------
  setSelected(id: string | null): void {
    this.selected = id;
    for (const b of this.quick.querySelectorAll<HTMLButtonElement>('.quick-btn'))
      b.classList.toggle('active', !!id && b.dataset.id === id);
    this.renderTree();
    if (!id) {
      this.card.style.display = 'none';
      return;
    }
    const b = BODIES.find((x) => x.id === id)!;
    this.card.style.display = '';
    this.card.innerHTML = `<h4>${esc(b.name)}</h4><div class="sub">${categoryLabel(b)}${b.parent && b.parent !== 'sun' ? ` of ${esc(BODIES.find((x) => x.id === b.parent)!.name)}` : ''}</div>`;
    const actions = h('div', 'actions');
    const mk = (label: string, fn: () => void, primary = false) => {
      const btn = h('button', 'btn' + (primary ? ' primary' : ''), label);
      btn.onclick = fn;
      actions.append(btn);
    };
    mk('Fly to', () => this.api.flyTo(id), true);
    mk('Follow', () => this.api.follow(id));
    mk('View from surface', () => this.api.surface(id));
    mk('Free flight from here', () => this.api.freeFrom(id));
    this.card.append(actions);
    if (this.layout === 'phone') {
      this.card.classList.add('hidden-phone');
      if (this.sheetState === 'peek') this.setSheet('peek');
    }
  }

  // ---------- info panel ----------
  updateInfo(state: BodyState, d: DerivedInfo, earthState: BodyState): void {
    const b = state.def;
    const s = this.api.settings;
    const dist = (km: number) =>
      s.units === 'au' || km > 5e7
        ? `${(km / KM_PER_AU).toFixed(km > 1.5e9 ? 2 : 4)} AU`
        : `${fmt(km)} km`;
    const o = d.orbit;
    const period = o
      ? o.period > 730
        ? `${(o.period / 365.25).toFixed(2)} years`
        : `${o.period.toFixed(o.period < 2 ? 4 : 2)} days`
      : '—';
    const rot = b.rotationHours;
    const rotStr =
      Math.abs(rot) > 72
        ? `${(Math.abs(rot) / 24).toFixed(2)} days`
        : `${Math.abs(rot).toFixed(2)} h`;
    const lt = d.lightTimeEarthS;
    const ltStr =
      lt > 3600
        ? `${(lt / 3600).toFixed(2)} h`
        : lt > 60
          ? `${(lt / 60).toFixed(1)} min`
          : `${lt.toFixed(2)} s`;
    const kv = (rows: [string, string][]) =>
      `<dl class="kv">${rows.map(([k, v]) => (v.length > 22 ? `<dt style="grid-column:1/-1">${k}</dt><dd class="wrap">${v}</dd>` : `<dt>${k}</dt><dd>${v}</dd>`)).join('')}</dl>`;
    const sec = (t: string) => `<h3 class="section">${t}</h3>`;
    let html = `<div class="sheet-handle"></div><div class="title"><h2>${esc(b.name)}</h2><span class="kind">${categoryLabel(b)}</span></div>`;
    if (o) {
      html +=
        sec('Orbit') +
        kv([
          [`Distance from ${o.centre}`, dist(d.distParentKm)],
          ['Semi-major axis', dist(o.a)],
          ['Eccentricity', o.e.toFixed(4)],
          [`Inclination (${o.inclinationRef})`, `${o.i.toFixed(2)}°`],
          ['Orbital period', period],
          ['Orbit completed (since periapsis)', `${o.percent.toFixed(1)}%`],
          ['Orbital speed', `${d.speedKmS.toFixed(2)} km/s`],
        ]) +
        `<div class="progress"><div style="width:${o.percent.toFixed(1)}%"></div></div>`;
    }
    html +=
      sec('Physical') +
      kv([
        ['Mean radius', `${fmt(b.radius)} km`],
        ['Mass', `${b.mass.toExponential(3).replace('e+', ' × 10^')} kg`],
        ['Surface gravity', `${d.gravity.toFixed(2)} m/s²`],
        ['Rotation period', `${rotStr}${rot < 0 ? ' (retrograde)' : ''}`],
        ['Axial tilt', `${b.tilt.toFixed(2)}°`],
        ['Temperature', esc(b.temperature)],
        ['Atmosphere', esc(b.atmosphere)],
      ]);
    const rows: [string, string][] = [];
    if (b.id !== 'earth')
      rows.push(['Distance from Earth', dist(d.distEarthKm)], ['Light time from Earth', ltStr]);
    if (b.id !== 'sun') rows.push(['Distance from Sun', dist(d.distSunKm)]);
    if (d.seasons)
      rows.push(['Northern hemisphere', d.seasons.north], ['Southern hemisphere', d.seasons.south]);
    if (b.id !== 'sun')
      rows.push([
        'Sub-solar point',
        `${d.subSolar.lat.toFixed(2)}°, ${d.subSolar.lon.toFixed(2)}°`,
      ]);
    html += sec('Now') + kv(rows);
    html +=
      sec('Facts') + `<ul class="facts">${b.facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>`;
    // only touch the DOM when something visible changed (keeps scrolling, hover and taps intact)
    if (html !== this.lastInfoHtml) {
      this.infoBody.innerHTML = html;
      this.lastInfoHtml = html;
    }
    if (!this.infoBody.isConnected) this.info.append(this.infoBody, this.infoActions);
    if (this.infoFor !== b.id) {
      this.infoFor = b.id;
      this.infoActions.innerHTML = '';
      for (const [label, fn] of [
        ['Fly to', () => this.api.flyTo(b.id)],
        ['Follow', () => this.api.follow(b.id)],
        ['From surface', () => this.api.surface(b.id)],
        ['Free flight', () => this.api.freeFrom(b.id)],
      ] as [string, () => void][]) {
        const btn = h('button', 'btn', label);
        btn.onclick = fn;
        this.infoActions.append(btn);
      }
    }
    void earthState;
  }

  updateDebug(state: BodyState, d: DerivedInfo, jdUT: number, jdTT: number, deltaT: number): void {
    const s = this.api.settings;
    this.debug.classList.toggle('show', s.showDebug);
    if (!s.showDebug) return;
    const o = state.orient;
    const rows: [string, string][] = [
      ['Body', state.def.name],
      ['JD (UT)', jdUT.toFixed(6)],
      ['JD (TT)', jdTT.toFixed(6)],
      ['ΔT', `${deltaT.toFixed(2)} s`],
      ['Ecl. lon (J2000, helio)', `${d.eclLon.toFixed(5)}°`],
      ['Ecl. lat (J2000, helio)', `${d.eclLat.toFixed(5)}°`],
      ['Distance from Sun', `${(d.distSunKm / KM_PER_AU).toFixed(8)} AU`],
      ['Distance from Earth', `${(d.distEarthKm / KM_PER_AU).toFixed(8)} AU`],
      ['Geocentric RA (J2000)', `${(d.geoRA / 15).toFixed(5)} h`],
      ['Geocentric Dec (J2000)', `${d.geoDec.toFixed(5)}°`],
      ['Sub-solar lat', `${d.subSolar.lat.toFixed(4)}°`],
      ['Sub-solar lon (E)', `${d.subSolar.lon.toFixed(4)}°`],
      ['Pole RA / Dec', `${o.poleRA.toFixed(4)}° / ${o.poleDec.toFixed(4)}°`],
      ['Prime meridian W', `${o.W.toFixed(4)}°`],
      ['Helio x, y, z (km)', state.pos.map((v) => v.toExponential(6)).join('<br>')],
    ];
    this.debug.innerHTML =
      '<h3 class="section">Debug — geometric, ICRF</h3><dl class="kv">' +
      rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('') +
      '</dl>';
  }

  updateHud(show: boolean, speed: number, nearest: string, altitude: number): void {
    this.hud.classList.toggle('show', show);
    this.crosshair.classList.toggle('show', show);
    if (!show) return;
    const sp = speed > 1e5 ? `${(speed / 299792.458).toFixed(2)} c` : `${fmt(speed)} km/s`;
    this.hud.innerHTML = `<span>Speed <b>${sp}</b></span><span>Nearest <b>${esc(nearest)}</b></span><span>Altitude <b>${altitude > 1e7 ? (altitude / KM_PER_AU).toFixed(3) + ' AU' : fmt(altitude) + ' km'}</b></span>`;
  }

  /** Auto-hide panels in free flight / photo mode. */
  setFaded(f: boolean): void {
    this.root.classList.toggle('faded', f);
  }
  bumpFade(free: boolean): void {
    this.setFaded(false);
    clearTimeout(this.fadeTimer);
    if (free) this.fadeTimer = window.setTimeout(() => this.setFaded(true), 2500);
  }
  setPhoto(on: boolean): void {
    this.setFaded(on);
    this.shutter.classList.toggle('show', on);
    this.photoExit.classList.toggle('show', on);
    this.labels.style.display = on ? 'none' : '';
  }

  toast(msg: string, action?: { label: string; fn: () => void }, ms = 4000): void {
    const t = h('div', 'toast glass', `<span>${esc(msg)}</span>`);
    if (action) {
      const b = h('button', 'btn primary', esc(action.label));
      b.onclick = () => {
        action.fn();
        t.remove();
      };
      t.append(b);
    }
    this.toasts.append(t);
    if (ms > 0) setTimeout(() => t.remove(), ms);
  }
}

export function stepRate(rate: number, dir: 1 | -1): number {
  const sign = rate < 0 ? -1 : 1;
  const mags = RATES.filter((r) => r > 0);
  const a = Math.abs(rate);
  let i = mags.findIndex((m) => m >= a - 1e-9);
  if (i < 0) i = mags.length - 1;
  i = Math.max(0, Math.min(mags.length - 1, i + dir));
  return sign * mags[i];
}

export function fmt(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 1e9) return n.toExponential(3);
  return n.toLocaleString('en-US', {
    maximumFractionDigits: Math.abs(n) < 10 ? 2 : Math.abs(n) < 1000 ? 1 : 0,
  });
}
