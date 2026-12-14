import { registerSW } from 'virtual:pwa-register';
import { App } from './app/App';
import { startTestCube } from './testCube';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const params = new URLSearchParams(location.search);

if (params.has('test-cube')) {
  // Stage-1 smoke test for every wrapper: a spinning cube
  startTestCube(canvas);
} else {
  const app = new App();
  // handy for debugging from the console / automated screenshots
  (window as unknown as { orrery: App }).orrery = app;
  app.start(canvas).catch((e) => {
    console.error(e);
    const el = document.querySelector('.loading');
    if (el)
      el.innerHTML = `<div style="color:#e6eefc;font:14px system-ui;max-width:420px;text-align:center;padding:24px">Orrery needs WebGL 2.<br><br><small style="color:#93a4c3">${String(e?.message ?? e)}</small></div>`;
  });

  // PWA: offer a reload when a new service worker is waiting (no-op in Electron/Capacitor builds)
  if (__BUILD_TARGET__ === 'web' && 'serviceWorker' in navigator) {
    const update = registerSW({
      onNeedRefresh() {
        app.showUpdateBanner(() => void update(true));
      },
    });
  }
}
