/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync, cpSync, existsSync, mkdirSync } from 'node:fs';
import type { Plugin } from 'vite';

const rootPkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

// KTX2/Basis transcoder ships with three.js; copy it into public/basis so it is served and precached
const basisSrc = new URL('../../node_modules/three/examples/jsm/libs/basis/', import.meta.url);
const basisDst = new URL('./public/basis/', import.meta.url);
if (existsSync(basisSrc) && !existsSync(new URL('basis_transcoder.wasm', basisDst))) {
  mkdirSync(basisDst, { recursive: true });
  cpSync(basisSrc, basisDst, { recursive: true, filter: (f) => !f.endsWith('.md') });
}

/** In app builds (Electron/Capacitor) there is no service worker: stub the PWA virtual module. */
const pwaStub = (): Plugin => ({
  name: 'orrery-pwa-stub',
  resolveId: (id) => (id === 'virtual:pwa-register' ? '\0pwa-stub' : null),
  load: (id) =>
    id === '\0pwa-stub' ? 'export function registerSW() { return () => Promise.resolve(); }' : null,
});

/**
 * Modes
 *  - default (`vite build`)         : PWA at base "/" (or $ORRERY_BASE)
 *  - pages   (`vite build --mode pages`): PWA for GitHub Pages at "/orrery/" (or $ORRERY_BASE,
 *                                       e.g. "/" when a custom domain CNAME is used)
 *  - app     (`vite build --mode app`): relative base "./" for Electron (file://) and Capacitor,
 *                                       no service worker
 */
export default defineConfig(({ mode }) => {
  const isApp = mode === 'app';
  const base = isApp ? './' : process.env.ORRERY_BASE || (mode === 'pages' ? '/orrery/' : '/');

  return {
    base,
    define: {
      __APP_VERSION__: JSON.stringify(rootPkg.version),
      __BUILD_TARGET__: JSON.stringify(isApp ? 'app' : 'web'),
    },
    build: {
      target: 'es2022',
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: false,
      chunkSizeWarningLimit: 1500,
    },
    server: { host: true, port: 5173 },
    plugins: isApp
      ? [pwaStub()]
      : [
          VitePWA({
            registerType: 'prompt',
            injectRegister: false,
            includeAssets: ['icons/*.png', 'favicon.svg'],
            manifest: {
              name: 'Orrery — Solar System Explorer',
              short_name: 'Orrery',
              description:
                'An immersive, scientifically accurate 3D explorer of the real Solar System.',
              lang: 'en',
              display: 'fullscreen',
              display_override: ['fullscreen', 'standalone'],
              orientation: 'any',
              background_color: '#02040b',
              theme_color: '#02040b',
              // relative to the manifest, so they work under any sub-path (e.g. /orrery/)
              start_url: '.',
              scope: '.',
              icons: [
                { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
                { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
                {
                  src: 'icons/icon-maskable-512.png',
                  sizes: '512x512',
                  type: 'image/png',
                  purpose: 'maskable',
                },
              ],
            },
            workbox: {
              // offline: the app shell, star data and the KTX2 transcoder are precached; textures are
              // cached the first time each one is used (precaching both tiers would cost phones ~70 MB)
              globPatterns: ['**/*.{js,css,html,svg,png,json,wasm}'],
              globIgnores: ['textures/**'],
              maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
              runtimeCaching: [
                {
                  urlPattern: ({ url }) =>
                    url.pathname.includes('/textures/') && url.pathname.endsWith('.ktx2'),
                  handler: 'CacheFirst',
                  options: { cacheName: 'orrery-textures', expiration: { maxEntries: 80 } },
                },
              ],
              navigateFallback: 'index.html',
              cleanupOutdatedCaches: true,
            },
          }),
        ],
    test: {
      environment: 'node',
      include: ['test/**/*.test.ts'],
    },
  };
});
