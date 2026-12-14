import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLARE_FRAG, GLARE_VERT } from './shaders';
import type { Quality } from './quality';

/**
 * Try progressively less demanding context settings: some browsers/GPUs refuse
 * `powerPreference: 'high-performance'` (e.g. a busy discrete GPU, or too many open WebGL contexts).
 */
function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const attempts: THREE.WebGLRendererParameters[] = [
    { powerPreference: 'high-performance' },
    { powerPreference: 'default' },
    { powerPreference: 'low-power', depth: true, stencil: false },
  ];
  let last: unknown;
  for (const a of attempts) {
    try {
      return new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        alpha: false,
        logarithmicDepthBuffer: true,
        preserveDrawingBuffer: false,
        ...a,
      });
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/**
 * WebGL2 renderer with a logarithmic depth buffer (planet surfaces and 50 AU in one frustum),
 * a camera-relative world (the camera sits at the origin; everything else is placed relative to
 * it from float64 positions every frame), HDR + ACES tone mapping, bloom, and dynamic resolution.
 */
export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 1e-3, 1e13);
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private skyPass: RenderPass;
  private glare: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private skyScene?: THREE.Scene;
  private skyCamera?: THREE.Camera;

  /** dynamic-resolution scale in [minScale, 1] */
  dynScale = 1;
  private frameTimes: number[] = [];
  private lastAdjust = 0;
  targetFps = 60;
  quality!: Quality;
  exposure = 1;
  exposureBias = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.gl = createRenderer(canvas);
    // the GPU can drop the context (driver reset, memory pressure on iOS): reload cleanly
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => location.reload());
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.setClearColor(0x000000, 1);
    this.camera.up.set(0, 0, 1);

    const size = new THREE.Vector2(canvas.clientWidth || 1, canvas.clientHeight || 1);
    const target = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.composer = new EffectComposer(this.gl, target);
    this.skyPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    const main = new RenderPass(this.scene, this.camera);
    main.clear = false;
    this.bloom = new UnrealBloomPass(size, 0.55, 0.6, 1.2);
    this.composer.addPass(this.skyPass);
    this.composer.addPass(main);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.glare = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: GLARE_VERT,
        fragmentShader: GLARE_FRAG,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uCenter: { value: new THREE.Vector2() },
          uAspect: { value: 1 },
          uSize: { value: 0.2 },
          uIntensity: { value: 0 },
        },
      }),
    );
    this.glare.frustumCulled = false;
    this.glare.renderOrder = 1000;
    this.scene.add(this.glare);
  }

  setSky(scene: THREE.Scene, camera: THREE.Camera): void {
    this.skyScene = scene;
    this.skyCamera = camera;
    this.skyPass.scene = scene;
    this.skyPass.camera = camera;
  }

  setQuality(q: Quality): void {
    this.quality = q;
    this.bloom.enabled = q.bloom;
    this.resize();
  }

  get pixelRatio(): number {
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality?.maxDpr ?? 2);
    return dpr * (this.quality?.renderScale ?? 1) * this.dynScale;
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const pr = this.pixelRatio;
    this.gl.setPixelRatio(pr);
    this.gl.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    if (this.quality?.bloomHalfRes) this.bloom.setSize((w * pr) / 2, (h * pr) / 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Sun glare overlay: `sunRel` camera-relative, `occlusion` 0..1 of the disc hidden. */
  updateGlare(sunRel: THREE.Vector3, sunRadius: number, visibleFraction: number): void {
    const u = this.glare.material.uniforms;
    const p = sunRel.clone().project(this.camera);
    const inFront = sunRel.clone().applyQuaternion(this.camera.quaternion.clone().invert()).z < 0;
    const dist = sunRel.length();
    const ang = Math.atan(sunRadius / dist);
    u.uCenter.value.set(p.x, p.y);
    u.uAspect.value = this.camera.aspect;
    u.uSize.value = Math.max(0.04, Math.min(1.2, ang * 12));
    u.uIntensity.value = inFront ? visibleFraction * 1.2 : 0;
  }

  /** Measure frame time and adapt the resolution scale. */
  adapt(dtMs: number, now: number): void {
    this.frameTimes.push(dtMs);
    if (this.frameTimes.length > 30) this.frameTimes.shift();
    if (now - this.lastAdjust < 1000 || this.frameTimes.length < 20) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    const budget = 1000 / this.targetFps;
    let s = this.dynScale;
    if (avg > budget * 1.2) s = Math.max(0.5, s * 0.88);
    else if (avg < budget * 0.75) s = Math.min(1, s * 1.06);
    if (Math.abs(s - this.dynScale) > 0.01) {
      this.dynScale = s;
      this.resize();
    }
    this.lastAdjust = now;
  }

  render(): void {
    this.gl.toneMappingExposure = this.exposure * Math.pow(2, this.exposureBias);
    if (this.skyScene && this.skyCamera) this.skyPass.enabled = true;
    this.composer.render();
  }

  /** Render one frame and read it back as a PNG data URL. */
  capture(): string {
    this.render();
    return this.canvas.toDataURL('image/png');
  }
}
