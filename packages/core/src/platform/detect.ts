/**
 * Platform detection: decides the shell (Electron / Capacitor / browser), the device class and the
 * input model, so the rest of the app can choose controls, layout and quality defaults.
 */
import { Capacitor } from '@capacitor/core';

export type Shell = 'electron' | 'capacitor' | 'web';
export type DeviceClass = 'desktop' | 'tablet' | 'phone';
export type OS = 'macos' | 'windows' | 'linux' | 'ios' | 'android' | 'other';

export interface PlatformInfo {
  shell: Shell;
  os: OS;
  device: DeviceClass;
  touch: boolean;
  /** iPhone/iPad with ProMotion or any display reporting > 60 Hz is detected at runtime by the renderer */
  standalonePWA: boolean;
  needsMotionPermission: boolean;
  dpr: number;
}

declare global {
  interface Window {
    orreryNative?: import('./native').ElectronBridge;
  }
}

export function detectPlatform(): PlatformInfo {
  const ua = navigator.userAgent;
  const shell: Shell = window.orreryNative
    ? 'electron'
    : Capacitor.isNativePlatform()
      ? 'capacitor'
      : 'web';
  const iPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  let os: OS = 'other';
  if (/iPhone|iPad|iPod/.test(ua) || iPadOS) os = 'ios';
  else if (/Android/.test(ua)) os = 'android';
  else if (/Mac/.test(ua)) os = 'macos';
  else if (/Win/.test(ua)) os = 'windows';
  else if (/Linux/.test(ua)) os = 'linux';
  if (shell === 'capacitor') os = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';

  const touch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
  const minSide = Math.min(screen.width, screen.height);
  let device: DeviceClass = 'desktop';
  if (os === 'ios' || os === 'android') device = minSide < 600 ? 'phone' : 'tablet';

  const standalonePWA =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;

  const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: unknown } })
    .DeviceOrientationEvent;
  return {
    shell,
    os,
    device,
    touch,
    standalonePWA: !!standalonePWA,
    needsMotionPermission: typeof DOE?.requestPermission === 'function',
    dpr: window.devicePixelRatio || 1,
  };
}

/** Layout follows the viewport: phone layout under 760 px wide, or on phones in any orientation. */
export function layoutFor(p: PlatformInfo): 'desktop' | 'phone' {
  if (p.device === 'phone') return 'phone';
  return window.innerWidth < 760 ? 'phone' : 'desktop';
}
