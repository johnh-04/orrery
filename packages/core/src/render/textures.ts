import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

/**
 * Lazy KTX2/Basis texture manager with two tiers ("hi" = 8K/4K for desktop, "lo" = 2K for phones).
 * The list of shipped textures lives in public/textures/manifest.json (written by
 * scripts/textures.mjs). Missing textures simply stay absent and the shaders use their procedural
 * fallback. Textures of bodies that have been tiny on screen for a while are disposed to respect
 * the WebGL memory limits of iOS.
 */
export type Tier = 'hi' | 'lo';

interface Entry {
  texture?: THREE.Texture;
  loading?: Promise<THREE.Texture | null>;
  lastWanted: number;
}

export class TextureManager {
  private loader: KTX2Loader;
  private manifest: Record<Tier, string[]> = { hi: [], lo: [] };
  private entries = new Map<string, Entry>();
  private base = import.meta.env.BASE_URL;
  onLoaded?: () => void;

  constructor(
    renderer: THREE.WebGLRenderer,
    public tier: Tier,
  ) {
    this.loader = new KTX2Loader().setTranscoderPath(`${this.base}basis/`).detectSupport(renderer);
  }

  async init(): Promise<void> {
    try {
      const r = await fetch(`${this.base}textures/manifest.json`);
      if (r.ok) this.manifest = { hi: [], lo: [], ...(await r.json()) };
    } catch {
      /* no textures shipped: procedural only */
    }
  }

  has(key: string): boolean {
    return this.manifest[this.tier].includes(key) || this.manifest.lo.includes(key);
  }

  /** Returns the texture if loaded; starts loading it otherwise. */
  want(key: string, now: number): THREE.Texture | null {
    if (!this.has(key)) return null;
    let e = this.entries.get(key);
    if (!e) this.entries.set(key, (e = { lastWanted: now }));
    e.lastWanted = now;
    if (e.texture) return e.texture;
    if (!e.loading) {
      const tier: Tier = this.manifest[this.tier].includes(key) ? this.tier : 'lo';
      e.loading = this.loader
        .loadAsync(`${this.base}textures/${tier}/${key}.ktx2`)
        .then((t) => {
          t.colorSpace =
            key.endsWith('_spec') || key.endsWith('_clouds')
              ? THREE.NoColorSpace
              : THREE.SRGBColorSpace;
          t.anisotropy = 8;
          t.wrapS = THREE.RepeatWrapping;
          e!.texture = t;
          this.onLoaded?.();
          return t;
        })
        .catch((err) => {
          console.warn(`texture ${key} failed`, err);
          return null;
        });
    }
    return null;
  }

  /** Dispose textures not wanted for `idleMs`. */
  collect(now: number, idleMs = 15000): void {
    for (const [key, e] of this.entries) {
      if (e.texture && now - e.lastWanted > idleMs) {
        e.texture.dispose();
        this.entries.delete(key);
      }
    }
  }

  dispose(): void {
    for (const e of this.entries.values()) e.texture?.dispose();
    this.entries.clear();
    this.loader.dispose();
  }
}
