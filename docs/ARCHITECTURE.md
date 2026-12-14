# Architecture

The contract: where things go, how the parts talk, and the rules that keep the game deterministic and testable.
Follow it, or change it in the same commit.

## 1. Stack

| Part | Choice | Why |
|---|---|---|
| Language | TypeScript 7, strict | Types are the agents' guard rails. Shred Planet uses the same. |
| Renderer | three.js 0.187 with `WebGLRenderer` (WebGL2) and GLSL shaders | Runs on every current phone and desktop, and in headless Chrome. Agents know three.js and GLSL best, Triband-gamejam's render code applies, and the bear pipeline already targets three. |
| Running TypeScript in Node | Node 24's type stripping: tools run as `node tools/x.ts`, with no build step | Imports name the `.ts` file, and `erasableSyntaxOnly` forbids syntax Node cannot strip (enums, namespaces, parameter properties). |
| Physics | `@dimforge/rapier3d-deterministic-compat` 0.21 | Rigid bodies, a compound raft, cargo stacks, CCD for throws. Bit-for-bit deterministic in Node and in the browser. |
| Dev server and build | Vite 8 | Hot reload and multi-page dev labs |
| Tests | Vitest 5 | Fast Node tests for the sim |
| Browser automation | playwright-core 1.66 with the installed Chrome or Edge | No browser download. What Shred Planet uses. |
| Assets | Blender 5.1 (background Python), glTF/GLB, gltf-transform | Scripted builds an agent can rerun and change |
| UI | DOM and CSS over the canvas | Agents can query and assert the text |
| Audio | Web Audio directly (no three.js `AudioListener`), every sound synthesized in code | Phones keep sound locked until the first touch, and three's listener makes its context when built; a plain `AudioContext` made on the first input, stereo panning by the camera, costs little on a phone. |

**Why WebGL2 and not WebGPU.** The game runs on phones from day one, and `WebGLRenderer` is three's most mature path
there. Everything in [LOOK §2](LOOK.md#2-water-comes-first) has a WebGL route (three's examples and Triband-gamejam
show most of them). WebGPU with TSL was the second plan's choice and stays open: headless Chrome on the dev machine
has hardware WebGPU, and because the sim never touches the renderer, a move would change only `src/render/`.

**Considered and not chosen**

- **Babylon.js.** Very capable, but the team's web pipeline and the bear target three.js, and agents have seen far
  more three.js.
- **Unity's web export.** It would reuse the controller as is, but brings back the editor: editor-bound iteration,
  slow builds and heavy downloads. Agents move far faster in a plain web codebase.
- **Godot's web export.** It has only the WebGL2 compatibility renderer on the web, a lower ceiling for the water.
- **PlayCanvas.** It is editor-first.

## 2. Layout

```
CLAUDE.md, AGENTS.md            what every agent reads first (AGENTS.md points to CLAUDE.md)
docs/                           ARCHITECTURE (the contract), GAME-DESIGN, BEAR, LOOK, PLAYTESTING, ROADMAP,
                                DECISIONS, SOURCES, ASSETS; archive/ holds the superseded plans
art/bear/                       build_bear.py, clips.json (the clip manifest), clips/ (scripted clips); built by
                                tools/art-bear.ts, checked by tools/verify-bear.ts
art/kits/                       Blender scripts for raft pieces, packages, docks, buildings
public/                         built assets only (each with a line in docs/ASSETS.md)
shots/                          the look gallery's shot list and approved pictures
src/sim/                        pure TypeScript: no DOM, no three.js; runs in Node and the browser
  core/                         fixed step, seeded RNG streams, dmath, vectors, event log, state hash
  river/                        the field interface, the sample river, the generator, chunks
  physics/                      the Rapier world, buoyancy and drag, colliders from the field
  raft/                         grid, pieces, lift and load, damage, connectivity, building; rig.ts: masts, anchors
  bear/                         the controller and its moves (states/), swimming, stations, carrying, throwing
  cargo/                        packages, nets, conditions; live.ts: chickens loose from a burst crate
  structures/                   what stands by the river and the run uses: the post office's slipway
  encounters/                   what the run meets on the way (M5): where each goes (place.ts), treasure crates,
                                otters (a stranded one, a family of thieves), the rival courier, and the toll and
                                the trader's raft (encounters.ts)
  weather/                      the run's weather, planned from the seed and worked out each tick (sky, wind, rain,
                                fog banks, the dusk storm's lightning, the forecast); wind.ts: the wind's push
  post/                         the run's loop: phases, the clock, contracts and deliveries, mooring, the boards
                                (contracts, shop, boons), stamps and unlocks
  rules/                        every gameplay number
  scenarios/                    named starting situations
  bots/                         players that press the same InputFrame a person does
  sim.ts, input.ts, observe.ts, replay.ts
src/render/                     three.js: view, quality, look, sky and night, camera, layers, terrain and ground, props
                                and docks, raft, cargo; water/, post/, fx/, weather/ (M5); bear/ (M2);
                                encounters/ (M5)
src/game/                       the browser: the loop, input (keyboard, gamepad, touch) and its bindings, point to
                                steer at the tiller (steer.ts), the window.__game test API, URL parameters, the save,
                                the day's river (daily.ts), the app (title, menus, records, sound around the run),
                                installing
src/ui/                         HUD, title, Settings, loading screen, menu navigation and the debug menu (DOM),
                                the run's boards, ledger and summary (screens.ts and its parts, answer.ts for what
                                a pick came to), the post office's build screen (builder.ts), the stamp book
                                (stampbook.ts), stamps and unlocks on the save
                                (stamps.ts), postcards on the save and drawn (postcards.ts; the recipients' stories
                                are content, in stories.ts), style.css, art.ts (the interface's SVG drawings)
src/audio/                      the sound engine, the made sounds, the river's and the weather's layers, the cues
                                from the run
dev/                            a page per part: water, bear, raft, river, hud
tools/                          sim, balance, playtest, perf, session and rp, shots, smoke, checks, check
```

Folders appear when their milestone needs them ([ROADMAP.md](ROADMAP.md)); the layout above is where they go.

## 3. Sim rules

- **Fixed step.** 50 Hz (0.02 s), the same as Featherless, so its feel numbers carry over directly. Rendering
  interpolates between ticks at the display's rate.
- **Deterministic:**
  - seeded RNG streams (river, events, loot, bots);
  - no `Math.random`, `Date` or `performance.now` in `src/sim`, and no three.js or DOM (`npm run checks` fails on
    them, and `src/sim` typechecks without DOM types);
  - no `Math.sin`, `cos`, `tan`, `atan2`, `exp`, `log`, `pow` or their kin in `src/sim`: they use `core/dmath.ts`,
    because engines may differ in their last bit and a replay must match on Safari, Chrome and Node alike
    (`+ - * /` and `Math.sqrt` are exact everywhere);
  - inputs applied per tick, and Rapier's deterministic build;
  - arrays in a fixed order, never iteration over a `Set` or `Map` whose order depends on timing;
  - the world's gameplay parts generated synchronously from the seed. Only meshes stream in a worker, and they are
    render-only.
- **A run is a file:** version, seed and input log. Replays and bug reports are just that file. A state hash every
  second makes divergence easy to find. A run whose rules were changed with the debug menu says so (`tuned`: the
  rule paths and the values they were given), since played on the code's rules it need not keep to its hashes.
- **Co-op-ready.**
  - The sim holds a list of bears, each with its own `InputFrame` per tick.
  - Observations are per bear.
  - A station is claimed by one bear at a time.
  - The camera frames a set of targets.

  The prototype has one bear, but nothing assumes it.
- **Frames** (`src/sim/core/frames.ts`):
  - the world frame: y up, metres. A yaw of 0 faces −z; forward is (−sin yaw, −cos yaw) and right is
    (cos yaw, −sin yaw). Right of a downstream tangent (tx, tz) is (−tz, tx);
  - the raft's frame, which the bear walks in while it is aboard;
  - the river frame (arc length s, offset d with d > 0 to the right of downstream), used for generating the river
    and by the bots.
- **The run's loop** (`src/sim/post/`, numbers in `rules/post.ts`, docs/GAME-DESIGN.md §2, §6, §7). `Post` is
  owned by the sim and called each tick: `choose(InputFrame.choice)` after the edges, `beforeStep()` (a moored raft's
  line pulls it back to where it tied up), `afterStep(raftS)` (the phase, deliveries, failures). It reaches the rest
  of the sim through a small host (river, raft, cargo, events, `build` = `Sim.place`, the bear's feet on the deck).
  - *Phase* is where the raft is (`post/map.ts` sections of the generated river) once it has launched: `office`
    until the launch (the slipway's lever, `Sim.launch` → `Post.launch`, or leaving the office pool where there is no
    slipway: the game agent's slipway hooks in there), then `stretch`, `landing`, `harbour`.
  - *Clock*: `CLOCK.start` (07:00) until the launch, then `CLOCK.hour` s per game hour. `Snapshot.post.hour`.
  - *Boards*: the post office's contract board is open from the start until Done or the launch; a landing's
    counter (a boon, the shop, new contracts) opens when the raft ties up at its trading post and closes on Done or
    casting off. A pick is `InputFrame.choice`: `CHOICE.CONTRACT + i`, `SHOP + i`, `BOON + i`, `DONE` (`input.ts`);
    it is quantized, recorded and replayed like any input, so a replay picks the same. Taking a contract puts its
    package on the deck (`post/contracts.ts deckSpot`: a net with room first), and at the post office a taken one
    may be put back before the launch. A piece bought is built at once where it does most good (`post/shop.ts`).
  - *Deliveries*: a package of a taken contract that comes to rest in its dock's basket pays `DELIVERY.basket` ×
    pay × condition, on the dock's deck × 1; in the river it is lost (a parcel floats and may be fished out,
    letters cannot), and a contract whose dock is more than `DELIVERY.missed` m behind the raft fails. A throw's
    velocity may be bent toward a basket within `AIM` (`post/aim.ts`, through `BearWorld.throwTarget`).
  - *Mooring*: Use at a dock's post within `MOORING.reach` ties the raft up (a spring holds it, and the stuck rule
    spares it); Use again casts off. Tying up at the harbour with nothing more owed there ends the run `finished`;
    so does passing the pier's end by `RUN.pastPier`.
  - *Summary and stamps*: `Sim.summary()` (`post/stamps.ts RunSummary`): deliveries, failures, pay, coins, the
    river as a strip with where the run ended, the stamps by `stampsFor` (pure), and `postcards`, the recipients who
    write back by `postcardsFor` (pure; `POSTCARDS`: a delivery at least that whole, one card a recipient a run).
    The sim names who; which card and its words are the page's. *Unlocks* are `SimOptions.unlocks` (recorded in the
    replay as `Replay.unlocks`); the page keeps stamps, unlocks and postcards in the save.
  - What it shows: `Snapshot.post` (`PostSnapshot`: phase, leg, hour, launched, coins, the open board and its
    `offers`, the contracts taken, boons, the dock moored at), and `Observation.post` (`PostObservation`: the
    snapshot plus every dock's post, basket and deck as `DockView`, the run's sections, and `deck`, the raft's cells
    and nets with their room, for bots finding their way about the deck).
- **The build screen's builds** (`InputFrame.build`, M6; the screen is §7, the rules GAME-DESIGN §2 and §4). A
  build is a one-tick input like a pick: `{ op, piece, i, j, side }` (`input.ts BuildAction`), `place` to build a
  piece from the pile into lattice slot (i, j, side), `take` to take a built piece off. `quantize` keeps it only if
  every field is one the sim knows (`buildOf`: an op, a build piece, a side or null, i and j whole within ±64). A
  replay code carries it as five more numbers after the pick, each field as its index in `input.ts`'s tables
  (`BUILD_OPS`, `BUILD_PIECES`, `BUILD_SIDES`), the pick 0 where there is none: a code is 4 numbers, 5 with a pick
  and 10 with a build (`SIM_VERSION` 30). `step()` applies it right after `Post.choose`. `Sim.buildCheck(action)`
  asks the building rules (`check`, or `checkTakeOff` to take off, §4) and then the run's: the slip holds the raft, a
  piece of that kind is on the pile, neither the bear nor a package nor ballast is where a cell comes or goes, a net
  holds nothing, and the pile has room. A build that passes goes through the bear's own `place()` (the pile's
  healthiest piece of the kind: `take`, then `build` events, as by paw) or `Raft.takeOff` (`unbuild`, then `put`: the
  piece goes back on the pile with its HP). A refusal changes nothing and says why in a `refused` event
  (`BuildRefusal`: the rules' `Problem`, or `closed`, `none left`, `bear`, `cargo`, `pile full`). `buildCheck` (a
  `BuildVerdict`: the slot, posed in the raft's frame, and the reason) and `Sim.buildPlan()` only read, so the page
  draws its ghost from the answer the sim will give. A run that sends no build hashes exactly as before; the bots
  build by hand (`src/sim/buildscreen.test.ts`: the same hull as by paw, the same refusals, take-off, a replay).
- **Encounters** (`src/sim/encounters/`, numbers in `rules/encounters.ts`, docs/GAME-DESIGN.md §7). `Encounters`
  is owned by the sim, made after the post from a plan: `placeEncounters` draws a generated river's from the seed's
  own streams (`encounters`, `encounters:<kind>`, `encounters:crates`, `encounters:lucky`) once the river is made,
  so the river is the same with or without them; a scenario's come from `Scenario.encounters` (`setupPlan`). Each
  tick, `beforeStep()` (after the cargo's float: the water on each crate) and `afterStep()` (after the post's:
  crates set afloat and let go, the otters, the toll, the race), and `end(outcome)` when the run ends (a rider aboard
  pays at the harbour, else swims off). It reaches the rest through a small host and the post: `Post.gain` and
  `Post.charge` (crates, fares, the toll, the race's bonus), `Post.setTrader` (the trader's board, its swap and
  goods), `Post.raceAt` (a landing the rival won offers a contract fewer), `Cargo.take(id, …, 'otter')` (a theft),
  and `BearWorld.crates` (Grab opens a crate). A crate is a dynamic body like a loose piece (small and low in the water, it feels no wind); the trader's raft is a
  fixed block like a jetty, and `Observation.encounters.avoid` tells the bots' lines to keep off it
  (`river/lines.ts LineQuery.avoid`); the otters and the rival courier are kinematic and have no colliders at all,
  so nothing they do can push the raft (the rival passes through it). A run with none hashes as before.
  `Snapshot.encounters` holds the fixed things (the same array all run), crates, otters, the other bears, the rival's
  raft, the toll and the race's legs; `Observation.encounters` the same for bots, in the river's frame.
- **The weather** (`src/sim/weather/`, numbers in `rules/weather.ts`, GAME-DESIGN §7). `planWeather` draws the
  run's weather when it starts: per stretch of a generated river (sky, wind, a rain squall, a fog bank), the dusk
  storm's hour, and the gusts' swells, each stretch from its own stream (`run:weather:<k>`), so the weather moves
  nothing else and one stretch's draw never shifts another's. Lightning has its own stream (`run:lightning`). A
  hand-made river is calm. `SimOptions.weather` (a name in `WEATHER_PRESETS`, recorded as `Replay.weather`) holds
  one weather for the whole run instead. Each tick, before physics, `Weather.step(tick, raftS, hour)` works out the
  weather at the raft: sky, rain, storm, the wind (m/s in the world, steady and gust), how wet the world is, fog,
  the last strike (tick, distance, bearing as a yaw), and the next stretch's forecast. The wind pushes the raft,
  what floats and what rides on it (§4); rain soaks the packages no net covers (`Cargo.rainOn`). The rest is for
  the look and the sound: `Snapshot.weather` and `Observation.weather` (`WeatherSnapshot`, the same in both).
- **The view's yaw lives in the sim.** The stick is camera-relative ("up the screen" is "away from the camera"), so
  the camera's heading is part of what an input means. The sim turns its `viewYaw` toward the chord from the
  centreline at the raft to the centreline 35 m + 4 s × speed further down, with a critically damped spring capped
  at 10°/s (`rules/view.ts`), and the renderer's camera takes that yaw exactly. A replay therefore means the same
  thing in Node and in every browser. The camera's distance, pitch, look-ahead, smoothing and shake stay the
  renderer's own (`render/camera.ts`); they run on the snapshots' ticks, so a stepped playtest takes the same
  picture every time.

## 4. Physics

- **Raft.** One dynamic Rapier body with one collider per cell: a flat-topped box from the cell's lowest part to the
  deck, so the bear walks smoothly over logs whose roundness is only drawn. Each collider carries exactly its
  pieces' mass, centre and inertia, worked out from their parts (`raft/hull.ts`, `cellMass`), not a density.
  The body's origin is the middle of the deck's top; the raft's frame has x to the right and z toward the stern.
  Each cell keeps lattice coordinates (i, j) for the raft's life (row 0 the starting bow row; a cell built beyond
  it may be at -1), and so its place in that frame: x = (i − ci)·1 m about the starting layout's middle. The
  per-cell arrays (pieces, HP, colliders, wear) are indexed by slot, `(j − j0)·cols + (i − i0)`, over the window the
  cells span (`raft/raft.ts`); when building widens the window, every slot is remapped (`Placed.regrid`). Breaking a
  cell removes its collider, rebuilds the hull and its water from the cells left, recomputes the mass (Rapier, from
  the colliders) and keeps the body's motion; if the tiller's cell went, the tiller moves to the stern of what is
  left.
- **Building** ([GAME-DESIGN §4](GAME-DESIGN.md#4-the-raft-health-cargo-bay-and-speed-in-one-grid)). Where a piece
  may go is pure rules on a `RaftPlan` (`raft/build.ts`): `check(plan, piece, {i, j, side})` says why not (occupied,
  apart, too big for 6 × 8, no float, inner edge, taken, tiller, one tiller, bumper) and what has to move (the oar
  back to a new stern row, a bumper out to a new cell's far side); `findSlot(plan, piece, at, facing)` picks the
  slot for the bear at `at` (raft frame) looking `facing` (yaw in the raft frame): within 1.5 m, not behind it,
  nearest a point 0.8 m ahead, valid before refused, turned the way it goes (a bumper out, the tiller astern), or
  null. `Raft.place(piece, hp, slot)` builds it in: a float piece grows the grid, rebuilds the hull and water, adds
  its collider, moves the oar or bumpers; a fitting adds its colliders (a net or a lantern on top of a float cell, a
  bumper on an outer side; the tiller is the raft's own, so `place` never takes a second). Mass and inertia come from the colliders again, and the
  body keeps its pose and the motion of every point (linear velocity at the old centre of mass carried to the new
  one, angular velocity kept). A piece keeps the HP it comes with. Fittings weigh as dead weight; a lantern only
  weighs for now. A **bumper** hangs a tyre collider on its side: a knock it takes costs its cell `DAMAGE.bumper`
  (half) of the HP and wears the tyre by the rest; the tyre goes at 0 HP (strain is not softened). Taking a piece off
  (the build screen's alone, §3) is rules too: `checkTakeOff(plan, piece, ref)` says why not (not there, fitted,
  split, too few, tiller) and where the oar goes when its cell comes off; `takeSlot` poses it as `slotAt` poses a
  slot to build; `slotNear`, `slotsFor` and `builtAt` find slots and pieces for the screen. `Raft.takeOff(piece,
  ref)` takes it off and returns its HP: a fitting's colliders go, or a cell's collider goes and the hull, water,
  mass and inertia follow as when a cell breaks off, the oar first moved to the cell ahead; the body keeps its pose
  and motion.
- **The slipway** (`structures/slipway.ts`, numbers in `SLIPWAY` in `rules/build.ts`): a run that starts at the post
  office has one on a bank of the head pool (`Scenario.slipway`: s along the river and the bank). The jetty is a
  static block to walk on; the pile is a list of pieces with HP (data, each also a fixed body where it lies on the
  jetty); the slip holds the raft as a kinematic body, level at its rest draft, its stern on the slip's head and its
  side 15 cm off the jetty, and eases it there again when it grows or gets heavier. `launch()` makes it dynamic,
  gives it a shove out of the slip, and the current takes it. A scenario's `script` places pile pieces and pulls
  the lever at fixed ticks (`slipway-build`), so building has a deterministic path without the bear.
- **The build API** on `Sim`, for the bear to call when it can (and `buildCheck` and `buildPlan` for the build
  screen, §3): `findSlot(piece, at, facing)`,
  `place(piece, hp, slot)` (a `Slot` or just `{i, j, side}`; null if refused), `launch()`, `lever()` (the handle's
  world point; pull it within `SLIPWAY.lever.reach`), `pile()`, `takeFromPile(index)` and `putOnPile(piece, hp)`
  (what the bear carries is `{piece, hp}`), and `takeAfloat(id)` (a one-cell loose piece out of the water, worn as
  it is). The snapshot carries `raft.fittings` (lanterns and bumpers, posed in the raft's frame), `ghost` (the slot
  the held piece would take; `?ghost=log` shows one from a fixed spot on the deck) and `slipway` (jetty, slip head,
  lever, pile).
- **Buoyancy is physical** (the owner's decision, [DECISIONS](DECISIONS.md)). `buildHull` turns the layout into the
  pieces' parts (`rules/pieces.ts`: logs, sealed barrels, plank boards, each a box or a lying cylinder of real size
  and mass) and cuts every part into upright **columns** about 0.5 m apart, four across a cylinder, each as tall as
  the solid there, with areas scaled so a part's columns hold exactly its volume. Each tick
  (`physics/water.ts`, `HullWater`):
  - the field is sampled once per cell (surface height, flow, surface slope);
  - every column lifts by ρ·g times its submerged share, through that share's middle, tipped with the surface
    (which nudges a floating body downhill). So only what is under water holds the raft up, a deck above the
    waterline only weighs, and the righting moment that resists a list comes out of the columns by itself;
  - each cell's sides that meet the water (no neighbour, or a shallower one) take form drag, ½ρ·C·A·|u|u on the
    velocity relative to the flow, with A the part of the cell's submerged outline its neighbour does not cover;
  - each cell's wet bottom takes skin friction and heave damping (the waves a bobbing raft makes);
  - all of it sums to one force and one torque about the centre of mass.
  Where a waterfall drops the water away, the raft simply flies.
- **Forces, not impulses.** Rapier spreads gravity over its solver's substeps (4 by default), so an impulse that
  cancels gravity lands all at once while gravity arrives in pieces, and the vertical velocity Rapier then reports
  is about 3/8 g·dt (7 cm/s at 50 Hz) off the body's real motion. Anything that damps on velocity then pushes on
  that phantom. Continuous pushes (water, steering) go in as `addForce`/`addTorque`, reset each tick, which Rapier
  spreads like gravity. Impulses are for true impulses only: a step, a landing, a hit.
- **What rides on the raft** weighs on it physically: the bear is extra mass at its feet, and its steps are
  impulses at its feet ([BEAR §4](BEAR.md#4-the-controller)). Ballast in a scenario is a collider of its own mass on
  the deck.
- **The wind** (`weather/wind.ts`, M5) pushes as the water's form drag does, on the air's speed past each thing:
  the sides of the hull's cells above the surface (pressure on the face it meets, suction on the one it leaves,
  `AIR`), and what stands on the deck as blunt loads (`AirLoad`: the packages, the bear with `BEAR_WINDAGE`, and a
  sail, which faces along the raft: its load counts only the share of its area square to the wind past it,
  `AirLoad.face`, with a bellied square sail's own coefficient, `AirLoad.drag`). `Windage.apply` adds the force where
  it acts, after the water's forces each tick, so a raft stacked at one end turns in the wind. Pieces afloat take it on their own sides, and packages in the water drift
  with it (`packageWind`).
- **The bear** (`src/sim/bear/`) is a parentless capsule moved by Rapier's character controller. The capsule takes
  part in no contacts (its own collision group, filtering everything out); the controller and the bear's probes meet
  the raft, pieces, cargo and the fixed world. It ticks right after
  `world.step()` in `Sim.step`, because scene queries see only what the last step built (a collider removed is gone
  from them at once; one created appears after the next step). Inside a query's filter, Rapier must not be asked
  about a collider (it is mid-query and throws, and the world can no longer be freed), so filters read only what
  the JavaScript side holds, such as a body's `userData`.
- **Tiller** (`raft/tiller.ts`). A sweep oar on a post on the stern edge (a collider with the oar's mass). While the
  bear is at its grip, the stick, in the raft's own frame, sets the blade's stroke (by default the page has made that
  stick from where the player points: point to steer, §8). The water's drag on the blade, at the blade's speed
  through the water, is added with `addForceAtPoint` at the blade behind the stern. So it turns the raft about its
  real centre of mass and rows it, and it fades as the stern already slides that way. It also samples the river at
  the blade, for the flow and the surface. The bear holds the oar only at the grip (`Bear.atTiller`): the tiller is a
  station (`bear/usables.ts`), Use within `TILLER.reachToUse` takes it, and the bear steps to the grip in
  `TILLER.stepTime`.
- **The rig** (`raft/rig.ts`, M5; numbers in `rules/rig.ts`): masts and anchors, top pieces that are stations with a
  job. A `Usable` with `work` takes the bear as the tiller does, does its job (`act`) the moment the bear gets to its
  point (`bear/states/station.ts`), and lets it go `work` s later (`bear/transitions.ts`), or at once if it stops
  being `ready` (broken off with its cell); `status` says what it is doing in a word, for the HUD and bots. A mast is
  set or struck: it swings up or down over `MAST.time`, its colliders following (`Raft.setLie`): standing, one box up
  to `MAST.collider`, below any bridge's deck; lowered, one lying along the deck in a group that meets nothing
  (`GROUPS.lying`), so it carries its weight and nothing else. Set, its canvas is an `AirLoad`; one that is up at all
  is lost (an event, `why: 'bridge'`) when the capsule from its foot to its head reaches into a bridge's deck
  (`deckOverhead`). An anchor is up or down: dropped, it lies on the bed where it went over and bites over
  `ANCHOR.bite`; its line then pulls the raft at the point it is made fast, level at the centre of mass's height, as a
  critically damped spring on the raft's mass (`addForceAtPoint`), no harder than it holds. Pulled harder, or in
  water faster than `ANCHOR.fast` where it can only drag, its place on the bed is dragged after the raft. A raft
  lying at anchor is not stuck. Each mast and anchor is hashed with its state; a scenario may start one struck or
  dropped (`fittings[].struck`, `dropped`).
- **Sinking and capsizing.** A raft whose deck's middle is `RUN.sinkDepth` under the surface has sunk; one tipped past
  `RUN.capsizeDegrees` for `capsizeSeconds` has capsized. Both end the run (`rules/run.ts`).
- **Rocks and banks.** Static colliders built from the field (`physics/banks.ts`): a pillar for each boulder, from
  below the bed to above any deck, and boxes every 3 m along both banks.
- **Blocks** (`physics/blocks.ts`, M3b): fixed boxes a scenario stands in the river (`Scenario.blocks`: s, d, the
  top's height over the surface, width, length, depth, and a turn and a tip for a ramp). The bear finds ground and
  edges on them by probing, as on any collider. The `yard` scenario (the bear's yard, on the still `yard` river) is
  built of them; the snapshot hands the placed blocks to the renderer (`Snapshot.blocks`, the same list every tick),
  which draws them as plain stone. A scenario may also start the bear ashore at a point (`start.ashore`: s, d, the
  top it stands on and its facing) and be `endless` (no stuck, no timeout: a place to play). Dev pages may hand
  `Sim.create` a `Scenario` object of their own (the bear playground's films do); a replay cannot name one.
- **Damage** (`raft/damage.ts`, numbers in `DAMAGE`, [GAME-DESIGN §4](GAME-DESIGN.md#4-the-raft-health-cargo-bay-and-speed-in-one-grid)).
  After each step it reads the contacts of every raft collider (`contactPairsWith`, then `contactPair`'s
  manifolds). Only rock and banks (static colliders) knock; something afloat only ever strains, and packages never wear it. A **knock** costs the cell 4 × (v − 1)² HP, v the fastest closing speed at the
  manifold's solver contact points, from the raft's motion before the step; a cell is charged once per contact, at
  its hardest, since the solver can take two steps over one knock. **Strain**: the force the raft is held with (the
  contacts' impulses over the step, by rock or by something afloat, as when driftwood caught on a boulder lies
  between them; on cells pressed for 0.3 s and not being knocked) wears the cells
  pressed, shared by how hard each is pressed, beyond what the lashings take. A cell at 0 HP breaks off with
  whatever no longer holds to the tiller's cell (`raft/breakup.ts`), and fewer than 4 cells left is `wrecked`.
- **Pieces afloat** (`raft/loose.ts`): what breaks off the raft, and driftwood. Each is its own body, with its own
  hull and `HullWater`. A piece that breaks off starts where it was, moving as that part of the raft moved, and
  passes through the raft (collision groups, `GROUPS` in `raft/raft.ts`) until the two are clear of each other: a
  piece knocked loose against a rock would otherwise wedge the raft there for good. After that it meets the raft as
  everything afloat does. Driftwood comes from the generator (`Driftwood` in `river/generate.ts`): the sim sets
  each piece afloat when the raft comes within 120 m along the river, level at its rest draft, and holds it where it
  lies with a soft damped spring (`Loose.hold`, a snag in the slack water) until the raft comes within 25 m; then it
  floats free. The sim lets go of a piece 150 m from the raft, or of the oldest beyond 24.
- **Packages** (`cargo/cargo.ts`, numbers in `rules/cargo.ts`). A package is a box of real size and mass. While it
  rests on the deck it is a collider on the raft's own body (`Raft.stow`), held where it lies: it weighs on the raft
  exactly where it is and moves exactly as the raft does. Whether it stays put is the sim's **grip rule**, not the
  engine's friction: Rapier lets a box resting on a turning, rocking deck creep a few millimetres a second, and over
  one run the helmsman's turns walked a crate of chickens half a metre to the bow and over it. Each step the sim takes
  what that point of the deck asks of the package (gravity, less the deck's acceleration there, plus the water's lift
  and the current's pull where the deck is awash) and splits it into the part pressing it onto the deck and the part
  along it. What friction cannot hold (μ 0.6), and any lift off the deck, adds up to a slide that spare grip brakes
  again; once that slide reaches 0.1 m/s the package breaks free with the motion it had and becomes a dynamic box of
  its own (CCD on). A knock frees it at once, a tilt past the grip in a few steps, and the solver's one-step shudders
  on a raft pinned on rock not at all: freeing on those shook packages loose and back again, and the raft's mass
  flickering with them kept it from settling into the pin that wears it free. It slides, tumbles and goes over
  the side as Rapier says; once it has lain on one of its faces, moving with the deck, for 0.3 s, it is held again,
  square on that face. A **net** is a 5 kg mat on its cell; the two packages it holds are colliders on the raft's
  body too, but they never break free. There is no joint, so nothing stretches or jitters, and they feel every jolt
  the raft does: the jolt (a package's change of velocity in one step, less gravity's) is what breaks fragile goods.
  When a cell breaks off, what was held on it is set loose where it was, moving as the raft was. Packages have their
  own collision group (`GROUPS.cargo`, which meets everything), and the raft's damage ignores them.
  A crate of chickens held on the deck shuffles now and then (`Cargo.wobble`): it is taken off the raft's body,
  moved a few centimetres where `roomFor` finds the deck clear, and held again, at times drawn from the run's own
  stream (`cargo:wobble`). Burst by a jolt, it lets its chickens out (`cargo/live.ts`): each is a small ball of its
  own (rotations locked, CCD on, in `GROUPS.cargo`) that rides the deck as any loose body does and hops by itself,
  its timing and direction from another stream (`cargo:chickens`); the bear's controller walks through them as
  through loose packages, and Grab takes one out of the world and back into its crate.
- **Everything afloat** (loose pieces and driftwood) uses the same buoyancy and drag, so it drifts the way the river
  says. A package in the water is simpler: lift by the share of its height under the surface and drag toward the
  water's motion, so it floats or sinks by its density and drifts with the current.
- **The bear** is a kinematic capsule that rides whatever it stands on in that body's frame, and presses the deck
  with its weight ([BEAR §4](BEAR.md#4-the-controller)).

## 5. The river field

- **The generator** makes:
  - a centreline spline parameterised by arc length s;
  - width w(s), a depth profile, bed height and the run's discharge Q.

  It bakes them into river-space grids (0.5 m along, 0.25–0.5 m across) holding flow (two values), depth, base
  surface height, turbulence, a foam source and an obstacle distance field.
- **Surface height** is h(x, z, t) = base(s) + standing waves in rapids + bumps over rocks + small travelling
  waves. It is one function written twice, in TypeScript and in GLSL, from one parameter table, and a parity test
  guards it.
- **World to river coordinates** by projecting onto the centreline, with a cached segment search.
- **Today (M3a)** every run plays the river its seed generates (`river/generate.ts`, numbers in `rules/river.ts`):
  - it lays out a run (`STRETCHES`): the post office's pool, then stretches that each start with a glide and
    chain segments (glide, bend, rock garden, rapids, narrows, waterfall, fork) as `FOLLOWS` allows, scaled by
    that stretch's ramp, with a landing between each two and the harbour at the end; a stretch still owing its
    `STRETCHES.bends` bends where it could end. `GeneratedRiver` lists the `stretches` and where the `harbour`
    starts; a run on a generated river finishes 20 m into the harbour's bay;
  - it picks one discharge for the river, a width and a speed for each segment, and the depth follows;
  - it turns the centreline through arcs, never more than `maxHeading` from the start's heading (so it cannot loop
    back over itself) and never tighter than `minRadius`;
  - it scatters boulders through rock gardens, rapids and each fork's fast channel, keeping clear a corridor
    (`BOULDERS.corridor`) round a line that weaves across the channel no faster than a raft can ferry there;
  - it fells trees (`STRAINERS`) from the outside bank of bends and either bank of rapids, measuring each with
    `placeStrainer` first and keeping it only if every boulder field's line still holds round it and a raft coming
    down can pass it (`passesStrainer` in `lines.ts`).

  The result is a `RiverSpec` for `river/polyline.ts`, which builds the field:
  - a Catmull-Rom centreline resampled every metre;
  - width and depth eased along it, and a parabolic bed;
  - a flow across the channel of v = v̄·(35/32)·(1 − u⁴) for u = d / half-width. That is the profile whose speed
    times depth integrates to the discharge, so the water speeds up where the river narrows or shallows (a test
    holds it to ±7 %);
  - bends (`BENDS`): by how sharply the river has turned over the last `trail` widths, the speed skewed toward
    the outside and the bed scoured deeper there, the surface water set toward the outside bank, and the surface
    banked up against it by v̄²/gR, in its height and its slope alike, so buoyancy holds a raft on the water's curve
    rather than letting its momentum carry it out;
  - flow parting round each boulder as potential flow round a cylinder, slowing in its wake, and churning white
    near it;
  - waterfalls (`RiverSpec.falls`, `RiverField.falls`): the surface draws down over the brink above a lip, then
    the whole drop lower below it, over a pool that boils white and slack at the foot of the fall (`FALLS`). Nothing
    scripts going over: past the lip the water under a cell is metres down, so the cell stops floating, and the
    raft tips, falls and lands. Each `Fall` gives the lip's place, heading, width, top and bottom and the speed
    over it, for drawing the curtain;
  - standing waves in fast water (`WAVES`, `river/waves.ts`): crests across the channel 2πv²/g apart, up to
    0.45 m high, flattening toward the banks. The field adds them to `surfaceY` and the slopes, so the raft rides
    them, and reports their height and phase per place (`waveAmp`, `wavePhase`) so the renderer draws the same
    waves from `standingWave`'s formula. `depth` and `centre(s).y` stay measured from the mean surface;
  - docks (`RiverSpec.docks`, `RiverField.docks`, `DOCKS`): jetties out from a bank (a stretch's docks, a landing's
    trading post, the harbour's pier), each with its footprint, deck height, mooring post and basket. Ahead of a
    jetty the field turns the water out round its tip, and in its lee slows it into an eddy. Physics stands each as
    a block from the bed to its deck (`buildDocks`), `lines.ts` treats it as moving its bank out, and
    `src/render/docks.ts` draws them all as one merged mesh;
  - fallen trees (`RiverSpec.strainers`, `RiverField.strainers`, `STRAINERS`): a trunk out from its bank and
    boughs off it, as `placeStrainer` lays them. The water flows through unchanged, as it does through branches,
    but churns white within `churn` m of the trunk. Physics lays the trunk and every bough as a fixed capsule
    (`buildStrainers`) whose friction grips whatever touches it (`grip`, the larger of the two), `lines.ts` takes
    the room beside a tree as the way past its crown, and `src/render/strainers.ts` draws them as toppled pines in
    one merged mesh;
  - low bridges (`RiverSpec.bridges`, `RiverField.bridges`, `BRIDGES`): a deck across the river `clearance` m
    over the highest water under it, on piers. The piers are boulders too (`Boulder.bridge` names the bridge), so
    the flow, the line finder and the bots treat them as rock, while physics builds them up into the deck
    (`buildBridges`, with the deck as a slab from bank to bank) and `src/render/bridges.ts` draws them as timber.
    `structures/bridges.ts` (`deckOverhead`) tells the bear (`BearWorld.overhead`) when its head is in a deck
    as what it stands on carries it on: the deck holds it back as a jolt of `JOLT.bonk`;
  - whirlpools (`RiverSpec.whirlpools`, `RiverField.whirlpools`, `WHIRLPOOLS`): a Rankine vortex laid over the
    flow. `sample()` (`swirl`) stills the river's own flow toward the eye by `hold`, adds the swirl (solid inside
    the core, falling as 1/r outside it, faded out over the outer half of the reach) with a slight inward `pull`,
    and sinks the surface into the hollow such a vortex makes, slope and all, so floating things slide in; the core's
    edge churns. `lines.ts` keeps a line `avoid` m off the core, the stuck rule spares a raft inside the reach, and
    the water's shader draws the hollow and the foam streaks from the same numbers (`uWhirlA`, `uWhirlB`) on a
    mesh that is fine there;
  - forks (`RiverSpec.forks`, `RiverField.forks`, `island(s)`): an island parts the river into two channels that
    rejoin below it. Each channel has its own width, depth and share of the discharge (`FORKS`), so one runs fast
    and shallow and the other slow. The field blends the one channel into the two over `FORKS.ramp` m at each end,
    turns the water outward round the island's head and back in round its tail, and reports the island as dry land
    (`inChannel` false, `groundY` rising from its edges like a bank). There `halfWidth(s)` spans both channels
    and the island. Physics stands the island as a row of pillars along its spine (`buildIslands`), and
    `lines.ts` treats it as a bank, so a line takes one channel or the other;
  - beaver dams (`ForkSpec.dam`, `RiverField.dams`, `DAMS`): a fork's slow channel closed at a share along its
    island. That channel keeps `seep` of the river and the fast one the rest, and above the parting the water on
    the dam's side leans toward the open channel (`damTurn`). Physics stands the dam as a fixed block (`buildDams`),
    `lines.ts` treats its channel as shut from the island's head down, and `src/render/dams.ts` draws it;
  - biomes (`RiverSpec.biomes`, `RiverField.biomes`, `BIOMES` in `rules/biomes.ts`): spans of the river, each in
    one biome, cut at the landings' middles; `river/biomes.ts` blends two across `BIOME_BLEND` m round each cut. The
    generator picks one biome a tier from its own stream (`river:biomes`), and each stretch's biome weights its
    segment kinds and its hazards' chances. A river without spans is all pine gorge. The renderer reads them for
    the land and the look (`render/biomes.ts`).

  The boulders are also static cylinders in Rapier (`physics/banks.ts`), from the bed to above any deck.
  `river/lines.ts` finds the clear line a raft of a given width can take down a stretch: a grid search along and
  across the river with a limit on how fast the line crosses. `river/invariants.ts` lists what every river must
  keep, and it holds that such a line runs through every boulder field. The unit tests check those rules over
  100 seeds, and `npm run balance` over 1,000. `generatedRiver(seed)` keeps the last few rivers, so a restart does
  not rebuild the view. The hand-made rivers (`river/sample.ts`, by name in `HAND_MADE`) remain for scenarios:
  the sample river for `bend` and `narrows`, the rock river's boulder for `ram` and `knock`, the falls river's
  3 m waterfall for `falls` and `plunge`, the fork river's island for `fork`, the strainer river's fallen tree on
  the outside of a sharp bend for `strainer`, the bridge rivers' low bridge for `bridge` (2.1 m over the water)
  and `low-bridge` (1.5 m, under a standing bear), the whirlpool river's whirlpool for `whirlpool`, the dam river's
  dammed fork for `dam` and `dam-pond`, and the lab river (every kind of water in 530 m, for M1's water lab) for
  `lab`. A `PolylineRiver` keeps its `spec`, so a test can build the same river with a part left out.

  Not yet:
  - baked grids and the GLSL twin (M1);
  - streaming chunks: measured in M3b and not needed yet (§6).

## 6. Rendering structure

`src/render/` mirrors the sim: views for river chunks, terrain, raft, bear, packages and effects. It reads a
snapshot each frame and interpolates, and it never writes to the sim.

**The whole river is built at load** (`View.setRiver`), not streamed. M3b measured it on the phone tier (2026-12-12,
[LOOK §7](LOOK.md#7-quality-tiers-and-budgets)): the longest of 300 generated rivers (1.3 km) takes 0.6 s of building on
the dev machine and 3 s with the CPU slowed 4× (a mid-range phone), holds 17–22 MB of geometry and a 15 MB heap, and
draws 105 calls and 241 k triangles on average along the run (129 and 303 k at most) against the phone's 150 and 400 k,
because three.js culls the water's 48 m chunks, the banks' 48 m chunks and the ground's tiles of 32 grid cells on its
own. Since M6 every tier cuts them coarser for wide views (`Quality.terrainTile`, `bankRows`, `waterChunks`,
`terrainFar`; LOOK §7): the ground's tiles are 128 cells of a desktop tier's grid (256 m on `high`, 320 m on `medium`)
and 64 of the phone's 4.5 m grid (288 m), the banks' chunks 384 m, the water three chunks to a mesh, and each frame
`TerrainView.lod` draws a tile or bank chunk past the tier's reach of the camera (400 m on `high`, 350 m on `medium`,
300 m on a phone) at every other grid line or column, from a second range of its own index (one buffer, so nothing is
uploaded as it switches; skirts under the tiles' edges hide the seams). A five-stretch river (1.8 km) builds in 0.8 s
(4 s slowed). Streaming would cost seams and popping for no gain yet. When it is needed (M5's 2.2 km rivers on slow
phones, or bigger worlds), the seam is `View.setRiver`: water (`water/layout.ts`), banks and ground (`terrain.ts`) are
already cut into chunks along s, so a worker builds the chunks within a few hundred metres of the raft and the view adds
and drops them. The props were the exception, one instanced mesh per kind for the whole river with a fixed count per
tier, so a longer river got sparser forest; since M5 a river gets as many per metre as the lab's at any length, and each
kind's instances are cut into meshes for 300 m squares of ground, drawn only within that kind's reach of the camera
(trees 1.6 km, boulders 1 km, rocks 800 m, bushes 700 m, grass 260 m; 60 % of that on phones, where the haze hides it).
A phone's props are also lean (`Quality.leanProps`): one rock and one boulder shape instead of three and two, shadows
from trees only, and only the chunks near the raft drawn into its shadow map (`PropsView.castNear`). On five-stretch
rivers (seeds 1, 3 and 7, the helmsman, 2026-12-13) the emulated phone draws 93–104 calls a frame on average and at most
140, and at most 268 k triangles (LOOK §7).

What M0 settled ([LOOK.md](LOOK.md) has the reasons):

- **Every look number is in `src/render/look.ts`** (exposure, sun, haze, sky, water colour). They change how things
  are drawn, never what happens, so `window.__game.tune(key, value)` changes them live and agents write the result
  back.
- **Light in the sky's own units.** Sky.js draws the horizon at a radiance of about 6, so the sun's light is about
  32 and the exposure about 0.12 (AgX). `render/skyModel.ts` ports Sky.js's scattering to the CPU, so the fog colour
  is the horizon's colour and the ambient light is the sky's irradiance, both at any time of day. The exposure
  follows the light partly (`exposureAdapt`), as an eye adapts. After sunset the moon is the light (`render/night.ts`:
  `SkyRig.sunDir` is the light's direction, the moon's at night, and `solarDir` the sun's), and a dome added over
  Sky.js draws the night sky, which the sky's light, the haze and the bake take in.
- **The sky is baked** when the time of day changes: a cube render target (half float) that the water reflects, and
  PMREM from it for every other material. A dim ground disc in the bake stops the lower half of the environment
  from lighting things as if from a second sky.
- **Water** is a ribbon of chunked meshes along the river, with per-vertex flow, depth and turbulence. The fragment
  shader scrolls two normal-map layers along the flow (two phases, so they never stretch), reflects the baked sky,
  adds sun glitter, scatters light in the water body by depth, draws foam in rapids and at the shore, and writes
  premultiplied alpha so the bed shows through the shallows.
- **Terrain** is a grid for the hills plus a mesh aligned with the river for the bed and banks, dense at the water's
  edge, because a grid cannot draw a clean shoreline at a few metres a cell. The grid sinks out of sight under the
  bank mesh. The bed's colours are absorbed by depth on the CPU, so the water's own colour adds only scattering.
- **Quality tiers** (`render/quality.ts`): phone, medium and high, from the GPU's name and the user agent, or
  `?quality=`. They set pixel ratio, antialiasing, shadow size, tree and rock counts, terrain step and the
  normal-map size.
- **Building** (`render/build.ts`, hosted by the raft's view): the ghost of the held piece (green where it may go,
  red where not, float pieces from the raft's own builder so a ghost looks as the piece will), lanterns and bumpers,
  and the slipway: the jetty on piles, the slip's head, the lever and the pile, drawn where the snapshot puts them.
  While the build screen is open its ghost (`View.buildGhost`, from `Sim.buildCheck`) takes the snapshot's place,
  drawn over everything (`GhostLook` `place` and `take`: no depth test, on `LAYER_FX` after the water, which would
  otherwise bend it and foam over it), so the whole piece shows from above; one marking a piece to take off is drawn
  a little bigger than it. `View.deckPoint(x, y)` finds the point on the raft's deck under a point on the page and
  `View.deckScreen` the way back. The camera's build view (`CameraRig.bench`: a box in the raft's frame and the share
  of the canvas to fit it in) eases in over the river camera: 64° down, bow up the screen, the box's corners fitted
  to that share by projecting them (`render/camera.test.ts`). A cell that leaves the raft while the slip holds it was
  taken off, so it throws no splinters (`fx/impacts.ts`).
- **The rig** (`render/rig.ts`, M5, hosted by the raft's view): masts and anchors, which move, posed between two
  snapshots: a mast's spar on its pivot as far up as the snapshot says, its canvas a small grid bellied each frame by
  the wind past it (the snapshot's, in the raft's frame), a pennant streaming downwind; a mast lost to a bridge falls
  astern in the world; an anchor over the side runs its line from the coil over the deck's edge down to where it
  lies. The bear's paws find the station it works there (`RaftView.grips`).
- **The lanterns' light** (`render/lanterns.ts`, M5): a fixed number of point lights per tier (`Quality.lanterns`),
  put in the scene the first time a lantern is aboard and kept for the river, so the lit materials recompile once;
  dark by day, they come up at sunset. The water's shader takes their light and glints itself
  (`WaterView.setLamps`), as it does the sun's.

What M2 settled ([BEAR §5](BEAR.md#5-the-animation-runtime)):

- **The bear is drawn by `src/render/bear/`** and nothing else: `BearView` takes the sim's `BearSnap` at two ticks
  (the `bear` part of the snapshot, `src/render/bear/snapshot.ts`) and draws between them. The controller that
  writes it is `src/sim/bear/`; the two meet only in that interface, so either can change behind it.
- **It blends poses itself** instead of using three's `AnimationMixer`: it samples each clip at a time it chooses
  (often the sim's own state time), blends by weight per bone part, writes every bone each frame, then runs the
  procedural layers (squash, lean, float, foot and arm IK, head look). Its numbers are `BEAR_LOOK`
  (`src/render/bear/tuning.ts`).
- **On a moving body** the view places the bear by its pose in that body's frame (`groundBody` and `lx ly lz lyaw`)
  and the body's interpolated matrix, so it rides a rocking raft without lag or slip.

What M1 settled (the water lab; [LOOK.md](LOOK.md) has the techniques and numbers):

- **The frame is a pipeline of passes** (`render/post/pipeline.ts`), split by camera layers (`render/layers.ts`):
  `LAYER_WORLD` (0) is everything opaque, `LAYER_WATER` (1) the river and the waterfall curtains, `LAYER_FX` (2)
  spray and mist. Shadows and the opaque world go into a half-float target with a depth texture; ambient occlusion
  reads that depth; a copy of the opaque colour, with its linear depth in alpha, is what the water refracts,
  reflects (screen-space) and measures its thickness against; the water and then the effects draw into the same
  target, depth-tested against the world; then bloom, the composite (occlusion, haze and mist, exposure, tone
  mapping, the grade) and anti-aliasing onto the screen. No `EffectComposer`: each pass is a few lines, and the copy
  is shared. Alpha in the HDR target marks where ambient occlusion applies (1 on the opaque world, 0 where water or
  a curtain covers it). `post/timer.ts` times each pass on the GPU where the timer query exists.
- **The water** (`render/water/`) replaces M0's single file:
  - `layout.ts`: the ribbon along the centreline, carried past both ends, cut into 48 m chunks; the field texture,
    the water's mesh, the banks and the props all place themselves with it, so they agree to the centimetre;
  - `field.ts`: the field bake, per chunk into a half-float texture array (rows every 0.5 m, 128 columns on high):
    flow, turbulence and foam, the foam carried downstream row by row from where white water starts;
  - `mesh.ts`: each chunk's grid, finer where waves stand or the surface bends over a brink, and cut at each lip;
    every vertex carries its place in the river (s, d), its place in the field texture, the waves' height and phase
    and the river's frame;
  - `material.ts`: the river's `ShaderMaterial`, opaque, with its own lighting; `waveGlsl.ts` is the GLSL twin of
    `src/sim/river/waves.ts`, so the vertex shader raises the very waves the sim floats the raft on;
  - `falls.ts`: the waterfall curtains, blended over the river's surface after it;
  - `ripples.ts` and `wakes.ts`: the wake simulation on the GPU, and what pushes it, read from the sim's snapshots;
  - `textures.ts`: the procedural ripple normals, foam lace and caustics, made at load from seeded noise;
  - `parity.ts`: reads the mesh and the field back from the GPU and compares them with the sim (PLAYTESTING §9).
- **The water no longer draws over the bed with alpha** (M0): it is opaque and takes what is under it from the scene
  copy, so the bed's colours are no longer absorbed on the CPU; the water shader does the absorption along the view
  ray.
- **The ground** (`render/ground.ts`): five procedural layers (grass, earth, gravel, sand, rock) in a texture array
  and one `MeshStandardMaterial` patched to blend them by per-vertex weights, triplanar on steep rock, with a wet
  line from the water's height at each vertex. `render/terrain.ts` paints the weights from the river (speed, depth,
  the shore, fast water, falls, islands). The bank mesh has rows either side of each lip, so the bank steps down
  with the water.
- **Props** (`render/props.ts`): trees, bushes, grass, reeds and rocks as instanced meshes, generated in code, with
  wind sway and a wet band patched into three's materials, cut into 300 m chunks that `PropsView.cull` shows within
  each kind's reach of the camera (`Quality.propReach` shortens it on phones); the sim's boulders; `render/docks.ts` (M4) adds the
  jetties as one merged mesh. Choices that the pine gorge does not make (snags, groves, flowers, thinning) come from
  a hash of the place, not the props' stream, so a river all in the pine gorge is laid out as it always was.
- **Biomes** (`render/biomes.ts`): each biome's land (read by the terrain and the props through `landAt`) and look
  numbers; `BiomeLooks` writes the look numbers for the biome round the camera into `LOOK` and restores them
  when the river goes.
- **Encounters** (`render/encounters/`, M5): the otters, crates, the toll keeper's booth and the bridge's sign, the
  trader's raft and the rival's raft, built from primitives in vertex colours (`shapes.ts`) and placed from
  `Snapshot.encounters`. Each fixed thing is one merged mesh; the otters are one instanced mesh per pose, the crates
  two (wood, and metal that shines), the rival's raft two (its oar moves). The other bears are `BearView`s of the
  bear's own model with another helmet colour and fur (`BearView.load(url, tint, fur)`), animated from a `BearSnap`
  the view makes for them (standing, waving, rowing at their own oar). Only what is near the camera is drawn.
  Crates afloat and swimming otters push the wakes.
- **Effects** (`render/fx/spray.ts`): spray and mist particles simulated on the CPU with the renderer's own seeded
  random numbers (never the sim's streams), drawn as one instanced mesh on `LAYER_FX`, soft against the water and
  the scene's depth.
- **Weather** (`render/weather/`, M5; [LOOK §3](LOOK.md#3-light-sky-and-air)). `WeatherView` reads
  `Snapshot.weather` from the last two ticks each frame (`read`), then hands each part to what draws it:
  - `sky.ts`: the grey deck and the storm patched into Sky.js's shader, and their light worked out on the CPU in
    `SkyRig` (`setWeather`, quantized in 20 steps because each change re-bakes the environment); lightning goes
    through `SkyRig.setFlash`, which lights the sky, the haze and the hemisphere light for a moment without a bake;
    under a closed deck `SkyRig.shadows` fades the sun's shadows out, and the water's glitter with them
    (`WaterLight.shadows`), and `PostFrame.shadows` skips their map. At night the same share dims the moon (it is
    `SkyRig.sun` then), and `NightSky.set` takes how much of the night sky's blue shows past the deck and how much
    of the moon's disc, its stars fading with any cloud;
  - `rain.ts`: the streaks, one instanced mesh on `LAYER_FX` in a box that travels with the camera (`Quality.rain`
    drops per tier); the rings are drop dents in the ripple field's own wave step (`water/ripples.ts`);
  - `wet.ts`: one uniform the ground's and the rocks' materials share (darker, glossier);
  - `fog.ts`: the fog banks as a row of Gaussian puffs along the centreline, integrated in closed form in the
    composite (`PostFrame.fogBlobs`), and the rain's shorter haze through `PostFrame.fogNear`/`fogFar`;
  - the wind to the plants' sway and lean (`PropsView.update`) and to the spray (`SprayView.setWind`).

  Like `BiomeLooks`, it reads `LOOK` (the `Weather` group) at use time and never writes it.
- **Debug and measurement:** `View.setTiming(true)` turns the GPU timer on; `View.metrics()` gives per-pass and
  per-frame GPU milliseconds, the render's CPU time per frame, draw calls and triangles (counted from the end of one
  frame to the end of the next, so a sky bake asked for between frames counts in the frame it holds up);
  `View.parity()` runs the parity check; the game's `?debug=render` and the water lab show them.

## 7. Save data, UI and audio

- **Save data** (`src/game/save.ts`). One versioned JSON object in `localStorage` (`rapid-post.save`), version 2:
  settings (quality, volumes (master, water, effects, menus, music), mute, key and gamepad bindings, hints, the shake
  and hit-stop, vibration, how the stick works the tiller: `'point'` or `'classic'`), records (best distance, best
  haul, runs, runs to the harbour), stamps and unlocks, `postcards` (how many of each recipient's cards have come, by
  name: names without a story are kept for a newer build, counts are capped at 12) and `daily` (the best on each of
  the last `DAILY_DAYS`, 7, days' rivers, oldest first: date, seed, best distance, best haul, runs). Version 1 had
  neither; its step in `MIGRATIONS` starts an old save with no postcards and no daily bests. `migrate()` reads any
  save (older versions step through `MIGRATIONS`, damaged fields fall back to defaults, a newer version is read as
  far as understood), and `SaveStore` keeps it: `update(change)` writes and tells listeners, `recordRun()`,
  `recordDaily(date, seed, run)` (the day's best; another seed for that date starts it afresh), `daily(date)`,
  `exportText()` and `importText()` (which tests use). A browser that will not keep it (a private window) plays on
  with defaults. To add a field: give it a default in `defaultSave()`, sanitize it in `migrate()`, and if an old
  field changes meaning, bump `SAVE_VERSION` and add a step to `MIGRATIONS`.
- **UI** (`src/ui/`). The HUD and menus are DOM over the canvas, styled by `src/ui/style.css` (the look: LOOK §9).
  A menu is a *screen*: a full-screen element (class `screen`, `dim` to shade the game) holding a card, opened and
  closed through `MenuNav` (`nav.open(screen)`, `nav.close(screen)`), which moves a visible focus by keyboard
  (arrows and the bound movement keys), gamepad (d-pad and stick, A, B, LB and RB for tabs) and pointer, plays the
  click sounds, hides the touch controls, and on closing the last screen swallows whatever is still held so the
  press that closed it does not reach the bear; a button held as a screen opens (the Start that paused) does not
  press anything on it. A control's `data-sound` names its sound (`select` when it names none; `start`, `back`,
  `toggle`), and `none` leaves it to the screen, which sounds once the press has done its work (a board's rows, the
  stamp book's unlocks). A screen with `startPauses` (a run's board, over the running clock) lets Start and Esc
  reach the game's own pause instead of going back, and `nav.pause()` does the same for a button on it. Every
  button, input, link or `[data-nav]` in an open screen is reachable, unless its `tabIndex` is -1;
  `nav.adjustable(el, fn)` gives left and right to a slider. `src/game/app.ts` decides when screens open: the title
  (skipped when the address drives the page or asks for `?daily`), pause, the end of a run, Settings, the stamp
  book. Every HUD state has a page in `dev/hud.html` (`?state=`).
- **The build screen** (`src/ui/builder.ts`, M6; GAME-DESIGN §2). `BuildScreen` is a screen through `MenuNav`
  over the raft in the slip: a head (hint, Done, pause), a stage the camera frames the raft in (`CameraRig.bench`,
  the stage's share of the canvas) and a tray of the pile's kinds with their counts. It reaches the page only
  through a `BuildHost` (`src/game/app.ts`): `Sim.buildPlan` and `buildCheck` to ask, `Game.build(action)` to send
  (the next tick's `InputFrame.build`, one a tick), the snapshot's pile, `View.deckPoint`, `deckScreen` and
  `buildGhost`, the camera's bench. Pointer events (mouse and touch alike; a finger's drag aims
  52 px above it) pick a slot under the pointer with `slotNear`; the keys and the pad move it with `MenuNav`'s
  `steer` hook (a direction the screen keeps) and `grab` (Grab, as A), and `escBacks` lets Esc and B go back while
  Start still pauses. It sends a build only when `buildCheck` passes and waits for that build's tick before the
  next, and hears what came of it from the sim's events after each tick (`BuildScreen.tick`: `refused`, `build`,
  `unbuild`). `Game.building` holds the bear still while it is open, as a board does. The app opens it when the
  player closes the post office's board, and from the HUD's Build button (B, or a gamepad's View button, unless
  bound) while the slip holds the raft on the player's own run; the launch, a tool's call or a new run closes it.
- **The run's screens** (`src/ui/screens.ts`, `board.ts`, `shop.ts`, `boons.ts`, `answer.ts`, `summary.ts`,
  `stampbook.ts`, `stamps.ts`). While `Snapshot.post.board` is open and the player drives, `RunScreens` opens one
  screen through `MenuNav` with what `offers` holds; a press calls `Game.choose(code)`, which sends the code in the
  next tick's `InputFrame.choice` (one a tick), and the page holds the bear still while a board is open (the sim keeps
  running: the clock runs at a landing). B is Done. Start and Esc pause over a board (its `startPauses`) and Resume
  comes back to it; the pause button in its head does the same for a finger (`nav.pause()`), since the HUD's is under
  the screen. A press is answered once the sim has had it: after every tick the app hands the board the code that tick
  sent (`Game.sentChoice`), the snapshot it left and the sim's events, and `verdict()` (`answer.ts`) reads what came
  of the press: the coin once the snapshot shows the thing bought, a click for a contract taken or a boon picked, back
  for a contract put back, and for a refusal the back sound, the row's shake and the sim's reason on the board for
  3.5 s (from its `bought` and `contract` events; where an event gives none, the offer's price, the coins and `take`
  say why). Rows the sim would refuse stay pressable, faded, so it can say why. A landing's counter gives the next
  stretch's forecast from `Snapshot.weather.ahead` (`ui/weather.ts` `forecastText`), and the HUD the wind beside the
  speed (`windGauge`: the wind turned to the screen by `viewYaw`). The ledger in the corner shows the clock, the
  coins and what is owed where. A delivery's reward is drawn there (`ui/rewards.ts`): `Rewards.tick` reads each tick's
  `delivered` events and `frame` flies the coins (pooled spans in one layer, by the run's shown time, so a hold stops
  them and the slow beat slows them) from the basket or the dock, projected through the camera each frame, to the
  ledger's coin count, which shows the coins less those still in the air (`RunScreens.coinsAway`); its stamp count
  thumps up 0.32 s after. `packages.ts` holds the words for a package, so the boards, the ledger and the summary say
  it the same way: what it is (the contract's `item`: a stove, honey), what to mind about it, a perishable's `worth`
  now and an express package's metres to its `due`. The end card carries `summaryBlock(run, save, { openStamps,
  postcards, openStory })` (`Hud.endExtra`): the stamps the run earned and, on the player's own run (`save` given),
  the stamps to spend, the next unlock and a button to the stamp book, then each postcard the run brought (a button to
  that bear's story), the river strip, the deliveries and the failures; it buys nothing. `StampBook` (off the title
  and the end card) has two tabs: Stamps lists every unlock and buys them; Postcards lists every bear (`collection()`:
  the cards that have come and those to come) and opens one's story, card by card, with sealed places for those to
  come (`show('postcards', name)` opens it straight away; LB and RB turn to the next bear). `ui/stamps.ts` banks a
  run's stamps on the save (`bankRun`) and spends them (`buyUnlock`), and the app passes the unlocks owned to the next
  run (`RunSetup.unlocks`; none on a page an address or a tool drives, so those runs are the same everywhere).
  `ui/postcards.ts` banks a run's cards (`bankPostcards`: each name the sim gave moves that story on by a card until
  it is told) and draws them; the words, homes and stamps are content in `ui/stories.ts`, keyed by the recipient's
  name, never in the sim. The screens hold no rules: what is offered, taken or refused is the sim's.
- **The day's river** (`src/game/daily.ts`). The page makes a seed from the local date: `dailySeed('YYYY-MM-DD')`,
  FNV-1a over the date and a murmur finaliser into 1 to `MAX_SEED` (tests pin its values, as changing it changes
  every day's river). The sim is handed it like any seed and never reads the clock. Today's river on the title and
  `?daily` start a run on it (`?daily` skips the title but is the player's own run, unlocks and all), and Go again
  keeps it. Any run of the player's on today's seed (or yesterday's, for a run that went on past midnight: `dayOf`)
  counts toward that day's best (`SaveStore.recordDaily`), which the title's button and the end card show.
- **The sky's hour** follows the run's clock (`Snapshot.post.hour`), unless `?time=` or `window.__game.setTime` set
  it. The sun, its light and its shadows move every frame (`Sky.moveSun`); the reflections and the environment re-bake
  in five-minute steps (`Sky.setTime`), since each bake costs a few milliseconds and about 55 draw calls.
- **Audio** (`src/audio/`). One `AudioContext`, made on the first touch, click or key (and resumed after the phone
  takes it away), through a compressor; four buses (water, effects, menus, music) with the player's volumes (each the
  square of its slider), the water, effects and music ducked by the scene (quiet on the title but for the music, under
  the pause card, the music to half; nothing while a river is carved). Every sound is synthesized into a buffer at
  unlock (`synth.ts`): the menu sounds a first press may make within that press (4 ms on a desktop), then the rest one
  variant per timer between frames (about 90 ms in all on a desktop, 320 ms on a CPU slowed four times, the longest
  job 20 ms there). One-shots play with a little random pitch, a cap on voices (10 on the phone tier, 24 elsewhere)
  and a minimum gap per sound. The river (`river.ts`) is three looping noises through filters in layers (calm,
  current, rapids, falls) whose levels follow the field ten times a second: the water's speed at the raft, the
  roughest water within a few tens of metres up and down stream, the nearest fall's drop and distance, panned. The
  weather (`weather.ts`, M5) adds rain and wind on the water's bus (two filtered loops each, one on phones), following
  `Snapshot.weather` the same way, and thunder from the bank for each new strike, delayed by its distance over the
  speed of sound. The cues (`cues.ts`) read each tick's sim and bear events and the snapshots (footsteps from the
  bear's stride, creaks from the raft rocking under load, splashdowns from falls) through `Game.onTick`; ticks in a
  burst (a tool stepping) make no sound. A delivery's coins ring as they land on the ledger and its stamp thumps
  (`ui/rewards.ts` `onSound`). The menus' sounds come from `MenuNav` and from the screens once a press has done its
  work (the board's answer, the stamp book's stamp); the end card rings the coin as its stamps land (`STAMPS_LAND_MS`,
  560 ms after it shows, on the player's own run when it earned any), and each new postcard's postmark lands with the
  stamp's thump (`POSTMARK_LAND_MS`, 1250 ms, then every `POSTMARK_STEP_MS`, 350 ms, the times style.css strikes
  them). The sim never makes a sound.
- **Music** (`src/audio/score.ts`, `music.ts`). The score is pure: `barOf(section, n)` gives bar n of a section's
  four-bar round (its notes by beat, voice, pitch, loudness and length, and the bar's pad), `stingOf(kind)` a sting.
  `Music` plays it on any `BaseAudioContext`: a timer every 0.1 s schedules each note that starts within the next
  0.4 s on the audio clock (never per frame, so a slow frame never makes it stumble), the strings from four
  Karplus-Strong buffers (`synth.ts` `pluck`, made among the unlock jobs after the noises) played at other pitches by
  speed, the pad from oscillators; a voice cap (10 on the phone tier, 18 elsewhere, 4 more for the bass and tune)
  thins the picking first. A section asked for starts at the next bar's line, from the top of its round; a sting
  comes in on the next beat after what is already scheduled, the bar's pad letting go, and the round starts again
  after it. `MusicSound` (also `music.ts`) is the page's side, told each frame where the page is: the title's
  section, calm, busy while `RoughWater` finds rough water round the raft or a fall's lip within 45 m ahead (four
  times a second, held 6 s once the water calms; only on a stretch), night after `CLOCK.dusk`, and quiet once a run
  has ended; a run reaching the harbour or lost (sunk, capsized, wrecked) gets its sting, and `cues.ts` keeps the
  end's jingle quiet then (`musicStings`). `dev/music.html` renders it offline and checks the samples.
- **The rumble** (`src/game/haptics.ts`). `Juice.onBeat` (a big knock, a break, a basket catch, the raft lost) and
  the end card's postmarks call `Haptics.play(beat, device, now)` on the player's own run: the first gamepad's
  `vibrationActuator` while the gamepad is the device in use, `navigator.vibrate` while it is touch, nothing
  otherwise; a rumble is dropped within 90 ms of a stronger one. Settings' Vibration (`settings.vibration`).
- **Loading** (`src/ui/loading.ts`). `#loading` in `index.html` shows before any script; the boot names its
  stages on it and waits for whatever the first frame needs: wrap such a promise (a model) in `track()`. It
  returns as a veil while a new river is carved. A failed boot writes "Something went wrong: ..." into it.
- **Installing** (`src/game/install.ts`, `public/manifest.webmanifest`, `vite.config.ts`). The manifest and icons
  (drawn by `node tools/icons.ts`) make the game installable; the build writes `sw.js`, which caches the game
  page's files (its bundle graph and `public/`) under a version made from their contents, serves them cache first
  and the page network first, so the game opens offline and a new build replaces the cache. It registers only in a
  build, after load; the dev server never has one. The title shows Install where the browser offers it.

## 8. The browser loop

- **One direction.** Each tick the page samples keyboard, gamepad and touch into one `InputFrame`, calls
  `sim.step(input)`, and keeps the last two snapshots. Each display frame the renderer draws between them, by the
  fraction of a tick that has passed. Nothing in `src/render/` or `src/game/` writes to the sim, so a bot, a replay
  and a person all drive it the same way.
- **Point to steer** (`src/game/steer.ts`, numbers in `STEER`, `rules/raft.ts`). While the bear is at the tiller
  and Settings say `'point'` (the default), `Game.tick` turns the player's stick, a direction on the screen, into
  the tiller's own stick before the sim sees it: turn toward that heading, damped by the raft's yaw rate, and row by
  how near the raft faces it. It reads the raft's yaw, its yaw rate (from the last two snapshots) and `viewYaw` from
  the snapshots, and works in `dmath`, so the same stick makes the same frame in every browser. The frame the sim
  gets is the one recorded, so a replay plays the assist's frames back without it, and the sim, the bots, the hashes
  and the balance never see it. Bots, replays and tool frames go as they are (`__game.step(n, input, { point })`
  and `rp act --point` steer a tool's stick as the player's is).
- **The clock** belongs to `src/game/loop.ts`: real time by default, and paused, stepped or sped up through
  `window.__game` and URL parameters ([PLAYTESTING §8](PLAYTESTING.md#8-debug-api-and-url-parameters)). Tests advance
  ticks, never wall-clock time.
- **Long frames** are capped at 5 ticks (0.1 s) of catch-up, so a stalled tab slows the game rather than leaping it.
- **The hold and the slow beat** (`src/game/juice.ts`) bend the page's time, never the sim's. After each tick
  `Juice.tick(sim, prev, next)` reads the sim's new events: a knock from 0.3 of the camera's sense of its size
  (`hitTrauma`) asks `loop.hold()` for 60 to 120 ms by its size, a cell broken off for 120 ms (one hold at a time, at
  most 0.25 s). In a hold the loop steps no ticks, gives the frame `rate` 0 (the bear's animation and the effects
  stand still, the camera holds its shake back until it lets go) and counts the time it held; afterwards it makes that
  up at a quarter over real time until it is paid, ticks stopped mid-frame by a hold included. A package the bear
  threw that the page sees will land in its own taken contract's basket (its velocity from the last two snapshots,
  within the basket's reach and 0.14 s of landing) sets `loop.scale` to 0.4 until 0.08 s after it lands (0.6 s at
  most), eased in and out over 0.07 s. Both only on the running clock at normal speed: a tool's step or advance, a
  paused game and a sped-up one are untouched. Settings' shake toggle (or reduced motion) turns the hold off, not the
  slow beat, which only slows what is already on the screen. The sim steps the same ticks with the same inputs either
  way, so a run's hashes and its replay are unchanged (`src/game/juice.test.ts` checks both beats against
  `runHeadless`).
