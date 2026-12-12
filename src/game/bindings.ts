// What each key and gamepad button does (docs/GAME-DESIGN.md §8), and how to name them on screen. The player can
// rebind them in Settings; the save module keeps the result. A few keys and buttons stay fixed so nobody can lock
// themselves out of the menus: Esc and Start pause and go back, Enter and A confirm, B goes back, the stick and the
// d-pad move, and backquote opens the debug menu.

/** Every action a key can do. */
export type Action = 'up' | 'down' | 'left' | 'right' | 'jump' | 'crouch' | 'grab' | 'throw' | 'use';
/** The actions a gamepad button can do: it moves with the stick and the d-pad. */
export type PadAction = 'jump' | 'crouch' | 'grab' | 'throw' | 'use';

export const ACTIONS: readonly Action[] = ['up', 'down', 'left', 'right', 'jump', 'crouch', 'grab', 'throw', 'use'];
export const PAD_ACTIONS: readonly PadAction[] = ['jump', 'crouch', 'grab', 'throw', 'use'];

export const ACTION_NAMES: Record<Action, string> = {
  up: 'Up (downstream)',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  jump: 'Jump',
  crouch: 'Crouch',
  grab: 'Grab · place · dive',
  throw: 'Throw (hold to aim)',
  use: 'Use · tiller',
};

/** Two keys per action (a code from KeyboardEvent.code, or '' for none). */
export type KeyBindings = Record<Action, [string, string]>;
/** One button per action, by its index in the standard gamepad mapping. */
export type PadBindings = Record<PadAction, number>;

export const DEFAULT_KEYS: KeyBindings = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space', ''],
  crouch: ['ShiftLeft', 'ShiftRight'],
  grab: ['KeyE', ''],
  throw: ['KeyF', ''],
  use: ['KeyQ', ''],
};

export const DEFAULT_PAD: PadBindings = { jump: 0, use: 1, grab: 2, crouch: 6, throw: 7 };

/** Keys that keep their own job: pausing and going back, confirming, moving focus, and the debug menu. */
export const RESERVED_KEYS: ReadonlySet<string> = new Set(['Escape', 'Enter', 'NumpadEnter', 'Tab', 'Backquote', 'MetaLeft', 'MetaRight']);

/** Buttons a gamepad action may take: the face buttons, shoulders, triggers, View and the stick clicks. */
export const PAD_BINDABLE: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11];

/** The standard mapping's buttons, Xbox-style names (the most common pad on PCs). */
export const PAD_NAMES: readonly string[] = [
  'A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'Up', 'Down', 'Left', 'Right', 'Home',
];

/** The standard mapping's fixed buttons. */
export const PAD = { a: 0, b: 1, lb: 4, rb: 5, start: 9, up: 12, down: 13, left: 14, right: 15 } as const;

/** A trigger counts as pressed past this much of its travel. */
export const TRIGGER_PRESS = 0.3;

const NAMED: Record<string, string> = {
  Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'R Shift', ControlLeft: 'Ctrl', ControlRight: 'R Ctrl',
  AltLeft: 'Alt', AltRight: 'Alt Gr', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Backspace: 'Backspace', CapsLock: 'Caps', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Semicolon: ';', Quote: "'", Backslash: '\\', Comma: ',', Period: '.', Slash: '/', IntlBackslash: '<',
  PageUp: 'PgUp', PageDown: 'PgDn', Home: 'Home', End: 'End', Insert: 'Ins', Delete: 'Del', ContextMenu: 'Menu',
};

/**
 * A key's name as printed on the player's keyboard. `layout` is the browser's layout map where it has one (Chrome's
 * navigator.keyboard), so an AZERTY player sees "A" where the code says KeyQ.
 */
export function keyLabel(code: string, layout?: ReadonlyMap<string, string> | null): string {
  if (!code) return '—';
  const printed = layout?.get(code);
  if (printed && printed.trim()) return printed.length === 1 ? printed.toUpperCase() : printed;
  if (NAMED[code]) return NAMED[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

export function padLabel(button: number): string {
  return PAD_NAMES[button] ?? `#${button}`;
}

/** Binds `code` to one slot of an action, taking it off any other action that had it. */
export function bindKey(keys: KeyBindings, action: Action, slot: 0 | 1, code: string): KeyBindings {
  const out = copyKeys(keys);
  for (const a of ACTIONS) {
    for (const s of [0, 1] as const) if (out[a][s] === code) out[a][s] = '';
  }
  out[action][slot] = code;
  return out;
}

/** Binds a button to an action; the action that had it takes this action's old button, so none is left without one. */
export function bindPad(pad: PadBindings, action: PadAction, button: number): PadBindings {
  const out = { ...pad };
  const old = out[action];
  for (const a of PAD_ACTIONS) if (out[a] === button) out[a] = old;
  out[action] = button;
  return out;
}

export function copyKeys(keys: KeyBindings): KeyBindings {
  const out = {} as KeyBindings;
  for (const a of ACTIONS) out[a] = [keys[a][0], keys[a][1]];
  return out;
}

/** The action a key code does, if any. */
export function actionOfKey(keys: KeyBindings, code: string): Action | null {
  for (const a of ACTIONS) if (keys[a][0] === code || keys[a][1] === code) return a;
  return null;
}
