// Bots press the same InputFrame a person does, deciding from the Observation alone. Headless runs, browser
// playtests and the balance report all play through them (docs/PLAYTESTING.md §3).
import { worldToStick } from '../core/frames.ts';
import { Rng } from '../core/rng.ts';
import { BTN, type InputFrame, NEUTRAL } from '../input.ts';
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
 * Keeps the raft on a safe line: takes the helm (Use), then aims at a point ahead on the centreline and pushes toward
 * it. Until the bear works the tiller (M2), holding the helm pushes the raft directly.
 */
function helmsman(): Bot {
  const ahead = { x: 0, y: 0, z: 0, tx: 0, tz: -1 };
  return {
    name: 'helmsman',
    next(obs) {
      if (!obs.rider.steering) return { ...NEUTRAL, buttons: BTN.USE };
      const r = obs.raft;
      const look = 10 + r.speed * 2.5;
      const c = obs.river.centre(r.s + look, ahead);
      let dx = c.x - r.x, dz = c.z - r.z;
      const len = Math.sqrt(dx * dx + dz * dz) || 1;
      dx /= len;
      dz /= len;
      // Push across the current only as much as the raft is off line; never fight the water head-on.
      const off = Math.abs(r.d) / Math.max(1, r.halfWidth);
      const strength = Math.min(1, 0.25 + off * 1.6);
      const stick = worldToStick(dx * strength, dz * strength, obs.viewYaw);
      return { mx: stick.mx, my: Math.max(-0.2, stick.my), buttons: 0, aim: 0 };
    },
  };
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
