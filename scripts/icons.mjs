#!/usr/bin/env node
/**
 * Icon / splash pipeline — one 1024×1024 PNG in, every platform set out.
 *
 *   npm run icons                # uses resources/icon.png (generated from resources/icon.svg if absent)
 *
 * Outputs
 *   packages/core/public/favicon.svg, icons/icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png
 *   apps/desktop/build/icon.png (1024), icon.icns (macOS), icon.ico (Windows)
 *   apps/mobile/assets/{icon-only,icon-foreground,icon-background,splash,splash-dark}.png
 *   then runs `capacitor-assets generate` to write the iOS AppIcon/Splash sets and Android mipmaps/splash
 *   (only if the ios/ and android/ projects exist).
 */
import sharp from 'sharp';
import png2icons from 'png2icons';
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const p = (...s) => resolve(root, ...s);
const ensure = (d) => mkdirSync(d, { recursive: true });

const srcPng = p('resources/icon.png');
const srcSvg = p('resources/icon.svg');
if (!existsSync(srcPng)) {
  await sharp(srcSvg, { density: 300 }).resize(1024, 1024).png().toFile(srcPng);
  console.log('generated resources/icon.png from icon.svg');
}
const meta = await sharp(srcPng).metadata();
if (meta.width !== 1024 || meta.height !== 1024)
  throw new Error('resources/icon.png must be 1024×1024');

const BG = '#02040b';

// ---- PWA ----
const pub = p('packages/core/public');
ensure(p(pub, 'icons'));
await sharp(srcPng).resize(192).png().toFile(p(pub, 'icons/icon-192.png'));
await sharp(srcPng).resize(512).png().toFile(p(pub, 'icons/icon-512.png'));
await sharp(srcPng).resize(180).png().toFile(p(pub, 'icons/apple-touch-icon.png'));
// maskable: content inside the 80 % safe zone
const inner = await sharp(srcPng).resize(410).png().toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: BG } })
  .composite([{ input: inner, gravity: 'center' }])
  .png()
  .toFile(p(pub, 'icons/icon-maskable-512.png'));
if (existsSync(srcSvg)) copyFileSync(srcSvg, p(pub, 'favicon.svg'));

// ---- Desktop (electron-builder reads apps/desktop/build) ----
const build = p('apps/desktop/build');
ensure(build);
copyFileSync(srcPng, p(build, 'icon.png'));
const buf = readFileSync(srcPng);
writeFileSync(p(build, 'icon.icns'), png2icons.createICNS(buf, png2icons.BICUBIC, 0));
writeFileSync(p(build, 'icon.ico'), png2icons.createICO(buf, png2icons.BICUBIC, 0, false, true));

// ---- Mobile sources for @capacitor/assets ----
const assets = p('apps/mobile/assets');
ensure(assets);
copyFileSync(srcPng, p(assets, 'icon-only.png'));
// adaptive icon: foreground = artwork at 66 % on transparent, background = flat colour
const fg = await sharp(srcPng).resize(676).png().toBuffer();
await sharp({
  create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
})
  .composite([{ input: fg, gravity: 'center' }])
  .png()
  .toFile(p(assets, 'icon-foreground.png'));
await sharp({ create: { width: 1024, height: 1024, channels: 4, background: BG } })
  .png()
  .toFile(p(assets, 'icon-background.png'));
const logo = await sharp(srcPng).resize(640).png().toBuffer();
for (const name of ['splash.png', 'splash-dark.png'])
  await sharp({ create: { width: 2732, height: 2732, channels: 4, background: BG } })
    .composite([{ input: logo, gravity: 'center' }])
    .png()
    .toFile(p(assets, name));

const mobile = p('apps/mobile');
const platforms = ['ios', 'android'].filter((x) => existsSync(p(mobile, x)));
if (platforms.length) {
  execSync(
    `npx capacitor-assets generate ${platforms.map((x) => `--${x}`).join(' ')} --iconBackgroundColor "${BG}" --iconBackgroundColorDark "${BG}" --splashBackgroundColor "${BG}" --splashBackgroundColorDark "${BG}"`,
    {
      cwd: mobile,
      stdio: 'inherit',
    },
  );
}
console.log('icons done');
