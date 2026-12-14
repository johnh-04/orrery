import type { PlatformInfo } from '../platform/detect';

export type QualityName = 'low' | 'medium' | 'high' | 'ultra';

export interface Quality {
  name: QualityName;
  sphereSegments: number;
  textureTier: 'lo' | 'hi';
  bloom: boolean;
  bloomHalfRes: boolean;
  shadows: boolean;
  mainBelt: number;
  kuiperBelt: number;
  /** multiplier applied to devicePixelRatio (dynamic resolution moves within [minScale, 1] × this) */
  renderScale: number;
  maxDpr: number;
}

export const QUALITY: Record<QualityName, Quality> = {
  low: {
    name: 'low',
    sphereSegments: 48,
    textureTier: 'lo',
    bloom: false,
    bloomHalfRes: true,
    shadows: true,
    mainBelt: 3000,
    kuiperBelt: 2000,
    renderScale: 0.75,
    maxDpr: 1.5,
  },
  medium: {
    name: 'medium',
    sphereSegments: 96,
    textureTier: 'lo',
    bloom: true,
    bloomHalfRes: true,
    shadows: true,
    mainBelt: 8000,
    kuiperBelt: 5000,
    renderScale: 0.9,
    maxDpr: 2,
  },
  high: {
    name: 'high',
    sphereSegments: 160,
    textureTier: 'hi',
    bloom: true,
    bloomHalfRes: false,
    shadows: true,
    mainBelt: 20000,
    kuiperBelt: 12000,
    renderScale: 1,
    maxDpr: 2,
  },
  ultra: {
    name: 'ultra',
    sphereSegments: 256,
    textureTier: 'hi',
    bloom: true,
    bloomHalfRes: false,
    shadows: true,
    mainBelt: 40000,
    kuiperBelt: 25000,
    renderScale: 1,
    maxDpr: 3,
  },
};

/** Automatic preset: phones → medium, tablets → medium/high, desktops → high. */
export function autoQuality(p: PlatformInfo): QualityName {
  if (p.device === 'phone') return 'medium';
  if (p.device === 'tablet') return (navigator.hardwareConcurrency ?? 4) >= 6 ? 'high' : 'medium';
  return 'high';
}
