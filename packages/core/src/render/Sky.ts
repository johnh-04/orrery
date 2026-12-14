import * as THREE from 'three';
import { EQJ_TO_GAL, ECL_TO_EQJ, mulVec, radec } from '../astro/math';
import { NOISE } from './shaders';

/** B–V colour index → linear RGB via temperature (Ballesteros 2012) and a blackbody approximation. */
export function bvToRGB(bv: number): [number, number, number] {
  bv = Math.max(-0.4, Math.min(2.0, bv));
  const T = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  // Tanner Helland's blackbody fit (sRGB), then linearised
  const t = T / 100;
  let r: number, g: number, b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const lin = (c: number) => Math.pow(Math.max(0, Math.min(255, c)) / 255, 2.2);
  return [lin(r), lin(g), lin(b)];
}

const STAR_VERT = /* glsl */ `
attribute float aMag;
attribute vec3 aColor;
uniform float uPixelRatio;
uniform float uIntensity;
uniform float uMagLimit;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float flux = pow(10.0, -0.4 * (aMag - 1.0));
  float size = clamp(1.6 + 2.4 * sqrt(flux), 1.6, 9.0);
  gl_PointSize = size * uPixelRatio;
  vAlpha = flux * 1.8 / (size * size / 4.0) * smoothstep(uMagLimit + 0.5, uMagLimit - 0.5, aMag);
  vColor = aColor * uIntensity;
}
`;
const STAR_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;
  float a = exp(-r2 * 4.0) * vAlpha;
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

const MW_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const MW_FRAG = /* glsl */ `
uniform mat3 uToGal;
uniform float uIntensity;
varying vec3 vDir;
${NOISE}
void main() {
  vec3 g = uToGal * normalize(vDir);
  float l = atan(g.y, g.x);           // galactic longitude, 0 toward Sagittarius A*
  float b = asin(clamp(g.z, -1.0, 1.0));
  float width = 0.12 + 0.05 * sin(l * 2.0);
  float band = exp(-pow(b / width, 2.0));
  float centre = 0.35 + 0.65 * exp(-pow(l / 1.2, 2.0));
  float bulge = exp(-(l * l) / 0.12 - (b * b) / 0.03) * 1.5;
  vec3 p = g * 6.0;
  float clouds = 0.55 + 0.45 * fbm(p);
  float dust = smoothstep(0.45, 0.7, fbm(p * 2.0 + 3.0)) * exp(-pow(b / 0.05, 2.0)) * 0.8;
  float I = (band * centre * clouds + bulge) * (1.0 - dust);
  vec3 col = mix(vec3(0.6, 0.66, 0.85), vec3(0.95, 0.88, 0.78), exp(-(l * l) / 0.6));
  gl_FragColor = vec4(col * I * uIntensity, 1.0);
}
`;

export interface StarData {
  stars: number[];
  names: Record<string, string>;
  constellations: {
    lines: [number, number][][];
    labels: { name: string; ra: number; dec: number }[];
  };
}

export async function loadStarData(): Promise<StarData> {
  const base = import.meta.env.BASE_URL;
  const get = async <T>(f: string, fallback: T): Promise<T> => {
    try {
      const r = await fetch(`${base}data/${f}`);
      return r.ok ? ((await r.json()) as T) : fallback;
    } catch {
      return fallback;
    }
  };
  const [stars, names, constellations] = await Promise.all([
    get<number[]>('stars.json', []),
    get<Record<string, string>>('names.json', {}),
    get<StarData['constellations']>('constellations.json', { lines: [], labels: [] }),
  ]);
  return { stars, names, constellations };
}

const R = 1000;

/** Everything at infinity: stars, Milky Way, constellation lines, ecliptic circle. */
export class Sky {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 1, 10 * R);
  private starMat: THREE.ShaderMaterial;
  private mwMat: THREE.ShaderMaterial;
  readonly constellations = new THREE.Group();
  private constellationLines!: THREE.LineSegments;
  readonly ecliptic: THREE.LineLoop;
  labels: { name: string; dir: THREE.Vector3 }[] = [];
  starLabels: { name: string; dir: THREE.Vector3 }[] = [];

  constructor(data: StarData, pixelRatio: number) {
    // Milky Way
    this.mwMat = new THREE.ShaderMaterial({
      vertexShader: MW_VERT,
      fragmentShader: MW_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uToGal: { value: new THREE.Matrix3().set(...EQJ_TO_GAL) },
        uIntensity: { value: 0.05 },
      },
    });
    const mw = new THREE.Mesh(new THREE.SphereGeometry(R * 2, 64, 32), this.mwMat);
    mw.renderOrder = -10;
    this.scene.add(mw);

    // Stars
    const n = data.stars.length / 4;
    const pos = new Float32Array(n * 3);
    const mag = new Float32Array(n);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const [ra, dec, m, bv] = data.stars.slice(i * 4, i * 4 + 4);
      const d = radec(ra, dec);
      pos.set([d[0] * R, d[1] * R, d[2] * R], i * 3);
      mag[i] = m;
      col.set(bvToRGB(bv), i * 3);
      if (data.names[i])
        this.starLabels.push({ name: data.names[i], dir: new THREE.Vector3(...d) });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aMag', new THREE.BufferAttribute(mag, 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    this.starMat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      transparent: true,
      uniforms: {
        uPixelRatio: { value: pixelRatio },
        uIntensity: { value: 1 },
        uMagLimit: { value: 6.5 },
      },
    });
    const pts = new THREE.Points(g, this.starMat);
    pts.frustumCulled = false;
    this.scene.add(pts);

    // Constellations
    const segs: number[] = [];
    for (const line of data.constellations.lines)
      for (let k = 0; k < line.length - 1; k++) {
        const a = radec(line[k][0], line[k][1]);
        const b = radec(line[k + 1][0], line[k + 1][1]);
        segs.push(a[0] * R, a[1] * R, a[2] * R, b[0] * R, b[1] * R, b[2] * R);
      }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
    const lines = new THREE.LineSegments(
      cg,
      new THREE.LineBasicMaterial({
        color: new THREE.Color(0.12, 0.2, 0.35),
        transparent: true,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.constellations.add(lines);
    this.constellationLines = lines;
    this.constellations.visible = false;
    this.scene.add(this.constellations);
    this.labels = data.constellations.labels.map((l) => ({
      name: l.name,
      dir: new THREE.Vector3(...radec(l.ra, l.dec)),
    }));

    // Ecliptic great circle
    const ep: number[] = [];
    for (let k = 0; k < 256; k++) {
      const a = (k / 256) * Math.PI * 2;
      const v = mulVec(ECL_TO_EQJ, [Math.cos(a), Math.sin(a), 0]);
      ep.push(v[0] * R, v[1] * R, v[2] * R);
    }
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3));
    this.ecliptic = new THREE.LineLoop(
      eg,
      new THREE.LineBasicMaterial({
        color: new THREE.Color(0.35, 0.28, 0.08),
        transparent: true,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.ecliptic.visible = false;
    this.scene.add(this.ecliptic);
  }

  /** `exposure` compensation keeps stars visible while the scene exposure adapts. */
  update(main: THREE.PerspectiveCamera, exposure: number, pixelRatio: number): void {
    this.camera.quaternion.copy(main.quaternion);
    this.camera.fov = main.fov;
    this.camera.aspect = main.aspect;
    this.camera.updateProjectionMatrix();
    const comp = 1 / Math.pow(exposure, 0.92);
    this.starMat.uniforms.uIntensity.value = 1.4 * comp;
    this.starMat.uniforms.uPixelRatio.value = pixelRatio;
    this.mwMat.uniforms.uIntensity.value = 0.03 * comp;
    // line overlays: cancel exposure completely
    (this.constellationLines.material as THREE.LineBasicMaterial).color
      .setRGB(0.12, 0.2, 0.35)
      .multiplyScalar(1 / exposure);
    (this.ecliptic.material as THREE.LineBasicMaterial).color
      .setRGB(0.35, 0.28, 0.08)
      .multiplyScalar(1 / exposure);
  }
}
