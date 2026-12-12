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
};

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
