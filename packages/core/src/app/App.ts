import * as THREE from 'three';
import { BODIES, BODY_MAP, PLANET_KEYS, childrenOf, type BodyDef } from '../astro/bodies';
import {
  computeSystem,
  relativeVelocity,
  type BodyState,
  KM_PER_AU,
  subSolar,
  relativePosition,
} from '../astro/ephemeris';
import { derive } from '../astro/info';
import { upcomingEvents, type AstroEvent } from '../astro/events';
import { osculating, sampleConic } from '../astro/kepler';
import { add, len, norm, scale, sub, type Vec3, type Mat3 } from '../astro/math';
import { SimClock, deltaT, jdTT, jdUT, makeSimTime, type SimTime } from '../astro/time';
import { CameraController, type SceneQuery } from '../camera/CameraController';
import { Gyro, Input } from '../input/Input';
import { detectPlatform, layoutFor, type PlatformInfo } from '../platform/detect';
import { createNative, type Native } from '../platform/native';
import { Persisted, createStorage } from '../platform/storage';
import { BodyVisual, type Occluder } from '../render/BodyVisual';
import {
  Belt,
  BodyDots,
  CometTails,
  GRID_COLOR,
  OrbitLine,
  eclipticGrid,
  setOverlayExposure,
} from '../render/Extras';
import { QUALITY, autoQuality, type Quality } from '../render/quality';
import { Renderer } from '../render/Renderer';
import { Sky, loadStarData } from '../render/Sky';
import { TextureManager } from '../render/textures';
import { UI, stepRate } from '../ui/UI';
import { Ambient } from '../audio/Ambient';
import { DEFAULT_SETTINGS, VISUAL, type Settings } from './settings';

const SUN_GM = 132712440041.93938;
const SUN_GAIN = 1.9;
const tmp = new THREE.Vector3();
const toV = (v: Vec3, out = new THREE.Vector3()) => out.set(v[0], v[1], v[2]);

export class App {
  platform!: PlatformInfo;
  native!: Native;
  settings!: Persisted<Settings>;
  clock = new SimClock();
  renderer!: Renderer;
  sky?: Sky;
  textures!: TextureManager;
  camera!: CameraController;
  input!: Input;
  gyro = new Gyro();
  ui!: UI;
  ambient = new Ambient();
  quality!: Quality;

  private visuals = new Map<string, BodyVisual>();
  private orbits = new Map<string, OrbitLine>();
  private labels = new Map<string, HTMLDivElement>();
  private constLabels: HTMLDivElement[] = [];
  private starLabels: HTMLDivElement[] = [];
  private mainBelt!: Belt;
  private kuiper!: Belt;
  private comet = new CometTails();
  private dots = new BodyDots(BODIES.length);
  private grid = eclipticGrid();

  private t!: SimTime;
  private system!: Map<string, BodyState>;
  private display = new Map<string, Vec3>();
  private displayR = new Map<string, number>();
  selected: string | null = 'earth';
  private photo = false;
  private uiHidden = false;
  private lastFrame = 0;
  private lastInteract = 0;
  private lastInfo = 0;
  private lastOrbit = 0;
  private lastOrbitSim = 0;
  private paused = false;
  private dirty = true;
  private exposureLog = 0;
  private gyroBase?: { cam: THREE.Quaternion; dev: THREE.Quaternion };
  private firstFrame = true;
  private audioArmed = false;

  async start(canvas: HTMLCanvasElement): Promise<void> {
    this.platform = detectPlatform();
    if (this.platform.shell === 'electron' && this.platform.os === 'macos') {
      // hidden-inset title bar: give the window a draggable strip beside the traffic lights
      document.documentElement.classList.add('electron-mac');
      const bar = document.createElement('div');
      bar.className = 'titlebar-drag';
      bar.addEventListener('dblclick', () => window.orreryNative?.toggleMaximize?.());
      document.body.append(bar);
    }
    const storage = await createStorage(this.platform);
    this.settings = new Persisted(storage, 'orrery.settings', DEFAULT_SETTINGS);
    await this.settings.load();
    this.native = await createNative(this.platform);

    this.renderer = new Renderer(canvas);
    this.quality = this.resolveQuality();
    this.renderer.setQuality(this.quality);
    this.textures = new TextureManager(this.renderer.gl, this.quality.textureTier);
    this.textures.onLoaded = () => (this.dirty = true);
    await this.textures.init();

    this.t = makeSimTime(this.clock.utcMs);
    this.system = computeSystem(this.t);
    this.computeDisplay();

    const scene = this.renderer.scene;
    for (const def of BODIES) {
      const v = new BodyVisual(def, this.quality.sphereSegments, this.textures);
      this.visuals.set(def.id, v);
      scene.add(v.group);
      if (def.id !== 'sun') {
        const color = new THREE.Color(
          def.category === 'moon'
            ? 0x6f8fb8
            : def.category === 'dwarf'
              ? 0xa08f70
              : def.category === 'comet'
                ? 0x7fc8ff
                : 0x8fb4e8,
        );
        const o = new OrbitLine(color);
        this.orbits.set(def.id, o);
        scene.add(o.line);
      }
    }
    this.mainBelt = new Belt('main', this.quality.mainBelt);
    this.kuiper = new Belt('kuiper', this.quality.kuiperBelt);
    scene.add(
      this.mainBelt.points,
      this.kuiper.points,
      this.comet.group,
      this.dots.points,
      this.grid,
    );

    const query: SceneQuery = {
      pos: (id) => this.display.get(id)!,
      radius: (id) => this.displayR.get(id)!,
      orient: (id) => this.system.get(id)!.orient.m,
      nearest: (p) => this.nearest(p),
      sunDir: (id) => norm(sub([0, 0, 0], this.display.get(id)!)),
    };
    this.camera = new CameraController(query);
    this.camera.onArrive = (id) => this.select(id);
    this.camera.setFocusImmediate('earth', this.camera.defaultDistance('earth') * 1.3);
    this.camera.faceSunlit('earth');
    this.camera.sensitivity = this.settings.value.sensitivity;
    this.camera.segments = this.quality.sphereSegments;

    this.ui = new UI({
      clock: this.clock,
      settings: this.settings.value,
      version: __APP_VERSION__,
      touch: this.platform.touch,
      select: (id) => this.select(id),
      flyTo: (id) => this.flyTo(id),
      follow: (id) => {
        this.select(id);
        this.camera.setFocusImmediate(
          id,
          Math.max(
            this.camera.defaultDistance(id),
            len(sub(this.camera.pos, this.display.get(id)!)),
          ),
        );
      },
      surface: (id) => this.surface(id),
      freeFrom: (id) => {
        this.select(id);
        if (this.camera.mode !== 'orbit' || this.camera.focus !== id)
          this.camera.flyTo(id, { then: 'free' });
        else this.camera.startFree(id);
      },
      overview: () => this.camera.overview(),
      updateSettings: (p) => this.updateSettings(p),
      photoMode: (on) => this.setPhoto(on),
      shoot: () => void this.shoot(),
      events: () => upcomingEvents(this.clock.utcMs),
      jump: (e) => this.jump(e),
      useMyLocation: () => this.useMyLocation(),
    });
    this.ui.setLayout(layoutFor(this.platform));
    this.ui.setSelected(this.selected);
    this.input = new Input(
      canvas,
      {
        mode: () => this.camera.mode,
        pick: (x, y) => this.pick(x, y),
        select: (id) => this.select(id),
        flyTo: (id) => this.flyTo(id),
        showInfo: (id) => {
          this.select(id);
          this.ui.setSheet('half');
        },
        key: (code, e) => this.onKey(code, e),
        interacted: () => {
          this.lastInteract = performance.now();
          this.dirty = true;
          this.ui.bumpFade(this.camera.mode === 'free' && !this.photo);
          // first gesture: audio may start now (browser autoplay rules)
          if (!this.audioArmed) {
            this.audioArmed = true;
            this.ambient.setMuted(this.settings.value.muted);
          }
        },
      },
      this.platform.touch,
    );

    // labels
    for (const def of BODIES) {
      const el = document.createElement('div');
      el.className = `label body ${def.category}`;
      el.textContent = def.name;
      el.title = `${def.name} — click to select, double-click to fly there`;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.select(def.id);
      });
      el.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        this.flyTo(def.id);
      });
      this.ui.labels.append(el);
      this.labels.set(def.id, el);
    }

    loadStarData().then((data) => {
      this.sky = new Sky(data, this.renderer.pixelRatio);
      this.renderer.setSky(this.sky.scene, this.sky.camera);
      for (const l of this.sky.labels) {
        const el = document.createElement('div');
        el.className = 'label const';
        el.textContent = l.name;
        this.ui.labels.append(el);
        this.constLabels.push(el);
      }
      for (const l of this.sky.starLabels) {
        const el = document.createElement('div');
        el.className = 'label star';
        el.textContent = l.name;
        this.ui.labels.append(el);
        this.starLabels.push(el);
      }
      this.applySettings();
      this.dirty = true;
    });

    this.applySettings();
    this.native.onPause((p) => {
      this.paused = p;
      this.ambient.suspend(p);
      if (!p) {
        this.lastFrame = performance.now();
        this.dirty = true;
      }
    });
    window.addEventListener('resize', () => {
      this.renderer.resize();
      this.ui.setLayout(layoutFor(this.platform));
      this.dirty = true;
    });
    this.clock.onChange(() => (this.dirty = true));
    this.hookDesktop();

    requestAnimationFrame(this.frame);
  }

  private resolveQuality(): Quality {
    const s = this.settings.value;
    const name = s.quality === 'auto' ? autoQuality(this.platform) : s.quality;
    const q = { ...QUALITY[name] };
    if (s.batterySaver) {
      q.bloom = false;
      q.renderScale *= 0.75;
      q.mainBelt = Math.min(q.mainBelt, 3000);
      q.kuiperBelt = Math.min(q.kuiperBelt, 2000);
    }
    return q;
  }

  updateSettings(p: Partial<Settings>): void {
    const before = { ...this.settings.value };
    this.settings.update(p);
    if (p.gyro !== undefined && p.gyro !== before.gyro) {
      if (p.gyro)
        void this.gyro.enable(this.platform.needsMotionPermission).then((ok) => {
          if (!ok) {
            this.settings.update({ gyro: false });
            this.ui.toast('Motion access was not granted');
          }
        });
      else {
        this.gyro.disable();
        this.gyroBase = undefined;
        this.camera.gyroQuat = undefined;
      }
    }
    if (p.quality !== undefined || p.batterySaver !== undefined) {
      this.quality = this.resolveQuality();
      this.renderer.setQuality(this.quality);
      this.textures.tier = this.quality.textureTier;
      for (const v of this.visuals.values()) v.setSegments(this.quality.sphereSegments);
      this.camera.segments = this.quality.sphereSegments;
    }
    if (p.scale !== undefined && p.scale !== before.scale) {
      // keep the camera at the same relative distance in units of the focused body's radius
      const id = this.camera.focus;
      const r0 = this.displayR.get(id)!;
      this.computeDisplay();
      const r1 = this.displayR.get(id)!;
      if (this.camera.mode === 'orbit')
        this.camera.setFocusImmediate(id, (this.camera.dist / r0) * r1);
      this.lastOrbit = 0;
    }
    if (p.muted !== undefined) this.ambient.setMuted(p.muted);
    this.applySettings();
    this.dirty = true;
  }

  private applySettings() {
    const s = this.settings.value;
    this.camera.sensitivity = s.sensitivity;
    this.renderer.exposureBias = s.exposure;
    this.renderer.targetFps = s.batterySaver ? 30 : s.fpsCap;
    this.mainBelt.points.visible = s.filters.belt;
    this.kuiper.points.visible = s.filters.belt;
    this.grid.visible = s.showEcliptic;
    if (this.sky) {
      this.sky.constellations.visible = s.showConstellations;
      this.sky.ecliptic.visible = s.showEcliptic;
      this.sky.scene.visible = s.filters.star;
    }
    this.ui?.refreshModes();
  }

  // ---------- scene layout ----------
  private computeDisplay() {
    const visual = this.settings.value.scale === 'visual';
    for (const def of BODIES) {
      const st = this.system.get(def.id)!;
      let p = st.pos;
      if (visual && def.parent && def.parent !== 'sun') {
        const parentTrue = this.system.get(def.parent)!.pos;
        const parentDisp = this.display.get(def.parent)!;
        p = add(parentDisp, scale(sub(st.pos, parentTrue), VISUAL.satelliteDistance));
      }
      this.display.set(def.id, p);
      this.displayR.set(
        def.id,
        visual ? def.radius * (def.id === 'sun' ? VISUAL.sunRadius : VISUAL.radius) : def.radius,
      );
    }
  }
  private scaleOf(def: BodyDef) {
    if (this.settings.value.scale !== 'visual') return 1;
    return def.id === 'sun' ? VISUAL.sunRadius : VISUAL.radius;
  }

  private nearest(p: Vec3): { id: string; altitude: number } {
    let best = 'sun',
      alt = Infinity;
    for (const def of BODIES) {
      const a = len(sub(p, this.display.get(def.id)!)) - this.displayR.get(def.id)!;
      // weight by size so that big bodies "capture" the camera from further away
      const w = a / Math.max(1, Math.sqrt(this.displayR.get(def.id)!));
      if (w < alt / Math.max(1, Math.sqrt(this.displayR.get(best)!)) || alt === Infinity) {
        best = def.id;
        alt = a;
      }
    }
    return { id: best, altitude: alt };
  }

  // ---------- actions ----------
  select(id: string | null): void {
    if (id === this.selected) return;
    this.selected = id;
    this.ui.setSelected(id);
    if (id) this.native.haptic();
    this.lastInfo = 0;
    this.dirty = true;
  }

  flyTo(id: string): void {
    this.input?.stopInertia();
    this.select(id);
    this.camera.flyTo(id);
  }

  surface(id: string): void {
    this.select(id);
    const st = this.system.get(id)!;
    let lat: number, lon: number;
    if (id === 'earth') {
      lat = this.settings.value.homeLat;
      lon = this.settings.value.homeLon;
    } else {
      const ss = subSolar(st);
      lat = Math.max(-70, Math.min(70, ss.lat));
      lon = ss.lon - 55;
    }
    this.camera.startSurface(id, lat, lon);
    this.ui.toast(
      `Standing on ${st.def.name} at ${lat.toFixed(1)}°, ${lon.toFixed(1)}°${this.platform.touch ? ' — enable the gyroscope in Settings to look around' : ''}`,
    );
  }

  private useMyLocation() {
    if (!navigator.geolocation) return this.ui.toast('Location is not available');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        this.settings.update({ homeLat: p.coords.latitude, homeLon: p.coords.longitude });
        this.surface('earth');
      },
      () => this.ui.toast('Location permission denied'),
      { enableHighAccuracy: false, timeout: 10000 },
    );
  }

  private jump(e: AstroEvent) {
    this.clock.set(e.utcMs);
    this.clock.setRate(e.label.includes('eclipse') || e.label.includes('Transit') ? 60 : 1);
    this.t = makeSimTime(this.clock.utcMs);
    this.system = computeSystem(this.t);
    this.computeDisplay();
    this.select(e.focus);
    if (e.from) this.camera.lookFrom(e.from, e.focus);
    else this.camera.flyTo(e.focus);
    this.lastOrbit = 0;
  }

  private setPhoto(on: boolean) {
    this.photo = on;
    this.ui.setPhoto(on);
    this.dirty = true;
  }

  private async shoot() {
    const url = this.renderer.capture();
    try {
      this.ui.toast(await this.native.saveScreenshot(url));
    } catch (e) {
      this.ui.toast(`Could not save the screenshot: ${(e as Error).message}`);
    }
  }

  private cycleMoons(dir: 1 | -1) {
    const cur = this.selected ? BODY_MAP.get(this.selected)! : BODY_MAP.get(this.camera.focus)!;
    const planet = cur.parent && cur.parent !== 'sun' ? cur.parent : cur.id;
    const moons = childrenOf(planet);
    if (!moons.length) return;
    const i = moons.findIndex((m) => m.id === cur.id);
    const next =
      i < 0
        ? dir > 0
          ? moons[0]
          : moons[moons.length - 1]
        : moons[(i + dir + moons.length) % moons.length];
    this.flyTo(next.id);
  }

  private onKey(code: string, e: KeyboardEvent) {
    const s = this.settings.value;
    if ((e.metaKey || e.ctrlKey) && code === 'KeyF') {
      e.preventDefault();
      this.ui.focusSearch();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const digit = /^Digit([1-8])$/.exec(code);
    if (digit) {
      const p = PLANET_KEYS.find((b) => b.key === Number(digit[1]));
      if (p) this.flyTo(p.id);
      return;
    }
    switch (code) {
      case 'Tab':
        e.preventDefault();
        this.cycleMoons(e.shiftKey ? -1 : 1);
        break;
      case 'Gamepad.Next':
        this.cycleMoons(1);
        break;
      case 'Gamepad.Prev':
        this.cycleMoons(-1);
        break;
      case 'Gamepad.A':
        if (this.selected) this.flyTo(this.selected);
        break;
      case 'KeyF':
        if (this.camera.mode === 'free')
          this.camera.setFocusImmediate(
            this.camera.anchor,
            len(sub(this.camera.pos, this.display.get(this.camera.anchor)!)),
          );
        else this.camera.startFree();
        this.ui.bumpFade(this.camera.mode === 'free');
        if (this.camera.mode !== 'free' && document.pointerLockElement) document.exitPointerLock();
        break;
      case 'KeyO':
        if (this.camera.mode !== 'orbit') {
          const id = this.camera.mode === 'free' ? this.camera.anchor : this.camera.focus;
          this.camera.setFocusImmediate(
            id,
            Math.max(
              this.camera.defaultDistance(id),
              len(sub(this.camera.pos, this.display.get(id)!)),
            ),
          );
          if (document.pointerLockElement) document.exitPointerLock();
          this.ui.bumpFade(false);
        }
        break;
      case 'Escape':
        if (this.photo) this.setPhoto(false);
        else this.camera.overview();
        break;
      case 'Space':
        e.preventDefault();
        this.clock.togglePause();
        break;
      case 'BracketRight':
        this.clock.setRate(stepRate(this.clock.rate, 1));
        break;
      case 'BracketLeft':
        this.clock.setRate(stepRate(this.clock.rate, -1));
        break;
      case 'KeyN':
        this.clock.now();
        break;
      case 'KeyH':
        this.uiHidden = !this.uiHidden;
        this.ui.setFaded(this.uiHidden);
        this.ui.labels.style.display = this.uiHidden ? 'none' : '';
        break;
      case 'KeyL':
        this.updateSettings({ showLabels: !s.showLabels });
        break;
      case 'KeyP':
        this.setPhoto(!this.photo);
        break;
    }
  }

  private hookDesktop() {
    const b = window.orreryNative;
    if (!b) return;
    b.onMenu((action) => {
      if (action === 'about') this.ui.openAbout();
      else if (action === 'preferences') this.ui.openSettings();
      else if (action === 'screenshot') void this.shoot();
      else if (action === 'search') this.ui.focusSearch();
      else if (action === 'overview') this.camera.overview();
      else if (action === 'now') this.clock.now();
      else if (action === 'photo') this.setPhoto(!this.photo);
    });
    b.onUpdateAvailable((i) => this.ui.toast(`Update available: v${i.version} — downloading…`));
    b.onUpdateDownloaded((i) =>
      this.ui.toast(
        `Version ${i.version} is ready`,
        { label: 'Restart & update', fn: () => b.installUpdate() },
        0,
      ),
    );
  }

  showUpdateBanner(reload: () => void): void {
    this.ui.toast('New version available', { label: 'Tap to reload', fn: reload }, 0);
  }

  // ---------- picking ----------
  private focalPx() {
    const h = this.renderer.gl.domElement.clientHeight;
    return h / 2 / Math.tan((this.renderer.camera.fov * Math.PI) / 360);
  }

  private pick(x: number, y: number): string | null {
    const cam = this.renderer.camera;
    const w = window.innerWidth,
      h = window.innerHeight;
    const f = this.focalPx();
    let best: string | null = null,
      bestScore = Infinity;
    const filt = this.settings.value.filters;
    for (const def of BODIES) {
      if (def.category !== 'star' && !filt[def.category]) continue;
      const rel = sub(this.display.get(def.id)!, this.camera.pos);
      toV(rel, tmp).applyQuaternion(cam.quaternion.clone().invert());
      if (tmp.z >= 0) continue;
      const d = tmp.length();
      const sx = (tmp.x / -tmp.z) * f + w / 2;
      const sy = (-tmp.y / -tmp.z) * f + h / 2;
      const rpx = (this.displayR.get(def.id)! / d) * f;
      const dist = Math.hypot(sx - x, sy - y);
      if (dist < Math.max(rpx, 18)) {
        const score = dist / Math.max(rpx, 18) + d * 1e-15;
        if (score < bestScore) {
          bestScore = score;
          best = def.id;
        }
      }
    }
    return best;
  }

  // ---------- frame ----------
  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    if (this.paused) return;
    const cap = this.settings.value.batterySaver ? 30 : this.settings.value.fpsCap;
    const elapsed = now - this.lastFrame;
    if (this.lastFrame && elapsed < 1000 / cap - 2) return;
    const dt = Math.min(0.1, this.lastFrame ? elapsed / 1000 : 0.016);
    this.lastFrame = now;

    const timeMoved = this.clock.tick(dt);
    const inp = this.input.consume(dt);
    const active =
      timeMoved ||
      this.dirty ||
      this.camera.isMoving ||
      now - this.lastInteract < 600 ||
      this.gyro.enabled ||
      this.camera.mode === 'free';
    if (!active) return; // static scene: skip rendering to save battery
    this.dirty = false;

    this.t = makeSimTime(this.clock.utcMs);
    this.system = computeSystem(this.t);
    this.computeDisplay();
    this.camera.update(dt, inp);
    this.applyGyro();

    const cam = this.renderer.camera;
    cam.quaternion.copy(this.camera.quat);
    cam.position.set(0, 0, 0);
    // near plane follows the altitude, so a surface view at 2 m and a 50 AU overview both work
    const near = this.nearest(this.camera.pos);
    cam.near = Math.max(1e-5, Math.min(1e3, near.altitude * 0.3));
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    this.updateScene(now);
    this.updateLabels();
    this.renderer.adapt(elapsed, now);
    this.renderer.render();

    if (now - this.lastInfo > 250) {
      this.lastInfo = now;
      this.updatePanels(near);
    }
    if (this.firstFrame) {
      this.firstFrame = false;
      document.querySelector('.loading')?.classList.add('done');
      void this.native.ready();
    }
  };

  private applyGyro() {
    if (!this.gyro.enabled || !this.gyro.quat) {
      this.camera.gyroQuat = undefined;
      return;
    }
    if (this.camera.mode === 'surface') {
      this.camera.gyroQuat = this.gyro.quat;
      this.camera.update(0, {
        orbitDX: 0,
        orbitDY: 0,
        zoom: 1,
        panDX: 0,
        panDY: 0,
        roll: 0,
        move: new THREE.Vector3(),
        yaw: 0,
        pitch: 0,
        rollRate: 0,
        boost: false,
      });
      return;
    }
    if (!this.gyroBase)
      this.gyroBase = { cam: this.camera.quat.clone(), dev: this.gyro.quat.clone() };
    const delta = this.gyroBase.dev.clone().invert().multiply(this.gyro.quat);
    if (this.camera.mode === 'orbit') this.camera.quat.copy(this.gyroBase.cam).multiply(delta);
    if (this.camera.mode !== 'orbit' && this.camera.mode !== 'free') this.gyroBase = undefined;
  }

  private updateScene(now: number) {
    const camPos = this.camera.pos;
    const sunDisp = this.display.get('sun')!;
    const sunRel = toV(sub(sunDisp, camPos));
    const sunR = this.displayR.get('sun')!;
    const f = this.focalPx();
    const pr = this.renderer.pixelRatio;
    const filt = this.settings.value.filters;

    // exposure from the illumination where we are (partial compensation, like an auto-exposing camera)
    const near = this.nearest(camPos);
    const refId = near.altitude < this.displayR.get(near.id)! * 200 ? near.id : null;
    // far from everything (overviews) expose for the inner system, where most of what we see is lit
    const refDist = refId
      ? len(this.system.get(refId)!.pos)
      : Math.min(len(sub(camPos, sunDisp)), 1.2 * KM_PER_AU);
    const dAU = Math.max(0.05, refDist / KM_PER_AU);
    const targetLog = Math.log(Math.min(800, Math.max(0.12, Math.pow(dAU, 1.7))));
    this.exposureLog += (targetLog - this.exposureLog) * 0.08;
    this.renderer.exposure = Math.exp(this.exposureLog);
    const totalExposure = this.renderer.exposure * Math.pow(2, this.renderer.exposureBias);
    for (const o of this.orbits.values()) o.setExposure(totalExposure);
    if (this.grid.visible) setOverlayExposure(this.grid, GRID_COLOR, totalExposure);

    const camRel = (id: string, out = new THREE.Vector3()) =>
      toV(sub(this.display.get(id)!, camPos), out);
    let i = 0;
    for (const def of BODIES) {
      const v = this.visuals.get(def.id)!;
      const st = this.system.get(def.id)!;
      const pos = camRel(def.id);
      const R = this.displayR.get(def.id)!;
      const d = pos.length();
      const pixelRadius = (R / Math.max(d, 1e-9)) * f;
      const trueSunDist = len(st.pos);
      // SUN_GAIN sets how bright a sunlit surface at 1 AU renders before tone mapping
      const irradiance =
        def.id === 'sun' ? 1 : SUN_GAIN / Math.pow(Math.max(trueSunDist, 1e5) / KM_PER_AU, 2);
      v.group.visible = pixelRadius > 0.25;
      if (v.group.visible) {
        v.update({
          pos,
          orient: st.orient.m,
          scale: this.scaleOf(def),
          sunRel,
          sunRadius: sunR,
          irradiance,
          occluders: this.occludersFor(def, camPos),
          ...this.shineFor(def, camPos),
          simDays: this.t.d,
          now,
          pixelRadius,
          fill: this.settings.value.nightFill,
        });
      }
      // findability dots
      const showDot =
        (def.category === 'star' || filt[def.category]) && pixelRadius < 2.5 && !this.photo;
      const c = new THREE.Color(def.procedural.colors[0]);
      const bright =
        def.id === 'sun' ? 30 : Math.min(3, Math.max(0.35, def.albedo * irradiance * 3 + 0.3));
      this.dots.set(
        i++,
        pos,
        c,
        showDot ? bright : 0,
        def.id === 'sun' ? 6 : def.category === 'planet' ? 4 : 3,
      );
      if (def.id === 'halley') {
        const vel = norm(relativeVelocity(def, this.t.utcMs));
        this.comet.update(pos, toV(norm(st.pos)), toV(vel), trueSunDist / KM_PER_AU, irradiance);
        this.comet.group.visible &&= filt.comet;
      }
    }
    this.dots.commit(pr);
    // the belts are a statistical representation: keep them subtle at any exposure
    this.mainBelt.update(sunRel, this.t.d, pr, 0.45 / Math.pow(totalExposure, 0.85));
    this.kuiper.update(sunRel, this.t.d, pr, 0.45 / Math.pow(totalExposure, 0.85));
    this.grid.position.copy(sunRel);
    this.updateOrbits(now, camPos, f);

    // Sun glare: hide behind bodies
    let vis = 1;
    const sunDir = sunRel.clone().normalize();
    const rs = Math.asin(Math.min(1, sunR / sunRel.length()));
    for (const def of BODIES) {
      if (def.id === 'sun') continue;
      const p = camRel(def.id);
      const dO = p.length();
      if (dO > sunRel.length() || p.dot(sunDir) <= 0) continue;
      const ro = Math.asin(Math.min(1, this.displayR.get(def.id)! / dO));
      const sep = p.clone().normalize().angleTo(sunDir);
      if (sep < ro + rs)
        vis *=
          sep <= Math.abs(ro - rs)
            ? 1 - Math.min(1, (ro * ro) / (rs * rs))
            : 1 -
              Math.min(1, (ro * ro) / (rs * rs)) *
                (1 - (sep - Math.abs(ro - rs)) / (2 * Math.min(ro, rs)));
    }
    this.renderer.updateGlare(sunRel, sunR, Math.max(0, vis));
    this.sky?.update(
      this.renderer.camera,
      this.renderer.exposure * Math.pow(2, this.renderer.exposureBias),
      pr,
    );
  }

  /** Bodies that can cast a shadow on `def`: its parent, its moons, and sibling moons. */
  private occludersFor(def: BodyDef, camPos: Vec3): Occluder[] {
    const ids: string[] = [];
    if (def.parent && def.parent !== 'sun') {
      ids.push(def.parent);
      for (const s of childrenOf(def.parent)) if (s.id !== def.id) ids.push(s.id);
    }
    for (const c of childrenOf(def.id)) ids.push(c.id);
    if (def.id === 'pluto') ids.push('charon');
    const me = this.display.get(def.id)!;
    return ids
      .map((id) => ({ id, d: len(sub(this.display.get(id)!, me)) }))
      .sort((a, b) => this.displayR.get(b.id)! / b.d - this.displayR.get(a.id)! / a.d)
      .slice(0, 6)
      .map(({ id }) => ({
        pos: toV(sub(this.display.get(id)!, camPos)),
        radius: this.displayR.get(id)!,
      }));
  }

  /** Earthshine on the Moon / planetshine on moons. */
  private shineFor(def: BodyDef, camPos: Vec3): { shineDir?: THREE.Vector3; shine?: number } {
    if (!def.parent || def.parent === 'sun') return {};
    const parent = BODY_MAP.get(def.parent)!;
    const pRel = sub(this.display.get(parent.id)!, this.display.get(def.id)!);
    const d = len(pRel);
    const pSt = this.system.get(parent.id)!;
    const sunFromParent = norm(sub([0, 0, 0], pSt.pos));
    // illuminated fraction of the parent as seen from the moon
    const phase =
      (1 +
        -(sunFromParent[0] * pRel[0] + sunFromParent[1] * pRel[1] + sunFromParent[2] * pRel[2]) /
          d) /
      2;
    const solid = Math.pow(this.displayR.get(parent.id)! / d, 2);
    const irr = 1 / Math.pow(len(pSt.pos) / KM_PER_AU, 2);
    void camPos;
    return { shineDir: toV(norm(pRel)), shine: parent.albedo * phase * solid * irr * 400 };
  }

  private updateOrbits(now: number, camPos: Vec3, f: number) {
    const s = this.settings.value;
    const refresh = now - this.lastOrbit > 500 || Math.abs(this.t.d - this.lastOrbitSim) > 30;
    // close to a body, other bodies' heliocentric orbits are just straight lines across the view: dim them
    const nb = this.nearest(camPos);
    const closeness = Math.min(
      1,
      Math.max(0.12, (nb.altitude / this.displayR.get(nb.id)! - 10) / 300),
    );
    const visual = s.scale === 'visual';
    for (const def of BODIES) {
      if (def.id === 'sun') continue;
      const o = this.orbits.get(def.id)!;
      const parent = BODY_MAP.get(def.parent!)!;
      if (!s.showOrbits || !s.filters[def.category as keyof Settings['filters']] || this.photo) {
        o.setOpacity(0);
        continue;
      }
      if (refresh) {
        const r = relativePosition(def, this.t);
        const v = relativeVelocity(def, this.t.utcMs);
        const mu = (parent.id === 'sun' ? SUN_GM : parent.gm) + def.gm;
        const el = osculating(r, v, mu);
        let pts: Float32Array;
        if (el.e < 1) pts = sampleConic(el, def.category === 'comet' ? 512 : 256);
        else pts = new Float32Array(0);
        if (visual && parent.id !== 'sun')
          for (let k = 0; k < pts.length; k++) pts[k] *= VISUAL.satelliteDistance;
        o.setPoints(pts);
      }
      const pRel = sub(this.display.get(parent.id)!, camPos);
      o.line.position.set(pRel[0], pRel[1], pRel[2]);
      // fade: orbits of moons only when their system is big on screen; the focused body's own
      // orbit when we are very close to it (float32 precision of long orbits)
      const aDisp = len(sub(this.display.get(def.id)!, this.display.get(parent.id)!));
      const pxOrbit = (aDisp / Math.max(1, len(pRel))) * f;
      let op =
        parent.id === 'sun'
          ? 0.45 * (def.id === this.selected ? 1 : closeness)
          : Math.min(0.28, Math.max(0, (pxOrbit - 15) / 80));
      const dBody = len(sub(this.display.get(def.id)!, camPos));
      const rBody = this.displayR.get(def.id)!;
      if (dBody < rBody * 30) op *= Math.max(0, (dBody / rBody - 5) / 25);
      if (def.id === this.selected) op = Math.min(0.8, op * 1.8);
      o.setOpacity(op);
    }
    if (refresh) {
      this.lastOrbit = now;
      this.lastOrbitSim = this.t.d;
    }
  }

  private updateLabels() {
    const s = this.settings.value;
    const show = s.showLabels && !this.photo && !this.uiHidden;
    const cam = this.renderer.camera;
    const inv = cam.quaternion.clone().invert();
    const w = window.innerWidth,
      h = window.innerHeight;
    const f = this.focalPx();
    const placed: [number, number][] = [];
    const place = (el: HTMLDivElement, dir: THREE.Vector3, ok: boolean, offsetPx = 0) => {
      if (!ok) {
        el.style.display = 'none';
        return null;
      }
      const v = dir.clone().applyQuaternion(inv);
      if (v.z >= 0) {
        el.style.display = 'none';
        return null;
      }
      const x = (v.x / -v.z) * f + w / 2;
      const y = (-v.y / -v.z) * f + h / 2 + offsetPx;
      if (x < -50 || x > w + 50 || y < -20 || y > h + 20) {
        el.style.display = 'none';
        return null;
      }
      el.style.display = '';
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, 0)`;
      el.style.left = '0';
      el.style.top = '0';
      return [x, y] as [number, number];
    };
    // discs of bodies that are large on screen hide the labels of anything behind them
    const discs: { x: number; y: number; r: number; d: number }[] = [];
    for (const def of BODIES) {
      const rel = toV(sub(this.display.get(def.id)!, this.camera.pos)).applyQuaternion(inv);
      if (rel.z >= 0) continue;
      const r = (this.displayR.get(def.id)! / rel.length()) * f;
      if (r > 6)
        discs.push({
          x: (rel.x / -rel.z) * f + w / 2,
          y: (-rel.y / -rel.z) * f + h / 2,
          r,
          d: rel.length(),
        });
    }
    // bodies, larger first
    const order = [...BODIES].sort((a, b) => b.radius - a.radius);
    for (const def of order) {
      const el = this.labels.get(def.id)!;
      const rel = toV(sub(this.display.get(def.id)!, this.camera.pos));
      const d = rel.length();
      const rpx = (this.displayR.get(def.id)! / d) * f;
      const filtOk = def.category === 'star' || s.filters[def.category];
      let ok = show && filtOk && rpx < h * 0.35;
      if (ok && def.parent && def.parent !== 'sun') {
        // moons: only when separated from their planet on screen
        const prel = toV(sub(this.display.get(def.parent)!, this.camera.pos));
        const sep = rel.clone().normalize().angleTo(prel.clone().normalize()) * f;
        ok = sep > 28 + (this.displayR.get(def.parent)! / prel.length()) * f;
      }
      const off = Math.max(4, rpx);
      const p = place(el, rel, ok, off);
      if (
        p &&
        discs.some(
          // the disc plus its atmosphere glow and the label's own width
          (c) => c.d < d * 0.999 && Math.hypot(c.x - p[0], c.y - (p[1] - off)) < c.r * 1.06 + 40,
        )
      ) {
        el.style.display = 'none';
        continue;
      }
      if (p) {
        if (placed.some(([x, y]) => Math.abs(x - p[0]) < 60 && Math.abs(y - p[1]) < 14))
          el.style.display = 'none';
        else placed.push(p);
        el.classList.toggle('sel', def.id === this.selected);
      }
    }
    if (this.sky) {
      this.sky.labels.forEach((l, k) =>
        place(this.constLabels[k], l.dir, show && s.showConstellations && s.filters.star),
      );
      this.sky.starLabels.forEach((l, k) =>
        place(this.starLabels[k], l.dir, show && s.showConstellations && s.filters.star, 6),
      );
    }
  }

  private updatePanels(near: { id: string; altitude: number }) {
    const free = this.camera.mode === 'free';
    // the clock advances without notifying every frame: refresh the date/time display here
    this.ui.updateTime();
    // free GPU memory of textures no longer needed (iOS WebGL limits)
    this.textures.collect(performance.now());
    this.ui.updateHud(free, this.camera.currentSpeed, BODY_MAP.get(near.id)!.name, near.altitude);
    const id = this.selected ?? this.camera.focus;
    const st = this.system.get(id)!;
    const d = derive(st, this.system, this.t);
    this.ui.updateInfo(st, d, this.system.get('earth')!);
    this.ui.updateDebug(st, d, jdUT(this.t), jdTT(this.t), deltaT(this.t));
  }
}

export type { Mat3 };
