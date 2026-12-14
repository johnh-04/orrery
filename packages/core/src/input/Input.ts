import * as THREE from 'three';
import { emptyInput, type CameraInput } from '../camera/CameraController';

export interface InputHandlers {
  mode(): 'orbit' | 'free' | 'surface' | 'flyto';
  pick(x: number, y: number): string | null;
  select(id: string | null): void;
  flyTo(id: string): void;
  showInfo(id: string): void;
  key(action: string, e: KeyboardEvent): void;
  interacted(): void;
}

/**
 * Unified input: mouse, trackpad, Apple Pencil (pen pointer), touch gestures, keyboard, virtual
 * thumbstick and gamepad. Everything is accumulated into a CameraInput consumed once per frame.
 */
export class Input {
  private acc: CameraInput = emptyInput();
  /** orbit momentum (px per second) carried on after a drag is released */
  private inertia = { x: 0, y: 0 };
  private dragging = false;
  private pointers = new Map<
    number,
    {
      x: number;
      y: number;
      type: string;
      button: number;
      startX: number;
      startY: number;
      t: number;
      side: 'left' | 'right';
    }
  >();
  private keys = new Set<string>();
  private lastTap = { t: 0, x: 0, y: 0 };
  private longPress = 0;
  private pinch?: { d: number; a: number; cx: number; cy: number };
  private stick?: { id: number; ox: number; oy: number; x: number; y: number };
  private stickEl: HTMLDivElement;
  private stickKnob: HTMLDivElement;
  pointerLocked = false;
  gamepadConnected = false;

  constructor(
    private el: HTMLElement,
    private h: InputHandlers,
    private touchDevice: boolean,
  ) {
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('dblclick', (e) => {
      const id = this.h.pick(e.clientX, e.clientY);
      if (id) this.h.flyTo(id);
    });
    // Safari trackpad pinch
    el.addEventListener('gesturestart', (e) => e.preventDefault());
    el.addEventListener('gesturechange', ((e: Event & { scale: number }) => {
      e.preventDefault();
      this.acc.zoom *= Math.pow(e.scale, -0.15);
    }) as EventListener);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener(
      'pointerlockchange',
      () => (this.pointerLocked = document.pointerLockElement === el),
    );
    window.addEventListener('gamepadconnected', () => (this.gamepadConnected = true));

    this.stickEl = document.createElement('div');
    this.stickEl.className = 'thumbstick';
    this.stickKnob = document.createElement('div');
    this.stickKnob.className = 'thumbstick-knob';
    this.stickEl.appendChild(this.stickKnob);
    document.body.appendChild(this.stickEl);
  }

  /** stop any coasting rotation (e.g. when a fly-to starts) */
  stopInertia(): void {
    this.inertia.x = this.inertia.y = 0;
  }

  private onDown = (e: PointerEvent) => {
    this.inertia.x = this.inertia.y = 0;
    this.el.setPointerCapture(e.pointerId);
    const side = e.clientX < window.innerWidth / 2 ? 'left' : 'right';
    this.pointers.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      type: e.pointerType,
      button: e.button,
      startX: e.clientX,
      startY: e.clientY,
      t: performance.now(),
      side,
    });
    this.h.interacted();
    const mode = this.h.mode();
    if (e.pointerType === 'touch' && mode === 'free' && side === 'left' && !this.stick) {
      this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
      this.stickEl.style.display = 'block';
      this.stickEl.style.left = `${e.clientX - 60}px`;
      this.stickEl.style.top = `${e.clientY - 60}px`;
      this.stickKnob.style.transform = 'translate(0px, 0px)';
      return;
    }
    if (e.pointerType === 'mouse' && mode === 'free' && !this.touchDevice && !this.pointerLocked) {
      void this.el.requestPointerLock?.();
    }
    if (this.pointers.size === 2) this.pinch = this.pinchState();
    clearTimeout(this.longPress);
    if (this.pointers.size === 1) {
      this.longPress = window.setTimeout(() => {
        const p = this.pointers.get(e.pointerId);
        if (p && Math.hypot(p.x - p.startX, p.y - p.startY) < 8) {
          const id = this.h.pick(p.x, p.y);
          if (id) this.h.showInfo(id);
          this.pointers.delete(e.pointerId);
        }
      }, 550);
    }
  };

  private pinchState() {
    const [a, b] = [...this.pointers.values()];
    return {
      d: Math.hypot(a.x - b.x, a.y - b.y),
      a: Math.atan2(b.y - a.y, b.x - a.x),
      cx: (a.x + b.x) / 2,
      cy: (a.y + b.y) / 2,
    };
  }

  private onMove = (e: PointerEvent) => {
    if (this.pointerLocked && e.pointerType === 'mouse') {
      this.acc.yaw += e.movementX * 0.0025;
      this.acc.pitch += e.movementY * 0.0025;
      return;
    }
    if (this.stick && e.pointerId === this.stick.id) {
      let dx = e.clientX - this.stick.ox,
        dy = e.clientY - this.stick.oy;
      const l = Math.hypot(dx, dy);
      if (l > 50) {
        dx *= 50 / l;
        dy *= 50 / l;
      }
      this.stick.x = dx / 50;
      this.stick.y = dy / 50;
      this.stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      return;
    }
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (Math.hypot(p.x - p.startX, p.y - p.startY) > 8) clearTimeout(this.longPress);
    const mode = this.h.mode();
    const touchCount = [...this.pointers.values()].filter(
      (q) => q.type === 'touch' && (!this.stick || q !== this.pointers.get(this.stick.id)),
    ).length;

    if (this.pointers.size >= 2 && this.pinch) {
      const n = this.pinchState();
      if (n.d > 0 && this.pinch.d > 0) this.acc.zoom *= Math.pow(this.pinch.d / n.d, 1.4);
      let da = n.a - this.pinch.a;
      if (da > Math.PI) da -= 2 * Math.PI;
      if (da < -Math.PI) da += 2 * Math.PI;
      this.acc.roll += da;
      this.acc.panDX += n.cx - this.pinch.cx;
      this.acc.panDY += n.cy - this.pinch.cy;
      this.pinch = n;
      return;
    }
    if (mode === 'free') {
      // drag to look (mouse without pointer lock, or right-side touch)
      this.acc.yaw += dx * 0.004;
      this.acc.pitch += dy * 0.004;
      return;
    }
    if (p.type === 'mouse' && (p.button === 2 || p.button === 1 || e.shiftKey)) {
      this.acc.panDX += dx;
      this.acc.panDY += dy;
      return;
    }
    if (touchCount <= 1) {
      this.acc.orbitDX += dx;
      this.acc.orbitDY += dy;
      this.dragging = true;
    }
  };

  private onUp = (e: PointerEvent) => {
    clearTimeout(this.longPress);
    if (this.pointers.size <= 1) this.dragging = false;
    if (this.stick && e.pointerId === this.stick.id) {
      this.stick = undefined;
      this.stickEl.style.display = 'none';
      return;
    }
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = undefined;
    if (!p) return;
    const moved = Math.hypot(e.clientX - p.startX, e.clientY - p.startY);
    const dt = performance.now() - p.t;
    if (moved < 8 && dt < 300 && p.button === 0) {
      const now = performance.now();
      const id = this.h.pick(e.clientX, e.clientY);
      if (
        p.type !== 'mouse' &&
        now - this.lastTap.t < 320 &&
        Math.hypot(e.clientX - this.lastTap.x, e.clientY - this.lastTap.y) < 30
      ) {
        if (id) this.h.flyTo(id);
        this.lastTap.t = 0;
      } else {
        this.h.select(id);
        this.lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.h.interacted();
    // trackpad pinch arrives as ctrl+wheel
    const k = e.ctrlKey ? 0.01 : 0.0015;
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    this.acc.zoom *= Math.exp(delta * k);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (e.key === 'Escape') (e.target as HTMLElement).blur();
      return;
    }
    this.keys.add(e.code);
    this.h.interacted();
    this.h.key(e.code, e);
  };

  /** Collect and reset input for this frame. */
  consume(dt: number): CameraInput {
    const a = this.acc;
    const k = this.keys;
    const mode = this.h.mode();
    if (mode === 'free') {
      const m = a.move;
      m.set(0, 0, 0);
      if (k.has('KeyW') || k.has('ArrowUp')) m.z -= 1;
      if (k.has('KeyS') || k.has('ArrowDown')) m.z += 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) m.x -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) m.x += 1;
      if (k.has('KeyR') || k.has('PageUp')) m.y += 1;
      if (k.has('KeyC') || k.has('PageDown')) m.y -= 1;
      if (k.has('KeyQ')) a.rollRate += 1;
      if (k.has('KeyE')) a.rollRate -= 1;
      a.boost = k.has('ShiftLeft') || k.has('ShiftRight');
      if (this.stick) {
        m.x += this.stick.x;
        m.z += this.stick.y;
      }
    } else {
      const rot = 120 * dt;
      if (k.has('ArrowLeft')) a.orbitDX -= rot;
      if (k.has('ArrowRight')) a.orbitDX += rot;
      if (k.has('ArrowUp')) a.orbitDY -= rot;
      if (k.has('ArrowDown')) a.orbitDY += rot;
      if (k.has('Equal') || k.has('NumpadAdd') || k.has('KeyW')) a.zoom *= Math.exp(-2 * dt);
      if (k.has('Minus') || k.has('NumpadSubtract') || k.has('KeyS')) a.zoom *= Math.exp(2 * dt);
    }
    // inertia: while dragging, track the drag velocity; after release, keep turning and slow down
    if (mode === 'orbit' || mode === 'surface') {
      if (this.dragging) {
        const k = Math.min(1, dt * 20);
        this.inertia.x += (a.orbitDX / Math.max(dt, 1e-3) - this.inertia.x) * k;
        this.inertia.y += (a.orbitDY / Math.max(dt, 1e-3) - this.inertia.y) * k;
      } else if (Math.hypot(this.inertia.x, this.inertia.y) > 2) {
        a.orbitDX += this.inertia.x * dt;
        a.orbitDY += this.inertia.y * dt;
        const decay = Math.exp(-dt * 3.5);
        this.inertia.x *= decay;
        this.inertia.y *= decay;
        this.h.interacted();
      } else this.inertia.x = this.inertia.y = 0;
    } else this.inertia.x = this.inertia.y = 0;
    this.pollGamepad(a, dt, mode);
    this.acc = emptyInput();
    return a;
  }

  private gpPrev: boolean[] = [];
  private pollGamepad(a: CameraInput, dt: number, mode: string) {
    const pads = navigator.getGamepads?.() ?? [];
    const gp = [...pads].find((p) => p && p.connected);
    if (!gp) return;
    const dz = (v: number) => (Math.abs(v) < 0.12 ? 0 : v);
    const [lx, ly, rx, ry] = [
      dz(gp.axes[0] ?? 0),
      dz(gp.axes[1] ?? 0),
      dz(gp.axes[2] ?? 0),
      dz(gp.axes[3] ?? 0),
    ];
    const lt = gp.buttons[6]?.value ?? 0,
      rt = gp.buttons[7]?.value ?? 0;
    if (mode === 'free') {
      a.move.x += lx;
      a.move.z += ly;
      a.move.y += rt - lt;
      a.yaw += rx * dt * 2;
      a.pitch += ry * dt * 2;
      if (gp.buttons[4]?.pressed) a.rollRate += 1;
      if (gp.buttons[5]?.pressed) a.rollRate -= 1;
      a.boost ||= !!gp.buttons[10]?.pressed;
    } else {
      a.orbitDX += (lx + rx) * dt * 300;
      a.orbitDY += (ly + ry) * dt * 300;
      a.zoom *= Math.exp((lt - rt) * dt * 2);
    }
    const edge = (i: number) => {
      const p = !!gp.buttons[i]?.pressed;
      const fired = p && !this.gpPrev[i];
      this.gpPrev[i] = p;
      return fired;
    };
    const fake = (code: string) => this.h.key(code, new KeyboardEvent('keydown', { code }));
    if (edge(0)) fake('Gamepad.A');
    if (edge(1)) fake('Escape');
    if (edge(3)) fake('KeyF');
    if (edge(2)) fake('KeyO');
    if (edge(14)) fake('Gamepad.Prev');
    if (edge(15)) fake('Gamepad.Next');
    if (edge(9)) fake('Space');
  }
}

/**
 * Gyroscope "look around": converts DeviceOrientation (W3C: Rz(α)·Rx(β)·Ry(γ), device → East-North-Up)
 * to a camera quaternion in ENU, honouring the screen orientation. iOS needs a permission prompt,
 * which must be triggered from a user gesture.
 */
export class Gyro {
  enabled = false;
  quat?: THREE.Quaternion;
  private heading0?: number;
  private handler = (e: DeviceOrientationEvent) => this.onOrient(e);

  async enable(needsPermission: boolean): Promise<boolean> {
    if (needsPermission) {
      const DOE = DeviceOrientationEvent as unknown as { requestPermission: () => Promise<string> };
      try {
        if ((await DOE.requestPermission()) !== 'granted') return false;
      } catch {
        return false;
      }
    }
    const absolute = 'ondeviceorientationabsolute' in window;
    window.addEventListener(
      absolute ? ('deviceorientationabsolute' as 'deviceorientation') : 'deviceorientation',
      this.handler,
      true,
    );
    this.enabled = true;
    return true;
  }

  disable(): void {
    window.removeEventListener(
      'deviceorientationabsolute' as 'deviceorientation',
      this.handler,
      true,
    );
    window.removeEventListener('deviceorientation', this.handler, true);
    this.enabled = false;
    this.quat = undefined;
    this.heading0 = undefined;
  }

  private onOrient(e: DeviceOrientationEvent) {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    let alpha = e.alpha;
    const ios = (e as unknown as { webkitCompassHeading?: number }).webkitCompassHeading;
    if (ios !== undefined && ios !== null) {
      // iOS: alpha is relative to an arbitrary start; calibrate once against the compass heading
      if (this.heading0 === undefined) this.heading0 = (360 - ios - e.alpha + 720) % 360;
      alpha = (e.alpha + this.heading0) % 360;
    }
    const d = Math.PI / 180;
    const R = new THREE.Matrix4()
      .makeRotationZ(alpha * d)
      .multiply(new THREE.Matrix4().makeRotationX(e.beta * d))
      .multiply(new THREE.Matrix4().makeRotationY(e.gamma * d));
    const angle =
      (screen.orientation?.angle ??
        (window as unknown as { orientation?: number }).orientation ??
        0) * d;
    // camera axes in device coordinates: right, up, back (camera looks along device −z)
    const right = new THREE.Vector3(Math.cos(angle), -Math.sin(angle), 0).applyMatrix4(R);
    const up = new THREE.Vector3(Math.sin(angle), Math.cos(angle), 0).applyMatrix4(R);
    const back = new THREE.Vector3(0, 0, 1).applyMatrix4(R);
    const m = new THREE.Matrix4().makeBasis(right, up, back);
    this.quat = new THREE.Quaternion().setFromRotationMatrix(m);
  }
}
