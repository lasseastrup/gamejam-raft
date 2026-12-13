// Every HUD state on one page (docs/ARCHITECTURE.md §7): the run's HUD and its hints on each device, the pause card,
// the ends of a run with their summaries and postcards (one on today's river), the run's boards (one with a pick
// refused), the title, the stamp book's two tabs and a bear's story, and each Settings tab, over a painted stand-in for
// the river, without running the game. ?state= picks one (the links at the bottom go through them), ?clean hides the
// links for a screenshot, ?seed= picks the river the strip shows. Built from the game's own classes, so it shows what
// the game shows; a touch screen gets the touch look, as in the game.
import '../src/ui/style.css';
import { today } from '../src/game/daily.ts';
import { Input } from '../src/game/input.ts';
import { SaveStore } from '../src/game/save.ts';
import { TouchControls } from '../src/game/touch.ts';
import { EventLog } from '../src/sim/core/events.ts';
import { CHOICE } from '../src/sim/input.ts';
import type { Observation } from '../src/sim/observe.ts';
import { finishLine, runSections } from '../src/sim/post/map.ts';
import type { PostSnapshot } from '../src/sim/post/post.ts';
import { postcardsFor, type RunSummary, stampsFor } from '../src/sim/post/stamps.ts';
import { BOONS, RECIPIENTS } from '../src/sim/rules/post.ts';
import { generatedRiver } from '../src/sim/river/generate.ts';
import { Hud } from '../src/ui/hud.ts';
import { MenuNav } from '../src/ui/nav.ts';
import { bankPostcards } from '../src/ui/postcards.ts';
import { RunScreens } from '../src/ui/screens.ts';
import { keycap, SettingsScreen } from '../src/ui/settings.ts';
import { StampBook } from '../src/ui/stampbook.ts';
import { summaryBlock } from '../src/ui/summary.ts';
import { TitleScreen } from '../src/ui/title.ts';

const STATES: Record<string, string> = {
  hud: 'the run (keyboard)',
  'hud-tiller': 'at the tiller',
  'hud-pad': 'carrying (gamepad)',
  'hud-touch': 'touch',
  'hud-swim': 'swimming',
  pause: 'paused',
  'end-finished': 'arrived (a new best)',
  'end-daily': 'today\'s river (two postcards)',
  'end-sunk': 'sunk',
  'end-wrecked': 'wrecked',
  'end-timeout': 'out of time',
  'board-office': 'the post office\'s contracts',
  'board-landing': 'a landing\'s counter',
  'board-refused': 'a pick refused',
  'board-trader': 'the trader\'s raft',
  title: 'the title',
  stamps: 'the stamp book',
  postcards: 'the postcards',
  story: 'a bear\'s story',
  'settings-sound': 'settings: sound',
  'settings-graphics': 'settings: graphics',
  'settings-controls': 'settings: controls',
};

const q = new URLSearchParams(location.search);
const state = STATES[q.get('state') ?? ''] ? q.get('state')! : 'hud';
if (q.has('clean')) document.body.classList.add('clean');
const links = document.getElementById('states')!;
for (const [id, name] of Object.entries(STATES)) {
  const a = document.createElement('a');
  a.href = `?state=${id}`;
  a.textContent = name;
  if (id === state) a.className = 'on';
  links.append(a);
}

const ui = document.getElementById('ui')!;
const seed = Number(q.get('seed') ?? 7) >>> 0;
const river = generatedRiver(seed).river;
const input = new Input();
// As main.ts does: a touch screen plays by touch (the controls hide under menus, and no keyboard focus ring shows).
if (state === 'hud-touch' || (state !== 'hud-pad' && matchMedia('(pointer: coarse)').matches)) {
  input.touch = new TouchControls(ui);
  input.device = 'touch';
  document.body.classList.add('has-touch');
} else if (state === 'hud-pad') {
  input.device = 'gamepad';
}
document.body.classList.add(`input-${input.device}`);
const hud = new Hud(ui, false);
const nav = new MenuNav(input);
hud.nav = nav;
hud.device = input.device;
hud.glyph = (a) => keycap(input.device, a, input.keys, input.pad, null);
const day = today();
hud.endNote = () => ({
  newBest: state === 'end-finished',
  daily: state === 'end-daily' ? { name: 'Today\'s river', best: Math.round(s), newBest: true } : null,
});
const save = new SaveStore(null);
// Stamps to spend, one unlock owned and some runs behind, so the summary and the stamp book show each kind of row;
// postcards from a few bears (one story told to its end), and three runs on today's river.
save.update((d) => {
  d.stamps = 24;
  d.unlocks = ['purse'];
  d.records = { bestDistance: 1312, bestHaul: 46, runs: 14, finished: 3 };
  d.postcards = { 'Granny Bramble': 2, 'Auntie Clover': 1, 'the Hazel twins': 4, 'Captain Juniper': 3, 'Widow Thistle': 1, 'Doctor Willow': 2 };
  d.daily = [{ date: day.date, seed: day.seed, distance: 1240, haul: 38, runs: 3 }];
});
const settings = new SettingsScreen(ui, { save, nav, input, tiers: { active: 'high', auto: 'high', url: null }, installHelp: null });
const stampBook = new StampBook(ui, { save, nav, sound: () => {} });
const title = new TitleScreen(ui, nav, {
  play: () => {}, daily: () => {}, rolled: () => {}, settings: () => settings.openOn(), stamps: () => stampBook.show(), install: () => {},
});
title.setStamps(save.data.stamps);
title.setDaily(save.daily(day.date)?.distance ?? null);

// Today's river ends at the harbour too.
const outcome = state === 'end-daily' ? 'finished' : state.startsWith('end-') ? state.slice(4) : null;
const length = generatedRiver(seed).harbour + 20;
const s = outcome === 'finished' ? length + 1 : outcome ? length * 0.42 : 214;
// What the hints read of the bear (ui/hud.ts hintFor): on the river, nothing in reach to grab or use.
const bear = {
  steering: state === 'hud-tiller',
  canClimb: false,
  swimming: state === 'hud-swim',
  carry: state === 'hud-pad' ? 'parcel' : null,
  carrying: state === 'hud-pad' ? { kind: 'package', id: 1 } : null,
  nearTiller: false,
  nearUsable: null,
  grabbables: [],
};
const cargo = [
  { kind: 'parcel', where: 'aboard', condition: 1 },
  { kind: 'fragile', where: outcome === 'sunk' ? 'lost' : 'aboard', condition: outcome === 'wrecked' ? 0 : 0.8 },
  { kind: 'live', where: 'aboard', condition: 1 },
];
const obs = {
  tick: 1000, time: state === 'hud' || state === 'hud-touch' ? 6 : outcome === 'timeout' ? 900 : 252.4, seed,
  raft: { s, speed: outcome ? 0 : 2.4, cells: outcome === 'wrecked' ? 5 : 12, cellsLost: outcome === 'wrecked' ? 7 : 0 },
  bear, cargo, chickens: [], outcome, river,
  // Launched: no slip, no lever, nothing in the paws to build.
  build: { held: false, scripted: false, lever: null, ghost: null, cells: [], jetty: null, pile: [] },
  // The run's loop (sim/post): two of three contracts delivered, on the end cards.
  post: { contracts: [{ state: 'delivered' }, { state: 'delivered' }, { state: outcome === 'finished' ? 'delivered' : 'taken' }], moored: -1 },
  // The weather (sim/weather): a 5 m/s headwind a little off the view's line, for the HUD's wind gauge, and the next
  // stretch's forecast for a landing's counter.
  viewYaw: 0,
  weather: {
    sky: 0.8, rain: 0, storm: 0, wet: 0, fog: [], fogHere: 0, lightning: null,
    wind: { x: 0.9, z: 5.1, along: -5.2, speed: 5.2, base: -4.8, gust: 0.4 },
    ahead: { stretch: 2, sky: 0.8, wind: -5.6, squall: true, fog: false, storm: true },
  },
} as unknown as Observation;
const run = { seed, scenario: 'drift', river };

// The run's loop as the sim hands it over (sim/post): the river's own docks with stand-in recipients, the boards'
// offers, the contracts taken, and the run's summary at the end.
const gen = generatedRiver(seed);
const names = [...RECIPIENTS];
const docks = gen.river.docks.map((d) => ({ id: d.id, kind: d.kind, s: d.s, side: d.side, recipient: d.kind === 'post' ? null : names.shift() ?? null }));
const postDocks = docks.filter((d) => d.kind !== 'post');
// `more`: the new packages' fields (sim/post/contracts.ts): what it is of its kind, what it is worth now, and express.
const contract = (id: number, kind: string, dock: number, pay: number, state = 'offered', more: { item?: number; worth?: number; express?: boolean } = {}) =>
  ({ id, kind, dock: postDocks[dock].id, recipient: postDocks[dock].recipient ?? '', pay, worth: more.worth ?? pay, item: more.item ?? 0,
    express: more.express ?? false, due: more.express ? postDocks[dock].s + 40 : -1, board: 0, state, pkg: -1, how: null, condition: 1, paid: 0, why: null, tick: -1 });
const office = state === 'board-office', landing = state === 'board-landing' || state === 'board-refused', trader = state === 'board-trader';
const offers = office
  ? { board: 'contracts', take: 2, shop: null, boons: null, boonPicked: null,
    contracts: [contract(0, 'letters', 0, 8, 'taken'), contract(1, 'heavy', 1, 38), contract(2, 'fragile', 2, 20), contract(3, 'perishable', 3, 27),
      contract(4, 'parcel', 4, 21, 'offered', { express: true })] }
  : landing
    ? { board: 'landing', take: 2, boonPicked: null,
      contracts: [contract(5, 'live', 3, 44), contract(6, 'perishable', 4, 26, 'offered', { item: 1 }), contract(7, 'heavy', 5, 37, 'offered', { item: 1 })],
      shop: [{ piece: 'log', price: 6, sold: false }, { piece: 'deck', price: 4, sold: true }, { piece: 'net', price: 9, sold: false }, { piece: 'barrel', price: 30, sold: false }],
      boons: BOONS.slice(0, 3).map((b) => ({ id: b.id, name: b.name, line: b.line })) }
    : trader
      // The trader's raft (sim/encounters): the swap for the raft's most battered log, and two pieces cheap.
      ? { board: 'trader', take: 0, contracts: [], boons: null, boonPicked: null, race: null,
        shop: [{ piece: 'log', price: 4, sold: false, swap: { i: 2, j: 0, hp: 0.4 } }, { piece: 'log', price: 5, sold: false }, { piece: 'net', price: 6, sold: false }] }
      : null;
// Under way: fish worth less than it pays by now, and an express parcel with its metres left on the ledger.
const taken = [contract(0, 'letters', 0, 8, outcome ? 'delivered' : 'taken'), contract(1, 'perishable', 3, 25, 'taken', { worth: 18 }),
  contract(2, 'parcel', 4, 21, 'taken', { express: true })];
const post = {
  phase: office ? 'office' : landing ? 'landing' : 'stretch', leg: landing ? 0 : 1, hour: office ? 8 : 10.4, launched: !office,
  coins: 23, board: offers?.board ?? null, offers, contracts: office ? [] : taken, boons: [], moored: landing ? docks.find((d) => d.kind === 'post')?.id ?? -1 : -1,
} as unknown as PostSnapshot;
(obs as unknown as { post: object }).post = { ...obs.post, docks, sections: runSections(gen, gen.river.length) };
const runScreens = new RunScreens(ui, nav);
const finish = finishLine(gen.river, gen);
// The second arrived damaged (no postcard for that), but whole on today's river, so two bears write back there.
const deliveries = [
  { contract: 0, kind: 'letters', recipient: postDocks[0].recipient ?? '', how: 'basket' as const, condition: 1, paid: 16, s: postDocks[0].s },
  { contract: 1, kind: 'parcel', recipient: postDocks[1].recipient ?? '', how: 'dock' as const, condition: state === 'end-daily' ? 1 : 0.8, paid: 10, s: postDocks[1].s },
];
const stretchesPassed = outcome === 'finished' ? 3 : 1;
const summary: RunSummary = {
  seed, scenario: 'drift', outcome, seconds: obs.time, hour: 14.5, distance: s, length: gen.river.length, finish,
  stretches: 3, stretchesPassed, reachedHarbour: outcome === 'finished', deliveries,
  failed: outcome === 'finished' ? [] : [{ contract: 2, kind: 'fragile', recipient: postDocks[2].recipient ?? '', why: 'broken' },
    { contract: 3, kind: 'perishable', item: 1, recipient: postDocks[3].recipient ?? '', why: 'spoiled' }],
  undelivered: outcome === 'finished' ? 0 : 1, pay: 26, found: 11, coins: 31, spent: 18, basketThrows: 1, otters: 1, boons: ['strong'],
  strip: { sections: runSections(gen, gen.river.length), docks: docks.map((d) => ({ ...d, delivered: d.id === postDocks[0].id || d.id === postDocks[1].id ? 1 : 0 })), end: Math.min(s, finish) },
  stamps: stampsFor({ deliveries, basketThrows: 1, stretchesPassed, reachedHarbour: outcome === 'finished', otters: 1 }),
  postcards: postcardsFor({ deliveries }),
};
// As the app does at a run's end: its postcards banked on the save, then shown on the summary.
const cards = outcome ? bankPostcards(save, summary) : [];
hud.endExtra = () => summaryBlock(summary, save, {
  openStamps: () => stampBook.show(),
  postcards: cards,
  openStory: (who) => stampBook.show('postcards', who),
});

if (state === 'title') title.show(seed, 'Best 1,312 m · 14 runs · 3 to the harbour');
else if (state === 'stamps') stampBook.show();
else if (state === 'postcards') stampBook.show('postcards');
else if (state === 'story') stampBook.show('postcards', 'Captain Juniper');
else if (state.startsWith('settings-')) settings.openOn(state.slice(9) as 'sound' | 'graphics' | 'controls');
const tick = () => {
  hud.update(obs, run);
  runScreens.update(post, obs, offers !== null);
  hud.setPaused(state === 'pause' || state.startsWith('settings-'), outcome !== null);
  requestAnimationFrame(tick);
};
tick();

// A pick refused (board-refused): the barrel costs more than the coins. Its row is pressed as a player would, and the
// sim's answer is stood in for (the event it gives), again every few seconds so the line stays up to look at.
if (state === 'board-refused') {
  const log = new EventLog();
  const refuse = () => {
    document.querySelector<HTMLElement>('[data-key="shop:3"]')?.click();
    log.push({ tick: 0, type: 'bought', piece: 'barrel', refused: 'not enough coins' });
    runScreens.answer(CHOICE.SHOP + 3, post, log);
  };
  setTimeout(refuse, 250);
  setInterval(refuse, 3000);
}
