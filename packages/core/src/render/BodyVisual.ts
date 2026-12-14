import * as THREE from 'three';
import type { BodyDef } from '../astro/bodies';
import type { Mat3 } from '../astro/math';
import { sharedSphere, ringGeometry } from './geometry';
import {
  ATMO_FRAG,
  BODY_FRAG,
  BODY_VERT,
  CLOUD_FRAG,
  MAX_OCCLUDERS,
  RING_FRAG,
  RING_VERT,
  SUN_FRAG,
} from './shaders';
import type { TextureManager } from './textures';

const STYLE: Record<string, number> = {
  rocky: 1,
  cratered: 1,
  comet: 1,
  earth: 2,
  gas: 3,
  'ice-giant': 4,
  volcanic: 5,
  icy: 6,
  venus: 7,
  mars: 8,
  titan: 9,
};
const EMPTY = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
EMPTY.needsUpdate = true;

function shadowUniforms() {
  return {
    uOcc: { value: Array.from({ length: MAX_OCCLUDERS }, () => new THREE.Vector4()) },
    uOccCount: { value: 0 },
    uSunPos: { value: new THREE.Vector3() },
    uSunRadius: { value: 695700 },
    uRing: { value: new THREE.Vector4(0, 1, 0, 0) },
    uRingNormal: { value: new THREE.Vector3(0, 0, 1) },
    uRingCenter: { value: new THREE.Vector3() },
    uRingTex: { value: EMPTY as THREE.Texture },
    uHasRingTex: { value: 0 },
    uRingScale: { value: 1 },
  };
}

export interface Occluder {
  pos: THREE.Vector3;
  radius: number;
}

export interface VisualUpdate {
  /** camera-relative position, km */
  pos: THREE.Vector3;
  orient: Mat3;
  /** display radius multiplier (visual scale) */
  scale: number;
  sunRel: THREE.Vector3;
  sunRadius: number;
  irradiance: number;
  occluders: Occluder[];
  shineDir?: THREE.Vector3;
  shine?: number;
  simDays: number;
  now: number;
  /** projected radius in pixels (for texture LOD) */
  pixelRadius: number;
  /** night-side fill, 0..0.3 */
  fill: number;
}

const m4 = new THREE.Matrix4();

export class BodyVisual {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  private clouds?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private atmo?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  ring?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private axes: THREE.Vector3;

  constructor(
    readonly def: BodyDef,
    segments: number,
    private textures: TextureManager,
  ) {
    const a = def.axes ?? [def.radius, def.radius, def.radius];
    this.axes = new THREE.Vector3(a[0], a[1], a[2]);
    const geo = sharedSphere(def.radius < 50 ? Math.min(segments, 48) : segments);
    const p = def.procedural;
    const col = (i: number) => new THREE.Color(p.colors[i]).convertSRGBToLinear();

    if (def.id === 'sun') {
      this.material = new THREE.ShaderMaterial({
        vertexShader: BODY_VERT,
        fragmentShader: SUN_FRAG,
        uniforms: { uTime: { value: 0 }, uRadiance: { value: 40 } },
      });
    } else {
      this.material = new THREE.ShaderMaterial({
        vertexShader: BODY_VERT,
        fragmentShader: BODY_FRAG,
        uniforms: {
          ...shadowUniforms(),
          uDay: { value: EMPTY },
          uNight: { value: EMPTY },
          uSpec: { value: EMPTY },
          uHasDay: { value: 0 },
          uHasNight: { value: 0 },
          uHasSpec: { value: 0 },
          uStyle: { value: STYLE[p.style] ?? 1 },
          uC1: { value: col(0) },
          uC2: { value: col(1) },
          uC3: { value: col(2) },
          uSeed: { value: p.seed },
          uIrradiance: { value: 1 },
          uAirless: {
            value:
              def.atmosphereShell ||
              ['gas', 'ice-giant', 'venus', 'earth', 'titan'].includes(p.style)
                ? 0
                : 1,
          },
          uShineDir: { value: new THREE.Vector3() },
          uShine: { value: 0 },
          uFill: { value: 0.08 },
          uAtmoColor: { value: new THREE.Color(...(def.atmosphereShell?.color ?? [0, 0, 0])) },
          uAtmoStrength: { value: def.atmosphereShell?.strength ?? 0 },
          uCityLights: { value: def.id === 'earth' ? 1 : 0 },
        },
      });
    }
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);

    if (def.id === 'earth') {
      this.clouds = new THREE.Mesh(
        geo,
        new THREE.ShaderMaterial({
          vertexShader: BODY_VERT,
          fragmentShader: CLOUD_FRAG,
          transparent: true,
          depthWrite: false,
          uniforms: {
            ...shadowUniforms(),
            uClouds: { value: EMPTY },
            uHasClouds: { value: 0 },
            uIrradiance: { value: 1 },
            uSeed: { value: p.seed },
            uTime: { value: 0 },
          },
        }),
      );
      this.clouds.frustumCulled = false;
      this.group.add(this.clouds);
    }

    if (def.atmosphereShell) {
      this.atmo = new THREE.Mesh(
        geo,
        new THREE.ShaderMaterial({
          vertexShader: BODY_VERT,
          fragmentShader: ATMO_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.FrontSide,
          uniforms: {
            uAtmoColor: { value: new THREE.Color(...def.atmosphereShell.color) },
            uAtmoStrength: { value: def.atmosphereShell.strength },
            uIrradiance: { value: 1 },
            uSunPos: { value: new THREE.Vector3() },
          },
        }),
      );
      this.atmo.frustumCulled = false;
      this.group.add(this.atmo);
    }

    if (def.rings) {
      const ringColor =
        def.rings.style === 'saturn'
          ? new THREE.Color(0.85, 0.78, 0.66)
          : def.rings.style === 'uranus'
            ? new THREE.Color(0.35, 0.35, 0.36)
            : new THREE.Color(0.45, 0.43, 0.42);
      this.ring = new THREE.Mesh(
        ringGeometry(def.rings.inner, def.rings.outer),
        new THREE.ShaderMaterial({
          vertexShader: RING_VERT,
          fragmentShader: RING_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          uniforms: {
            ...shadowUniforms(),
            uPlanetPos: { value: new THREE.Vector3() },
            uPlanetRadius: { value: a[0] },
            uIrradiance: { value: 1 },
            uRingColor: { value: ringColor },
          },
        }),
      );
      const st = def.rings.style === 'saturn' ? 0 : def.rings.style === 'uranus' ? 1 : 2;
      this.ring.material.uniforms.uRing.value.set(def.rings.inner, def.rings.outer, 0, st);
      this.ring.frustumCulled = false;
      this.ring.renderOrder = 2;
      this.group.add(this.ring);
      const u = this.material.uniforms;
      u.uRing.value.set(def.rings.inner, def.rings.outer, 1, st);
    }
  }

  setSegments(segments: number): void {
    const geo = sharedSphere(this.def.radius < 50 ? Math.min(segments, 48) : segments);
    this.mesh.geometry = geo;
    if (this.clouds) this.clouds.geometry = geo;
    if (this.atmo) this.atmo.geometry = geo;
  }

  update(u: VisualUpdate): void {
    const g = this.group;
    g.position.copy(u.pos);
    const m = u.orient;
    m4.set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1);
    this.mesh.quaternion.setFromRotationMatrix(m4);
    this.mesh.scale.copy(this.axes).multiplyScalar(u.scale);

    if (this.def.id === 'sun') {
      this.material.uniforms.uTime.value = u.simDays;
      return;
    }

    const un = this.material.uniforms;
    un.uSunPos.value.copy(u.sunRel);
    un.uSunRadius.value = u.sunRadius;
    un.uIrradiance.value = u.irradiance;
    un.uFill.value = u.fill;
    this.setOccluders(un, u.occluders);
    if (u.shineDir) {
      un.uShineDir.value.copy(u.shineDir);
      un.uShine.value = u.shine ?? 0;
    }

    // textures: load when large on screen, otherwise let the manager dispose them
    const wantTex = u.pixelRadius > 20;
    const id = this.def.id;
    const t = this.def.textures;
    if (wantTex && t) {
      if (t.day) this.bind(un, 'uDay', 'uHasDay', this.textures.want(`${id}_day`, u.now));
      if (t.night) this.bind(un, 'uNight', 'uHasNight', this.textures.want(`${id}_night`, u.now));
      if (t.spec) this.bind(un, 'uSpec', 'uHasSpec', this.textures.want(`${id}_spec`, u.now));
    } else if (!wantTex) {
      un.uHasDay.value = un.uHasNight.value = un.uHasSpec.value = 0;
      un.uDay.value = un.uNight.value = un.uSpec.value = EMPTY;
    }

    if (this.clouds) {
      const cm = this.clouds.material.uniforms;
      this.clouds.quaternion.copy(this.mesh.quaternion);
      // clouds drift slowly eastward relative to the surface (deterministic in simulation time)
      this.clouds.rotateZ(((u.simDays * 3.0) % 360) * (Math.PI / 180));
      this.clouds.scale.copy(this.mesh.scale).multiplyScalar(1.006);
      cm.uSunPos.value.copy(u.sunRel);
      cm.uSunRadius.value = u.sunRadius;
      cm.uIrradiance.value = u.irradiance;
      cm.uTime.value = u.simDays;
      this.setOccluders(cm, u.occluders);
      if (wantTex && t?.clouds)
        this.bind(cm, 'uClouds', 'uHasClouds', this.textures.want(`${id}_clouds`, u.now));
      else if (!wantTex) {
        cm.uHasClouds.value = 0;
        cm.uClouds.value = EMPTY;
      }
      this.clouds.visible = u.pixelRadius > 2;
    }

    if (this.atmo) {
      const h = 1 + (this.def.atmosphereShell?.height ?? 0.02);
      this.atmo.quaternion.copy(this.mesh.quaternion);
      this.atmo.scale.copy(this.mesh.scale).multiplyScalar(h);
      this.atmo.material.uniforms.uSunPos.value.copy(u.sunRel);
      this.atmo.material.uniforms.uIrradiance.value = u.irradiance;
      this.atmo.visible = u.pixelRadius > 1.5;
    }

    if (this.ring) {
      const rm = this.ring.material.uniforms;
      this.ring.quaternion.copy(this.mesh.quaternion);
      this.ring.scale.setScalar(u.scale);
      rm.uSunPos.value.copy(u.sunRel);
      rm.uSunRadius.value = u.sunRadius;
      rm.uIrradiance.value = u.irradiance;
      rm.uPlanetPos.value.copy(u.pos);
      rm.uPlanetRadius.value = this.axes.x * u.scale;
      const n = new THREE.Vector3(m[2], m[5], m[8]).normalize();
      rm.uRingNormal.value.copy(n);
      un.uRingNormal.value.copy(n);
      un.uRingCenter.value.copy(u.pos);
      un.uRingScale.value = u.scale;
      const ringTex = wantTex && t?.rings ? this.textures.want(`${id}_rings`, u.now) : null;
      for (const tgt of [un, rm]) {
        tgt.uRingTex.value = ringTex ?? EMPTY;
        tgt.uHasRingTex.value = ringTex ? 1 : 0;
      }
    }
  }

  private bind(
    un: Record<string, THREE.IUniform>,
    tex: string,
    flag: string,
    t: THREE.Texture | null,
  ) {
    if (t) {
      un[tex].value = t;
      un[flag].value = 1;
    }
  }

  private setOccluders(un: Record<string, THREE.IUniform>, occ: Occluder[]) {
    const arr = un.uOcc.value as THREE.Vector4[];
    const n = Math.min(occ.length, MAX_OCCLUDERS);
    for (let i = 0; i < n; i++) arr[i].set(occ[i].pos.x, occ[i].pos.y, occ[i].pos.z, occ[i].radius);
    un.uOccCount.value = n;
  }

  dispose(): void {
    this.material.dispose();
    this.clouds?.material.dispose();
    this.atmo?.material.dispose();
    this.ring?.material.dispose();
    this.ring?.geometry.dispose();
  }
}
