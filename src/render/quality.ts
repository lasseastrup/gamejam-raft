// Quality tiers (docs/LOOK.md §7). The tier changes how things are drawn, never what happens: the sim is the same on
// every device.

export type QualityTier = 'phone' | 'medium' | 'high';

export const TIERS: readonly QualityTier[] = ['phone', 'medium', 'high'];

export interface Budget {
  /** 95th-percentile frame time, ms. */
  frameMs: number;
  drawCalls: number;
  triangles: number;
}

export interface Quality {
  tier: QualityTier;
  /** The highest devicePixelRatio drawn at; phones report 3 and cannot afford it. */
  maxPixelRatio: number;
  /** Shadows: cascades that cover the whole view (desktop), or one map that follows the raft (phones). */
  shadows: 'cascades' | 'single';
  /** Texels per side of each shadow map (each cascade has its own). */
  shadowMapSize: number;
  /** Trees, rocks and grass tufts along the banks. */
  trees: number;
  rocks: number;
  grass: number;
  /**
   * How far from the camera props are drawn, as a share of each kind's reach (render/props.ts): a phone's haze and
   * small screen hide far trees, and each chunk of them is a draw call or two.
   */
  propReach: number;
  /**
   * The lean props of a phone: rocks and boulders in one shape each rather than three and two, and only trees casting
   * shadows. Each shape and each caster is a draw call per chunk, and a bush's or rock's shadow is a few pixels there.
   */
  leanProps: boolean;
  /** m between terrain vertices near the river. */
  terrainStep: number;
  /**
   * The terrain's grid cells per tile side, and the bank mesh's cross-sections per chunk. Each tile and chunk is a draw
   * call, culled whole: bigger ones draw fewer calls and a few more triangles off screen. A view as wide as a desktop's
   * (or a phone held sideways) sees three times the tiles of a phone held upright, and on M5's longer rivers the
   * smaller tiles put the phone and `medium` over their calls and `high` at its edge.
   */
  terrainTile: number;
  bankRows: number;
  /**
   * m from the camera past which a terrain tile draws every other grid line, a quarter of its triangles (Infinity:
   * never). A wide view sees most of the river's land at once, and far off the haze hides the difference: a frame drawn
   * either way differs no more than two draws of one frame do (docs/LOOK.md §7).
   */
  terrainFar: number;
  /** The water's 48 m chunks drawn as one mesh, a draw call: a wide view of the river sees a dozen or more. */
  waterChunks: number;
  /** The water's second, finer layer of flowing ripples. */
  waterDetail: boolean;
  /** Pixels of the water's normal and foam textures, per side. */
  waterNormalSize: number;
  /** The field texture: m between rows along the river, texels across. */
  fieldStep: number;
  fieldCols: number;
  /** Steps of the water's screen-space reflection march (0: the sky's reflection only). */
  ssrSteps: number;
  /** Caustics under the water. */
  caustics: boolean;
  /** Texels per side of the wake simulation around the raft (it covers 64 m). */
  ripples: number;
  /** The scene copy the water refracts, as a share of the frame's resolution. */
  refraction: number;
  /** Bloom's mip levels (0: none). */
  bloomLevels: number;
  /** Ambient occlusion: at the frame's resolution, at half of it, or none. */
  ao: 'full' | 'half' | 'off';
  /** Anti-aliasing in the post pipeline. */
  aa: 'smaa' | 'fxaa' | 'none';
  /** Spray and mist particles alive at once (their rates scale with it). */
  spray: number;
  /** Splinters off the raft alive at once (render/fx/splinters.ts); the oldest go first. */
  splinters: number;
  /** Raindrops in the box round the camera in a downpour (src/render/weather/rain.ts): one draw call whatever. */
  rain: number;
  /**
   * Point lights for the raft's lanterns at night (src/render/lanterns.ts): every lit material pays for each one on
   * every pixel, so more lanterns than this share them.
   */
  lanterns: number;
  /** What this tier must hold on its target device (docs/LOOK.md §7). */
  budget: Budget;
}

const QUALITY: Record<QualityTier, Quality> = {
  high: {
    tier: 'high', maxPixelRatio: 2, shadows: 'cascades', shadowMapSize: 2048, trees: 2400, rocks: 320, grass: 5000, propReach: 1, leanProps: false, terrainStep: 2,
    terrainTile: 128, bankRows: 192, terrainFar: 400,
    waterChunks: 3, waterDetail: true, waterNormalSize: 256, fieldStep: 0.5, fieldCols: 128, ssrSteps: 28, caustics: true, ripples: 512,
    refraction: 1, bloomLevels: 6, ao: 'full', aa: 'smaa', spray: 900, splinters: 96, rain: 7000, lanterns: 2,
    budget: { frameMs: 8, drawCalls: 400, triangles: 2_000_000 },
  },
  medium: {
    tier: 'medium', maxPixelRatio: 1.5, shadows: 'cascades', shadowMapSize: 1024, trees: 1500, rocks: 200, grass: 2500, propReach: 1, leanProps: false, terrainStep: 2.5,
    terrainTile: 128, bankRows: 192, terrainFar: 350,
    waterChunks: 3, waterDetail: true, waterNormalSize: 256, fieldStep: 0.5, fieldCols: 96, ssrSteps: 14, caustics: true, ripples: 256,
    refraction: 1, bloomLevels: 5, ao: 'half', aa: 'fxaa', spray: 500, splinters: 64, rain: 4500, lanterns: 2,
    budget: { frameMs: 16.7, drawCalls: 300, triangles: 1_200_000 },
  },
  phone: {
    tier: 'phone', maxPixelRatio: 1.5, shadows: 'single', shadowMapSize: 1024, trees: 750, rocks: 110, grass: 700, propReach: 0.6, leanProps: true, terrainStep: 4.5,
    terrainTile: 64, bankRows: 192, terrainFar: 300,
    waterChunks: 3, waterDetail: false, waterNormalSize: 128, fieldStep: 1, fieldCols: 64, ssrSteps: 0, caustics: true, ripples: 128,
    refraction: 0.5, bloomLevels: 4, ao: 'off', aa: 'fxaa', spray: 220, splinters: 40, rain: 1800, lanterns: 1,
    budget: { frameMs: 33.3, drawCalls: 150, triangles: 400_000 },
  },
};

/** Each tier's budget (docs/LOOK.md §7), for the perf runs. */
export const QUALITY_BUDGETS: Record<QualityTier, Budget> = {
  high: QUALITY.high.budget, medium: QUALITY.medium.budget, phone: QUALITY.phone.budget,
};

export function quality(tier: QualityTier): Quality {
  return QUALITY[tier];
}

export function isQualityTier(value: string | null | undefined): value is QualityTier {
  return value === 'phone' || value === 'medium' || value === 'high';
}

/** The GPU's name, from a throwaway context. */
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
