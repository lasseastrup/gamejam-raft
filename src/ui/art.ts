// The interface's drawings, as inline SVG made for this game (docs/ASSETS.md): the bear in its rafting helmet (the
// logo, the raft's marker on the river strip, and the home-screen icon, public/favicon.svg), line icons, and the
// marks on the strip. Plain strings, so any DOM screen can use them and the icon tool can draw the favicon from them.

/** The bear's head in its rafting helmet, on a 64-unit square. */
export const BEAR = `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<circle cx="14.5" cy="23" r="8" fill="#7b4f2e"/><circle cx="49.5" cy="23" r="8" fill="#7b4f2e"/>
<circle cx="14.5" cy="23" r="4" fill="#c98f62"/><circle cx="49.5" cy="23" r="4" fill="#c98f62"/>
<circle cx="32" cy="37" r="19.5" fill="#94643c"/>
<ellipse cx="32" cy="45.5" rx="10.5" ry="7.8" fill="#e8c9a0"/>
<ellipse cx="32" cy="41.2" rx="4.4" ry="3.2" fill="#2b1d15"/>
<path d="M28.2 47.4q3.8 2.6 7.6 0" fill="none" stroke="#2b1d15" stroke-width="1.7" stroke-linecap="round"/>
<circle cx="24.2" cy="36.2" r="2.7" fill="#2b1d15"/><circle cx="39.8" cy="36.2" r="2.7" fill="#2b1d15"/>
<circle cx="25.1" cy="35.2" r="0.9" fill="#fff"/><circle cx="40.7" cy="35.2" r="0.9" fill="#fff"/>
<path d="M12.6 30.5Q12.6 11.5 32 11.5T51.4 30.5Z" fill="#f4a63a"/>
<path d="M20 17.5Q25 14 31 13.6" fill="none" stroke="#ffd58a" stroke-width="2.6" stroke-linecap="round"/>
<rect x="29.6" y="12" width="4.8" height="18" rx="2.4" fill="#e0862a"/>
<rect x="10.5" y="28.6" width="43" height="4.8" rx="2.4" fill="#d9772a"/>
</svg>`;

/**
 * The bear on the game's teal with the river below it: the home-screen icons (tools/icons.ts). `rounded` for the
 * favicon and the plain icons, square for Apple's (iOS rounds it itself) and the maskable one; `scale` sizes the
 * bear, small enough in the maskable icon to stay inside the middle 80 % circle every launcher's mask keeps.
 */
export function iconSvg(rounded: boolean, scale: number): string {
  // The bear's drawing is centred on (32, 34); put that at the middle, a little high above the water.
  const tx = 32 - scale * 32, ty = (rounded ? 30 : 31) - scale * 34;
  const inner = BEAR.replace(/^<svg[^>]*>|<\/svg>$/g, '');
  return `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
<defs><clipPath id="c"><rect width="64" height="64" rx="${rounded ? 14 : 0}"/></clipPath></defs>
<g clip-path="url(#c)">
<rect width="64" height="64" fill="#1d5c5e"/>
<path d="M0 50q8-4 16 0t16 0 16 0 16 0V64H0Z" fill="#2f8584"/>
<path d="M0 55q8-4 16 0t16 0 16 0 16 0V64H0Z" fill="#46a3a0"/>
<g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${scale})">${inner}</g>
</g>
</svg>
`;
}

/** public/favicon.svg, and the loading screen's picture. */
export const ICON = iconSvg(true, 0.8125);

const line = (body: string) =>
  `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  pause: line('<path d="M8.5 5v14M15.5 5v14"/>'),
  play: line('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'),
  gear: line('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M21.2 12h-2.6M5.4 12H2.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3 5.5 5.5"/>'),
  soundOn: line('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.3a8 8 0 0 1 0 11.4"/>'),
  soundOff: line('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>'),
  dice: line('<rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="8.6" cy="8.6" r="1" fill="currentColor"/><circle cx="15.4" cy="15.4" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="15.4" cy="8.6" r="1" fill="currentColor"/><circle cx="8.6" cy="15.4" r="1" fill="currentColor"/>'),
  back: line('<path d="M14.5 6 8.5 12l6 6"/>'),
  again: line('<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19.5 4.5v4.2h-4.2"/>'),
  home: line('<path d="M4 11.5 12 5l8 6.5"/><path d="M6.5 10v9h11v-9"/>'),
  keyboard: line('<rect x="2.8" y="6" width="18.4" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M8 14h8"/>'),
  gamepad: line('<path d="M7 8h10a4.5 4.5 0 0 1 4.3 5.8l-.9 3a2.4 2.4 0 0 1-4 1L14.5 16h-5l-1.9 1.8a2.4 2.4 0 0 1-4-1l-.9-3A4.5 4.5 0 0 1 7 8z"/><path d="M8 11v3M6.5 12.5h3"/><circle cx="16" cy="11.5" r=".6" fill="currentColor"/><circle cx="17.6" cy="13.4" r=".6" fill="currentColor"/>'),
  sliders: line('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
  screen: line('<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20h6M12 16.5V20"/>'),
  // The run's boards, the ledger, the summary and the stamp book.
  office: line('<path d="M4 11 12 4.5 20 11"/><path d="M6 9.5V20h12V9.5"/><rect x="9" y="12.5" width="6" height="4.5" rx=".6"/><path d="m9.3 13 2.7 2 2.7-2"/>'),
  shop: line('<path d="M4 9.5 5.5 4.5h13L20 9.5"/><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0"/><path d="M5.5 11.5V20h13v-8.5M10 20v-4.5h4V20"/>'),
  letters: line('<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="m4.2 7 7.8 6 7.8-6"/>'),
  parcel: line('<path d="M12 3.5 20 7.5v9L12 20.5 4 16.5v-9z"/><path d="m4 7.5 8 4 8-4M12 11.5v9"/>'),
  fragile: line('<path d="M7.5 3.5h9l-.6 5a3.9 3.9 0 0 1-7.8 0z"/><path d="M12 12.5v6M8.5 20.5h7"/>'),
  // The M5 kinds: a weight for heavy, a fish for perishable, a hen for live.
  heavy: line('<circle cx="12" cy="6.2" r="2.6"/><path d="M7.2 9.8h9.6l2.6 10.2H4.6z"/>'),
  perishable: line('<path d="M3 12q5.5-6.6 12.6-1.6L20 7v10l-4.4-3.4Q8.5 18.6 3 12z"/><circle cx="7.6" cy="11.2" r=".9" fill="currentColor" stroke="none"/>'),
  live: line('<circle cx="15.2" cy="7.2" r="2.4"/><path d="M17.5 6.6l2.3.9-2.3.9"/><path d="M13.2 9.2Q13 12.4 9 12.2L4.6 10.6Q4.4 18.6 11.6 18.6q6 0 5.6-9.4"/><path d="M10.4 18.6v2.2M13.2 18.6v2.2"/>'),
  coin: line('<circle cx="12" cy="12" r="8.2"/><path d="M14.6 9.3a3.4 3.4 0 1 0 0 5.4M12 6.9v10.2"/>'),
  clock: line('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  stamp: line('<path d="M5 4h14v16H5z" stroke-dasharray="2.2 1.8"/><rect x="8" y="7.5" width="8" height="6.5" rx=".8"/><path d="M8.5 17h7"/>'),
  check: line('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  lock: line('<rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>'),
  boon: line('<circle cx="12" cy="9" r="5"/><path d="M9.2 13.4 7.5 20.5l4.5-2.4 4.5 2.4-1.7-7.1"/>'),
  log: line('<ellipse cx="6.5" cy="12" rx="2.6" ry="4.6"/><path d="M6.5 7.4h11a2.6 4.6 0 0 1 0 9.2h-11"/><path d="M6.5 11.2v1.6"/>'),
  barrel: line('<path d="M7 4h10q2.2 8 0 16H7q-2.2-8 0-16z"/><path d="M5.6 9h12.8M5.6 15h12.8"/>'),
  deck: line('<rect x="3.5" y="5" width="17" height="4" rx="1"/><rect x="3.5" y="10" width="17" height="4" rx="1"/><rect x="3.5" y="15" width="17" height="4" rx="1"/>'),
  net: line('<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M9.3 5v14M14.7 5v14M4 9.7h16M4 14.3h16"/>'),
  bumper: line('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>'),
  lantern: line('<path d="M10 3.5h4M9 5.5h6"/><path d="M8 7.5h8l-1 11H9z"/><path d="M12 10.5v4.5"/>'),
  mast: line('<path d="M12 2.8v17.4M5.5 5.2h13"/><path d="M6.4 5.6q1.6 4.9 0 9.8h11.2q-1.6-4.9 0-9.8"/><path d="M4 20.3h16"/>'),
  anchor: line('<circle cx="12" cy="4.6" r="1.8"/><path d="M12 6.4v13.8M8.2 9.6h7.6"/><path d="M4.8 13.4q.6 6.8 7.2 6.8t7.2-6.8"/><path d="m3.6 15.3 1.2-1.9 1.9 1.2M20.4 15.3l-1.2-1.9-1.9 1.2"/>'),
  iron: line('<ellipse cx="6.5" cy="12" rx="2.6" ry="4.6"/><path d="M6.5 7.4h11a2.6 4.6 0 0 1 0 9.2h-11"/><path d="M10.6 7.4v9.2M14.6 7.4v9.2" stroke-width="3.2"/>'),
  coins: line('<ellipse cx="12" cy="6.5" rx="6" ry="2.5"/><path d="M6 6.5v4.5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V6.5M6 11v4.5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V11"/>'),
  board: line('<rect x="5.5" y="5" width="13" height="16" rx="2"/><path d="M9 5V3.5h6V5M8.5 10h7M8.5 13.5h7M8.5 17h4"/>'),
  pile: line('<circle cx="8" cy="15.5" r="3.2"/><circle cx="16" cy="15.5" r="3.2"/><circle cx="12" cy="8.8" r="3.2"/>'),
  hammer: line('<path d="m14 4.5 5.5 5.5-2.5 2.5L11.5 7z"/><path d="m12.8 8.3-8.3 8.3a1.8 1.8 0 0 0 2.5 2.5l8.3-8.3"/>'),
  paw: line('<circle cx="7" cy="10" r="1.7"/><circle cx="10.6" cy="6.6" r="1.7"/><circle cx="15" cy="7" r="1.7"/><circle cx="17.8" cy="10.8" r="1.7"/><path d="M8.6 17.3a3.5 3.2 0 0 1 3.4-4.8 3.5 3.2 0 0 1 3.4 4.8c-.5 1.6-1.9 2.3-3.4 2.3s-2.9-.7-3.4-2.3z"/>'),
  trophy: line('<path d="M8 4.5h8v4.5a4 4 0 0 1-8 0z"/><path d="M8 6.5H5.5a2.5 2.5 0 0 0 2.6 3.4M16 6.5h2.5a2.5 2.5 0 0 1-2.6 3.4M12 13v3.5M8.5 20h7l-.8-3.5H9.3z"/>'),
  // A board's no: why a pick was refused.
  alert: line('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.6v5.2"/><circle cx="12" cy="16.3" r=".9" fill="currentColor" stroke="none"/>'),
  // Postcards and the day's river.
  postcard: line('<rect x="2.8" y="5.5" width="18.4" height="13" rx="2"/><rect x="14.6" y="8.2" width="3.8" height="4.4" rx=".5"/><path d="M5.8 9.6h5.4M5.8 12.6h5.4M5.8 15.6h3.4"/>'),
  calendar: line('<rect x="3.8" y="5.2" width="16.4" height="15" rx="2.6"/><path d="M3.8 9.8h16.4M8.4 3.2v4M15.6 3.2v4"/><path d="M7.2 15.4q2.4-1.8 4.8 0t4.8 0"/>'),
  // The weather (ui/weather.ts): the HUD's wind gauge points its arrow the way the wind blows; the counter's forecast.
  arrow: line('<path d="M12 19.5V5.5M6.5 11 12 5.5l5.5 5.5"/>'),
  cloud: line('<path d="M7.5 18.5h9.8a3.7 3.7 0 0 0 .3-7.4 5.6 5.6 0 0 0-10.8 1.3 3.1 3.1 0 0 0 .7 6.1z"/>'),
};

/** A gold coin, filled and shining: the reward that flies from a basket to the ledger (src/ui/rewards.ts). */
export const COIN = `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<circle cx="12" cy="12.6" r="10.4" fill="#9a6114"/><circle cx="12" cy="11.4" r="10.2" fill="#f2b845"/>
<circle cx="12" cy="11.4" r="7.3" fill="#f8cf62" stroke="#d6962a" stroke-width="1.3"/>
<path d="M14.5 9a3.2 3.2 0 1 0 0 4.8M12 6.8v9.2" fill="none" stroke="#a5680f" stroke-width="1.9" stroke-linecap="round"/>
<path d="M6.6 8.2a6.6 6.6 0 0 1 4.4-2.9" fill="none" stroke="#fff4c8" stroke-width="1.5" stroke-linecap="round"/>
</svg>`;

/** The little pictures on the recipients' stamps (ui/stories.ts): every bear on the river is named for a plant. */
export type Motif = 'leaf' | 'flower' | 'berry' | 'clover' | 'sprig';

const motif = (body: string) => `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

export const MOTIFS: Record<Motif, string> = {
  leaf: motif('<path d="M5.2 19C4.6 11.2 9.6 5.4 19.2 4.8c.5 8.9-5.3 14.6-14 14.2z" fill="currentColor"/><path d="M6.4 17.8 15 9.2" fill="none" stroke="rgba(0,0,0,0.28)" stroke-width="1.5" stroke-linecap="round"/>'),
  flower: motif('<g fill="currentColor"><circle cx="12" cy="6.6" r="3.3"/><circle cx="17.1" cy="10.3" r="3.3"/><circle cx="15.2" cy="16.3" r="3.3"/><circle cx="8.8" cy="16.3" r="3.3"/><circle cx="6.9" cy="10.3" r="3.3"/></g><circle cx="12" cy="12" r="2.7" fill="#f4a63a"/>'),
  berry: motif('<path d="M12 9.2V4.2M12 6.4l3.4-2.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><g fill="currentColor"><circle cx="8.9" cy="11.6" r="3.4"/><circle cx="15.1" cy="11.6" r="3.4"/><circle cx="12" cy="16.9" r="3.4"/></g>'),
  clover: motif('<path d="M12 12.5c0 4 1.1 6.6 3.4 8.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><g fill="currentColor"><circle cx="12" cy="7.3" r="3.7"/><circle cx="7.5" cy="12.3" r="3.7"/><circle cx="16.5" cy="12.3" r="3.7"/></g>'),
  sprig: motif('<path d="M7.4 21C9.6 15.4 12.4 9.4 17.2 3.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><g fill="currentColor"><ellipse cx="8.4" cy="14.6" rx="1.7" ry="3.4" transform="rotate(-42 8.4 14.6)"/><ellipse cx="13.6" cy="15.6" rx="1.7" ry="3.4" transform="rotate(58 13.6 15.6)"/><ellipse cx="11" cy="9.6" rx="1.6" ry="3.2" transform="rotate(-40 11 9.6)"/><ellipse cx="16" cy="10.4" rx="1.6" ry="3.2" transform="rotate(60 16 10.4)"/><ellipse cx="16.4" cy="4.6" rx="1.4" ry="2.6" transform="rotate(30 16.4 4.6)"/></g>'),
};

let postmarks = 0;

/**
 * A postmark for a postcard: a double ring with `place` round it, `big` over `small` in the middle, and wavy
 * cancelling lines off to its left, all in currentColor. Each has its own path id for the text to run round.
 */
export function postmarkSvg(place: string, big: string, small: string): string {
  const id = `pm-ring-${++postmarks}`;
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const ring = esc(`${place} \u00b7 Rapid Post \u00b7 `.toUpperCase());
  const wave = (y: number) => `M22 ${y}q5-4 10 0t10 0 10 0 10 0`;
  return `<svg viewBox="20 0 130 90" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" fill="none" stroke="currentColor">
<defs><path id="${id}" d="M73 45a29 29 0 1 1 58 0a29 29 0 1 1-58 0"/></defs>
<circle cx="102" cy="45" r="40" stroke-width="2.6"/><circle cx="102" cy="45" r="22" stroke-width="1.4"/>
<path d="${wave(31)}${wave(45)}${wave(59)}" stroke-width="2.4" stroke-linecap="round"/>
<text fill="currentColor" stroke="none" font-size="10.4" font-weight="900"><textPath href="#${id}" xlink:href="#${id}" textLength="178" lengthAdjust="spacingAndGlyphs">${ring}</textPath></text>
<text x="102" y="50.5" fill="currentColor" stroke="none" font-size="17" font-weight="900" text-anchor="middle">${esc(big)}</text>
<text x="102" y="60" fill="currentColor" stroke="none" font-size="6.6" font-weight="900" letter-spacing="0.5" text-anchor="middle">${esc(small.toUpperCase())}</text>
</svg>`;
}

/** A package kind's icon (sim/rules/cargo.ts PackageKind); a parcel for any other. */
export function kindIcon(kind: string): string {
  const icons: Record<string, string> = {
    letters: ICONS.letters, fragile: ICONS.fragile, heavy: ICONS.heavy, perishable: ICONS.perishable, live: ICONS.live,
  };
  return icons[kind] ?? ICONS.parcel;
}

/** A raft piece's icon in the shop (sim BuildPiece). */
export function pieceIcon(piece: string): string {
  const icons: Record<string, string> = {
    log: ICONS.log, barrel: ICONS.barrel, deck: ICONS.deck, net: ICONS.net, bumper: ICONS.bumper, lantern: ICONS.lantern,
    mast: ICONS.mast, anchor: ICONS.anchor, iron: ICONS.iron,
  };
  return icons[piece] ?? ICONS.parcel;
}

/** An unlock's icon (sim/rules/post.ts UNLOCKS). */
export function unlockIcon(id: string): string {
  const icons: Record<string, string> = {
    purse: ICONS.coins, board: ICONS.board, cooper: ICONS.barrel, chandler: ICONS.anchor, pile: ICONS.pile, sailmaker: ICONS.mast,
    smithy: ICONS.hammer, ironworks: ICONS.iron, otter: ICONS.paw,
  };
  return icons[id] ?? ICONS.stamp;
}

/** Marks on the river strip, 16 units square, in a soft cream with a dark edge so they read over water and grass. */
const mark = (body: string) => `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

export const MARKS = {
  /** The post office, where every run starts. */
  office: mark('<path d="M2.5 8 8 3.2 13.5 8v5.5h-11z" fill="#fbf1dc" stroke="#16343a" stroke-width="1.3" stroke-linejoin="round"/><rect x="6.4" y="9.3" width="3.2" height="4.2" fill="#d65a3f"/>'),
  /** A dock to deliver to. */
  dock: mark('<path d="M7.2 2.5h1.6v11H7.2z" fill="#16343a"/><path d="M8.8 3h4.6l-1.3 1.7 1.3 1.7H8.8z" fill="#f4a63a" stroke="#16343a" stroke-width="0.9" stroke-linejoin="round"/>'),
  /** A landing's trading post. */
  landing: mark('<path d="M2 8.2 8 3l6 5.2" fill="none" stroke="#16343a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.6 7.6V13.5h8.8V7.6L8 4z" fill="#e7c48f" stroke="#16343a" stroke-width="1.2" stroke-linejoin="round"/><rect x="6.8" y="9.6" width="2.4" height="3.9" fill="#7b4f2e"/>'),
  /** The harbour at the river's mouth: the run's end. */
  harbour: mark('<circle cx="8" cy="3.6" r="1.6" fill="none" stroke="#16343a" stroke-width="1.4"/><path d="M8 5.2v8M4.4 7.5h7.2M3 10.2q.6 3.3 5 3.3t5-3.3" fill="none" stroke="#16343a" stroke-width="1.6" stroke-linecap="round"/>'),
  /** A waterfall. */
  falls: mark('<path d="M3 4.5h10M3 4.5q0 6 2.5 9M13 4.5q0 6-2.5 9M8 4.5v8" fill="none" stroke="#e8f6fb" stroke-width="1.8" stroke-linecap="round"/>'),
};

/** A postmark's rings and cancelling waves, behind the end card's verdict. */
export const POSTMARK = `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" fill="none" stroke="currentColor">
<circle cx="60" cy="60" r="52" stroke-width="4"/><circle cx="60" cy="60" r="43" stroke-width="2"/>
</svg>`;
