/**
 * One persistence API, three adapters:
 *  - Electron  → electron-store in the main process (via the preload bridge)
 *  - Capacitor → @capacitor/preferences (NSUserDefaults / SharedPreferences)
 *  - PWA/web   → localStorage (wrapped in try/catch: it can be absent or throw, e.g. private mode)
 */
import type { PlatformInfo } from './detect';

export interface StorageAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

const memory = new Map<string, string>();

const webAdapter: StorageAdapter = {
  async get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memory.get(key) ?? null;
    }
  },
  async set(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      memory.set(key, value);
    }
  },
};

function electronAdapter(): StorageAdapter {
  const bridge = window.orreryNative!;
  return {
    get: (key) => bridge.storeGet(key),
    set: (key, value) => bridge.storeSet(key, value),
  };
}

async function capacitorAdapter(): Promise<StorageAdapter> {
  const { Preferences } = await import('@capacitor/preferences');
  return {
    async get(key) {
      return (await Preferences.get({ key })).value;
    },
    async set(key, value) {
      await Preferences.set({ key, value });
    },
  };
}

export async function createStorage(p: PlatformInfo): Promise<StorageAdapter> {
  try {
    if (p.shell === 'electron') return electronAdapter();
    if (p.shell === 'capacitor') return await capacitorAdapter();
  } catch (e) {
    console.warn('Native storage unavailable, falling back to localStorage', e);
  }
  return webAdapter;
}

/** Typed JSON document stored under one key. */
export class Persisted<T extends object> {
  value: T;
  private timer = 0;
  constructor(
    private storage: StorageAdapter,
    private key: string,
    defaults: T,
  ) {
    this.value = { ...defaults };
  }

  async load(): Promise<T> {
    try {
      const raw = await this.storage.get(this.key);
      if (raw) this.value = { ...this.value, ...JSON.parse(raw) };
    } catch {
      /* corrupt value: keep defaults */
    }
    return this.value;
  }

  update(patch: Partial<T>): void {
    Object.assign(this.value, patch);
    clearTimeout(this.timer);
    this.timer = window.setTimeout(
      () => void this.storage.set(this.key, JSON.stringify(this.value)),
      250,
    );
  }
}
