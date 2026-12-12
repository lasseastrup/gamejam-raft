// GPU time per pass, where EXT_disjoint_timer_query_webgl2 exists (desktop Chrome has it; most phones do not). The
// queries come back a few frames late, so each pass shows a running mean. The first place to look when a frame goes
// over budget (?debug=render, window.__game.metrics().gpu).

interface Pending {
  query: WebGLQuery;
  name: string;
  frame: number;
}

/** Frames of per-frame totals kept for percentiles. */
const FRAMES = 240;

export class GpuTimer {
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private readonly pending: Pending[] = [];
  private active: Pending | null = null;
  private readonly means = new Map<string, number>();
  private readonly free: WebGLQuery[] = [];
  /** The frame being timed, and the GPU total of the frame whose results are coming in. */
  private frame = 0;
  private sumFrame = -1;
  private sum = 0;
  /** GPU ms of whole frames, newest last (at most FRAMES). */
  readonly frames: number[] = [];
  /** Whether timing is on (it costs a little, so the page turns it on when asked). */
  enabled = false;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  }

  get available(): boolean {
    return this.ext !== null;
  }

  begin(name: string): void {
    if (!this.enabled || !this.ext) return;
    this.end();
    // With the frame rate uncapped the GPU runs frames behind: rather than drop results, skip timing until it catches up.
    if (this.pending.length > 400) return;
    const query = this.free.pop() ?? this.gl.createQuery();
    if (!query) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
    this.active = { query, name, frame: this.frame };
  }

  end(): void {
    if (!this.active || !this.ext) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
  }

  /** Collects finished queries and starts timing a new frame (call once a frame, before the first begin). */
  poll(): void {
    if (!this.ext) return;
    this.frame++;
    const gl = this.gl;
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT) as boolean;
    while (this.pending.length) {
      const p = this.pending[0];
      if (!gl.getQueryParameter(p.query, gl.QUERY_RESULT_AVAILABLE)) break;
      this.pending.shift();
      if (p.frame !== this.sumFrame) {
        if (this.sumFrame >= 0) this.pushFrame(this.sum);
        this.sumFrame = p.frame;
        this.sum = 0;
      }
      if (!disjoint) {
        const ms = (gl.getQueryParameter(p.query, gl.QUERY_RESULT) as number) / 1e6;
        const old = this.means.get(p.name);
        this.means.set(p.name, old === undefined ? ms : old * 0.9 + ms * 0.1);
        this.sum += ms;
      }
      this.free.push(p.query);
    }
    // A stalled queue (the tab hidden) is dropped rather than left to grow.
    if (this.pending.length > 1000) for (const p of this.pending.splice(0)) this.free.push(p.query);
  }

  private pushFrame(ms: number): void {
    this.frames.push(ms);
    if (this.frames.length > FRAMES) this.frames.shift();
  }

  /** Forgets the frames timed so far. */
  reset(): void {
    this.frames.length = 0;
  }

  /** ms per pass (running means), and their sum. */
  results(): Record<string, number> {
    const out: Record<string, number> = {};
    let total = 0;
    for (const [name, ms] of this.means) {
      out[name] = Math.round(ms * 1000) / 1000;
      total += ms;
    }
    if (this.means.size) out.total = Math.round(total * 1000) / 1000;
    return out;
  }

  dispose(): void {
    for (const p of this.pending) this.gl.deleteQuery(p.query);
    for (const q of this.free) this.gl.deleteQuery(q);
    this.pending.length = 0;
    this.free.length = 0;
  }
}
