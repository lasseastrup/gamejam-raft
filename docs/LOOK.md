# The look

How the game should look and how we get there: the water first. The shot list and approved pictures live in
`shots/` ([PLAYTESTING §6](PLAYTESTING.md#6-the-look-gallery)); this document holds the direction, the techniques,
the tiers and the budgets.

## 1. Direction

**Realistic-leaning water and light, chunky shapes: a river you could reach into, with a cartoon bear on it.**

- **Water and light** are physically based: HDR, a real sun and sky, refraction, absorption, foam where the flow
  says so. This is the owner's choice ([DECISIONS.md](DECISIONS.md)), and what reads as "not a prototype".
- **Shapes.** Clean, chunky and a little exaggerated (round boulders, fat logs, tall stylized pines), matching the
  bear's smooth, vertex-coloured forms. Materials are physically based (CC0 PBR sets, lightly tinted), so the shapes
  are stylized but the surfaces are not.
- **One light for everything.** The bear and props sit under the same sun, sky and fog as the water, which is what
  holds a realistic river and a cartoon bear together.
- **Colour.** Each biome has a palette and a grading LUT. Over a run the light moves from cool dawn to golden
  afternoon to a blue dusk.
- **Avoid:** noisy photo textures, outlines, flat unlit colour.
- **Mood references (for the feel, never to copy):** the soft light of *Tiny Glade*, the lively water of *Sea of
  Thieves*, the warmth of *A Short Hike*.

## 2. Water comes first

**One source of truth.** The river field in `src/sim/river/` gives the flow, depth, surface height and turbulence at
every point. The sim samples it for buoyancy and drag. The renderer bakes the same field into textures per chunk and
evaluates the same wave function in GLSL. A test compares the two at sample points, so **what you see moving is what
moves the raft.**

| Feature | Technique | Tiers |
|---|---|---|
| Flow you can read | Two-phase flow-mapped normal maps at two scales. The flow map is baked from the river field. | all |
| Depth colour | Beer–Lambert absorption over the water's thickness along the view ray (scene depth minus surface depth), with absorption and scatter colours per biome: teal glacier melt, green forest river, brown marsh. | all |
| Refraction | A copy of the scene and its depth taken after the opaque pass, sampled behind the water, offset by the normal and guarded by depth so nothing above the water bleeds in. The riverbed shows through the shallows. | all; half resolution on phones |
| Reflection | The sky environment (PMREM of the procedural sky, re-baked as the day moves) plus screen-space reflections of banks, trees, raft and bear, with Schlick Fresnel for water's index of 1.33. | SSR on medium (half resolution) and high |
| Sun glitter | GGX specular on the detail normals, picked up by bloom | all |
| Foam | Where the river says so: shores and rocks (from thickness), rapids and falls (baked turbulence), wakes (from the ripple sim). The foam texture is advected with the flow, and its edges are eroded by noise. | all |
| Wakes and splashes | A GPU height-field wave sim, 512² over 64 m, that follows the raft and is advected downstream. The raft's edges, oar strokes, the bear and packages hitting the water feed it. | 512² high, 256² medium, 128² phone |
| Rapids | Standing waves displaced in the vertex shader from the sim's own function, with choppy normals, translucent crests and spray | all |
| Waterfalls | A curtain mesh along the fall's parabola with a streaking flow texture, foam at the lip, foam and boil in the plunge pool, mist and droplets | all |
| Caustics | Animated caustics on the riverbed, rocks and sunken logs, fading with depth and masked by foam and shadow | animated on medium and high, one cheap layer on phones |
| Wet line | Anything that dips gets a darker, glossier band at the waterline. Splashed decks darken, then dry. | medium and high |
| Shore blend | A soft fade where the water thins out on the banks, with no hard intersection lines | all |

**Starting points.** three.js r187's WebGL examples and Triband-gamejam already hold building blocks:

- `examples/jsm/objects/Water2.js`: a flow-mapped water with reflection and refraction;
- `webgl_gpgpu_water` (`GPUComputationRenderer`): height-field ripples in ping-pong render targets;
- `examples/jsm/objects/Sky.js`, `examples/jsm/csm/CSM.js`;
- `GTAOPass`, `SSRPass`, `UnrealBloomPass`, `SMAAPass`, `OutputPass` in `examples/jsm/postprocessing/`;
- Triband-gamejam's ocean material, post chain and quality tiers (`src/render/`).

We write our own river material as a GLSL `ShaderMaterial` with its own lighting (GGX sun, PMREM environment,
Fresnel), borrowing from those. It reads the scene copy for refraction and depth colour, and shares three's fog and
shadow chunks so it sits in the same light as everything else.

**What M0 built** (`src/render/water.ts`, 2026-12-12), a first pass that M1 grows into the table above:

- the water is a ribbon of chunked meshes following the river, 20 columns across, with the field's flow, depth and
  turbulence per vertex;
- flow you can read: two-phase flow-mapped normals at two scales (7 m and 2.1 m), from one tileable normal texture
  made at load (`render/noise.ts`: 44 sine waves on whole wavenumbers, so it tiles);
- reflection of the baked sky cube with Schlick Fresnel (F0 0.02), and GGX sun glitter;
- depth colour without refraction: the bed's vertex colours are absorbed by depth on the CPU, the water adds light
  scattered in its body (`waterR/G/B`, `waterBody`), and writes premultiplied alpha so the bed shows through the
  shallows. The scene copy for true refraction comes in M1;
- foam from turbulence in the narrows and a ragged band at the shore, fading out where the water thins;
- the river's mesh is wound so its faces point up; a reversed winding culls the whole river without an error (the
  first M0 bug), so look at a picture after touching the mesh code.

**What the field gives the renderer for the falls and the rapids** (M3a, 2026-12-12):

- `RiverField.falls`: each waterfall's lip (where, which way the river runs, its half width), the surface just above
  it and the pool's below, and the water's speed over the lip, so the curtain arcs out speed × √(2 × drop / g)
  before it meets the pool. The field's surface is the pool's everywhere past the lip: the curtain is the
  renderer's to draw. The tongue over the brink runs glassy (turbulence at most 0.15), the foot boils white.
- Standing waves: `RiverSample.waveAmp` and `wavePhase` give each place its waves' height and phase; both vary as
  smoothly as the flow, so they bake per vertex. The shader evaluates `standingWave` (`src/sim/river/waves.ts`):
  amp × (1 − u²)² × sin(phase + 1.2 u²), with u = d / halfWidth. The phase grows by g / v² rad a metre (at most
  1.09 rad/m), so a 1 km river stays within a float's precision. The parity test compares the shader's value with
  the sim's `surfaceY` minus the mean surface (`centre(s).y`).
- The lab river (`labRiver()`, scenario `lab`) has a glide, a bend, a rock garden, rapids with waves up to
  0.4 m, a 3 m waterfall and a wide pool in 530 m.
- Forks: `RiverField.forks` says where each fork parts and rejoins, where its island starts and ends, and which
  channel runs fast; `island(s)` gives the island's spine and half width at any s (a lens, widest midway). On the
  island the field reports dry land: `inChannel` false and `groundY` rising from its edges like a bank. There
  `halfWidth(s)` spans both channels and the island, so a bed drawn from bank to bank covers the island too.
  Today's terrain draws it as a sandy lens, because `groundColor` reads |d| − halfWidth, which is negative on the
  island; grass, trees and a proper shore round it are the river look's to add. The fork river (`forkRiver()`,
  scenario `fork`) has a 12 m island 150 m long.

## 3. Light, sky and air

- **Sky.** A procedural sky (`Sky.js`, with a cloud layer of our own), a sun and a moon. The PMREM environment is
  re-baked from it as the day moves, a few times a minute, never every frame.
- **Tone mapping.** An HDR pipeline (half-float targets) with AgX or Neutral tone mapping, chosen in M1 by comparing
  the gallery, and an exposure curve over the day.
- **Shadows.** Cascaded shadow maps on desktop (`CSM.js`, 2–3 cascades) keep the raft's and bear's shadows crisp on
  the water and the banks; phones get one map that follows the raft. A soft contact shadow sits under the raft.
- **Post** (`EffectComposer`). The scene into an HDR target with depth and normals, then by tier: GTAO, SSR, bloom,
  height fog and aerial perspective, a grading LUT, tone mapping in the output pass, and SMAA or FXAA.
- **Air.** Height fog in the valleys, distance haze tinted by the sky, and light shafts in the misty canyon.

**What M0 built** (2026-12-12), and the numbers it settled. All of them are in `src/render/look.ts`, tunable live
with `window.__game.tune(key, value)` or `npm run rp -- tune <key> <value>`:

- **Units.** Sky.js draws the horizon at a radiance of about 6 and the zenith at about 2 (blue), so every other
  light is in the same units: the sun's light at full height is 32, and AgX tone mapping with an exposure of 0.12
  brings a mid-morning scene to the right brightness. Lights picked by eye instead (an ambient of 1, a sun of 3)
  washed the picture out, because the sky-lit environment outshone the sun four to one.
- **The sky's model on the CPU** (`render/skyModel.ts`, a port of Sky.js's Preetham scattering): the fog colour is
  the horizon's radiance and the ambient light is the sky's irradiance, so haze and shadows have the sky's colour at
  every hour. At 10:30 the sky lights a level surface with about (2.4, 6.1, 13.5) against the sun's 32.
- **The environment** is baked into a half-float cube when the hour changes, with a ground disc of the land's
  albedo below the horizon so the lower half does not light things like a second sky. The water reflects the cube;
  other materials use PMREM from it.
- **An exposure curve over the day:** exposure × (30 / light)^0.6, so dawn and dusk are darker than noon but still
  readable (`exposureRef`, `exposureAdapt`).
- **AgX** for now; the comparison with Neutral waits for the gallery (M1). One shadow map (2048 on high, 1024 on
  phones) that follows the raft; no post-processing yet.

## 4. The world

- **Terrain.** Height fields generated per chunk around the river field: banks, terraces, gorge cliffs.
  - Triplanar materials (rock, grass, moss, gravel, mud) with a wet band, and caustics under water.
  - Their detail comes from CC0 texture sets (Poly Haven, ambientCG). These are tinted toward the biome's palette
    and kept to low-frequency detail, so they read stylized rather than photographic.
  - Grass, reeds and flowers on the banks are instanced, with wind.
- **Boulders.** Noise-displaced icospheres with ambient occlusion baked into vertex colours. Their colliders come
  from the same seed.
- **Trees.** Stylized pines, birches and bushes, generated in code or by Blender scripts, instanced with wind sway in
  the vertex shader. Distant ones get LODs and impostors.
- **Built things.** Docks, the post office, the trading posts and bridges are modular kits made by Blender scripts
  into GLB (scripted, so an agent can change them).
- **Life.** Birds crossing, fish jumping, fireflies at dusk, leaves drifting on the current.

## 5. The bear and props on screen

- **The bear** keeps its smooth vertex colours.
  - It gets a soft fur sheen and rim light, and darkens when wet after a dunk.
  - Its helmet is now a rafting helmet, tinted through the vertex alpha as in Shred Planet.
  - Foot IK keeps its paws on the rocking deck, and arm IK puts its hands on the tiller.
- **Raft pieces.** Chunky logs with bark, rope lashings, barrels with iron bands. At half HP they show cracks and
  loose lashings.
- **Packages.** Taped cardboard with a label showing the destination's icon. They go dark and saggy when wet.

## 6. Effects and sound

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

## 7. Quality tiers and budgets

| Tier | For | Water | Post | Shadows |
|---|---|---|---|---|
| `high` | discrete GPUs, 1080p–1440p | every feature, SSR at half resolution, 512² ripples | GTAO, SSR, bloom, aerial perspective, grading, SMAA | 3 cascades × 2048 |
| `medium` | integrated GPUs, 1080p | two flow layers, SSR at quarter resolution, 256² ripples, animated caustics | GTAO at half resolution, bloom, fog, FXAA | 2 cascades × 1024 |
| `phone` | recent phones, touch | one flow layer, environment reflection only, half-resolution refraction, 128² ripples, cheap caustics | tone mapping, light bloom, FXAA | one 1024 map around the raft |

Every tier also scales its render resolution to hold its frame rate (dynamic resolution, 0.6–1.0 of the screen),
from M1 if the budgets need it; M0 renders at the tier's fixed pixel ratio.

**Budgets:**

- `high` on the dev machine's RTX 3080 at 1080p: 95th-percentile frame time at most 8 ms, at most 400 draw calls and
  2 M triangles;
- `medium`: 60 fps at 1080p on an integrated GPU;
- `phone`: at least 30 fps on a recent phone (aiming for 60), at most 150 draw calls and 400 k triangles;
- sim tick at most 2 ms on a desktop, 4 ms on a phone;
- download at most 25 MB before the first frame (Rapier's WebAssembly is about 3 MB of it).

The tier is picked from the device (touch and screen size) and GPU timings in the first 3 s; `?quality=` overrides
it.

## 8. How we know it looks great

- **The owner approves the look** at three gates: M1 (water), M4 (first playable) and M6, from the look gallery and
  a live build on a desktop and a phone.
- **The look gallery** ([PLAYTESTING §6](PLAYTESTING.md#6-the-look-gallery)) renders fixed shots: camera, seed, time and weather. Approved
  shots become the bar, and every visual change shows before and after.
- **This document** keeps the direction, the palettes and the techniques; `shots/` keeps the shot list and the
  approved pictures.
