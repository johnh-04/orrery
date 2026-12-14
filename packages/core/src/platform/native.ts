/**
 * Native integrations behind one interface: screenshots, haptics, status bar, splash screen,
 * app lifecycle and auto-update notifications.
 */
import type { PlatformInfo } from './detect';

/** API exposed by apps/desktop/src/preload.cjs through contextBridge. */
export interface ElectronBridge {
  platform: string;
  storeGet(key: string): Promise<string | null>;
  storeSet(key: string, value: string): Promise<void>;
  saveScreenshot(dataUrl: string, suggestedName: string): Promise<string | null>;
  onMenu(cb: (action: string) => void): void;
  onUpdateAvailable(cb: (info: { version: string }) => void): void;
  onUpdateDownloaded(cb: (info: { version: string }) => void): void;
  installUpdate(): void;
  toggleFullscreen(): void;
  toggleMaximize?(): void;
}

export interface Native {
  saveScreenshot(dataUrl: string): Promise<string>;
  haptic(): void;
  ready(): Promise<void>;
  onPause(cb: (paused: boolean) => void): void;
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

export async function createNative(p: PlatformInfo): Promise<Native> {
  const visibility = (cb: (paused: boolean) => void) =>
    document.addEventListener('visibilitychange', () => cb(document.hidden));

  if (p.shell === 'electron') {
    const b = window.orreryNative!;
    return {
      async saveScreenshot(dataUrl) {
        const path = await b.saveScreenshot(dataUrl, `Orrery-${stamp()}.png`);
        return path ? `Saved to ${path}` : 'Screenshot cancelled';
      },
      haptic() {},
      async ready() {},
      onPause: visibility,
    };
  }

  if (p.shell === 'capacitor') {
    const [{ Haptics, ImpactStyle }, { StatusBar, Style }, { SplashScreen }, { App }, { Media }] =
      await Promise.all([
        import('@capacitor/haptics'),
        import('@capacitor/status-bar'),
        import('@capacitor/splash-screen'),
        import('@capacitor/app'),
        import('@capacitor-community/media'),
      ]);
    try {
      await StatusBar.setStyle({ style: Style.Dark });
      if (p.os === 'android') {
        await StatusBar.setOverlaysWebView({ overlay: true });
        await StatusBar.setBackgroundColor({ color: '#00000000' });
      }
    } catch {
      /* status bar plugin unavailable */
    }
    return {
      async saveScreenshot(dataUrl) {
        if (p.os === 'android') {
          const name = 'Orrery';
          let albums = (await Media.getAlbums()).albums;
          let album = albums.find((a) => a.name === name);
          if (!album) {
            await Media.createAlbum({ name });
            albums = (await Media.getAlbums()).albums;
            album = albums.find((a) => a.name === name);
          }
          await Media.savePhoto({
            path: dataUrl,
            albumIdentifier: album?.identifier,
            fileName: `Orrery-${stamp()}`,
          });
          return 'Saved to Gallery › Orrery';
        }
        await Media.savePhoto({ path: dataUrl });
        return 'Saved to Photos';
      },
      haptic() {
        void Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined);
      },
      async ready() {
        await SplashScreen.hide({ fadeOutDuration: 300 }).catch(() => undefined);
      },
      onPause(cb) {
        void App.addListener('appStateChange', ({ isActive }) => cb(!isActive));
        visibility(cb);
      },
    };
  }

  return {
    async saveScreenshot(dataUrl) {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `Orrery-${stamp()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return 'Screenshot downloaded';
    },
    haptic() {
      navigator.vibrate?.(8);
    },
    async ready() {},
    onPause: visibility,
  };
}
