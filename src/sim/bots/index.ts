// Bots press the same InputFrame a person does, deciding from the Observation alone. Headless runs, browser
// playtests and the balance report all play through them (docs/PLAYTESTING.md §3).
import { cos, sin, wrapAngle } from '../core/dmath.ts';
import { worldToStick } from '../core/frames.ts';
import { Rng } from '../core/rng.ts';
import { BTN, type InputFrame, NEUTRAL } from '../input.ts';
import { emptySample } from '../river/field.ts';
import type { Observation } from '../observe.ts';

export interface Bot {
  readonly name: string;
  next(obs: Observation): InputFrame;
}

/** Does nothing: the baseline. Once the river has hazards (M3a) it should fail on its own, which proves they bite. */
function idle(): Bot {
  return { name: 'idle', next: () => ({ ...NEUTRAL }) };
}

/**
 * Steers as a person would: walks to the tiller and takes it (Use), then keeps the bow pointed down the river ahead,
 * angled back toward the centreline the further off it the raft will be a few seconds from now, and rows: a raft
 * crosses the current only by rowing at an angle, as real rafts ferry, and slowly, so it has to look ahead. It never
 * pushes the raft itself: everything goes through the oar (raft/tiller.ts).
 */
function helmsman(): Bot {
  const ahead = emptySample();
  return {
    name: 'helmsman',
    next(obs) {
      const r = obs.raft, rider = obs.rider;
      if (!rider.steering) {
        if (rider.nearTiller) return { ...NEUTRAL, buttons: BTN.USE };
        return walkTo(obs, obs.tiller.x, obs.tiller.z);
      }
      // Where the raft will be, and how far off the centreline that is as a share of the channel's half width. d is
      // positive to the right and a positive yaw turns left, so heading for the right angles the bow left.
      obs.river.sample(r.x + r.vx * HELM.ahead, r.z + r.vz * HELM.ahead, ahead);
      const off = (r.d + ahead.d) / 2 / Math.max(1, Math.min(r.halfWidth, ahead.halfWidth));
      const cross = Math.max(-HELM.maxCross, Math.min(HELM.maxCross, HELM.cross * off));
      const want = obs.river.heading(r.s + HELM.look + r.speed * HELM.lookPerSpeed) + cross;
      // Right on the stick turns the raft right (its yaw falls), so it steers by -err, easing off as it already turns.
      const err = wrapAngle(want - r.yaw);
      const turn = clamp1(-(HELM.turn * err - HELM.damp * r.yawRate));
      const row = Math.abs(err) < HELM.rowWithin ? Math.min(1, HELM.row + Math.abs(off) * HELM.rowOffLine) : 0;
      return { mx: turn, my: row, buttons: 0, aim: 0 };
    },
  };
}

/**
 * The helmsman's gains: how far ahead it predicts (s), where it looks for the heading (m ahead, plus m per m/s), the angle it takes back toward the centreline (rad
 * per share of the half width off it, and the most), stick per radian of heading error and per rad/s of turning, and
 * how hard it rows (within this heading error; more the further off the line).
 */
const HELM = {
  ahead: 6, look: 6, lookPerSpeed: 2, cross: 1.2, maxCross: 0.8, turn: 2.5, damp: 4, rowWithin: 0.6, row: 0.4, rowOffLine: 1.5,
} as const;

/** Walks the bear toward a spot on the deck (raft frame), with the stick relative to the view as a person's is. */
function walkTo(obs: Observation, x: number, z: number): InputFrame {
  const dx = x - obs.rider.x, dz = z - obs.rider.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < 0.05) return { ...NEUTRAL };
  const c = cos(obs.raft.yaw), s = sin(obs.raft.yaw);
  const k = Math.min(1, d) / d;
  const stick = worldToStick((dx * c + dz * s) * k, (-dx * s + dz * c) * k, obs.viewYaw);
  return { mx: stick.mx, my: stick.my, buttons: 0, aim: 0 };
}

function clamp1(v: number): number {
  return v > 1 ? 1 : v < -1 ? -1 : v;
}

/** Random inputs from its own stream, to find crashes and stuck states. */
function chaos(seed: number): Bot {
  const rng = new Rng(seed, 'bot:chaos');
  let current: InputFrame = { ...NEUTRAL };
  let hold = 0;
  return {
    name: 'chaos',
    next() {
      if (hold-- <= 0) {
        hold = rng.int(5, 60);
        current = { mx: rng.range(-1, 1), my: rng.range(-1, 1), buttons: rng.int(0, 32), aim: rng.next() };
      }
      return current;
    },
  };
}

export const BOTS = ['idle', 'helmsman', 'chaos'] as const;
export type BotName = (typeof BOTS)[number];

export function createBot(name: string, seed: number): Bot {
  switch (name) {
    case 'idle': return idle();
    case 'helmsman': return helmsman();
    case 'chaos': return chaos(seed);
    default: throw new Error(`unknown bot "${name}" (known: ${BOTS.join(', ')})`);
  }
}
