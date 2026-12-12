// The home-screen icons (docs/ASSETS.md), drawn from the bear in src/ui/art.ts: public/favicon.svg, and the PNGs
// phones want, rendered by Chrome: 192 and 512 px, a 512 px maskable one (full bleed, the bear inside the middle
// 80 % circle) and Apple's 180 px touch icon (square: iOS rounds it). Run it after changing the drawing.
//
//   node tools/icons.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ICON, iconSvg } from '../src/ui/art.ts';
import { ROOT } from './lib/args.ts';
import { launchBrowser } from './lib/browser.ts';

const PUBLIC = join(ROOT, 'public');
const ICONS = join(PUBLIC, 'icons');
mkdirSync(ICONS, { recursive: true });
writeFileSync(join(PUBLIC, 'favicon.svg'), ICON);

const square = iconSvg(false, 0.8125);
const maskable = iconSvg(false, 0.7);
const outputs: { file: string; svg: string; size: number }[] = [
  { file: 'icon-192.png', svg: ICON, size: 192 },
  { file: 'icon-512.png', svg: ICON, size: 512 },
  { file: 'maskable-512.png', svg: maskable, size: 512 },
  { file: 'apple-touch-icon.png', svg: square, size: 180 },
];

const { browser } = await launchBrowser();
try {
  const page = await browser.newPage();
  for (const o of outputs) {
    await page.setViewportSize({ width: o.size, height: o.size });
    const src = `data:image/svg+xml;base64,${Buffer.from(o.svg).toString('base64')}`;
    await page.setContent(`<html><body style="margin:0;background:transparent"><img src="${src}" width="${o.size}" height="${o.size}" style="display:block"></body></html>`);
    await page.waitForFunction(() => document.querySelector('img')?.complete === true);
    await page.screenshot({ path: join(ICONS, o.file), omitBackground: true });
    console.log(`public/icons/${o.file} (${o.size} px)`);
  }
} finally {
  await browser.close();
}
