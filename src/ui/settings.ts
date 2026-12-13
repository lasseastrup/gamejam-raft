// Settings (docs/GAME-DESIGN.md §8): sound (mute and five volumes), graphics (the quality tier, the shake and hit-stop,
// and the control hints) and controls (how the stick works the tiller, the rumble, two keys per action, one gamepad
// button per action, back to the defaults). Everything is kept
// in the save (src/game/save.ts) the moment it changes. Tabs switch with LB and RB; sliders and choices move with left
// and right; a binding listens for the next key or button (Esc or Start cancels).
import {
  type Action, ACTION_NAMES, ACTIONS, bindKey, bindPad, copyKeys, DEFAULT_KEYS, DEFAULT_PAD, type KeyBindings, keyLabel,
  PAD_ACTIONS, PAD_BINDABLE, PAD_NAMES, type PadAction, type PadBindings, padLabel, RESERVED_KEYS,
} from '../game/bindings.ts';
import type { Input, InputDevice } from '../game/input.ts';
import { QUALITY_SETTINGS, type QualitySetting, type SaveStore, type Volumes } from '../game/save.ts';
import { TILLER_MODES, type TillerMode } from '../game/steer.ts';
import type { QualityTier } from '../render/quality.ts';
import { ICONS } from './art.ts';
import { iconButton, textButton } from './hud.ts';
import type { MenuNav, Screen } from './nav.ts';

type Tab = 'sound' | 'graphics' | 'controls';
const TABS: readonly { id: Tab; name: string; icon: string }[] = [
  { id: 'sound', name: 'Sound', icon: ICONS.soundOn },
  { id: 'graphics', name: 'Graphics', icon: ICONS.screen },
  { id: 'controls', name: 'Controls', icon: ICONS.gamepad },
];
const VOLUMES: readonly { key: keyof Volumes; name: string; note: string }[] = [
  { key: 'master', name: 'Volume', note: 'Everything' },
  { key: 'music', name: 'Music', note: 'Strings and a soft pad, played as the river goes' },
  { key: 'water', name: 'The river', note: 'Water, rapids and falls' },
  { key: 'effects', name: 'Effects', note: 'Splashes, knocks, the raft and the bear' },
  { key: 'ui', name: 'Menus', note: 'Clicks and chimes' },
];
const QUALITY_NAMES: Record<QualitySetting, string> = { auto: 'Auto', phone: 'Phone', medium: 'Medium', high: 'High' };
const TILLER_NAMES: Record<TillerMode, { name: string; note: string }> = {
  point: { name: 'Point to steer', note: 'The raft turns to where the stick points and rows there; pulled back, it rows backward' },
  classic: { name: 'Classic', note: 'Left and right turn the raft, up rows it forward, down rows it backward' },
};

export interface SettingsContext {
  save: SaveStore;
  nav: MenuNav;
  input: Input;
  /** The tier the page runs at, the one Auto picks here, and ?quality if the address sets one. */
  tiers: { active: QualityTier; auto: QualityTier; url: QualityTier | null };
  /** How to put the game on this device's home screen, where the browser has no button for it. */
  installHelp: string | null;
}

export class SettingsScreen {
  readonly screen: Screen;
  onClose: () => void = () => {};
  private readonly ctx: SettingsContext;
  private readonly root: HTMLDivElement;
  private readonly tabButtons = new Map<Tab, HTMLButtonElement>();
  private readonly panels = new Map<Tab, HTMLDivElement>();
  private tab: Tab = 'sound';
  private layout: ReadonlyMap<string, string> | null = null;
  private listening: HTMLButtonElement | null = null;
  private note: HTMLParagraphElement | null = null;
  private readonly startQuality: QualitySetting;

  constructor(parent: HTMLElement, ctx: SettingsContext) {
    this.ctx = ctx;
    this.startQuality = ctx.save.data.settings.quality;
    this.root = document.createElement('div');
    this.root.className = 'screen dim';
    this.root.hidden = true;
    const card = document.createElement('div');
    card.className = 'card settings-card screen-in';
    const head = document.createElement('div');
    head.className = 'settings-head';
    const back = iconButton('btn icon', ICONS.back, 'Back', () => this.close());
    back.dataset.sound = 'back';
    const h1 = document.createElement('h1');
    h1.textContent = 'Settings';
    head.append(back, h1);
    const tabs = document.createElement('div');
    tabs.className = 'tabs';
    tabs.setAttribute('role', 'tablist');
    for (const t of TABS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tab';
      b.setAttribute('role', 'tab');
      b.innerHTML = `${t.icon}<span>${t.name}</span>`;
      b.dataset.sound = 'toggle';
      b.addEventListener('click', () => this.show(t.id));
      tabs.append(b);
      this.tabButtons.set(t.id, b);
      const panel = document.createElement('div');
      panel.className = 'panel';
      panel.setAttribute('role', 'tabpanel');
      this.panels.set(t.id, panel);
    }
    card.append(head, tabs, ...this.panels.values());
    this.root.append(card);
    parent.append(this.root);
    this.screen = {
      root: this.root,
      back: () => this.close(),
      initial: () => this.tabButtons.get(this.tab) ?? null,
      tab: (dir) => {
        const i = TABS.findIndex((t) => t.id === this.tab);
        this.show(TABS[(i + dir + TABS.length) % TABS.length].id);
        this.ctx.nav.focus(this.tabButtons.get(this.tab) ?? null);
      },
    };
    // Key names as printed on this keyboard, where the browser says (an AZERTY Q reads "A").
    const kb = (navigator as unknown as { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } }).keyboard;
    kb?.getLayoutMap?.().then((map) => {
      this.layout = map;
      if (!this.root.hidden) this.renderControls();
    }).catch(() => {});
    ctx.save.onChange(() => {
      if (!this.root.hidden && !this.listening) this.renderSound(false);
    });
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  get keyLayout(): ReadonlyMap<string, string> | null {
    return this.layout;
  }

  openOn(tab: Tab = this.tab): void {
    this.root.hidden = false;
    this.renderSound(true);
    this.renderGraphics();
    this.renderControls();
    this.show(tab);
    this.ctx.nav.open(this.screen);
  }

  close(): void {
    this.stopListening();
    this.root.hidden = true;
    this.ctx.nav.close(this.screen);
    this.onClose();
  }

  private show(tab: Tab): void {
    this.stopListening();
    this.tab = tab;
    for (const [id, b] of this.tabButtons) b.setAttribute('aria-selected', String(id === tab));
    for (const [id, p] of this.panels) p.hidden = id !== tab;
    this.ctx.nav.refresh();
  }

  // ---- Sound -------------------------------------------------------------------------------------------------------

  private renderSound(full: boolean): void {
    const panel = this.panels.get('sound')!;
    const s = this.ctx.save.data.settings;
    if (!full && panel.childElementCount > 0) {
      // Only the values: rebuilding would take the focus from the slider being dragged.
      const toggle = panel.querySelector<HTMLButtonElement>('.toggle');
      toggle?.setAttribute('aria-checked', String(!s.muted));
      for (const v of VOLUMES) {
        const slider = panel.querySelector<HTMLInputElement>(`input[data-volume="${v.key}"]`);
        if (slider && document.activeElement !== slider) setSlider(slider, s.volume[v.key]);
      }
      return;
    }
    panel.replaceChildren();
    panel.append(this.toggleRow('Sound', 'M turns it on and off', !s.muted, (on) => this.ctx.save.update((d) => {
      d.settings.muted = !on;
    })));
    for (const v of VOLUMES) {
      const row = settingRow(v.name, v.note);
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'slider';
      slider.min = '0';
      slider.max = '100';
      slider.step = '5';
      slider.dataset.volume = v.key;
      slider.setAttribute('aria-label', v.name);
      const value = document.createElement('span');
      value.className = 'set-value';
      setSlider(slider, s.volume[v.key], value);
      const apply = () => {
        setSlider(slider, Number(slider.value) / 100, value);
        this.ctx.save.update((d) => {
          d.settings.volume[v.key] = Number(slider.value) / 100;
          if (v.key === 'master' && d.settings.volume.master > 0) d.settings.muted = false;
        });
      };
      slider.addEventListener('input', apply);
      this.ctx.nav.adjustable(slider, (dir) => {
        slider.value = String(Math.max(0, Math.min(100, Number(slider.value) + dir * 5)));
        apply();
      });
      row.append(slider, value);
      panel.append(row);
    }
  }

  // ---- Graphics ----------------------------------------------------------------------------------------------------

  private renderGraphics(): void {
    const panel = this.panels.get('graphics')!;
    const { save, tiers } = this.ctx;
    const s = save.data.settings;
    panel.replaceChildren();
    const row = settingRow('Quality', `Auto picks ${tiers.auto} here · running ${tiers.active} now`);
    const choices = document.createElement('div');
    choices.className = 'choices';
    choices.setAttribute('role', 'radiogroup');
    choices.setAttribute('aria-label', 'Quality');
    for (const q of QUALITY_SETTINGS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'choice';
      b.textContent = QUALITY_NAMES[q];
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(s.quality === q));
      b.dataset.sound = 'toggle';
      b.addEventListener('click', () => {
        save.update((d) => {
          d.settings.quality = q;
        });
        this.renderGraphics();
        this.ctx.nav.focus(panel.querySelector<HTMLElement>(`.choice:nth-child(${QUALITY_SETTINGS.indexOf(q) + 1})`));
      });
      choices.append(b);
    }
    row.append(choices);
    panel.append(row);
    if (s.quality !== this.startQuality) {
      const reload = settingRow('Applies when the game reloads', tiers.url ? `?quality=${tiers.url} in the address wins over this` : '');
      reload.append(textButton('btn small', ICONS.again, 'Reload now', () => location.reload()));
      panel.append(reload);
    } else if (tiers.url) {
      const p = document.createElement('p');
      p.className = 'set-note';
      p.textContent = `?quality=${tiers.url} in the address wins over this setting.`;
      panel.append(p);
    }
    const still = reducedMotion();
    panel.append(this.toggleRow('Screen shake and hit-stop', still ? 'Off while this device asks for reduced motion'
      : 'The camera jolts, and the picture holds a moment, on a big knock', s.shake, (on) => save.update((d) => {
      d.settings.shake = on;
    })));
    panel.append(this.toggleRow('Control hints', 'What the keys or buttons do, under the river strip', s.hints, (on) => save.update((d) => {
      d.settings.hints = on;
    })));
    if (this.ctx.installHelp) {
      const p = document.createElement('p');
      p.className = 'set-note';
      p.textContent = this.ctx.installHelp;
      panel.append(p);
    }
  }

  // ---- Controls ----------------------------------------------------------------------------------------------------

  private renderControls(): void {
    const panel = this.panels.get('controls')!;
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.bind;
    const s = this.ctx.save.data.settings;
    panel.replaceChildren();
    panel.append(this.tillerRow(s.tiller));
    panel.append(this.toggleRow('Vibration', 'A gamepad rumbles, and a phone buzzes, on big knocks and catches', s.vibration,
      (on) => this.ctx.save.update((d) => {
        d.settings.vibration = on;
      })));
    panel.append(subhead(ICONS.keyboard, 'Keyboard'));
    for (const a of ACTIONS) {
      const row = settingRow(ACTION_NAMES[a], '');
      for (const slot of [0, 1] as const) {
        const code = s.keys[a][slot];
        const b = this.bindButton(`key:${a}:${slot}`, code ? keyLabel(code, this.layout) : 'none', !code);
        b.addEventListener('click', () => this.listenKey(b, a, slot));
        row.append(b);
      }
      panel.append(row);
    }
    panel.append(subhead(ICONS.gamepad, 'Gamepad'));
    for (const a of PAD_ACTIONS) {
      const row = settingRow(ACTION_NAMES[a], '');
      const b = this.bindButton(`pad:${a}`, '', false);
      b.innerHTML = padGlyph(s.pad[a]);
      b.addEventListener('click', () => this.listenPad(b, a));
      row.append(b);
      panel.append(row);
    }
    this.note = document.createElement('p');
    this.note.className = 'set-note';
    this.note.textContent = 'Always: Esc or Start pauses and goes back, Enter or A picks, B goes back, the d-pad and stick move.';
    const actions = document.createElement('div');
    actions.className = 'set-actions';
    actions.append(textButton('btn small', ICONS.again, 'Reset controls', () => {
      this.ctx.save.update((d) => {
        d.settings.keys = copyKeys(DEFAULT_KEYS);
        d.settings.pad = { ...DEFAULT_PAD };
      });
      this.renderControls();
      this.ctx.nav.focus(panel.querySelector<HTMLElement>('.set-actions .btn'));
    }));
    panel.append(this.note, actions);
    if (focused) this.ctx.nav.focus(panel.querySelector<HTMLElement>(`[data-bind="${focused}"]`));
    else this.ctx.nav.refresh();
  }

  /** How the stick works the tiller (src/game/steer.ts): a choice of two, its note saying what the chosen one does. */
  private tillerRow(mode: TillerMode): HTMLDivElement {
    const row = settingRow('Tiller', TILLER_NAMES[mode].note);
    const choices = document.createElement('div');
    choices.className = 'choices';
    choices.setAttribute('role', 'radiogroup');
    choices.setAttribute('aria-label', 'Tiller');
    for (const m of TILLER_MODES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'choice';
      b.textContent = TILLER_NAMES[m].name;
      b.dataset.tiller = m;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(mode === m));
      b.dataset.sound = 'toggle';
      b.addEventListener('click', () => {
        this.ctx.save.update((d) => {
          d.settings.tiller = m;
        });
        this.renderControls();
        this.ctx.nav.focus(this.panels.get('controls')!.querySelector<HTMLElement>(`.choice[data-tiller="${m}"]`));
      });
      choices.append(b);
    }
    row.append(choices);
    return row;
  }

  private bindButton(id: string, text: string, empty: boolean): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `bind${empty ? ' empty' : ''}`;
    b.dataset.bind = id;
    b.textContent = text;
    return b;
  }

  private say(text: string): void {
    if (this.note) this.note.textContent = text;
  }

  private listenKey(b: HTMLButtonElement, action: Action, slot: 0 | 1): void {
    if (this.listening === b) {
      this.stopListening();
      this.renderControls();
      return;
    }
    this.startListening(b, 'Press a key');
    this.ctx.input.capture = (code) => {
      this.stopListening();
      const keys = this.ctx.save.data.settings.keys;
      if (code === 'Escape') {
        // Cancelled.
      } else if (code === 'Backspace' || code === 'Delete') {
        const other = keys[action][slot === 0 ? 1 : 0];
        if (other) {
          this.ctx.save.update((d) => {
            d.settings.keys[action][slot] = '';
          });
        }
      } else if (RESERVED_KEYS.has(code)) {
        this.renderControls();
        this.say(`${keyLabel(code, this.layout)} is kept for the menus. Pick another key.`);
        return;
      } else {
        this.ctx.save.update((d) => {
          d.settings.keys = bindKey(d.settings.keys, action, slot, code);
        });
      }
      this.renderControls();
    };
    // A gamepad cannot press a key: any button gives up.
    this.ctx.nav.capturePad = () => {
      this.stopListening();
      this.renderControls();
    };
  }

  private listenPad(b: HTMLButtonElement, action: PadAction): void {
    if (this.listening === b) {
      this.stopListening();
      this.renderControls();
      return;
    }
    this.startListening(b, 'Press a button');
    this.ctx.nav.capturePad = (button) => {
      this.stopListening();
      if (button >= 0 && !PAD_BINDABLE.includes(button)) {
        this.renderControls();
        this.say(`${padLabel(button)} stays as it is (the d-pad moves, Start pauses). Pick another button.`);
        return;
      }
      if (button >= 0) {
        this.ctx.save.update((d) => {
          d.settings.pad = bindPad(d.settings.pad, action, button);
        });
      }
      this.renderControls();
    };
    // Any key gives up.
    this.ctx.input.capture = () => {
      this.stopListening();
      this.renderControls();
    };
  }

  private startListening(b: HTMLButtonElement, text: string): void {
    this.stopListening();
    this.listening = b;
    b.classList.add('listening');
    b.textContent = `${text}…`;
    this.ctx.nav.capturing = true;
  }

  private stopListening(): void {
    if (!this.listening) return;
    this.listening.classList.remove('listening');
    this.listening = null;
    this.ctx.input.capture = null;
    this.ctx.nav.capturePad = null;
    this.ctx.nav.capturing = false;
  }

  private toggleRow(name: string, note: string, on: boolean, set: (on: boolean) => void): HTMLDivElement {
    const row = settingRow(name, note);
    const t = document.createElement('button');
    t.type = 'button';
    t.className = 'toggle';
    t.setAttribute('role', 'switch');
    t.setAttribute('aria-checked', String(on));
    t.setAttribute('aria-label', name);
    t.dataset.sound = 'toggle';
    t.addEventListener('click', () => {
      const next = t.getAttribute('aria-checked') !== 'true';
      t.setAttribute('aria-checked', String(next));
      set(next);
    });
    this.ctx.nav.adjustable(t, (dir) => {
      const want = dir > 0;
      if ((t.getAttribute('aria-checked') === 'true') !== want) t.click();
    });
    row.append(t);
    return row;
  }
}

/** The system asks for reduced motion: the shake and the hit-stop stay off whatever the setting says. */
export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function settingRow(name: string, note: string): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'set-row';
  const label = document.createElement('div');
  label.className = 'set-label';
  label.textContent = name;
  if (note) {
    const small = document.createElement('small');
    small.textContent = note;
    label.append(small);
  }
  row.append(label);
  return row;
}

function subhead(icon: string, text: string): HTMLDivElement {
  const h = document.createElement('div');
  h.className = 'subhead';
  h.innerHTML = `${icon}<span>${text}</span>`;
  return h;
}

function setSlider(slider: HTMLInputElement, value: number, label?: HTMLElement): void {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  slider.value = String(pct);
  slider.style.setProperty('--fill', `${pct}%`);
  const out = label ?? slider.parentElement?.querySelector<HTMLElement>('.set-value');
  if (out) out.textContent = String(pct);
}

/** A gamepad button as a coloured face button or a dark pill. */
export function padGlyph(button: number): string {
  const name = PAD_NAMES[button] ?? `#${button}`;
  const face = button <= 3 ? ` pad-${name.toLowerCase()}` : '';
  return `<span class="pad${face}">${name}</span>`;
}

/**
 * The key or button an action is on, as a keycap for the HUD's hints, for the device the player used last: a key on
 * the keyboard (and with the mouse), a button on the gamepad (none for moving: the stick), nothing on touch (the
 * buttons on screen carry their names).
 */
export function keycap(
  device: InputDevice, action: Action, keys: KeyBindings, pad: PadBindings, layout: ReadonlyMap<string, string> | null,
): string {
  if (device === 'touch') return '';
  if (device === 'gamepad') return PAD_ACTIONS.includes(action as PadAction) ? ` ${padGlyph(pad[action as PadAction])}` : '';
  const code = keys[action][0] || keys[action][1];
  return code ? ` <span class="key">${escapeHtml(keyLabel(code, layout))}</span>` : '';
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
