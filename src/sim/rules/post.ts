// The run's loop (docs/GAME-DESIGN.md §2, §6, §7 and §10): the clock, contracts and their pay, delivering by throw
// and by mooring, the landings' shop and boons, the stamps a run pays and what they unlock. src/sim/post/ works them.
import type { PackageKind } from './cargo.ts';
import type { BuildPiece } from './pieces.ts';

/**
 * The day. The clock reads `start` (h) at the launch and stands still before it, at the post office; a game hour
 * lasts `hour` s. Dusk falls from `dusk` and it is dark from `dark`, when lanterns will matter; arriving late still
 * counts.
 */
export const CLOCK = { start: 7, hour: 70, dusk: 18.5, dark: 20 } as const;

/** The packages contracts are for in M4, and how often each comes up. */
export const CONTRACT_KINDS: readonly (readonly [PackageKind, number])[] = [['letters', 0.4], ['parcel', 0.4], ['fragile', 0.2]];

/**
 * Contracts. The post office's board offers `office` and the bear takes up to `take` of them; each landing's board
 * offers `landing` more. No more than `most` are carried at once. A recipient's dock further down pays `farther` more
 * per stretch between the board and it, since the package has more river to survive. The packages go aboard when a
 * contract is taken (docs/DECISIONS.md), set on the deck's free cells, under a net where there is room.
 */
export const CONTRACTS = { office: 5, take: 3, landing: 3, most: 5, farther: 0.25 } as const;

/**
 * Delivering (§6). A package that falls into its recipient's basket pays `basket` times its pay, one that lands on
 * the recipient's dock `dock` times; either way times its condition. The basket is caught as a cylinder `radius` m
 * round its middle and `height` m tall from the deck (its rim): a package whose middle comes inside it is in. A
 * package whose bottom comes within `touch` m of the dock's planks, over them, has landed. The run's summary counts
 * a package for a dock passed more than `missed` m behind the raft as missed.
 */
export const DELIVERY = { basket: 1.5, dock: 1, radius: 0.36, height: 0.42, touch: 0.12, missed: 15 } as const;

/**
 * The throw's aim (§3: "an arc snaps onto a dock's basket in range"). A throw whose flat direction is within `snap`
 * degrees of a basket, and whose charged range (THROW in rules/bear.ts, with Strong Arm) comes within `slack` of the
 * basket's distance (as a share of it), is bent onto the basket: same height of arc, the speed and heading it takes.
 * Baskets nearer than `nearest` m are left alone (the bear can drop the package in).
 */
export const AIM = { snap: 20, slack: 0.5, nearest: 1 } as const;

/**
 * Mooring (§6). Use within `reach` m of a dock's post throws a line over it and ties the raft up, when a cell's
 * middle is within `raft` m of the post; Use there again casts off. The reach is a line's throw, not an arm's: a raft
 * drifting by a jetty under nobody's hand gives a bear a moment, not a stop. The line holds the raft where it was
 * tied up as a critically damped spring of `stiffness` rad/s (its natural frequency, for any raft's mass), round the
 * post's axis as well as along the water.
 */
export const MOORING = { reach: 3, raft: 3, stiffness: 1.2, turn: 1.5 } as const;

/** Coins the bear starts a run with (§10). */
export const COINS = { start: 20 } as const;

/**
 * The landing's shop (§10): `slots` things for sale, drawn from the pool by weight (an unlock adds to the pool),
 * each sold once. A piece bought is built into the raft at once where it does most good (docs/DECISIONS.md).
 */
export const SHOP = {
  slots: 4,
  prices: { log: 8, barrel: 12, deck: 6, net: 10, bumper: 10, lantern: 8, anchor: 20, mast: 25, iron: 16 } as Readonly<Record<string, number>>,
  pool: [['log', 3], ['deck', 2], ['net', 2]] as readonly (readonly [BuildPiece, number])[],
} as const;

export type BoonId = 'sticky' | 'strong' | 'tar' | 'beaver' | 'tailwind' | 'honey' | 'double' | 'lucky';

export interface BoonSpec {
  id: BoonId;
  name: string;
  line: string;
  /** Offered only once something it works on is aboard ('sail': a mast on the raft). */
  needs?: 'sail';
  /** Offered only with this unlock. */
  unlock?: string;
}

/** The boons (§7), one of three picked at each landing. The numbers they change are in BOON. */
export const BOONS: readonly BoonSpec[] = [
  { id: 'sticky', name: 'Sticky Paws', line: 'Reach 60 % further for packages and pieces.' },
  { id: 'strong', name: 'Strong Arm', line: 'Throws fly 40 % further.' },
  { id: 'tar', name: 'Tar Pot', line: 'Pieces take 30 % less damage.' },
  { id: 'beaver', name: 'Beaver Pal', line: 'Every cell regains 10 HP each stretch.' },
  { id: 'tailwind', name: 'Tailwind', line: 'The sail pulls 40 % harder.', needs: 'sail' },
  { id: 'honey', name: 'Honey Rush', line: 'The bear runs 15 % faster.' },
  { id: 'double', name: 'Double Lash', line: 'Nets hold three packages.', unlock: 'otter' },
  { id: 'lucky', name: 'Lucky Current', line: 'Half as much driftwood again.', unlock: 'otter' },
];

/** What each boon changes: reach and throw range, damage taken, HP back each stretch, run speed, a net's hold, sail. */
export const BOON = { reach: 1.6, throwRange: 1.4, damage: 0.7, heal: 10, speed: 1.15, netHolds: 3, sail: 1.4 } as const;

/** Boons offered at each landing. */
export const BOON_CHOICES = 3;

/** Stamps a run pays (§7), even a failed one. */
export const STAMPS = { delivery: 1, basket: 1, stretch: 2, harbour: 5 } as const;

/**
 * Postcards (§7). Each recipient tells a story over a few cards (src/ui/stories.ts), sent one at a time: a run that
 * delivers a recipient a package at least `condition` whole earns that recipient's next card, and no more than
 * `perRecipient` a run however many packages they got. Whole, because a card is a thank-you and careful carrying is
 * the game (today every delivery is whole: a broken or ruined package fails its contract). One a run, so a story
 * unfolds over several visits to that cabin rather than on one lucky river, and a run that reaches many cabins hears
 * from many bears. Stamps are paid even for a failed run; so are cards.
 */
export const POSTCARDS = { condition: 1, perRecipient: 1 } as const;

export interface UnlockSpec {
  id: string;
  name: string;
  line: string;
  cost: number;
}

/**
 * What stamps buy at the post office (§7, 10–60 stamps each), passed to a run as SimOptions.unlocks. `purse` adds
 * PURSE coins, `pile` adds PILE to the slipway's starter pile, `board` puts one more contract on every board; the
 * workshops add pieces to the landing shops (SHOP_UNLOCKS).
 */
export const UNLOCKS: readonly UnlockSpec[] = [
  { id: 'purse', name: 'Piggy Bank', line: 'Start every run with 10 more coins.', cost: 10 },
  { id: 'board', name: 'Busy Board', line: 'One more contract on every board.', cost: 15 },
  { id: 'cooper', name: 'Cooper', line: 'Barrels in the landing shops.', cost: 20 },
  { id: 'chandler', name: 'Chandler', line: 'Anchors in the landing shops.', cost: 25 },
  { id: 'pile', name: 'Big Pile', line: 'Two more logs and a barrel on the starter pile.', cost: 30 },
  { id: 'sailmaker', name: 'Sailmaker', line: 'Masts and sails in the landing shops.', cost: 35 },
  { id: 'smithy', name: 'Smithy', line: 'Bumpers and lanterns in the landing shops.', cost: 40 },
  { id: 'ironworks', name: 'Ironworks', line: 'Iron-banded logs in the landing shops.', cost: 50 },
  { id: 'otter', name: 'Otter Lore', line: 'New boons: Double Lash and Lucky Current.', cost: 60 },
];

export const PURSE = 10;
export const PILE: readonly BuildPiece[] = ['log', 'log', 'barrel'];
/** What the workshops (the cooper, the chandler, the sailmaker, the smithy, the ironworks) add to the shop's pool, by weight. */
export const SHOP_UNLOCKS: Readonly<Record<string, readonly (readonly [BuildPiece, number])[]>> = {
  cooper: [['barrel', 2]],
  chandler: [['anchor', 1]],
  sailmaker: [['mast', 1]],
  smithy: [['bumper', 1], ['lantern', 1]],
  ironworks: [['iron', 2]],
};

/** The bears the post is for, by the docks they live at (drawn per river from the seed). */
export const RECIPIENTS: readonly string[] = [
  'Granny Bramble', 'Old Burdock', 'Auntie Clover', 'Mr Fennel', 'the Hazel twins', 'Mrs Heather', 'Captain Juniper',
  'Little Marigold', 'Uncle Nettle', 'Rowan the miller', 'Sorrel and Tansy', 'Widow Thistle', 'Doctor Willow',
  'Alder the smith', 'Birch the ferryman', 'Cousin Sage',
];
