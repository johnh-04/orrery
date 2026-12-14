import * as THREE from 'three';
import {
  ECLIPTIC_POLE,
  type Mat3,
  type Vec3,
  add,
  len,
  norm,
  scale,
  sub,
  cross,
  dot,
} from '../astro/math';

export type CameraMode = 'orbit' | 'free' | 'surface' | 'flyto';

/** What the controller needs to know about the scene (display coordinates, km). */
export interface SceneQuery {
  pos(id: string): Vec3;
  radius(id: string): number;
  orient(id: string): Mat3;
  nearest(p: Vec3): { id: string; altitude: number };
  sunDir(id: string): Vec3;
}

/** Accumulated input for one frame. */
export interface CameraInput {
  orbitDX: number;
  orbitDY: number;
  zoom: number; // multiplicative, 1 = none
  panDX: number;
  panDY: number;
  roll: number; // radians (twist gesture)
  move: THREE.Vector3; // free-flight intent in camera axes (-1..1); x right, y up, z backward
  yaw: number; // radians
  pitch: number;
  rollRate: number; // -1..1
  boost: boolean;
}

export const emptyInput = (): CameraInput => ({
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

const U: Vec3 = ECLIPTIC_POLE;
const X: Vec3 = [1, 0, 0];
const Y: Vec3 = cross(U, X);
const v3 = (v: Vec3) => new THREE.Vector3(v[0], v[1], v[2]);
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const m4 = new THREE.Matrix4();

function lookQuat(dirToTarget: Vec3, up: Vec3): THREE.Quaternion {
  m4.lookAt(new THREE.Vector3(0, 0, 0), v3(dirToTarget), v3(up));
  return new THREE.Quaternion().setFromRotationMatrix(m4);
}

export class CameraController {
  mode: CameraMode = 'orbit';
  focus = 'earth';
  /** float64 camera position in display ICRF km */
  pos: Vec3 = [0, 0, 0];
  quat = new THREE.Quaternion();
  sensitivity = 1;
  /** sphere tessellation, so the surface view can stay above the faceted mesh */
  segments = 160;

  // orbit state (current + targets for damping)
  az = 0.6;
  el = 0.35;
  dist = 30000;
  private azT = 0.6;
  private elT = 0.35;
  private distT = 30000;
  roll = 0;
  pan: Vec3 = [0, 0, 0];

  // free flight: position relative to an anchor body so that it moves with it
  anchor = 'earth';
  private rel: Vec3 = [0, 0, 0];
  private vel = new THREE.Vector3();
  speed = 0;
  trackTarget?: string;

  // surface
  lat = 41;
  lon = 16.9;
  height = 0.002;
  heading = 180;
  pitchDeg = 20;
  /** device → ICRF rotation from the gyroscope (overrides heading/pitch while set) */
  gyroQuat?: THREE.Quaternion;

  // fly-to
  private fly?: {
    target: string;
    startRel: Vec3;
    startQuat: THREE.Quaternion;
    endDir: Vec3;
    endDist: number;
    t: number;
    dur: number;
    then: CameraMode;
  };
  onArrive?: (id: string) => void;

  constructor(private q: SceneQuery) {}

  /** Minimum viewing distance for a body (centre to camera). */
  private minDist(id: string) {
    const R = this.q.radius(id);
    return R + Math.max(0.05, R * 2e-5);
  }

  defaultDistance(id: string): number {
    const R = this.q.radius(id);
    if (id === 'sun') return R * 6;
    return Math.max(R * 4, 40);
  }

  setFocusImmediate(id: string, dist = this.defaultDistance(id)): void {
    this.focus = id;
    this.mode = 'orbit';
    this.dist = this.distT = dist;
    this.pan = [0, 0, 0];
    this.fly = undefined;
  }

  /** Orbit around `id` from its day side (a little toward the morning terminator). */
  faceSunlit(id: string): void {
    const d = this.q.sunDir(id);
    this.az = this.azT = Math.atan2(dot(d, Y), dot(d, X)) + 0.55;
    this.el = this.elT = 0.3;
  }

  flyTo(id: string, opts: { dist?: number; dir?: Vec3; then?: CameraMode } = {}): void {
    const target = this.q.pos(id);
    const startRel = sub(this.pos, target);
    const d0 = Math.max(len(startRel), 1e-3);
    const endDist = opts.dist ?? this.defaultDistance(id);
    let endDir: Vec3;
    if (opts.dir) endDir = norm(opts.dir);
    else {
      const sun = id === 'sun' ? ([0, 0, 0] as Vec3) : this.q.sunDir(id);
      endDir = norm(add(add(scale(norm(startRel), 0.55), scale(sun, 0.75)), scale(U, 0.25)));
    }
    const dur = Math.min(7, Math.max(2, 1.4 + 0.33 * Math.abs(Math.log(d0 / endDist))));
    this.fly = {
      target: id,
      startRel,
      startQuat: this.quat.clone(),
      endDir,
      endDist,
      t: 0,
      dur,
      then: opts.then ?? 'orbit',
    };
    this.mode = 'flyto';
    this.trackTarget = undefined;
  }

  overview(): void {
    const AU = 1.495978707e8;
    const dir = norm(
      add(
        scale(X, Math.cos(0.7) * 0.6),
        add(scale(Y, Math.cos(0.7) * -0.8), scale(U, Math.sin(0.7))),
      ),
    );
    this.flyTo('sun', { dist: 14 * AU, dir });
  }

  startFree(anchor?: string): void {
    this.mode = 'free';
    this.anchor = anchor ?? this.q.nearest(this.pos).id;
    this.rel = sub(this.pos, this.q.pos(this.anchor));
    this.vel.set(0, 0, 0);
    this.fly = undefined;
  }

  /** Free flight placed near `from`, looking at `to` and keeping it centred. */
  lookFrom(from: string, to: string): void {
    const pf = this.q.pos(from);
    const dir = norm(sub(this.q.pos(to), pf));
    const R = this.q.radius(from);
    this.anchor = from;
    this.rel = add(scale(dir, -R * 2.5), scale(U, R * 0.6));
    this.pos = add(pf, this.rel);
    this.quat.copy(lookQuat(norm(sub(this.q.pos(to), this.pos)), U));
    this.mode = 'free';
    this.trackTarget = to;
    this.vel.set(0, 0, 0);
  }

  startSurface(id: string, lat?: number, lon?: number): void {
    this.focus = id;
    this.mode = 'surface';
    if (lat !== undefined) this.lat = lat;
    if (lon !== undefined) this.lon = lon;
    // the sphere is a polygon mesh: stand just above its largest chord sag so the ground stays visible
    const R = this.q.radius(id);
    this.height = R * (1 - Math.cos(Math.PI / this.segments)) * 1.05 + 0.002;
    this.pitchDeg = 15;
  }

  /** Zoom one step (keyboard/buttons). */
  zoomBy(f: number): void {
    if (this.mode === 'orbit') {
      const md = this.minDist(this.focus);
      this.distT = md + (this.distT - md) * f;
    }
  }

  update(dt: number, inp: CameraInput): void {
    const s = this.sensitivity;
    switch (this.mode) {
      case 'flyto':
        return this.updateFly(dt);
      case 'orbit': {
        this.azT -= inp.orbitDX * 0.005 * s;
        this.elT = Math.max(-1.55, Math.min(1.55, this.elT + inp.orbitDY * 0.005 * s));
        const md = this.minDist(this.focus);
        this.distT = Math.min(3e10, Math.max(md, md + (this.distT - md) * inp.zoom));
        this.roll += inp.roll;
        const k = 1 - Math.exp(-dt * 12);
        this.az += (this.azT - this.az) * k;
        this.el += (this.elT - this.el) * k;
        const lnD =
          Math.log(this.dist - md + 1e-9) +
          (Math.log(this.distT - md + 1e-9) - Math.log(this.dist - md + 1e-9)) * k;
        this.dist = md + Math.exp(lnD);
        const dir = add(
          scale(add(scale(X, Math.cos(this.az)), scale(Y, Math.sin(this.az))), Math.cos(this.el)),
          scale(U, Math.sin(this.el)),
        );
        const q = lookQuat(scale(dir, -1), U);
        q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.roll));
        // pan in the view plane, proportional to the altitude
        if (inp.panDX || inp.panDY) {
          const alt = this.dist - this.q.radius(this.focus);
          const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
          const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
          const f = alt * 0.0015 * s;
          this.pan = add(this.pan, [
            (-right.x * inp.panDX + up.x * inp.panDY) * f,
            (-right.y * inp.panDX + up.y * inp.panDY) * f,
            (-right.z * inp.panDX + up.z * inp.panDY) * f,
          ]);
        }
        this.quat.copy(q);
        this.pos = add(add(this.q.pos(this.focus), this.pan), scale(dir, this.dist));
        return;
      }
      case 'free':
        return this.updateFree(dt, inp);
      case 'surface':
        return this.updateSurface(dt, inp);
    }
  }

  private updateFree(dt: number, inp: CameraInput) {
    const s = this.sensitivity;
    const dq = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(-inp.pitch * s, -inp.yaw * s, inp.roll + inp.rollRate * dt * 1.2, 'YXZ'),
    );
    this.quat.multiply(dq).normalize();
    // re-anchor to the nearest body (keeps us moving with it)
    const near = this.q.nearest(this.pos);
    if (near.id !== this.anchor && !this.trackTarget) {
      this.anchor = near.id;
      this.rel = sub(this.pos, this.q.pos(this.anchor));
    }
    const alt = Math.max(0.01, near.altitude);
    this.speed = Math.max(0.01, alt * 0.6) * (inp.boost ? 8 : 1);
    const want = inp.move.clone().applyQuaternion(this.quat).multiplyScalar(this.speed);
    this.vel.lerp(want, 1 - Math.exp(-dt * 5));
    this.rel = add(this.rel, [this.vel.x * dt, this.vel.y * dt, this.vel.z * dt]);
    // keep out of the anchor body
    const R = this.q.radius(this.anchor) * 1.00002 + 0.02;
    const l = len(this.rel);
    if (l < R) this.rel = scale(this.rel, R / l);
    this.pos = add(this.q.pos(this.anchor), this.rel);
    if (this.trackTarget) {
      const want = lookQuat(norm(sub(this.q.pos(this.trackTarget), this.pos)), U);
      this.quat.slerp(want, 1 - Math.exp(-dt * 6));
      if (inp.move.lengthSq() > 0 || inp.yaw || inp.pitch) this.trackTarget = undefined;
    }
  }

  private updateSurface(_dt: number, inp: CameraInput) {
    const s = this.sensitivity;
    this.heading = (this.heading - (inp.orbitDX + inp.yaw * 200) * 0.15 * s + 360) % 360;
    this.pitchDeg = Math.max(
      -89,
      Math.min(89, this.pitchDeg + (inp.orbitDY + inp.pitch * 200) * 0.15 * s),
    );
    const m = this.q.orient(this.focus);
    const R = this.q.radius(this.focus);
    const la = (this.lat * Math.PI) / 180,
      lo = (this.lon * Math.PI) / 180;
    const nB: Vec3 = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
    const toW = (v: Vec3): Vec3 => [
      m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
      m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
      m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
    ];
    const up = norm(toW(nB));
    const east = norm(toW([-Math.sin(lo), Math.cos(lo), 0]));
    const north = cross(up, east);
    this.pos = add(this.q.pos(this.focus), scale(up, R + this.height));
    if (this.gyroQuat) {
      // gyro gives the camera basis in local East-North-Up; convert to ICRF
      const enu = new THREE.Matrix4().makeBasis(v3(east), v3(north), v3(up));
      this.quat.setFromRotationMatrix(enu).multiply(this.gyroQuat);
      return;
    }
    const h = (this.heading * Math.PI) / 180,
      p = (this.pitchDeg * Math.PI) / 180;
    const fwd = add(
      scale(add(scale(north, Math.cos(h)), scale(east, Math.sin(h))), Math.cos(p)),
      scale(up, Math.sin(p)),
    );
    this.quat.copy(lookQuat(fwd, up));
  }

  private updateFly(dt: number) {
    const f = this.fly!;
    f.t += dt / f.dur;
    const t = Math.min(1, f.t);
    const e = ease(t);
    const target = this.q.pos(f.target);
    const d0 = len(f.startRel);
    const dir0 = norm(f.startRel);
    // slerp direction, interpolate log-distance → smooth over 15 orders of magnitude
    const omega = Math.acos(Math.max(-1, Math.min(1, dot(dir0, f.endDir))));
    let dir: Vec3;
    if (omega < 1e-4) dir = f.endDir;
    else {
      const a = Math.sin((1 - e) * omega) / Math.sin(omega),
        b = Math.sin(e * omega) / Math.sin(omega);
      dir = norm(add(scale(dir0, a), scale(f.endDir, b)));
    }
    const d = Math.exp(Math.log(d0) + (Math.log(f.endDist) - Math.log(d0)) * e);
    this.pos = add(target, scale(dir, d));
    const look = lookQuat(scale(dir, -1), U);
    this.quat.copy(f.startQuat).slerp(look, Math.min(1, t / 0.35));
    if (t >= 1) {
      this.fly = undefined;
      this.focus = f.target;
      this.roll = 0;
      this.pan = [0, 0, 0];
      this.dist = this.distT = d;
      this.el = this.elT = Math.asin(Math.max(-1, Math.min(1, dot(dir, U))));
      this.az = this.azT = Math.atan2(dot(dir, Y), dot(dir, X));
      this.mode = f.then === 'free' ? 'orbit' : f.then;
      if (f.then === 'free') this.startFree(f.target);
      if (f.then === 'surface') this.startSurface(f.target);
      this.onArrive?.(f.target);
    }
  }

  /** actual speed in free flight, km/s */
  get currentSpeed(): number {
    return this.vel.length();
  }

  get isMoving(): boolean {
    return this.mode === 'flyto' || this.vel.lengthSq() > 1e-6;
  }
}
