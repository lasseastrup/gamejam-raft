# Game design

**Rapid Post** (working title): a bear runs the post on a wild river. Every gameplay number here lives in
`src/sim/rules/`, which is the truth when the two disagree; this document says what the game is and why. The bear's
moves and numbers are in [BEAR.md](BEAR.md), the look in [LOOK.md](LOOK.md). Protoquatch, Triband's Unity raft game,
was the inspiration ([DECISIONS.md](DECISIONS.md)).

## 1. Pitch

A bear runs the post on a long, wild river. Every morning the post office hands it a pile of logs and a stack of
packages. It lashes together a raft, ties the cargo down and pushes off. Downstream wait the villages, cabins and
fishing camps whose post it carries, and between them the boulders, rapids, narrows and waterfalls that want
everything in the water.

The bear can only be in one place at a time. While it steers, nobody is minding the cargo. While it rescues a
parcel sliding off the stern, nobody is steering. Every run is a new river, with new contracts and new trouble.
What the bear earns buys better pieces and boons for the next morning.

## 2. A run

```
 Post office ──► Stretch 1 ──► Landing ──► Stretch 2 ──► Landing ──► ... ──► Stretch 5 ──► Harbour
 build raft,     river:        moor, shop,                                                  last
 take contracts  docks and     boons, new                                                   deliveries,
 (no clock)      hazards       contracts                                                    run summary
 07:00 ─────────────────────────── daylight runs out about 20:00 ─────────────────────────────►
```

- **Post office (start).** The bear builds its raft in the slipway from the starter pile and picks 3 of 5 offered
  contracts. Then it loads them, pulls the lever and slides into the river. The clock does not run while building
  here. Built (M3b): every run starts here, the bear on the jetty by the pile and a 3-wide, 2-long log raft held in
  the slip (`POST_OFFICE`, `rules/build.ts`). Grab takes a piece off the pile; carried, its ghost shows on the raft,
  green where it may go and red where not; Grab builds it in there. Nothing is built on the jetty's side. The office's
  contract board is open from the start and stays open until it is closed or the lever is pulled, and the page holds
  the bear still while it is open, so a player picks first and then builds; a bot builds first, then picks. Use at
  the lever is the launch (`Sim.launch`): the raft goes, the board closes and the clock starts.
  **The build screen** (M6, 2026-12-14; `src/ui/builder.ts`) spares the walking. It opens when the player closes the
  board, and from the HUD's Build button until the launch: the camera looks down on the raft in its slip, bow up, and
  a tray shows the kinds on the pile with how many of each are left. A piece dragged from the tray shows its ghost in
  the slot under it, green, or red with the reason; let go on green and it is built in, anywhere else and it goes
  back. A tap on a piece in the tray and then on a slot does the same. A built piece comes off again where the raft
  stays whole ([§4](#4-the-raft-health-cargo-bay-and-speed-in-one-grid)): tap it and choose Take off, or drag it
  onto the tray. Done closes the screen. Each build reaches the sim as an input and goes through the same rules as
  the bear's paws, so a raft built on the screen is the raft the bear would have built; the bear stands still while
  the screen is open, and building by hand works as before. The bots build by hand.
- **Stretches** (about 300 m, 1.5 to 2.5 minutes each). There are 5 in a run (M5; the M4 prototype had 3). Each
  is a seeded chain of river segments ([§5](#5-the-river)) with docks to deliver to and driftwood to catch.
- **Landings** sit between stretches, on a calm pool with a trading post. Here the bear:
  - moors;
  - buys pieces and items with coins;
  - picks **one of three boons**;
  - takes new contracts;
  - rebuilds the raft by hand.

  The clock runs, so lingering costs daylight.
- **The harbour** at the river mouth: the last deliveries, then the run summary.
- **Built so far** (`src/sim/river/generate.ts`, numbers in `RIVER`, `STRETCHES` and `DOCKS`): every seed's river
  is a run's. It starts with the post office's pool (36–44 m, slow), then five stretches of 240–500 m (345 on
  average: the fourth is a quarter longer than the first three and the last two fifths), a landing after each of the
  first four and the harbour's bay at the mouth: 1.9–2.3 km in all (2.1 on average, over 300 rivers). Each stretch
  starts with a glide; the first two wind, the first never has a waterfall and has less fast water, the third forks
  most often, and the last two run to rocks, rapids, narrows, falls and fast bends.
  Each stretch has two docks, a landing a trading post's longer jetty, the harbour a pier, and reaching 20 m into
  the harbour's bay ends the run.
- **The loop, built (M4)** (`src/sim/post/`, numbers in `src/sim/rules/post.ts`). The run's phase is where the raft
  is: the post office until the launch (the slipway's lever, or leaving the office pool), then the stretches,
  landings and the harbour. The post office's board offers 5 contracts and the bear takes 3 (and may put one back
  before the launch); each taken contract's package goes on the deck. At a landing, tying up at the trading post
  opens its counter: one boon of three, a shop of 4 (seeded from a pool the unlocks widen), and 3 new contracts, up
  to 5 carried. The clock starts at 07:00 at the launch and stands still before it; a game hour is 70 s; dusk at
  18:30, dark at 20:00, and late arrivals count. A run ends at the harbour: past the pier's end, or tied up there
  with nothing more owed. The page shows the boards as menus and the clock and coins in a corner, and the sky
  follows the clock.
- **The clock.** The run starts at 07:00. One game hour lasts 70 s, so dusk comes about 13 minutes after the launch
  and dark about 15: a run down all five stretches often ends after dark, so the night is lit (LOOK §3). After dark
  the river is harder to read (lanterns help), and arriving late still counts. The light moving from dawn to dusk
  over a run is also one of the game's best looks.

## 3. On the raft: a playful bear

The bear moves like a 3D platform hero, on a deck that drifts, turns and rocks ([BEAR §4](BEAR.md#4-the-controller)):

- it runs with Featherless's snappy ground feel;
- it jumps higher the longer Jump is held;
- it long-jumps from a run;
- it ground-pounds, dives, hangs off edges and swims.

The moves are the fun, and they also do the work: a ground pound hammers a piece into its slot, and a dive catches
a package in mid-air.

| Verb | What it does |
|---|---|
| **Grab** | Pick up a package or piece, place it in a snap slot, put it down, or pull something floating aboard from the raft's edge. **In the air, Grab dives**: catch a package flying past, or belly-flop into the river. With full paws, Grab in the air lets go. |
| **Throw** | Hold to aim (an arc appears and snaps onto a dock's basket in range), release to throw. A heavy package cannot be thrown. |
| **Use** | Take or leave a station: the **tiller**; at the **mast** set or strike the sail, at the **anchor** drop it or haul it up. Also tie up to and cast off from a dock post. |

**The tiller** is a stern sweep oar, not a rudder. A raft drifting at the river's speed has no water flowing past a
rudder, so a rudder could not steer it, but a sculled oar can. The oar does three things:

- swept sideways it pushes the stern and turns the raft;
- sculled it rows ahead;
- or back-rows. Rafters do this to slow down against the current, which buys time before a hazard and is how
  you stop at a dock.

Turning authority falls as the raft grows, and a bigger blade (an upgrade) wins it back.

**Point to steer** (Settings > Controls > Tiller, the default): at the tiller the stick says where to go, as the
screen shows it, and the raft turns that way and rows there. It rows harder the further the stick is pushed and the
nearer the raft faces the way, so it turns first and then rows; it eases its turn as it comes round, so it settles
on the heading instead of swinging past. Pulled down the screen, the stick back-rows with the stern turned toward it
(down and to a side is a back-ferry), unless the raft already faces that way, when it rows straight there. Let go,
the bear holds the oar still in line. **Classic** gives the oar the stick as it is, in the raft's own frame: left and
right turn the raft, up rows ahead, down back-rows. Point to steer is the page's (`src/game/steer.ts`, numbers in
`STEER`, `src/sim/rules/raft.ts`): it turns the player's stick into the classic one before the sim sees it, so the
sim, the bots and the replays are the same in both. It turns the starter raft a quarter turn to within 15° of the
stick in about 2.8 s, within 5° by 3.3 s, swinging past by under 1°; the 5 × 6 raft takes about 4.8 s and swings
past by 2°. A perfectly timed classic turn, full stick and then full back, is no quicker: the assist makes the turn
easy, not faster.

**How the oar works** (`src/sim/raft/tiller.ts`, numbers in `TILLER`, `src/sim/rules/raft.ts`). The oar pivots on a
post on the stern edge, and its blade sits 2.2 m behind the stern, 0.55 m under the deck. The only thing that moves
the raft is the water pushing back on the blade, and it pushes there, behind the stern. So a sideways push swings
the stern and turns the raft about its centre of mass, and a bigger, heavier raft turns more slowly for the same
stroke. The bear sweeps the blade at up to 3 m/s and pushes with at most 2,400 N. The push is the blade's drag at
the speed the blade then moves through the water, so once the stern slides that fast there is nothing left to push.
Held still in line, the blade holds the stern from sliding, like a keel. Its share above the water pushes nothing.
The oar's own stick (classic's, and what point to steer makes) works in the raft's own frame: right turns it
clockwise seen from above, and up rows toward the bow. A
real bear is several times as strong as a rower; this one is tuned for play. Measured on the sample river:

| Raft | Turned in 2 s at full stick | Fastest turn |
|---|---|---|
| Starter, 12 logs (1.6 t) | 54° | 35°/s |
| Corner barrels (0.5 t) | 55° | 30°/s |
| 5 × 6 logs (3.8 t, scenario `big`) | 24° | 20°/s |

Rowing ahead takes the starter raft about 1.1 m/s faster than the water, and back-rowing about 1 m/s slower. Either
way, a raft crosses the current only by rowing at an angle, and slowly, so steering means reading the river ahead.
Use takes the tiller within 1.2 m of its grip, and the bear steps to the grip: 0.47 m forward of the post and 0.45 m
to its right, where its paws meet the oar's handle as it sweeps (M3b).

**Off the tiller the raft drifts.** It goes where the current takes it, slowly spinning in the shear. Every trip
away from the tiller is a bet: that parcel, or the rock coming up?

**Edges and water.**

- **Edges.** Walking slowly into an edge stops the bear, teetering. Pushing on, running or jumping takes it over.
  Off the raft that is into the river (the deck rides low on the water); falling past a higher edge, a dock's
  or a crate stack's, its paws catch it, and Jump climbs up.
- **Swimming.** In the river the bear swims at 2 m/s relative to the water. Bear and raft both drift with the river,
  so swimming back is fair, and Jump within 1 m of the raft or a dock climbs back out.
- **Rescue.** If the bear is more than 40 m from the raft for 15 s, a heron drops it back aboard and keeps one
  random package as its fee. The bear never drowns.

All of this is built (M2, [BEAR §4](BEAR.md#4-the-controller)), and since M3b the rigged bear plays it in the game,
and builds the raft by hand at the post office. Still to come with its feature: the arc snapping onto baskets
(docks).

**The mast and the anchor are stations with a job** (M5, `src/sim/raft/rig.ts`, numbers in `src/sim/rules/rig.ts`).
Use within 1.2 m takes the bear to its spot, as at the tiller: astern of the mast and to its side toward the raft's
middle, facing it; forward of the anchor, facing astern. It does the job as it gets there (sets or strikes the sail,
drops the anchor or hauls it up), works at it for 0.8 s and steps off by itself, so a bear is never stuck at them.
The mast takes 1.5 s to come up or go down; the anchor bites over 2 s and comes up over 3 s. While the bear is at
one, or near it, the HUD says what it is doing (set, struck, down, dragging) and what Use will do.

## 4. The raft: health, cargo bay and speed in one grid

The raft is a grid of 1 m cells. The starter raft is 3 × 4 log cells, and the largest is 6 × 8. **Float pieces**
fill cells, **top pieces** sit on a float piece, and **edge pieces** hang on an outer side.

**The water is physical** (the owner's decision, [DECISIONS](DECISIONS.md)). Every piece is made of real parts
with a real size and weight, and the water lifts each part by the weight of the water it pushes aside, counting
only the part below the surface. So a float holds the raft up because it is light for its size and sits in the
water; a plank deck sits above the waterline on top of the floats and only adds weight. How high a raft rides, how
far it lists, how it carries a load and when it sinks all come from these numbers (`src/sim/rules/pieces.ts`), not
from a lift stat. The bear and the cargo weigh what they weigh, where they stand.

| Piece | Kind | What it is | Mass (kg) | Displaces fully under (kg) | Spare lift (kg) | HP | Notes |
|---|---|---|---|---|---|---|---|
| Log bundle | float | Three 33 cm pine logs, 1 m long (480 kg/m³) | 123 | 257 | 133 | 60 | The basic piece. Floats low and steady. Drifts by as driftwood. |
| Barrel | float | Planks on a sealed 200 l barrel lying under them | 43 | 267 | 224 | 35 | Most lift for its weight: rides high, rolls more. Bouncy against rocks. |
| Plank deck | float | Planks on a light frame, 6 cm deep | 29 | 60 | 31 (only once awash) | 40 | Flat and grippy: cargo slides half as much. Above the water it only weighs. |
| Iron-banded log | float | Three logs bound with three iron bands (39 kg of iron) | 162 | 257 | 95 | 150 | Unlock (Ironworks). The log bundle's float, heavier and far tougher. |
| Tiller | top, stern edge | | 15 | | | 80 | The steering station. One per raft. |
| Cargo net | top | | 5 | | | 30 | Holds up to 2 packages fast: they cannot slide or fall. |
| Bumper (tyre) | edge | A car tyre lashed to the side at the waterline | 10 | | | 60 | Halves rock damage to its cell; the tyre takes the rest and is gone at 0 HP. |
| Mast and sail | top | A 2.6 m pine mast in a hinged tabernacle, a 3 m² square sail on its yard | 30 | | | 50 | Unlock (Sailmaker). A station: Use sets or strikes the sail. Speed with the wind behind you; too tall for a low bridge. |
| Anchor | top | An iron anchor and its line, coiled on the deck | 25 | | | 60 | Unlock (Chandler). A station: Use drops it or hauls it up. Stops the raft dead in up to 4 m/s of current. |
| Lantern | top | A storm lantern on a 1.2 m pole | 5 | | | 20 | From sunset it lights about 15 m of river round the raft: the deck, the bear, the packages, the banks and the water. |

**The mast, the anchor and the iron-banded log, as built** (M5, 2026-12-13; `src/sim/raft/rig.test.ts`, scenarios
`sail`, `mast-bridge`, `mast-struck`, `anchor`, `anchor-rapids`, `iron`):

- **The sail** faces along the raft (its ghost shows it so). Set, its 3 m² of canvas take the wind past them with a
  bellied square sail's drag coefficient (1.4), on the share of it square to that wind. Drifting a minute from rest
  down the lab river, a 7 m/s tailwind takes the starter raft 155 m with the sail set against 151 m without a mast (a
  raft already moves with the air, so the canvas feels only the difference), and a 7 m/s headwind 100 m against 129:
  strike it for a headwind. Struck, the mast lies along the deck on a chock, toward the longer run of deck in its
  column, and shows the wind next to nothing (151 and 127 m). Tailwind (+40 %) is offered once the raft has a mast.
- **The anchor**, dropped, sinks where it goes over and bites over 2 s; its line then pulls the raft back toward it
  as a spring on the raft's mass, damped so it does not bounce, never harder than 30 kN. In the lab's 2.3 m/s glide
  the starter raft lies within 2.6 m of where it was. In water faster than 4 m/s it cannot bite: it drags along the
  bed (1.5 kN) and only slows the raft, which goes 2.7 m/s down the sample river's 5 m/s narrows against 4.8 m/s
  without it, until the water slows to 3.6 m/s and it holds. A raft lying at anchor is never "stuck".
- **The iron-banded log** displaces what the log bundle does and carries its bands' 39 kg on top: the starter raft
  built of them weighs 2,079 kg with the bear against 1,613 kg, and its deck rides 9 cm out of the water against
  13 cm, at 68 % of its displacement against 52 %. It takes 150 HP of knocks against the log's 60, and a worn one
  holds together better: its bands keep its logs from spreading.

What that means on the water, measured in the sim (`npm test`, `src/sim/physics/water.test.ts`; scenarios in
`src/sim/scenarios`):

| Raft | Deck above the water | The bear (120 kg) at a side edge |
|---|---|---|
| Starter, 12 logs (1,598 kg with the bear) | 16 cm | lists about 1° |
| Barrels at the four corners, planks between (522 kg) | 28 cm | lists about 5.6°, the far barrel lifts out |
| Logs on the left, planks on the right | lists 3.5° to the planks with nobody aboard the planks | 4.7° |
| Planks only (466 kg) | 2 cm | that edge goes awash |

How much a raft lists depends on its **waterline**, not its weight: a raft that floats on its whole footprint (logs)
is stiff, and one that floats on a few barrels is lively. That is the building game: floats where the load is,
and enough waterline at the sides to stand on them.

**Rules**

- **Placing.** A float piece snaps into any empty cell beside the raft (four neighbours). A top piece goes on a
  float cell, and a bumper on an outer edge. A ghost shows where it will snap, already turned the right way (the
  tiller to the stern, a bumper outward, a sail into the wind), so building never needs a rotate button.
  Built so far (M3b, in the sim; the bear's hands come with the bear): float pieces in any empty neighbour cell up
  to 6 × 8; a net or a lantern on a float cell, one top piece to a cell and none on the tiller's; one tiller, at a
  stern edge; a bumper on an outer side. The ghost is the slot within 1.5 m in front of where the bear stands and
  looks, nearest a point 0.8 m ahead, green if it may go there and red (with the reason) if not. Building a cell
  astern of the tiller takes the oar back to the new stern, and one where a bumper hangs moves the bumper to the new
  cell's side. A piece keeps the HP it comes with, so driftwood and worn pieces from the pile go in worn. Two cells
  built on the right of a raft at rest:

  | Raft | + two log bundles | + two barrels | + two plank decks |
  |---|---|---|---|
  | Starter logs (1,613 kg with the bear) | right edge 15.9 → 16.3 cm above the water, +246 kg | 24.2 cm, +86 kg, lists 2.6° away | 13.3 cm, +58 kg, lists 0.8° toward them |
  | Planks only (481 kg) | 2.0 → 9.5 cm, +246 kg | 26.9 cm, lists 9.7° (the far side awash) | 2.5 cm: awash planks do lift |
- **Taking off** (the build screen, M6). At the post office, until the launch, a built piece can come off again
  and go back onto the pile with the HP it had, where the raft stays whole: every cell left still joined to the
  tiller's cell, the tiller on a stern edge, and at least 4 cells. A top piece or a bumper comes off as it is; a
  cell only once what is fitted to it is off. The tiller never comes off: when its cell does, the oar moves to the
  cell ahead, which must be there with nothing on its deck. Nothing comes off from under the bear or a package, a
  net holding a package stays, and the pile takes back no more than its 13. Off the screen, the bear only builds.
- **Lift and load.** The hull's displacement minus what is aboard sets how high the raft floats (the physics
  above). With little to spare the deck rides awash and waves wash over it and soak the cargo (M3a). With more aboard
  than everything could hold up fully under, the raft sinks.
- **Weight.** The bear (120 kg) and the cargo tilt the raft toward wherever they stand, and loose cargo slides
  downhill. The bear setting off or stopping shoves the raft the other way, by its share of the weight.
- **Damage.** A knock against rock or a bank costs the cell that took it HP by how fast it hit (§10). A raft pinned
  on rock by the current wears down for as long as it stays there: its lashings work loose, and the cells pressed
  share the wear. A cell at 0 HP breaks free as a **loose piece** (with 60 % of its HP) that floats off with the
  current. Anything no longer connected to the tiller's cell breaks free with it, as one chunk. If the tiller's own
  cell breaks, the raft keeps its biggest part and the bear sets the oar up again at its stern. Loose pieces drift
  through the raft rather than jam against it. Loose pieces and driftwood can be grabbed from the edge (1.5 m reach)
  or after jumping in, then placed again (M3b). A worn cell shows it: its logs spread and skew, its planks lift, and
  a battered one loses a plank or a beam.
- **The run ends** when the raft sinks (its deck's middle 40 cm under), capsizes (past 70° for a second), or has
  fewer than 4 cells left (`wrecked`).

## 5. The river

The generator chains segments from the run's seed. Real rivers keep their **discharge** (Q = width × depth × speed)
along their length, so each run picks one Q and the speed follows: narrows run fast and pools run slow, without a
hand-set speed per segment. On top of that:

- the water is fastest mid-channel;
- the outside of a bend is faster and deeper, and what drifts there ends up on its outside bank;
- eddies form behind boulders and jetties, and docks sit in them;
- the flow parts around boulders as potential flow, so wakes look and act right.

| Segment | Length | Width | Speed | What is in it |
|---|---|---|---|---|
| Glide | 60–120 m | 20–40 m | 1.2–2 m/s | Docks, driftwood, calm water to patch the raft in |
| Bend | 50–100 m | 16–30 m | 2–3 m/s | A fast, deep outside that sets drift onto fallen trees; slow shallows inside |
| Rock garden | 40–80 m | 18–30 m | 2.5–3.5 m/s | Boulders to weave through, pillows, eddies |
| Rapids | 40–90 m | 12–18 m | 4–5.5 m/s | Standing waves that bounce the cargo, fallen trees (strainers) |
| Narrows | 30–60 m | 9–12 m | 4–5 m/s | Rock walls. A big raft barely fits. |
| Waterfall | a 2–5 m drop | | | Airtime, cargo jumps, a plunge pool |
| Fork | 100–250 m | two channels | | Choose fast and risky with better docks, or slow and safe |
| Landing | a pool | 40–60 m | 0.5–1 m/s | Between stretches: moor, shop, boons, contracts |

**Hazards** (the first three by M4, the rest in M5): boulders, strainers, low bridges (they knock off tall stacks
and masts), whirlpools (they spin the raft), beaver dams (they close one channel of a fork), and otters (they steal
packages that are not netted).

**Built so far** (`src/sim/river/generate.ts`, numbers in `src/sim/rules/river.ts`; any seed's river drawn by
`dev/river.html`):

- **The chain.** A run's river is laid out as §2 says: the post office's pool, five stretches with a landing
  between each two, and the harbour. Each stretch starts with a glide and chains glides, bends, rock gardens,
  rapids, narrows, waterfalls and forks; fast water always gives way to calmer water. Each stretch's own weights
  (`STRETCHES.ramp`) shape the run: the first two wind (bends 1.5 and 1.8 times as likely), the first with no
  waterfall and half the narrows, the third forks most often (2.5 times), and the last two run to rocks, rapids,
  narrows, falls and bends (1.3–1.6 times). The first two stretches bend at least twice, the third at least once,
  the fourth twice and the last three times (a stretch still owing bends bends where it would otherwise run out of
  room, and one that reaches its end still owing a bend runs on into it), so none is free of fallen trees. The last
  two are the run's test (§10): they are a quarter and two fifths longer than the first three (`STRETCHES.longer`),
  so their bends come on top of their rocks, rapids and falls, and a bend there runs 1.5 and 1.8 times as fast as
  its kind (`STRETCHES.swift`): fast water carries a raft onto the outside bank and its fallen trees.
- **The flow.** The discharge is 60–100 m³/s, the same for every segment, so each segment's depth follows from its
  width and speed (0.9–4.5 m deep). The river turns through arcs, never tighter than 1.6 widths, and never heads
  more than 66° from where it started, so it cannot loop back over itself.
- **Boulders.** Rock gardens have 24 boulders per 100 m, rapids 8, each 0.6–1.5 m in radius and as little as 1.2 m
  apart, closer than a raft is wide. The water parts round them, idles in their wake and churns white beside them,
  and the raft hits them.
- **A line through every boulder field.** A 7 m way between boulders, enough for the 3 m starter raft, weaves across
  the channel. It crosses no faster than a raft ferrying at 0.3 m/s can follow while the water carries it, so in
  rapids it weaves gently. Off the line a raft can be pinned between two boulders, and the current then wears it
  down until it breaks free or is wrecked.
- **Driftwood.** Pieces lie in the calm water, up to 2 in a glide or landing and 1 in a bend, never in the first
  40 m, 2.5 m off the banks and clear of boulders: about 16 a river, 70 % log bundles, 20 % plank decks and 10 %
  barrels, each with 50–100 % of its HP. A piece waits where it lies, caught in the slack water, until the raft comes
  within 25 m; then it floats free. Carried by the same water from the start, it would keep ahead of the raft for
  good. Bumping into driftwood costs the raft nothing; pinned against a piece that is itself caught on rock, it
  strains as it would on the rock. A lone barrel rolls onto its side: its deck frame is top-heavy. A one-cell piece
  taken out of the water (`Sim.takeAfloat`) builds in with the HP it has.
- **Ferrying.** Measured on the starter raft in a 1.5 m/s glide, held 45° to the current: rowing ahead crosses at
  0.44 m/s, and back-rowing crosses at 0.53 m/s while drifting a quarter as far down the river. In fast water only
  back-ferrying works, as rafters know: where the river speeds up into rapids the raft lags the water, and rowing
  ahead barely crosses at all.
- **Waterfalls.** Over 300 rivers, 45 % drop over one, none in the first stretch: a falls segment follows a glide or a bend, its approach
  speeds up and draws down into the lip, the river drops 2–5 m, and below lies a pool half as wide again and 3.5–
  4.5 m deep, boiling white and slack at the foot of the fall. Nothing scripts going over: the raft tips over the lip
  nose first (about 50° on a 3 m fall), falls and lands, and its deck goes under for a moment. Loose packages slide
  off the tipping deck and fly (the chickens and fish go overboard on the `plunge` scenario), while netted ones
  hold and get wet. Broadside over a big drop, a raft can roll over: of three 5 m falls tried, the idle bot
  capsized on two; the helmsman went over straight and came through all three.
- **Standing waves.** Fast water stands in waves, crests across the channel a wavelength of 2πv²/g apart (13 m at
  4.5 m/s) and up to 0.45 m high in the fastest rapids, flattening toward the banks; the raft pitches over them.
- **Forks.** About one river in four parts round an island 66–125 m long, nearly always in the third stretch (hardly
  ever in the first two, which must bend twice and leave no room for one, or the last two, which bend more). One channel is narrow, fast (3–4.5 m/s)
  and rocky; the other is wide, slow (1.5–2.3 m/s) and open. The fast one saves time and costs knocks. A raft
  drifting square at the island's head hangs on it a moment until the water slides it off one side or the other:
  on the `fork` scenario the idle bot slides into the rocky channel and takes five knocks, while the helmsman, whose
  line keeps clear of rock, takes the slow one.
- **Bends.** Round a bend the water runs faster and deeper on the outside and slower over the shallows inside: once
  the river has turned sharply over the last 1.5 widths, the speed is half as much again at the outside bank and
  half at the inside one, and the bed 30 % deeper and shallower. The surface banks up against the outside (by
  v²/gR, a few centimetres), which holds what floats on the water's curve, and sets toward the outside bank at a
  tenth of the current's speed, fading at the banks: an unsteered raft ends up on the outside bank, where the trees
  fall.
- **Strainers.** Pines fallen from the undercut outside bank of every bend (two in a bend 70 m or longer) and from
  either bank of four rapids in five lie out across the current, 40–60 % of the way across, leaning up to 20°
  downstream, their boughs spread over and into the water and a crown at the tip, and the water churns white round
  them. The water strains through; a raft does not. The current pins it on the trunk, and the wood grips (branches
  snag), so it does not slide off along a leaning trunk: held there, it breaks up under the strain or sticks. A
  tree always leaves 9 m of open water past its crown, keeps 6 m from boulders and 25 m from jetties, and never
  closes a boulder field's line. About 10 a river: three in each of the first two stretches, two in the third, nearly one
  in the fourth and one or two in the last, where the biomes grow few trees and the river bends more to have some. On the `strainer` scenario the idle bot is carried onto the tree
  and wrecked in 74 s; the helmsman holds the inside of the bend and passes it without a knock.
- **Low bridges** (`BRIDGES`). A plank footbridge on timber trestles crosses a glide or a narrows in a quarter of
  first stretches, under half of second ones, two thirds of third ones and four in five of the last two (3 a river), its deck 2.0–2.4 m over the
  highest water under it: over a bear standing on a raft (its head rides about 1.7 m up), under anything taller. Its
  piers stand 7–10 m apart, never closer than 7 m, so a narrows has none and the widest raft finds a gap. They part
  the water as boulders do (they are among the boulders), and a raft hits them as rock. The deck is solid: a bear
  jumping under it meets it as a ceiling, and a bear jumping as the deck comes catches its upstream edge, hangs and
  climbs onto the bridge, from where it can drop back onto the raft as it comes out underneath. A bear standing
  taller than the deck's clearance (on a crate, say) is knocked off backward as the raft carries it under. A bridge
  keeps 20 m from jetties, fallen trees, boulders, waterfalls and forks. A mast stands 2.6 m over the deck, above any
  bridge's clearance: one that is set, or not yet all the way down, meets the deck with its head and breaks there,
  taking its HP; it falls astern into the river and is lost (`mast-bridge`). Struck, it lies along the deck and
  passes under (`mast-struck`), so a bridge ahead is a reason to leave the tiller in time.
- **Whirlpools** (`WHIRLPOOLS`, M5). Where fast water (rapids, a narrows, a rock garden or a waterfall) spills into a
  glide or a bend, the slack water 10–45 m below can turn into a whirlpool: about 1.8 a river, more often further
  down (one in ten first stretches, one in five second and third ones, three in five fourth ones and two in three
  last ones). It sits 35–50 % of the way from
  the middle to a bank, on the inside of a bend. Its core, 2.4–3 m across the eye, turns solid at 1–1.3 times the
  water's own speed (1.4–2.6 m/s); outside it the swirl falls off with distance and fades out at 2.6 cores. Within
  that reach the river's own flow is halved toward the eye, the side facing the river's middle runs downstream (so
  the line down the middle is not thrown back) and the bank side runs back up, with a slight pull inward. The
  surface sinks into a hollow, a third of a metre deep at the eye of a fast one, and floating things slide down
  into it. A raft carried through the eye is swung round (on the `whirlpool` scenario about 200° in 8 s) and comes
  out below; one caught on the bank side turns longer, and a small, slow whirlpool can hold it circling for most of a
  minute. The stuck rule spares a raft inside a whirlpool's reach, and the helmsman keeps a metre off the core. A
  whirlpool keeps 15 m beyond its reach from jetties, fallen trees and bridges, 15 m from waterfalls' boils and
  forks, keeps its reach and 2 m more from boulders, and always leaves a clear line past it.
- **Beaver dams** (`DAMS`, M5). In a fork below the first stretch (four in ten in the second, seven in ten from the
  third on), beavers may have dammed the slow channel 25–45 % of the way along the island. The pond behind the dam
  barely moves (it lets through 8 % of the river) and the rest runs down the fast channel, deeper and as fast as
  before. From 30 m above the parting down to the island's head, the water on the dam's side leans toward the open
  channel, so a raft drifting down the middle goes the river's way, and so does the helmsman (`dam` scenario). The
  dam, a bank of sticks and mud 0.8 m over the water and 2.4 m through at its foot, stops a raft dead: one that
  drifts into the pond comes to rest against it, and with nothing to carry it back up the stuck rule ends the run
  (`dam-pond`). No dock stands on a dammed channel. About one river in five has a dam.
- **Biomes** (`BIOMES` in `src/sim/rules/biomes.ts`, M5). Each stretch runs through one of six, by tier
  (`BIOME_TIERS`), chosen from the run's seed: the pine gorge or the birch meadow for the first stretch, the marsh
  or the misty canyon for the second and third, the glacier valley or the red-rock canyon for the last two. A biome leans the chain toward its own country and makes
  its hazards more or less common. Over 300 rivers:
  - the **pine gorge** is the river as it was before biomes;
  - the **birch meadow** glides and meanders: nine tenths of its length is glide or bend, few rapids or rocks and
    hardly a narrows;
  - the **marsh** winds and braids: bends on 44 % of its length and twice the forks, few rapids or rocks, beaver dams
    half as common again and fewer whirlpools;
  - the **misty canyon** squeezes through narrows (5 % of its length) and over falls (4 %), with rock gardens, and
    whirlpools a third more common;
  - the **glacier valley** is strewn with boulders (rock gardens on 12 % of its length), with few fallen trees (4 a
    km, against the pine gorge's 10) and no dams;
  - the **red-rock canyon** runs through narrows (7 %) and over ledges (4 %), with whirlpools half as common again
    and few trees to fall (2 a km).

  The glacier valley and the red-rock canyon run through the last two stretches, which owe more bends and run them
  fast (the chain, above), so about half the length of either is bend.

  The biome changes at a landing's middle, and the land, the water's colour and the air blend across 50 m round it
  (LOOK §4). The lab's and the scenarios' rivers are all pine gorge.
- **What the dangers do** (300 rivers, the starter raft, the bear's controller aboard): the idle bot fails within
  stretch 2 on 98 % of them (more than nine in ten in bends, the rest in rock gardens and rapids), and the helmsman
  reaches stretch 3 on 89 % and the harbour on 66 %; it fails in bends (86 of its 101 failures), two times in five in
  the last stretch's (§10).
- **Otters** (`THIEVES` in `src/sim/rules/encounters.ts`, M5). A family of thieving otters sits on a log at the
  water's edge of a glide or a bend in about seven runs in ten, and raids a raft that passes with a package lying
  loose aboard: a netted package is safe, and the bear scares the thief off (§7 has the rules and the numbers).
- **Not yet:** an eddy inside each bend (only jetties make eddies so far), and stacks of cargo knocked off by a
  bridge's deck (a package on the deck is held by its grip, not by the deck).

## 6. Packages and deliveries

| Package | Mass | Pay | Rule |
|---|---|---|---|
| Letters | 3 kg | 8 | Ruined after 2 s wet |
| Parcel | 12 kg | 15 | None |
| Fragile (jam jars, a vase) | 8 kg | 30 | Breaks on a hit over 4 m/s, so only a basket throw is safe |
| Heavy (a stove, an anvil) | 50 kg | 35 | Sinks. Two paws, slow walk, cannot be thrown: you must moor and heave it onto the dock |
| Perishable (fish, honey) | 10 kg | 25 | Pay drops by a fifth of it a minute; spoiled at nothing |
| Live (a crate of chickens) | 15 kg | 40 | It wobbles. Knock or drop it and the chickens run loose on the deck; pays by the share caught |
| Express (any of the above) | | × 1.5 | Must arrive before the next landing, or it fails late |

**Deliveries, built (M4)** (`src/sim/post/`; the `dock-throw`, `mooring` and `landing` scenarios). A contract names
a recipient at a dock downstream (a stretch's dock or the harbour's pier), and pays more the farther it goes (up to
25 % over the table's pay). A package that comes to rest in its dock's basket pays × 1.5, on the dock's deck × 1,
both × its condition (a ruined letter or broken jar pays nothing). In the river it is lost: a parcel floats and can
be fished out, letters cannot. Passing a recipient's dock by 15 m fails the contract. An aimed throw within 20° of a
basket and half its range of it bends into it. Use at a dock's post (within 3 m: a rope's throw) ties the raft up:
it holds there for walking a package over or a still throw, and Use again casts off.

**Heavy, perishable, live and express, built (M5)** (`src/sim/cargo/`, the chickens in `cargo/live.ts`, and
`src/sim/post/`; numbers in `CARRY`, `LIVE`, `EXPRESS` and `PERISHABLE`; the `heavy-moor`, `perishable`, `chickens`,
`express-late` and `menagerie` scenarios). A board's contracts are letters and parcels most (24 % each), then fragile
(14 %), perishable and live (13 % each) and heavy (12 %), and a fifth of them go express. Each names what it is: a
stove or an anvil, fish or honey.

- **Heavy** goes in both paws, at 60 % of the bear's pace and with no jumping, and Throw only sets it down. Set down
  facing a dock's deck from a raft tied up alongside (the deck at most 0.6 m above the bear's feet, its edge within
  1.3 m), the bear heaves it up onto the deck: tie up, carry it to the deck's edge by the dock, face the dock and set
  it down. In the river it sinks.
- **Perishable**: from the launch (or from when it is taken, at a landing) what it pays falls by a fifth of its pay a
  minute, and at nothing it has spoiled and the contract fails. It goes only to a dock of the stretch ahead, so it
  can arrive while it is still worth something. The contract keeps what it is worth now (`worth`): the ledger shows
  it beside the metres to its dock, and a landing's board strikes the full pay through once one taken there starts
  to lose worth (the clock runs at a landing).
- **Live**: a crate on the deck shuffles every 2.5 s or so, up to 6 cm and 10°, from the run's own random stream,
  never off the deck or into another package. A jolt over 3 m/s (a drop of half a metre, a hard knock, any throw but
  one into a basket) bursts it, and its four chickens run loose: small birds that hop every 1.4 s or so and shy from
  the deck's edge, though one hop in ten goes any way at all. In the water or 30 m from the raft a chicken is lost.
  Grab within 0.9 m of one puts it back in its crate. The crate pays by the share of the four in it when it arrives,
  and fails (`escaped`) once none is left. A net holds a crate still and shut.
- **Express**: any kind, × 1.5 pay, due before the next landing: still aboard once the raft passes the end of the
  stretch it was offered for, it fails (`late`). Like perishables, express goes only to docks of the stretch ahead.
  The board says so, and the ledger how far it has left ("due in 340 m").

**Built so far** (`src/sim/cargo/`, numbers in `src/sim/rules/cargo.ts`; the `laden`, `knock`, `soaked` and `drop`
scenarios). Every package is a box of real size and mass, so the water decides what floats: the heavy one sinks,
the rest float and drift off with the current. On the deck a package stays where it is put until the raft shoves it
harder than its grip holds: a knock on a rock, a drop, a steep tilt, or the water lifting it off a deck awash. Then it
slides, tumbles and can go over the side, and once it lies still it stays put again where it stopped. A net (the mat
on its cell holds two) keeps its packages fast, but they feel every jolt the raft does: jam jars under a net break
when the raft rams a rock at 4 m/s, while loose ones slide on toward the bow. Letters are ruined after 2 s wet, and
fragile goods break on a jolt over 4 m/s, as from a drop of about 0.8 m. Still to come: carrying, netting and
throwing (M3b), pay and the other conditions (M4), the net's HP, and the plank deck's better grip.

**Docks** (built: `RiverField.docks`, numbers in `DOCKS`, `src/sim/rules/river.ts`). Two per stretch, in its calm
water: on either bank of a glide, the inside of a bend, or the outer bank of a fork's slow channel. A dock is a plank
jetty 3–4 m out from the bank and 2.4 m along it on piles, its deck 0.55 m above the water, with a mooring post at its
tip and a basket on its deck. A landing has a trading post's 5 m jetty and a hut on the bank, the harbour an 8 m pier
and a shed. Ahead of a jetty the water turns out to pass its tip, so it carries a drifting raft round the jetty
rather than pinning it on its face. The raft bumps along a jetty's side, and in its lee the water slows to 15 % of
its speed for four reaches downstream: an eddy to moor in. Recipients, throwing and mooring come with M4.

**Delivering**

- **Throw** while drifting past. A throw into the recipient's basket pays × 1.5, a throw onto the dock × 1, and a
  throw into the river loses the package. A parcel floats and can be fished out; letters cannot.
- **Moor.** Back-row into the dock's eddy, Use at the post to tie up (the raft holds), walk the package over, and
  Use again to cast off. Safe, but it costs daylight.
- Pay is multiplied by the package's condition (100 % minus damage).
- Recipients are bears too: the same model in other fur colours, with hats instead of the helmet. No new rigs.

## 7. Roguelike: different every run, better every run

**Random in each run** (all from the run's seed):

- the river: segment order, bends, forks, hazards, docks;
- the biomes: three of six, one from each tier (§5): the pine gorge or the birch meadow for the first stretch, the
  marsh or the misty canyon for the next two, and the glacier valley or the red-rock canyon for the last two;
- the weather: rain squalls, fog banks, tail- and headwinds, a dusk storm;
- the contracts on offer, the shop's stock and the boons offered;
- events: a stranded otter wanting a lift (it pays), a rival courier bear racing you, a toll bridge, a floating
  treasure crate, a trader bear's raft that swaps pieces mid-river.

**The weather, as built (M5, 2026-12-12).** Planned from the seed when the run starts, stretch by stretch, with
more of everything further down the river; every number is in `src/sim/rules/weather.ts`:

- **Sky.** A stretch is overcast (0.65–1 grey, against a fair 0–0.3) at odds of 15 % on the first stretch, then 35,
  50, 60 and 70 %.
- **Wind** along the river: steady at 2 m/s up to 4.5 m/s on the first stretch (5.5, 6.5, 7 and 7 further down), up
  or down the river at even odds, gusting 25–60 % above that in three swells laid over each other (5–8, 11–17 and
  23–37 s), so it never repeats. Each stretch's sky and wind give way to the next's across the landing between. The
  wind pushes on whatever stands above the water, as the current drags on what is below it: the hull's sides above
  the waterline, packages on the deck, the bear, and floating packages. A raft stacked at one end turns in it.
  Drifting for a minute down the lab river, a 7 m/s headwind costs the starter raft 19 m of 148 (13 %) and a
  tailwind gains it 5 m: a raft already moves with the air in a tailwind, so it feels a headwind far more.
- **Rain squalls**, at odds of 5 % on the first stretch, then 30, 45, 55 and 65 %: over 140–340 m of river, or
  passing over for 45–110 s from 15–120 s after the raft enters the stretch; 0.55–1 hard, coming on over 40 m or
  12 s, with gustier wind (35 % more). Rain soaks the packages no net covers: letters lose their condition over
  2 minutes of hard rain and are ruined; a parcel's cardboard sags to half its condition over 3 minutes and no
  further.
- **Fog banks**, at odds of 8 % on the first stretch, then 30, 40, 50 and 55 %: 80–200 m of river, 0.65–1 thick,
  at least 40 m inside the stretch. They are for the eye only, and thin round the raft so the bear, the deck and
  the water just ahead always read.
- **The dusk storm** starts between 18:21 and 18:51 (dusk is 18:30), builds over 36 game minutes and blows 6.5 m/s
  along the river (up it at 60 % odds), gusting toward 10 m/s, with full rain and a dark sky. Once it is nearly half
  on, lightning strikes every 15 s at first and every 4 s at its height, 250 m to 3.2 km off and nearer as it deepens;
  the thunder comes at the speed of sound. The clock starts at 07:00 at the launch and runs 70 s a game hour, so the
  storm catches only a run still on the river 13 to 14 minutes after its launch: a reason not to dawdle.
- **The forecast**: the sim gives the next stretch's sky, wind, squall and fog, and warns of the storm from 2 game
  hours before it starts (`Snapshot.weather.ahead`). The trading post's counter says it under its head ("Next
  stretch: grey skies · headwind 6 m/s · rain squalls · the dusk storm"), so the boon, the pieces and the contracts
  can be picked for it. On the river the HUD shows the wind beside the speed: an arrow the way it blows on the
  screen, its speed, amber against the raft and green behind it.
- **How often**, on today's three-stretch rivers (200 seeds): 0.8 squalls and 0.8 fog banks a run; 67 % of runs
  meet a squall and 61 % a fog bank; a third of the stretches are overcast and half the winds are headwinds.
- A hand-made river (the lab, the test scenarios) is calm unless a preset says otherwise. The presets (`?weather=`,
  `__game.setWeather`, a shot's `weather`; PLAYTESTING §8) hold one weather for the whole run: `clear`, `overcast`
  (2.5 m/s), `rain` (0.8 hard, 3.5 m/s), `fog` (a bank of 170 m every 380 m from 30 m ahead), `headwind` (or
  `wind`) and `tailwind` (7 m/s), and `storm` (at its height from the start).

**Options for M5**, from the first plan: a fishing rod piece (cast in calm eddies) and fish bears on the banks who pay
for fish, as a reason to leave the tiller in quiet water.

**Boons** (pick 1 of 3 at each landing; 8 in M4, 22 in M5; the numbers are `BOON` in `src/sim/rules/post.ts`, and
an unlock named here must be bought before the boon is offered):

| Boon | Effect | Unlock |
|---|---|---|
| Sticky Paws | Reach +60 % | |
| Strong Arm | Throw range +40 % | |
| Tar Pot | Pieces take 30 % less damage | |
| Beaver Pal | Every cell regains 10 HP each stretch | |
| Tailwind | Sail +40 % (offered once sails exist) | |
| Honey Rush | Bear speed +15 % | |
| Double Lash | Nets hold 3 packages | Otter Lore |
| Lucky Current | 50 % more driftwood and floating crates | Otter Lore |
| Big Basket | Baskets catch 60 % wider | |
| Eagle Eye | A throw bends into a basket from 75 % further off and 75 % wider of it | |
| Feather Touch | Fragile goods break only on a knock 75 % harder (7 m/s) | |
| Wax Seal | Letters stay dry three times as long (6 s wet) | |
| Quick Knots | Tie up at a post from 60 % further off | |
| Steady Oar | The oar pulls 30 % harder | |
| Deep Pockets | Carry one more contract | |
| Strong Back | Carry heavy packages at a normal walk | |
| Ice Box | Perishables spoil half as fast | Cold Larder |
| Hen Whisperer | Chicken crates sit still and never burst | Cold Larder |
| Thrifty | Shop prices down a quarter | Counting House |
| Tip Jar | Every delivery pays 3 coins more | Counting House |
| Express Lane | Express contracts pay × 2 instead of × 1.5 | Franking Machine |
| Postmark | One more stamp for every delivery | Franking Machine |

**Between runs**

- **Stamps.** Each run pays stamps, even a failed one:
  - 1 per delivery;
  - +1 per basket throw;
  - +1 per otter given a lift (M5);
  - +2 per stretch passed;
  - +5 for reaching the harbour.

  The post office spends them on **unlocks**: new pieces in the shop pool, bigger starter piles, new boons, new
  river regions (sets of biomes), and helmet colours and stickers.
- **Postcards.** Each named recipient tells a small story over 3 to 5 postcards, collected across runs. It is a
  reason to visit that cabin again.
- **Records and seeds.** Best distance and best haul are kept. Every run has a seed (`?seed=` replays a river), and
  there is a daily seed.

**Built (M4):** the 8 boons above (Tailwind is offered only to a raft with a mast; Lucky Current adds driftwood, and
now crates too), stamps by the rules above, and 6 unlocks bought with them in the stamp book, which opens
from the title and from the run's postcard: Piggy Bank (10 stamps, 10 more starting coins), Busy Board (15, one more
contract on every board), Cooper (20, barrels in the shops), Big Pile (30, two more logs and a barrel on the starter
pile), Smithy (40, bumpers and lanterns in the shops) and Otter Lore (60, the Double Lash and Lucky Current boons).
M5 adds six (2026-12-13): three that put a new piece in the landing shops, Chandler (25, anchors), Sailmaker (35,
masts and sails) and Ironworks (50, iron-banded logs), and three that bring boons (below), so the stamp book has 12.
The summary on the postcard shows the stamps the run earned, line by line, and the next unlock with how far the stamps go
toward it, then deliveries and pay and the river as a strip with where the run ended; it buys nothing itself. The
save keeps stamps and unlocks.

**Built (M5):** the 14 boons after Lucky Current in the table, each with a test in `src/sim/post/packages.test.ts`,
and three more unlocks that bring six of them: Cold Larder (25 stamps: Ice Box and Hen Whisperer), Counting House
(35: Thrifty and Tip Jar) and Franking Machine (50: Express Lane and Postmark). Postmark's stamps show on the
summary as a line of their own. Thrifty takes a quarter off the shop at once and at every landing after.

**Built (M5): postcards and the day's river.** Each of the 16 recipients tells a story over 3 to 5 cards, 64 in all
(`src/ui/stories.ts`), in their own words and signed: Granny Bramble's jam war with Widow Thistle over the hedge,
Captain Juniper's leaky boat, Old Burdock who has never seen the sea until the ferryman takes him, a little bear
teaching her snail to carry letters. A few stories cross, and each reads on its own in any order of runs. The rule
(`POSTCARDS` in `src/sim/rules/post.ts`, reported by the sim as `RunSummary.postcards`): **a run that brings a recipient
a package whole earns that recipient's next card, one card a recipient a run** however many packages they got, and a
sunk run keeps its cards as it keeps its stamps. Whole, because a card is a thank-you and careful carrying is the game
(a broken or ruined package fails its contract, and a parcel the rain sagged or letters it half soaked pay less and
earn no card). A crate of chickens counts as whole with any of its chickens in it (`POSTCARDS.chickens`: its condition
is the share still in it, and its recipient is glad of the hens that came), and fish or honey a bit off is whole too:
what it loses is pay, not condition. One a run, so a story unfolds over several visits to that cabin rather
than on one lucky river, and a run that reaches many cabins hears from many bears: with a few deliveries a run, a story
is told over the 3 to 5 runs that reach its cabin, and the whole collection over a few dozen runs. The end card shows
each new card (the words, who wrote it and from where, their stamp with a postmark struck over it, which card of how
many) and opens that bear's story in the stamp book, whose Postcards tab lists every bear with the cards they have sent
and the count still to come. **The daily seed**: Today's river on the title (or `?daily`) starts a run on the river made
from the local date, the same for everyone that day, and any run on it counts toward the day's best; the save keeps the
best distance and haul on each of the last 7 days' rivers, and the title's button and the end card show it ("Today's
river: best 1,240 m", "Best today!" when a run beats an earlier one).

**Built (M5): the events** (`src/sim/encounters/`, every number in `src/sim/rules/encounters.ts`; what the page
and the bots see is `Snapshot.encounters` and `Observation.encounters`):

- **Where they go.** A run meets 2–4 set pieces (each count as likely: 3.0 a run over 300 rivers), no kind twice,
  drawn by weight: a stranded otter 3, thieving otters 3, a toll bridge 2, a rival courier 2, a trader's raft 2.
  Each goes in a stretch drawn with later stretches busier (weights 1, 1.25, 1.5, 1.75 and 2), 70 m from the next,
  and only in calm water: a glide or a bend, 12 m inside its ends, 25 m from jetties, fallen trees, bridges and
  whirlpools, 8 m from boulders, and never in the 30 m run-out below rocks, rapids, a narrows or a waterfall. Where
  a river has no room for one, it has one fewer. They draw from their own streams of the seed, so a river is the
  same with them as without (`node tools/rivers.ts` counts the same features). Over 300 rivers of five stretches,
  a run has 0.70 stranded otters, 0.69 otter families, 0.54 toll bridges, 0.45 traders and 0.61 rivals.
- **Treasure crates** come besides the set pieces: each stretch has one adrift with a chance of 35 % (the first) to
  55 % (the last), 3 m off the banks and clear of boulders and driftwood: 2.3 a river. Like driftwood, a crate waits
  where it lies, bobbing, until the raft's middle comes within 6 m (let go sooner, it would drift as fast as the raft
  and never be caught), then floats free; small and low in the water, it feels no wind. Grab takes it from the water
  like any piece in reach; it opens at once and pays 5–15 coins (event `crate`). Lucky Current draws the crates a
  second time and keeps every other one: half as many again.
- **A stranded otter** waits on a rock 0.6 m out from a bank. When a cell of the raft passes within 5 m, it hops
  aboard onto a free cell (no package and no bear within 0.55 m of its middle, and not the tiller's, a mast's or an
  anchor's) and rides there, moving when a package or the bear crowds it. Tied up at the next trading post or the
  harbour, it hops onto the jetty and pays its fare: 6–12 coins, and a stamp on the summary ("otters given a lift").
  If its cell breaks off, or the run ends anywhere but at the harbour, it swims off unpaid.
- **Thieving otters.** A family of three sits on a log at the water's edge. When a raft with a package lying loose
  aboard that an otter can carry (12 kg at most: letters, a parcel, jam jars, fish or honey; never a stove, an anvil
  or a crate of chickens) passes within 20 m, in water slower than 2.5 m/s there and at the raft, one swims out at
  2.4 m/s through the water, climbs aboard, and 0.8 s later takes the nearest such package not under a net and swims
  home with it: its contract fails, why `stolen`. The bear coming within 2.5 m of it, swimming or aboard, scares it
  off. It gives up after 30 s or once 30 m behind the raft, and a family tries once.
- **A toll bridge** is one of the river's low bridges over a glide, kept by a keeper bear in a booth on its bank
  and dressed with a sign and bunting. Passing under costs 4–8 coins, once (event `toll`); a raft with fewer pays
  what it has.
- **A rival courier**, a black bear in a red helmet on a 2 × 3 m raft, races the run from the post office (six
  times in ten) or from a landing: at 0.95–1.1 times the water's speed plus 0.35 m/s of rowing, along a line it
  plans round rock and the banks, waiting 20–35 s at each landing's trading post. It is scripted, not simulated: it
  collides with nothing and nothing with it (it passes through the raft, driftwood and the bear), so a race is won
  by the line, never by ramming. Each leg ends at a landing, the harbour last, and a note on the HUD says who won
  it. Where the rival gets there first, the trading post has a contract fewer on its board; where the raft does,
  it pays a 5-coin bonus as the raft comes by.
- **A trader's raft** is anchored in a glide of the second to fourth stretch, 5 m out from a bank: a fixed block the
  raft bumps against, which lines keep off. Use at its post ties up as at a jetty and opens its board: a fresh piece
  of the same kind for the raft's most battered cell (85 % of its HP or less) for 4 coins, once a run, and one or two
  pieces (logs, barrels, decks, nets, bumpers) at 60 % of a shop's price (Thrifty takes a quarter off them too, as off
  a shop's). It is not a dock: no contracts, no recipients.
- **On the HUD** a short note says what each did, for a few seconds: a crate's coins, a toll, an otter coming
  aboard and paying, a thief on its way and a theft, the race starting and each leg (`src/ui/toasts.ts`).
- **The bots** (`src/sim/bots/courier.ts`): the courier draws its line past a crate within 7 m of it and 40 m ahead,
  and takes it, when no dock needs it within 70 m; passes close by a waiting otter; goes to scare a thief when its
  paws are free; pays tolls (nothing to do); and ties up at a trader when it has a cell to swap and the coins, unless
  it owes fish, honey or an express package (as it does not stop to tidy then). On the way to a crate or a thief it
  hops over packages that wall it in, as it does on its way back to the tiller. It leaves its line or the tiller for a
  crate, an otter or a thief only in calm water: no rock or fallen tree from the raft to 25 m past it, the river
  turning less than 0.3 rad there and slower than 2.2 m/s at the raft (off the tiller for a crate in a bend, it
  drifted onto the bank and broke up). The helmsman and the idle bot ignore all of it.

**Why "one more run":**

- Runs are short: a full run takes 15 to 20 minutes (the courier bot's about 18), and half the courier's failed
  ones end within 15, most of them in the last two stretches, which are the run's test (§5).
- The next unlock is always on screen with its progress bar.
- Every morning brings a new river and new contracts.
- The summary shows where you sank on a strip map of the river, and how close you came.

## 8. Controls

These are the first version's. Moves combine buttons as platform games do: Crouch then Jump while running is the
long jump, Crouch in the air the ground pound, Grab in the air the dive ([BEAR §4](BEAR.md#4-the-controller)).

| Action | Keyboard | Gamepad | Touch |
|---|---|---|---|
| Move (camera-relative) | WASD / arrows | left stick | floating stick: touch anywhere on the left half |
| Jump (hold for height) | Space | A | Jump button |
| Crouch | Shift | LT | Crouch button |
| Grab / place / drop; in the air, dive | E | X | Grab button |
| Throw: hold to aim, release to throw | F | RT | Throw button: hold, drag to adjust, release |
| Use: tiller, dock post, anchor | Q | B | Use button, shown only near a station or post |
| At the tiller: point where to go (classic: turn / row / back-row); let go | WASD / arrows; Q or Space | left stick; B or A | the stick; Use or Jump |
| Pause | Esc | Start | Pause button |
| Sound on and off | M | | Sound button |

Keyboard directions blend over 0.13 s, as Featherless's do, so turning with keys is smooth rather than snapping
between eight directions. At the tiller the stick (or the keys) points where the raft should go, as the screen
shows it ([§3](#3-on-the-raft-a-playful-bear), point to steer); Settings > Controls > Tiller sets it to classic,
where left and right turn the raft and up and down row and back-row, the raft's own way. The touch buttons sit in a
thumb arc on the right, and every input kind produces the same `InputFrame`, so the sim cannot tell them apart.

**Rebinding.** Settings > Controls rebinds every action: two keys each on the keyboard, one button each on a
gamepad (pressing a button another action has swaps the two). Esc, Enter, Tab, backquote and the system keys keep
their jobs, as do Start and the d-pad in menus. M mutes unless it is bound to an action. The bindings are saved,
and the hints show the player's own keys or buttons, by the device last used.

**Menus** work with every input. Keyboard: arrows (or the bound movement keys), Enter or Space, Esc back. Gamepad:
d-pad or stick, A, B back, LB and RB for tabs, Start resumes. Touch and mouse press directly. The title comes
first (Play, the river's number, which is the seed, with a dice to roll another, Today's river, the stamp book and
Settings); a run ends on a card with Go again (a new river unless the number was chosen or the river is the day's)
and Title.

**The build screen** ([§2](#2-a-run)) works with every input too. Touch and mouse drag from the tray and press on the
raft. Keyboard and gamepad: left and right pick a tray item, Enter, A or Grab picks it up, the arrows or the stick
move its ghost from slot to slot, Enter or A builds it in, Esc or B puts it back (and with nothing in hand closes the
screen); Take off in the tray marks built pieces the same way. Start and the pause button pause. At the post office
B, or a gamepad's View button, opens it, unless the player bound them to an action.

## 9. Camera

A river camera sits behind and above the raft (`src/render/camera.ts`; its yaw is the sim's, `src/sim/rules/view.ts`):

- **Framing.** 41–48° above the raft and 16–24 m from it, by raft size and speed. It aims 8–18 m ahead of the raft
  along the current, so its own line of sight is shallower (about 25–35° down) and the raft rides low on the screen,
  74–80 % of the way down in landscape, with the next hazard in view. The top of the screen stays below the
  horizon and shows at most 200 m of river past the raft.
- **Turning.** The view's yaw turns toward the river ahead, not the river where the raft is: toward the chord from
  the centreline at the raft to the centreline 35 m + 4 s × speed further down, through a critically damped spring
  (0.8 rad/s), never faster than 10°/s. So it leans into bends before the raft reaches them, and downstream stays up
  the screen: on today's rivers the river 50 m ahead stays within 6° of straight up (95 % of the time; 10° at
  worst). It turns at 1.4°/s (95 %; 3.5°/s at most), slowly enough that holding the stick keeps the bear going the
  same way on screen.
- **Terrain.** It rises (quickly; it sinks back slowly) so the line from it to the bear's head clears the banks, and
  the lip of a fall the raft has just gone down, by 1 m. On today's rivers only the falls need it (7–13 m for about
  10 s below each one, so the raft never drops out of sight); the banks are too low to come between. Trees between
  it and the raft thin out (a screen-door fade) instead of filling a corner of the picture, and a low bridge's deck
  goes see-through round the bear while the raft passes under it, so a duck under the planks stays in view.
- **Other views.** Building, while the raft is held in the post office's slip or stopped at a landing's post: 11 m
  away, 52° up. At a landing it leans toward the post. In the slip it frames the bear at work: it sits 60 % of the
  way from the raft to the bear and pulls back 0.7 m for every metre between them, so a bear fetching from the far
  end of the pile, 8 m or more from the raft, stays in the picture with the raft (its middle no lower than 83 % of
  the way down a landscape screen). The build screen's view looks down on the raft from 64° up, bow up the screen,
  and fits the raft and a cell and a half round it into the part of the screen its tray and head leave clear,
  easing over about a second as the raft grows or shrinks. Near a dock, from 45 m before it to 15 m past: up to 20 %
  wider, and sliding toward the basket so the throw is in view. When the bear is more than 4 m from the raft
  (overboard, ashore) it leans toward the bear and widens.
- **Shake.** Big hits shake it: each hit adds trauma by its speed (none below 0.8 m/s, full at 4 m/s), a cell broken
  off adds a little, trauma fades in about half a second, and the shake goes as its square, so small knocks barely
  stir it. A big knock first holds the picture for a moment (60 to 120 ms by its size; the hit-stop, ARCHITECTURE
  §8), and the shake starts as it lets go. Settings > Graphics > Screen shake and hit-stop turns both off, as does a
  system asking for reduced motion; Settings > Controls > Vibration turns off the rumble that goes with them.

Bear movement is relative to the camera's yaw. On a phone held upright the camera pulls back 60 %, widens its lens
by 30 % and looks 5° steeper, so the banks still show beside a narrow screen and the raft rides above the thumbs'
buttons (no lower than 64 % of the way down); the river ahead shows about 100 m at rest and the full 200 m at speed.
The tools keep their fixed `wide`, `top` and `deck` views.

## 10. First-version numbers

All of these live in `src/sim/rules/` and are tuned with bots and the owner. The bear's movement numbers are in
[BEAR §4](BEAR.md#4-the-controller).

| What | Value |
|---|---|
| The bear's weight on the deck | 120 kg |
| Reach / throw range | 1.5 m / 9 m. A full charge takes 0.5 s; aim snaps within 20°. |
| Rock damage to a cell | 4 × max(0, v − 1)² with v the impact speed in m/s: a 3 m/s knock does 16, a 5 m/s hit 64 |
| Strain on a pinned raft | 5 HP a second for every kN the rocks hold it back with beyond 1.5 kN, shared by the cells pressed. Pinned square on a boulder in 3.5 m/s water, the starter raft loses its knocked bow cell about 2 s later, and the cells beside it about 6 s after that. |
| Starting coins | 20 |
| Shop prices | log 8, barrel 12, plank 6, iron-banded log 16, net 10, bumper 10, lantern 8, anchor 20, mast and sail 25 |
| Floating crate | 5–15 coins |
| Contracts on a board | letters 24 %, parcel 24 %, fragile 14 %, perishable 13 %, live 13 %, heavy 12 %; 20 % of them express |
| Heavy package | 60 % of the bear's pace, no jumping; heaved onto a dock's deck up to 0.6 m above its feet, within 1.3 m |
| Perishable | Pay falls by 20 % of it a minute from the launch |
| Crate of chickens | 4 chickens. Shuffles every 2.5 s or so, up to 6 cm and 10°; bursts on a jolt over 3 m/s. A chicken hops every 1.4 s or so (2.4 m/s up, 1.3 m/s along); Grab catches one within 0.9 m |
| Express | × 1.5 pay, due before the next landing |
| Events (M5) | 2–4 set pieces a run. An otter's fare 6–12 coins and a stamp; a toll 4–8 coins; the rival's bonus 5 coins (a contract fewer where it wins); the trader's swap 4 coins, its goods at 60 % of a shop's price |
| Unlocks | 10–60 stamps each |
| Bot targets | The idle bot sinks within stretch 2 on at least 95 % of seeds. The helmsman reaches stretch 3 on at least 70 %. The courier reaches the harbour on 30–60 %. Over 300 rivers with every danger of M5 in and the last two stretches the run's test (2026-12-13): idle 98 % sunk within stretch 2, helmsman 89 % to stretch 3 (the harbour on 66 %), courier 57 % (82 % of 60 rivers before the last two stretches got longer and their bends fast). |
