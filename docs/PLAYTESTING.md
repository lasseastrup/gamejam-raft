# Playtesting and the agent environment

How an agent builds, plays and checks this game without a person in the loop. Only agents develop it, so this is
the most important document after the architecture. Commands marked with a milestone arrive with it
([ROADMAP.md](ROADMAP.md)); everything else here exists and works (checked 2026-12-12).

## 1. Principles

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

## 2. Commands

| Command | What it does |
|---|---|
| `npm run dev` | The game at `localhost:5173` (URL parameters in [§8](#8-debug-api-and-url-parameters)) and the dev pages |
| `npm run typecheck` / `npm test` / `npm run build` | The usual. `typecheck` also checks `src/sim` without DOM types. |
| `npm run checks` | The rules no compiler catches: nothing in `src/sim` imports three.js or touches the DOM, the clock, `Math.random` or engine-dependent maths; relative imports name the `.ts` file; the pages in `vite.config.ts` and `tools/pages.ts` agree; no FBX and no file over 10 MB; every file in `public/` has its line in `docs/ASSETS.md` |
| `npm run sim -- --seed 7 --bot helmsman` | One headless run: a summary line and `tmp/runs/<seed>-<bot>-<scenario>.json`. `--seeds 1-200` runs a batch, `--twice` fails unless every hash repeats, `--scenario narrows` starts from a scenario. |
| `npm run playtest -- --seed 7 --bot helmsman` | A whole run in Chrome on game time: screenshots, a contact sheet, a report, frame times and errors ([§4](#4-browser-playtests)) |
| `npm run session` + `npm run rp -- <cmd>` | An interactive session an agent drives ([§5](#5-sessions-an-agent-plays)) |
| `npm run smoke` | Every page in Chrome, on a desktop viewport and an emulated phone: it loads, draws a frame that is not blank, logs no errors, replays a Node run to the same hash, and five restarts leak nothing. `--dist` checks the build, `--software` uses SwiftShader. |
| `npm run replay -- <run.json>` | Plays a recorded run (a replay, a `tmp/runs` file or a playtest's `replay.json`) in Node and says where it diverges from its recorded hashes. `--browser`: Chrome must agree. `--headed`: watch it. |
| `npm run check` | What every agent runs before calling work done: typecheck, checks, tests, `npm run balance -- --quick`, build, smoke on the build. About 50 s. `--software` for SwiftShader, `--no-smoke` without a browser (say so), `--workers 2` for the balance on a busy machine. |
| `npm run shots [-- --compare]` | The look gallery: 48 fixed shots, one sheet, and before/after diffs against the approved shots ([§6](#6-the-look-gallery)) |
| `npm run perf` | The budgets: the game and the water lab on `high` at 1080p in a headed Chrome placed off-screen, three samples each, and the draw calls and triangles of `medium` and the emulated phone ([§4](#4-browser-playtests)) |
| `npm run balance` | The bots on 1,000 generated rivers, spread over worker threads (about 8 minutes on 24 cores), and the river invariants on every one. It reports outcomes and where on the river failures happened, writes `tmp/balance/report.md`, and fails on a broken invariant or a missed done line. `--quick` (24 seeds, the helmsman twice for determinism, idle and chaos, invariants over 200 seeds, about 20 s) is what `npm run check` runs. `--seeds 1-200 --bots helmsman,chaos --scenario barrels` picks; `--workers 4` sets the threads (every core on a machine of up to 8, all but two above). |
| `node tools/rivers.ts` | The generated rivers' features over seeds 1-300 (`--seeds 1-1000`): lengths, forks, waterfalls, and how many of each feature a river has, in all and by stretch. For GAME-DESIGN §5 after the river's rules change; no bots run. |
| `node tools/spots.ts` | A camera place for each biome's shot: the first seed with the biome, over the longest glide or bend in its stretch. Rerun it when the river's rules change and copy the seeds and places into the biome shots in `shots/shots.json`. |
| `npm run art:bear` / `npm run verify:bear` | Build the bear (needs Blender 5.1 and the Featherless folder, `FEATHERLESS_DIR`), and check it: bones, clips, foot sliding at each gait's speed, soles, facing, and a contact sheet per clip in `tmp/bear/sheets/` ([BEAR §3](BEAR.md#3-the-retarget-pipeline)) |
| `npm run camera -- --seeds 7,162 --label after [--phone] [--compare before]` | The river camera's gallery: the game's camera at the moments that test it (start, launch, the sharpest bend, a dock, the highest bank, fast water, a fall and the pool below it, a low bridge, the hardest knock) on any seeds, in `tmp/camera/<label>/` with a sheet and a side-by-side against another label ([§4](#4-browser-playtests)) |
| `npm run filmstrip [-- --only jump,dive]` | The bear's filmstrips: every move and state in its playground, 8 frames 100 ms apart round each moment worth seeing, in `tmp/filmstrips/` ([§7](#7-dev-pages-and-scenarios)) |

## 3. Headless runs and bots

- **`npm run sim`** prints a line such as
  `seed 1 helmsman drift: finished at 468.1 s, 1038/1053 m, 0 hits, 0 cells lost, hash 392d713884c31b88 (1500 ms)`
  and writes the run, with its events, its hashes every 50 ticks and its replay, as JSON. A hit is a knock against
  rock that cost the raft HP (`hit` events give the closing speed, the HP lost and how many cells took it); a
  `break` event names the cells that broke and how many cells left with them. With cargo aboard, the line says how
  many packages are still aboard and whole (`6/6 packages whole aboard`), and `cargo` events say what befell each:
  `broken` (with the jolt that did it), `ruined` (wet too long), `overboard`, and `lost` (`why`: `sank` or
  `drifted`). With contracts (M4) the line tells the run's story: the clock at the end, what was delivered of what
  was taken, the coins it paid and the stamps it earned:
  `seed 2 courier drift: finished at 690.5 s (16:39), 1149/1216 m, 0 hits, 0 cells lost, 2/6 delivered, 44 coins paid, 15 stamps, …`.
  The run's JSON carries `summary` (`Sim.summary()`: deliveries, failures, pay, the strip, stamps).
- **A run is about 0.07 ms per tick in Node**, so a whole run down a 1 km river takes about 1.5 s, and
  `npm run balance` spreads batches over worker threads. The physical hull (about 300 buoyancy columns on the starter raft) costs little of that.
- **Bots press the same `InputFrame` a player does**: move vector, jump, crouch, grab, throw (with an aim), use.
  They see the world through the typed `Observation` API: bear, raft and cells, the hazards in the next 80 m,
  packages, docks, clock and events. Today `raft` also says how it floats: `heel` and `trim` (degrees, right side
  and bow down positive), `freeboard` (m, the lowest deck above the water; below zero it is awash), `mass`,
  `displacement` and `load` (kg aboard, kg the hull could hold up fully under, and the share in use),
  `yawRate` (rad/s, positive turning left, as yaw does), `beam` and `length` (m, across the cells it still has),
  `cells`, `cellsLost` and `weakest` (the most worn cell's HP as a share of its piece's). `afloat` lists
  everything afloat besides the raft, nearest first: driftwood and pieces broken off, with where each is, how far
  from the raft, its cells and piece, where it came `from` and whether it is still `snagged`. `cargo` lists every
  package: its `kind`, `where` it is (`aboard`, `overboard`, `carried` by the bear or `lost`), whether it is `netted`, where it is in the
  world and, while aboard, on the deck (`deck`, in the raft's frame), its `condition` (1 whole, 0 broken or
  ruined) and how long it has been `wet`. The river
  itself is in the observation: its `boulders`, and `sample`, `centre` and `heading` anywhere, as a player sees the
  water ahead. `bear` gives the bear's `state` (ground, air, swim, climb, station...), where its feet are in the
  world (`wx`, `wy`, `wz`) and in the raft's frame (`x`, `z`, wherever it is), its `speed`, whether it is `onRaft`,
  `inWater` or `swimming`, `steering` (at the tiller or stepping to it), `atTiller` (holding the oar), `nearTiller`
  (Use would take it), `nearUsable`, what it is `carrying` and how (`carry`: none, low, high, heavy), `canClimb`
  (Jump would climb out of the water now), `away` (seconds beyond the heron's 40 m) and `grabbables` (packages and
  pieces nearby, nearest first, which are `inReach` and `ahead`). `tiller` gives the grip's place on the deck and
  the water's push on the blade last tick.
- **The bots:**

  | Bot | What it does |
  |---|---|
  | idle | Does nothing: the baseline, which proves the hazards bite. On a run's river the first bends carry it onto their outside bank, where the current pins it on a fallen tree or the bank and wears it down: over 300 rivers (2026-12-13) it is wrecked on 62 % and ends stuck on the other 38 % (pinned by water that presses too lightly to wear it through), 93 % of the time in a bend, and it sinks within stretch 2 on 98 %. Over a waterfall the deck can tip past 30°, the bear slide off it and the raft, lighter at the stern, flip. Its bear, standing by the tiller, stumbles in rough water and sometimes falls in; the heron brings it back. |
  | helmsman | Walks to the tiller and takes it (Use), swimming back and climbing aboard first if it is in the water, then works the oar as a player would. It plans a line 50 m ahead through the boulders, wide enough for its raft (`river/lines.ts`), and steers for where that line will be a few seconds on. Among rocks it back-ferries, the stern angled toward the line and the oar pulling back, which crosses fastest and slows the raft. In open water it rows ahead. Pinned on a rock, it back-rows and swings the stern toward the middle of the river. Everything goes through the oar's blade. |
  | courier | Plays the run's loop (`bots/courier.ts`). At the post office, once it has built the raft (as every bot does: `bots/office.ts`), it walks to the lever, takes the three best-paying contracts there, so their packages land clear of it, and pulls it. It steers as the helmsman does (`bots/helm.ts`), drawing its line toward a dock it has a package for (`LineQuery.prefer`), and 18 m above the dock leaves the tiller, fetches the package round whatever is in the way (`bots/deck.ts`, a walking grid over the deck), walks to the free spot nearest the basket, faces it and throws (the aim snaps onto the basket); walled in on its way there, it throws from where it stands. A fragile package, a crate of chickens, a stove or an anvil, and what is owed at the harbour it delivers moored: it steers straight in for the last 15 m (`Helm.steer(obs, null, aimD)`), ties up with Use, catches any chickens loose, throws from the still raft or heaves the stove up onto the dock, and casts off. Brought to a stop in slack water on its way in to a dock (a wide basin's corner), it lets that dock go after 5 s. At each landing it ties up at the trading post, picks the boon it likes best (Tar Pot, Beaver Pal, Steady Oar, …), buys nets for its packages and logs for a worn raft, takes contracts by pay (a perishable's by what it will pay on arrival), nets what lies loose (crates of chickens first), and casts off. Back to the tiller it walks round the packages, hopping over them when they wall it in, and turns to the grip before pressing Use (Use works what the bear faces, and a post may be in reach too). It reads `Observation.post` (docks, the deck's cells and nets) and picks with `InputFrame.choice`. It does not yet catch driftwood or patch holes. |
  | chaos | Random inputs from its own seeded stream, to find crashes and stuck states. |

- **`npm run balance`** checks the done lines: on full runs of generated rivers the M4 targets of
  [GAME-DESIGN §10](GAME-DESIGN.md#10-first-version-numbers) (the idle bot sinks within stretch 2 on at least
  95 %, the helmsman reaches stretch 3 on at least 70 %, the courier reaches the harbour on 30–60 %) and M3a's (the
  helmsman gets through 1 km on at least 80 %); on `--quick`, the helmsman through 1 km on 75 % of its 24 rivers and
  the courier finishing some run and delivering something. It reports hits, cells lost, for the courier its
  deliveries, pay and stamps, and for each bot what the encounters came to (crates, otters aboard and paid,
  thieves and thefts, tolls, the race's legs, trader visits). It fails if a rules change moves the outcomes out of
  range. Its report says which segment kinds the failures ended in, which is where to tune.

## 4. Browser playtests

`npm run playtest -- --seed 7 --bot helmsman` launches the installed Chrome through playwright-core, headless.
Options: `--scenario narrows`, `--every 5` (seconds of game time between shots, default 10), `--chunk 100` (ticks
stepped between drawn frames, default 25), `--phone`, `--quality medium`, `--weather storm` (a preset for the whole
run: §8), `--dist` (the build), `--software` (SwiftShader), `--headed`. A run plays until the sim ends it (at most
`RUN.maxSeconds`, 25 minutes of game time). On SwiftShader a frame costs about a second, so a five-stretch run drawn
every 25 ticks takes over an hour on a busy machine; `--every 30 --chunk 100` draws a quarter as many frames.

On the dev machine headless Chrome gets the RTX 3080 through ANGLE and Direct3D 11, with no extra flags (checked
2026-12-11 with playwright-core 1.66), so playtests run headless on the GPU. A machine without a GPU falls back to
SwiftShader, which is slow but correct.

**The bot plays on game time:** the page stays paused and the tool steps it, so a four-minute run takes about 15 s
and the same seed always draws the same pictures. Then Node plays the same seed and bot and must reach the same hash
at the same tick, and the same seed runs 5 s at real speed for frame times (headless, so only indicative).

It writes `tmp/playtests/<date>-<seed>-<bot>-<scenario>/`:

- `report.md` and `report.json`: the summary, frame times, draw calls, problems, the events and every shot with
  its frame's draw calls and triangles;
- `shots/*.png`: at the start, every 10 s, at each event (at most one every 3 s) and at the end;
- `contact.png`: every shot on one sheet with captions, so one picture shows the whole run (`contact.html` is the
  same sheet for a browser);
- `replay.json`: the run, for `npm run replay` or `?replay=`.

It fails on page or console errors, a blank or frozen frame, a shot whose frame draws more calls or triangles than
its tier's budget allows (LOOK §7: they do not depend on the machine, so a whole run checks the budget all the way
down the river), a broken invariant (the raft broken or outside the river), or a hash Node does not reproduce.
The page picks its own tier unless `--quality` names one, and SwiftShader gets the phone's, so on a machine without
a GPU a run holds only the phone's budget: run `--quality medium` and `--quality high` too for the tiers a desktop
gets (M6 found `medium` over its calls on five-stretch rivers only that way, LOOK §7).

**Performance** (M1). Headless frame pacing is not a real browser's, so budgets are measured in a headed Chrome
window placed off-screen (it keeps drawing at full rate though nobody sees it):

- `npm run playtest -- --perf` plays at 1920×1080 (or the phone's size with `--phone`) with the GPU timer on, and
  judges the 5 s it plays in real time at the end against the tier's budget (docs/LOOK.md §7). Over-budget draw
  calls or triangles fail the playtest; frame times are reported, since other programs on the machine cost frames.
- `npm run perf` measures the game and five lab views (follow, rocks, waves, falls, pool) on `high` at 1080p, three
  5 s samples each, plus the draw calls and triangles of `medium` and the emulated phone; `tmp/perf/report.json`.
  `--only game|lab|phone`, `--samples 5`, `--seed 7`.
- How a frame is judged: with vsync on (the default) the display paces frames, so a frame that costs 3 ms still
  arrives every refresh. If the display refreshes at least as often as the budget asks and the slowest 5 % of frames
  are no more than a quarter of a refresh late, every frame held the budget. The GPU's own timer does not help there:
  the GPU clocks down when it has time to spare, so its frames stretch to fill the refresh. `--uncapped` lifts vsync;
  then the GPU runs flat out and its time per frame (the timer query) and the mean frame (1000 / fps) are the cost,
  but the main thread waits on a full GPU queue, so its time is not its own.

**The camera** (M3b) is judged on `npm run camera`: a headless run of the seed finds its moments, then the page is
stepped there on game time, two ticks a frame for the last 5 s so the camera's springs settle as they would on a
screen, and shot. `--only bend,dock`, `--scenario slipway-build --bot idle --only start,launch` for the building
view, `--phone` for a phone held upright, `--time 18` for an hour. Take a `--label before` first, then compare.

Motion and animation are judged on the bear's filmstrips ([§7](#7-dev-pages-and-scenarios)), not on playtest
shots 10 s apart.

## 5. Sessions: an agent plays

`npm run session` starts Chrome with the game paused and a local control server. `npm run rp -- <command>` talks to
it and answers in JSON:

Run `npm run session` in the background; it writes `tmp/session.json` (its ports) and logs to the console.

| Command | What it does |
|---|---|
| `rp reset --seed 7 --scenario narrows --bot helmsman` | Start over from a seed, optionally from a named scenario and with a bot driving |
| `rp act --move 0,1 --ticks 50 --shot` | Hold that input for exactly 50 ticks, then return the state summary and a screenshot path. `--buttons jump,grab` adds buttons, `--aim 0.8` the throw's aim. The frames go to the sim as they are, so at the tiller the stick works the oar in the classic way; `--point` steers them as the player's stick is in point-to-steer, Settings' default (`src/game/steer.ts`): `rp act --move 1,0 --ticks 150 --point` turns the raft to the right of the screen and rows it there. |
| `rp step 100` / `rp advance 10` | Ticks, or seconds, with the run's own driver (its bot, its replay, or nothing) |
| `rp state` / `rp observe` | The state summary / what a bot sees |
| `rp shot --name narrows --camera follow\|wide\|top\|deck --time 18` | A screenshot in `tmp/session/`, from a chosen camera and time of day (`deck` looks at the raft itself) |
| `rp goto "?seed=4&quality=phone"` | Reload the page with other URL parameters (after a code change: there is no hot reload) |
| `rp tune exposure 0.14` / `rp look` / `rp time 18.5` / `rp camera top` | Change one look number live (`src/render/look.ts`), list them, set the time of day, pick a camera |
| `rp metrics` / `rp errors` / `rp hash` | Frame times and draw calls / captured errors and warnings / the state hash |
| `rp pause` / `rp resume` / `rp speed 4` | The clock |
| `rp record --name mine` / `rp play tmp/session/mine.json` | Keep or replay the run so far |
| `rp build --op place --piece log --at 1,-1 --shot` | A build as the post office's build screen sends it, in one tick: what the sim said of it (`verdict`: the slot and the reason, null if it went through), that tick's events (`take` and `build`, `unbuild` and `put`, or `refused` with `why`) and the cell count. `--op take` takes a piece off; an edge piece names its side, `--at 2,0,right` |
| `rp plan` | The raft as the building rules see it (cells, fittings and the tiller on their lattice, `ci` and `cj`, the jetty's side), to find slots for `rp build` |
| `rp eval "window.__game.state().raft"` | An escape hatch: any expression in the page. `window.__game.internals` holds the live game and view objects (not a stable API). |
| `rp stop` | Close the browser and the servers |

This is how an agent plays to explore ("can I make that dock from the tiller side?"), reproduces a bug, tunes the
look against screenshots, and from M2 judges feel from filmstrips. Rules tuning (`rp tune bear.runSpeed 5`) arrives
with the debug menu in M2. An optional MCP server in `tools/mcp` offering the same calls as tools is an idea, not
yet built.

## 6. The look gallery

- **`npm run shots`** renders the shot list in `shots/shots.json` to `tmp/shots/current/<name>.png`, plus
  `gallery.png`, every shot on one sheet with its caption. Each shot names a page (the water lab by default), a
  scenario, a tier, a time of day, the weather (a preset's name, as `?weather` takes; left out, the seed's own), a
  camera place from the lab (or an exact position), how many ticks the sim runs first (the last 240 are drawn, so
  wakes and spray have formed) and a note. The water's clock is frozen at the same moment for every shot, so pictures
  repeat. 41 shots, morning to night, `phone` and `medium` included (the first 26 took about 70 s on the dev machine's
  GPU). The six `biome-` shots play the `drift` scenario on a generated river (seeds 1 to 4), one for each biome, in
  `clear` weather. Seven show the weather (M5): `rain-river`, `fog-bank`, `storm-dusk-flash` (a moment after a
  strike), `headwind-bank`, `phone-rain`, `phone-storm` and `night-rain` (at 22:00). Two show the new packages (M5,
  the `menagerie` scenario): `packages-deck` and `chickens-loose`. Three show the new pieces (M5): `sail-tailwind`,
  `lantern-night` and `phone-lantern-night`. `splinters-ram` (M6) catches the splinters and the splash six ticks after
  the raft rams the boulder. `--only a,b` renders some; `--headed` shows the window.
- **`--compare`** compares each picture with its namesake in `shots/approved/`: the mean difference and the share of
  pixels that changed, against the tolerance in `shots.json` (GPUs are not bit-exact), and a side-by-side sheet in
  `tmp/shots/compare/sheet.png`.
- **Approving** (`--approve <name>` or `--approve all`) copies the current picture into `shots/approved/`. That is
  the owner's call, or an agent's when the owner has said so. None is approved yet.
- **Taking a new shot:** find the camera in the lab (a place button, or orbit from one and take **Copy changes**'
  `place`), add the shot to `shots.json`, render it with `--only`, and look at it before calling it done.

## 7. Dev pages and scenarios

- **`dev/index.html`** links into the game for every scenario, bot and quality tier, a few seeds' rivers, two times
  of day, touch controls, the debug panel and recording.
- **`dev/river.html?seed=7`** is a top-down map of the river a seed generates, as the sim sees it: the water coloured
  by speed, the segments named at the bank, the boulders, and the line a starter raft can take through each boulder
  field. Beside it, a table of the segments (where, how long, wide, deep and fast, how far each turns) and a link to
  play the river. Islands show dark green, docks, trading posts and the harbour's pier as timber footprints, and
  the table gives each segment's stretch and which channel of a fork runs fast. Arrows step through seeds.

- **`dev/water.html`** is the water lab (M1): the lab river (`labRiver()`: a glide, a bend, a rock garden, rapids
  with standing waves, a 3 m waterfall and a wide pool in 530 m) drawn by the game's own view, with the sim running
  underneath so the raft floats and leaves its wake.
  - A slider for every look number (`src/render/look.ts`), grouped as light, sky, air, water, surface, foam and post;
    **Copy changes** gives the changed numbers as JSON to write back into `look.ts`, with the hour and the camera
    (as a shot's `place`).
  - The time of day, the quality tier (the page reloads), camera places (follow, falls, lip, waves, rapids, rocks,
    pool, dock, island, bank, aerial, overhead and more; orbit with the mouse in between), the water's debug views
    (flow, thickness, foam, reflection, normals, caustics, ripples, waves) and the parity check.
  - The panel shows frame times, draw calls, triangles and the GPU's milliseconds per pass.
  - A weather row: the seed's own, or a preset (clear, overcast, rain, fog, headwind, tailwind, storm), which
    restarts the river with it.
  - URL parameters: `?scenario` (default `lab`; `fork`, `falls`, `drift&seed=1` and the rest work too), `?seed`,
    `?quality`, `?time`, `?weather`, `?camera`, `?ticks` (how far the sim runs first, default 150), `?bot`,
    `?paused`, `?freeze=<s>` (holds the water's clock), `?panel=0` (no panel, for pictures).
  - **`window.__lab`** drives it (types in `dev/water.ts`): `setCamera(name)`, `place(pos, target, fov)`,
    `cameras()`, `setTime(h)`, `setWeather(name | null)`, `tune(key, v)`, `look()`, `debug(mode)`, `step(n, draw)`,
    `pause()`, `resume()`, `freeze(t)`, `draw(frames)`, `metrics()`, `resetMetrics()`, `timing(on)`, `parity()`,
    `errors()`, and `river()` and `at(s, d, h)` (the river's falls, forks and docks, and a world point at s, d
    across and h above the surface) for placing a camera.

  The pages below arrive with their milestones.
- **`dev/bear.html`** (M2, on the real controller since M3b) is the bear's playground: the real controller
  (`src/sim/bear` in a `Sim`) in **the bear's yard**, the `yard` scenario, drawn by the game's own view. The yard is a
  still pond (the `yard` river) with a quay 0.2 m above the water: a runway down its left side, a 2.2 m wall to jump
  at and hang from (the paws reach 1.5 m over the feet, so a lower wall is caught only as the bear lands), a 1.15 m
  box, four 0.15 m steps, a 15° ramp up onto a 1.2 m platform, a 2 m box, a shelf under 0.6 m of water off the quay's
  right edge, then open water, where a 4 × 6 log raft lies still. Its blocks are fixed boxes the scenario stands in
  the river (`src/sim/physics/blocks.ts`). Keys are the game's (WASD, Space, Shift, E, F, Q), the stick turned to
  the orbit camera; R starts the spot again; drag and wheel turn and pull the camera; the bar's buttons give a
  fresh yard with the bear at each spot (`YARD_SPOTS`, and the raft's `deck` and `tiller`); V opens the **animation
  viewer** (any clip at any time, scrubbed); backquote opens the debug menu ([§8](#8-debug-api-and-url-parameters)).
  - `window.__bear` drives it from a tool: `state()`, `pause()`, `step(n, input)`, `hold(input, ticks)`,
    `reset(spot)`, `place(spot)` (both a fresh Sim; the raft's spots are `deck`, `aft`, `afloat` and `tiller`),
    `emote(name)`, `tune('BEAR_LOOK.fade', 0.1)`, `changes()`, `tunables()`, `films()` and `film(name)`. `?paused`
    starts it paused, `?spot=pool` at a spot, `?quality=` on a tier.
  - **Filmstrips:** `npm run filmstrip` plays the films in `dev/bear/films.ts` (one per move and state: walking to
    sprinting, the skid, every jump, the pound, the dive and slide, hanging, shimmying and climbing, the climb out of
    the water, the teeter, steps and the ramp, wading and swimming, each carry, throwing, putting down, the raft, the
    tiller, a knock and a stumble, the 2 m drop and the emotes) and writes `tmp/filmstrips/filmstrip-<film>-<n>.png`:
    8 frames 100 ms apart round each moment a film names (an event such as `tookOff:climbOut` or `pickedUp`, a
    state's first tick such as `state:teeter`, or a time), each frame labelled with its time and the bear's state, and
    `index.html` with them all. Each film is a fresh Sim from a spot in the yard (carries put a package aboard the raft
    ahead of the bear); the knock and the stumble come from the `ram` and `strainer` scenarios, where a run's jolts do
    it. About 15 s for all 42 films. It fails when a film's moments never happen, and names the ones that did not.
    The controller cannot catch a thrown package except in a dive, so there is no catch film.
- **`dev/raft.html`** is a pool with a raft, cargo and the builder.
- **`dev/hud.html`** shows every state of the interface over a painted backdrop, with the game's own classes and a
  made-up run in a 5 m/s headwind under a grey sky: the HUD (on foot, at the tiller, with gamepad glyphs, on touch,
  swimming), the pause card, the end card for each ending with its summary and the recipients' postcards it brought
  (`end-daily`: a run on today's river that beats the day's best, with two postcards), the run's boards
  (`board-office`: the post office's contracts, one taken, a stove, fish and an express parcel among them;
  `board-landing`: a landing's counter with the next stretch's forecast, a boon, the shop and new contracts, chickens,
  honey and an anvil; `board-refused`: the same counter with the barrel pressed though it costs more than the coins,
  the sim's refusal stood in for, again every 3 s so its line stays up; `board-trader`: the trader's raft, its swap
  and two pieces), the title (with today's river's best), the stamp book (`stamps`), its Postcards tab (`postcards`)
  and a bear's story (`story`: Captain Juniper, three cards of five), and each Settings tab. Its save holds 24 stamps,
  one unlock, some records, postcards from six bears (one story told to its end) and three runs on today's river; an
  end state banks its postcards on that save as the game does. On a touch screen (an emulated phone) it takes the
  touch look, as the game does: no keyboard focus ring. `?state=end-sunk` picks one, `?clean` hides the list (for
  pictures), `?seed=` picks the river the strip shows; on an end state the card shows 1.1 s after the page, its stamps
  settle 0.75 s after that, and its postcards' postmarks land 1.25 s after it shows, 0.35 s apart. The smoke test
  opens it.
- **`dev/music.html`** renders the music (`src/audio/score.ts` played by `src/audio/music.ts`) into an
  `OfflineAudioContext`, its timer run every 0.1 s of the render by suspending it as the page's runs, and reads the
  samples: every section heard in every bar and never clipped, busy the brightest and night the darkest, a change of
  section waiting for the bar's line, silence 3 s after the music is told to stop, each sting on a beat and then
  silence, two renders alike, and the phone's voice cap. A table of peaks, levels, brightness and notes, and a button
  to play each render, for whoever has speakers. The smoke test opens it and counts its 17 passed checks (about 3 s).
- **Scenarios** (`src/sim/scenarios/index.ts`) are named, hand-made starting situations: a place on the river, a
  raft layout (rows of piece letters, bow first: `L` log, `B` barrel, `D` plank deck, `I` iron-banded log, `.` none),
  optional ballast, fittings (a mast may start struck and an anchor dropped) and where the bear stands. Most start at the top of the seed's generated river; `bend` and `narrows` are places on
  the hand-made sample river, and `ram` on the rock river (a straight chute with one boulder), and they run there
  whatever the seed. Today:

  | Scenario | What it shows |
  |---|---|
  | `run` | The default since M3b: a run as it starts, at the post office (`POST_OFFICE`, `rules/build.ts`): the slipway on the left bank of the seed's head pool, a 3-wide, 2-long log raft held in the slip, six log bundles on the jetty's pile and the bear on the jetty by it. Build the pile in by hand, pull the lever and the river takes the raft. The office's contract board is open from the start; the lever closes it and starts the clock (`Sim.launch`). Every bot builds the raft to 3 × 4 with one routine (`bots/office.ts`), through inputs alone, and launches at about 22 s; the courier takes its contracts on the board by the lever, before pulling it |
  | `drift` | The starter log raft at the top of the river, at rest, the bear at the tiller: the run without the building (the default until M3b; restarts in the smoke test keep it) |
  | `bend`, `narrows` | The starter raft moving with the water into the sample river's first bend, and just above its fast narrows |
  | `barrels` | Corner barrels under a plank deck: rides high, lists about 5.6° with the bear at a side |
  | `lopsided` | Logs left, planks right: lists toward the planks on its own |
  | `planks` | Planks and no floats: the deck rides 2 cm up and goes awash where the bear stands |
  | `big` | A 5 × 6 log raft, 3.8 t: the same oar turns it less than half as fast, and it bumps through the narrows |
  | `flotsam` | Driftwood in the first glide, in place of the river's own: a log bundle 4.5 m beside the raft drifts on with it, riding 17 cm up, and a barrel 50 m on waits by the bank until the raft is within 25 m |
  | `ram` | The starter raft moving with 3.5 m/s water straight at a 1.5 m boulder: it hits at about 4 m/s (36 HP off the bow cell), the current pins it and wears cells off one by one as loose pieces, and what is left washes free (idle: 4 cells lost; the helmsman steers round it) |
  | `laden` | The starter raft with a working load at the top of the river: a parcel and jam jars under a net amidships; letters, a stove, fish and chickens loose. On calm water none of it moves; on 1,000 seeds the helmsman arrives with 5.6 of the 6 whole on average, all six on 81 % of runs |
  | `knock` | The laden raft moving with 3.5 m/s water at the rock river's boulder: the netted jam jars take the jolt (4.6 m/s) and break, the loose cargo slides toward the bow and the chickens go over it; as the pin wears the cells away, the netted packages go with their cell |
  | `soaked` | Letters beside the bear at a plank raft's stern corner: the corner goes 10 cm under, and the letters float off and are ruined after 2 s wet |
  | `rained` | Letters under the net amidships and letters loose by the stern on the starter raft at rest, in the `rain` preset (M5): the loose ones go to pulp over about two and a half minutes, the netted ones stay dry |
  | `drop` | Jam jars dropped on the deck from 1.5 m break (a 6 m/s jolt); jam jars from 0.4 m and a parcel from 1.5 m land whole |
  | `falls` | The starter raft moving with the water toward the falls river's 3 m waterfall: it tips over the lip nose first (about 50°), falls at up to 4.8 m/s, lands in the pool and floats on, whole |
  | `plunge` | The laden raft over the same waterfall: the chickens and the fish go overboard, the letters and the stove slide toward the bow, and the netted packages hold and get wet |
  | `fork` | The starter raft moving with the water square at the fork river's island: it hangs on the island's head for about 4 s, then slides off into the fast left channel and takes five knocks from its boulders (no cell lost); the helmsman takes the slow right channel without a knock |
  | `bridge` | The starter raft moving with the water down the bridge river's straight glide toward a low footbridge 2.1 m over the water on two piers, square on its middle span: it passes under with the bear standing at the tiller; a bear jumping there meets the deck, and one jumping as the deck comes catches its edge and climbs onto the bridge |
  | `low-bridge` | The same bridge 1.5 m over the water, lower than the bear standing on the raft: the deck knocks it off backward as the raft passes under |
  | `strainer` | The starter raft moving with the water toward the strainer river's fallen pine on the outside of a sharp left bend: the bend sets the idle raft out onto the tree, the current pins it on the trunk and it breaks up there (wrecked in about 74 s); the helmsman holds the inside of the bend and passes without a knock |
  | `whirlpool` | The starter raft carried down the whirlpool river's straight glide at the eye of a whirlpool (core 2.7 m, turning at 2.3 m/s): the idle raft is swung round about 200° in 8 s and comes out below it; the helmsman passes clear of the core |
  | `dam` | The starter raft above the dam river's fork, whose slow right channel a beaver dam closes: the water above the island leans toward the open left channel, and the idle raft and the helmsman both go down it |
  | `dam-pond` | The starter raft in the dam river's pond above the dam: it drifts onto the dam and comes to rest against it, and the stuck rule ends the run |
  | `lab` | The top of the lab river, M1's water lab: a glide, a bend, a rock garden, rapids with standing waves, a 3 m waterfall and a wide pool in 530 m. The helmsman gets through without a hit; the idle bot gets stuck in the rock garden |
  | `iron` | The starter raft built of iron-banded logs (M5): 2,079 kg with the bear against 1,613, its deck 9 cm out of the water against 13, and 150 HP a cell |
  | `sail` | A mast with its sail set on the starter raft's bow row, at rest at the top of the lab river in a 7 m/s tailwind, the bear by the mast (M5): the sail takes the raft 155 m in a minute against 151 without it. Use strikes it (the mast lowers along the deck in 1.5 s) and sets it again |
  | `mast-bridge`, `mast-struck` | The `bridge` scenario's raft with a mast on its bow row, set: its head meets the footbridge's deck, the mast breaks there and falls astern (`lost`, `why: 'bridge'`); struck, it lies along the deck and passes under |
  | `anchor` | The starter raft lying at anchor in the lab river's 2.3 m/s glide, the anchor down off the stern row beside the tiller and the bear by it (M5): the raft stays within 2.6 m of where it lies. Use hauls the anchor up and the river takes the raft; Use again drops it |
  | `anchor-rapids` | The starter raft moving with the sample river's 5 m/s narrows, its anchor just dropped: too fast to bite, it drags and only slows the raft (2.7 m/s against 4.8), until the water slows to 3.6 m/s and it holds |
  | `lantern` | Two lanterns on the starter raft, a parcel and letters on the deck, moving with the lab river's glide (M5): at night (`?time=22`) their warm light on the deck, the bear, the packages and the water |
  | `sinking` | The barrel raft with 1.3 t of ballast: sinks within two seconds (outcome `sunk`) |
  | `slipway` | The post office's slipway on the left bank of a calm head pool (34 m wide, 0.7 m/s at the slip; the slipway river): a 2 × 2 log raft held level and still in the slip, the tiller on it, and nine pieces on the jetty's pile (three log bundles, one of them worn to 36 HP, two barrels, a plank deck, a net, a bumper and a lantern). The raft stays put until something calls `launch()` |
  | `slipway-build` | The same, building by script: a piece off the pile every 2 s into a 10-cell raft (the worn log goes in at 36 HP), the net, bumper and lantern on it, then the lever at 21 s; the raft eases out from the jetty as it grows, floats free and the current takes it (about 1 m/s a few seconds on) |
  | `overboard` | The bear in the water 0.7 m off the starter raft's right side: Jump climbs back aboard (Climb_Low, 1.3 s) |
  | `swim-back` | The bear swimming 10 m behind the raft in the lab river's glide, both moving with the water, a parcel and letters aboard: the helmsman swims back, climbs aboard and takes the river without a hit. Swimming off upstream instead, it is beyond 40 m after about 13 s, and the heron brings it back 15 s later and takes a package |
  | `jumps` | The bear in the middle of a 5 × 6 log raft at rest: room to run, jump, pound and dive (a long jump from the middle lands in the river) |
  | `carry` | Letters, a parcel and a stove by the bear on the starter raft, and a log afloat 0.85 m off its right side, all moving with the water: grab, put down, carry the stove (both paws, slow, no jumping), throw (2 m quick, 9 m fully aimed), pick the log out of the water |
  | `spin` | The starter raft spinning at 1.5 rad/s with the bear standing off its middle: it rides the turn without creeping |
  | `yard` | The bear's yard on the still yard river (see `dev/bear.html` above): the quay with its course of fixed blocks, the shelf, open water and the raft lying still, the bear on the quay. It never ends (`endless`: no stuck, no timeout). The playground and the filmstrips run in it, the bear wherever a spot puts it (`start.ashore`) |

  | `dock-throw` | The starter raft moving with the water 30 m above the first dock, 3.5 m off its tip, with a parcel and letters for that dock on the deck and 20 coins: the courier throws both into the basket in about 40 s |
  | `mooring` | The starter raft drifting onto the first dock's tip, 1.8 m off it, the bear by the deck's front corner nearest the post, a parcel for that dock aboard: Use ties up (the raft holds there, and the stuck rule spares it), Use again casts off and the raft drifts on |
  | `landing` | The starter raft moving with the water 20 m above the first landing's trading post with 40 coins and letters for a dock further down: tie up at the post and the landing's counter opens (a boon, the shop, new contracts) |
  | `crate` | (M5 events, GAME-DESIGN §7) Moving with the water down the bridge river's glide, the bear at the raft's right bow: a treasure crate bobs 18 m ahead, just off the raft's right side. Grab takes it as it comes by; it opens, and its 12 coins go to the purse |
  | `otter-lift` | Moving with the water 50 m above the first landing's trading post, near its bank: a stranded otter waits on a rock 12 m ahead and hops aboard as the raft drifts by (about 2 s in). Tie up at the post and it hops ashore and pays 10 coins and a stamp (the courier does, in about 26 s) |
  | `otter-thieves` | Near the top of the run's river with a parcel and letters under a net at the bow and a parcel loose: an otter family watches from the near bank 30 m ahead, and one swims out. With the bear at the tiller it climbs aboard (about 11 s in) and gets away with the loose parcel; the bear coming within 2.5 m scares it off |
  | `toll` | Moving with the water toward the bridge river's footbridge, kept as a toll bridge (a sign and bunting on its rail, a keeper in a booth on the right bank): passing under takes 6 of the 20 coins |
  | `rival` | 80 m above the first landing's trading post, a rival courier on its small raft beside the starter raft: it races to the landing (the idle raft loses; a slow rival loses and the post pays a 5-coin bonus) |
  | `trader` | At rest alongside a trader's raft anchored in the bridge river's glide, the right bow log battered to 40 %: Use ties up and the trader's board opens, with a fresh log for 4 coins, and a log and a net cheaper than a shop's |
  | `heavy-moor` | The starter raft at rest alongside the first dock's tip, the bear on the deck's edge by its mooring post with a stove for that dock at its feet: Use ties up, Grab picks the stove up (both paws, slow), Throw only sets it down; set down facing the dock, the bear heaves it up onto the dock's deck and it is delivered (35 coins) |
  | `perishable` | The starter raft at the top of the river with fish for the second dock and honey for the third: each is worth a fifth less every minute (25 coins at first, 20 a minute on), and spoils at nothing |
  | `chickens` | A crate of chickens for the second dock dropped onto the starter raft's bow from a metre up: it bursts (a 5 m/s jolt) and its four chickens hop about the deck, one going over the side within a few seconds; Grab beside one puts it back in the crate |
  | `express-late` | The starter raft moving with the water 60 m above the first landing's trading post with an express parcel for a dock beyond it: it was due by the end of the first stretch, so it fails `late` as the raft drifts past it |
  | `menagerie` | For looking: a 4 × 4 log raft at the top of the river with every new package on it (a stove and an anvil, fish and honey, express letters and an express parcel, a crate of chickens) and a second crate dropped from a metre that bursts and lets its chickens loose. The gallery's `packages-deck` and `chickens-loose` shots are of it |

  To come with their features: `rapids-entry`, `build-at-landing`, `long-jump-to-dock`. Tests, playtests, sessions
  and dev pages all share them (`?scenario=narrows`).
- **Looking at the encounters:** each scenario above in the water lab, `dev/water.html?scenario=otter-thieves&ticks=500`
  (the gallery's `event-*` shots place a camera on each), or in the game, `rp reset --scenario rival` and
  `rp step 300`. `state().encounters` (the observation's) says where the crates, otters, toll, rival and trader are,
  and `state().events` has `crate`, `otter` (aboard, paid, left), `otters` (coming, stole, scared, gaveUp), `toll`,
  `race`, `raceBonus` and `traded`. `node tools/rivers.ts --seeds 1-300` counts what the generated runs meet.
- **Looking at the run's boards:** `rp goto "?seed=4&paused"` and `rp shot`: the post office's contract board over
  the river (the page shows it to the player only; a bot or a tool driving picks without it). Pressing a row in the
  page (`rp eval` with `document.querySelector('[data-key="contract:0"]').click()`) queues the pick for the next
  tick; on a paused page, `window.__game.internals.game.tick()` steps one tick that sends it (the test API's own
  calls, `step` and the rest, make the run a tool's, and the board closes). The board answers the press once the sim
  has it: a refusal shakes the row and says why over the foot. For a landing's counter, play a run to a trading post
  with the player as driver: `node tmp/…` scripts can write the courier's frames (its picks left out) and the page
  can `window.__game.internals.game.tick(frame)` them; the board opens on tying up. `state().post` has the phase,
  clock, coins, the open board and its offers.
- **Looking at how a raft floats:** `rp reset --scenario barrels`, `rp step 200`, `rp shot --camera deck` (low and
  close from the rear quarter, where the waterline, floats and list show), then `rp act --move 0.3,0 --ticks 100` to
  walk the bear slowly to a side, where it stops at the edge, and shoot again (at a run it would go over).
  `rp eval "window.__game.state().raft"` gives the numbers.
- **Looking at cargo:** `rp reset --scenario knock --bot idle`, `rp camera deck`, `rp step 480`, `rp shot`: the raft
  just after it hits, the loose cargo slid to the bow and the chickens going over. `state().cargo` says where each
  package is and how it fares.
- **Looking at building:** `rp goto "?seed=1&scenario=slipway-build&ghost=log&paused"`, `rp step 1000`,
  `rp shot --camera deck`: the raft grown in the slip, its lantern and bumper, and the green ghost of a log beside
  its bow row. `?ghost=` takes any piece (`log`, `barrel`, `deck`, `net`, `lantern`, `bumper`, `tiller`; red where
  it may not go, such as a second tiller). `rp step 1100` more and `rp camera follow` shows it launched and drifting.
  `rp eval "window.__game.internals.game.next.slipway"` and `.ghost` give the numbers.
- **Driving the build screen** (`src/ui/builder.ts`, GAME-DESIGN §2): the screen sends `InputFrame.build`s, and a
  tool can send the same. `rp goto "?seed=7&paused"`, `rp plan` (the starter raft is i 0–2, j 0–1, the tiller at
  1,1, the jetty on the left), then `rp build --op place --piece log --at 1,-1 --shot` builds a log ahead of the bow,
  `rp build --op place --piece log --at -1,0` is refused (`jetty`), and `rp build --op take --piece log --at 1,-1`
  takes it off again (`unbuild`, `put`). The page's own API is `__game.buildPlan()`, `__game.buildCheck(action)` (the
  verdict without the build) and `__game.step(1, { build: action })`. Those step calls make the run a tool's, so the
  page closes the screen. To look at the screen itself, drive the page as a player instead: on `?seed=7` (no
  `paused`), press the board's Done (`.run-board .run-done`) and the screen opens; drag from a `.build-item` to the
  point `__game.internals.view.deckScreen(x, z)` gives for a slot's `buildCheck(...).slot.x, z` (with touch, the
  finger 52 px below it, where the drag aims from), or tap a built piece and then the chooser's Take off. Reading
  `buildPlan`, `buildCheck`, `state` and `internals` never hands the page to the tool.
- **Looking at the bear:** `rp goto "?seed=1&scenario=overboard&paused"`, `rp camera deck`, `rp act --ticks 10`,
  `rp act --buttons jump --ticks 1`, then `rp act --ticks 30 --shot` (climbing) and `rp act --ticks 40 --shot`
  (aboard). On `jumps`, `rp act --buttons jump --ticks 18 --shot` catches a held jump at its top. On `carry`, a tap
  of `--buttons grab` picks up what is in reach and ahead, and `rp act --buttons throw --aim 0.5 --ticks 15` then
  `rp act --ticks 14 --shot` throws it. `state().bear` says what it is doing, and `state().events` has the sim's
  events for it (`bear`: in the water, climbing out; `heron`).

## 8. Debug API and URL parameters

- **`window.__game`** is in every build, as in Triband-gamejam, so the deployed build can be playtested too. Its
  types are in `src/game/testing.ts`.
  - `state()`: a plain JSON summary (tick, time, seed, scenario, driver, phase, outcome, the raft with its river
    position and how it floats, the bear, the packages, the last 20 events, error counts); `observe()`: what a bot
    sees;
  - `pause()`, `resume()`, `step(n, input?)`, `advance(seconds)`, `speed(x)`, and `hold(input, ticks)` for scripted
    input on game time; a scripted input goes to the sim as it is, and `step(n, input, { point: true })` steers it at
    the tiller as point-to-steer steers the player's stick (`src/game/steer.ts`), whatever Settings say;
  - `reset({ seed, scenario, bot, unlocks })`, `setTime(hours)` (which also stops the sky following the run's
    clock), `setWeather(name | null)`: restarts the river (the same seed, scenario and bot) in one of the presets in
    `src/sim/rules/weather.ts` (`clear`, `overcast`, `rain`, `fog`, `headwind` or `wind`, `tailwind`, `storm`) for
    the whole run, or in the seed's own weather for null, and `reset` keeps it for the runs after.
    `state().weather` is the weather at the raft (sky, rain, storm, wind, fog banks near, the last strike, the
    forecast) and the preset's name;
  - `choose(code)`: a pick on the open board (`CHOICE` in `src/sim/input.ts`: `CONTRACT + i`, `SHOP + i`,
    `BOON + i`, `DONE`) sent with the next tick; `step(n, { choice })` sends one with a scripted input.
    `buildPlan()` and `buildCheck(action)` read what the build screen reads (the raft on its lattice; what would
    come of a `BuildAction`, `{ op: 'place' | 'take', piece, i, j, side }`), and `step(1, { build })` makes a build.
    `state().post` is the run's loop (phase, clock, coins, the open board and its offers, contracts, boons,
    mooring) and `state().summary` the run's summary once it has ended;
  - `camera('follow' | 'wide' | 'top' | 'deck')`; `tune(key, value)` and `look()` for the look numbers in
    `src/render/look.ts` (the rules are tuned in the debug menu, below);
  - `metrics()`: fps, frame-time percentiles, render CPU time, sim milliseconds per tick, draw calls and triangles
    (the last frame's, with any sky bake since the frame before: a `step(n)` across one of the clock's five-minute
    steps re-bakes, so `step(0)` draws again for a steady count), live geometries and textures, tier and GPU; with
    `timing(true)`, the GPU's milliseconds per pass (`gpuMs`: opaque, ao, copy, water, bloom, composite, aa, total)
    and per frame (`gpuFrameMs`) where `EXT_disjoint_timer_query_webgl2` exists (desktop Chrome; most phones lack it);
    `resetMetrics()` starts the percentiles afresh;
  - `hash()`, `record()`, `play(replay or run file)`, `errors()` and `warnings()`, `scenarios()`, `bots()`;
  - `internals`: the live game and view objects, for `rp eval` only; not JSON and not a stable API.
- **Pausing from a tool shows no pause card** (`?paused`, `pause()`): the scene stays in view for screenshots. The
  card is for the player's own pause (Esc, Start, the button).
- **The title never blocks a tool.** It shows only for a player's address: any of `?seed`, `?scenario`, `?bot`,
  `?paused`, `?replay`, `?ghost` or `?speed` skips it, and the first call to `pause`, `resume`, `step`, `advance`,
  `hold`, `reset` or `play` closes the title and Settings and hands the page to the tool. `?title` shows it anyway,
  `?title=0` skips it. Records (and stamps, postcards and the day's best) count only the player's own runs, never a
  tool's or a bot's. A bare address opens on the title over a paused river (the smoke test's `title` page checks it,
  with Play and Today's river on it). `?daily` starts straight away on today's river (the seed made from the local date,
  `src/game/daily.ts`) as the player's own run, with their unlocks; Go again keeps that river.
- **URL parameters:** `?seed`, `?daily` (today's river), `?scenario`, `?bot`, `?quality=phone|medium|high` (over
  the saved setting), `?paused`, `?speed`, `?title`, `?time`
  (hours, e.g. `18.5`), `?touch=1` (touch controls on a desktop), `?debug` (a metrics panel), `?record` (offers the
  run as a file at the end), `?replay=<url>` (a replay or a `tmp/runs` file; on the dev server
  `?replay=/tmp/runs/7-helmsman-drift.json` works), `?ghost=log` (dev: the build ghost of that piece, as from the
  bear standing at the bow row's right edge looking out), `?weather=<preset>` (every run in that weather; a replay
  keeps its own).
- **The debug menu** (`src/ui/debugMenu.ts`, backquote) uses Shred Planet's tuning-registry pattern:
  - sliders for every value in `src/sim/rules` (found by `import.meta.glob`, so a new rules file shows up by itself),
    the look and the bear's animation numbers, with a filter box;
  - a dot on each changed value (click it to put the value back);
  - **Copy changes**, which gives JSON by file an agent writes back into the code; **Reset all**.

  It is how the owner tunes feel by hand at the gates, and hands the result to an agent. The game page builds it the
  first time backquote is pressed (the rules, LOOK and BEAR_LOOK); the bear playground has it too. A run whose sim
  rules differ from the code at any moment is **tuned**: its end card has a "Rules: Tuned" line and its replay keeps
  what was changed (`Replay.tuned`, by rule path, the last value each was given), so a tuned replay is not mistaken
  for the game's; `npm run replay` notes it. A run started on rules still changed is tuned from its first tick; Reset
  all (or every dot) makes the next run plain again. Phones have no backquote key: the menu is a desktop tool.
- **`?debug=render`** adds the GPU's milliseconds per pass to the `?debug` panel (frame times, draw calls,
  triangles, geometries, textures, the hash and how the raft floats), where the timer query exists: the first place
  to look when a frame goes over budget.
- **Sound** wakes on the first touch, click or key, never by itself, so tools run silent unless they press something.
  `?debug` adds a line for it (the context's state, voices, the river's four layer levels, the rain's and the wind's,
  the scene); `__game.internals.app.audio.synthMs` gives what making the sounds cost.
  `localStorage['rapid-post.save']` holds the settings and records; clear it for a first visit.
- **Test servers** run Vite with hot reload and the file watcher off. Another agent saving a file must not reload a
  page mid-run.

## 9. Tests that guard the game

| Kind | What it checks |
|---|---|
| Unit (Node) | Today: the deterministic maths against `Math` (within 2 ulps), the RNG, input quantising and replays, the river field (spacing, flow along the channel, constant discharge, fast narrows), the river generator (`river/generate.test.ts`: every invariant of `river/invariants.ts` over 100 seeds, the same river from the same seed, every segment kind showing up, fast narrows and slow glides, a line steering round a boulder within its slope, and a boulder in a straight test channel parting the flow, idling it in its wake and churning it white), damage (`raft/damage.test.ts`: the knock's HP by speed; breaking up: a lone broken cell, a chunk cut off from the tiller, the biggest part kept when the tiller's own cell breaks; the `ram` scenario: the knock by its closing speed, the pin wearing cells off as loose pieces, the same breakup every time), things afloat (`raft/afloat.test.ts`: driftwood bumping the raft costs no HP; a raft held against driftwood that rock holds strains its bow row; the `flotsam` scenario: the log floats and drifts on, the barrel waits until the raft draws near, the same every time), cargo (`cargo/cargo.test.ts`: resting cargo stays put for a minute of calm water, netted or not; jam jars dropped from 1.5 m break and from 0.4 m do not, nor a parcel; letters on a corner awash are ruined; in a knock the netted packages hold and the jam jars among them break, while the loose ones slide toward the bow, the chickens go over and what stays aboard is held again; the netted packages let go when their cell breaks off; the same every time), the sim (floating, drifting, the tiller: turning each way, a big raft turning slower, rowing and back-rowing, the held oar damping a spin, Use only within reach; walking, sinking, scenarios, restarts, the helmsman finishing), the hull and the water (`physics/water.test.ts`: masses and volumes, the textbook draft, lift equal to weight, barrels above logs above planks, listing toward planks, the bear's list and its push keeping the shared centre of mass), building (`raft/build.test.ts`: where each piece may and may not go and why, the ghost picking the nearest valid slot in front of the bear, the grid growing on every side with cells kept in place, the raft's pose and motion kept, worn pieces keeping their HP, the oar and a bumper making room, fittings' weights, a bumper halving a knock, and what a log bundle, a barrel and a plank deck built at a side do to the deck's height there), the slipway (`structures/slipway.test.ts`: the raft held level and still through 30 s of current and drifting off once launched, a growing raft eased clear of the jetty, the pile, the same build giving the same hash, the scripted build replaying, and the slipway fitting the head pool of 24 seeds' rivers on either bank), what a pick on a run's board came to (`ui/answer.test.ts`, on the real sim: at the post office a click for a contract taken, back for one put back, the fourth refused with the sim's reason, a double press and a pick behind Done; at a landing the coin only for a purchase the snapshot shows, one boon, a taken contract saying nothing; the sim's reasons as lines, and the offer's where it gives none), the save (`game/save.test.ts`: the defaults, a damaged, unversioned or newer save read as far as it can be, a version-1 save brought up to version 2 with no postcards and no daily bests, postcards and the day's bests through storage and export, damaged ones dropped, the day's best kept per day and only the last 7 days, export and import, records that only grow, playing on when the browser keeps nothing, rebinding that moves a key off its old action and swaps gamepad buttons), the day's river (`game/daily.test.ts`: pinned seeds, the same seed all day, neighbouring days different and no two alike over ten years, a seed the title takes, today's and yesterday's river known by their seed), postcards (`sim/post/post.test.ts`: one card a recipient a run in the order of deliveries, none for a damaged package; `ui/postcards.test.ts`: a story for every recipient in their order, 3 to 5 cards of 2 or 3 sentences each, banking that moves a story on a card, stops at its end and passes over unknown names, the sim's rule end to end, a save's count capped at the story's length), the made sounds (`audio/synth.test.ts`: every sound audible, within range, short and quiet at its end, the same from the same seed, a big splash longer and lower than a small one, the noise loops seamless). To come: docks reachable, forks and waterfalls in the generator; carrying, netting and throwing; economy; boons |
| Determinism | The same seed and inputs give the same hashes twice in Node (`npm test`, `npm run sim -- --twice`), and the same in Node as in Chrome (smoke, playtest, `npm run replay -- --browser`) |
| Controller | The numbers in [BEAR §4](BEAR.md#4-the-controller), within tolerance: reaching run speed, stopping, turning, jump heights and airtimes, the long jump's distance, the coyote and buffer windows. A bear standing on a drifting, turning, rocking raft moves less than 1 cm across it in 10 s. A bear jumping straight up from a raft in a steady current lands within 0.1 m of where it took off. Scripted inputs make the long jump from raft to dock and the dive catch. |
| Animation | The `bear.glb` contract, foot sliding per locomotion clip at its speed, soles on the ground at rest |
| Water parity | The water's mesh and field textures, read back from the GPU, agree with the sim at 64 points, a quarter of them on standing waves: surface height within 3 cm, the waves' rise within 5 mm, flow within 0.2 m/s. Flow is not compared where the sim's flow bends within one field texel (the lip of a fall, beside a boulder), which a texture cannot hold. `npm run smoke` runs it on the lab, desktop and phone; the lab's **parity** button and `__lab.parity()` on any river |
| Smoke | Every page on a desktop viewport and an emulated phone (touch, phone tier), and the bare address waiting on the title. Screenshots are asserted on (enough distinct colours and brightness spread, so a black, blank or flat frame fails), not just saved. |
| Restarts | Five runs in a row grow the heap by at most 8 MB after a forced GC (CDP) and leave no geometries, textures or skeletons behind. A roguelike restarts all the time. |
| Performance | The budgets, measured with `npm run perf` and `npm run playtest -- --perf` (§4); draw calls and triangles over budget fail them |
| Replays | Recorded owner runs replay to the same outcomes, and are re-recorded when the rules change on purpose (once the owner has recorded some) |

## 10. Docs written for agents

| Doc | What it holds |
|---|---|
| `CLAUDE.md` (and `AGENTS.md` pointing to it) | Commands, rules, the definition of done |
| `docs/ARCHITECTURE.md` | The contract: layout, frames, sim rules, determinism, where each thing goes |
| `docs/GAME-DESIGN.md` | The design with its numbers. The numbers themselves live in `src/sim/rules`. |
| `docs/LOOK.md` | The art direction, techniques, tiers and budgets |
| `docs/PLAYTESTING.md` | How to playtest as an agent, and what to look for in pictures: clipping, seams at chunk edges, popping foam, missing shadows, wrong scale, overlapping HUD |
| `docs/ASSETS.md` | Every asset, its origin and its licence |
| `docs/BEAR.md` | The moveset with its states and numbers, Featherless's reference values beside them, the clip list with each clip's origin, and how the bear is built |
| `docs/DECISIONS.md` | The owner's decisions, dated, and why the big technical choices went the way they did |
| `docs/ROADMAP.md` | The milestones, their status and what done means for each; the risks |
| `docs/SOURCES.md` | What we take from Triband-gamejam and Featherless, and what they taught |

**Definition of done** (in `CLAUDE.md`):

- `npm run check` passes;
- for a visual change, the agent has looked at `npm run shots -- --compare` and shows before and after;
- for a gameplay change, it has run `npm run balance -- --quick`;
- it says plainly what it could not verify.

## 11. CI and deploy

- **GitHub Actions** (`.github/workflows/ci.yml`) runs `npm run check -- --software` on every push and pull request:
  the smoke test runs on SwiftShader, desktop and phone. The smoke screenshots and the batch results are kept for a
  week as the run's `check-output` artifact.
- **On `main` the build that passed is deployed** to GitHub Pages, so every push to `main` is playable on a desktop
  and a phone, and nothing that fails the checks is published. The repository's Pages source must be
  "GitHub Actions" (Settings > Pages).
- **The deployed build installs and plays offline.** Every path in the build is relative (`base: './'`), so the
  manifest, the icons and `sw.js` work under the repository's path on Pages. The page itself is fetched network
  first and its files are named by content, so online a playtest of the deployed build always gets the latest
  deploy; the new service worker then replaces the old cache. To test offline: load the page once, then turn the network off in
  the browser's tools and reload.
- **GPU-bound checks** (playtests on the GPU, shots, performance budgets) run on the dev machine (RTX 3080).
