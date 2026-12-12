// Bots press the same InputFrame a person does, deciding from the Observation alone. Headless runs, browser
// playtests and the balance report all play through them (docs/PLAYTESTING.md §3). Every bot starts a run that starts
// in the slipway the same way (bots/office.ts): it builds the pile into the raft and pulls the lever, then plays its
// own way.
import { Rng } from '../core/rng.ts';
import { type InputFrame, NEUTRAL } from '../input.ts';
import type { Observation } from '../observe.ts';
import { courier } from './courier.ts';
import { makeHelm, toTiller } from './helm.ts';
import { postOffice } from './office.ts';

export interface Bot {
  readonly name: string;
  next(obs: Observation): InputFrame;
}

/**
 * Does nothing on the river: the baseline, which should fail on its own, which proves the hazards bite. At the post
 * office it builds and launches like any bot: idle means it never steers, not that it never leaves.
 */
function idle(): Bot {
  const office = postOffice();
  return { name: 'idle', next: (obs) => office.next(obs) ?? { ...NEUTRAL } };
}

/**
 * Steers as a person would: walks to the tiller and takes it (Use), climbing back aboard first if it fell in, then
 * keeps to a clear line down the river (bots/helm.ts). It takes no contracts: it only shows the river can be run.
 */
function helmsman(): Bot {
  const helm = makeHelm();
  const office = postOffice();
  return {
    name: 'helmsman',
    next(obs) {
      const building = office.next(obs);
      if (building) return building;
      if (!obs.bear.steering) return toTiller(obs);
      return helm.steer(obs);
    },
  };
}

/** Random inputs from its own stream, to find crashes and stuck states, once the post office routine launched it. */
function chaos(seed: number): Bot {
  const rng = new Rng(seed, 'bot:chaos');
  const office = postOffice();
  let current: InputFrame = { ...NEUTRAL };
  let hold = 0;
  return {
    name: 'chaos',
    next(obs) {
      const building = office.next(obs);
      if (building) return building;
      if (hold-- <= 0) {
        hold = rng.int(5, 60);
        current = { mx: rng.range(-1, 1), my: rng.range(-1, 1), buttons: rng.int(0, 32), aim: rng.next() };
      }
      return current;
    },
  };
}

export const BOTS = ['idle', 'helmsman', 'courier', 'chaos'] as const;
export type BotName = (typeof BOTS)[number];

export function createBot(name: string, seed: number): Bot {
  switch (name) {
    case 'idle': return idle();
    case 'helmsman': return helmsman();
    case 'courier': return courier();
    case 'chaos': return chaos(seed);
    default: throw new Error(`unknown bot "${name}" (known: ${BOTS.join(', ')})`);
  }
}
