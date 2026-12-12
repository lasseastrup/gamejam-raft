// Contact sheets of the bear's clips, drawn by dev/bear.html?view=sheet in headless Chrome: one PNG per clip in the
// folder given, for npm run verify:bear.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser, openPage } from './browser.ts';
import { serve } from './server.ts';

export async function contactSheets(out: string, clips: string[], headed = false): Promise<string[]> {
  mkdirSync(out, { recursive: true });
  const server = await serve();
  const launched = await launchBrowser({ headed });
  const made: string[] = [];
  try {
    const { page, problems, close } = await openPage(launched.browser, `${server.url}dev/bear.html?view=sheet`);
    await page.waitForFunction(() => window.__sheet?.ready === true, undefined, { timeout: 90000 });
    for (const name of clips) {
      const size = await page.evaluate((n) => window.__sheet!.render(n), name);
      await page.setViewportSize(size);
      const path = join(out, `${name}.png`);
      await page.screenshot({ path, clip: { x: 0, y: 0, width: size.width, height: size.height } });
      made.push(path);
    }
    if (problems.length) throw new Error(`the sheet page complained: ${problems.join('; ')}`);
    await close();
  } finally {
    await launched.browser.close();
    await server.close();
  }
  return made;
}
