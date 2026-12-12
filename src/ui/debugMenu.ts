// The debug menu (docs/PLAYTESTING.md §8), on Shred Planet's tuning-registry pattern: a slider for every number in
// src/sim/rules and the look, a dot on each value that differs from the code, and Copy changes, which gives JSON an
// agent writes back into the code. Values change in place, so whatever reads them each tick or frame sees the change
// at once; what is read only when a run starts (a river, a raft) takes it at the next reset.

export interface TunableGroup {
  /** Where the object lives, for Copy changes: 'src/sim/rules/bear.ts'. */
  file: string;
  /** Its exported name: 'BEAR'. */
  name: string;
  target: object;
  /** Open in the menu at first. */
  open?: boolean;
}

export interface Tunable {
  group: TunableGroup;
  /** 'BEAR.runSpeed', 'PACKAGES.letters.mass'. */
  path: string;
  initial: number | boolean;
  min: number;
  max: number;
  step: number;
  get(): number | boolean;
  set(value: number | boolean): void;
}

type Changes = Record<string, Record<string, number | boolean>>;

function isPlain(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

/** A slider's range and step from a value: up to three times it, in steps of about a hundredth of it. */
function rangeOf(v: number): { min: number; max: number; step: number } {
  if (v === 0) return { min: -1, max: 1, step: 0.01 };
  const a = Math.abs(v);
  const step = Number.isInteger(v) && a >= 2 ? 1 : 10 ** (Math.floor(Math.log10(a)) - 2);
  return v > 0 ? { min: 0, max: a * 3, step } : { min: -a * 3, max: a * 3, step };
}

/** Every number and flag in the groups' objects (lists are structure, not tunables, and are skipped). */
export function collectTunables(groups: readonly TunableGroup[]): Tunable[] {
  const out: Tunable[] = [];
  const walk = (group: TunableGroup, obj: Record<string, unknown>, path: string) => {
    for (const key of Object.keys(obj)) {
      const v = obj[key];
      const p = `${path}.${key}`;
      if (typeof v === 'number' || typeof v === 'boolean') {
        const r = typeof v === 'number' ? rangeOf(v) : { min: 0, max: 1, step: 1 };
        out.push({
          group, path: p, initial: v, ...r,
          get: () => obj[key] as number | boolean,
          set: (value) => {
            obj[key] = value;
          },
        });
      } else if (isPlain(v)) {
        walk(group, v, p);
      }
    }
  };
  for (const g of groups) walk(g, g.target as Record<string, unknown>, g.name);
  return out;
}

/** The exported objects of every module under src/sim/rules, as groups. */
export function rulesGroups(): TunableGroup[] {
  const modules = import.meta.glob('../sim/rules/*.ts', { eager: true }) as Record<string, Record<string, unknown>>;
  const out: TunableGroup[] = [];
  for (const [file, mod] of Object.entries(modules).sort(([a], [b]) => a.localeCompare(b))) {
    if (file.endsWith('.test.ts')) continue;
    for (const [name, value] of Object.entries(mod)) {
      if (isPlain(value)) out.push({ file: `src/sim/rules/${file.split('/').pop()}`, name, target: value });
    }
  }
  return out;
}

export class Registry {
  readonly tunables: Tunable[];

  constructor(groups: readonly TunableGroup[]) {
    this.tunables = collectTunables(groups);
  }

  /** A tunable by path: 'BEAR.runSpeed', or the export's name in any case ('bear.runSpeed'). */
  find(path: string): Tunable | undefined {
    return this.tunables.find((t) => t.path === path) ?? this.tunables.find((t) => t.path.toLowerCase() === path.toLowerCase());
  }

  set(path: string, value: number | boolean): boolean {
    const t = this.find(path);
    if (!t || typeof value !== typeof t.initial || (typeof value === 'number' && !Number.isFinite(value))) return false;
    t.set(value);
    return true;
  }

  /** What differs from the code, by file: what an agent writes back. */
  changes(): Changes {
    const out: Changes = {};
    for (const t of this.tunables) {
      const v = t.get();
      if (v === t.initial) continue;
      (out[t.group.file] ??= {})[t.path] = v;
    }
    return out;
  }

  resetAll(): void {
    for (const t of this.tunables) t.set(t.initial);
  }
}

/** The menu's look, for any page that mounts it: a panel down the right side, shown with toggle(). */
const STYLE = `
.debug-menu { position: fixed; right: 0; top: 0; bottom: 0; width: 330px; overflow-y: auto; z-index: 50;
  background: rgba(12, 29, 32, 0.92); color: #f1ecdf; font: 13px/1.4 system-ui, sans-serif; padding: 10px 12px 40px;
  box-sizing: border-box; transform: translateX(100%); transition: transform 0.15s; }
.debug-menu.open { transform: none; }
.debug-menu button, .debug-menu input[type=text] { font: inherit; color: #f1ecdf; background: #1d3d42; border: 0;
  border-radius: 6px; padding: 4px 10px; }
.debug-menu button { cursor: pointer; color: #f2b544; }
.debug-menu button:hover { background: #26525a; }
.debug-menu .file { font-size: 11px; color: #7f9a95; margin: 16px 0 0; }
.debug-menu h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #b9c9c4; margin: 4px 0 6px;
  cursor: pointer; }
.debug-menu .tools input[type=text] { width: 110px; }
.debug-menu .row { display: grid; grid-template-columns: 10px 1fr 90px 52px; gap: 6px; align-items: center; margin: 2px 0; }
.debug-menu .row label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.debug-menu .row input[type=range] { width: 90px; }
.debug-menu .row input[type=number] { width: 52px; font: inherit; color: #f1ecdf; background: #0c1d20;
  border: 1px solid #36585c; border-radius: 4px; padding: 1px 3px; }
.debug-menu .dot { width: 8px; height: 8px; border-radius: 50%; }
.debug-menu .changed .dot { background: #f2b544; }
.debug-menu .tools { display: flex; gap: 6px; flex-wrap: wrap; position: sticky; top: -10px;
  background: rgba(12, 29, 32, 0.98); padding: 6px 0; }
.debug-menu textarea { width: 100%; height: 120px; font: 11px ui-monospace, Consolas, monospace; background: #0c1d20;
  color: #e7dcc2; border: 1px solid #36585c; }
`;

function addStyle(): void {
  if (document.getElementById('debug-menu-style')) return;
  const style = document.createElement('style');
  style.id = 'debug-menu-style';
  style.textContent = STYLE;
  document.head.appendChild(style);
}

/** What the tunables from src/sim/rules hold that differs from the code, by path: what makes a run tuned. */
export function simChanges(changes: Changes): Record<string, number | boolean> {
  const out: Record<string, number | boolean> = {};
  for (const [file, values] of Object.entries(changes)) if (file.startsWith('src/sim/rules/')) Object.assign(out, values);
  return out;
}

/** The menu: a panel of rows, one per tunable, grouped by file and object. */
export class DebugMenu {
  readonly registry: Registry;
  onChange: (t: Tunable) => void = () => {};
  /** After Reset all: every value is the code's again. */
  onReset: () => void = () => {};
  private readonly root: HTMLElement;
  private readonly rows = new Map<Tunable, { row: HTMLElement; range: HTMLInputElement; box: HTMLInputElement }>();
  private readonly out: HTMLTextAreaElement;

  constructor(root: HTMLElement, groups: readonly TunableGroup[]) {
    this.root = root;
    this.registry = new Registry(groups);
    addStyle();
    root.classList.add('debug-menu');
    root.textContent = '';
    const tools = document.createElement('div');
    tools.className = 'tools';
    const filter = document.createElement('input');
    filter.type = 'text';
    filter.placeholder = 'Filter';
    filter.addEventListener('input', () => this.filter(filter.value));
    const copy = button('Copy changes', () => this.copy());
    const reset = button('Reset all', () => {
      this.registry.resetAll();
      for (const t of this.registry.tunables) this.refresh(t, true);
      this.onReset();
    });
    tools.append(filter, copy, reset);
    root.append(tools);
    this.out = document.createElement('textarea');
    this.out.readOnly = true;
    this.out.style.display = 'none';
    root.append(this.out);
    let lastFile = '';
    let lastGroup: TunableGroup | null = null;
    let body: HTMLElement = root;
    for (const t of this.registry.tunables) {
      if (t.group !== lastGroup) {
        if (t.group.file !== lastFile) {
          const file = document.createElement('div');
          file.className = 'file';
          file.textContent = t.group.file;
          root.append(file);
          lastFile = t.group.file;
        }
        const h = document.createElement('h2');
        h.textContent = t.group.name;
        body = document.createElement('div');
        body.className = 'group';
        if (!t.group.open) body.style.display = 'none';
        const b = body;
        h.addEventListener('click', () => {
          b.style.display = b.style.display === 'none' ? '' : 'none';
        });
        root.append(h, body);
        lastGroup = t.group;
      }
      body.append(this.row(t));
    }
  }

  private row(t: Tunable): HTMLElement {
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.path = t.path;
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.title = 'Changed: click to put back';
    dot.addEventListener('click', () => {
      t.set(t.initial);
      this.refresh(t, true);
      this.onChange(t);
    });
    const label = document.createElement('label');
    label.textContent = t.path.slice(t.group.name.length + 1);
    label.title = `${t.path} (${t.group.file}), code value ${t.initial}`;
    const range = document.createElement('input');
    range.type = typeof t.initial === 'boolean' ? 'checkbox' : 'range';
    const box = document.createElement('input');
    if (typeof t.initial === 'number') {
      range.min = String(t.min);
      range.max = String(t.max);
      range.step = String(t.step);
      box.type = 'number';
      box.step = String(t.step);
      range.addEventListener('input', () => this.input(t, Number(range.value)));
      box.addEventListener('change', () => this.input(t, Number(box.value)));
    } else {
      box.type = 'hidden';
      range.addEventListener('change', () => this.input(t, range.checked));
    }
    row.append(dot, label, range, box);
    this.rows.set(t, { row, range, box });
    this.refresh(t, true);
    return row;
  }

  private input(t: Tunable, v: number | boolean): void {
    if (typeof v === 'number' && !Number.isFinite(v)) return;
    t.set(v);
    this.refresh(t, false);
    this.onChange(t);
  }

  /** Shows a tunable's value and whether it differs from the code. */
  refresh(t: Tunable, all: boolean): void {
    const r = this.rows.get(t);
    if (!r) return;
    const v = t.get();
    if (typeof v === 'boolean') r.range.checked = v;
    else {
      if (all || document.activeElement !== r.range) r.range.value = String(v);
      if (document.activeElement !== r.box) r.box.value = String(+v.toPrecision(6));
    }
    r.row.classList.toggle('changed', v !== t.initial);
  }

  /** Sets a value as a tool would ('BEAR.runSpeed', 5), updating its row. */
  set(path: string, value: number | boolean): boolean {
    if (!this.registry.set(path, value)) return false;
    const t = this.registry.find(path)!;
    this.refresh(t, true);
    this.onChange(t);
    return true;
  }

  changes(): Changes {
    return this.registry.changes();
  }

  private filter(text: string): void {
    const q = text.trim().toLowerCase();
    for (const [t, r] of this.rows) {
      const hit = !q || t.path.toLowerCase().includes(q);
      r.row.style.display = hit ? '' : 'none';
      if (q && hit) (r.row.parentElement as HTMLElement).style.display = '';
    }
  }

  private copy(): void {
    const text = JSON.stringify(this.changes(), null, 2);
    this.out.value = text;
    this.out.style.display = '';
    this.out.select();
    navigator.clipboard?.writeText(text).catch(() => {});
  }

  toggle(open?: boolean): void {
    this.root.classList.toggle('open', open);
  }
}

function button(text: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}
