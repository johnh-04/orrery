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
      el.innerHTML = `<div style="color:#e6eefc;font:14px system-ui;max-width:460px;text-align:center;padding:24px;line-height:1.5">
        <div style="font-size:17px;margin-bottom:10px">Orrery needs WebGL 2</div>
        Your browser refused to create a 3D context. Usually one of these fixes it:<br><br>
        <div style="text-align:left;color:#b9c6df;font-size:13px">
        • Close other tabs with 3D content, then reload.<br>
        • Chrome / Edge: Settings → System → turn on <i>Use graphics acceleration</i>, restart the browser.<br>
        • Safari: turn off Lockdown Mode for this site; check Develop → Feature Flags → WebGL 2.0.<br>
        • Firefox: about:config → <code>webgl.disabled</code> = false.<br>
        • Update the browser and the graphics drivers.</div><br>
        <small style="color:#93a4c3">${String(e?.message ?? e)}</small><br><br>
        <button onclick="location.reload()" style="padding:8px 16px;border-radius:10px;border:1px solid #e8c46a;background:rgba(232,196,106,.15);color:#e8c46a">Reload</button></div>`;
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
