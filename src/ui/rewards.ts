// A delivery's reward, made to be felt (docs/LOOK.md §6): coins pop out of the basket (or off the dock where the
// package landed) and fly to the ledger's coin count, which counts each in as it lands with the coin's ring; and the
// ledger's stamp thumps down with the run's stamps so far. They read the sim's events after each tick and run on game
// time (Game.shownTime), so the hit-stop and a pause hold them too, and a tool stepping the run draws the same
// picture every time. Where the player asks for less motion, the coins simply count up and the stamp just changes.
import type { Camera } from 'three';
import { Vector3 } from 'three';
import { DT } from '../sim/core/time.ts';
import { DELIVERY } from '../sim/rules/post.ts';
import type { Sim, Snapshot } from '../sim/sim.ts';
import { COIN } from './art.ts';

/**
 * The coins: one for every `per` coins paid, from `least` to `most`; each pops `pop` s up and out (px), then flies
 * `fly` s to the ledger, `gap` s after the one before. The stamp thumps `stamp` s after the delivery, as the first
 * coin lands.
 */
export const REWARDS = {
  per: 4, least: 3, most: 8,
  pop: 0.3, popUp: 70, popOut: 46, fly: 0.5, gap: 0.07,
  stamp: 0.32,
} as const;

/** What a reward sounds: a coin landing in the ledger (the first rings fully, the rest tink up the scale), a stamp. */
export type RewardSound = { kind: 'coin'; first: boolean; k: number; basket: boolean } | { kind: 'stamp' };

interface Coin {
  /** Game seconds it starts and lands; the coins it brings. */
  from: number;
  to: number;
  coins: number;
  /** Where it comes from in the world, and its pop's way out on the screen (px). */
  x: number;
  y: number;
  z: number;
  outX: number;
  outY: number;
  k: number;
  first: boolean;
  basket: boolean;
  el: HTMLElement | null;
}

const point = new Vector3();

export class Rewards {
  onSound: (sound: RewardSound) => void = () => {};
  /** The player asks for less motion: no flights or thumps. */
  still = false;
  private readonly layer: HTMLDivElement;
  private readonly pool: HTMLElement[] = [];
  private readonly coins: Coin[] = [];
  /** Stamp totals and the game second each lands on the ledger. */
  private readonly stampsDue: { at: number; total: number }[] = [];
  private seen = 0;
  private sim: Sim | null = null;
  private stampsNow = 0;
  /** The stamps the ledger shows, and the coins still flying to it. */
  stamps = 0;
  away = 0;

  constructor(parent: HTMLElement) {
    this.layer = document.createElement('div');
    this.layer.className = 'coin-layer';
    this.layer.setAttribute('aria-hidden', 'true');
    parent.append(this.layer);
  }

  /** A new run. */
  reset(sim: Sim | null): void {
    for (const c of this.coins) this.free(c);
    this.coins.length = 0;
    this.stampsDue.length = 0;
    this.sim = sim;
    this.seen = sim ? sim.events.all.length : 0;
    this.stampsNow = this.stamps = sim ? sim.summary().stamps.total : 0;
    this.away = 0;
  }

  /** After each tick: the deliveries it made, and the stamps they, the stretches passed and otters' fares earned. */
  tick(sim: Sim, prev: Snapshot, next: Snapshot): void {
    if (sim !== this.sim) this.reset(sim);
    const log = sim.events.all;
    let stamped = false;
    for (let i = this.seen; i < log.length; i++) {
      const e = log[i];
      // A stretch passed, or an otter's fare paid at a landing (sim/encounters), adds a stamp with no delivery.
      if (e.type === 'phase' || (e.type === 'otter' && e.what === 'paid')) stamped = true;
      if (e.type !== 'delivered') continue;
      stamped = true;
      const at = e.tick * DT;
      const paid = e.paid as number;
      const basket = e.how === 'basket';
      const from = this.whence(sim, prev, next, e.id as number, e.dock as number, basket);
      if (paid > 0 && from) {
        const n = Math.max(REWARDS.least, Math.min(REWARDS.most, Math.round(paid / REWARDS.per)));
        for (let k = 0; k < n; k++) {
          // The pay split as evenly as whole coins go.
          const coins = Math.floor((paid * (k + 1)) / n) - Math.floor((paid * k) / n);
          const a = (k / n) * Math.PI * 2 + 0.6;
          const start = at + k * REWARDS.gap;
          this.coins.push({
            from: start, to: start + REWARDS.pop + REWARDS.fly, coins, x: from.x, y: from.y, z: from.z,
            outX: Math.cos(a) * REWARDS.popOut * (0.6 + 0.4 * ((k * 7) % 5) / 4), outY: -REWARDS.popUp * (0.8 + 0.4 * ((k * 3) % 4) / 3),
            k, first: k === 0, basket, el: null,
          });
          this.away += coins;
        }
      }
    }
    this.seen = log.length;
    if (stamped) {
      const total = sim.summary().stamps.total;
      if (total > this.stampsNow) {
        this.stampsNow = total;
        this.stampsDue.push({ at: next.tick * DT + REWARDS.stamp, total });
      }
    }
  }

  /** Each frame, at game second `time`: the coins where they are now, and what has landed. */
  frame(sim: Sim, time: number, camera: Camera, view: HTMLElement, target: { coins: HTMLElement; stamp: HTMLElement }): void {
    if (sim !== this.sim) this.reset(sim);
    let soundsLeft = 1;
    while (this.stampsDue.length && this.stampsDue[0].at <= time) {
      const due = this.stampsDue.shift()!;
      this.stamps = due.total;
      if (!this.still) replay(target.stamp, 'thump');
      if (soundsLeft-- > 0) this.onSound({ kind: 'stamp' });
    }
    if (!this.coins.length) return;
    const box = view.getBoundingClientRect();
    const goal = target.coins.getBoundingClientRect();
    const layer = this.layer.getBoundingClientRect();
    const gx = goal.left + Math.min(goal.width, 20) / 2 + 8 - layer.left, gy = goal.top + goal.height / 2 - layer.top;
    let landed = 0;
    for (let i = 0; i < this.coins.length; i++) {
      const c = this.coins[i];
      if (time >= c.to || this.still) {
        this.away -= c.coins;
        landed++;
        if (soundsLeft-- > 0) this.onSound({ kind: 'coin', first: c.first, k: c.k, basket: c.basket });
        this.free(c);
        this.coins.splice(i--, 1);
        continue;
      }
      if (time < c.from) {
        if (c.el) c.el.style.visibility = 'hidden';
        continue;
      }
      // Where its basket is on the screen now (the camera moves); below the screen's middle if behind the camera.
      point.set(c.x, c.y, c.z).project(camera);
      const behind = point.z > 1;
      const sx = (behind ? 0.5 : (point.x + 1) / 2) * box.width + box.left - layer.left;
      const sy = (behind ? 0.8 : (1 - point.y) / 2) * box.height + box.top - layer.top;
      const t = time - c.from;
      let x: number, y: number, scale: number;
      if (t < REWARDS.pop) {
        // Out and up, slowing at the top.
        const u = t / REWARDS.pop, e = 1 - (1 - u) * (1 - u);
        x = sx + c.outX * e;
        y = sy + c.outY * e;
        scale = 0.5 + 0.6 * e;
      } else {
        // Then to the ledger on a curve, quickening.
        const u = Math.min(1, (t - REWARDS.pop) / REWARDS.fly), e = u * u * (3 - 2 * u);
        const ax = sx + c.outX, ay = sy + c.outY;
        const lift = Math.sin(Math.PI * e) * 40;
        x = ax + (gx - ax) * e;
        y = ay + (gy - ay) * e - lift;
        scale = 1.1 - 0.45 * e;
      }
      const el = c.el ?? (c.el = this.take());
      el.style.visibility = 'visible';
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    }
    if (landed && !this.still) replay(target.coins, 'bump');
  }

  /** Where a delivery's coins come from: the basket's rim, or where the package was on the dock. */
  private whence(sim: Sim, prev: Snapshot, next: Snapshot, contract: number, dock: number, basket: boolean): { x: number; y: number; z: number } | null {
    const d = sim.river.docks[dock];
    if (!d) return null;
    if (basket) return { x: d.basketX, y: d.deckY + DELIVERY.height, z: d.basketZ };
    const pkg = next.post.contracts.find((c) => c.id === contract)?.pkg;
    const p = prev.cargo.find((c) => c.id === pkg);
    return p ? { x: p.p[0], y: p.p[1], z: p.p[2] } : { x: d.x, y: d.deckY, z: d.z };
  }

  private take(): HTMLElement {
    const el = this.pool.pop() ?? this.make();
    el.hidden = false;
    return el;
  }

  private make(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'coin-fly';
    el.innerHTML = COIN;
    this.layer.append(el);
    return el;
  }

  private free(c: Coin): void {
    if (!c.el) return;
    c.el.hidden = true;
    this.pool.push(c.el);
    c.el = null;
  }
}

/** Plays a CSS animation class on `el` from its start, even if it is still playing. */
function replay(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}
