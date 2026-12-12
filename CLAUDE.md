# CLAUDE.md

Guidance for Claude Code (and any agent) working in this repository. Only agents develop this game.

**Rapid Post** (working title): a roguelike web game where a bear builds a raft and delivers packages down a wild
river. TypeScript, three.js (WebGL2), Rapier, Vite. Desktop and phones.

## Read first

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the layout, the sim rules, frames, physics, the browser loop. It is
  the contract: follow it, or change it in the same commit.
- [docs/PLAYTESTING.md](docs/PLAYTESTING.md): how to play and check the game as an agent.
- [docs/ROADMAP.md](docs/ROADMAP.md): the milestones, what is being built now, and what done means.
- As the work needs them: [GAME-DESIGN](docs/GAME-DESIGN.md), [BEAR](docs/BEAR.md), [LOOK](docs/LOOK.md),
  [DECISIONS](docs/DECISIONS.md) (the owner's choices; read before changing a big one), [SOURCES](docs/SOURCES.md),
  [ASSETS](docs/ASSETS.md). `docs/archive/` holds superseded plans: history, not instructions.

## Commands

```bash
npm install
npm run dev          # the game at http://localhost:5173 (?seed=, ?quality=, ?touch=1, ...)
npm run check        # typecheck, checks, tests, a quick balance run, build, smoke: run before calling work done
npm run sim -- --seed 7 --bot helmsman      # one headless run (--seeds 1-200 for a batch)
npm run balance      # bots over 1,000 generated rivers and the river invariants (--quick: what check runs)
npm run playtest -- --seed 7 --bot helmsman # a browser run: screenshots, contact sheet, report in tmp/playtests/
npm run session      # then: npm run rp -- state | act --move 0,1 --ticks 50 --shot | shot | reset --seed 3
npm run smoke        # every page in Chrome, desktop and emulated phone; screenshots in tmp/smoke/
```

## Rules

- `src/sim/` is pure and deterministic: no three.js, no DOM, no `Math.random`, `Date` or `performance.now`, and no
  `Math.sin`/`cos`/`atan2`/`exp`/`pow` and kin (use `src/sim/core/dmath.ts`). `npm run checks` enforces it.
- Every gameplay number lives in `src/sim/rules/`.
- The renderer and the page read the sim; they never write to it. Input reaches the sim only as `InputFrame`s.
- Imports name the `.ts` file (`import { x } from './x.ts'`), so Node runs the tools directly. No enums, namespaces
  or parameter properties (`erasableSyntaxOnly`).
- New TypeScript: two spaces, single quotes, semicolons, strict. Comments say why.
- The repository is public. A new asset gets a line in `docs/ASSETS.md` in the same change, and only what we may
  publish goes in. Featherless's FBX files never enter the repo; clips not cleared in `docs/BEAR.md` stay out.
- `C:\Code\Triband\flamingo-featherless` is read-only: look things up there, never write to it.
- Tests advance game ticks, never wall-clock time, and assert loose or relative bounds.
- Generated output goes in `tmp/` (ignored). Approved pictures go in `shots/approved/`.

## Definition of done

- `npm run check` passes.
- A visual change: look at the pictures (`npm run shots -- --compare` from M1; before that the smoke screenshots,
  `npm run playtest`'s contact sheet and `rp shot`) and show before and after.
- A gameplay change: run a headless batch (`npm run balance -- --quick` from M3a).
- Update the docs the change touches, and the status in `docs/ROADMAP.md`.
- Say plainly what you could not verify.
