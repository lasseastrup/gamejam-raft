# Sources

What this game takes from Triband's other projects, and what they taught. Nothing here is a dependency: code that
comes over is copied in and listed, and assets are rebuilt by our own scripts.

## Protoquatch

Triband's Unity raft game (2025), where the Sasquatch builds a raft on a grid and delivers crates down a hand-made
river. It was the first plan's inspiration and nothing more: no code and no technical choice comes from it. What
survived the merge is design: building by carrying with a ghost that picks the facing, the tension of leaving the
helm, damage spreading through a raft, and fishing as an option for later ([DECISIONS.md](DECISIONS.md)).

## Triband-gamejam and Featherless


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
    GLB. We reuse that machinery for the on-foot clips.
- **The tooling patterns** that worked for this team's agents, which we adopt:
  - a `window.__game` test API in every build, with a JSON `state()`, scripted input and `advance(seconds)` on a
    fixed clock;
  - smoke tests through playwright-core and the installed Chrome (ANGLE GPU flags, SwiftShader as fallback). They
    treat console errors as failures and assert on pixel statistics, draw calls, fps and CDP heap after GC;
  - a bot that plays whole rounds, judged rule by rule against the design;
  - a tuning registry with sliders and "Copy changes" (JSON to paste back into the code);
  - every gameplay number in `src/shared/rules/`, and a second typecheck pass with no DOM types that keeps that
    folder pure;
  - `docs/ARCHITECTURE.md` as the contract.
- **What we change from it:**
  - Shred Planet renders with `WebGLRenderer`, custom GLSL and toon materials. Its ocean is a single-pass shader
    with no refraction, reflection pass or displacement. The raft game keeps the renderer but its water needs far
    more ([LOOK §2](LOOK.md#2-water-comes-first)).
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

  The owner wants something more playful ([DECISIONS](DECISIONS.md)), so these stay behind.
- **Animations.** `Sasquatch_Animations.fbx` holds 64 clips at 30 fps on `Sasquatch_Rig.fbx`, the skeleton the bear
  was re-rigged to. All play in place except the two climbs, which move the body. A Humanoid animator
  (`PlayerController.controller`, root motion off) plays about 30 of them.
  - The rest are worth having: hangs and climbs, wading, crawling, balancing, celebrations, waves and reactions to
    spray.
  - Turns, skids, walk stops and edge teeters are **Camper** clips, made on a different skeleton. They reach the
    Sasquatch only through Unity's humanoid retargeting.
  - Extra clips sit elsewhere: a temp `Throw.fbx` and Mixamo exports (paddling, pick-up, get-up) at 4× scale. Not
    all of them may be published ([BEAR §2](BEAR.md#2-the-animations)).
  - There are no swim clips.
- **A web port already exists.** The packed web prototypes in `Assets/StreamingAssets/WebPrototypes/` include a near
  line-by-line JavaScript port of this controller and animator. It is minified; its source lives in other Triband
  repos. The owner chose to make our own instead.
- **Swimming.** Featherless itself has none, but its `lagoon` web prototype swims, and its numbers informed ours:
  2.1 m/s, acceleration 2.4/s, climbing out within 1 m of an edge.
