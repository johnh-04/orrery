import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

/**
 * Lazy texture manager with two tiers: "hi" = JPEG 4K (8K Earth) for desktops and tablets, decoded
 * off the main thread; "lo" = KTX2/Basis 2K for phones (GPU-compressed, small in memory).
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
  private manifest: Record<Tier, string[]> & { formats: Record<Tier, 'jpg' | 'ktx2'> } = {
    hi: [],
    lo: [],
    formats: { hi: 'ktx2', lo: 'ktx2' },
  };
  private bitmapLoader = new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'none' });
  private maxAniso: number;
  private entries = new Map<string, Entry>();
  private base = import.meta.env.BASE_URL;
  onLoaded?: () => void;

  constructor(
    renderer: THREE.WebGLRenderer,
    public tier: Tier,
  ) {
    this.loader = new KTX2Loader().setTranscoderPath(`${this.base}basis/`).detectSupport(renderer);
    this.maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  }

  async init(): Promise<void> {
    try {
      const r = await fetch(`${this.base}textures/manifest.json`);
      if (r.ok) {
        const m = await r.json();
        this.manifest = {
          hi: m.hi ?? [],
          lo: m.lo ?? [],
          formats: { hi: 'ktx2', lo: 'ktx2', ...m.formats },
        };
      }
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
      const fmt = this.manifest.formats[tier];
      const url = `${this.base}textures/${tier}/${key}.${fmt}`;
      const load: Promise<THREE.Texture> =
        fmt === 'ktx2'
          ? this.loader.loadAsync(url)
          : this.bitmapLoader.loadAsync(url).then((bmp) => {
              // north is image row 0 = v 0 (no flip), matching the KTX2 tier and the sphere UVs
              const t = new THREE.Texture(bmp as unknown as HTMLImageElement);
              t.flipY = false;
              t.generateMipmaps = true;
              t.minFilter = THREE.LinearMipmapLinearFilter;
              t.needsUpdate = true;
              return t;
            });
      e.loading = load
        .then((t) => {
          t.colorSpace =
            key.endsWith('_spec') || key.endsWith('_clouds')
              ? THREE.NoColorSpace
              : THREE.SRGBColorSpace;
          t.anisotropy = this.maxAniso;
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
        const img = e.texture.image as { close?: () => void } | undefined;
        e.texture.dispose();
        img?.close?.();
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
