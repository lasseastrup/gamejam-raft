> **Superseded** on 2026-12-12 by the standing docs (see [../DECISIONS.md](../DECISIONS.md)). This was plan 1 of two,
> written knowing Protoquatch. Kept for the record: history, not instructions.

# Raft: the plan

Draft for review, 2026-12-11. `gamejam-raft` is empty and nothing is built yet. Once this plan is agreed, milestone 0
splits it into the repo's standing documents (`CLAUDE.md`, `docs/GAME-DESIGN.md`, `docs/ARCHITECTURE.md`,
`docs/VISUALS.md`, `docs/PLAYTESTING.md`, `docs/ASSETS.md`) and deletes this file.

## Decided with Lasse, 2026-12-11

- **Desktop and phones from day one.** Every feature ships with keyboard, gamepad and touch controls, and runs on a
  phone quality tier.
- **Realistic-leaning water and banks, with the stylized bear on top**: realistic light and water, stylized shapes.
- **The repo is public, under the same rules as Triband-gamejam.** Triband code and assets may go in, vendored
  unchanged where possible and listed with their source. The raw Sasquatch rig and animation FBX files stay on this
  machine; the build scripts take their paths.
- **Protoquatch is inspiration only.** No code and no technical choice comes from it; its design and its numbers are a
  starting point to retune.

## 1. The game

**In one line:** a bear builds a raft and delivers packages down a wild river: Protoquatch's game, simplified, and
made into a roguelike.

**Protoquatch at `1d97b219`, in short.** The Sasquatch builds a raft on a 9×9 grid of 2 m cells at a riverside camp,
steers it from a tiller down a hand-made 3.1 km river, and swaps red crates with Uncle Duck at three shop pitstops,
where an elevator lifts the raft out of the water so it can be built on again. A run ends when the Sasquatch drowns,
starves, is caught by a ranger or takes the bus, and it scores; eight presents at the camp unlock starter pieces as
the total deliveries grow.

**What we keep, leave out and add:**

| Keep from Protoquatch | Leave out of the first version | Add: the roguelike |
|---|---|---|
| **Building by carrying**: buy a piece at the dock's shop, carry it to the raft, place it with a ghost preview; the facing is picked automatically, and propulsion must face an open edge | Stealth: tourists, rangers, the goon boat | **A new river every run**, from the seed: stretch presets, forks, hazard placement |
| **The grid**: 2 m cells, floor tiles (wood, barrel floats, steel) and an item layer (crates, oars, the engine oar, engines, sail, anchor, fishing rod) | Hunger, and the bus | **Contracts** with kinds (fragile, heavy, express, valuable) and named destinations |
| **The tiller**: the stick sets heading and throttle; the rudder bites only when the raft moves through the water, so a drifting raft cannot steer. One fuel gauge, refilled at docks; out of fuel, only oars steer | Stacked levels, the crane builder, the save and load terminals | **A boon** chosen from three at every dock |
| **The current** pulls the raft toward its own speed; drops multiply it | Two-player co-op, until later (the simulation leaves it open) | **Random events**: a trader bear's floating pitstop (Protoquatch's "bear exchange"), crocodiles that bite on, slime, exploding barrels, fish runs; weather and time of day |
| **Damage**: a hit hurts the tile and its neighbours; rocks hurt most, banks not at all; a broken tile drops what stood on it | | **A finish** at the marina, and **losing** when the raft sinks or the bear drowns; score and bests as in Protoquatch |
| **Crates fall off** at a steep tilt or with their tile; loose crates drift | | **Kept between runs**: total deliveries and stamps unlock pieces, starting rafts, perks, hats, and harder river levels after a first finish |
| **Walking is locked to the deck** while sailing; touching the raft from the water climbs aboard | | |
| **Fishing** in calm eddies, fish bears who buy fish, driftwood bumped up for wood | | |
| **A camera that never turns**, looking downstream; up on the stick is downstream | | |

**A run** takes 10 to 15 minutes: a camp at the top, four or five stretches with a dock after each, the marina at the
end. Wood is the run's money (deliveries, driftwood, fish) and is gone when the run ends.

**On the river** the bear stands at the tiller, and leaving it is the game's tension: the raft goes on where the
current takes it. Reasons to leave: cast a line in a calm eddy, drop the anchor, shoo off a crocodile that bit on,
knock off slime that weighs the raft down, move a crate before a heavy corner lists too far. Drops and rapids are the
set pieces: fast, steep and foaming, where a badly balanced raft tips its cargo off.

**At a dock** the raft is lifted out of the water: deliver the crates addressed to this dock and take new ones, spend
wood at the shop and carry pieces onto the grid, refuel, pick a boon. What the raft weighs, and where its weight sits,
changes how deep it floats, how far it lists and how it turns.

**Why another run.** Each seed changes the river's course and forks, the biomes (pine forest, canyon, lake, marsh,
town), the hazards, the weather, the time of day, the contracts and the offers. Deliveries and stamps are kept: they
unlock new pieces in the shops' offers, starting rafts, perks, hats and paint, and the harder river levels.

**Protoquatch's numbers, the starting point** (retuned for our bear, who walks at 4 m/s and runs at about 6.25 where
the Sasquatch walked at 7.5):

| | Protoquatch |
|---|---|
| Grid | 9×9 cells of 2 m; the starter raft is 2 tiles |
| Floor tiles | wood: mass 100, buoyancy 200, HP 600, 3 wood; barrel float: buoyancy 500, holds no items, 5; steel: mass 400, buoyancy 200, HP 7500, 50 |
| Pieces (wood) | oar 1, engine oar 4, fishing rod 4, anchor, sail, paddle wheel and gas 5 each, engine 7 |
| Current | 7 m/s; drops multiply it by 2.25 to 6; the raft eases toward the current at 0.5 (speeding up) and 1 (slowing down) |
| Drag | 0.1 forward, 0.5 sideways; the centre of mass 1 m under the deck |
| Engines | engine oar 700, small engine 1000, engine 1500, paddle wheel 2000; a fuel unit lasts 160 s at full throttle |
| Damage | 0.1 × the impact force on wood, half of it shared among the 4 neighbours; rocks ×2, banks 0 |
| Crates | fall off past a 46° tilt (37° for large ones) held for 0.35 s; a delivery pays 10 wood |
| Swimming | stamina for about 20 s, then drowned |
| Camera | 26° down, 7.1 m away (15 at the engine), field of view 60 |

The numbers are settled in `docs/GAME-DESIGN.md` in M0 and live in `src/sim/rules/`.

## 2. How it is built: the decisions

| Area | Decision | Why |
|---|---|---|
| Language and engine | **TypeScript (strict), three.js (WebGLRenderer, GLSL shaders), Vite** | Triband's whole web line is three.js and Vite (`flamingo-web-engine`, the 80 jobs prototypes, Triband-gamejam), and the controller we take is already JavaScript on three.js. Agents are at their strongest in TypeScript, three.js and GLSL. WebGL2 runs on every current phone and in headless Chrome for tests; WebGPU would buy nothing this game needs and is harder to test headless. |
| Simulation | **A custom deterministic 2.5D simulation in pure TypeScript, no physics engine** | A raft on a river is planar dynamics (position, heading, spin) plus heave, pitch and roll from the water and the load. A bear on a flat deck needs no 3D physics. Written this way it is deterministic, needs no WebAssembly, and runs in Node hundreds of times faster than real time for bot playtests. Rapier would add the moving-platform problem (a character controller standing on a dynamic body) for no gain. |
| Frames | **The bear and the cargo live in the frame of what they stand on**: the deck, a dock, or the river when swimming | Walking on a turning, rocking raft becomes plain walking on a flat floor. The same idea as Triband-gamejam's frames, where the board rides flat while the planet turns underneath. |
| Step | **50 Hz fixed step** (Featherless's), the render interpolating between steps | The controller's feel numbers assume it, and a fixed step is what makes replays exact. |
| Controller | **Featherless's walking model, through its web port in `flamingo-web-engine`** | It *is* Featherless's controller (Flamingo's serialized values, cross-checked against the Unity project), already in JavaScript, with feel tests. Vendored unchanged where possible, every change marked `// RAFT:` and listed in `src/vendor/UPSTREAM.md`. Its Rapier body is replaced by deck collision. |
| Animations | **The bear from Triband-gamejam, rebuilt with Featherless's locomotion clips retargeted onto it** | Triband-gamejam's Blender pipeline already retargets Sasquatch takes onto this bear and verifies the result. We point it at `Sasquatch_Animations.fbx` instead of the skate takes. |
| Look | **Physically based light, sky, water and banks; stylized shapes and colours on the bear and props** | Lasse's choice. Realistic water reads as "not a prototype"; the bear and props keep their silhouettes and palette under the same light, so the world holds together. |
| Players | **Single player for now** | A deterministic simulation with input frames leaves co-op open later (Protoquatch had two players on one screen). |
| Hosting | **GitHub Pages from CI**, as Triband-gamejam does | Every push to main is playable on any phone, at a fixed address. |

## 3. What comes from where

| Source | What we use | How |
|---|---|---|
| **Featherless** (`C:\Code\Triband\flamingo-featherless`, Unity, read-only) | The truth for the controller's numbers and the animations: `Sasquatch_Animations.fbx` (64 takes), `Sasquatch_Rig.fbx`; later `Paddling`, `PaddlingDouble`, `Fishing Cast` and others from the humanoid take folder | Read, never written. The FBX files stay local; the bear build reads them by path. |
| **flamingo-web-engine** (Bitbucket, at `7aee3ac`) | `sim/movement.js` (walking model and facing), `sim/math.js`, `sim/input.js` and `sim/touchStick.js` (keyboard, gamepad, Featherless's floating touch stick), the `move` and `anim` tuning, the avatar's walk-to-run blend, the carry poses' numbers; `test/movement.test.js` | Vendored into `src/vendor/` as JavaScript, with the upstream commit recorded. |
| **Triband-gamejam** (`3e9d8c5`) | `art/bear/` (`BearGeneric.fbx`, `build_bear.py`, `verify.mjs`); its testing patterns (`window.__game`, smoke tests in real Chrome, a playtest bot, a dev page per part, docs as the contract) | The bear sources copied and the build generalised; the patterns rebuilt for this game. |
| **Protoquatch** (`1d97b219`) | The design in section 1 and its numbers, as a starting point | Nothing else. |
| **CC0 libraries** (Poly Haven, ambientCG) | PBR textures for banks, rock, sand, wood; perhaps rocks and plants | Free to publish; listed in `docs/ASSETS.md`. |

## 4. Architecture

```
src/sim/       Pure TypeScript: no DOM, no three.js, no Math.random or clock. Runs in Node and the browser.
  rules/       Every gameplay number, typed and commented
  core/        Seeded random streams, the fixed step, vector maths, the event log, state hashing
  river/       The generator: course spline, width and depth, flow field, drops, hazards, forks, docks, biomes
  raft/        Grid and pieces, mass and buoyancy, the 2.5D body, forces (current, tiller, engines, oars, wind), collisions, damage, tilt
  bear/        The vendored walking model on the deck, stations, carrying, swimming, climbing back
  cargo/       Crates and their kinds, falling off, floating away
  run/         The run: stretches, docks, contracts, wood, fuel, boons, events, losing and finishing, score
  meta/        What is kept between runs (a versioned save)
  bots/        Players that play through the same input frames as a person
src/render/    three.js: water, river and terrain meshes, sky and light, the raft, bear and cargo, effects, post, quality tiers
src/game/      The browser: the loop, input (keyboard, gamepad, touch), camera, audio, HUD and menus (DOM), the test API
src/vendor/    The vendored flamingo-web-engine pieces and UPSTREAM.md
dev/           A page per part (section 7)
tools/         The headless sim runner, smoke tests, screenshot sets, the browser playtest, asset builds
art/           Asset sources and Blender scripts (the bear, raft pieces); not served
public/        Served assets
```

- **One direction.** Input is sampled into one plain *input frame* per tick (stick, buttons, as the engine's input
  does), `sim.step(state, input)` advances the state, and the renderer reads the state, interpolated, every frame. The
  renderer never writes to the simulation.
- **Determinism.** Seeded random streams per purpose (the river, events, offers), a tick counter instead of a clock,
  arrays instead of unordered collections, no `Math.random` or `Date` in `src/sim` (a lint rule). A run is its seed
  plus its input frames, so any run replays exactly, in Node or in the browser.
- **The camera never turns** (Protoquatch's choice, and the right one on a phone): it looks downstream along a river
  whose course stays within about 60° of one direction, so up on the stick is always downstream, for the bear and for
  the tiller alike. It pulls back at the tiller and in fast water, and comes in closer at a dock for building.

## 5. Water and the world (the priority)

The water is the hero, so it gets the first visual milestone and its own lab page.

- **The river surface** is a mesh built from the course spline, with UVs running along the flow and, per vertex, the
  flow speed, a turbulence value and the depth. **The simulation and the shader share one flow field**, so the foam
  streaks show the player where the current really goes. **Drops** (steep, fast runs of rapids) are the river's set
  pieces and get the most work.
- **Shading layers**:
  1. *Optics*: Fresnel with water's index (1.33), sky and environment reflection, planar reflection on desktop high.
  2. *Refraction*: the scene behind the surface, offset by the normals, depth-aware so nothing in front leaks in.
  3. *Absorption and scattering*: colour by the thickness of water along the view (Beer-Lambert), from the depth
     buffer; each biome sets its water's colour and murk (a clear mountain stream, a tea-brown marsh).
  4. *Waves*: detail normals advected along the flow (two-phase flow mapping, so nothing stretches), standing waves
     behind rocks and in rapids, wind ripples; vertex displacement in rapids and from wakes.
  5. *Foam and whitewater*: contact foam where the water meets rocks, banks, the raft and floating things; turbulence
     foam in rapids and on drops; and a dynamic **interaction buffer** around the camera, carried along by the flow
     and fading, into which the raft's hull, engine wash, splashes and a swimming bear stamp wakes and ripples.
  6. *Caustics* on the riverbed and on whatever is under the surface.
  7. *Light*: sun specular and glints, light through thin wave crests.
- **The world around it**: banks of PBR terrain (grass, mud, sand, rock blended by slope and height), a wet line at
  the waterline, pebbles in the shallows, reeds, trees and rocks, a physically based sky with time-of-day presets
  (dawn, noon, golden hour, dusk), aerial perspective. Spray and mist on drops, leaves and driftwood floating on the
  flow.
- **The bear and props** keep their shapes and colours under the same light: the bear's vertex colours in a rough
  physical material with sheen, for a soft fur rim; darker and glossier for a while after a swim. Raft pieces are
  modelled by Blender scripts (`art/raft/make_*.py`, Triband's ArtSource habit) with PBR wood, steel and barrels, each
  in whole, damaged and broken states. Crates and props come from Featherless (delivery boxes, crates, barrels) in
  PBR materials.
- **Quality tiers**, picked automatically and forced by `?quality=`, plus dynamic resolution that holds the frame rate:

  | | Phone | Desktop medium | Desktop high |
  |---|---|---|---|
  | Reflection | sky and environment probe | + screen-space | planar, half resolution |
  | Refraction | half-resolution scene copy | full | full |
  | Foam | contact and rapids | + wakes (128² buffer) | + wakes (256² buffer) |
  | Detail normals | one flow layer | two | two + wind |
  | Caustics | cheap | animated | animated, on the raft and rocks too |
  | Post | tone mapping, light bloom | + ambient occlusion, fog | + aerial perspective, grading |

- **Budgets**: 60 fps on a desktop at medium (integrated GPU, 1080p); 30 fps or better on a recent phone at the
  phone tier, under 150 draw calls. The smoke test reports draw calls, triangles and frame time per tier.
- **Visual review**: `npm run shots` renders fixed seeds, times of day, camera presets and tiers into PNGs and a
  contact sheet, for an agent to look at after every visual change and for Lasse to review. `docs/VISUALS.md` keeps
  the reference images and the look's rules.

## 6. The bear: controller and animations

- **The controller** is the web engine's port of Featherless's walking model, as it is upstream: the input curve,
  the wind-up into a run (4 m/s walking, about 6.25 m/s at a full run), the turn that keeps speed, the critically
  damped facing, Featherless's floating touch stick. (Upstream retuned the run's wind-up and smoothed three things
  found in play; `UPSTREAM.md` lists where it differs from the Unity values.) It walks in the deck's frame, kept to the
  deck's tiles while sailing as in Protoquatch; the things standing on the tiles are its collision. Raft motion reaches
  the bear on purpose only: a hard hit makes it stumble, a steep list switches to the balancing walk, and a tile
  breaking under it drops it in the river.
- **Stations** (the tiller, an oar, the fishing rod, the anchor): the action button takes one, and the stick then
  drives it; cancel, or walking away, lets go.
- **The animation build** extends Triband-gamejam's `art/bear/build_bear.py`: one background Blender 5.1 run, the
  same bytes every time, reads the bear, `Sasquatch_Rig.fbx` and `Sasquatch_Animations.fbx` from Featherless, and
  retargets the chosen takes onto the bear's 19 bones (spine, arms and head by their turn from the T-pose; legs by IK,
  soles kept on the ground). The skate helmet is dropped. `verify.mjs`, extended, checks bones, clip names and
  durations, that the feet meet the ground and that the face looks where the Sasquatch's does.
- **Clips, first set**: `Idle`, `Idle_02`, `Walk`, `Run_Moderate`, `Run_Fast_01`, `Jump`, `Jump_Landing_Idle`,
  `Jump_Landing_Run`, `Falling`, `Landing_Medium`, `Landing_High`, `Walk_Balance`, `Walk_Wade_Low` and
  `Walk_Wade_Max` with their idles (wading, and swimming low in the water), `Climb_Low` (back onto the raft),
  `Slide_Slow` (slipping on a wet deck), `Hands_Hold_Up` (carrying overhead), `Receive_Item`, `Celebrate_01`, `Wave`,
  `Dialogue_Nod`, `Dialogue_Shake`, `Sit`.
- **Later**: `Paddling`, `PaddlingDouble` and `Fishing Cast` from Featherless's humanoid takes. They are on a
  different skeleton, so they need a bone map onto the same retarget.
- **Carrying**: Protoquatch stacks what you carry on your head, heavier things slowing you down. The bear holds it up
  overhead (`Hands_Hold_Up` layered over the walk), and the web engine's feel numbers for bending, lifting and putting
  down apply.

## 7. Agentic development: how an agent builds and playtests this

Only agents will develop this game, so the repo is built for them first.

- **Checks with one command each**, all scripted, all printing what failed and where:
  - `npm run check`: typecheck, lint (including the simulation's purity rules), unit tests, and a 30-second
    headless batch of runs. It passes before anything is committed.
  - `npm run smoke`: every page in the system's Chrome with real WebGL, desktop and phone-emulated (touch input, a
    phone viewport, the phone tier). It fails on any console error or failed request, drives the game through its
    test API, and saves screenshots to `tmp/smoke/`.
  - `npm run sim -- --seeds 1-500 --bot steady`: whole runs in Node, in seconds, writing a JSON per run and
    `tmp/sim/summary.md` (how far each got, deliveries, wood, fuel, damage by cause, why it was lost, score, time per
    stretch, boons picked). It fails on broken invariants: NaN, a raft outside the river, stuck for 20 s, a state the
    run cannot leave.
  - `npm run playtest -- --seed 42 --bot steady`: a bot plays a whole run in the real browser at fixed steps,
    screenshots at docks, hits, falls and the end, a contact sheet, and a replay file. The HUD is checked against the
    simulation's state.
  - `npm run shots`: the visual review sets (section 5).
  - `npm run replay -- <run.json>`: opens the browser on a recorded run, headless or not, to watch it.
- **`window.__game` on every page**: `state()` (a plain JSON snapshot: phase, tick, raft, bear, cargo, river
  position, wood, fuel, recent events, errors), scripted input in game time (`stick`, `hold`, `tap`), the clock
  (`pause`, `step(n)`, `advance(seconds)`, `speed(x)`), and debug helpers (teleport, spawn a hazard, give wood or a
  boon, set weather and time of day, skip to the next dock, camera presets, the quality tier). An agent in the browser
  pane, or a Playwright script, plays and reads the game through it.
- **URL parameters**: `?seed=`, `?stretch=`, `?bot=`, `?speed=`, `?quality=`, `?time=`, `?weather=`, `?touch=1`,
  `?autoplay`, `?freeze`, `?debug`, `?replay=`.
- **A dev page per part**, each with its own smoke checks: `dev/water.html` (the water lab: every water knob, biome
  presets, time of day, debug views of foam, flow, depth and refraction), `dev/river.html` (the generator: course,
  flow arrows, depth heat map, drops and hazards, by seed), `dev/raft.html` (build any raft and drop it into a test
  channel with rocks and a drop), `dev/deck.html` (the bear on a rocking raft: stations, carrying, building),
  `dev/bear.html` (every clip with a scrubber, feet against a ground grid), `dev/hud.html` (every interface state,
  desktop and phone).
- **Bots** play through input frames like a person (steady, greedy, reckless, idle), so the headless runs measure
  the game a person plays and catch softlocks a person would hit.
- **Docs are the contract**: a short `CLAUDE.md` (rules, commands, where things are); `docs/GAME-DESIGN.md` (the
  design, with the numbers that `src/sim/rules/` holds); `docs/ARCHITECTURE.md` (layers, frames, determinism, the
  render pipeline, the test API); `docs/VISUALS.md`; `docs/PLAYTESTING.md` (how an agent playtests); `docs/ASSETS.md`
  (every file and where it came from); `src/vendor/UPSTREAM.md`. A change that breaks a document updates it in the
  same commit.
- **Guard rails**: strict TypeScript; lint rules that keep three.js, the DOM, randomness and clocks out of
  `src/sim`; a determinism test (one seed and one input log twice, the state hashes equal at every 100th tick, and
  equal across a save and a load); budgets in the smoke test.
- **Tuning**: every number in `src/sim/rules/`; an in-game debug panel (the backquote key) with sliders kept per
  browser and a "copy changes" button, for when people playtest and want to send numbers back.
- **CI** (GitHub Actions): check, build and a headless batch on every push; a deploy to GitHub Pages from main. One
  step only Lasse can do: set the repo's Pages source to "GitHub Actions" in its settings.

## 8. Milestones

Each ends with checks an agent runs itself, and a build on GitHub Pages for Lasse to play on a desktop and a phone.

| | Milestone | What it holds | Done when |
|---|---|---|---|
| M0 | **Foundations** | Scaffold, the standing docs, the fixed-step loop, input frames, seeded random, the test API, `check` / `smoke` / `sim` harnesses, CI and Pages | Every check passes in CI; the determinism test passes; the Pages build opens on a phone |
| M1 | **Float** | The river generator with drops, the water (first full pass), banks, sky and light; the raft as a 2.5D body with the current, tiller physics and collisions, steered directly for now; the camera; all three input kinds | The autopilot bot gets down a three-stretch river on 50 of 50 seeds without sticking; shots at four times of day that Lasse signs off; the budgets hold |
| M2 | **Walk** | The bear build and verify, the vendored controller on the deck, stations (tiller, oar), stumbling, falling in, swimming and climbing back, carrying overhead | The engine's feel tests pass; `verify.mjs` passes; a bot walks to the tiller and steers a whole river |
| M3 | **Deliver** | Docks that lift the raft out, crates and their exchange, contracts, wood and fuel; the first whole run from the camp to the marina, without building | Whole runs with deliveries; the bots' delivery rates and scores in the sim summary |
| M4 | **Build** | The dock shop, carrying pieces onto the grid with the ghost preview, the first piece set (tiles, crates, tiller and engines, oars, anchor), weight and buoyancy into draft, list and handling, damage and breaking | Two raft layouts handle measurably differently in the raft page's tests; building works by touch on a phone |
| M5 | **Again** | Per-seed variety (biomes, forks, hazards, weather, events), fishing and fish bears, the trader bear, boons, losing, the kept progression and its save, the run summary with score and bests, the title screen | Balance reports over 500 seeds per bot inside target bands; no softlocks; the save survives a load |
| M6 | **Shine** | Sound, effects, camera and interface polish, a phone performance pass, home-screen install | Lasse's playtest on a desktop and a phone |

## 9. Risks

- **Realistic water on phones.** Mitigated by the tiers, dynamic resolution, and a phone check from M1 on, not at
  the end.
- **Retargeting onto the bear's shorter legs.** Triband-gamejam's pipeline already solved it for the skate takes;
  `verify.mjs` checks every walking frame.
- **Our own simulation's edge cases** (tunnelling on fast drops, jitter, stuck rafts). The headless runs check
  invariants over hundreds of seeds on every push.
- **Cohesion between realistic water and stylized characters.** One physically based light for everything, a
  reference board in `docs/VISUALS.md`, and Lasse's sign-off on the shots at the end of M1.
- **Vendored code drifting from upstream.** `UPSTREAM.md` records the commit and every changed line.

## 10. Still open

- The cuts in section 1 (stealth and rangers, hunger, the bus, co-op): say if any of them should stay.
- A working title.
