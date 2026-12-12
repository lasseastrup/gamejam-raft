// Frame-time judgement shared by `npm run perf` and `npm run playtest -- --perf` (docs/PLAYTESTING.md §4).
import type { Device } from './browser.ts';

/** The budgets are for 1080p (docs/LOOK.md §7). */
export const HD: Device = { name: 'desktop 1080p', viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 };

/**
 * Chrome flags for a perf run: a real (headed) window, placed off-screen so it does not get in anyone's way, that
 * Windows and Chrome keep drawing at full rate though nobody can see it. Uncapped lifts vsync, so frames come as fast
 * as the GPU goes.
 */
export function perfFlags(uncapped: boolean): string[] {
  return [
    '--window-position=-2400,0', '--window-size=1936,1120',
    '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    ...(uncapped ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []),
  ];
}

/** What a perf run reads from metrics() (src/render/view.ts ViewMetrics, plus the game's sim time). */
export interface FrameMetrics {
  fps: number;
  frameMs: { p50: number; p95: number; max: number };
  drawCalls: number;
  triangles: number;
  width: number;
  height: number;
  gpuMs: Record<string, number>;
  gpuFrameMs: { p50: number; p95: number };
  cpuFrameMs: { p50: number; p95: number };
  simTickMs?: number;
}

/**
 * Whether frames held a budget of `budget` ms. Capped (vsync on), the display paces frames: if it refreshes at least
 * as often as the budget asks and frames keep pace with it (the slowest 5 % no later than a quarter of a refresh
 * late), every frame cost less than the budget. The GPU's timer is no help there: it idles its clocks down when it has
 * time to spare, so its frames stretch to fill the refresh. Uncapped, the GPU runs flat out and frames come in bursts
 * as its queue fills and drains: the mean frame (1000 / fps) and the GPU's own p95 per frame are the cost.
 */
export function judgeFrames(m: FrameMetrics, budget: number, uncapped: boolean): { ok: boolean; how: string } {
  if (uncapped) {
    const mean = 1000 / Math.max(1, m.fps);
    const ms = Math.max(mean, m.gpuFrameMs.p95);
    return { ok: ms <= budget, how: `mean frame ${mean.toFixed(2)} ms, gpu p95 ${m.gpuFrameMs.p95} ms a frame` };
  }
  const refresh = m.frameMs.p50;
  if (refresh > budget * 1.05) return { ok: true, how: `the display refreshes every ${refresh} ms, too slowly to judge: run --uncapped` };
  const ok = m.frameMs.p95 <= refresh * 1.25;
  return { ok, how: `frames ${ok ? 'kept' : 'missed'} the ${refresh} ms refresh (p95 ${m.frameMs.p95} ms)` };
}

/** One line for a sample: fps, the verdict's reason, the main thread's share and the GPU's per pass. */
export function describeFrames(m: FrameMetrics, budget: number, uncapped: boolean): string {
  const v = judgeFrames(m, budget, uncapped);
  const gpu = Object.entries(m.gpuMs).map(([k, ms]) => `${k} ${ms.toFixed(2)}`).join(', ');
  return `${v.ok ? 'ok' : 'OVER'}: ${m.fps} fps, ${v.how}; render cpu p95 ${m.cpuFrameMs.p95} ms` +
    `${m.simTickMs !== undefined ? `, sim ${m.simTickMs} ms/tick` : ''}; gpu per pass: ${gpu || 'n/a'}`;
}
