# Rapid Post

*Working title.* A roguelike web game: a bear runs the post on a wild river. Every morning it lashes a raft
together, ties the packages down and pushes off. Downstream wait the docks it delivers to, and between them the
boulders, rapids and waterfalls that want everything in the water. The bear can only be in one place at a time:
while it steers, nobody minds the cargo. Every run is a new river, and what the bear earns carries over.

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)

![The bear at the tiller, steering its raft down a rapid between boulders, with pines on the banks in the afternoon sun](docs/screenshot.jpg)

**[Play it in the browser](../../deployments/github-pages)** (the newest deployment's link): on a desktop with a
keyboard or a gamepad, or on a phone by touch. It installs to a phone's home screen and plays offline.

Built with TypeScript, three.js (WebGL2), Rapier and Vite, by agents. Inspired by Protoquatch, Triband's raft game.

## A run

- **The post office.** Build the raft from the pile: carry each piece into place, or drag pieces onto the raft on
  the build screen. Take 3 of the 5 contracts on the board, pull the lever, and the clock starts at 07:00.
- **Five stretches of river**, about 2 km in all, made from the run's seed: rapids, boulders, bends, fallen trees,
  low bridges, whirlpools, beaver dams, forks and waterfalls. Deliver to the docks on the way, by hand or with a
  throw into the basket, and pull driftwood aboard.
- **Landings** between the stretches: moor, shop, pick one of three boons, take new contracts and rebuild.
- **The harbour** at the river's mouth: the last deliveries and the run's summary, before the light goes at about
  20:00.

On the way: six biomes, weather (wind, rain, squalls, fog and storms), dusk and the raft's lanterns, chance
meetings (an otter, a rival courier, a toll bridge, treasure crates, a trader's raft), packages that are heavy,
perishable, alive or express, and postcards from the people the bear delivers to. Coins buy pieces at the
landings. Every run, even a failed one, pays stamps, which buy unlocks in the stamp book for the runs after.
Today's river is one river a day, the same for everyone.

## Controls

| | Keyboard | Gamepad | Touch |
|---|---|---|---|
| Move | WASD or arrows | left stick | the stick: touch anywhere on the left half |
| Jump (hold to jump higher) | Space | A | Jump |
| Crouch (in the air: ground pound) | Shift | LT | Crouch |
| Grab, place or drop (in the air: dive) | E | X | Grab |
| Throw (hold to aim) | F | RT | Throw |
| Use: the tiller, the lever, a dock post, the anchor, the sail | Q | B | Use |
| The build screen, at the post office | B | View | Build |
| Pause | Esc | Start | the pause button |

At the tiller the stick points where the raft should go: the bear turns it that way and rows there. Settings >
Controls switches the tiller to classic (left and right turn the raft, up rows, down back-rows) and rebinds every
action. [GAME-DESIGN §8](docs/GAME-DESIGN.md#8-controls) has the moves that combine buttons.

## Where it stands

A prototype. All eight milestones of the [roadmap](docs/ROADMAP.md) are built: the foundation, the water, the
bear, the river and raft simulation, the raft on the river, the first playable loop, the roguelike variety and the
polish. The owner's checks of the water, the bear, the first playable loop and the polish are still to come, with a
real phone, a real gamepad and the sound by ear.

## Running it

```bash
npm install          # Node 24 or newer
npm run dev          # the game at http://localhost:5173
```

The address takes options: `?seed=7` plays river 7, `?daily` today's river, `?quality=phone`, `medium` or `high`
forces a quality tier (by default the device picks it), and `?touch=1` shows the touch controls on a desktop.
`/dev/` lists the dev pages: river maps, the bear's playground, the water lab, every HUD state and the music.

```bash
npm run check        # what CI runs: typecheck, the sim's rules, tests, a quick balance run, the build, a smoke test
npm run sim -- --seed 7 --bot helmsman       # one run without a browser
npm run balance      # bots over 1,000 generated rivers
npm run playtest -- --seed 7 --bot helmsman  # a run in the browser: screenshots and a report in tmp/playtests/
```

## How it is made

- `src/sim/` is the game itself: a deterministic simulation at 50 ticks a second in plain TypeScript, with its own
  maths and Rapier's deterministic build for the physics. Input reaches it only as frames, so a run replays exactly
  and bots can play a thousand rivers without a browser.
- `src/render/` draws it with three.js and never writes to it: the water, the sky and weather, the ground and trees,
  the raft and the bear. `src/ui/`, `src/audio/` and `src/game/` are the interface, the sound and the page.
- Everything seen and heard is made in code (the textures, the water, the trees, every sound and the music) except
  the bear: Triband's bear model with animations from Featherless, retargeted ([ASSETS](docs/ASSETS.md)).
- Only agents work on it. They start from [CLAUDE.md](CLAUDE.md). Every push to main that passes the check is
  deployed.

## Docs

| Doc | What it holds |
|---|---|
| [GAME-DESIGN](docs/GAME-DESIGN.md) | What the game is and why |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | The layout, the sim's rules, frames, physics and the browser loop |
| [LOOK](docs/LOOK.md) | How it looks, and each quality tier's budget |
| [BEAR](docs/BEAR.md) | The bear's moves, animations and numbers |
| [ROADMAP](docs/ROADMAP.md) | The milestones and where each stands |
| [PLAYTESTING](docs/PLAYTESTING.md) | How agents play and check the game |
| [DECISIONS](docs/DECISIONS.md) | The owner's decisions, dated |
| [SOURCES](docs/SOURCES.md) | What comes from Triband's other projects |
| [ASSETS](docs/ASSETS.md) | Every asset, its origin and its licence |
