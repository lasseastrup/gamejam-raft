# The bear

The bear's model, animations, controller and animation runtime. Its moves are the owner's choice: playful, a bit
3D-Mario, written for this game ([DECISIONS.md](DECISIONS.md)). Featherless (`FEATHERLESS_DIR`, commit `0183d73628`)
is the reference for how running feels and the source of the clips; its code is not ported.

## 1. The model

We build our own `public/models/bear.glb` from Triband-gamejam's `art/bear/src/BearGeneric.fbx`. The scripts take
the source paths; Featherless's files are never copied into this repo.

- Same skeleton contract and rest pose as Shred Planet's bear, including its re-seated head. The `Skateboard`
  bone goes, leaving 18 bones.
- Same mesh rules: one skinned mesh, at most 4 weights, vertex colours, and helmet alpha for tinting.
- A different set of clips: Featherless's on-foot clips and clips we script, instead of the skate takes
  ([§2](#2-the-animations)).
- Recipients use the same file with the helmet removed (a flag in the build) and recoloured at runtime.

## 2. The animations

**Where clips may come from.** The repository is public, so every clip baked into `bear.glb` must be one we may
publish. Featherless keeps an asset library, `ProjectSettings/AssetLibrary.json`, that records each file's origin and
flags. Checked on 2026-12-11:

| Source | What the asset library says | Use |
|---|---|---|
| `Sasquatch_Animations.fbx`: 64 clips on the Sasquatch rig | In-house, no flags | **Yes.** The base of every move. |
| Camper clips (`Camper@*_Triband.fbx`): turns, walk stops, skids, edge stops | In-house animation work, but flagged "Check origin". The Camper avatar they are made on has no recorded origin. | Not until the owner clears them. Nothing below needs them. |
| `Temp/Throw.fbx` | Third party: it contains Mixamo's stock character Ch36 | No |
| The `Sasquatch@*.fbx` exports: Paddling, PaddlingDouble, Get Item, Getting Up, Falling Down, Slipping, Tripping, Waving Gesture | In-house, but only as an automatic guess from who added them. They carry Mixamo's names and its 4× scale, and their avatar source is flagged "To be deleted". | We treat them as Mixamo: not without the owner's say-so. Mixamo's terms are written for using its animations inside a game, not for handing out the files, and a public repo hands out `bear.glb`. |

So the first bear uses only Featherless's own 64 clips plus clips we script. If the owner clears another source,
adding one of its clips is a line in the clip manifest (`art/bear/clips.json`), and its origin goes in
`docs/ASSETS.md`.

**Which clip plays when.** Names are Featherless's, without the `Sasquatch@` prefix.

| Moment | Clips | From |
|---|---|---|
| Standing | Idle. After 8 s of standing, now and then Idle_02, Stretching_01 or Stretching_02. | Featherless |
| Walking and running | Walk at 1 m/s, Run_Moderate_02 at 2.5 and 4 m/s, Run_Fast_03 at 5.5 m/s, blended by speed as Featherless does ([§5](#5-the-animation-runtime)) | Featherless |
| A heavy load | Sneak_01 on the legs | Featherless |
| Carrying | A two-paw carry in front of the chest; a low one-paw carry at the hip. Featherless's Hands_Hold_Up keys only the right arm (its left stays in the bind pose, straight out), so it is not used. | script |
| Jumping | Jump (take-off), Falling, Jump_Landing_Idle and Jump_Landing_Run; Landing_Medium after a long fall | Featherless |
| Long jump, ground pound, dive, belly slide | A stretched leap, a tuck and spin, a slam, a dive and a belly slide. The bear pushes up out of a slide with the end of the get-up, and Landing_Medium is the pound's squash. (Featherless's Slide_Fast is a slide from standing into a sit, not a roll out of one: it is baked but unused.) | script; Featherless |
| Skidding | A lean-back skid | script |
| Hanging from an edge | Ledge_Wall_Idle to hang, Ledge_Wall_Move to shimmy, Climb_Low and Climb_High to climb up. The climbs carry root motion ([§3](#3-the-retarget-pipeline)). | Featherless |
| Teetering at an edge | Walk_Balance, arms out. (Idle_Ledge_Transition turned out to be a jump up to a hang, not a teeter: baked, unused.) | Featherless |
| Wading near the banks | Walk_Wade_Max and Walk_Wade_Max_Idle | Featherless |
| Swimming | Crawl (a walk on all fours) pitched head up in the water: a bear's doggy paddle, the head just out. Walk_Wade_Max_Idle treads water. Featherless's `lagoon` web prototype also swims with Featherless clips, Crawl among them. | Featherless |
| Climbing aboard | Climb_Low | Featherless |
| At the tiller | Standing up (Idle), paws on the oar by IK, the spine turned with the sweep, legs braced in Sneak_Idle | procedural; Featherless |
| Picking up, putting down | A quick reach: the hips dip and the paws go to the item by IK, in 0.25 s. Not built yet: the package moves between the paws and the ground at once. | procedural |
| Throwing | Wind-up, release (on the throw event) and follow-through | script |
| Knocked over | A fall and a get-up | script |
| Splashed by a wave | Spray_Reaction_01 or Spray_Reaction_02, on the neck and head only: they key nothing else. A stumble adds the skid's arms thrown out. | Featherless; script |
| Deliveries | Celebrate_01 after a basket throw, Wave to recipients (upper body only), Dance_01 at the harbour, Dialogue_Nod and Dialogue_Shake at the post office | Featherless |

**Scripted clips** are keyed by Python in the bear build (`art/bear/clips/*.py`): a few strong poses per clip on the
bear's 18 bones, with eased curves. An agent edits them like code and checks them on the build's contact sheets. The
list: the two-paw and low carries, long jump, ground-pound tuck and slam, dive, belly slide, skid, throw, and the
fall and get-up.

## 3. The retarget pipeline

`art/bear/build_bear.py`, adapted from Triband-gamejam's, runs headless Blender 5.1 and is deterministic:

1. Import the bear, Featherless's Sasquatch rig and the animation files the clip manifest lists. The paths come in
   as arguments and are never copied into this repo.
2. For each clip and frame:
   - turn each bear bone by its Sasquatch bone's world-space turn away from the T-pose;
   - solve the hips so each leg is as extended as the Sasquatch's same leg;
   - put each ankle on the Sasquatch's with two-bone leg IK, so the feet land where the Sasquatch's land and
     Featherless's playback speeds keep matching the stride;
   - keep the soles above the ground.
3. Key the scripted clips ([§2](#2-the-animations)) in the same build, so every clip lives in one GLB and the
   runtime treats them alike.
4. For the two climbs, which move the body, write the root's path over time to `src/sim/rules/climbs.json` and
   export the clips in place. The sim moves the bear along that path while the clip plays, so the paws stay on the
   edge and the sim stays the only authority on where the bear is.
5. Export glTF with every frame kept, then compress it with gltf-transform.

`npm run verify:bear` (`tools/verify-bear.ts`) checks:

- the bone list, clip names and durations against the clip manifest;
- foot sliding for each locomotion clip at its matching speed;
- soles on the ground at rest;
- the face direction.

It also renders a contact sheet per clip for the owner and for agents to look at.

## 4. The controller

Our own controller, made for a bear on a raft: it runs like Featherless's Sasquatch and jumps like a platform hero.
It is pure TypeScript in `src/sim/bear/`, steps at 50 Hz with the rest of the sim, and is deterministic. Featherless
supplies the targets for how running should feel, not the code.

**The body**

- **A kinematic capsule** (0.35 m radius, 1.5 m tall), moved by Rapier's character controller. It slides along
  walls, steps up 0.3 m, snaps to the ground within 0.2 m, and walks on slopes up to 30°. It slides down anything
  steeper, so a raft listing past 30° throws everything to its low side, bear included.
  - **Steps are climbed by hand** (`stepUp` in `bear.ts`, M3b). Rapier's autostep never lifted the capsule: its round
    foot meets a riser's edge as a slope too steep to climb. So a move a riser stops is tried again from the top of
    the ground just past the capsule's front, when that is no more than 0.3 m up (fixed ground, the raft or a loose
    piece; never a package, which the controller walks through). The yard's 0.15 m steps go up at a walk.
  - **It hovers 1 cm** (`BEAR.hover`, M3b) above its skin. Resting exactly at skin height on the coplanar cell boxes
    of a turned raft, the controller found a hit at no distance pointing up at some seams and returned no movement in
    those directions: the bear stuck mid-raft with a log in its paws. A millimetre was enough; a centimetre is safe.
  - **It walks over a crack** (M3b): with no ground under its feet, it stands on the ground half a crack (`EDGE.crack`,
    0.3 m) ahead or behind, and a drop is a drop only if there is none a crack past the edge either. The 0.15 m of
    water between the slipway's jetty and the raft in its slip is such a crack; the jetty's deck is level with the
    raft's, so there is no step to make there.
- **It rides what it stands on**: the raft, a dock, a floating log, a stack of packages. While grounded, the bear's
  position and facing are kept in that body's frame and re-placed after each physics step. So it moves, rises and
  turns with the raft exactly, and the character controller only has to resolve the bear's own steps. Featherless
  matched the platform's velocity but did not turn with it, which on a spinning raft would let the bear drift across
  the deck.
- **It stays upright.** The deck's tilt is not inherited, and foot IK puts the paws on the tilted logs.
- **Leaving the ground keeps the ground's velocity** at the bear's feet. A jump from a raft drifting at 4 m/s carries
  the bear downstream with it, so it lands back where it took off.
- **Jolts.** When the ground lurches (a rock strike, a waterfall landing), the part of its acceleration at the feet
  above 12 m/s² pushes the bear the other way. The bear slides, stumbles above 25 m/s², and is thrown into the air
  by the hardest hits. At the tiller it holds on: only jolts above 40 m/s² knock it loose. So the tiller is the safe
  place to be when the rocks come. The jolt is the change in its ground's velocity under its feet over 0.1 s,
  sideways and upward (falling away is not a jolt). Measured on 12 generated runs: at the tiller the helmsman met at
  most 30 m/s² and was never knocked off; standing by the tiller doing nothing, the bear stumbled on most runs and
  fell in on about half. A rock strike at 4 m/s (scenario `knock`) throws it (46 m/s²). A low bridge's deck that
  its head runs into as the raft carries it on holds it back like a jolt of 45 m/s² against the way it is going: it
  is knocked off the tiller and thrown back the way it came (scenario `low-bridge`). In the air a deck is a
  ceiling, and its upstream edge is an edge to catch.
- **Its weight presses the raft.** The bear pushes on the deck under its paws with 120 kg at real gravity (its own
  jump gravity is a feel number and does not count). Take-offs and landings push with their impulse. So the raft
  dips where the bear stands and bobs when it jumps, and a ground pound dunks that corner. Packages it runs into
  get pushed.
- **How the push is done** (`weigh` and `press` in `src/sim/bear/bear.ts`). The buoyancy is physical
  ([GAME-DESIGN §4](GAME-DESIGN.md#4-the-raft-health-cargo-bay-and-speed-in-one-grid)), so the bear only has to
  weigh and push honestly. While it stands on the raft, the raft's body carries it as extra mass at its feet
  (`Raft.carry`, Rapier's additional mass properties): the bear balances over its feet, so its weight presses
  straight down there whatever the deck's tilt, and the raft's centre of mass and inertia include it exactly. Every
  change in its velocity over the deck is an impulse on the deck at its feet, the other way: setting off at 4 m/s
  shoves a 1.6 t log raft back about 0.3 m/s, and the raft and bear keep their shared centre of mass (a test holds
  it to 30 %). Take-off removes the extra mass and pushes with the jump's impulse; landing adds it back with the
  landing's. Measured: at a side edge it lists the starter log raft about 1° and a corner-barrel raft about 5.6°.

**The moves**

| Move | Input | What it does |
|---|---|---|
| Run | stick | Featherless's ground feel (numbers below). Full stick for 2 s builds from 4 to 5.25 m/s. |
| Jump | Jump | The longer it is held, the higher: a tap gives 0.6 m, a full hold 1.5 m. It still works for 0.1 s after running off an edge, and a press up to 0.12 s before landing counts. The stick steers in the air. |
| Long jump | Crouch, then Jump, while running | Long and low: about 6 m forward, 0.9 m high. Raft to dock, raft to driftwood. |
| Ground pound | Crouch in the air | A spin in place for 0.25 s, then a slam at 20 m/s. It hammers a piece into its slot, pops packages up off the deck, cracks floating crates and dunks its corner of the raft. |
| Dive | Grab in the air, paws empty | A forward belly dive that catches any package or piece it touches. On the deck it turns into a belly slide (Jump hops up out of it); into the river, it is a clean dive. |
| Edge grab | automatic | Falling past an edge at chest height (a dock, a high deck, a crate stack) catches it. Sideways shimmies, Jump climbs up, Crouch lets go. |
| Teeter | automatic | Walking slower than 1.5 m/s toward a drop of more than 0.5 m, or toward water, stops the bear at the edge with a wobble. Pushing on for 0.4 s, running or jumping goes over. |
| Swim | deep water | Over 1.1 m deep the bear swims at 2 m/s relative to the water. Jump hops; within 1 m of the raft or a dock, Jump climbs out (Climb_Low or Climb_High by the edge's height, 1.3 s). In the shallows it wades at half speed. |
| Carry | Grab | Grab takes the nearest package or piece in reach, what lies ahead of it first: a package within 0.8 m, a piece afloat within 1.5 m of the deck's edge; never what it stands on (a log afloat it climbed onto). Heavy packages take both paws: speed × 0.6, as Featherless's burden, no jumping and no throwing. With anything else the bear jumps 80 % as high and cannot long-jump or dive. Grab again sets it down in front (a piece goes to the builder first, when there is one); Grab in the air or in the water lets go. |
| Throw | Throw | On the ground or in the air ([GAME-DESIGN §3](GAME-DESIGN.md#3-on-the-raft-a-playful-bear)). Holding Throw sets the aim (0–1; keys and pads charge it fully in 0.5 s): from 2 m to 9 m at 35°. Let go, and the package leaves 0.2 s into the throw, along its facing and with its own motion. |
| Stations | Use | The bear steps to the tiller's grip in 0.3 s, and the stick works the oar: by default it points where the raft should go, and the page turns that into the oar's sweep and stroke ([GAME-DESIGN §3](GAME-DESIGN.md#3-on-the-raft-a-playful-bear), point to steer). Use or Jump lets go. |

Later, if the owner likes the moves: a backflip (Crouch then Jump, standing: the highest jump), a side flip out of a
skid, a triple jump.

**Starting numbers.** They live in `src/sim/rules/bear.ts` and are tuned in `dev/bear.html` with the debug menu. The
gravities and launch speeds are derived from the heights and times, so tuning reads in metres and seconds.

| What | Ours | Featherless, for reference |
|---|---|---|
| Run speed; after 2 s of full stick | 4 m/s; 5.25 m/s | the same |
| Reaching 90 % of run speed | 0.2 s (accelerating at about 20 m/s²) | 0.2 s |
| Stopping from a run (below 0.5 m/s) | 0.35 s | 0.38 s |
| Reversing: speed crosses zero | 0.25 s | 0.3 s |
| A 90° turn at run speed | 0.12 s: sideways speed is shed faster than forward speed builds | 0.1–0.15 s |
| Facing | turns toward the velocity at up to 720°/s | eases toward the velocity at a rate of 10/s |
| Jump height | a tap 0.6 m; held, 1.5 m with the top at 0.36 s | gap jumps only |
| Gravity | 23 m/s² rising while Jump is held, 3 × that once it is let go, 1.6 × falling; at most 20 m/s down | 19.62 m/s² (2 g) throughout |
| Air control | 40 % of ground acceleration | none |
| Coyote time; jump buffer | 0.1 s; 0.12 s | none; 0.2 s on its Action button |
| Long jump | 7 m/s forward, top 0.9 m, its own gravity of 9 m/s²: about 6.3 m | none |
| Ground pound | hangs 0.25 s, slams at 20 m/s | none |
| Dive | +2 m/s forward (at most 7.5), a 2.5 m/s hop up; the belly slide slows at 5 m/s² | none |
| Swim | 2 m/s, about a second to full speed | none (its `lagoon` prototype: 2.1 m/s) |
| Weight on the deck | 120 kg | 70 kg, and at most 250 N pushed back into a platform |

**One tick.** Rapier steps the world first, and the bear ticks right after it (`Sim.step`, then `Bear.tick`). Its
ground probes, ledge rays and character controller are scene queries, and those see only what the last step built,
so the bear moves through the world as it now is. What it pushes and weighs goes into the next step. A collider
removed is gone from the queries at once; one created shows up only after the next step.

1. The water's, the oar's and the cargo's forces; `world.step()`.
2. The bear is re-placed on its ground (that body's motion over the step, turning with it), then reads the ground's
   velocity at its feet and the jolt, and counts its timers down.
3. The transitions that come from input and jolts, in table order (the first that applies wins), then what its paws
   do: Use on what is not a station, Grab, Throw.
4. The state's own tick: the velocity it wants, the move through the character controller, the new ground.
5. The transitions that come from the move (landing, walking off, teetering, deep water), then what it carries goes
   to its paws, its weight to what holds it up (the raft's extra mass, at its feet), and the heron counts.
6. Damage, cargo, the loose pieces, the view and the outcome, as before. Its part of the snapshot: position, facing
   and its frame on the body it rides, velocity relative to the ground, state and time in it, carry style and aim,
   the station, the water, the jolt, and events (took off, landed, pounded, dove, caught, splashed, climbed,
   stumbled, knocked, threw, rescued) for animation and sound.

**Each state is a small module** in `src/sim/bear/states/` with enter, tick and exit, and one table in one file
(`transitions.ts`) holds every transition. An agent can read the whole moveset in two places.

**What is built** (M2, in `src/sim/bear/`, numbers in `src/sim/rules/bear.ts`):

- `bear.ts`, the bear: its tick, ground, jolts, weight, paws, the heron, snapshot, observation and hash. `body.ts`:
  the capsule (its own collision group, which nothing else collides with) and the character controller. Its filter
  reads only the JavaScript side (a package's body is marked in `userData`): asking Rapier about a collider from
  inside a query fails.
- `moves.ts`, the feel maths; `ledges.ts`, the edges ahead and the edges it can climb out onto; `water.ts`, depth and
  flow under it; `usables.ts`, the stations (the tiller now; the anchor and sail later add one entry each).
- `climbs.ts` and `rules/climbs.json`, the climb clip contract: the root's path through Climb_Low and Climb_High,
  which the sim follows exactly, so the clips line up with the edge.
- Building by hand (M3b): `BearWorld.build`, the sim's `Builder`. Grab by the slipway's pile takes a piece off it
  (a piece in the paws has no body of its own), Grab by a single-cell piece afloat takes it out of the water, and
  Grab with a piece builds it in where its ghost shows green; with nowhere to fit it, the piece goes back on the pile
  if the bear stands by it, or is set down (a float piece afloat again, from 'bear'). Use at the slipway's lever
  launches the raft. `BearWorld.throwTarget` (bends a throw onto a dock's basket in range) is the post milestone's.
  Docks need nothing: the bear climbs out onto any solid edge 0.5–1.8 m above its feet, as onto the raft.
- In the game the rigged bear (`BearView`) draws from the snapshot (M3b): on the drawn raft or loose piece it rides,
  its feet on the drawn deck and its paws on the drawn oar's grips, what it carries in its paws. The stand-in capsule
  is gone.
- **The bear's yard** (M3b): the `yard` scenario, where `dev/bear.html` and the filmstrips run this controller
  ([PLAYTESTING §7](PLAYTESTING.md#7-dev-pages-and-scenarios)). Hanging needs an edge more than about 1.8 m up: the
  paws are 1.52 m over the feet (`climbs.json` hang.up), and a falling bear catches only an edge its paws pass on the
  way down, so the yard's wall is 2.2 m. Climb_Low is the climb out of the water (onto the raft or the quay); from
  the ground there is no climb but from a hang.
- Tests (`bear.test.ts`) hold the numbers: 90 % of run speed in 0.2 s; stopped in 0.4 s; turned back in 0.24 s; a
  tap jump 0.61 m, a held one 1.50 m at 0.36 s; a long jump of about 6.1 m in 0.88 s; the pound and the dive; coyote
  time and the jump buffer; riding a drifting raft and one spinning at 1.5 rad/s with no creep (under 0.01 cm in
  10 s); a jump from a raft at 3.9 m/s landing 7 cm from its take-off; teetering; swimming 2.00 m/s relative to the
  water; climbing out within 1 m of the raft, and onto a dock; the heron; the jump's push on the raft; the tiller;
  grab, put down, heavy and light loads, a drop in the air, the throw, and a piece picked out of the water.
- Scenarios: `overboard`, `swim-back`, `jumps`, `carry` and `spin`
  ([PLAYTESTING §7](PLAYTESTING.md#7-dev-pages-and-scenarios)).

Not built yet: shimmying and hanging have no scenario with an edge high enough to test them; wading has not been
seen on a real bank; `dev/bear.html` and its debug menu are the animation agent's.

## 5. The animation runtime

The sim decides what the bear does, and `src/render/bear/` decides how that looks. Nothing flows back, so animation
can never break determinism. The climbs are the one place a clip shapes movement, and they do it through baked data
the sim reads ([§3](#3-the-retarget-pipeline)).

**What the sim hands over**: `BearSnap` (`src/render/bear/snapshot.ts`), the `bear` field of `Sim.snapshot()`, one
per tick:

- `state` (ground, teeter, air, longJump, pound, dive, slide, hang, climb, swim, station, stunned), `stateTime` (0 on
  its first tick) and `phase` within it (`tuck`/`slam`, `low`/`high`, `windup`/`release`/`follow`, `down`/`up`,
  `step`);
- the feet's position and facing in the world, and, while it stands on a moving body, its pose in that body's frame
  (`groundBody`, `lx ly lz lyaw`), so the bear rides a rocking raft without a frame of lag;
- velocity relative to the ground, what the stick wants, `grounded` and the ground's normal;
- carry style (none, low, high, heavy) and what it carries, and the throw's aim;
- the edge it hangs from, climbs or teeters on; the tiller's grips and sweep; the water's surface and the feet's
  depth under it; the ground's jolt;
- the tick's events: took off (jump, long jump, hop, climb, climb out), landed (with the impact speed), pounded,
  dove, caught, threw, put down, grabbed an edge, climbed, splashed, stumbled, knocked over, got up, stepped on and
  off the tiller.

**`BearView`** (`src/render/bear/bearView.ts`) is all a scene needs:

```ts
const bear = await BearView.load('./models/bear.glb');      // shares the model per URL; recipients: load(url, tint)
scene.add(bear.object);
bear.noteTick(snap.bear);                                     // each tick, so no event is missed
bear.update(prev.bear, next.bear, alpha, dt, groundMatrix);   // each frame; the ground's matrix when on a body
bear.carryPlace(next.bear.carry, mesh.position, mesh.quaternion);  // a carried package's place
bear.look = target;                                           // or null: where the head turns
```

It also has `groundAt` (a callback giving the ground's height under a paw, for the foot IK), `gripsAt` (the
tiller's two grips in the world, from the drawn oar, when the snapshot's station carries none), `setTint`,
`emote(name)` through `animator`, `showClip` for viewers, `bonePosition`, `describe` and `dispose`. The controller's
own snapshot type (`src/sim/bear/types.ts`, branch `bear`) fits `BearSnap` as it is: its `light` carry is the
one-paw carry, and its station sends where the bear stands and a sweep of -1 to 1 (+ to the bear's left), so the
scene supplies the grips.

**Poses, not a mixer.** The runtime samples each clip itself and blends poses by weight, then writes every bone each
frame, so nothing a procedural layer did last frame lingers (three's mixer writes only what its actions touch, the
Shred Planet lesson) and a clip can follow the sim's clock exactly: a climb, a dive or a slam plays at the state's own
time. Parts mask the blend per bone: legs and hips, spine and head, and each arm.

- **Body:** one source per state, crossfaded (0.1 s into and out of the air, 0.2 s elsewhere, at once into a
  teeter). Locomotion is Featherless's speed-matched blend: Walk at 1 m/s, Run_Moderate_02 at 2.5 and 4 m/s and
  Run_Fast_03 at 5.5 m/s, played at 0.67, 0.28, 0.28 and 0.189 times the speed in m/s (the foot-slide check's
  numbers for the bear's legs), all on one shared phase; deeper than 0.45 m it wades (Walk_Wade_Max, 0.77). After
  8 s of standing come Stretching_01, Idle_02 and Stretching_02 in turn. Braking hard at speed plays the skid.
- **Arms:** the carry poses take over the arms in 0.25 s. **Legs:** a heavy load blends in Sneak_01 at 0.506 times
  the speed, up to 0.8 by 0.6 m/s; at the tiller Sneak_Idle braces the legs at 0.6.
- **One-shots** over the rest: the landings (Jump_Landing_Idle under 1.5 m/s, Jump_Landing_Run on the upper body
  above, Landing_Medium for an impact over 11.5 m/s and the pound), the throw from its wind-up, the spray reactions,
  getting up out of a slide, and emotes.
- The shown speed follows the real one at once from standing, smoothed over 0.25 s at full speed and a few times
  faster when slowing.

**Procedural layers**, in this order:

1. **Squash and stretch**: stretched by vertical speed in the air (up to 12 %), squashed 16 % on landing (more for
   the pound).
2. **Lean and bank** into speed (after 0.2 s of moving) and turns, Featherless's values.
3. **In the water** the body pitches about the hips, leaning in when treading and head up when paddling, and floats
   with the head 0.14 m out, bobbing.
4. **Foot IK**: the paws onto the ground under each (the round, rocking logs, not the flat collider), the hips
   dropping for the lower one; ground further than 0.35 m counts as none, so a paw over a drop stays level.
5. **Arm IK and arm fixes**: paws on the edge while hanging and on the tiller's grips (the spine turns with the
   sweep, so steering reads from far away); in the air the jump clips' level arm fling comes down 35° and forward
   10°; a crate is held 30° lower than a parcel, below the face.
6. **Head look** toward `look`, within 50°.

Every number is in `src/render/bear/tuning.ts` (`BEAR_LOOK`), tunable live in the playground's menu
([PLAYTESTING §7](PLAYTESTING.md#7-dev-pages-and-scenarios)).

**Recipients** reuse the skeleton, the clips and this runtime with their own idle and wave, and dispose their
skeletons when they leave.
