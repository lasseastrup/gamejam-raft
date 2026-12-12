// The bear playground (docs/PLAYTESTING.md §7): the bear's controller in a small world of its own, with the
// animation viewer, the debug menu and the contact sheets. ?view=sheet draws contact sheets for npm run verify:bear.
import { startPlayground } from './bear/playground.ts';
import { startSheet } from './bear/sheet.ts';

const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'play';

function fail(e: unknown): void {
  const el = document.getElementById('loading');
  if (el) el.textContent = `Something went wrong: ${e instanceof Error ? e.message : String(e)}`;
  console.error(e);
}

if (view === 'sheet') startSheet(params).catch(fail);
else startPlayground(params).catch(fail);
