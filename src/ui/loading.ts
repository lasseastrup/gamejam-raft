// The loading screen: #loading in index.html, drawn by the page's own inline style before any script arrives. The
// boot names its stages on it, waits for what the first frame needs (anything wrapped in track(), such as a model),
// draws that frame behind it and fades it out. It comes back as a veil while a new river is carved. A failed boot
// writes "Something went wrong: ..." into it, which the tools look for (tools/lib/browser.ts waitForGame).

const pending = new Set<Promise<unknown>>();

/** Makes the loading screen wait for `promise` (a model, a texture) before the first frame shows. */
export function track<T>(promise: Promise<T>): Promise<T> {
  pending.add(promise);
  const done = () => pending.delete(promise);
  promise.then(done, done);
  return promise;
}

/** Resolves when everything tracked has settled, or after `timeoutMs` (a slow model never holds the game back). */
export async function settled(timeoutMs: number): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (pending.size > 0 && performance.now() < deadline) {
    await Promise.race([Promise.allSettled([...pending]), new Promise((r) => setTimeout(r, Math.max(0, deadline - performance.now())))]);
  }
}

/** Two animation frames: the browser has painted what was set before. */
export function painted(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

export class Loading {
  private readonly el: HTMLElement | null;
  private readonly line: HTMLElement | null;
  private readonly bar: HTMLElement | null;
  private hideTimer = 0;

  constructor(el: HTMLElement | null = document.getElementById('loading')) {
    this.el = el;
    this.line = el?.querySelector('small') ?? null;
    this.bar = el?.querySelector<HTMLElement>('.load-bar i') ?? null;
  }

  /** Names a stage and lets it paint; `share` (0–1) fills the bar. */
  async stage(text: string, share: number): Promise<void> {
    if (this.line) this.line.textContent = text;
    if (this.bar) this.bar.style.transform = `scaleX(${Math.max(0.04, Math.min(1, share))})`;
    await painted();
  }

  /** Fades out; the element stays, hidden, to come back as the veil. */
  hide(): void {
    const el = this.el;
    if (!el) return;
    el.classList.add('gone');
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      el.hidden = true;
    }, 400);
  }

  /** Covers the game again while something slow happens (a new river); hide() takes it away. */
  async veil(text: string): Promise<void> {
    const el = this.el;
    if (!el) return;
    clearTimeout(this.hideTimer);
    el.hidden = false;
    el.classList.add('veil-mode');
    if (this.line) this.line.textContent = text;
    if (this.bar) this.bar.style.transform = 'scaleX(0.6)';
    // Let it show at full opacity before the main thread is busy carving.
    void el.offsetWidth;
    el.classList.remove('gone');
    await painted();
  }

  fail(error: unknown): void {
    const el = this.el;
    if (!el) return;
    clearTimeout(this.hideTimer);
    el.hidden = false;
    el.classList.remove('gone');
    el.classList.add('failed');
    el.textContent = `Something went wrong: ${error instanceof Error ? error.message : String(error)}`;
  }
}
