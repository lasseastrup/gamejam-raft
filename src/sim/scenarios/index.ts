// Named starting situations. Tests, bots, playtests, `rp reset --scenario`, `?scenario=` and the dev pages all start
// from these, so "the raft just before the narrows" means the same thing everywhere. The layouts show what the
// pieces do on the water: logs float low and steady, barrels lift a light raft high, and a plank deck only weighs.
// Most start at the top of the run's own river, generated from its seed; the few set at a place of a hand-made river
// (the sample river's first bend and narrows, the rock river's boulder) run on that river whatever the seed.
import type { Ballast } from '../raft/raft.ts';
import type { PieceName } from '../rules/pieces.ts';
import { STARTER } from '../rules/raft.ts';

export interface ScenarioStart {
  /** Where the raft starts: along (s) and across (d) the river, and how far it is turned from the river's heading. */
  raft: { s: number; d: number; yawOffset: number };
  /** Rows of pieces, bow first: L log, B barrel, D plank deck, . nothing (src/sim/rules/pieces.ts). */
  layout: readonly string[];
  /** Dead weight on the deck. */
  ballast?: readonly Ballast[];
  /** Where the bear stands, in the raft's frame (x right, z toward the stern); the tiller's grip by default. */
  rider?: { x: number; z: number };
  /** The raft's speed as a fraction of the water's at the start. */
  carried: number;
}

/** A piece of driftwood a scenario lays in the river: along (s) and across (d) it, which way it lies, its HP share. */
export interface ScenarioDriftwood {
  s: number;
  d: number;
  yaw: number;
  piece: PieceName;
  hp?: number;
}

export interface Scenario {
  name: string;
  description: string;
  /** A hand-made river (river/sample.ts) to run on; by default the run's river is generated from its seed. */
  river?: 'sample' | 'rock';
  start: ScenarioStart;
  /** Driftwood in place of the river's own. */
  driftwood?: readonly ScenarioDriftwood[];
}

const at = (s: number, d = 0, yawOffset = 0) => ({ s, d, yawOffset });

export const SCENARIOS: Record<string, Scenario> = {
  drift: {
    name: 'drift',
    description: 'The starter log raft at the top of the run\'s river, at rest: the whole run.',
    start: { raft: at(14), layout: STARTER, carried: 0 },
  },
  bend: {
    name: 'bend',
    description: 'Moving with the water into the sample river\'s first bend, near the left bank.',
    river: 'sample',
    start: { raft: at(95, -6, 0.3), layout: STARTER, carried: 0.9 },
  },
  narrows: {
    name: 'narrows',
    description: 'Moving with the water just above the sample river\'s narrows, where it runs fastest.',
    river: 'sample',
    start: { raft: at(270, 4), layout: STARTER, carried: 1 },
  },
  barrels: {
    name: 'barrels',
    description: 'A light plank raft on four corner barrels: it rides high and rolls when the bear walks to a side.',
    start: { raft: at(14), layout: ['BDB', 'DDD', 'DDD', 'BDB'], carried: 0 },
  },
  lopsided: {
    name: 'lopsided',
    description: 'Logs on the left, planks on the right: nothing holds the right side up, so the raft lists to it.',
    start: { raft: at(14), layout: ['LLD', 'LLD', 'LLD', 'LLD'], rider: { x: 0, z: 0 }, carried: 0 },
  },
  planks: {
    name: 'planks',
    description: 'Planks and no floats: the wood alone barely holds the bear, so the deck rides awash.',
    start: { raft: at(14), layout: ['DDD', 'DDD', 'DDD', 'DDD'], carried: 0 },
  },
  big: {
    name: 'big',
    description: 'A 5 × 6 log raft, 30 cells and nearly four tonnes: the same oar turns it far more slowly.',
    start: { raft: at(14), layout: ['LLLLL', 'LLLLL', 'LLLLL', 'LLLLL', 'LLLLL', 'LLLLL'], carried: 0 },
  },
  flotsam: {
    name: 'flotsam',
    description: 'Driftwood in the first glide: a log bundle beside the raft drifts with it, and a barrel 50 m on waits by the bank until the raft draws near.',
    start: { raft: at(14), layout: STARTER, carried: 0 },
    driftwood: [{ s: 14, d: 4.5, yaw: 0.4, piece: 'log', hp: 0.8 }, { s: 64, d: -6, yaw: 1.2, piece: 'barrel' }],
  },
  ram: {
    name: 'ram',
    description: 'Moving with 3.5 m/s water straight at a big boulder: it hits square on, and the current pins it there.',
    river: 'rock',
    start: { raft: at(40), layout: STARTER, carried: 1 },
  },
  sinking: {
    name: 'sinking',
    description: 'The barrel raft with more stones than its floats can hold: it goes under within seconds.',
    start: { raft: at(14), layout: ['BDB', 'DDD', 'DDD', 'BDB'], ballast: [{ x: 0, z: -0.5, kg: 1300 }], carried: 0 },
  },
};

export const DEFAULT_SCENARIO = 'drift';

export function scenario(name: string): Scenario {
  const s = SCENARIOS[name];
  if (!s) throw new Error(`unknown scenario "${name}" (known: ${Object.keys(SCENARIOS).join(', ')})`);
  return s;
}
