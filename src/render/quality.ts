// Quality tiers (docs/LOOK.md §7). The tier changes how things are drawn, never what happens: the sim is the same on
// every device.

export type QualityTier = 'phone' | 'medium' | 'high';

export const TIERS: readonly QualityTier[] = ['phone', 'medium', 'high'];

export interface Quality {
  tier: QualityTier;
  /** The highest devicePixelRatio drawn at; phones report 3 and cannot afford it. */
  maxPixelRatio: number;
  antialias: boolean;
  shadowMapSize: number;
  /** Trees and rocks along the banks. */
  trees: number;
  rocks: number;
  /** m between terrain vertices near the river. */
  terrainStep: number;
  /** The water's second, finer layer of flowing ripples. */
  waterDetail: boolean;
  /** Pixels of the water's normal texture, per side. */
  waterNormalSize: number;
}

const QUALITY: Record<QualityTier, Quality> = {
  high: {
    tier: 'high', maxPixelRatio: 2, antialias: true, shadowMapSize: 2048, trees: 1100, rocks: 320, terrainStep: 2,
    waterDetail: true, waterNormalSize: 256,
  },
  medium: {
    tier: 'medium', maxPixelRatio: 1.5, antialias: true, shadowMapSize: 1024, trees: 700, rocks: 200, terrainStep: 2.5,
    waterDetail: true, waterNormalSize: 256,
  },
  phone: {
    tier: 'phone', maxPixelRatio: 1.5, antialias: false, shadowMapSize: 1024, trees: 380, rocks: 110, terrainStep: 3,
    waterDetail: false, waterNormalSize: 128,
  },
};

export function quality(tier: QualityTier): Quality {
  return QUALITY[tier];
}

export function isQualityTier(value: string | null | undefined): value is QualityTier {
  return value === 'phone' || value === 'medium' || value === 'high';
}

/** The GPU's name, from a throwaway context (the real one's antialiasing depends on the answer). */
export function gpuName(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return 'none';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return 'unknown';
  }
}

export function isPhone(): boolean {
  const ua = navigator.userAgent || '';
  // iPads say they are Macs; they have touch points.
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
}

export function detectTier(gpu: string): QualityTier {
  if (isPhone()) return 'phone';
  // Software renderers (CI's SwiftShader, remote desktops) get the cheapest tier.
  if (/SwiftShader|llvmpipe|Software|Basic Render/i.test(gpu)) return 'phone';
  if (/NVIDIA|GeForce|RTX|GTX|Quadro|Radeon RX|Radeon Pro|Arc\(TM\) A/i.test(gpu)) return 'high';
  return 'medium';
}
