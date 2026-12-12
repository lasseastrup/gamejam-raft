// The browser for tools: the installed Chrome (or Edge) driven by playwright-core, headless by default, with WebGL 2 on
// the GPU when there is one and SwiftShader when there is not.
import { existsSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core';

const BROWSERS: Record<string, string[]> = {
  chrome: [
    process.env.CHROME_PATH ?? '',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ],
  edge: [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/microsoft-edge',
  ],
};

/** WebGL in headless Chrome: the GPU through ANGLE first, SwiftShader (software) if that gives no WebGL 2. */
const GL_FLAGS = [
  { name: 'gpu', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=default'] },
  { name: 'software', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
];

export interface Launched {
  browser: Browser;
  name: string;
  gl: string;
  renderer: string;
}

export interface LaunchOptions {
  headed?: boolean;
  /** Use SwiftShader even when the GPU works: what a machine without one, like CI, gets. */
  software?: boolean;
  browser?: string;
  /** More Chrome flags (the perf runs place the window off-screen and lift the frame-rate cap). */
  args?: string[];
}

function browserPath(asked?: string): { name: string; path: string } {
  const order = asked ? [asked] : ['chrome', 'edge'];
  for (const name of order) {
    const found = (BROWSERS[name] ?? []).find((p) => p && existsSync(p));
    if (found) return { name, path: found };
  }
  throw new Error(`no ${order.join(' or ')} found (set CHROME_PATH, or install Chrome)`);
}

export async function launchBrowser(options: LaunchOptions = {}): Promise<Launched> {
  const { name, path } = browserPath(options.browser);
  const flags = options.software ? GL_FLAGS.slice(1) : GL_FLAGS;
  for (const gl of flags) {
    const browser = await chromium.launch({
      executablePath: path,
      headless: !options.headed,
      args: ['--autoplay-policy=no-user-gesture-required', ...gl.args, ...(options.args ?? [])],
    });
    const page = await browser.newPage();
    const renderer = await page.evaluate(() => {
      const c = document.createElement('canvas').getContext('webgl2');
      if (!c) return null;
      const ext = c.getExtension('WEBGL_debug_renderer_info');
      return String(ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER));
    });
    await page.close();
    if (renderer) return { browser, name, gl: gl.name, renderer };
    await browser.close();
  }
  throw new Error(`${name} gives no WebGL 2 with any flags tried; try --headed`);
}

export interface Device {
  name: string;
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
  isMobile?: boolean;
  hasTouch?: boolean;
  userAgent?: string;
}

export const DESKTOP: Device = { name: 'desktop', viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 };
export const PHONE: Device = {
  name: 'phone',
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
};

export interface OpenPage {
  page: Page;
  context: BrowserContext;
  /** Page errors, console errors and failed requests seen so far. */
  problems: string[];
  close(): Promise<void>;
}

export async function openPage(browser: Browser, url: string, device: Device = DESKTOP): Promise<OpenPage> {
  const { name: _name, ...contextOptions } = device;
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console error: ${m.text()}`);
  });
  page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()} (${r.failure()?.errorText ?? '?'})`));
  page.on('response', (r) => {
    if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  await page.goto(url, { waitUntil: 'load' });
  return { page, context, problems, close: () => context.close() };
}

/** Waits until the game page has booted (window.__game.ready), and fails at once if the boot failed. */
export async function waitForGame(page: Page, timeoutMs = 90000): Promise<void> {
  const handle = await page.waitForFunction(() => {
    if (window.__game?.ready === true) return 'ready';
    const loading = document.getElementById('loading')?.textContent ?? '';
    return loading.startsWith('Something went wrong') ? loading : false;
  }, undefined, { timeout: timeoutMs, polling: 100 });
  const result = await handle.jsonValue();
  if (result !== 'ready') throw new Error(`the game failed to boot: ${String(result)}`);
}

// ---- Pictures ------------------------------------------------------------------------------------------------------

export interface Picture {
  width: number;
  height: number;
  /** RGBA, 8 bits per channel. */
  data: Uint8Array;
}

/** Decodes an 8-bit RGB or RGBA PNG (what Chrome's screenshots are). */
export function decodePng(png: Buffer): Picture {
  if (png.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let pos = 8, width = 0, height = 0, colorType = 0, depth = 0;
  const idat: Buffer[] = [];
  while (pos < png.length) {
    const len = png.readUInt32BE(pos);
    const type = png.toString('ascii', pos + 4, pos + 8);
    const body = png.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8];
      colorType = body[9];
      if (body[12] !== 0) throw new Error('interlaced PNGs are not supported');
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (depth !== 8 || (colorType !== 2 && colorType !== 6)) throw new Error(`unsupported PNG (depth ${depth}, colour type ${colorType})`);
  const bpp = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const out = new Uint8Array(width * height * 4);
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[i] = v & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      out[o] = cur[x * bpp];
      out[o + 1] = cur[x * bpp + 1];
      out[o + 2] = cur[x * bpp + 2];
      out[o + 3] = bpp === 4 ? cur[x * bpp + 3] : 255;
    }
    prev.set(cur);
  }
  return { width, height, data: out };
}

export interface PictureStats {
  /** Distinct colours, counted on a coarse 5-bit grid (so noise does not inflate it). */
  distinct: number;
  meanLuma: number;
  sdLuma: number;
}

export function pictureStats(pic: Picture): PictureStats {
  const seen = new Set<number>();
  let sum = 0, sum2 = 0;
  const n = pic.width * pic.height;
  for (let p = 0; p < n; p++) {
    const r = pic.data[p * 4], g = pic.data[p * 4 + 1], b = pic.data[p * 4 + 2];
    seen.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sum += l;
    sum2 += l * l;
  }
  const mean = sum / n;
  return { distinct: seen.size, meanLuma: mean, sdLuma: Math.sqrt(Math.max(0, sum2 / n - mean * mean)) };
}

/** A frame worth looking at: not black, not blank, not one flat colour. */
export function looksAlive(s: PictureStats): string | null {
  if (s.meanLuma < 12) return `too dark (mean luma ${s.meanLuma.toFixed(1)})`;
  if (s.meanLuma > 245) return `washed out (mean luma ${s.meanLuma.toFixed(1)})`;
  if (s.sdLuma < 8) return `flat (luma spread ${s.sdLuma.toFixed(1)})`;
  if (s.distinct < 200) return `too few colours (${s.distinct})`;
  return null;
}
