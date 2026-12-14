import * as THREE from 'three';
import { ECL_TO_EQJ } from '../astro/math';

const LOGV = /* glsl */ `#include <common>
#include <logdepthbuf_pars_vertex>`;

/**
 * Statistical asteroid belts (instanced points). Each particle carries its own Kepler elements and
 * moves in the vertex shader, so the belts orbit correctly with simulation time. These are a
 * representative distribution (a, e, i ranges of the real belts), not individual catalogued objects.
 */
const BELT_VERT = /* glsl */ `
${LOGV}
attribute vec4 aEl1; // a (km), e, i (rad), node (rad)
attribute vec3 aEl2; // w (rad), M0 (rad), n (rad/day)
uniform vec3 uSunRel;
uniform mat3 uEclToEq;
uniform float uDays;
uniform float uPixelRatio;
uniform float uSize;
varying float vBright;
void main() {
  float a = aEl1.x, e = aEl1.y, inc = aEl1.z, node = aEl1.w;
  float w = aEl2.x;
  float M = mod(aEl2.y + aEl2.z * uDays, 6.2831853);
  float E = M;
  for (int k = 0; k < 5; k++) E = E - (E - e * sin(E) - M) / (1.0 - e * cos(E));
  float xv = a * (cos(E) - e), yv = a * sqrt(1.0 - e * e) * sin(E);
  float cw = cos(w), sw = sin(w), cn = cos(node), sn = sin(node), ci = cos(inc), si = sin(inc);
  vec3 p = vec3((cn * cw - sn * sw * ci) * xv + (-cn * sw - sn * cw * ci) * yv,
                (sn * cw + cn * sw * ci) * xv + (-sn * sw + cn * cw * ci) * yv,
                sw * si * xv + cw * si * yv);
  vec3 world = uSunRel + uEclToEq * p;
  float r = length(p) / 1.496e8;
  vBright = 1.0 / (r * r);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  gl_PointSize = uSize * uPixelRatio;
  #include <logdepthbuf_vertex>
}
`;
const BELT_FRAG = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uIntensity;
varying float vBright;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  if (dot(c, c) > 1.0) discard;
  gl_FragColor = vec4(uColor * vBright * uIntensity, 1.0);
}
`;

function rand(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

export class Belt {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  constructor(kind: 'main' | 'kuiper', count: number) {
    const r = rand(kind === 'main' ? 7 : 11);
    const el1 = new Float32Array(count * 4);
    const el2 = new Float32Array(count * 3);
    const AU = 1.495978707e8;
    const MU = 1.32712440018e11;
    for (let k = 0; k < count; k++) {
      let aAU: number;
      if (kind === 'main') {
        // avoid the Kirkwood gaps at 2.50, 2.82, 2.95 AU (3:1, 5:2, 7:3 resonances)
        do aAU = 2.1 + r() * 1.2;
        while ([2.5, 2.82, 2.95].some((g) => Math.abs(aAU - g) < 0.02));
      } else {
        // classical belt 42–48 AU plus resonant plutinos near 39.4 AU
        aAU = r() < 0.25 ? 39.4 + (r() - 0.5) * 0.4 : 42 + r() * 6;
      }
      const a = aAU * AU;
      const e = kind === 'main' ? r() * 0.2 : r() * 0.15;
      const inc =
        ((kind === 'main' ? Math.abs(gauss(r)) * 7 : Math.abs(gauss(r)) * 10) * Math.PI) / 180;
      el1.set([a, e, inc, r() * Math.PI * 2], k * 4);
      const n = Math.sqrt(MU / (a * a * a)) * 86400;
      el2.set([r() * Math.PI * 2, r() * Math.PI * 2, n], k * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('aEl1', new THREE.BufferAttribute(el1, 4));
    g.setAttribute('aEl2', new THREE.BufferAttribute(el2, 3));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: BELT_VERT,
      fragmentShader: BELT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uSunRel: { value: new THREE.Vector3() },
        uEclToEq: { value: new THREE.Matrix3().set(...ECL_TO_EQJ) },
        uDays: { value: 0 },
        uPixelRatio: { value: 1 },
        uSize: { value: kind === 'main' ? 1.6 : 1.4 },
        uColor: {
          value:
            kind === 'main' ? new THREE.Color(0.75, 0.68, 0.6) : new THREE.Color(0.6, 0.7, 0.85),
        },
        uIntensity: { value: kind === 'main' ? 0.5 : 120 },
      },
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
  }
  private base = 1;
  update(sunRel: THREE.Vector3, days: number, pixelRatio: number, gain = 1): void {
    const u = this.mat.uniforms;
    if (this.base === 1) this.base = u.uIntensity.value;
    u.uIntensity.value = this.base * gain;
    u.uSunRel.value.copy(sunRel);
    u.uDays.value = days % 1e6;
    u.uPixelRatio.value = pixelRatio;
  }
}

function gauss(r: () => number) {
  return Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());
}

/** Halley's comet: coma + ion tail (straight, anti-sunward) + dust tail (curved, lagging). */
const TAIL_VERT = /* glsl */ `
${LOGV}
varying float vT;
varying vec3 vPosW;
varying vec3 vN;
void main() {
  vT = uv.y;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vPosW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}
`;
const TAIL_FRAG = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uIntensity;
varying float vT;
varying vec3 vPosW;
varying vec3 vN;
void main() {
  #include <logdepthbuf_fragment>
  float edge = abs(dot(normalize(vN), normalize(-vPosW)));
  float a = pow(edge, 1.5) * pow(vT, 1.6) * uIntensity;
  gl_FragColor = vec4(uColor * a, 1.0);
}
`;

export class CometTails {
  readonly group = new THREE.Group();
  private ion: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  private dust: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  private coma: THREE.Sprite;
  constructor() {
    const mk = (color: THREE.Color, widen: number) => {
      // y from 0 (nucleus) to 1 (tail end); uv.y = 1 at the nucleus
      const g = new THREE.CylinderGeometry(0.02, widen, 1, 32, 16, true);
      g.translate(0, 0.5, 0);
      return new THREE.Mesh(
        g,
        new THREE.ShaderMaterial({
          vertexShader: TAIL_VERT,
          fragmentShader: TAIL_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          uniforms: { uColor: { value: color }, uIntensity: { value: 1 } },
        }),
      );
    };
    this.ion = mk(new THREE.Color(0.35, 0.55, 1.0), 0.06);
    this.dust = mk(new THREE.Color(1.0, 0.9, 0.7), 0.25);
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.3, 'rgba(200,220,255,0.35)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 64, 64);
    this.coma = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(c),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    this.group.add(this.ion, this.dust, this.coma);
    for (const o of this.group.children) o.frustumCulled = false;
  }

  /** pos: camera-relative nucleus; antiSun & velocity are unit vectors; rAU the heliocentric distance. */
  update(
    pos: THREE.Vector3,
    antiSun: THREE.Vector3,
    velDir: THREE.Vector3,
    rAU: number,
    irradianceScale: number,
  ): void {
    const activity = Math.max(0, Math.min(6, Math.pow(3 / rAU, 2.5) - 0.15));
    this.group.visible = activity > 0.01;
    if (!this.group.visible) return;
    this.group.position.copy(pos);
    const len = 2.5e7 * Math.sqrt(activity);
    const up = new THREE.Vector3(0, 1, 0);
    this.ion.quaternion.setFromUnitVectors(up, antiSun);
    this.ion.scale.set(len, len, len);
    const dustDir = antiSun.clone().multiplyScalar(0.8).addScaledVector(velDir, -0.35).normalize();
    this.dust.quaternion.setFromUnitVectors(up, dustDir);
    this.dust.scale.set(len * 0.7, len * 0.7, len * 0.7);
    const I = activity * irradianceScale;
    this.ion.material.uniforms.uIntensity.value = 0.6 * I;
    this.dust.material.uniforms.uIntensity.value = 0.45 * I;
    this.coma.scale.setScalar(3e5 * Math.sqrt(activity));
    this.coma.material.color.setScalar(Math.min(4, 1.5 * I));
  }
}

/** Faint ecliptic-plane grid centred on the Sun (rings at 1, 2, 5, 10, 20, 30, 40, 50 AU). */
export function setOverlayExposure(g: THREE.Object3D, base: THREE.Color, exposure: number): void {
  g.traverse((o) => {
    const m = (o as THREE.Line).material as THREE.LineBasicMaterial | undefined;
    if (m?.color) m.color.copy(base).multiplyScalar(1 / exposure);
  });
}
export const GRID_COLOR = new THREE.Color(0.25, 0.2, 0.06);

export function eclipticGrid(): THREE.Group {
  const g = new THREE.Group();
  const AU = 1.495978707e8;
  const mat = new THREE.LineBasicMaterial({
    color: new THREE.Color(0.25, 0.2, 0.06),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (const r of [1, 2, 5, 10, 20, 30, 40, 50]) {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 256; k++) {
      const a = (k / 256) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r * AU, Math.sin(a) * r * AU, 0));
    }
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
  }
  const spokes: THREE.Vector3[] = [];
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    spokes.push(
      new THREE.Vector3(Math.cos(a) * AU, Math.sin(a) * AU, 0),
      new THREE.Vector3(Math.cos(a) * 50 * AU, Math.sin(a) * 50 * AU, 0),
    );
  }
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(spokes), mat));
  const m = new THREE.Matrix4().set(
    ...([
      ECL_TO_EQJ.slice(0, 3),
      0,
      ECL_TO_EQJ.slice(3, 6),
      0,
      ECL_TO_EQJ.slice(6, 9),
      0,
      0,
      0,
      0,
      1,
    ].flat() as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ]),
  );
  g.quaternion.setFromRotationMatrix(m);
  for (const o of g.children) o.frustumCulled = false;
  g.visible = false;
  return g;
}

/** Orbit path: an osculating conic sampled relative to the parent. */
export class OrbitLine {
  readonly line: THREE.Line;
  private mat: THREE.LineBasicMaterial;
  private base: THREE.Color;
  constructor(color: THREE.Color) {
    this.base = color.clone();
    this.mat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 256), 3));
    this.line = new THREE.Line(g, this.mat);
    this.line.frustumCulled = false;
  }
  setPoints(pts: Float32Array): void {
    const attr = this.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    if (attr.array.length !== pts.length)
      this.line.geometry.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    else {
      (attr.array as Float32Array).set(pts);
      attr.needsUpdate = true;
    }
  }
  /** Overlays are not physical light: cancel the scene's auto-exposure so they keep their colour. */
  setExposure(exposure: number): void {
    this.mat.color.copy(this.base).multiplyScalar(1 / exposure);
  }
  setOpacity(o: number): void {
    this.mat.opacity = o;
    this.line.visible = o > 0.01;
  }
}

/**
 * Every body also gets a point so that it stays findable when smaller than a pixel (as planets
 * look to the eye). Brightness follows the illumination, so it is physically motivated.
 */
const DOT_VERT = /* glsl */ `
${LOGV}
attribute vec3 aColor;
attribute float aSize;
uniform float uPixelRatio;
varying vec3 vColor;
void main() {
  vColor = aColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uPixelRatio;
  #include <logdepthbuf_vertex>
}
`;
const DOT_FRAG = /* glsl */ `
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(vColor * exp(-r2 * 3.0), 1.0);
}
`;
export class BodyDots {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private mat: THREE.ShaderMaterial;
  constructor(readonly count: number) {
    this.pos = new Float32Array(count * 3);
    this.col = new Float32Array(count * 3);
    this.size = new Float32Array(count);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: DOT_VERT,
      fragmentShader: DOT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uPixelRatio: { value: 1 } },
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
  }
  set(i: number, p: THREE.Vector3, c: THREE.Color, brightness: number, size: number): void {
    this.pos[i * 3] = p.x;
    this.pos[i * 3 + 1] = p.y;
    this.pos[i * 3 + 2] = p.z;
    this.col[i * 3] = c.r * brightness;
    this.col[i * 3 + 1] = c.g * brightness;
    this.col[i * 3 + 2] = c.b * brightness;
    this.size[i] = size;
  }
  commit(pixelRatio: number): void {
    const g = this.points.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    this.mat.uniforms.uPixelRatio.value = pixelRatio;
  }
}
