# Roadmap

What gets built in which order, what "done" means for each milestone, and the risks. Update the status table when a
milestone starts or ends.

| Milestone | What | Status |
|---|---|---|
| M0 | Foundation and harness | done 2026-12-12; CI passes on GitHub, and since 2026-12-13 every push to main that passes is deployed to GitHub Pages |
| M1 | The water lab | built 2026-12-12 and merged into main: the water lab, every row of LOOK §2 on every tier, the post pipeline, the gallery, parity and `npm run perf`. `high` holds its budget; the owner's gate and a real phone are still to come (see below) |
| M2 | The bear | built 2026-12-12 and merged into main: the bear built and checked, its animation runtime, the playground, the debug menu and filmstrips, and the controller (`src/sim/bear`). Still to do: the owner gate (see below); the playground and films run on the real controller since M3b |
| M3a | River and raft sim | done 2026-12-12: physical buoyancy, the bear's weight and push, the tiller, the river generator, `npm run balance`, damage and breaking, driftwood, cargo with nets, waterfalls, standing waves and forks. On 1,000 seeds the invariants hold, the helmsman gets through 99.4 % and the idle bot 60 % (see below) |
| M3b | The raft on the river | done 2026-12-13 (started 2026-12-12): building by hand and the slipway, and the bear's controller in the sim, merged into main; then the rigged bear in the game, every run starting at the post office with the raft built by hand, the debug menu in the game, and the playground on the real controller; the river camera and the view's yaw built, and streaming chunks measured and not needed (see below); the playtests with all of it together: the helmsman on ten seeds in the browser with no seams, popping or errors, within the phone's budget (see below) |
| M4 | The first playable loop | built 2026-12-13 (started 2026-12-12): the run's river (stretches, landings, docks and the harbour) and its dangers (bends and fallen trees), merged into main; the HUD, the pause and end cards, menus for every input and the first audio pass; contracts, deliveries, mooring, the landing's counter (boons, shop, contracts), the summary, stamps and unlocks, and the courier bot; the run's boards, the ledger and the postcard restyled, with the stamp book; the courier in its band since M5 (57 % over 300 rivers) and a full run in the browser without errors. The owner's gate is still to come (see below) |
| M5 | Roguelike variety | done 2026-12-13 (started 2026-12-12): whirlpools, beaver dams and six biomes; five stretches, common forks and the night; the weather (sky, wind, squalls, fog banks and the dusk storm), on screen and in the sound, merged into main; the courier reaches the harbour on 61 %, a point above its band (see below); postcards and the daily seed; heavy, perishable, live and express packages and 22 boons, with the courier's fixes for them (81 % over 100 rivers, see below); the mast and sail, the anchor, the iron-banded log and the lanterns' light (see below); the events (treasure crates, a stranded otter, thieving otters, a toll bridge, a rival courier, a trader's raft) built 2026-12-13 and merged into main (see below); harder last stretches put the courier in its band, and over 300 rivers the balance meets every target (the courier 57 %, see below) |
| M6 | Polish | built 2026-12-13 (started 2026-12-12): the title screen, the loading screen, Settings (sound, quality, key and gamepad rebinding) in a versioned save, and installing to a phone's home screen with offline play, the stamp book, a pause on the run's boards for touch; 2026-12-13 the juice (the hit-stop, splinters, splashes by the impact, drips, the basket's slow beat, coins to the ledger, the stamp's thump, the rumble), music made in code, and fixes for touch and phones on their side (see below); the phone's tier in wide views (116–137 draw calls where it drew up to 226) and dusk in a storm, the deployed build on Pages checked on a desktop and an emulated phone, offline too, and the desktop tiers inside their budgets on long rivers, on the deployed build and over whole runs (`medium` 219–245 calls where it drew up to 354, see below); 2026-12-14 the owner's first notes: a build screen to drag pieces onto the raft, point to steer, the sun turning smoothly, lighter foam behind the raft, denser forests and grass that does not tile (see below). The owner's gate is still to come, with a real phone, a real gamepad and a listen |

After M0, M1, M2 and M3a can run at the same time, each in its own branch, because each owns its own folders:
M1 `src/render/water/` and `dev/water.html`, M2 `art/bear/`, `src/sim/bear/`, `src/render/bear/` and
`dev/bear.html`, M3a `src/sim/river/`, `src/sim/raft/`, `src/sim/cargo/` and the bots.

## Milestones

Every milestone ends with `npm run check` passing and a short report with pictures. An owner gate means the owner
plays or looks at a build and says go, or says what to change.

### M0: Foundation and harness

**Build:**

- the scaffold (Vite, TypeScript, Vitest, the two tsconfigs that keep `src/sim` free of DOM and three.js) and the
  docs from [PLAYTESTING §10](PLAYTESTING.md#10-docs-written-for-agents);
- the fixed-step loop, RNG streams, `dmath`, the state hash, `InputFrame`, `Observation` and replays;
- the `RiverField` interface with a hand-made sample river;
- a placeholder box raft drifting on it in Rapier, steered directly by the stick for now;
- the page: a first river, raft and camera, with keyboard, gamepad and touch input;
- `window.__game`, `sim`, `playtest` (with the contact sheet), `session` and `rp`, `replay`, `smoke` (desktop
  and phone), the checks, and CI with the Pages deploy.

**Done when:**

- `npm run sim -- --seed 1` gives the same hash twice, and the same in Chrome;
- `npm run playtest -- --seed 1` writes a report with a contact sheet;
- `npm run smoke` passes on a desktop viewport and an emulated phone;
- `npm run check` passes; CI and the Pages deploy are in place (they run once the owner pushes).

**Report (2026-12-12).** Every point above holds on the dev machine:

- `npm run sim -- --seed 1 --twice`: the helmsman finishes the sample river in 201.9 s with hash
  `04dfd322fcd553c2`, the same twice; the smoke test and the playtest replay Node's runs in Chrome to the same hash.
  A tick takes about 0.05 ms in Node.
- `npm run playtest -- --seed 1`: 23 shots, a contact sheet and a report in about 14 s; 130 fps on `high` at
  1280×720 in headless Chrome (70 draw calls, 348k triangles).
- `npm run smoke`: 18 of 18 checks, on the GPU and on SwiftShader, on a desktop viewport and an emulated phone.
- `npm run check`: all eight steps in about 20 s.
- `.github/workflows/ci.yml` runs the check on every push and deploys `main` to Pages; neither had run yet. The
  Pages source must be set to "GitHub Actions" once (Settings > Pages). Both run since 2026-12-13: the check
  passes on GitHub, and every push to main that passes is deployed.

The raft is a log raft rather than a box. Left for later milestones, and written down where they belong: GPU
timings and `?debug=render` (M1), `--perf` budgets (M1), `setWeather` and `?weather` (M1), dynamic resolution
(M1, if the budgets need it), filmstrips (M2), the debug menu and rules tuning (M2), and an MCP server for sessions
(only if `rp` proves clumsy). Not checked: Safari and Firefox (determinism holds in Chrome and Node; WebKit is
untested), and a real phone (the emulated one passes).

### M1: The water lab (parallel A)

**Build:** `dev/water.html` on the sample river: a bend, a rock garden, rapids, a 3 m waterfall and a pool with a
dock. It has every row of [LOOK §2](LOOK.md#2-water-comes-first) on all tiers, plus the sky, time of day, shadows, the post
pipeline, the riverbed terrain with caustics, and a first pass of trees and rocks.

**Done when:**

- the look gallery (12 shots at 3 times of day) is done;
- the parity test passes;
- `high` holds its budget on the RTX 3080, and `phone` holds 30 fps on a real phone (the owner's, through the
  Pages build);
- the gallery includes the `phone` tier, and it still looks good.

**Owner gate: the water looks great.**

**Built (2026-12-12), waiting for the owner's gate.**

- `dev/water.html` on the lab river (`labRiver()`, M3a's): a glide, a bend, a rock garden, rapids with standing
  waves, a 3 m waterfall and a wide pool, with a slider for every look number, the time of day, the tiers, camera
  places, the water's debug views and the parity check, and `window.__lab` for tools. The lab river has no dock:
  jetties are drawn on any river that has them (`render/docks.ts`, merged from main), and the lab's **dock** place
  frames the first one (`?scenario=drift&seed=1` has two, and the water round them is right).
- Every row of [LOOK §2](LOOK.md#2-water-comes-first) on every tier: flow you can read, depth colour, refraction,
  reflection (sky and screen space), glitter, foam as lace carried with the flow, wakes and splashes from the raft,
  the oar and the boulders, rapids from the sim's own standing waves, waterfall curtains with a boiling pool, mist
  and spray, caustics, the wet line and the shore blend. The sky, the time of day, two shadow cascades, GTAO, bloom,
  haze and valley mist, AgX with a LUT grade, SMAA or FXAA. A riverbed and banks with five procedural ground layers,
  and a first pass of pines, birches, bushes, grass, reeds and rocks. [LOOK.md](LOOK.md) has the techniques and the
  numbers under "What M1 built"; the game uses all of it.
- The gallery: 12 shots in `shots/shots.json` at three times of day (morning, noon, evening), with `phone` and
  `medium` among them, rendered by `npm run shots` in about 20 s. None is approved yet: that is the owner's call at
  the gate.
- The parity test passes on the lab, fork, falls and generated rivers, on desktop and phone tiers, and
  `npm run smoke` runs it.
- The budgets (`npm run perf`, [LOOK §7](LOOK.md#7-quality-tiers-and-budgets)): `high` at 1080p on the RTX 3080
  keeps every frame on the display's ~8 ms refresh (126 fps, p95 8.1 ms) in the game and in five lab views, with
  88–178 draw calls and 712–829 k triangles; uncapped, its GPU takes 2.3–3.3 ms a frame. The emulated phone draws
  63–109 calls and 219–267 k triangles. `npm run playtest -- --perf` and `?debug=render` show the same numbers.
- AgX was chosen over Neutral on the gallery, with more colour in the grade (LOOK §3).
- Before and after: M0's game drew 115 calls and 390 k triangles on seed 1 with no post-processing; M1's draws 171
  and 824 k.

Not done or not verified:

- `phone` at 30 fps on a real phone: nothing here can check it. The emulated phone holds its draw-call and triangle
  budgets; the frame rate waits for the owner's phone on the Pages build (live since 2026-12-13). `medium` on an
  integrated GPU is not measured either.
- Weather (`setWeather`, `?weather`) was skipped: it moved to M5 and is built there. Dynamic resolution was not
  needed.
- Safari and Firefox are untested.
- The textures are procedural, not the CC0 sets LOOK §4 named: nothing was downloaded. A set can replace a ground
  layer later.
- Known flaws: the rock layer's strata read as broad bands on big ledges; evening close-ups are hazy; the pool's
  lace is fairly even; in extreme close-ups the lace's texels show; faint triangle diagonals in the water's shading
  from some angles. Two harmless shader-compiler warnings (X3595 in three's shadow loop, X4000 in FXAA).

### M2: The bear (parallel B)

**Build:**

- the retarget build and verify script ([BEAR §3](BEAR.md#3-the-retarget-pipeline));
- the controller and every move in [BEAR §4](BEAR.md#4-the-controller), with `docs/BEAR.md`;
- the animation runtime ([BEAR §5](BEAR.md#5-the-animation-runtime));
- `dev/bear.html`, the playground with the rocking platform.

**Done when:**

- `verify:bear` passes, foot sliding included;
- the controller tests pass, riding and jumping on the moving raft included;
- there are filmstrips of every move and state.

**Owner gate: the bear is fun to move.** It runs like Featherless's Sasquatch and jumps like a platform hero.

**Report (2026-12-12), branch `m2`.** Built:

- `npm run art:bear` builds `public/models/bear.glb` (732 KB, 42 clips: 31 of Featherless's, 11 scripted) in about
  10 s, the same bytes every time, and `src/sim/rules/climbs.json`, the climbs' root paths. `npm run verify:bear`
  passes all 21 checks, foot sliding at every gait included (at most 1.3 cm a step), and draws a contact sheet per
  clip.
- The animation runtime, `src/render/bear/` ([BEAR §5](BEAR.md#5-the-animation-runtime)): `BearView` draws the
  sim's `BearSnap` between two ticks, blending poses by hand, with squash and stretch, lean and bank, the float,
  foot IK on the rocking deck, paws on edges and the tiller, and a head look. The settled playback rates: walk 0.67,
  run 0.28, sprint 0.189, sneak 0.506, wade 0.77 per m/s.
- `dev/bear.html`, the playground ([PLAYTESTING §7](PLAYTESTING.md#7-dev-pages-and-scenarios)), with the animation
  viewer and the debug menu (`src/ui/debugMenu.ts`: every value in `src/sim/rules`, the look and `BEAR_LOOK`, with
  dots and Copy changes). Since M3b the real controller drives the bear there, in the bear's yard.
- `npm run filmstrip`: 42 films, 64 filmstrips in about 5 s. Looking at them found and fixed: the swim under the
  surface, the jump clips' arms flung out level, a crate hiding the face, the letters reading as a belt, the bear
  bent double at the tiller with the oar in its side, a stop that ran on, a teeter too quick to see, and two
  Featherless clips that key only part of the body (Hands_Hold_Up's left arm and the spray reactions' arms stay in
  the bind pose, straight out; [BEAR §2](BEAR.md#2-the-animations)).

Not done here: the controller and its tests (branch `bear`), and so the owner gate, which needs the real moves;
the game drawing the bear (M3b wires `BearView` into `src/render/view.ts`); the pick-up and put-down reach. When the
controller lands, the playground and the films switch to it from the stand-in. (M3b did both.)

### M3a: River and raft sim (parallel C)

**Build:**

- the river generator with every segment type of [GAME-DESIGN §5](GAME-DESIGN.md#5-the-river), behind the same `RiverField` interface;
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

**Progress (2026-12-12): physical buoyancy, ahead of the rest of M3a.** The owner asked for real buoyancy and for the
bear to move the raft as it would a real one ([DECISIONS](DECISIONS.md)). Built: pieces as parts with real sizes and
masses (`src/sim/rules/pieces.ts`: log, barrel, plank deck), the hull and its buoyancy columns (`src/sim/raft/hull.ts`),
column lift, side drag, skin friction and heave damping (`src/sim/physics/water.ts`), raft layouts and ballast in
scenarios (`barrels`, `lopsided`, `planks`, `sinking`), the outcomes `sunk` and `capsized`, and the bear's stand-in
that walks the deck and takes the helm with Use (then `src/sim/rider.ts`; the bear's controller in `src/sim/bear` has since replaced it), with its weight and steps on the raft. Drawn: logs,
plank decks, barrels, ballast crates and the stand-in; the `deck` camera. Measured: the starter log raft floats its
deck 16 cm up and lists about 1° with the bear at a side; corner barrels float 28 cm up and list 5.6°; planks alone
float 2 cm up and go awash under the bear; the helmsman finishes in 147.9 s (it was 201.9 s on the old drag, which
held the raft back), the idle bot in 219 s.

**Progress (2026-12-12): the tiller.** A sweep oar on a post at the stern (`src/sim/raft/tiller.ts`). The water's
push on its blade, behind the stern, is the only force the bear adds. It turns the raft about its centre of mass,
rows it ahead or back, fades as the stern already slides that way, and holds the stern like a keel when held still
([GAME-DESIGN §3](GAME-DESIGN.md#3-on-the-raft-a-playful-bear)). Use takes it within reach of the grip and the
stand-in steps there; the stick works it in the raft's frame. The touch Use button shows only near the tiller. It
replaces the placeholder that pushed the raft directly. Drawn: the post and the oar, swinging and sculling. The
helmsman now walks to the tiller and works it. It finishes the sample river in 169.6 s with 0 hits, as do the
`bend`, `narrows`, `barrels`, `lopsided` and `planks` scenarios. The new `big` raft (5 × 6) finishes too, with
10 bumps in the narrows. The bear's strength is tuned for play: the starter raft turns 54° in 2 s, the big one 24°.

**Progress (2026-12-12): the river generator.** Every run now plays the river its seed generates
(`src/sim/river/generate.ts`, [GAME-DESIGN §5](GAME-DESIGN.md#5-the-river)):
- about 1 km of glides, bends, rock gardens, rapids and narrows, chained by rules, ending in a landing;
- one discharge for the river, so each segment's depth follows from its width and speed;
- boulders in rock gardens and rapids. The water parts round them, they stop the raft, and they are drawn where
  they stand;
- through every boulder field, a clear line a starter raft can follow by ferrying.

`river/lines.ts` finds such lines. `river/invariants.ts` lists the rules every river keeps: the unit tests check
them over 100 seeds and `npm run balance` over 1,000, and all hold. `dev/river.html` draws any seed's river as a map.

The helmsman plans a line through the boulders and back-ferries among them, as rafters do; it frees itself when
pinned. `npm run balance` runs the bots over 1,000 seeds on worker threads. On 1,000 seeds:
- the helmsman gets through on 97 % (mean 407 s, 2.7 hits);
- the idle bot gets through on 41 %. It is pinned between boulders on the rest.

So two of the M3a done lines hold, and determinism holds (the quick run in `npm run check` plays the helmsman
twice). `npm run check` now runs `balance --quick` in place of its two headless batches. The `bend` and
`narrows` scenarios stay on the hand-made sample river. Until damage exists, a pinned raft ends the run as `stuck`.

**Progress (2026-12-12): damage and breaking.** Rock now costs the raft (`src/sim/raft/damage.ts`,
[GAME-DESIGN §4](GAME-DESIGN.md#4-the-raft-health-cargo-bay-and-speed-in-one-grid)):
- a knock costs the cell that took it 4 × (v − 1)² HP, v the speed at which that point of the raft closed on the rock;
- a raft pinned by the current wears down: the force the rocks hold it back with, beyond 1.5 kN, wears the cells
  pressed;
- a cell at 0 HP breaks off with whatever no longer holds to the tiller (`raft/breakup.ts`), and floats on as a
  loose piece with its own hull (`raft/loose.ts`). The raft carries on with the rest, and with fewer than 4 cells
  it is `wrecked`;
- worn cells look battered, and loose pieces drift off looking as they did on the raft.

The `ram` scenario drives the starter raft into a boulder at 4 m/s. The knock takes 36 HP off the bow cell, the pin
wears four cells off one by one, and what is left washes free. A pinned raft now breaks free at the price of cells
instead of ending the run as `stuck`. On 1,000 seeds:
- the helmsman gets through on 99.7 %; it lost a cell on 71 runs, and 2 were wrecked;
- the idle bot gets through on 61 %. It is wrecked on 13 %, and on 26 % it is stuck, pinned on rock or a bank by water too slow to wear it through.

**Progress (2026-12-12): driftwood.** The generator lays driftwood in the calm water, about 7 pieces a river (log
bundles, plank decks and the odd barrel, worn to 50–100 % of their HP), clear of the banks, the boulders and each
other; the river invariants check it over every seed, and `dev/river.html` marks it. The sim sets a piece afloat as
the raft comes within 120 m, holds it where it lies (a snag in the slack water) until the raft comes within 25 m, and
then lets it float free: carried by the same water from the start, it would keep ahead of the raft for good.
Everything afloat now meets the raft: driftwood from the start, and a piece broken off once the two are clear of each
other. Bumping into it costs nothing; a raft held against a piece that rock holds strains as it would on the rock, so
driftwood caught on a boulder cannot hold a raft for good. The observation lists what is afloat (`afloat`), and the
`flotsam` scenario lays a log beside the raft and a barrel ahead. On 1,000 seeds the helmsman gets through on
99.7 % and the idle bot on 65 %. Fishing pieces out and building them in is M3b's.

**Progress (2026-12-12): cargo with nets.** Packages are boxes of real size and mass: the stove sinks, the rest
float and drift off with the current. On the deck the sim holds each where it rests, as part of the raft's body,
until the deck shoves it harder than its grip holds: a knock, a drop, a tilt past the grip, or the water lifting it
off a deck awash. Then it slides, tumbles and can go over the side, and once it lies still it is held where it
stopped. Left to Rapier's friction, resting boxes crept on a turning raft (over one run a crate of chickens walked
off the bow), so the grip is the sim's own rule. A net holds two packages fast, and they feel every jolt the raft
does: jam jars under a net break when the raft rams a rock at 4 m/s, while loose ones slide on. Letters are ruined
after 2 s wet, and fragile goods break on a jolt over 4 m/s. The observation lists the cargo, `npm run sim` and
`npm run balance` count what arrives whole, the `laden`, `knock`, `soaked` and `drop` scenarios each show a
rule, and the renderer draws every kind of package and the nets. With the full load (`--scenario laden`) on 1,000
seeds, the helmsman gets through on 99.6 % and arrives with 5.6 of its 6 packages whole on average, all six on 81 %
of its runs; the idle bot gets through on 65 %, with 2.5. Carrying, netting and throwing by hand are M3b's, pay M4's.

**Progress (2026-12-12): waterfalls, standing waves and forks, the last segment types of §5.**
- Waterfalls: some glides and bends lead to a falls segment. Its approach draws down into a lip, and the river drops
  2–5 m into a pool half as wide again and 3.5–4.5 m deep, which boils white and slack at the foot. Nothing scripts
  going over: past the lip the water under a cell is metres down, so the raft tips nose first, falls and lands
  (`falls`, `plunge`). The deck must now stay under for 2 s to sink a raft, so a plunge's moment under does not.
- Standing waves stand in fast water, 2πv²/g apart and up to 0.45 m high, and the raft pitches over them. The field
  reports their height and phase, so the renderer draws the same waves.
- Forks: an island parts the river into a narrow, fast, rocky channel and a wide, slow, open one (`fork`).
- The lab river puts every kind of water into 530 m for M1's water lab (`lab`). The helmsman gets through it
  without a hit.
- A raft bouncing on rock now strains: a gap under 0.3 s no longer ends the contact. Seed 867 laden used to stay
  pinned for good; now it gets through in 448.6 s.

**Done (2026-12-12).** On 1,000 seeds, with every segment type of §5 (`npm run balance` at the forks commit):
- the river invariants hold on every seed;
- the helmsman gets through on 99.4 % (mean 427 s, 0.5 hits; 3 wrecked, 2 stuck, 1 capsized). The idle bot gets
  through on 60 %: it is stuck on 21 % (pinned on rock or a bank), wrecked on 10 % and capsized on 8 %, mostly
  over waterfalls;
- determinism holds: `npm run check` plays the helmsman twice, and Chrome replays a Node run to the same hash.

With the full load (`--scenario laden`), the helmsman gets through on 98.6 % and arrives with 4.7 of its 6 packages
whole, all six on 48 % of runs. Before waterfalls and standing waves it was 5.6 and 81 %: loose packages now fly off
over a fall and bounce over the waves, as the design means them to. The idle bot gets through on 61 %, with 2.5
whole.

### M3b: The raft on the river

**Build:**

- M1's look and M2's bear on M3a's sim;
- streaming chunks with terrain and trees;
- building by hand (carry, ghost, snap) at a slipway and from driftwood;
- falling in, swimming back and climbing aboard;
- the river camera.

**Done when:** browser playtests of the helmsman across 10 seeds show no seams, popping or errors, and stay within
budget.

**Progress (2026-12-12): the bear on the raft, and building by hand.** The rigged bear plays in the game on every
tier, desktop and phone, in place of the stand-in: drawn between ticks on the raft or log it rides, its feet on the
drawn deck and its paws on the drawn oar, what it carries in its paws. Every run now starts at the post office (the
`run` scenario, the default; `drift` keeps the old start): the bear on the jetty, a 3 × 2 log raft held in the slip,
six log bundles on the pile. Grab takes a piece; carried, its ghost shows green or red on the raft; Grab builds it in,
puts it back on the pile or sets it down; Use at the lever launches through `Sim.launch`, which closes the office's
contract board (open till then) and starts the clock. The tiller's grip moved to 0.47 m forward of the
post and 0.45 m to its right, where the paws meet the oar. The bots build through inputs alone with one shared routine
(`bots/office.ts`; to 3 × 4 and away at about 22 s, no dunks on 36 runs), the courier too, which takes its
contracts on the board once the raft is built and then pulls the lever. Over 200 rivers the helmsman reaches stretch 3 on 94 % (target
70 %) and finishes on 92 %; the idle bot fails within stretch 2 on 94 % (93 % over 1,000), short of the 95 % target
since main's whirlpools and dams came in (97 % before). The post office is not the cause: from the old start (`drift`)
the same 200 rivers give 93 %. On the way: the jetty is level with the raft (the bear walks over the 0.15 m of water
between); the capsule hovers 1 cm, which frees it from seams in a turned raft where the controller stuck; the walk
climbs steps by hand, since Rapier's autostep never did; and Grab never takes what the bear stands on (a chaos run
took the log under its feet, and Rapier trapped on the removed body). The debug menu opens in the game on backquote; a
run whose rules it changed is marked tuned on its end card and in its replay. The playground and its 42 films now run
the real controller in the bear's yard, a still pond with a course of fixed blocks (`yard`); every film's moments
happen. With main merged in (the river camera, whirlpools, dams, biomes and deliveries): the HUD keeps its building
hints beside the mooring hints, shows no hint while a board is open, and starts the opening hint when the board
closes; the camera's building view in the slip frames the bear at work, 60 % of the way from the raft to the bear and
further back the further apart they are, so a bear fetching from the far end of the pile stays in the picture (it
walked off the bottom of the screen before; a test holds it there on a landscape screen and a phone held upright).
48 office runs (seeds 1–12, each bot) build the 3 × 4 raft and launch at about 22 s with no dunks, the courier with
its 3 contracts aboard. Over 200 rivers the helmsman reaches stretch 3 on 95 % and finishes on 94 %, the idle bot
fails within stretch 2 on 97 %, and the courier reaches the harbour on 84 % (above its band until M5's five
stretches). Not done here: streaming. SIM_VERSION 20.

**Progress (2026-12-12): the river camera and the world.** The view's yaw (in the sim) now turns toward the river 35 m +
4 s × speed ahead rather than the heading 14 m ahead, more slowly (0.8 rad/s) and never faster than 10°/s: over 16
helmsman runs the river 50 m ahead stays within 6° of straight up the screen (95 % of the time; it was 11°), and the
view turns at 1.4°/s. The river camera (`render/camera.ts`, [GAME-DESIGN §9](GAME-DESIGN.md#9-camera)) frames by raft
size and speed, comes close for building in the slip (and, until the snapshot says when the raft is moored, when it
stops at a landing's post), widens toward a dock's basket, leans toward a bear off the raft, rises over banks and over
the lip of a fall the raft has just gone down, shakes on hits, and on a phone held upright pulls back with the raft
above the thumbs. Trees between the camera and the raft thin out, and a low bridge's deck goes see-through round the
bear as the raft passes under. It runs on the snapshots' ticks with exact springs, so stepped playtests repeat exactly.
The frame never shows more than 200 m of river ahead (fast water on a phone drew 189 calls without that), and the
phone's shadow map moves in whole texels so its edges no longer crawl. Building the whole river at load fits the phone's
budget, so chunks are not streamed; [ARCHITECTURE §6](ARCHITECTURE.md#6-rendering-structure) has the numbers and where
streaming would start. Helmsman playtests on seeds 1–10, desktop and emulated phone, before and after merging main at
7ba6e4e (40 runs): nine of ten finish each time (seed 10 wrecks at 296 m, as it does headless), Node reproduces every
run, and none shows a console error, a frozen or blank frame or a budget problem. Along those runs the phone drew at
most 136 calls and 328 k triangles (budget 150 and 400 k) and the desktop 270 and 1.04 M (400 and 2 M)
([LOOK §7](LOOK.md#7-quality-tiers-and-budgets)). `npm run camera` takes the camera's pictures at the moments that test
it. Left for others: the moored state in the snapshot (the building view guesses it), a camera-shake setting
(`CameraRig.shakeScale`), and the props cut into chunks before M5's longer rivers thin the forest.

**Done (2026-12-13): the playtests with all of it together.** The helmsman played seeds 1–10 in the browser on 1dc7765,
with everything since merged in: M5's five stretches, the weather, the night and the events, M6's juice, and the phone's
coarser far ground (`npm run playtest -- --seed N --bot helmsman --software --dist --every 30`, on the bundle Pages
served before the desktop tiers' change (M6), which leaves the phone's tier as it was). SwiftShader at 1280×720 gets the
`phone` tier, so every shot is held to the tightest budget in the widest view:

| Seed | Outcome | Hits | Most draw calls | Most triangles |
|---|---|---|---|---|
| 1 | the harbour at 931 s | 7 | 137 | 340 k |
| 2 | the harbour at 944 s | 2 | 105 | 352 k |
| 3 | wrecked at 574 m (356 s), as it does headless | 0 | 128 | 336 k |
| 4 | the harbour at 963 s | 2 | 117 | 325 k |
| 5 | the harbour at 921 s | 1 | 136 | 361 k |
| 6 | the harbour at 956 s | 2 | 123 | 349 k |
| 7 | the harbour at 975 s | 5 | 111 | 355 k |
| 8 | the harbour at 1,066 s | 4 | 125 | 339 k |
| 9 | the harbour at 938 s | 1 | 119 | 358 k |
| 10 | the harbour at 997 s | 1 | 105 | 377 k |

Node replays every run to its hash; no shot shows a console error or a frozen, blank or flat frame, and none passes the
phone's 150 calls and 400 k triangles (seeds 1, 3 and 5 drew up to 226 calls before the far ground was drawn coarser,
M6). The contact sheets show no seam or crack where the grid meets the banks or a coarse tile meets a fine one. Seed 10,
which wrecked at 296 m on the three-stretch rivers, now reaches the harbour. On an emulated phone held upright
(585×1266) seeds 1 and 2 play the same runs, to the same hashes, at up to 117 and 95 calls and 295 and 293 k triangles.
Popping is motion, which stills 30 s apart cannot show, so its two sources were checked directly (a `tmp/` script): the
far ground at three moments each of seeds 1 and 5 in the wide view and of seed 1 upright, the props at three of seed
1's. Each time the same frame was drawn by hand as the view draws it, again (what drawing twice changes by itself), with
every far tile at full detail, and with every chunk of props shown however far. The far ground's switch to its coarse
range and props coming into their reach change a frame no more than drawing it twice does: scattered single pixels (up
to 0.2 % of a wide frame, 0.02 % of an upright one), none gathered on the far ground. The darkest frames are the last
minutes of a dusk storm, at a mean luma of 13–17 of 255 on seeds 1, 7 and 9: dark, but the river reads lighter than its
banks and the raft on it ([LOOK §3](LOOK.md#3-light-sky-and-air)).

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

**Progress (2026-12-12): the run's river.** Every seed's river is now a run's: the post office's pool, three
stretches of 240–410 m with two docks each, a landing with a trading post after each of the first two, and the
harbour's bay at the mouth (1.0–1.4 km). The first stretch is the gentlest. Docks are plank jetties with a mooring post
and a basket, drawn and solid. The water turns out round a jetty ahead of it, which carries drift past rather than
pinning it on the face, and slows into an eddy in its lee. A run now ends 20 m into the harbour's bay. The invariants
check the layout and every dock (a clear line past it, an eddy behind it) over 1,000 seeds. On the quick batch the
helmsman gets through all 24 runs and the idle bot 75 %. When mooring comes, the stuck rule (slower than 0.15 m/s
for 20 s) must spare a moored raft.

**Progress (2026-12-12): the river's dangers: bends and fallen trees.** Round a bend the water now runs faster and
deeper outside, its surface banks up against the outside and sets toward it, so what drifts unsteered ends up on the
outside bank. Pines lie fallen from that undercut bank, out across the current with their boughs spread (two in a
long bend), and from either bank of most rapids, always leaving 9 m of open water past their crowns. Their wood grips:
a raft pinned on one breaks up or sticks. Every stretch bends at least once, bends come half as often again in the
first two stretches, rock gardens are denser (24 boulders per 100 m) and boulders may stand closer than a raft is
wide. Over 200 rivers the idle bot fails within stretch 2 on 95 % (the target), nine in ten of them on a tree, and
the helmsman reaches stretch 3 on 94 % (target 70 %) with 0.2 hits a run. The invariants hold over 1,000 rivers,
with about 6 trees each. The trees are drawn as the banks' pines toppled, with their root plates, and are on the
dev map; the `strainer` scenario and two gallery shots show one. The input quantizer now keeps a stick inside the
unit circle, so a replay plays exactly what its live run did (the `build` branch found the case); SIM_VERSION 12.
**Progress (2026-12-12): low bridges.** With the bear's controller riding the raft, the river's dangers still meet
their targets, and the last of M4's hazards is in. A plank footbridge on timber trestles crosses a glide or a narrows
in about half of all stretches (more often further down: 1.5 a river), its deck 2.0–2.4 m over the highest water
under it. That is over a bear standing on a raft and under anything taller. Its piers stand 7–10 m apart and part
the water as boulders do (they are boulders, so the line finder and the bots steer round them). A bear jumping under
the deck meets it as a ceiling. One jumping as the deck comes catches its edge and climbs onto the bridge, and one
standing taller than the clearance is knocked off backward (`bridge` and `low-bridge` scenarios, five tests, two
gallery shots). The helmsman no longer back-ferries in slow water: with a bridge's piers ahead in a glide, pulling
back held the raft still until the stuck rule ended the run. Over 200 rivers the idle bot fails within stretch 2 on
97 % and the helmsman reaches stretch 3 on 95 % (the harbour on 93 %), and the invariants hold over 1,000 rivers,
bridges included. SIM_VERSION 14. Not yet: a bridge's deck knocking off stacked cargo (a package on the deck is held
by its grip).

**Progress (2026-12-12): the HUD, menus and the first audio pass.** The HUD is restyled to the look of
[LOOK §9](LOOK.md#9-the-interface): a strip across the top shows the run's three stretches, the post office, docks,
landings, falls and the harbour, with the bear's head riding it; below it the distance and the speed, then one hint
at a time in the player's own keys or gamepad buttons (the first 14 s teach the tiller, then hints follow what the
bear is near); round sound and pause buttons sit in the corner. The pause card offers Resume, Restart river, Settings
and Title. A run ends on a postcard with a postmark for its ending (ARRIVED, LATE, SUNK, WRECKED, TIPPED, LOST,
STUCK), the distance with a Best! when it beats the record, the time, the parcels or the raft's cells left, the
river's number, Go again and Title. Every menu works by keyboard, gamepad (d-pad or stick, A, B, LB and RB) and
touch, with a visible focus for keys and pads (`src/ui/nav.ts`); nothing needs a mouse. The first audio pass makes
every sound in code (`src/audio/`): the river in four layers that follow the field (calm water, the current, the
roughest water within 36 m, falls by drop and distance, panned), splashes for the bear, cargo and pieces sized by
speed, knocks by strength with a crunch on rock or a snap of branches on a fallen tree, creaks as the raft rocks
under load and when it strains, the bear's footsteps by surface (planks, ground, wading, swimming), jumps,
landings, the ground pound, grabs, places and throws, the heron, breaking jars and clucking chickens, menu clicks,
and a fanfare or a sad tune at the end. Sound wakes on the first input, ducks under the pause card and the title,
mutes with M or the button, and has four volumes. On a desktop it costs 0.02 ms a frame, and 0.1 ms a frame on the
emulated phone with the CPU slowed four times; making the sounds costs 90 ms (320 ms slowed), spread between frames
after the first input, the longest piece 20 ms slowed. Records (best distance, best haul, runs, runs to the
harbour) count the player's own runs. Still to come: restyling the contract board, shop, boon pick and summary when
they land (`ui.coin` and `ui.stamp` sounds wait for them), music, and listening on a real phone.

**Progress (2026-12-12): the run's loop and the courier.** A run is now a courier's day (`src/sim/post/`, numbers
in `src/sim/rules/post.ts`). At the post office the bear takes 3 of 5 contracts (letters, parcels and fragile
packages for named recipients at docks downstream), their packages on the deck; the launch starts the clock at
07:00, 70 s a game hour, and the sky follows it. Throwing a package into a dock's basket pays × 1.5, onto its deck ×
1, both × its condition; a throw near a basket bends into it, and a dock passed by 15 m fails its contract. Use at a
dock's post ties the raft up (the line holds it, and the stuck rule spares it) and Use casts off. At each landing,
tying up at the trading post opens a counter: one of three boons (the 8 of §7), a seeded shop whose pieces are built
in at once, and new contracts. The run ends at the harbour with a summary: deliveries, pay, coins, the river as a
strip with where it ended, and stamps by §7's rules, which buy 6 unlocks between runs (Piggy Bank, Busy Board,
Cooper, Big Pile, Smithy, Otter Lore) kept in the save. Picks are `InputFrame.choice`, recorded and replayed
(SIM_VERSION 16); the boards, the ledger (clock, coins, what is owed) and the summary are plain screens through
`MenuNav` (`src/ui/screens.ts`, `board.ts`, `shop.ts`, `boons.ts`, `summary.ts`), to be restyled. The courier bot
(`bots/courier.ts`) plays all of it: it steers like the helmsman (`bots/helm.ts`), throws at docks as it passes,
moors for fragile goods, the harbour and the trading posts, shops and picks boons. Scenarios `dock-throw`, `mooring`
and `landing`, 13 tests. Over 200 rivers the idle bot sinks within stretch 2 on 95 % and the helmsman reaches stretch
3 on 95 % (both targets hold); the courier reaches the harbour on 83 %, with 3.3 deliveries a run (2.8 into the
basket) and 16 stamps, above its 30–60 % band: the loop adds little danger of its own (late arrivals count), so the
courier fares nearly as the helmsman does, and the band waits on harder rivers (M5) or a harder night
([DECISIONS](DECISIONS.md#the-runs-loop-2026-12-12-m4)). Not yet: carrying packages from the post office's jetty
(the game agent's slipway), heavy, perishable, live and express packages, the courier catching driftwood and
patching holes, and floating crates.

**Progress (2026-12-12): the run's screens restyled.** The boards, the ledger and the postcard now have the look of
[LOOK §9](LOOK.md#9-the-interface). A board has a head (its icon, the clock and the coins, a pause button), a body
that scrolls on its own and Done fixed in a foot; a landing's counter is two columns from 640 px. Its rows are paper
buttons with an icon, a price and a state chip, green once taken or bought. A press is answered once the sim has had
it (`ui/answer.ts`): the coin only for a purchase the next snapshot shows (it rang on the press before, refused or
not), the select sound for a contract taken or a boon picked, back for a contract put back, and for a refusal the back
sound, a shake and the reason over the foot for 3.5 s ("No room on the deck", "Not enough coins for the barrel"): the
sim's own words, or where it gives none, worked out from the offer, the coins and the deck. Rows the sim would refuse
stay pressable, faded, so it can say why. Start and Esc pause over a board and come back to it, and the head's pause
button does the same for a finger, so a touch player can stop the clock at a landing's counter too. The ledger is a
glass card in the corner on a desktop and one line under the distance on a phone. The postcard fits the screen (two
columns from 640 px, the summary scrolling where it is narrow) and opens its summary with the run's stamps, which drop
in 0.45 s after it shows and land with the coin's ring at 560 ms (it rang at the end itself before, over the end's
tune), then the river strip in the HUD's look and the deliveries. Unlocks are bought in the stamp book
([DECISIONS](DECISIONS.md#interface-sound-and-installing-2026-12-12-m4-and-m6)), off the title (a Stamps button with
the count) and the postcard. A delivery rings the coin, brighter for the basket. The strip's post office mark stands
before its start, clear of the bear's marker, and the title's Install button no longer shows when hidden.
`dev/hud.html` has the boards (`board-office`, `board-landing`, `board-refused`) and the stamp book, takes the touch
look on a touch screen, and no longer stops with an error on the screens without a board (its stand-in bear lacked the
`grabbables` the hints now read). `ui/answer.test.ts` checks the answers on real boards (the post office, a landing)
and the refusals' words. Before and after pictures on a desktop (1280 × 720), an emulated phone (390 × 844) and the
phone on its side (844 × 390); not yet on a real phone, and no sound was listened to.

**Built (2026-12-13), waiting for the owner's gate.** The done-when holds. Over 300 rivers (M5's balance,
SIM_VERSION 29) the courier reaches the harbour on 57 % (its band is 30–60 %), the idle bot sinks within stretch 2 on
98 % (target 95 %) and the helmsman reaches stretch 3 on 89 % (target 70 %). A full run plays without errors: the
courier on seed 1, in the browser on the same bundle, takes its contracts at the post office, moors seven times,
delivers four packages (three into the basket, live and perishable ones among them), picks four boons (after Beaver Pal
it mends the raft at the end of each stretch), buys three nets, pays a toll, opens a crate, loses every leg of the race
to the rival courier and reaches the harbour at 1,032 s. None of its 71 shots shows a console error or a frozen, blank
or flat frame, it draws at most 143 calls and 349 k triangles on the phone's tier, and Node replays it to its hash.
Everything on the build list is in, most of it grown since: five stretches, M5's heavy, perishable, live and express
packages beside letters, parcels and fragile ones, and 22 boons. Whether a full run is fun is the owner's to say.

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
- the options from the first plan if there is room: fishing and fish bears, the trader bear;
- a balance pass over 300 seeds.

**Done when:** the balance report meets its targets and the gallery covers every biome.

**Progress (2026-12-12): whirlpools and beaver dams.** Two of M5's hazards are in. A whirlpool forms in the slack
water where fast water spills into a glide or a bend (about one a river, more often further down). It is a vortex
in the flow field: it halves the river's flow toward its eye, turns the water round it and sinks the surface into a
hollow, and the water's shader draws the hollow and wound foam streaks from the same numbers. A raft carried
through the eye is swung round and comes out below, the stuck rule spares a raft inside one, and the helmsman keeps
clear of the core. The first version stilled the river entirely and pulled hard inward: it held rafts for minutes,
and the helmsman timed out circling on 7 % of rivers. A beaver dam closes a fork's slow channel: the pond behind it
barely moves, the water above the island leans toward the open channel, and a raft that drifts into the pond comes
to rest against the dam. The line finder treats a dammed channel as shut from the island's head down (`whirlpool`,
`dam` and `dam-pond` scenarios, nine tests, four gallery shots). Over 200 rivers the idle bot fails within
stretch 2 on 95 % and the helmsman reaches stretch 3 on 95 % (the harbour on 93 %); the invariants hold over 300.
SIM_VERSION 15. Forks are still rare (two in 300 rivers, both dammed): a 160–240 m fork fits only near a stretch's
start. Making them common comes with the five-stretch river.

**Progress (2026-12-12): biomes.** Each stretch runs through one of six biomes, one a tier: the pine gorge or the
birch meadow, then the marsh or the misty canyon, then the glacier valley or the red-rock canyon (GAME-DESIGN §5).
A biome weights the chain's segment kinds and its hazards' chances, and has its own land, trees, water colour, air
and grade, blended across 50 m round each landing (LOOK §4). The first version thinned a biome's trees only against
the rest of its river, so the meadow looked as wooded as the gorge: the props now keep each biome's own density.
It also let the idle bot through stretch 2 on 7 % of rivers, until the marsh and the misty canyon got more bends
(and the canyon more rock gardens). Over 200 rivers the idle bot fails within stretch 2 on 95 % and the helmsman
reaches stretch 3 on 95 % (the harbour on 93 %); the invariants hold. Six gallery shots, one a biome (26 in all),
and four tests. SIM_VERSION 17, with M4's deliveries merged in. Still to come for M5: weather, five stretches and common forks, events, otters,
boons, pieces and packages, postcards and the daily seed, and the balance over 300 rivers.

**Progress (2026-12-13): five stretches, common forks, props in chunks, and the night.** A run's river now has five
stretches, 1.7–2.1 km in all, the first stretch's biome from the first tier, the next two from the second and the
last two from the third. A fork may run 120 m past its stretch's end, so a third of rivers fork, most often in the
third stretch. Each stretch weights the chain its own way (`STRETCHES.ramp`): the first two wind, the third forks,
and the last two run to rocks, rapids, narrows and falls; the first two bend at least twice
(`STRETCHES.bends`), so the idle bot still founders early (with one bend it got through stretch 2 on 6 %). A
whirlpool now also leaves the line into a boulder field below it open: the new river put one at the foot of a
tight bend above a rock garden (seed 500). Props are spread per metre, so a long river keeps its forests, cut into
300 m chunks and drawn within each kind's reach; a phone draws 60 % of that reach and lean props (one rock and one
boulder shape, shadows from trees only, casters near the raft), and peaks at 140 draw calls (LOOK §7). A run now
often ends after dark, so the night is lit: a moon takes over the light, a dome adds the night sky's blue, the
stars and the moon's disc, and the grade cools and fades with the night (LOOK §3). Over 200 rivers the idle bot
sinks within stretch 2 on 99 %, the helmsman reaches stretch 3 on 90 % (the harbour on 83 %), and the courier
reaches the harbour on 61 %, a point above its band (83 % on three stretches; the balance over 300 rivers settles
it once the weather, the events and the new packages are in: the new packages' courier hangs less, the wind and the
loads slow it); the river invariants hold over 1,000. Two night shots (28 in all), three biome shots moved.
SIM_VERSION 21.

**Progress (2026-12-13): weather.** Every run has weather, planned from its seed stretch by stretch (GAME-DESIGN §7):
a fair or grey sky, a steady wind up or down the river with gusts, rain squalls and fog banks, more of each further
down, and the dusk storm with its lightning for a run still on the river after about 18:20. The wind pushes on the
hull above the water, on what stands on the deck and on the bear: a minute's drift in a 7 m/s headwind costs the
starter raft 13 % of its way. Rain soaks the packages no net covers. On screen (LOOK §3): a grey deck that closes over
the sky, greys its light and takes the sun's shadows and glitter (and at night the moon's, its disc and the stars),
rain streaks round the camera and rings on the water, the land darker and glossier when wet, fog banks lying on the
river (thinned round the raft, so it and the next hazard always read), lightning that lights the sky toward the
strike, and plants bent by the wind. In the sound: rain and wind, and thunder distance / 343 s after the flash. On the
page: the wind beside the HUD's speed and the next stretch's forecast on a landing's counter. `?weather=`,
`__game.setWeather`, the lab's weather row, `playtest --weather` and a shot's `weather` hold a preset; seven gallery
shots show it, one of them at night. On the emulated phone with m5's lean props (seed 7, the helmsman's first 600 s, a
sample every 10 s) clear peaks at 143 draw calls and 268 k triangles, high over the misty canyon. Under a closed deck
the sun's shadow map is skipped, so rain peaks there at 117 calls and 217 k triangles (79 and 158 k on average) and
the storm at 121 and 218 k; a frame that re-bakes the sky draws about 55 more (LOOK §7). Six sim tests, two for
thunder, four for the weather view and two for the page's weather. The quick balance passes on m5's five stretches:
the helmsman finishes 19 of 24 rivers and fails on the same five as m5's without weather, the idle bot sinks within
stretch 2 on all of them, and the courier finishes 9 of 12. Still to come for M5: events, otters, boons, pieces and
packages, postcards and the daily seed, and the balance over 300 rivers with every bot, which settles the bands with
the weather in. SIM_VERSION 23.

**Progress (2026-12-13): postcards and the daily seed.** Each of the 16 recipients tells a small story over 3 to 5
postcards, 64 in all, written in their own voices (`src/ui/stories.ts`: content, not rules). A run that brings a
recipient a package whole earns that recipient's next card, one a recipient a run (`POSTCARDS`; the sim reports who as
`RunSummary.postcards` and the page picks the card), so a story unfolds over several visits to a cabin (GAME-DESIGN §7
says why). The end card shows each new card with the bear's stamp and a postmark that strikes with the stamp's thump,
and opens that bear's story; the stamp book has a Postcards tab with every bear, the cards each has sent and the count
to come. Today's river on the title, and `?daily`, start a run on a seed the page makes from the local date (the sim
never reads the clock), and the save keeps the best on each of the last 7 days' rivers, shown on the title's button and
the end card. Save version 2 (a version-1 save starts with no postcards and no daily bests). Eighteen new tests; the
sim's hashes are unchanged (the summary is not hashed). Still to come for M5: events, otters,
boons, pieces and packages, and the balance over 300 rivers. SIM_VERSION 24.

**Progress (2026-12-13): heavy, perishable, live and express packages, and 22 boons.** The boards offer all six kinds
of GAME-DESIGN §6, a fifth of their contracts express. A stove or an anvil (50 kg) goes in both paws at 60 % pace and
will not throw: set down facing a dock's deck from a raft tied up alongside, it is heaved up there. Fish and honey
lose a fifth of their pay a minute and spoil at nothing. A crate of chickens shuffles about the deck, and a jolt over
3 m/s bursts it: its four chickens (`cargo/live.ts`) hop about, shy of the deck's edge, and are lost in the water;
Grab by one puts it back, and the crate pays by the share caught. Express pays × 1.5 and fails late once the raft
passes the end of its stretch. Fourteen new boons (22 in all), six behind three new unlocks (Cold Larder, Counting
House, Franking Machine), each with a test. The courier moors for crates and stoves as for jam jars, heaves stoves up,
catches loose chickens, nets crates first and weighs a perishable by what it will pay. Eight hangs of its own were
found and fixed: walking straight back to the tiller into a crate; by a post and the grip at once, facing the post,
tying up and casting off by turns (140 times running on one river); tied up at the tiller, working the oar and never
casting off; wedged between packages at the harbour with letters owed there, tied up for ever; at the post office, a
crate and a stove it took before walking to the lever landing across its way; pinned against a dock with its basket
1.5 m off, waiting for one far enough to throw at (the aim bends the shortest throw in from 1.4 m); tied up at a
landing, rocking a step out of its post's reach, the deck's corner by the post full of netted packages; and, on the
five-stretch river, aground in the slack corner of a wide basin short of a dock or the harbour, waiting on a current
that never comes (now, still there 5 s on the way in, it lets that dock go). Three tests in `bots/courier.test.ts`
keep the middle ones fixed. The post's rule for the harbour stays: a lost or ruined package fails its contract at
once, so only one still aboard and deliverable keeps a run there, and casting off ends it past the pier. The renderer
draws each package as what it is (an express one in a red ribbon, a crate with a head for each chicken in it) and
loose chickens as small white birds that peck, hop and flap; a package is one mesh, its paints texels of a palette
texture, so cargo costs fewer draw calls (the emulated phone: 140 draws and 210 k triangles with every new package
aboard). Five scenarios (`heavy-moor`, `perishable`, `chickens`, `express-late`, `menagerie`), 32 tests, two gallery
shots (37 in all, with the night's and the weather's). The boards, the ledger and the summary name each package as its
contract does ("A stove for Old Burdock", honey, chickens), with a line icon for each kind (a weight, a fish, a hen);
the ledger adds a perishable's worth now and an express package's metres left ("due in 340 m"), a landing's board
strikes a spoiling perishable's pay through, and the summary says how many chickens a crate brought ("3 of 4
chickens"; `src/ui/packages.ts`). Over 100 rivers with every bot (five stretches, before the weather was in): the
courier reaches the harbour on 81 % (stuck 6, wrecked 12, one timeout), near the helmsman's 85 %, with 4.8 deliveries
a run (3.5 into the basket), 197 coins and 21 stamps; the idle bot sinks within stretch 2 on 99 %; the river
invariants hold. The courier stands above its band, as it did on three stretches: the 300-river balance settles it.
With the weather merged in, rain soaks only letters and parcels (a stove, fish, honey and a crate of chickens shrug it
off, as a test checks), and the wind pushes on a package by its size: a 50 kg stove afloat shows it little, and sinks.
With the postcards merged in, a crate of chickens delivered with any of them in it earns its recipient's card
(`POSTCARDS.chickens`; its condition is the share caught), and so does fish a bit off, whose loss is pay.
SIM_VERSION 25.

**Progress (2026-12-13): the mast and sail, the anchor, the iron-banded log and the lanterns' light.** Three pieces,
each a stamp unlock at the post office that puts it in the landing shops (GAME-DESIGN §4 and §7), and a light. The mast
and sail (a top piece, 30 kg, 50 hit points; the Sailmaker, 35 stamps; 25 coins) is a station: Use sets or strikes it
while the bear hauls for 1.5 s. Set, its 3 m² of canvas takes the wind past the raft; struck, it lies along the deck and
hardly matters. Over a minute from rest the starter raft makes 155 m with it set in a 7 m/s tailwind against 151 m
without it, and 100 m against 129 m in a 7 m/s headwind, so a sail is struck before a headwind and before a low bridge,
whose deck breaks a set mast off (it topples into the river, lost). Tailwind (+40 % on a sail) is offered only once the
raft carries a mast. The anchor (a top piece, 25 kg, 60 hit points; the Chandler, 25 stamps; 20 coins) is a station too:
Use drops it, and 2 s after it reaches the bed it holds the raft in water up to 4 m/s (in the lab's 2.3 m/s glide the
raft stays within 2.6 m of where it bit); in faster water it drags and only slows the raft (36 m in 10 s of 5 m/s rapids
against 50 m free, holding once the water slows); it takes 3 s to raise, and a raft at anchor is never stuck. The
iron-banded log (a float, 150 hit points; the Ironworks, 50 stamps; 16 coins) floats as a log does with 95 kg more in
it: a starter raft of them weighs 2,079 kg against 1,613 kg and rides 4 cm lower. On screen (`render/rig.ts`) the mast
stands on its tabernacle with the square sail bellied by the wind and a pennant streaming downwind, lies along the deck
on a chock when struck, and topples astern when a bridge takes it; the anchor's line runs from its coil over the side
into the water; iron bands bind the logs. At night each lantern lights the river round the raft (LOOK §3): a warm point
light reaching about 15 m, its glass glowing, and a warm pool and glints on the water. On the emulated phone in
SwiftShader (one light, the `lantern` scenario at 22:00, timed against the commit before it, interleaved) a frame costs
the same within the noise, 1.38 s against 1.40 s on this busy machine, with the same 113 draw calls and 144 k triangles
(LOOK §7). Seven scenarios (`iron`, `sail`, `mast-bridge`, `mast-struck`, `anchor`, `anchor-rapids`, `lantern`), eleven
sim tests and three gallery shots (40 in all). The quick balance runs without unlocks, so the new pieces never reach its
shops: with cargo merged in, the helmsman finishes 19 of 24 rivers, as it did before, the idle bot sinks within stretch
2 on all of them and the courier finishes 12 of 12, with 5.6 deliveries a run; the river invariants hold over 200.
Offered them, the courier buys an iron-banded log as it would a log and leaves masts and anchors on the shelf (it works
no station but the tiller, and a sail left set breaks at the first low bridge). SIM_VERSION 26.

An open question for the owner: the sail does little. A bigger one would barely help: over the same minute in the same
7 m/s tailwind, 6 m² of canvas gains 6.4 % on the raft without a mast and 9 m² gains 6.5 % (the raft's drag in the
water caps what wind can add), while in the headwind they lose 35 % and 44 %. So the built sail stays at 3 m². Whether
it should push harder than its physics gives (a game boost on a set sail, say) is a design choice, not a tuning one.

**Progress (2026-12-13): the events.** A run now meets 2–4 set pieces besides a few treasure crates
(`src/sim/encounters/`, numbers in `src/sim/rules/encounters.ts`, GAME-DESIGN §7), placed in calm water from their own
streams of the seed, so a river is the same with them as without. A crate adrift pays 5–15 coins to the raft that
grabs it; a stranded otter on a rock rides to the next landing for a fare and a stamp; a family of otters on a log
sends one out for a package that is not netted, unless the bear scares it off; a toll bridge and its keeper take 4–8
coins; a rival courier races the raft from landing to landing (a contract fewer where it gets there first, a bonus
where the raft does); and a trader's raft swaps the most battered cell and sells a piece or two cheap. All of it is in
`Snapshot.encounters`, the observation and the hash. The courier bot takes crates near its line, gives otters a lift,
goes to scare thieves and ties up at a trader with a cell to swap; the helmsman and the idle bot ignore it all. The
renderer builds the otters, crates, booth and rafts from primitives, and the other bears are the bear in other fur
with a hat (LOOK §4); in the emulated phone near each encounter the frame stayed within 142 draw calls and 236 k
triangles. Short notes on the HUD say what each did (`src/ui/toasts.ts`), and the balance report counts what the
encounters came to. Six scenarios (`crate`, `otter-lift`, `otter-thieves`, `toll`, `rival`, `trader`), 17 tests, seven
gallery shots. On the restyled run screens the trader's raft has its own board: the swap for the most battered cell and
its pieces (`dev/hud.html?state=board-trader`). With the new packages merged in, a thieving otter takes only what it can
carry (12 kg at most: never a stove, an anvil or a crate of chickens), Thrifty takes a quarter off the trader's goods as
off a shop's, and the courier lets a trader's raft go by while it owes fish, honey or an express package, and hops over
packages that wall it in on its way to a crate or a thief. With the pieces merged in, a riding otter keeps off a mast's
or an anchor's cell, as the packages do; with the juice, an otter's fare thumps the ledger's stamp down as a delivery's
does. Still to come for M5: the balance over 300 rivers. SIM_VERSION 28 (merged after the juice, which took 27).

**Progress (2026-12-13): the courier's band.** With the weather, the events and the new packages in, the courier still
reached the harbour on 82 % of 60 rivers, against its 30–60 %. The last two stretches are now the run's test
(GAME-DESIGN §5): each is longer (a quarter and two fifths longer than the first three, `STRETCHES.longer`), owes more
bends (two and three; one that reaches its end still owing a bend runs on into it), and its bends run 1.5 and 1.8
times as fast as a bend elsewhere (`STRETCHES.swift`), so the water carries a raft onto the outside bank, where the
trees fall: the glacier valley has 4 a km and the red-rock canyon 2, from 2.1 and 1.2. Rivers are 1.9–2.3 km (2.1 on
average). The first three stretches are as they were, so the idle bot's and the helmsman's lines, which they hold, do
not move. Tried first and dropped: every late kind more likely and the late water quicker (forced bends crowded out
the rocks and falls, and quicker water thinned the boulders, which keep a line a raft can follow: 53 %, with the last
stretches' waterfalls and whirlpools all but gone), and fast bends alone (67 %). Over 60 rivers the courier now reaches the harbour on
55 % (25 of its 27 failures in bends), the helmsman reaches stretch 3 on 90 % and the harbour on 68 %, the idle bot
sinks within stretch 2 on 97 %, and the river invariants hold over 1,000. The balance tool held the helmsman to the
harbour on 80 % of rivers, which on a 1 km river was M3a's line; it now holds it to that line as M3a wrote it, through
1 km (90 %). The glacier's gallery shot moved with its river. The browser playtest now also checks every shot's frame
against its tier's draw calls and triangles (PLAYTESTING §4), for M3b's done-when. SIM_VERSION 29.

**Progress (2026-12-13): the balance over 300 rivers, and M5 is done.** `npm run balance -- --seeds 1-300` on
SIM_VERSION 29 (2 h 47 min on two workers here): the river invariants hold on all 300 (and on 1,000 checked on
their own); the idle bot sinks within stretch 2 on 98 % (target 95 %), 93 % of the time in a bend; the
helmsman reaches stretch 3 on 89 % (target 70 %), gets through 1 km on 88 % (M3a's 80 %) and reaches the harbour on
66 %, failing in bends 86 times of 101 and in the last stretch 39 times; the courier reaches the harbour on 57 %
(target 30–60 %), in 18.3 minutes on average, delivering 3.8 packages a run for 150 coins and 17 stamps, and it fails
in bends 114 times of 130, 74 of its failures in the last two stretches. With the gallery's six biome shots, M5's
done-when is met.

### M6: Polish

**Build:**

- juice and effects;
- the title screen and post office hub;
- loading;
- settings (quality, volume, key rebinding);
- full gamepad and touch polish;
- performance passes, the phone first;
- installing to a phone's home screen, as Triband-gamejam does.

**Done when:** every check and budget passes on the deployed build, on a desktop and a phone.

**Progress (2026-12-12): the title, loading, settings and installing.** A player's address opens on the title over
the run's own river, paused: the logo as a stamp, Play, the river's number (the seed: type one, or roll the dice;
a chosen river stays for Go again, a rolled one changes), Settings, Install where the browser offers it, and the
records. Tools skip it (PLAYTESTING §8). The loading screen is in `index.html`, so it shows before any script; the
boot names its stages on it and waits for whatever the first frame needs (`track()` in `src/ui/loading.ts`, where
the bear's model goes), and it returns as a veil while a new river is carved. Settings has three tabs: Sound (on
and off, master, river, effects and menu volumes), Graphics (Auto, Phone, Medium or High, applied on reload;
control hints), and Controls (two keys per action, one gamepad button per action with swaps, a reset). It is kept in
`src/game/save.ts`, one versioned save that also holds the records and will hold stamps and unlocks. The game
installs to a home screen as Triband-gamejam does: a manifest, icons drawn from the bear by `node tools/icons.ts`
(192, 512, maskable and Apple's), and a service worker written by the build that caches the game page's files
(about 6 MB) so it opens offline under any base path; iOS gets the Share, Add to Home Screen steps in Settings.
`dev/hud.html` shows every state. Not yet checked: a real phone (the install prompt on Android, Safari's add to
home screen, sound unlocking on iOS) and offline play on the deployed Pages build.

**Progress (2026-12-12): the stamp book and touch on the boards.** The stamp book opens from the title and the
postcard, the run's boards have a pause button a finger can reach, and menus, stamps and shakes keep still where the
player asks for reduced motion ([M4](#m4-the-first-playable-loop) has the rest).

**Progress (2026-12-13): the juice, the music, the rumble, gamepad and touch.** A big knock holds the picture for 60
to 120 ms by its size before the camera shakes, and the clock makes the held time up a quarter faster afterwards, so
the ticks, the hashes and a replay are the same with it on (`src/game/juice.ts`, `loop.ts`; tests against
`runHeadless`). A basket throw the page sees landing slows the picture to 0.4 for its last moment (about 0.55 s), on
the page's clock alone. Knocked cells throw pale splinters that tumble, float off on the current or lie where they
fall (a pooled instanced mesh, one draw call); a break throws more. Splashes are sized by the impact (a ram, the
raft landing from a fall, the bear's splashdown, a package hitting the water), and a package lifted out drips. A
delivery pops its coins from the basket to the ledger's count, which ticks up as they ring in, and the ledger's
stamp thumps. The gamepad rumbles and a phone buzzes on a big knock, a break, a basket catch, the raft lost and each
postcard's postmark. Light acoustic music is written and played in code (`src/audio/score.ts`, `music.ts`): plucked
strings and a soft pad, calm, busy in rough water, softer at night, the title's, and stings at the harbour and on
sinking, scheduled on the audio clock, with its own volume; nothing is downloaded. Settings has Music (half by
default), Screen shake and hit-stop, and Vibration. Every menu was walked with a gamepad alone (the title, Settings
and its tabs and sliders, the stamp book, Play, the office's board, pause and back) and with a finger on an emulated
390 px phone with a notch and home bar: the wide cards (a landing's board, the postcard) went under the side insets
on a phone held sideways, and they, the stamp book and Settings now keep clear of them; the HUD's round buttons, the
river number's dice and Settings' toggles and sliders take presses past their drawn edges. The phone tier at the
busiest place found (seed 11's river, the idle bot, cells breaking off in rough water, splinters and splashes in the
air): 124–136 draw calls and 186–193 k triangles a frame, 98–102 and 156–159 k in the storm; the splinters add one
call. Frames that re-bake the sky still reach 185 calls (LOOK §7). Not checked: a real phone, a real gamepad's
motors, iOS's lack of vibrate in practice, and the music by ear: nobody has heard it, it is checked by reading the
samples of an offline render (`dev/music.html`). SIM_VERSION 27.

**Progress (2026-12-13): the phone in wide views, and dusk in a storm.** The browser playtest's budget check (PLAYTESTING
§4) found the phone's tier over its 150 calls wherever a view is as wide as a desktop's (SwiftShader gets the phone's
tier at 1280×720 here) or a phone's held sideways: up to 226 calls and 421 k triangles on the helmsman's runs of
seeds 1, 3 and 5, the ground's tiles alone taking 91 of them. The phone's ground is now a 4.5 m grid in 288 m tiles,
the far ones drawn at a quarter of their triangles with skirts against cracks, its banks come in 384 m chunks, the
far ones at half their columns, and its water is drawn three chunks to a mesh (`Quality.terrainTile`, `bankRows`,
`terrainFar`, `waterChunks`; a test holds the coarse ranges' triangles facing up or out). The same moments now draw
116–137 calls and 307–356 k triangles, 117–137 and 307–351 k on a phone held sideways, and 100–116 and 262–267 k
upright (LOOK §7); the phone gallery looks the same, and `high` and `medium` are unchanged. The same playtests found
seed 1's dusk storm by the harbour black (a mean luma of 3.4): the exposure stopped following the light at half the
reference, and a storm at 20:00 is a tenth of that. It now follows the light down to 0.03 (`exposureFloor`), and the
frame reads at 13 (LOOK §3).

**Progress (2026-12-13): the deployed build.** Pages is on: the deploy job publishes every push to main that passes the
check (CI now gives the check 35 minutes; it takes about 20 on a hosted runner). The live build, opened in Chrome on
SwiftShader on a desktop (1280×720) and an emulated phone (390×844), draws its title with Play, links its manifest, has
its service worker active within the page's scope, opens again with the network off (the title and its river drawn from
the cache), and runs the helmsman on seed 7 for two minutes of game time with no errors, at 94 and 65 draw calls and 308
and 197 k triangles, inside the phone's budget (`tmp/`-only script, not a repo tool). Both drew at the phone's tier,
which SwiftShader takes; the tiers a real desktop gets were measured next (below). The frame rate on a real phone,
Safari's add to home screen and iOS's sound are the owner's to see.

**Progress (2026-12-13): the desktop tiers on long rivers.** The browser playtests hold the phone's tier to its budget,
but SwiftShader never takes the tiers a desktop gets, so they were measured at the phone's nine widest moments with
`?quality` (LOOK §7). On five-stretch rivers `medium`, the tier of any desktop without a discrete GPU, drew 329–354
calls at every one, over its 300, and `high` came within 6 of its 400 (333–394), the ground's small tiles taking the
most. Both now cut their own grids as the phone does (128-cell tiles, the far ones at every other grid line past 400 m
on `high` and 350 m on `medium`, banks in 384 m chunks, the water three chunks to a mesh): `medium` draws 219–245 calls
and at most 910 k triangles (budget 1.2 M), and `high` 228–260 and at most 1.24 M (2 M). The far tiles' switch does not
show on `medium` either, and the gallery's wide shots look the same before and after (LOOK §7). `terrain.test.ts` runs
over every tier.

**Built (2026-12-13), waiting for the owner's gate.** Everything on the build list is in: the juice and effects; the
title, and the post office as the run's hub (each run starts there, at its board and its slipway, and the stamp book off
the title and the postcard spends what the runs earn, as
[DECISIONS](DECISIONS.md#interface-sound-and-installing-2026-12-12-m4-and-m6) chose); loading; Settings; every menu
walked with a gamepad alone and with a finger; the phone's and the desktops' performance passes; and installing, with
offline play. The done-when holds as far as a machine without a GPU or a phone can show it. CI runs every check on each
push and deploys only a build that passes. The deployed build keeps each tier's budget on SwiftShader at 1280×720, with
no errors: `high` draws 228 and 260 calls and `medium` 219 and 243 at seed 1's 60 and 206 s, as the same build did
locally, and the phone's tier holds on a desktop and an emulated phone (above, and the playtests in
[M3b](#m3b-the-raft-on-the-river) and [M4](#m4-the-first-playable-loop)). Whole runs at the desktop tiers on the same
bundle pass the playtest: the helmsman on seed 1 at `medium` reaches the harbour at 931 s, to the hash it reaches on the
phone's tier, at most 243 calls and 788 k triangles over 56 shots, and on seed 5 at `high` at 921 s, to its hash on the
phone's tier, at most 258 calls and 1.24 M triangles over 49 shots. The sky's re-bake still takes one frame to 185 calls
on the phone (LOOK §7), the one exception. Still to come, and only the owner can see them: the frame rate on a real
phone and on real GPUs (`medium` on an integrated one), Safari and Firefox, Android's install prompt, Safari's add to
home screen, sound and vibration on iOS, a gamepad's motors, and the music and sounds by ear.

**Progress (2026-12-14): the owner's first notes.** The owner looked at the game and asked for six changes, all in
now; two more notes were questions, answered and left as they were.

- **The build screen.** At the post office, until the launch, the raft can be built from a screen as well as by hand.
  It opens when the contract board closes, and from the HUD's Build button (B, or View on a gamepad). The camera
  looks down on the raft in its slip, and a tray shows the pile's kinds with their counts. A piece dragged from the
  tray shows its ghost, green, or red with the reason; let go on green and it is built in, anywhere else and it goes
  back. A built piece comes off again where the raft stays whole: tap it and choose Take off, or drag it onto the
  tray. Keyboard and gamepad step through the tray and the slots. Each build is an `InputFrame.build` through the
  paws' own rules (`Sim.buildCheck`), recorded in replays (SIM_VERSION 30). Runs without it hash as before, and the
  bots still build by hand (`src/ui/builder.ts`).
- **Point to steer.** At the tiller the stick now says where to go, as the screen shows it. The raft turns to face
  it, easing off as it comes round so it settles without swinging past, and rows there: harder the further the stick
  is pushed and the nearer the raft faces the way. Pulled down the screen, it back-rows with the stern toward the
  stick ([GAME-DESIGN §3](GAME-DESIGN.md#3-on-the-raft-a-playful-bear)). It is the page's assist
  (`src/game/steer.ts`, numbers in `STEER`), so the sim, the bots, the hashes and the balance are unchanged, and a
  replay keeps the frames it made. Settings > Controls > Tiller chooses it (the default) or classic, kept in the save;
  the HUD's tiller hint follows the choice, and `rp act --point` drives it in a session. The starter raft turns a
  quarter turn to within 15° in 2.8 s and within 5° in 3.3 s, swinging past by 0.1°, as fast as a perfectly timed
  classic turn.
- **The sun** moves every frame, and its light and shadows with it (`Sky.moveSun`); the reflections and the
  environment still re-bake in five-minute steps. Shadows turn smoothly where they jumped about 1.5° every 6 s.
- **The foam behind the raft** was a pale cloud: wherever the raft's wake foamed the water's body turned milky, and
  the foam lived 3.5 s while the drifting raft carried it along. Only the river's own churn makes the water milky now;
  the raft's foam lives 1.6 s and builds toward 0.35 at most (it reached 0.88), and the oar foams behind its blade on
  strokes faster than 1 m/s. A second look, on `high` in a calm landing pool, still found a pale film round the
  raft: the film that stands in for far foam had taken over there, and each edge laid its foam over the whole 0.9 m
  ripple it pushed. The film is the river's own foam alone now, an edge whitens only along its waterline where it
  drives into the water faster than 0.9 m/s, and breaking ripples are judged over 25 cm on every tier (LOOK §2).
- **Denser forests:** about twice the trees on every tier (2400, 1500 and 750 for the lab's 525 m), most of the land
  in forest with the clearings kept open, and groves in the sparse biomes where they used to be thinned into a
  scatter (LOOK §4). The phone draws lighter trees from streams of their own (40 and 80 triangles, from 62 and 156),
  so they stand where every tier's do and it keeps its budget: at the widest moments of seeds 1, 5 and 10 it draws
  93–131 calls and 310–358 k triangles, where it drew 90–137 and 307–356 k. At the same moments `medium` draws
  168–249 calls and at most 1.08 M triangles (budget 1.2 M; it drew at most 910 k), and `high` at seed 5's 216–260
  calls and at most 1.54 M (budget 2 M; at most 1.24 M before).
- **The grass** is looked up twice, the second time larger and turned, mixed by noise in world space, so one tile no
  longer repeats in rows across a meadow (LOOK §4).
- **The README**, asked for after: what a run is, the controls, where the game stands, how to run it and how it is
  made, with a picture of seed 1's river at 16:06 on `high` (`docs/screenshot.jpg`).
- The questions: the river does flow downhill, at 0.4 % (about 10 m over a run) and 2–5 m at each waterfall; steeper
  rapids would move the sim and the balance, so they wait for the owner's word. And Pages was already on: every push
  to main that passes CI is deployed.

Not yet checked by anyone but the bots and SwiftShader: the build screen and point to steer by hand, on a real phone
and with a real gamepad, and the forests, the grass and the foam on a real GPU.

**Owner gate: the prototype proves the vision.**

## Risks

| Risk | What we do about it |
|---|---|
| The retarget looks wrong on the bear's shorter legs, or the feet slide | Reuse Shred Planet's proven retarget. Automated foot-sliding and contact checks, contact sheets, the owner gate in M2. |
| The bear does not feel good: running loses Featherless's snap, or jumping feels floaty or unfair on a rocking raft | The feel targets as tests ([BEAR §4](BEAR.md#4-the-controller)), the same 50 Hz step, riding in the ground's frame, the playground page, the debug menu for tuning by hand, filmstrips, and the owner gate in M2. |
| Rapier's character controller misbehaves on a moving, tilting deck | The bear rides in the deck's frame, so the controller only resolves the bear's own steps. If it still jitters, we write our own shape-cast mover behind the same interface. |
| Scripted clips look stiff next to Featherless's | Few, strong poses with eased timing, squash and stretch, filmstrips and the owner gate. If one stays weak, the owner can clear a Camper or Mixamo clip for it ([BEAR §2](BEAR.md#2-the-animations)). |
| Determinism breaks (async streaming, physics, engine maths) | Gameplay generation is synchronous and only meshes stream. Rapier's deterministic build. `dmath` instead of `Math.sin` and its kin. Hash tests in Node and Chrome. |
| Headless Chrome has no GPU | Checked: on the dev machine headless Chrome gets the GPU ([PLAYTESTING §4](PLAYTESTING.md#4-browser-playtests)). CI has none, so it runs the smoke test on SwiftShader. |
| Realistic water is too heavy for phones | The `phone` tier and dynamic resolution, a phone in the gallery from M1, and the owner's phone at the M1 gate, not at the end. |
| Realistic water and a cartoon bear do not belong together | One light for everything, chunky shapes with physically based surfaces, and the owner's gate on the gallery in M1 and M4. |
| The water costs too much | Quality tiers, budgets measured in every playtest, the ripple sim and SSR scaled per tier. Shaders are warmed with `compileAsync` behind the loading screen. |
| Cargo jitters on a rocking raft | Met in M3a: resting cargo is part of the raft's body until the deck shoves it harder than its grip holds (the sim's rule, not the solver's friction, which let boxes creep), nets hold without joints, CCD is on for loose packages, and a test keeps resting cargo still through a minute of calm water. |
| Agents cannot judge looks | Owner gates, approved reference shots, and before/after sheets for every visual change. |
| Scope creep | Fixed milestone contents. M4 is the smallest fun loop, and everything else waits for M5. |
