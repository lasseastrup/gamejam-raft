# Decisions

The owner's decisions and the reasons for the big technical choices, dated. A change of decision goes here first,
then into the doc it affects.

## How this project was planned (2026-12-11 to 12)

Two plans were written on 2026-12-11 for the same brief, independently:

- **Plan 1** knew Protoquatch, Triband's Unity raft game, and used it as a starting point.
- **Plan 2** knew only the brief, Triband-gamejam and Featherless.

On 2026-12-12 the owner asked for the best of both, approved the result, and work started. Both plans are kept, marked
superseded, in [archive/](archive/). Where they disagreed, the choice and the reason are below.

## The brief (2026-12-11)

- A web prototype of a simple game: the player builds rafts and delivers packages down a river. It proves the vision
  on the web.
- three.js or a better-suited engine, in the best language for the job.
- The bear from Triband-gamejam. Featherless's animations on it.
- Roguelike elements, so a failed run still makes you want another, and randomness, so every run differs.
- It must look great, not like a prototype. The water comes first.
- An agent can playtest it alone. Only agents will develop it, so the environment must make agentic work easy.
- Protoquatch is inspiration only: no technical decision comes from it.

## The owner's answers

| Question | Decision | Asked in |
|---|---|---|
| Platforms | **Desktop and phones from day one.** Keyboard, gamepad and touch; a phone quality tier. | Plan 1 |
| Look | **Realistic-leaning water and light, with the stylized bear on top.** | Plan 1 |
| Public repo | **Same rules as Triband-gamejam.** Triband code and assets may go in, listed with their source. Raw Featherless FBX files never do; only the baked `bear.glb`. | Plans 1 and 2 |
| Steering | **The bear works the tiller.** Leaving it lets the raft drift. | Plan 2 |
| Building | **By hand.** The bear carries pieces into snap slots, at landings and mid-river with driftwood. | Plan 2 |
| Assets | **Procedural plus CC0** (Poly Haven, ambientCG, Kenney, Quaternius, CC0 sounds), each listed in [ASSETS.md](ASSETS.md). | Plan 2 |
| Co-op | **Solo now, co-op-ready.** Nothing assumes one bear. | Plan 2 |
| Moveset | **Playful, a bit 3D-Mario**, not Featherless's action set: a held jump, long jump, ground pound, dive, edge grab, swimming. | Plan 2 |
| Controller | **Our own.** Neither Featherless's C# nor its JavaScript port. Featherless's running feel becomes test targets. | Plan 2 |
| Missing animations | **Featherless's extra clips where their origin allows publishing; procedural or scripted for the rest.** None of the extras is cleared yet ([BEAR §2](BEAR.md#2-the-animations)). | Plan 2 |
| Buoyancy (2026-12-12) | **Physical.** Floats give lift by the water they displace, and pieces without floats give none (a plank deck above the waterline only weighs); it shows in how the raft rides. The bear moves the raft as it would a real one when it walks on it: its weight lists the raft where it stands, and its steps push the deck back. Pieces therefore carry real sizes and masses instead of a lift stat ([GAME-DESIGN §4](GAME-DESIGN.md#4-the-raft-health-cargo-bay-and-speed-in-one-grid)). | After M0 |

## Where the plans disagreed, and the merge (2026-12-12)

| Topic | Plan 1 | Plan 2 | Merged | Why |
|---|---|---|---|---|
| Platforms | Phones from day one | Desktop GPU only | **Phones from day one** | The owner chose phones against the recommendation; plan 2's answer took the default. |
| Look | Realistic water and banks | Stylized shapes, physically lit | **Realistic-leaning water and light; chunky shapes** | Both light the water physically. Chunky shapes keep the bear at home in the world. |
| Renderer | WebGL2, GLSL | WebGPU, TSL, WebGL2 fallback | **WebGL2, GLSL** | Phones from day one; three's most mature path; GLSL is what agents write best; Triband-gamejam's patterns apply. Headless Chrome on the dev machine has hardware WebGPU too, so a move later stays open and touches only `src/render/`. |
| Physics | Own 2.5D simulation | Rapier, deterministic build | **Rapier** | The merged game is physical: cargo slides, flies and floats, the raft breaks apart, the bear jumps between bodies. |
| Bear on the raft | Rides in the deck's frame | Rides in the frame of what it stands on | **Same idea in both** | It turns with a spinning raft instead of sliding across it. |
| Steering | Rudder, engines and fuel | Sweep oar: steer, row, back-row | **Sweep oar** | A drifting raft has no water past a rudder; an oar works anyway, and back-rowing is how you stop at a dock. |
| Delivering | Docks lift the raft out | Throw while drifting past, or moor | **Throw or moor** | More for the bear to do away from the tiller. |
| Building | At docks only, 2 m grid | By hand anywhere, 1 m grid | **By hand anywhere, 1 m grid, with plan 1's auto-facing ghost** | |
| Failing | Raft sinks or bear drowns | Raft sinks; a heron rescues the bear for a fee | **The heron** | Swimming stays fun, and a roguelike run ends on the raft. |
| Time | Time of day per run | Daylight clock, dawn to dusk | **Daylight clock** | Time pressure, and the light moving over a run is one of the best looks. |
| Camera | Never turns; river within 60° of one direction | Follows the river's bends | **Follows the bends slowly, downstream always up the screen** | Free river shapes; the stick never swims. |
| Agent tooling | Phone smoke tests, Pages from M0, replays | Sessions, scenarios, look gallery, leak and parity tests | **All of it** | |
| Milestones | Sequential | M1, M2, M3a in parallel, owner gates | **Plan 2's, with Pages and phone checks from M0** | |
| Kept from plan 1 only | Fishing, fish bears, the trader bear | | **M5 options** | |

## Further technical decisions (2026-12-12)

- **TypeScript runs directly in Node** (type stripping, Node 24), so tools need no build step. Imports name `.ts`
  files; `erasableSyntaxOnly` keeps the code strippable.
- **The simulation computes transcendental functions itself** (`src/sim/core/dmath.ts`): engines may differ in the
  last bit of `Math.sin`, and a replay must give the same result on a phone's Safari as on a desktop's Chrome.
- **`window.__game`** is the test API's name, as in Triband-gamejam.

## Interface, sound and installing (2026-12-12, M4 and M6)

- **Every sound is made in code** for the first pass: no recordings to find, license or download, and the whole
  bank costs about 90 ms of synthesis on a desktop (320 ms on a CPU slowed four times), spread over frames after
  the first input. A CC0 recording can
  replace any sound later by its name.
- **Web Audio directly, not three's `AudioListener`.** The river is not one point in space, and the sounds that
  matter sit near the raft, so stereo panning by the camera's right does the job. A plain `AudioContext` made on
  the first input suits phones, which keep sound locked until then.
- **No web fonts.** The system's rounded face where there is one: nothing to download before the title shows, and
  no font file to clear for publishing.
- **The title shows only for a player.** Any address that drives the page (`?seed`, `?scenario`, `?bot`,
  `?paused`, `?replay`, `?ghost`, `?speed`) skips it, and a call to the test API (`pause`, `step`, `reset`...)
  takes the page over from the title and menus, so every tool works as before. `?title` forces it, `?title=0`
  skips it.
- **Only the player's runs count** for records and the end card's Best: a bot's, a replay's or a tool's do not.
- **Quality changes apply on reload.** Building the view again in place would mean disposing and rebuilding every
  pass and shader; a reload is simple and sure. Settings offers the button.
- **Offline play by a service worker written at build time** (in `vite.config.ts`, no plugin dependency): it caches
  the game page's own bundle graph and `public/`, serves files cache first and the page network first, and takes a
  new version as soon as a build changes any file. Dev pages are left out, and it registers only in a build.
- **Settings keep in one versioned save** (`src/game/save.ts`) with records, stamps and unlocks, so one migration
  path covers everything a player keeps.
- **Unlocks are bought in a stamp book**, off the title and off the postcard, not on the run's summary. The postcard
  has to fit a phone's screen with the run's result first, and stamps saved over several runs want somewhere to be
  spent that does not wait for a run to end. The postcard shows what the run earned and the next unlock, with a
  button to the book.
- **Start pauses over a run's board.** A board is a menu over the running clock (a landing's counter runs it), so
  Start and Esc pause there as they do on the river, and Resume comes back to the board; B is Done. A finger gets a
  pause button in the board's head, since the HUD's is under the board.
- **The coin rings when money moves**: on a delivery (brighter for the basket), on a purchase once the next snapshot
  shows it made, and on the postcard as its stamps land, 560 ms after it shows, rather than at the end itself, where
  it played over the end's tune. A purchase the sim refuses gets the back sound instead, with its reason on the board.
  A board's rows all sound this way, once the sim has answered, a tick after the press.

## The run's loop (2026-12-12, M4)

- **Packages go on the deck when a contract is taken**, in a net with room if there is one, else on a free spot
  (`post/contracts.ts deckSpot`). The design has the bear carry them from the post office's jetty; that waits for the
  game agent's post office, and the deck is what the rest of the loop needs.
- **Launching ends the post office.** The slipway's lever (`Sim.launch`) launches; where there is no slipway, the
  raft leaving the office pool does. The office board closes then, and the clock starts at 07:00.
- **Picks are inputs.** A board pick is `InputFrame.choice` (`CHOICE` codes), so replays repeat them and bots and
  people pick the same way; while a board is open the page holds the bear still, and the sim runs on (the clock runs
  at a landing, as designed).
- **Delivery rules.** Only a package coming to rest inside the basket's cylinder counts as a basket throw (×1.5);
  resting on the dock's deck is ×1; a package left on a dock it is not for just lies there. A contract fails as
  `missed` once its dock is 15 m behind the raft. A throw within 20° and half its range of a basket bends into it.
- **Mooring.** The line reaches 3 m from the post (a throw of a rope, not an arm's reach); a spring holds the raft at
  the pose it tied up in, and the stuck rule spares it. Tying up at the harbour with nothing owed there ends the run
  as `finished`; the run also finishes 8 m past the harbour pier's end, so the last deliveries can be made there.
- **What the shop sells is built at once** where it does most good (a float where the raft is weakest, a net by the
  packages), so buying needs no building yet. Tailwind is not offered until sails exist. Lucky Current adds driftwood
  only.
- **Unlocks are run options.** The sim takes `SimOptions.unlocks` and records them in the replay; the page keeps
  stamps and unlocks in the save. A page an address or a tool drives starts without unlocks, so its runs are the
  same everywhere.
- **A run lasts at most 25 minutes of game time** (`RUN.maxSeconds` 1500, was 900): arriving after dark still
  counts, so the limit is only there to end a run nobody is playing.
- **The courier is above its band.** Over 200 rivers it reaches the harbour on 83 %, against the 30–60 % target:
  the loop by design adds little danger (late arrivals count; a package lost costs coins, not the raft), so the
  courier's odds follow the helmsman's (93 %). Making the river harder (M5's dangers, five stretches in a full run)
  or night harder to read is the way down; the loop was not made artificially harsh to meet the number.
- **The last two stretches are the test** (2026-12-13, M5). With all of M5's dangers in, the courier still reached
  the harbour on 82 %. The way down chosen is the river's: the last two stretches are longer, bend more and run their
  bends fast, so fallen trees on the outside bank are what ends most runs that fail late (GAME-DESIGN §5). The first
  three are left alone, so the idle bot still founders early and the helmsman's lines hold; the helmsman reaches the
  harbour less often (66 % of 300 rivers), which no target sets. Over those 300 the courier reaches it on 57 %. Thinning the late water's boulders or its falls to
  make room was rejected: those stretches should be the run's wildest, not its emptiest.

## Assumptions (say if any is wrong)

- **Title.** "Rapid Post" is a working title.
- **Workflow.** Small, verified changes on `main`, as in Triband-gamejam. Parallel milestones work on branches merged
  after `npm run check`. Pushes and the Pages deploy happen when the owner says so.
- **The dev machine.** Windows 11, RTX 3080, Node 24, Chrome and Edge, Blender 5.1 at its default path.
  `npm run art:bear` reads Featherless from `FEATHERLESS_DIR` (default `C:\Code\Triband\flamingo-featherless`) and
  never writes there.
- **Featherless is a reference, not a dependency.** Its clips and feel numbers come from commit `0183d73628`
  (2026-12-10); later changes there are not followed automatically.
- **Clips we may not publish stay out** until the owner clears them.
- **The helmet stays** as a rafting helmet. Recipients go without.
- **Audio** gets one pass in M4 and polish in M6.
