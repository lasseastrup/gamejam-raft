> **Superseded** on 2026-12-12 by the standing docs (see [../DECISIONS.md](../DECISIONS.md)). This was plan 2 of two,
> written without knowing Protoquatch. Kept for the record: history, not instructions.

# Rapid Post: plan 2

Working title: **Rapid Post**. A bear runs the river post.

- **Status:** a proposal waiting for the owner's approval. Nothing is built yet.
- **Written** 2026-12-11 from the owner's brief and three folders only: this repo (empty), `Triband-gamejam` (the bear)
  and `flamingo-featherless` (the controller and animations; read-only).
- **Not used:** any other plan, folder or session. This plan was made on its own so it can be compared with another.

## Contents

1. [Summary](#1-summary)
2. [Decisions and findings](#2-decisions-and-findings)
3. [The game](#3-the-game)
4. [The look](#4-the-look)
5. [The bear: model, animations, controller](#5-the-bear-model-animations-controller)
6. [Technology and architecture](#6-technology-and-architecture)
7. [The agent environment](#7-the-agent-environment)
8. [Milestones](#8-milestones)
9. [Risks](#9-risks)
10. [Open questions and assumptions](#10-open-questions-and-assumptions)

---

## 1. Summary

**The game.** Each run, the bear builds a raft by hand from logs, barrels and planks, loads it with packages and
pushes off down a river it has never seen. It steers at the tiller, then leaves it, running, jumping and diving
about the deck like a platform hero, to catch driftwood, patch holes, rope down sliding cargo and throw packages
onto docks as the raft drifts past. Rocks knock pieces off,
rapids bounce the cargo and waterfalls send everything flying, and the river never stops. Reach the harbour at the
river mouth by nightfall or sink trying. Then spend your stamps at the post office on new pieces, boons and rivers,
and go again.

**The tech.** TypeScript, three.js r187 with `WebGPURenderer` and TSL shaders (one shader source, with the WebGL2
backend as fallback), Rapier's deterministic build for physics, Vite 8, Vitest 5, playwright-core driving the
installed Chrome, and Blender 5.1 run in the background for the bear. All gameplay lives in a pure, deterministic
`src/sim/` that runs the same in Node and in the browser. The renderer only shows it.

**How agents playtest.** Four ways, from fastest to richest:

1. **Headless runs.** Bots play whole runs in Node in seconds, over hundreds of seeds, for rules and balance.
2. **Browser playtests.** A bot plays in real Chrome on the GPU, leaving screenshots, contact sheets, filmstrips
   and performance numbers.
3. **Sessions.** An agent drives the bear step by step from the command line and gets a screenshot back each time.
4. **The look gallery.** Fixed shots go through before/after diffs against pictures the owner approved.

**Milestones.**

| Milestone | Content | Owner gate |
|---|---|---|
| M0 | Foundation and the agent harness | |
| M1 | The water lab | the water looks great |
| M2 | The bear | the bear is fun to move |
| M3a | River and raft simulation | |
| M3b | The raft on the river | |
| M4 | The first playable loop | |
| M5 | Roguelike variety | |
| M6 | Polish and deploy | |

After M0, three agents can work at once on M1, M2 and M3a, because each owns its own folders (see
[section 8](#8-milestones)).

---

## 2. Decisions and findings

### 2.1 The brief

- A web prototype of a simple game: the player builds rafts and delivers packages down a river. It should prove
  the vision.
- three.js, or a better-suited 3D engine, in the best language for the job.
- The controller and animations come from Flamingo Featherless. The bear comes from Triband-gamejam and should be
  rigged correctly.
- Roguelike elements, so players come back after a failed run, and random elements so each run feels different.
- It must look great, not like a prototype. The water comes first.
- An agent can playtest it alone. Only agents will develop it, so the environment must make agentic work as easy
  as possible.

### 2.2 Decided with the owner (2026-12-11)

| Question | Decision |
|---|---|
| Steering | **The bear works the tiller.** It walks to a stern oar to steer. Leaving it to catch, carry or throw lets the raft drift. |
| Building | **By hand.** The bear carries logs, barrels and planks into snap slots on the raft's grid, at landings and mid-river with driftwood it catches. Rocks knock pieces off, and they can be fished back. |
| Platforms | **Desktop with a real GPU.** Chrome and Edge, keyboard and gamepad, WebGPU first with a WebGL2 fallback. |
| Art direction | **Stylized, softly lit.** Clean, chunky shapes like the bear's, lit physically: rich water, warm sun, haze. A diorama look. |
| Assets | **Procedural plus CC0.** Agents make meshes in code or Blender scripts, and may use CC0 libraries (Poly Haven, ambientCG, Kenney, Quaternius, CC0 sounds). Each one gets a line in `docs/ASSETS.md`. |
| Publishing | **Public, like Triband-gamejam.** A public repo and a GitHub Pages deploy. Featherless's source files never enter the repo; only the baked `bear.glb` does. |
| Moveset | **Playful, 3D-Mario-like**, not Featherless's action set: a jump that goes higher the longer you hold, long jump, ground pound, dive, edge grab, swimming. |
| Controller | **Our own**, written for this game. It ports neither Featherless's C# nor the JavaScript port inside Featherless's web prototypes ([2.3](#23-what-the-three-folders-hold)). Featherless stays the reference for how running feels, and the source of the animations. |
| Missing animations | **Featherless's extra clips** (a temp throw, paddling, pick-up, get-up) **where their origin allows publishing; procedural for the rest.** Checked the same day: none of the extras is cleared yet ([5.2](#52-the-animations)), so the first bear uses Featherless's in-house clips plus clips we script. |
| Co-op | **Solo now, co-op-ready.** Single player in the prototype. The sim stays input-driven and deterministic, and nothing assumes one bear, so co-op can come later without a rewrite. |

### 2.3 What the three folders hold

**`gamejam-raft`** (this repo): no commits yet, only `docs/`. Remote `github.com/lasseastrup/gamejam-raft`.

**`Triband-gamejam`** is *Shred Planet*, an agent-built three.js web game by the same team. It uses TypeScript,
three 0.187, Rapier 0.21, Vite 8, Vitest 5, TypeScript 7 and playwright-core. It has smoke tests that open the pages
in the installed Chrome, a bot that plays whole rounds and checks the rules (`npm run playtest`), a debug menu,
dev pages for each part, and a GitHub Pages deploy. What matters here:

- **The bear.** `public/models/bear.glb` is Triband's `BearGeneric` (from `art/bear/src/BearGeneric.fbx`), re-rigged
  by `art/bear/build_bear.py`. That script runs Blender 5.1 in the background and gives the same bytes every run.
  The bear follows **the Sasquatch's skeleton contract**: the skeleton of the player character in Featherless.
  - It has 19 bones: `Root > Skateboard`, and `Root > Spine_01 > Spine_02 > Spine_03 > Neck > Head`, with
    `Shoulder/Elbow/Hand_L/R` and `Thigh/Shin/Foot_L/R`.
  - It is one skinned mesh of 1,409 vertices and 2,272 triangles: body and helmet joined, at most 4 weights per
    vertex. One white material, coloured by vertex colours (`COLOR_0`). Alpha is 0 on the helmet shell, so the game
    can tint it.
  - Y is up, the bear faces +Z, and it is 1.631 m tall. It carries 28 skate clips at 30 fps.
  - `art/bear/verify.mjs` checks it against the Sasquatch frame by frame.
  - In the source FBX the helmet is a separate mesh, so a helmet-less build is easy.
  - **Conclusion:** the bear is rigged correctly for Featherless's Sasquatch animations. They cannot be copied bone
    for bone, because the bear's rest frames and proportions differ from the Sasquatch's. The build retargets them
    (world-space turns from the T-pose, a hip solve, two-bone leg IK and a sole check) and bakes the result into the
    GLB. This plan reuses that machinery for the on-foot clips.
- **The tooling patterns** that worked for this team's agents, which this plan adopts:
  - a `window.__game` test API in every build, with a JSON `state()`, scripted input and `advance(seconds)` on a
    fixed clock;
  - smoke tests through playwright-core and the installed Chrome (ANGLE GPU flags, SwiftShader as fallback). They
    treat console errors as failures and assert on pixel statistics, draw calls, fps and CDP heap after GC;
  - a bot that plays whole rounds, judged rule by rule against the design;
  - a tuning registry with sliders and "Copy changes" (JSON to paste back into the code);
  - every gameplay number in `src/shared/rules/`, and a second typecheck pass with no DOM types that keeps that
    folder pure;
  - `docs/ARCHITECTURE.md` as the contract.
- **What this plan changes from it:**
  - Shred Planet renders with `WebGLRenderer`, custom GLSL and toon materials. Its ocean is a single-pass shader
    with no refraction, reflection pass or displacement. The raft game's water needs more, hence WebGPU and TSL
    ([6.1](#61-stack)).
  - Shred Planet's bot runs drift apart after about 10 s (its docs call a run "one sample, not a replay"), because
    solo play passes messages through a loopback. Here the whole sim steps synchronously in one place, so runs
    replay exactly.
- **Lessons it learned the hard way**, taken over here:
  - Rapier must step at the controller's tick, not its default 1/60 s.
  - Test servers run with hot reload and file watching off, because other agents save files mid-run.
  - Tests advance game ticks and never poll the wall clock.
  - Bounds in tests are loose or relative, never today's exact numbers.
  - Every cloned skinned mesh disposes its skeleton.
  - three's mixer only writes bones whose value changed, so procedural layers must restore the clip pose before
    each update.
  - The repository is public, so only assets we may publish go in it.

**`flamingo-featherless`** is a Unity 6.3 (6000.3.9f1) project with physics at a fixed **50 Hz** (0.02 s). Its
player, a Sasquatch, is an actor made of 56 small modules in
`Assets/Scripts/Triband/Flamingo/Runtime/Systems/Actors/Modules/` (about 36,000 lines). A read-only survey found:

- **The body** is a 70 kg rigid body floating on a hover spring over five ground rays, with 2 g gravity
  (19.62 m/s²) and no air control. It moves relative to what it stands on (the platform's point velocity), so it
  rides moving things. It does not turn with them.
- **Ground movement** pulls that platform-relative velocity toward the stick's target through tuned curves
  (`ActorMovementModule.cs`). The run is 4 m/s, rising to 5.25 m/s after 2 s of full stick. The Sasquatch reaches
  90 % of run speed in 0.2 s and stops in 0.38 s. That snappy feel is worth keeping.
- **Actions.**
  - There is no free jump: one contextual Action button jumps detected gaps, rolls or sneaks.
  - There is no coyote time.
  - A ledge guard stops the player walking off edges.

  The owner wants something more playful ([2.2](#22-decided-with-the-owner-2026-12-11)), so these stay behind.
- **Animations.** `Sasquatch_Animations.fbx` holds 64 clips at 30 fps on `Sasquatch_Rig.fbx`, the skeleton the bear
  was re-rigged to. All play in place except the two climbs, which move the body. A Humanoid animator
  (`PlayerController.controller`, root motion off) plays about 30 of them.
  - The rest are worth having: hangs and climbs, wading, crawling, balancing, celebrations, waves and reactions to
    spray.
  - Turns, skids, walk stops and edge teeters are **Camper** clips, made on a different skeleton. They reach the
    Sasquatch only through Unity's humanoid retargeting.
  - Extra clips sit elsewhere: a temp `Throw.fbx` and Mixamo exports (paddling, pick-up, get-up) at 4× scale. Not
    all of them may be published ([5.2](#52-the-animations)).
  - There are no swim clips.
- **A web port already exists.** The packed web prototypes in `Assets/StreamingAssets/WebPrototypes/` include a near
  line-by-line JavaScript port of this controller and animator. It is minified; its source lives in other Triband
  repos. The owner chose to make our own instead.
- **Swimming.** Featherless itself has none, but its `lagoon` web prototype swims, and its numbers informed ours:
  2.1 m/s, acceleration 2.4/s, climbing out within 1 m of an edge.

---

## 3. The game

### 3.1 Pitch

A bear runs the post on a long, wild river. Every morning the post office hands it a pile of logs and a stack of
packages. It lashes together a raft, ties the cargo down and pushes off. Downstream wait the villages, cabins and
fishing camps whose post it carries, and between them the boulders, rapids, narrows and waterfalls that want
everything in the water.

The bear can only be in one place at a time. While it steers, nobody is minding the cargo. While it rescues a
parcel sliding off the stern, nobody is steering. Every run is a new river, with new contracts and new trouble.
What the bear earns buys better pieces and boons for the next morning.

### 3.2 A run

```
 Post office ──► Stretch 1 ──► Landing ──► Stretch 2 ──► Landing ──► ... ──► Stretch 5 ──► Harbour
 build raft,     river:        moor, shop,                                                  last
 take contracts  docks and     boons, new                                                   deliveries,
 (no clock)      hazards       contracts                                                    run summary
 07:00 ─────────────────────────── daylight runs out about 20:00 ─────────────────────────────►
```

- **Post office (start).** The bear builds its raft in the slipway from the starter pile and picks 3 of 5 offered
  contracts. Then it loads them, pulls the lever and slides into the river. The clock does not run while building
  here.
- **Stretches** (about 300 m, 1.5 to 2.5 minutes each). There are 5 in a full run, and the M4 prototype has 3. Each
  is a seeded chain of river segments ([3.5](#35-the-river)) with docks to deliver to and driftwood to catch.
- **Landings** sit between stretches, on a calm pool with a trading post. Here the bear:
  - moors;
  - buys pieces and items with coins;
  - picks **one of three boons**;
  - takes new contracts;
  - rebuilds the raft by hand.

  The clock runs, so lingering costs daylight.
- **The harbour** at the river mouth: the last deliveries, then the run summary.
- **The clock.** The run starts at 07:00. One game hour lasts 70 s, so dusk comes about 15 minutes in. After dark
  the river is harder to read (lanterns help), and arriving late still counts. The light moving from dawn to dusk
  over a run is also one of the game's best looks.

### 3.3 On the raft: a playful bear

The bear moves like a 3D platform hero, on a deck that drifts, turns and rocks ([5.4](#54-the-controller)):

- it runs with Featherless's snappy ground feel;
- it jumps higher the longer Jump is held;
- it long-jumps from a run;
- it ground-pounds, dives, hangs off edges and swims.

The moves are the fun, and they also do the work: a ground pound hammers a piece into its slot, and a dive catches
a package in mid-air.

| Verb | What it does |
|---|---|
| **Grab** | Pick up a package or piece, place it in a snap slot, drop it, or pull something floating aboard from the raft's edge. **In the air, Grab dives**: catch a package flying past, or belly-flop into the river. |
| **Throw** | Hold to aim (an arc appears and snaps onto a dock's basket in range), release to throw. |
| **Use** | Take or leave a station: the **tiller**, later the anchor and sail. Also tie up to and cast off from a dock post. |

**The tiller** is a stern sweep oar, not a rudder. A raft drifting at the river's speed has no water flowing past a
rudder, so a rudder could not steer it, but a sculled oar can. At the tiller:

- left/right pushes the stern sideways and turns the raft;
- forward rows ahead;
- back back-rows. Rafters do this to slow down against the current, which buys time before a hazard and is how
  you stop at a dock.

Turning authority falls as the raft grows, and a bigger blade (an upgrade) wins it back.

**Off the tiller the raft drifts.** It goes where the current takes it, slowly spinning in the shear. Every trip
away from the tiller is a bet: that parcel, or the rock coming up?

**Edges and water.**

- **Edges.** Walking slowly into an edge stops the bear, teetering. Pushing on, running or jumping takes it over.
  Slipping off with its paws near the deck catches the edge, and Jump climbs back up.
- **Swimming.** In the river the bear swims at 2 m/s relative to the water. Bear and raft both drift with the river,
  so swimming back is fair, and Jump within 1 m of the raft pops it back aboard.
- **Rescue.** If the bear is more than 40 m from the raft for 15 s, a heron drops it back aboard and keeps one
  random package as its fee. The bear never drowns.

### 3.4 The raft: health, cargo bay and speed in one grid

The raft is a grid of 1 m cells. The starter raft is 3 × 4, and the largest is 6 × 8. **Float pieces** fill cells,
**top pieces** sit on a float piece, and **edge pieces** hang on an outer side.

| Piece | Kind | Lift (kg) | Mass (kg) | HP | Notes |
|---|---|---|---|---|---|
| Log bundle | float | 140 | 45 | 60 | The basic piece. Drifts by as driftwood. |
| Barrel | float | 220 | 20 | 35 | Most lift. Bouncy against rocks. |
| Plank deck | float | 70 | 25 | 40 | Flat and grippy: cargo slides half as much. |
| Iron-banded log | float | 120 | 70 | 150 | Unlock. Heavy and tough. |
| Tiller | top, stern edge | | 15 | 80 | The steering station. One per raft. |
| Cargo net | top | | 5 | 30 | Holds up to 2 packages fast: they cannot slide or fall. |
| Bumper (tyre) | edge | | 10 | 60 | Halves rock damage to its cell. |
| Mast and sail | top | | 30 | 50 | Unlock. Speed with the wind behind you. Too tall for a low bridge. |
| Anchor | top | | 25 | 60 | Unlock. Use to stop dead in up to 4 m/s of current. |
| Lantern | top | | 5 | 20 | Lights 15 m of river at night. |

**Rules**

- **Placing.** A float piece snaps into any empty cell beside the raft (four neighbours). A top piece goes on a
  float cell, and a bumper on an outer edge. A ghost shows where it will snap.
- **Lift and load.** Lift minus load sets how high the raft floats. With less than 20 % lift to spare, waves wash
  over the deck and soak the cargo. Below zero the raft sinks.
- **Weight.** The bear (120 kg) and the cargo tilt the raft toward wherever they stand, and loose cargo slides
  downhill.
- **Damage.** A cell at 0 HP breaks free as a **loose piece** (with 60 % of its HP) that floats beside the raft.
  Anything no longer connected to the tiller's cell breaks free with it. Loose pieces and driftwood can be grabbed
  from the edge (1.5 m reach) or after jumping in, then placed again.
- **The run ends** when the raft sinks, or when it has fewer than 4 cells left.

### 3.5 The river

The generator chains segments from the run's seed. Real rivers keep their **discharge** (Q = width × depth × speed)
along their length, so each run picks one Q and the speed follows: narrows run fast and pools run slow, without a
hand-set speed per segment. On top of that:

- the water is fastest mid-channel;
- the outside of a bend is faster;
- eddies form behind boulders and inside bends, and docks sit in them;
- the flow parts around boulders as potential flow, so wakes look and act right.

| Segment | Length | Width | Speed | What is in it |
|---|---|---|---|---|
| Glide | 60–120 m | 20–40 m | 1.2–2 m/s | Docks, driftwood, calm water to patch the raft in |
| Bend | 50–100 m | 16–30 m | 2–3 m/s | A fast outside and an eddy inside |
| Rock garden | 40–80 m | 18–30 m | 2.5–3.5 m/s | Boulders to weave through, pillows, eddies |
| Rapids | 40–90 m | 10–18 m | 4–6 m/s | Standing waves that bounce the cargo, fallen trees (strainers) |
| Narrows | 30–60 m | 8–12 m | 4–5 m/s | Rock walls. A big raft barely fits. |
| Waterfall | a 2–5 m drop | | | Airtime, cargo jumps, a plunge pool |
| Fork | 100–250 m | two channels | | Choose fast and risky with better docks, or slow and safe |
| Landing | a pool | 40–60 m | 0.5–1 m/s | Between stretches: moor, shop, boons, contracts |

**Hazards** (the first three by M4, the rest in M5): boulders, strainers, low bridges (they knock off tall stacks
and masts), whirlpools (they spin the raft), beaver dams (they close one channel of a fork), and otters (they steal
packages that are not netted).

### 3.6 Packages and deliveries

| Package | Mass | Pay | Rule |
|---|---|---|---|
| Letters | 3 kg | 8 | Ruined after 2 s wet |
| Parcel | 12 kg | 15 | None |
| Fragile (jam jars, a vase) | 8 kg | 30 | Breaks on a hit over 4 m/s, so only a basket throw is safe |
| Heavy (an anvil, a stove) | 50 kg | 35 | Two paws, slow walk, cannot be thrown: you must moor |
| Perishable (fish, honey) | 10 kg | 25 | Pay drops 20 % a minute |
| Live (a crate of chickens) | 15 kg | 40 | It wobbles. Drop it and the chickens run loose on the deck. |
| Express (any of the above) | | × 1.5 | Must arrive before the next landing |

**Delivering**

- **Throw** while drifting past. A throw into the recipient's basket pays × 1.5, a throw onto the dock × 1, and a
  throw into the river loses the package. A parcel floats and can be fished out; letters cannot.
- **Moor.** Back-row into the dock's eddy, Use at the post to tie up (the raft holds), walk the package over, and
  Use again to cast off. Safe, but it costs daylight.
- Pay is multiplied by the package's condition (100 % minus damage).
- Recipients are bears too: the same model in other fur colours, with hats instead of the helmet. No new rigs.

### 3.7 Roguelike: different every run, better every run

**Random in each run** (all from the run's seed):

- the river: segment order, bends, forks, hazards, docks;
- the biomes: 3 of 6 in M5 (pine gorge, birch meadow, misty canyon, marsh, red-rock canyon, glacier valley).
  M1 to M4 use the pine gorge only;
- the weather: rain squalls, fog banks, tail- and headwinds, a dusk storm;
- the contracts on offer, the shop's stock and the boons offered;
- events: a stranded otter wanting a lift (it pays), a rival courier bear racing you, a toll bridge, a floating
  treasure crate.

**Boons** (pick 1 of 3 at each landing; 8 in M4, 20 or more in M5):

| Boon | Effect |
|---|---|
| Sticky Paws | Reach +60 % |
| Strong Arm | Throw range +40 % |
| Tar Pot | Pieces take 30 % less damage |
| Beaver Pal | Every cell regains 10 HP each stretch |
| Tailwind | Sail +40 % |
| Honey Rush | Bear speed +15 % |
| Double Lash | Nets hold 3 packages |
| Lucky Current | 50 % more driftwood and floating crates |

**Between runs**

- **Stamps.** Each run pays stamps, even a failed one:
  - 1 per delivery;
  - +1 per basket throw;
  - +2 per stretch passed;
  - +5 for reaching the harbour.

  The post office spends them on **unlocks**: new pieces in the shop pool, bigger starter piles, new boons, new
  river regions (sets of biomes), and helmet colours and stickers.
- **Postcards.** Each named recipient tells a small story over 3 to 5 postcards, collected across runs. It is a
  reason to visit that cabin again.
- **Records and seeds.** Best distance and best haul are kept. Every run has a seed (`?seed=` replays a river), and
  there is a daily seed.

**Why "one more run":**

- Runs are short: a full run takes 12 to 15 minutes, and most failures come at 4 to 8 minutes.
- The next unlock is always on screen with its progress bar.
- Every morning brings a new river and new contracts.
- The summary shows where you sank on a strip map of the river, and how close you came.

### 3.8 Controls

These are the first version's. Moves combine buttons as platform games do: Crouch then Jump while running is the
long jump, Crouch in the air the ground pound, Grab in the air the dive ([5.4](#54-the-controller)).

| Action | Keyboard | Gamepad |
|---|---|---|
| Move (camera-relative) | WASD / arrows | left stick |
| Jump (hold for height) | Space | A |
| Crouch | Shift | LT |
| Grab / place / drop; in the air, dive | E | X |
| Throw: hold to aim, release to throw | F | RT |
| Use: tiller, dock post, anchor | Q | B |
| At the tiller: turn / row / back-row; let go | A, D / W / S; Q or Space | left stick; B or A |
| Pause | Esc | Start |

Keyboard directions blend over 0.13 s, as Featherless's do, so turning with keys is smooth rather than snapping
between eight directions.

### 3.9 Camera

A river camera sits behind and above the raft:

- **Framing.** Pitched 38–48° down, 14–24 m away by raft size and speed. It looks 8–20 m ahead along the current,
  so the next hazard is always in view.
- **Turning.** It follows the river's direction through a critically damped spring and leans into bends.
- **Terrain.** It rises over high banks.
- **Other views.** At landings and the post office it comes closer for building. Near a dock it widens to frame the
  basket.
- **Shake.** Big hits shake it (a trauma model).

Bear movement is relative to the camera's yaw.

### 3.10 First-version numbers

All of these live in `src/sim/rules/` and are tuned with bots and the owner. The bear's movement numbers are in
[5.4](#54-the-controller).

| What | Value |
|---|---|
| The bear's weight on the deck | 120 kg |
| Reach / throw range | 1.5 m / 9 m. A full charge takes 0.5 s; aim snaps within 20°. |
| Rock damage to a cell | 4 × max(0, v − 1)² with v the impact speed in m/s: a 3 m/s knock does 16, a 5 m/s hit 64 |
| Starting coins | 20 |
| Shop prices | log 8, barrel 12, plank 6, net 10, bumper 10, lantern 8, anchor 20, sail 25 |
| Floating crate | 5–15 coins |
| Unlocks | 10–60 stamps each |
| Bot targets | The idle bot sinks within stretch 2 on at least 95 % of seeds. The helmsman reaches stretch 3 on at least 70 %. The courier reaches the harbour on 30–60 %. |

---

## 4. The look

### 4.1 Direction

**Stylized and softly lit: a diorama you could reach into.**

- **Shapes.** Clean, chunky and a little exaggerated (round boulders, fat logs, tall stylized pines), matching the
  bear's smooth, vertex-coloured forms.
- **Light.** Physically based, with HDR and a real sun and sky, so the water can be rich.
- **Colour.** Each biome has a palette and a grading LUT. Over a run the light moves from cool dawn to golden
  afternoon to a blue dusk.
- **Avoid:** noisy photo textures, outlines, flat unlit colour.
- **Mood references (for the feel, never to copy):** the soft light of *Tiny Glade*, the lively water of *Sea of
  Thieves*, the warmth of *A Short Hike*.

### 4.2 Water comes first

**One source of truth.** The river field in `src/sim/river/` gives the flow, depth, surface height and turbulence at
every point. The sim samples it for buoyancy and drag. The renderer bakes the same field into textures per chunk and
evaluates the same wave function in TSL. A test compares the two at sample points, so **what you see moving is what
moves the raft.**

| Feature | Technique | Tiers |
|---|---|---|
| Flow you can read | Two-phase flow-mapped normal maps at two scales. The flow map is baked from the river field. | all |
| Depth colour | Beer–Lambert absorption over the water's thickness along the view ray (scene depth minus surface depth), with absorption and scatter colours per biome: teal glacier melt, green forest river, brown marsh. | all |
| Refraction | The scene behind the water (`viewportSharedTexture`), offset by the normal and guarded by depth so nothing above the water bleeds in. The riverbed shows through the shallows. | all |
| Reflection | The sky environment (PMREM of the procedural sky, re-baked as the day moves) plus screen-space reflections of banks, trees, raft and bear, with Schlick Fresnel. | SSR on high and ultra |
| Sun glitter | GGX specular on the detail normals, picked up by bloom | all |
| Foam | Where the river says so: shores and rocks (from thickness), rapids and falls (baked turbulence), wakes (from the ripple sim). The foam texture is advected with the flow, and its edges are eroded by noise. | all |
| Wakes and splashes | A GPU height-field wave sim, 512² over 64 m, that follows the raft and is advected downstream. The raft's edges, oar strokes, the bear and packages hitting the water feed it. | 256² on medium, off on low |
| Rapids | Standing waves displaced in the vertex shader from the sim's own function, with choppy normals, translucent crests and spray | all |
| Waterfalls | A curtain mesh along the fall's parabola with a streaking flow texture, foam at the lip, foam and boil in the plunge pool, mist and droplets | all |
| Caustics | Animated caustics on the riverbed, rocks and sunken logs, fading with depth and masked by foam and shadow | high and ultra |
| Wet line | Anything that dips gets a darker, glossier band at the waterline. Splashed decks darken, then dry. | high and ultra |
| Shore blend | A soft fade where the water thins out on the banks, with no hard intersection lines | all |

**Starting points.** The three.js r187 examples already hold the building blocks:

- `webgpu_water`: `Water2Mesh`, a flow-mapped water;
- `webgpu_backdrop_water`: refraction and depth through `viewportSharedTexture` and `viewportDepthTexture`;
- `webgpu_compute_water`: height-field ripples;
- `webgpu_caustics` and the `webgpu_postprocessing_ssr_*` examples;
- `webgpu_sky`.

We write our own river material in TSL on `MeshPhysicalNodeMaterial`, so lights, shadows and the environment come
for free, borrowing from those examples. The ripple sim uses render-target ping-pong passes rather than compute
shaders, so the WebGL2 fallback runs the same code.

### 4.3 Light, sky and air

- **Sky.** A procedural sky (`SkyMesh`) with a cloud layer, a sun and a moon. The PMREM environment is re-baked from
  it as the day moves.
- **Tone mapping.** An HDR pipeline with AgX or Neutral tone mapping, chosen in M1 by comparing the gallery, and an
  exposure curve over the day.
- **Shadows.** Cascaded shadow maps (`CSMShadowNode`, 3–4 cascades) keep the raft's and bear's shadows crisp on the
  water and the banks, with a soft contact shadow under the raft.
- **Post** (`RenderPipeline`, r183 and later). A scene pass with MRT (colour, normals, metal/rough, depth), then:
  GTAO, SSR, bloom, height fog and aerial perspective, a grading LUT, tone mapping, and TRAA (FXAA on lower tiers).
- **Air.** Height fog in the valleys, distance haze tinted by the sky, and light shafts in the misty canyon.

### 4.4 The world

- **Terrain.** Height fields generated per chunk around the river field: banks, terraces, gorge cliffs.
  - Triplanar materials (rock, grass, moss, gravel, mud) with a wet band, and caustics under water.
  - Their detail comes from CC0 texture sets (Poly Haven, ambientCG). These are tinted toward the biome's palette
    and kept to low-frequency detail, so they read stylized rather than photographic.
  - Grass, reeds and flowers on the banks are instanced, with wind.
- **Boulders.** Noise-displaced icospheres with ambient occlusion baked into vertex colours. Their colliders come
  from the same seed.
- **Trees.** Stylized pines, birches and bushes, generated in code or by Blender scripts, instanced with wind sway in
  TSL. Distant ones get LODs and impostors.
- **Built things.** Docks, the post office, the trading posts and bridges are modular kits made by Blender scripts
  into GLB (scripted, so an agent can change them).
- **Life.** Birds crossing, fish jumping, fireflies at dusk, leaves drifting on the current.

### 4.5 The bear and props on screen

- **The bear** keeps its smooth vertex colours.
  - It gets a soft fur sheen and rim light, and darkens when wet after a dunk.
  - Its helmet is now a rafting helmet, tinted through the vertex alpha as in Shred Planet.
  - Foot IK keeps its paws on the rocking deck, and arm IK puts its hands on the tiller.
- **Raft pieces.** Chunky logs with bark, rope lashings, barrels with iron bands. At half HP they show cracks and
  loose lashings.
- **Packages.** Taped cardboard with a label showing the destination's icon. They go dark and saggy when wet.

### 4.6 Effects and sound

- **Water effects.** Splashes sized by the impact, spray off rapids, drips from anything lifted out of the water,
  splinters on hits.
- **Impact feedback.** A short hit-stop and camera shake on big hits.
- **Rewards.** A slow-motion beat on a basket throw, coins popping, a stamp thump on each delivery.
- **Water sound** sells the water:
  - separate layers for calm water, a fast current, rapids and falls, crossfaded by distance and turbulence;
  - wood creaks, splashes, paws on wood;
  - light acoustic music.

  The sounds are CC0 recordings, with procedural WebAudio noise beds where a seamless loop is easier to make than
  to find.

### 4.7 Quality tiers and budgets

| Tier | For | Water | Post | Shadows |
|---|---|---|---|---|
| Ultra | RTX 3080 class, 1440p | all features, full-resolution SSR | GTAO, SSR, bloom, TRAA | 4 × 2048 |
| High (default) | RTX 3060 class, 1080p | all features, half-resolution SSR | GTAO, SSR, bloom, TRAA | 3 × 2048 |
| Medium | older discrete GPUs | environment reflections only, 256² ripples | bloom, FXAA | 2 × 1024 |
| Low | the WebGL2 fallback | no ripples, simpler foam, no caustics | FXAA | 1 × 1024 |

**Budgets** (high, 1080p, measured on the dev machine's RTX 3080):

- 95th-percentile frame time at most 8 ms, so weaker GPUs still hold 60 fps;
- sim tick at most 2 ms;
- at most 400 draw calls and 2 M triangles;
- download at most 25 MB before the first frame.

The tier is picked from GPU timings in the first 3 s, and `?quality=` overrides it.

### 4.8 How we know it looks great

- **The owner approves the look** at three gates: M1 (water), M4 (first playable) and M6, from the look gallery and
  a live build.
- **The look gallery** ([7.6](#76-the-look-gallery)) renders fixed shots: camera, seed, time and weather. Approved
  shots become the bar, and every visual change shows before and after.
- **`docs/LOOK.md`** keeps the direction, the palettes, the shot list and the approved pictures.

---

## 5. The bear: model, animations, controller

### 5.1 The model

We build our own `public/models/bear.glb` from Triband-gamejam's `art/bear/src/BearGeneric.fbx`. The scripts take
the source paths; Featherless's files are never copied into this repo.

- Same skeleton contract and rest pose as Shred Planet's bear, including its re-seated head. The `Skateboard`
  bone goes, leaving 18 bones.
- Same mesh rules: one skinned mesh, at most 4 weights, vertex colours, and helmet alpha for tinting.
- A different set of clips: Featherless's on-foot clips and clips we script, instead of the skate takes
  ([5.2](#52-the-animations)).
- Recipients use the same file with the helmet removed (a flag in the build) and recoloured at runtime.

### 5.2 The animations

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
| Walking and running | Walk at 1 m/s, Run_Moderate_02 at 2.5 and 4 m/s, Run_Fast_03 at 5.5 m/s, blended by speed as Featherless does ([5.5](#55-the-animation-runtime)) | Featherless |
| A heavy load | Sneak_01 on the legs | Featherless |
| Carrying | Hands_Hold_Up for both paws held high; a low one-paw carry | Featherless; script |
| Jumping | Jump (take-off), Falling, Jump_Landing_Idle and Jump_Landing_Run; Landing_Medium after a long fall | Featherless |
| Long jump, ground pound, dive, belly slide | A stretched leap, a tuck and spin, a slam, a dive and a belly slide. Slide_Fast rolls out of a slide, and Landing_Medium is the pound's squash. | script; Featherless |
| Skidding | A lean-back skid | script |
| Hanging from an edge | Ledge_Wall_Idle to hang, Ledge_Wall_Move to shimmy, Climb_Low and Climb_High to climb up. The climbs carry root motion ([5.3](#53-the-retarget-pipeline)). | Featherless |
| Teetering at an edge | Idle_Ledge_Transition into Walk_Balance | Featherless |
| Wading near the banks | Walk_Wade_Max and Walk_Wade_Max_Idle | Featherless |
| Swimming | Crawl, levelled out in the water: a bear's doggy paddle. Walk_Wade_Max_Idle treads water. Featherless's `lagoon` web prototype also swims with Featherless clips, Crawl among them. | Featherless |
| Climbing aboard | Climb_Low | Featherless |
| At the tiller | Paws on the oar by IK, the spine turned with the sweep, legs braced in Sneak_Idle | procedural; Featherless |
| Picking up, putting down | A quick reach: the hips dip and the paws go to the item by IK, in 0.25 s | procedural |
| Throwing | Wind-up, release (on the throw event) and follow-through | script |
| Knocked over | A fall and a get-up | script |
| Splashed by a wave | Spray_Reaction_01 or Spray_Reaction_02 | Featherless |
| Deliveries | Celebrate_01 after a basket throw, Wave to recipients (upper body only), Dance_01 at the harbour, Dialogue_Nod and Dialogue_Shake at the post office | Featherless |

**Scripted clips** are keyed by Python in the bear build (`art/bear/clips/*.py`): a few strong poses per clip on the
bear's 18 bones, with eased curves. An agent edits them like code and checks them on the build's contact sheets. The
list: the low carry, long jump, ground-pound tuck and slam, dive, belly slide, skid, throw, and the fall and get-up.

### 5.3 The retarget pipeline

`art/bear/build_bear.py`, adapted from Triband-gamejam's, runs headless Blender 5.1 and is deterministic:

1. Import the bear, Featherless's Sasquatch rig and the animation files the clip manifest lists. The paths come in
   as arguments and are never copied into this repo.
2. For each clip and frame:
   - turn each bear bone by its Sasquatch bone's world-space turn away from the T-pose;
   - solve the hips so each leg is as extended as the Sasquatch's same leg;
   - put each ankle on the Sasquatch's with two-bone leg IK, so the feet land where the Sasquatch's land and
     Featherless's playback speeds keep matching the stride;
   - keep the soles above the ground.
3. Key the scripted clips ([5.2](#52-the-animations)) in the same build, so every clip lives in one GLB and the
   runtime treats them alike.
4. For the two climbs, which move the body, write the root's path over time to `src/sim/rules/climbs.json` and
   export the clips in place. The sim moves the bear along that path while the clip plays, so the paws stay on the
   edge and the sim stays the only authority on where the bear is.
5. Export glTF with every frame kept, then compress it with gltf-transform.

`art/bear/verify.mjs` (extended) checks:

- the bone list, clip names and durations against the clip manifest;
- foot sliding for each locomotion clip at its matching speed;
- soles on the ground at rest;
- the face direction.

It also renders a contact sheet per clip for the owner and for agents to look at.

### 5.4 The controller

Our own controller, made for a bear on a raft: it runs like Featherless's Sasquatch and jumps like a platform hero.
It is pure TypeScript in `src/sim/bear/`, steps at 50 Hz with the rest of the sim, and is deterministic. Featherless
supplies the targets for how running should feel, not the code.

**The body**

- **A kinematic capsule** (0.35 m radius, 1.5 m tall), moved by Rapier's character controller. It slides along
  walls, steps up 0.3 m, snaps to the ground within 0.2 m, and walks on slopes up to 30°. It slides down anything
  steeper, so a raft listing past 30° throws everything to its low side, bear included.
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
  place to be when the rocks come.
- **Its weight presses the raft.** The bear pushes on the deck under its paws with 120 kg at real gravity (its own
  jump gravity is a feel number and does not count). Take-offs and landings push with their impulse. So the raft
  dips where the bear stands and bobs when it jumps, and a ground pound dunks that corner. Packages it runs into
  get pushed.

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
| Swim | deep water | Over 1.1 m deep the bear swims at 2 m/s relative to the water. Jump hops; within 1 m of the raft or a dock, Jump climbs out. In the shallows it wades at half speed. |
| Carry | Grab | Heavy packages take both paws: speed × 0.6, as Featherless's burden, and no jumping. With anything else the bear jumps 80 % as high and cannot long-jump or dive. Grab in the air drops what it holds. |
| Throw | Throw | On the ground or in the air ([3.3](#33-on-the-raft-a-playful-bear)). |
| Stations | Use | The bear steps to the tiller's grip in 0.3 s, and the stick works the oar. Use or Jump lets go. |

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

**One tick, for each bear:**

1. Read its `InputFrame`.
2. Re-place it on its ground (that body's motion over the last physics step), then apply any jolt.
3. Pick its state (ground, air, long jump, pound, dive, slide, hang, climb, swim, station, stunned) and work out the
   velocity it wants.
4. Move the capsule through the character controller, and find the new ground.
5. Push the ground with the bear's weight and impulses, and push the packages it bumps.
6. Write its part of the snapshot: position, facing, velocity relative to the ground, state and time in it, carry
   style, and events (took off, landed, pounded, dove, caught, splashed) for animation and sound.

Then Rapier steps the world.

**Each state is a small module** in `src/sim/bear/states/` with enter, tick and exit, and one table in one file
holds every transition. An agent can read the whole moveset in two places.

### 5.5 The animation runtime

The sim decides what the bear does, and `src/render/bear/` decides how that looks. Nothing flows back, so animation
can never break determinism. The climbs are the one place a clip shapes movement, and they do it through baked data
the sim reads ([5.3](#53-the-retarget-pipeline)).

**What the sim hands over**, for each bear and tick:

- its state and the time in it;
- speed and vertical speed relative to the ground, facing and turn rate;
- carry style (none, low, high, heavy) and the throw's aim (0–1);
- the tiller's sweep angle and the water depth;
- the tick's events.

**Layers.** three's `AnimationMixer` has no avatar masks, so the build splits each clip by bone into parts: legs
and hips, spine and head, and each arm. Each part is its own action with its own weight, which gives the layers
Featherless's animator has:

- **Body:** idle, locomotion, air, swim, hang, climb, stunned.
  - Locomotion is Featherless's speed-matched blend: Walk at 1 m/s, Run_Moderate_02 at 2.5 and 4 m/s and
    Run_Fast_03 at 5.5 m/s, played at 0.7, 0.3, 0.3 and 0.22 times the speed in m/s.
  - Neighbouring clips keep their phases in step, as Unity's blend does.
  - The rates are a start: the foot-slide check tunes them for the bear's shorter legs.
- **Arms:** the carry poses take over the arm tracks in 0.25 s, as Featherless's hold layers do. The reach and the
  throw play here, so the legs keep running.
- **Legs:** a heavy load blends in Sneak_01 at 0.55 times the speed, up to a weight of 0.8 reached at 0.6 m/s, as
  Featherless's burdened walk does.
- **One-shots** over the rest: celebrate, wave (upper body), spray reaction, the landing squash.

Crossfades start at 0.1 s into and out of the air and 0.2 s elsewhere, and are tuned on filmstrips. The speed that
drives the blend is smoothed, as Featherless smooths it.

**Procedural layers** run after the mixer, in this order. Each frame first puts back the clip pose, because three's
mixer only writes bones whose value changed (a Shred Planet lesson).

1. **Squash and stretch** on take-off, landing and the ground pound: the cartoon snap that makes the moves read from
   the river camera.
2. **Lean and bank** into acceleration and turns, starting from Featherless's lean values.
3. **In the water** the body levels out for the paddle and bobs with the surface.
4. **Foot IK**: two-bone legs and a pelvis drop put the paws on the round, rocking logs rather than on the flat
   collider the capsule walks on.
5. **Arm IK**: paws on the tiller's grip (the spine turns with the sweep, so steering reads from far away), on a
   carried package, on the edge while hanging.
6. **Head look**: at the throw's target, at the next hazard from the tiller, at a package flying past.

**Recipients** reuse the skeleton, the clips and this runtime with their own idle and wave, and dispose their
skeletons when they leave.

---

## 6. Technology and architecture

### 6.1 Stack

| Part | Choice | Why |
|---|---|---|
| Language | TypeScript 7, strict | Types are the agents' guard rails. Shred Planet uses the same. |
| Renderer | three.js 0.187 with `WebGPURenderer` and TSL. The WebGL2 backend is the fallback, from the same shaders. | The highest water ceiling on the web today. TSL compiles to WGSL and GLSL. Agents know three.js best, and the bear pipeline already targets it. |
| Physics | `@dimforge/rapier3d-deterministic-compat` 0.21 | Rigid bodies, a compound raft, cargo stacks, CCD for throws. Bit-for-bit deterministic in Node and in the browser. |
| Dev server and build | Vite 8 | Hot reload and multi-page dev labs |
| Tests | Vitest 5 | Fast Node tests for the sim |
| Browser automation | playwright-core 1.66 with the installed Chrome or Edge | No browser download. What Shred Planet uses. |
| Assets | Blender 5.1 (background Python), glTF/GLB, gltf-transform | Scripted builds an agent can rerun and change |
| UI | DOM and CSS over the canvas | Agents can query and assert the text |
| Audio | WebAudio through three's `AudioListener` | |

**Why WebGPU, when Shred Planet stayed on WebGL.** Several water rows of [4.2](#42-water-comes-first) are
ready-made nodes in WebGPU's pipeline: SSR, GTAO, TRAA, backdrop refraction and cascaded shadows. They cost hand
work on WebGL. TSL also gives one shader source for both backends. The risk is a younger renderer. If it blocks us
in M0 or M1 (capturing frames in tests, a missing feature), we drop to `WebGLRenderer` and GLSL, and only
`src/render/` changes, because the sim never touches the renderer.

**Considered and not chosen**

- **Babylon.js.** Very capable, but the team's web pipeline and the bear target three.js, and agents have seen far
  more three.js.
- **Unity's web export.** It would reuse the controller as is, but brings back the editor: editor-bound iteration,
  slow builds and heavy downloads. Agents move far faster in a plain web codebase.
- **Godot's web export.** It has only the WebGL2 compatibility renderer on the web, a lower ceiling for the water.
- **PlayCanvas.** It is editor-first.

### 6.2 Layout

```
CLAUDE.md, AGENTS.md            what every agent reads first (AGENTS.md points to CLAUDE.md)
docs/                           ARCHITECTURE (the contract), GAME-DESIGN, LOOK, PLAYTESTING, ASSETS, BEAR,
                                DECISIONS, this plan
art/bear/                       build_bear.py, clips.json (the clip manifest), clips/ (scripted clips),
                                verify.mjs, renders/
art/kits/                       Blender scripts for raft pieces, packages, docks, buildings
public/models, textures, audio  built assets only (each with a line in docs/ASSETS.md)
src/sim/                        pure TypeScript: no DOM, no three.js; runs in Node and the browser
  core/                         fixed step, seeded RNG streams, math, event log, state hash
  river/                        generator, field (flow, depth, height, turbulence), chunks
  physics/                      Rapier world, buoyancy and drag, colliders from the field
  raft/                         grid, pieces, lift and load, damage, connectivity, building
  bear/                         the controller and its moves (states/), swimming, stations, carrying, throwing
  cargo/                        packages, nets, conditions
  run/                          run phases, contracts, docks, landings, economy, boons, events, meta
  rules/                        every gameplay number
  scenarios/                    named starting situations
  input.ts, observe.ts, replay.ts
src/render/                     three.js: renderer, pipeline, quality, sky, water/, terrain/, vegetation/,
                                raft/, bear/, cargo/, fx/, camera
src/ui/, src/audio/, src/debug/ HUD and menus (DOM), sound, the window.__rp debug API
dev/                            water.html, bear.html, raft.html, river.html, hud.html
tools/                          sim, balance, playtest, session (rp), shots, smoke, checks, mcp (optional)
```

### 6.3 Sim rules

- **Fixed step.** 50 Hz (0.02 s), the same as Featherless, so its feel numbers carry over directly. Rendering
  interpolates between ticks at the display's rate.
- **Deterministic:**
  - seeded RNG streams (river, events, loot, bots);
  - no `Math.random`, `Date` or `performance.now` in `src/sim` (a check script fails the build);
  - inputs applied per tick, and Rapier's deterministic build.
  - The world's gameplay parts are generated synchronously from the seed. Only meshes stream in a worker, and they
    are render-only.
  - Node and Chrome both run V8, so the same code gives the same bits in both.
- **A run is a file:** version, seed and input log. Replays and bug reports are just that file. A state hash every
  second makes divergence easy to find.
- **Co-op-ready.**
  - The sim holds a list of bears, each with its own `InputFrame` per tick.
  - Observations are per bear.
  - A station is claimed by one bear at a time.
  - The camera frames a set of targets.

  The prototype has one bear, but nothing assumes it.
- **Frames:**
  - the world frame;
  - the raft's frame, which the bear walks in while it is aboard;
  - the river frame (arc length s, offset d), used for generating the river and by the bots.

### 6.4 Physics

- **Raft.** One dynamic Rapier body with one collider per cell: a flat-topped box, so the bear walks smoothly over
  logs whose roundness is only drawn. Adding or losing a cell updates the mass, and a broken cell becomes its own
  body.
- **Buoyancy and drag per cell.**
  - The submerged volume, from the cell's bottom against the field's water height at that cell, lifts at the
    cell's centre.
  - Quadratic drag acts on the velocity relative to the field's flow, separately along and across.
  - Where a waterfall drops the water away, the raft simply flies.
- **Tiller.** Thrust and yaw torque at the stern, from the bear's input.
- **Rocks and banks.** Static colliders built from the field: balls or convex hulls for boulders, capsules along
  the banks. Contact-force events turn into damage on the cell that was hit.
- **Packages.** Dynamic boxes with friction on the deck. Nets hold them with fixed joints, and CCD is on while
  they are thrown.
- **Everything afloat** (driftwood, loose pieces, lost packages) uses the same buoyancy and drag, so it drifts the
  way the river says.
- **The bear** is a kinematic capsule that rides whatever it stands on in that body's frame, and presses the deck
  with its weight ([5.4](#54-the-controller)).

### 6.5 The river field

- **The generator** makes:
  - a centreline spline parameterised by arc length s;
  - width w(s), a depth profile, bed height and the run's discharge Q.

  It bakes them into river-space grids (0.5 m along, 0.25–0.5 m across) holding flow (two values), depth, base
  surface height, turbulence, a foam source and an obstacle distance field.
- **Surface height** is h(x, z, t) = base(s) + standing waves in rapids + bumps over rocks + small travelling
  waves. It is one function written twice, in TypeScript and in TSL, from one parameter table, and a parity test
  guards it.
- **World to river coordinates** by projecting onto the centreline, with a cached segment search.

### 6.6 Rendering structure

`src/render/` mirrors the sim: views for river chunks, terrain, raft, bear, packages and effects. It reads a
snapshot each frame and interpolates, and it never writes to the sim. River and terrain meshes for chunks ahead of
the raft are built in a Web Worker and thrown away behind it.

### 6.7 Save data, UI and audio

- **Save data.** Meta progression is versioned JSON in `localStorage`, with a migration function. It can be
  exported and imported, which tests use.
- **UI.** The HUD and menus are DOM. Every HUD state has a page in `dev/hud.html`.
- **Audio.** WebAudio, with positional water layers following the field's turbulence.

---

## 7. The agent environment

### 7.1 Principles

1. **Everything runs from the command line.** No GUI tool is ever in the loop.
2. **One truth.** Gameplay is the deterministic `src/sim`. The renderer only shows it.
3. **Everything can be reproduced.** A seed, a scenario and an input log bring back any moment.
4. **Fast loops:**
   - unit tests and headless runs take seconds;
   - a browser playtest takes at most 90 s;
   - the dev pages reload instantly.
5. **Output an agent can use.** One summary line, then JSON, then pictures to look at (contact sheets,
   filmstrips, diffs).
6. **Feel and look as numbers** where that is possible, and as owner-approved reference pictures where it is not.
7. **The docs are the contract.** `CLAUDE.md` and `docs/ARCHITECTURE.md` say where things go and what must be run.

### 7.2 Commands

| Command | What it does |
|---|---|
| `npm run dev` | The game at `localhost:5173` (URL parameters in [7.8](#78-debug-api-and-url-parameters)) and the dev pages |
| `npm run typecheck` / `npm test` / `npm run build` | The usual |
| `npm run sim -- --seed 7 --bot courier` | One headless run: a summary line and `runs/<seed>-<bot>.json` |
| `npm run balance -- --seeds 1-300` | Outcome tables per bot against the targets in `docs/GAME-DESIGN.md` (`--quick`: 40 seeds) |
| `npm run playtest -- --seed 7 --bot courier` | A browser run with screenshots, sheets, performance and errors |
| `npm run session` + `npm run rp -- <cmd>` | An interactive session an agent drives ([7.5](#75-sessions-an-agent-plays)) |
| `npm run shots [-- --compare]` | The look gallery, and before/after diffs against the approved shots |
| `npm run smoke` | Every page on WebGPU and on WebGL2: it loads, renders a frame that is not black, and logs no console errors |
| `npm run art:bear` / `npm run verify:bear` | Build and check the bear (needs Blender 5.1 and the Featherless folder) |
| `npm run check` | What every agent runs before calling work done: typecheck, tests, determinism, build, smoke |

### 7.3 Headless runs and bots

- **`npm run sim`** prints a line such as
  `seed 7 courier: harbour 19:12, 9/11 delivered, 3 pieces lost, 412 coins, hash 9f3c…`. It also writes the run's
  event timeline as JSON.
- **Bots press the same `InputFrame` a player does**: move vector, jump, crouch, grab, throw (with an aim), use.
  They see the world through the typed `Observation` API: bear, raft and cells, the hazards in the next 80 m,
  packages, docks, clock and events.
- **The bots:**

  | Bot | What it does |
  |---|---|
  | idle | Does nothing. It proves the river is dangerous. |
  | helmsman | Stays at the tiller and steers a safe line through the hazards ahead. |
  | courier | The helmsman, plus it leaves the tiller in safe moments to throw at docks, net cargo, catch driftwood and patch holes. It builds from a template at landings. |
  | chaos | Random inputs, to find crashes and stuck states. |

- **`npm run balance`** compares the outcomes with the targets in [3.10](#310-first-version-numbers) and fails if a
  rules change moves them out of range.

### 7.4 Browser playtests

`npm run playtest -- --seed 7 --bot courier` launches the installed Chrome through playwright-core, headless.

This was checked on 2026-12-11 on the dev machine, with playwright-core 1.66 and no extra flags. Headless Chrome
gets the RTX 3080 for both backends:

- WebGPU on a hardware adapter (NVIDIA Ampere, not the fallback), with `timestamp-query`;
- WebGL2 through ANGLE and Direct3D 11.

Performance budgets are measured with `--perf`, in a headed window placed off-screen, because headless frame
pacing differs. The bot plays at real speed, or with `--speed 4`, which renders every fourth tick.

It writes `playtests/<date>-<seed>/`:

- `report.md`: the summary, frame-time percentiles, console errors and the events;
- `shots/*.png`: every 10 s and at each event (a hit, a delivery, a fall in, a waterfall, a landing);
- `contact.png`: every shot on one sheet with captions, so one picture shows the whole run;
- `filmstrip-*.png`: 8 frames, 100 ms apart, around events, for checking motion and animation.

It fails on console errors, WebGPU validation errors, a black or frozen frame, or a budget overrun.

### 7.5 Sessions: an agent plays

`npm run session` starts Chrome with the game paused and a local control server. `npm run rp -- <command>` talks to
it and answers in JSON:

| Command | What it does |
|---|---|
| `rp reset --seed 7 --scenario dock-throw` | Start over from a seed, optionally from a named scenario |
| `rp act --move 0,1 --ticks 50 --shot` | Hold that input for exactly 50 ticks, then return the state summary and a screenshot path. `--jump`, `--crouch`, `--grab`, `--throw 0.8` and `--use` add buttons. |
| `rp state` | The current state summary |
| `rp shot --camera hero\|top\|follow\|bear` | A screenshot from a chosen camera |
| `rp tune bear.runSpeed=5` | Change a tuning value without touching code |
| `rp replay save <name>` / `rp replay load <name>` | Keep or restore a replay |
| `rp eval '<js>'` | An escape hatch |

This is how an agent plays to explore ("can I make that dock from the tiller side?"), reproduces a bug, and judges
feel from filmstrips. An optional MCP server in `tools/mcp` offers the same calls as tools.

### 7.6 The look gallery

- **`npm run shots`** renders the shot list in `docs/LOOK.md`, each with a fixed seed, time, weather and camera, to
  `shots/current/` plus one gallery sheet.
- **`--compare`** builds side-by-side and diff sheets against `shots/approved/`, with a tolerance, since GPUs are
  not bit-exact.
- **Approving a new picture** is the owner's call, or an agent's when the owner has said so.

### 7.7 Dev pages and scenarios

- **`dev/water.html`** is the water lab: the sample river with sliders for every water value, the times of day and
  the quality tiers.
- **`dev/bear.html`** is the bear's playground: steps, boxes and docks at several heights, a pool to swim in,
  packages to catch, a drifting, turning, rocking platform that stands in for the raft, and an animation viewer.
- **`dev/raft.html`** is a pool with a raft, cargo and the builder.
- **`dev/river.html`** is a top-down map of a seed: segments, forks, docks and flow arrows.
- **`dev/hud.html`** shows every HUD state.
- **Scenarios** (`src/sim/scenarios/*.ts`) are named, hand-made starting situations: `dock-throw`, `rapids-entry`,
  `waterfall`, `rock-hit`, `build-at-landing`, `fall-in-swim-back`, `long-jump-to-dock`, `overload`. Tests,
  playtests, sessions and dev pages all share them (`?scenario=waterfall`).

### 7.8 Debug API and URL parameters

- **`window.__rp`** is in every build, as Shred Planet's `__game` is, so the deployed build can be playtested too:
  - `observe()`, `step(n, input)`, `pause()`, `resume()`;
  - `reset(seed, scenario)`, `setTime()`, `setWeather()`;
  - `camera(name)`, `tune(key, value)`;
  - `metrics()`: fps, GPU milliseconds from timestamp queries, draw calls, triangles, heap, live geometries and
    textures;
  - `hash()`, `record()`, `play(replay)`, and the last errors.
- **URL parameters:** `?seed`, `?scenario`, `?bot`, `?quality`, `?backend=webgpu|webgl`, `?paused`, `?speed`,
  `?time`, `?weather`, `?debug`, `?record`.
- **The debug menu** (backquote) uses Shred Planet's tuning-registry pattern:
  - sliders for every value in `src/sim/rules` and the look;
  - a dot on each changed value;
  - **Copy changes**, which gives JSON an agent writes back into the code.

  It is how the owner tunes feel by hand at the gates, and hands the result to an agent.
- **three's own `Inspector` addon** (r187) opens with `?debug=render` for per-pass GPU timings and render
  targets: the first place to look when a frame goes over budget.
- **Test servers** run Vite with hot reload and the file watcher off. Another agent saving a file must not reload a
  page mid-run.

### 7.9 Tests that guard the game

| Kind | What it checks |
|---|---|
| Unit (Node) | Rules; river generator invariants (width, curvature, every dock reachable); the field (constant discharge, flow direction); raft lift and load, connectivity and breaking; cargo; economy; boons |
| Determinism | The same seed and inputs give the same hashes twice in Node, and the same in Node as in Chrome |
| Controller | The numbers in [5.4](#54-the-controller), within tolerance: reaching run speed, stopping, turning, jump heights and airtimes, the long jump's distance, the coyote and buffer windows. A bear standing on a drifting, turning, rocking raft moves less than 1 cm across it in 10 s. A bear jumping straight up from a raft in a steady current lands within 0.1 m of where it took off. Scripted inputs make the long jump from raft to dock and the dive catch. |
| Animation | The `bear.glb` contract, foot sliding per locomotion clip at its speed, soles on the ground at rest |
| Water parity | CPU and GPU surface height and flow agree at 64 points (in the browser) |
| Smoke | Every page on both backends. Screenshots are asserted on (enough distinct colours and brightness spread, so a black, blank or flat frame fails), not just saved. |
| Restarts | Five runs in a row grow the heap by at most 8 MB after a forced GC (CDP) and leave no geometries, textures or skeletons behind. A roguelike restarts all the time. |
| Performance | The budgets, measured in playtests |
| Replays | Recorded owner runs replay to the same outcomes, and are re-recorded when the rules change on purpose |

### 7.10 Docs written for agents

| Doc | What it holds |
|---|---|
| `CLAUDE.md` (and `AGENTS.md` pointing to it) | Commands, rules, the definition of done |
| `docs/ARCHITECTURE.md` | The contract: layout, frames, sim rules, determinism, where each thing goes |
| `docs/GAME-DESIGN.md` | The design with its numbers. The numbers themselves live in `src/sim/rules`. |
| `docs/LOOK.md` | The art direction, palettes, shot list and approved shots |
| `docs/PLAYTESTING.md` | How to playtest as an agent, and what to look for in pictures: clipping, seams at chunk edges, popping foam, missing shadows, wrong scale, overlapping HUD |
| `docs/ASSETS.md` | Every asset, its origin and its licence |
| `docs/BEAR.md` | The moveset with its states and numbers, Featherless's reference values beside them, the clip list with each clip's origin, and how the bear is built |
| `docs/DECISIONS.md` | The owner's decisions, dated |

**Definition of done** (in `CLAUDE.md`):

- `npm run check` passes;
- for a visual change, the agent has looked at `npm run shots -- --compare` and shows before and after;
- for a gameplay change, it has run `npm run balance -- --quick`;
- it says plainly what it could not verify.

### 7.11 CI and deploy

- **GitHub Actions** runs the typecheck, tests, build and the quick balance, and deploys to GitHub Pages from
  `main`, as Shred Planet does.
- **GPU-bound checks** (WebGPU smoke, playtests, shots, performance) run on the dev machine (RTX 3080). CI runs the
  smoke test on WebGL2 with SwiftShader at low quality.

---

## 8. Milestones

Every milestone ends with `npm run check` passing and a short report with pictures. An owner gate means the owner
plays or looks at a build and says go, or says what to change.

### M0: Foundation and harness

**Build:**

- the scaffold (Vite, TypeScript, Vitest, the two tsconfigs that keep `src/sim` free of DOM and three.js) and the
  docs from [7.10](#710-docs-written-for-agents);
- the fixed-step loop, RNG streams, the state hash, `InputFrame` and `Observation`;
- the `RiverField` interface with a hand-made sample river;
- a placeholder box raft drifting on it in Rapier;
- `window.__rp`, `sim`, `playtest` (with the contact sheet), `session` and `rp`, `smoke`, the checks, and CI.

**Done when:**

- `npm run sim -- --seed 1` gives the same hash twice, and the same in Chrome;
- `npm run playtest -- --seed 1` writes a report with a contact sheet;
- `npm run smoke` passes on both backends.

### M1: The water lab (parallel A)

**Build:** `dev/water.html` on the sample river: a bend, a rock garden, rapids, a 3 m waterfall and a pool with a
dock. It has every row of [4.2](#42-water-comes-first) on all tiers, plus the sky, time of day, shadows, the post
pipeline, the riverbed terrain with caustics, and a first pass of trees and rocks.

**Done when:**

- the look gallery (12 shots at 3 times of day) is done;
- the parity test passes;
- the high tier holds its budget on the RTX 3080;
- the WebGL2 fallback looks acceptable.

**Owner gate: the water looks great.**

### M2: The bear (parallel B)

**Build:**

- the retarget build and verify script ([5.3](#53-the-retarget-pipeline));
- the controller and every move in [5.4](#54-the-controller), with `docs/BEAR.md`;
- the animation runtime ([5.5](#55-the-animation-runtime));
- `dev/bear.html`, the playground with the rocking platform.

**Done when:**

- `verify:bear` passes, foot sliding included;
- the controller tests pass, riding and jumping on the moving raft included;
- there are filmstrips of every move and state.

**Owner gate: the bear is fun to move.** It runs like Featherless's Sasquatch and jumps like a platform hero.

### M3a: River and raft sim (parallel C)

**Build:**

- the river generator with every segment type of [3.5](#35-the-river), behind the same `RiverField` interface;
- `dev/river.html`;
- the raft grid with pieces, buoyancy, drag, the tiller, damage and breaking;
- cargo with nets;
- floating driftwood;
- the idle and helmsman bots;
- `npm run balance`.

All headless, with box stand-ins.

**Done when:**

- the generator invariants pass over 1,000 seeds;
- the helmsman gets through 1 km on at least 80 % of seeds and the idle bot does not;
- determinism holds.

### M3b: The raft on the river

**Build:**

- M1's look and M2's bear on M3a's sim;
- streaming chunks with terrain and trees;
- building by hand (carry, ghost, snap) at a slipway and from driftwood;
- falling in, swimming back and climbing aboard;
- the river camera.

**Done when:** browser playtests of the helmsman across 10 seeds show no seams, popping or errors, and stay within
budget.

### M4: The first playable loop

**Build:**

- the run's phases: post office, 3 stretches, landings, harbour;
- docks with throwing and mooring;
- letters, parcels and fragile packages;
- contracts, coins, the shop and 8 boons;
- the clock and daylight;
- failure and the summary;
- stamps with 6 unlocks;
- HUD and menus;
- the first audio pass;
- the courier bot.

**Done when:**

- the courier reaches the harbour on 30–60 % of seeds;
- the idle and helmsman targets hold;
- a full run plays without errors.

**Owner gate: a full run is fun.**

### M5: Roguelike variety

**Build:**

- 5 stretches;
- forks;
- 4 to 6 biomes;
- weather;
- events;
- the rest of the hazards, pieces, packages and 20 or more boons;
- postcards and the daily seed;
- a balance pass over 300 seeds.

**Done when:** the balance report meets its targets and the gallery covers every biome.

### M6: Polish and deploy

**Build:**

- juice and effects;
- the title screen and post office hub;
- loading;
- settings (quality, volume, key rebinding);
- full gamepad support;
- performance passes;
- the GitHub Pages deploy.

**Done when:** every check and budget passes and a deployed link works.

**Owner gate: the prototype proves the vision.**

---

## 9. Risks

| Risk | What we do about it |
|---|---|
| The retarget looks wrong on the bear's shorter legs, or the feet slide | Reuse Shred Planet's proven retarget. Automated foot-sliding and contact checks, contact sheets, the owner gate in M2. |
| The bear does not feel good: running loses Featherless's snap, or jumping feels floaty or unfair on a rocking raft | The feel targets as tests ([5.4](#54-the-controller)), the same 50 Hz step, riding in the ground's frame, the playground page, the debug menu for tuning by hand, filmstrips, and the owner gate in M2. |
| Rapier's character controller misbehaves on a moving, tilting deck | The bear rides in the deck's frame, so the controller only resolves the bear's own steps. If it still jitters, we write our own shape-cast mover behind the same interface. |
| Scripted clips look stiff next to Featherless's | Few, strong poses with eased timing, squash and stretch, filmstrips and the owner gate. If one stays weak, the owner can clear a Camper or Mixamo clip for it ([5.2](#52-the-animations)). |
| Determinism breaks (async streaming, physics) | Gameplay generation is synchronous and only meshes stream. Rapier's deterministic build. Hash tests in Node and Chrome. |
| Headless Chrome has no GPU | Checked: on the dev machine headless Chrome has hardware WebGPU and WebGL2 ([7.4](#74-browser-playtests)). Other machines and CI may not, so the WebGL2 fallback is tested and CI uses SwiftShader. |
| `WebGPURenderer` and TSL are younger than WebGL, with API changes between releases and long first shader compiles | Pin three at 0.187. Warm shaders with `compileAsync` behind the loading screen. If they block M0 or M1, fall back to `WebGLRenderer`, a change confined to `src/render/`. |
| The water costs too much | Quality tiers, budgets measured in every playtest, the ripple sim and SSR scaled per tier. |
| Cargo jitters on a rocking raft | Solver iterations, nets as joints, sleeping thresholds, CCD for throws, and a test that resting cargo on calm water stays put for 60 s. |
| Agents cannot judge looks | Owner gates, approved reference shots, and before/after sheets for every visual change. |
| Scope creep | Fixed milestone contents. M4 is the smallest fun loop, and everything else waits for M5. |

---

## 10. Open questions and assumptions

**Answered by the owner** on 2026-12-11: steering, building, platforms, art direction, assets, publishing, the
moveset, the controller, missing animations and co-op ([2.2](#22-decided-with-the-owner-2026-12-11)). No question is
open.

**Assumptions** (say if any is wrong):

- **Title.** "Rapid Post" is only a working title.
- **Workflow.** Agents commit small, verified commits to `main`, as in Shred Planet. Work that runs in parallel
  (M1, M2 and M3a) goes on branches merged after `npm run check`. The owner can ask for pull requests instead.
- **The dev machine.** Windows 11, RTX 3080, Node 24, Chrome and Edge, and Blender 5.1 at its default path (all
  checked). `npm run art:bear` reads Featherless's files from a local path given in an environment variable
  (`FEATHERLESS_DIR`, default `C:\Code\Triband\flamingo-featherless`) and never writes there.
- **Featherless stays a reference, not a dependency.** If it changes later, nothing here follows automatically.
  `docs/BEAR.md` records the Featherless commit its reference numbers and clips came from.
- **Clips we may not publish stay out.** The Camper clips and the Mixamo exports wait until the owner clears them
  ([5.2](#52-the-animations)). Clearing one is a line in the clip manifest.
- **The bear's helmet stays**, as a rafting helmet. Recipients go without.
- **Audio** gets one pass in M4 and polish in M6. Nothing in the brief asks for more in the prototype.
