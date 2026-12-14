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

**What M1 built** (`src/render/water/`, 2026-12-12): every row of the table, on every tier, in the water lab
(`dev/water.html`). The numbers are in `src/render/look.ts` and `src/render/quality.ts`.

- **Flow you can read.** Two-phase flow-mapped normals at 7 m and 2.1 m (one layer on phones), sliding at the
  field's flow; turbulent water is choppier, and below a fall, where it churns but goes nowhere, a boil breaks the
  surface up. The flow,
  turbulence and foam are baked per 48 m chunk into a half-float texture array: rows every 0.5 m and 128 columns
  across on high, 96 on medium, 1 m and 64 on phones.
- **Depth colour.** Beer–Lambert along the view ray's path through the water (the scene copy's depth minus the
  surface's), with absorption 0.5, 0.13 and 0.26 per metre (red, green, blue) and the body's scatter 0.008, 0.032 and
  0.026: a green-teal forest river. The light going down to the bed is absorbed too (`waterDown` 0.6). Each biome
  has its own (§4): brown in the marsh, milky teal in the glacier valley, silty in the red-rock canyon.
- **Refraction.** The scene copy (half size on phones), bent by the surface's slope, more through thicker water (up
  to 2 m; `refract` 0.9). The bend saturates (slope / (1 + 1.5 |slope|)) so steep chop never tears the bed apart,
  and a depth test keeps anything above the water from bleeding in.
- **Reflection.** The baked sky cube with Schlick Fresnel (F0 0.02), and a screen-space march against the copy's
  depth for banks, trees and the raft: 28 steps on high, 14 on medium, none on phones; it fades at the screen's
  edges and for things 60–110 m away along the ray.
- **Glitter.** GGX on the detail normals (roughness 0.2), picked up by bloom (threshold 1.2, strength 0.05).
- **Foam.** The field bake marks where white water starts: churned water (from turbulence 0.55 up, at 0.3 of that
  where waves stand, since the shader whitens their crests), the first 18 m below each fall, and a fringe where fast
  water runs thin. It carries that downstream row by row, spreading a little sideways, with a life of 9 s; carried
  foam fades and never piles up where more is made. The shader adds white water that breaks just upstream of each
  wave's crest and trails through the trough, wake foam from the ripple simulation and a band at the shore. It
  draws all of it from one ranked lace texture (G of the foam texture): keeping the top x of it covers x of the
  water, and the cover is amount^1.4 (at most 0.88), so a trace is a broken web of threads, more foam a net with
  holes, and thick foam a sheet with dark holes. The lace is mapped in the river's own coordinates (s along, d
  across), squeezed along the flow to 0.6 at 3 m/s; turning world coordinates to the local flow sheared it into a
  grid wherever the flow turned. Far off, where its threads are finer than a pixel, it shows its cover as a pale
  film.
- **Wakes and splashes.** A wave-equation height field 64 m across that follows the raft and is carried downstream
  with the water (512² on high, 256² on medium, 128² on phones). The raft's edges push it where they move through the
  water and as the raft heaves, the oar stirs it, loose pieces and packages splash it, and boulders in the flow raise
  standing V-shaped wakes. Steep waves break into foam, their slope taken over 25 cm on every tier (over
  neighbouring texels, high's finer grid found the raft's own ripples steeper and foamed a band round it). The raft's
  own foam is sparse (2026-12-13 and 14, after the owner found it looked bad): it lives 1.6 s (it lived 3.5 s, and a
  drifting raft carries its foam along with it, so it gathered round the raft) and builds toward 0.35 at most (it
  reached 0.88). An edge whitens only where it drives into the water faster than 0.9 m/s or the raft drops onto it
  faster than 0.3 m/s, and only along its waterline (0.35 m out, where its push reaches 0.9 m). It leaves the water's
  body clear too: only the river's own churn makes the water milky. The pale film that stands in for foam too fine to
  draw far off is the river's own foam alone: on high it had already taken over round the raft, where the raft's foam
  drew as a pale cloud (seed 1's landing pool at 09:37). A finer lace for the wake was tried and dropped: at the
  camera's usual distance it is finer than a pixel and blurs into a veil. The oar foams only behind its blade, on
  strokes faster than 1 m/s. Water that still pales round the raft below a fall is the plunge pool's own churn: seed
  5's pool at 17:05, drawn with the raft's foam off, is the same there.
- **Rapids.** The vertex shader raises `standingWave` exactly as the sim does (`waveGlsl.ts`), and the normals add
  its analytic slope, so the waves light as they stand. Crests get chop, translucency where the sun shines through
  them, and foam trailing behind; spray flies off waves of 0.12 m and up.
- **Waterfalls** (`falls.ts`). A curtain along the parabola from each lip, 18 rows (closer together near the lip)
  and a column every 0.7 m. Its streaks ride on the seconds since the water left the lip, so they fall with it and
  stretch as it speeds up. It leaves the lip glassy (the scene behind, bent and tinted, plus the sky's reflection),
  curls white over the edge, breaks into ropes of white as it falls and is all white at the foot, ragged at its
  edges. It fades out where the lip runs into the bank, and blends over the river's surface after it, so a thin edge
  never shows the bed through the water. The plunge pool boils white for a few metres (the field's foam where
  turbulence is 0.85 falls to nothing at 0.3) and the foam drifts off as lace; mist rolls off it and droplets fly
  (on high, 90 particles a second from an 18 m lip, 40 % of them mist; at most 900, 500 and 220 alive on high,
  medium and phones).
- **Caustics.** A procedural caustic web, laid from above on whatever is seen under the water (bed, rocks, the sim's
  boulders): two layers drifting different ways on high and medium, where the darker of the two keeps the web
  sharp, and one on phones. They are strongest a little under the surface and fade with depth (e^−0.45 per metre),
  and are gone in shadow, under foam and when the sun is low.
- **Wet line.** The ground darkens (albedo × 0.58) and turns glossy (roughness 0.32) below and just above the
  water's height at each vertex; rocks get a wet band that rides higher where the water runs fast past them. On every
  tier: it costs a few instructions.
- **Shore blend.** The water fades in over its first 0.18 m of depth, so it meets the banks without a line.
- **The parity test** (`parity.ts`): 64 points, a quarter of them on standing waves, read back from the GPU's mesh
  and field textures. On the lab river: height within 0.001 m, the waves' rise within 0.001 m on 22 points, flow
  within 0.022 m/s (0.037 on phones, whose field texels are twice as big). Flow is not compared at points where the
  sim's flow bends within one field texel ("rough": the lip, beside boulders; 4 of 64 on the lab river, 16 on
  phones), since a texture cannot hold a step.
- **Not used:** `Water2.js` and `GPUComputationRenderer`; the river material and the ping-pong wake simulation are
  our own, borrowing their ideas.

## 3. Light, sky and air

- **Sky.** A procedural sky (`Sky.js`, with a cloud layer of our own), a sun and a moon. The PMREM environment is
  re-baked from it as the day moves, a few times a minute, never every frame. The sun itself, its light, the sky dome
  and the shadows move every frame, so shadows turn smoothly instead of jumping at each bake (2026-12-13).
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
  readable (`exposureRef`, `exposureAdapt`). The curve follows the light down to 0.03 (`exposureFloor`), a tenth of
  a stormy night's, so the eye keeps opening through the darkest minutes of dusk.
- **AgX** for now; the comparison with Neutral waits for the gallery (M1). One shadow map (2048 on high, 1024 on
  phones) that follows the raft; no post-processing yet.

**What M1 built** (`src/render/post/`, `src/render/sky.ts`, 2026-12-12):

- **The pipeline** is our own passes rather than `EffectComposer` (ARCHITECTURE §6): the opaque world into a
  half-float target; GTAO (three's shader; full size on high, half on medium, none on phones); a copy of the scene
  with its linear depth, which the water reads; the water and the effects; bloom from a mip chain (6, 5 and 4 levels);
  the composite; SMAA on high, FXAA on medium and phones.
- **The composite**, in order: ambient occlusion (strength 1), distance haze in the sky's horizon colour from 70 m,
  swallowing 70 % of the view at 3200 m; valley mist (0.0003 per metre at the river, a scale height of 9 m, ten
  times as thick at dawn, burnt off by half past nine, gathering again from half past five); the sun's glow in the
  haze when looking toward it (0.6); exposure; bloom; tone mapping; the grade; dithering.
- **AgX, chosen over Neutral** on the gallery: Neutral is punchier, but it crushes backlit trees at dusk and clips
  harder on the glitter, where AgX keeps both. The grade gives AgX the colour Neutral had: saturation 1.2 and an
  S-curve contrast of 0.2 (from 1.08 and 0.12), warmth 0.03, cool shadows 0.04, vignette 0.18. The grade is a 3D
  LUT built from those numbers at load (`grade.ts`), so a biome's palette is a different set of numbers.
- **Shadows:** three's `SunLight` on desktops instead of `CSM.js` (LOOK §7 asked for 3 cascades on high): two
  cascades fitted to the camera each frame and blended into each other, reaching 220 m (2048² each on high, 1024² on
  medium), with no material patching. Two hold the shadows sharp at the raft and still reach the far bank. Phones
  keep one 1024² map 80 m across that follows the raft, moving in whole texels so shadow edges do not crawl as it
  drifts (M3b; the cascades snap the same way). The filter radius is 1.6 texels.
- **Time of day.** The sun rises at 6:00, stands 57° high at 13:00 and sets at 20:00; the river's north-going
  stretches run into the light. The environment is re-baked when the hour or a sky number changes. M0's exposure
  curve holds.
- **GPU timings** per pass (`post/timer.ts`, `EXT_disjoint_timer_query_webgl2`), in the lab's panel, the game's
  `?debug=render` and `metrics().gpuMs`. On high at 1080p: opaque about 0.6 ms, ambient occlusion 0.8, the water
  0.6–1.0, everything else together 0.3 (see §7).
- **The night** (M5, `render/night.ts`, 2026-12-12). A five-stretch run often ends after dark, and Sky.js shows
  black once the sun is down. Now the moon takes over the light as the sun goes (both are dark where they hand over,
  so nothing jumps): a cool white (0.62, 0.74, 1) at a strength of 3 against the sun's 32 (`moon`), low in the
  east-south-east at sunset and climbing to the south-south-east by midnight, so it lies ahead of a raft going down
  the river and lays a glitter path on the water as the sun does by day. A dome of our own drawn over Sky.js adds the
  night sky (a deep blue, lighter toward the horizon), stars and the moon's disc with a halo; the sky's light and the
  haze take the night's blue, and the bake reflects it. Night is the sun's height: it starts while the sun is still
  2.3° up and is full once it is 4.6° under (about 19:50 to 20:25), and the moon's light comes up over the sun's first
  1° to 3° under the horizon. Night used to wait for the sun to be 1° under, after its light and Sky.js's had gone, so
  for about 20 s of a run (20:03 to 20:20) the river was all but black (a picture's mean luma 2.6, against 22 at
  night, found by a playtest of seed 7); then the darkest moment, at 20:05, was 15. Under a closed sky it was worse:
  the exposure stopped following the light below 0.5, and in a storm level ground gets under a tenth of that round
  20:00, so a playtest of seed 1 went black (3.4) in its dusk storm by the harbour. With the curve followed down to
  0.03 that frame reads at 13 and the minutes either side at 20, and at the post office the darkest moment of dusk is
  22 in a clear sky and 21 in a storm, as bright as the night after it. The exposure opens as the light fades but
  keeps to 70 % of what the adapting curve asks at full night (`nightExposure`), and the grade loses 45 % of its
  saturation and cools (`nightSaturation`, `nightWarmth`), so the night looks dark and blue while the water, the raft
  and the banks still read. The lanterns light the river round the raft (below).
- **The lanterns' light** (M5, `render/lanterns.ts`, 2026-12-13). At night each lantern on the raft lights the river
  round it: a warm point light the colour of a kerosene flame (1, 0.58, 0.26) at the lamp, of strength 6 (`lantern`),
  reaching 15 m (`lanternReach`) and falling off more gently than the inverse square (a decay of 1.2), so the water and
  a near bank take it as well as the deck, the bear and the packages; its glass glows (`lanternGlow`). It comes up as
  the sun goes down, from about 19:30 to full by 20:15 (the sun from 6° up to 3° under), and goes out the same way at
  dawn. A point light costs every lit material on every pixel, and adding one or taking one away recompiles every
  program, so a tier has a fixed number of them (two on `high` and `medium`, one on phones), put in the scene with the
  first lantern aboard (while the raft is built, where a moment's hitch does not matter) and kept, dark by day, until
  the next river; with more lanterns than lights, each light stands for its share of them, at their middle and as
  strong as all of them together. The water does its own lighting, so its shader takes the same lights
  (`WaterView.setLamps`): their light in its body round the raft as a warm pool (`LAMP_POOL`), glints in its ripples (GGX
  at the water's roughness) and on its foam.
- **Not built:** light shafts and dynamic resolution (the budgets hold without it). Weather, skipped in M1, came with
  M5 (below).

**What M5's weather built** (`src/render/weather/`, 2026-12-12). All of it is read from `Snapshot.weather` between
the last two ticks ([GAME-DESIGN §7](GAME-DESIGN.md#7-roguelike-different-every-run-better-every-run) has the
weather itself) and laid over whatever the biome set. The numbers are the `Weather` group in `look.ts` and each
file's own constants:

- **The grey deck** (`weather/sky.ts`). A fair sky gathers cloud: Sky.js's coverage goes up to 0.8 of the way to
  full, and its density from 0.5 to 0.95. From 0.35 grey a deck closes over it, drawn in Sky.js's shader from its
  own cloud noise flattened onto a plane overhead: 1.25 times its mean radiance at the zenith and 0.8 at the
  horizon, cool, and darker underneath in the storm. The CPU works out the same deck's light, so the haze, the
  ambient light and the bake agree with what the player sees:
  - under a closed deck the sun keeps 5 % of its light (`overcastSun`), and its disc is gone by a third grey;
  - its shadows fade out as its light falls from 25 % to 10 % of a clear day's, too weak to read against the grey
    sky's, and its glitter on the water with them (the glitter is the disc mirrored, and the disc is gone); once
    the shadows are gone their map is not drawn at all, which saves more draw calls than the rain costs;
  - level ground gets 34 % of a clear day's light (`overcastLight`), and 16 % in the storm (`stormLight`);
  - the grey keeps a quarter of the clear light's hue, so a grey dusk is still a dusk;
  - the exposure follows the grey light only as far as the eye adapts over the day (`exposureAdapt`), so a grey
    day reads at about two thirds of a clear one's brightness and the storm at about half; a flash never moves it;
  - at night the deck covers the moon as it does the sun: its light, its shadows, its glitter and its disc; the
    night sky's blue gives way to the deck as it closes, and its stars go with any cloud. The night is already as
    dark as it can be and still read, so after dark the storm's light comes 60 % of the way back to the grey's
    (`stormNight`): at 22:00 in the lab a rainy night reads at 95 % of a clear one's brightness, a stormy night at
    about four fifths, and a flash lights it at least to a clear night's.

  The sky's values move in 20 steps and hold a step until well past it, so the environment is re-baked a few times
  as a squall comes on, never every frame.
- **Rain** (`weather/rain.ts`): streaks instanced through a box 30 m wide and 22 m tall that travels with the camera,
  11 m ahead of it, wrapped in the vertex shader. There are 7000 on high, 4500 on medium and 1800 on phones, fewer in
  lighter rain. They fall at 8.5 m/s, slanted by the wind and blurred over 55 ms, 1.2 cm wide (or a pixel and a half
  further off, fading instead of thinning) and lit by the sky's light. One draw call on `LAYER_FX`. In a downpour the
  haze starts at half its distance and swallows the view at 20 % of a dry day's (`rainHaze`).
- **Rings on the water.** The ripple field's wave step dents the surface where a drop lands: 1.6 drops per m² a second
  in a downpour, one at a time in each metre-square cell, each a dent 15 cm in radius or a texel and a half, whichever
  is wider. They thin out toward the field's edge, so the rings fade into the water beyond it (`rainRings` scales
  them).
- **The wet** (`weather/wet.ts`): one uniform that the ground's and the rocks' materials share. Soaked (20 s of
  hard rain; 150 s to dry), the land darkens to 62 % (`wetDark`) and its roughness drops toward 0.6 (`wetGloss`);
  glossier read as frost on the grass.
- **Fog banks** (`weather/fog.ts`, drawn in the composite). Each bank is a row of Gaussian puffs on the river's
  centreline, one every 20 m, spread 15 m across and 12 m up (σ), their middles 2 m above the water. The composite
  takes their density along every pixel's ray in closed form (an erf, no marching), sky pixels too, and fades toward
  the bank's colour, a pale, slightly cool version of the haze. A thick bank's heart takes 0.022 per metre
  (`fogBank`): looking down the river through a 170 m bank, 2 % of what lies past it shows; across one, 44 %. It thins
  round the raft, by 55 % there and by 20 % 40 m off, so inside a bank the bear, the raft and the next hazard still
  read. At most 24 puffs are drawn, the camera's nearest.
- **Lightning.** A strike flashes in three strokes over a third of a second (1, 0.75 and 0.45 of full), half as
  bright 1.2 km off, bluish white. For that moment it lights the deck toward the strike, the haze, the sky's light
  that the water and spray read, and the hemisphere light for the rest. It is never baked (`flash` scales it).
- **Wind.** The plants sway 15 % harder per m/s and bend over with the wind, in the world's frame, up to 0.35 of
  their height. The spray's droplets drift at 0.6 of the wind and its mist at 0.85.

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

**What M1 built** (`src/render/ground.ts`, `terrain.ts`, `props.ts`, 2026-12-12), a first pass:

- **Ground.** Five layers made at load from seeded noise instead of CC0 sets (nothing was downloaded in M1; a set
  can replace a layer later without touching the material): grass with blades and a few flowers, earth with
  pebbles, gravel of two sizes, rippled sand, and banded rock with sparse cracks. 256² each (128² on phones) in one
  texture array with mipmaps. One `MeshStandardMaterial` blends them by per-vertex weights with height blending (the
  pebbles show through thin sand), turns to triplanar rock from about 35° of slope (all rock at 53°) and where the
  terrain marks rock, and bumps by the layers' height. Tiles: 2.6 m grass, 2.2 m earth, 1.6 m gravel, 2.4 m sand,
  5.5 m rock. One grass tile repeated in rows across a meadow seen from afar (the owner noticed, 2026-12-13), so the
  grass is looked up twice, the second time 1.4 times larger and turned 53°, and the two are mixed by value noise in
  world space over about 7 m and by their heights (clumps, not a fade). Its shade wanders ±10 % over about 30 m and
  its dryness over about 17 m, in world space too, and the patches inside the tile are gentler than they were.
- **Painting** (`terrain.ts`): the bed is gravel where the water runs fast, sand where it is slow and deep, earth
  between, with a green algae tint in slow water; a ragged shore band of gravel and sand 0.5–2.3 m wide, then earth,
  then grass; bare rock along water faster than about 4 m/s and round each fall (all rock within 4 m of the lip,
  none beyond 14 m). Islands get grass, a shore and trees.
- **Props.** Pines in five drooping tiers, birches with banded trunks, bushes, grass tufts, and reeds in slow
  shallows, all instanced and swaying in the wind (stiffer near the ground). Rocks in three shapes (one on phones,
  §7; icospheres with cuts, noise and baked occlusion) with a triplanar rock layer, moss on top and a wet band at the water; the sim's
  boulders with a splash band; broken rock heaped at both ends of each fall's lip and along its pool. Counts on high,
  medium and phones: 2400, 1500 and 750 pines (with a quarter as many birches and 20 % bushes), 320, 200 and 110 rocks,
  5000, 2500 and 700 tufts. Forest clumps by a slow noise. The forests are dense since the owner asked (2026-12-13;
  they were 1100, 700 and 380 pines with 40 % bushes): most of the land is forest and the clearings between stay
  open, trees stand out to about 45 m from the bank on average (from 39), and a biome with fewer trees (a meadow, a
  marsh, the canyon) keeps them in groves as dense as any forest, with open ground between, where it used to thin them
  evenly into a scatter. A phone's pines have four tiers of eight spokes (40 triangles to 62) and its birches a
  coarser trunk and crown (80 to 156), made from streams of their own, so its trees stand where every other tier's do.
- **Fallen trees** (M4, `src/render/strainers.ts`): the props' pines toppled into the river, the same tiers lying
  along the trunk and half in the water, the root plate torn up with the bank's soil standing at the root end, and
  the boughs where the sim's capsules lie, poking out between the tiers. All of a river's trees are one merged mesh
  in vertex colours; the water churns white round each trunk from the sim's own turbulence. Gallery:
  `strainer-noon` and `strainer-pinned`.
- **Low bridges** (M4, `src/render/bridges.ts`): weathered plank footbridges from bank to bank, a rail of posts and
  two log rails along each side, trestle piers where the sim's posts stand (dark and wet up to just over the water,
  a cap under the stringers and two braces out to the deck's edges), and log cribs under each end where it leaves
  the water and where it comes to rest on the bank. Trees and rocks keep off the banks where a bridge comes ashore.
  One merged mesh in vertex colours for all of a river's bridges. Gallery: `bridge-noon` and `bridge-under`.
- **Whirlpools** (M5, `src/render/water/`): the surface sinks into the whirlpool's hollow (normals from the sim's
  own slope, half as steep again so the dip reads from the bank), and thin foam streaks wind round it in a loose
  spiral, five arms that break off and start again along their length, turning at half the core's rate. The water
  mesh is fine within its reach. Gallery: `whirlpool-noon` and `whirlpool-caught`.
- **Beaver dams** (M5, `src/render/dams.ts`): a bank of sticks and mud across the channel. Lumps of mud pack into a
  ridge, a few hundred sticks lie across it askew, peeled pale or barked dark, more lean on both faces (the pond's
  side packed with them), and mud and a few leafy twigs still green line the crest. One merged mesh in vertex
  colours. Gallery: `dam-noon` and `dam-pond`.
- **Biomes** (M5, `src/render/biomes.ts`): each biome is a set of numbers for the land and for the look. The land:
  the hills' height and steepness, ledges and ridges, the grass, soil and rock tints, how dry, earthy or bare the
  banks are, the snow line, how many trees and which, the leaves' tint, the bushes, reeds, flowers and rocks. The
  look: the water's absorption and scatter, the cloud, the mist, the haze and the grade. The terrain and the props
  read the land blended across 50 m round each landing. The view writes the look numbers of the biome round the
  camera as it goes, in 32 steps across a landing, so the grade's table and the sky are rebuilt a few dozen times a
  crossing. Trees, bushes and rocks keep each biome's own density whatever else the river runs through, and the
  budget a long river's sparse biomes leave goes to the rest, up to the density on the lab's river. A river all in
  the pine gorge looks as it did before biomes.
  - **Pine gorge:** as M1 to M4 built it.
  - **Birch meadow:** low rolling hills, sunny yellow-green grass with white, yellow and violet flowers in the tufts,
    birches in open groves and the odd pine; less cloud, a warmer and more saturated grade.
  - **Marsh:** flat, olive and muddy, reeds along most of the water, grey dead snags among the trees and more bushes;
    brown tannin water, low mist and more cloud.
  - **Misty canyon:** high, steep, wooded walls, tall dark spruce, mossy tints; mist thick up the walls (three times
    as thick at dawn), heavy cloud, a hazier sky and a cooler grade.
  - **Glacier valley:** grey-green turf, ridges and bare scree, snow on open ground from 12 m above the river, a few
    dark pines and nearly twice the rocks; milky teal water and a cool grade.
  - **Red-rock canyon:** red walls in ledges, red sand, straw grass, squat junipers spread wide; silty water, a clear
    sky and a warm, contrasty grade.

  Gallery: `biome-pine`, `biome-meadow`, `biome-marsh`, `biome-mist`, `biome-glacier` and `biome-redrock`.
- **Encounters** (M5, `src/render/encounters/`): what a run meets on the way, built from primitives in vertex
  colours like the bear, chunky and bright against the river's realistic water.
  - **Otters:** sleek and brown with a darker back, a pale face and throat, dark eyes with a white glint, a round
    nose, small ears, whiskers and a long tapering tail, drawn a little over life size (1.45×) so they read from the
    raft's camera. Four poses: sat up on their haunches with their forepaws together at the chest (on a rock, a log
    or the raft's deck), low in the water with the head up and the tail trailing, stretched out in a leap, and
    swimming off with a stolen parcel in their jaws, rolling through the water. A sitting otter breathes and looks
    about; a swimming one bobs and leaves a wake.
  - **The stranded otter's rock**, grey with a mossy flat top, and **the otter family's log**, half in the water at
    the bank with a stub of a branch, moss and their catch.
  - **Treasure crates:** a small sea chest with a domed lid, iron bands and brass corners and lock that catch the
    sun, bobbing in its own ripples.
  - **The toll bridge:** the keeper's booth on the bank (plank walls low at the sides so the keeper shows, a red
    gabled roof, a counter with coins, a sign with a gold coin, a lantern), and on the bridge's upstream rail a sign
    with the same coin and bunting in red, cream and gold.
  - **The trader's raft:** logs under a plank deck, a red-and-cream striped awning over its goods (barrels, a stack of
    logs, a coil of net, a crate with planks leaning on it, a basket of fish), its mooring post, a lantern and the
    anchor's rope.
  - **The rival courier's raft:** small, with its parcels under a net, a red mailbag and a red banner with a cream
    envelope at the bow, rowed with its own sweep oar.
  - **The other bears** are the bear itself in other fur: the rival a black bear in a red courier's helmet, the
    trader a honey-coloured bear in a straw sun hat with a red ribbon, the toll keeper a grizzled grey bear in a navy
    peaked cap with a gold badge. A hat rides the head bone over the helmet, placed from the helmet's shell in the
    bind pose, and the helmet under it takes the fur's colour. They stand, wave as the raft comes by, or row (their
    paws on the oar, as the bear's on the tiller).

  Each fixed thing is one draw, the otters one per pose in view, a crate two and the rival's raft two; only what is
  near the camera is drawn (the other bears within 130 m, otters within 90 m). On the phone the small things (otters,
  crates, the rock and the log) cast no shadow and the otter family sits still in its log's mesh: in the emulated
  phone's game camera near each encounter's scenario the frame drew 81–142 calls and at most 236 k triangles (the most
  calls with the otter aboard by a landing, the most triangles beside the rival), and the thieves cost 2 calls and
  11 k triangles over the same view without them (122 calls: three packages and a net aboard, a jetty ahead). Gallery:
  `event-crate`, `event-otter-lift` (and on a phone, `event-otter-lift-phone`), `event-otter-thieves`, `event-toll`,
  `event-rival` and `event-trader`.
- **Not built:** LODs and impostors (the budgets hold without them), Blender kits (the jetties are M4's code), life.

## 5. The bear and props on screen

- **The bear** keeps its smooth vertex colours.
  - It gets a soft fur sheen and rim light, and darkens when wet after a dunk.
  - Its helmet is now a rafting helmet, tinted through the vertex alpha as in Shred Planet.
  - Foot IK keeps its paws on the rocking deck, and arm IK puts its hands on the tiller.
- **Raft pieces.** Chunky logs with bark, rope lashings, barrels with iron bands. At half HP they show cracks and
  loose lashings.
- **Packages.** Taped cardboard with a label showing the destination's icon. They go dark and saggy when wet.
  - **Built** (`src/render/cargo.ts`): each drawn as what it is, in code, at the sim's size: letters tied with twine,
    a taped parcel, an open crate of jam jars, a black iron stove or an anvil with a steel face, a blue fish box of ice
    or a tray of glazed honey pots, a slatted crate with a chicken's head poking out for each bird in it (its top slat
    knocked askew once it has burst). Express ones wear a red ribbon with a bow and a yellow tag; netted ones the net's
    cords. Wet ones darken and gloss, ruined ones go grey. Loose chickens are small white birds that peck now and then
    on their feet and beat their wings in a hop. Every paint is one texel of a small palette texture (colour, and
    roughness with metalness), so a package is one mesh and one draw call, and the loose chickens two in all.
    Gallery: `packages-deck`, `chickens-loose`.

## 6. Effects and sound

- **Water effects.** Splashes sized by the impact, spray off rapids, drips from anything lifted out of the water,
  splinters on hits. Built (M6, `src/render/fx/impacts.ts`, which reads each tick's snapshots and events and queues
  what to throw for the frame): a cell's health falling throws pale fresh-wood splinters (`fx/splinters.ts`: one
  instanced box mesh, pooled at 96, 64 and 40 by tier, each a seeded size, tumbling in the air, then floating off
  on the current or lying where it landed, shrinking away after 7 to 11 s), 2 to 10 for a knock by the share lost
  and 12 for a cell broken off, flung away from the jolt; a ram throws a splash at the contact, the raft landing
  from a fall throws one round its hull, the bear's splashdown and a package hitting the water throw theirs, each
  sized by the speed (into the spray's own pool, `fx/spray.ts` `splash()`); a package lifted out of the water drips
  for 2.2 s. At most 24 splinters start in one frame, and a burst older than 1.5 s (a tool stepping far) is dropped.
- **Impact feedback.** A short hit-stop and camera shake on big hits. The shake is built (M3b, a trauma model fed
  by the sim's hits, [GAME-DESIGN §9](GAME-DESIGN.md#9-camera)); the hit-stop is built (M6, `src/game/juice.ts` and
  the loop, ARCHITECTURE §8): a knock from 0.3 of the camera's sense of its size holds the picture 60 to 120 ms by
  its size (a cell broken off 120 ms), the shake waiting until it lets go; the ticks are paid back over the next
  moments, so the run is the same to the tick. Settings > Graphics > Screen shake and hit-stop turns both off, as does
  a system asking for reduced motion.
- **Rewards.** A slow-motion beat on a basket throw, coins popping, a stamp thump on each delivery. Built (M6): a
  throw the page sees will land in its own contract's basket slows the picture to 0.4 for the last 0.14 s of the
  flight and 0.08 s after (0.6 s at most), on the page's clock only (`juice.ts`); each delivery pops its coins out of
  the basket or the dock (one coin per 4 paid, 3 to 8), which fly on a curve to the ledger's coin count and ring as
  they land, the first brighter for a basket, the count ticking up with them (`src/ui/rewards.ts`); and the ledger's
  stamp thumps down with the stamp's sound 0.3 s after (as it does for a stretch passed or a stranded otter's fare).
  Also the coin's ring on a purchase once the sim has made it and as the postcard's stamps land, the stamp's thump on
  an unlock bought, and each new postcard's postmark striking with a thump and a tap in the hand. With reduced motion
  the coins and the stamp only count.
- **The rumble** (M6, `src/game/haptics.ts`): the gamepad in hand rumbles, or the phone being touched buzzes, on a
  big knock (70 to 160 ms by its size), a cell broken off, a basket catch (a light tap), the raft lost (half a
  second) and a postmark striking; never twice within 90 ms unless stronger, and only on the player's own run.
  Settings > Controls > Vibration turns it off. Safari on a phone has no vibrate, and stays still.
- **Water sound** sells the water:
  - separate layers for calm water, a fast current, rapids and falls, crossfaded by distance and turbulence;
  - wood creaks, splashes, paws on wood;
  - light acoustic music.

  The first pass (M4) makes every sound in code (`src/audio/synth.ts`): the river from looping noise through
  filters, splashes, knocks and creaks from filtered noise and pitched tones, so there is nothing to license and
  nothing to download. Each sound sits behind a name in the engine's bank, so a CC0 recording can take any name's
  place later, with its line in ASSETS.md. How it is built: ARCHITECTURE §7.
- **Music** (M6, `src/audio/score.ts` and `music.ts`), made in code like the rest: plucked strings (Karplus-Strong,
  four pitches made at unlock and played at the others by speed) and a soft pad of detuned triangles, 92 beats a
  minute in D major, in four-bar rounds by section: calm (the office, the landings and the glides: eighth-note
  picking, a tune every other bar), busy in rough water and with a fall ahead (sixteenths, a busier bass, a shaker, a
  brighter pad; it holds for 6 s after the water calms, and changes only at a bar's line), night after dusk (sparse,
  the tune an octave down, a darker pad) and the title's. A run reaching the harbour gets a rising sting, a raft gone
  down a falling one, in place of the end's jingle; other ends keep their jingle, and the music falls quiet. It has
  its own volume (Settings > Sound > Music, half by default, a quarter of full level) and sits under the pause card at
  half. Its peaks are near -6 dBFS at full volume and it is heard in every bar of every section (`dev/music.html`
  reads the samples of an offline render). Nobody has listened to it yet: it was made and checked on a machine with no
  speakers.
- **Weather sound** (M5, `src/audio/weather.ts`), on the water's bus and made the same way:
  - rain is a hiss of high-passed noise by how hard it falls, with a patter band over it (not on phones);
  - the wind is a band of pink noise heard from 1.5 m/s, rising in pitch and level with its speed and swelling with
    each gust, with a whistle once it blows hard (not on phones);
  - thunder is synthesized into the bank (`thunder.near` and `thunder.far`, two variants each, 3.2–3.6 s): a near
    strike, closer than 900 m, cracks and then rolls; a far one only rolls, lower and quieter. It comes distance /
    343 s after the flash, panned toward the strike.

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

**What M1 measured** (`npm run perf`, 2026-12-12; RTX 3080, Chrome headed off-screen at 1920×1080, three 5 s samples
each, with other agents' Chrome and Node running on the machine). The tiers as built differ from the table in two
places: `high` has two shadow cascades (§3), and screen-space reflection is a march inside the water's shader (28
steps on high, 14 on medium) rather than a pass at half or quarter resolution.

| Where | Draw calls | Triangles | Frames (vsync) | GPU per frame, uncapped |
|---|---|---|---|---|
| Game, `high`, the helmsman on seed 1 | 178 | 829 k | 126 fps, p95 8.1 ms: every frame on the display's ~8 ms refresh | p95 3.1–3.3 ms (376–388 fps) |
| Lab, `high`, five views (follow, rocks, waves, falls, pool) | 88–164 | 712–823 k | 125–126 fps, p95 8.1 ms | p95 2.3–2.8 ms (373–540 fps); the falls cost most |
| Game, `medium` | 156–159 | 569–571 k | not measured (no integrated GPU here) | |
| Game, `phone` (emulated, 585×1266) | 106–109 | 265–267 k | not measured (no phone) | |
| Lab, `phone`, the falls (emulated) | 63 | 219 k | not measured | |

- On high, a frame's GPU time uncapped: opaque 0.55–0.9 ms, ambient occlusion 0.6–0.8, copy 0.04, water 0.6–1.0,
  bloom 0.07, composite 0.06, SMAA 0.14. The render's CPU time per frame: p95 1.2–3.5 ms with vsync. The sim:
  0.24–0.66 ms a tick.
- With vsync the GPU's own timer reads 3.5–7.4 ms a frame, because the GPU clocks down when it has time to spare;
  PLAYTESTING §4 says how frames are judged.
- Not measured: `medium` on an integrated GPU, `phone` on a real phone (its 30 fps waits for the owner's phone on
  the Pages build, live since 2026-12-13), Safari and Firefox.

**What M3b measured** (2026-12-12): the helmsman's whole runs on seeds 1–10, sampled every 5 s of game time, on the
emulated phone (585×1266, `phone`) and on `high` at 1280×720, with the M3b camera and, back to back on the same
machine, with main before it (6e8853c):

| Where | Draw calls, mean per run | at most | Triangles, mean per run | at most |
|---|---|---|---|---|
| `phone`, M3b camera | 93–107 | 131 | 237–260 k | 309 k |
| `phone`, before | 91–106 | 132 | 234–257 k | 286 k |
| `high`, M3b camera | 177–204 | 268 | 832–879 k | 1.02 M |
| `high`, before | 160–182 | 222 | 798–837 k | 870 k |

- The camera sees further down the river at speed and near docks, which costs about 20 calls and 40 k triangles a
  frame on `high` (46 and 150 k at most) and almost nothing on the phone, all well inside the budgets. Merged with
  main at 7ba6e4e (low bridges, whirlpools, beaver dams and the new HUD), the same walk peaks at 136 calls and
  328 k triangles on the phone and 270 calls and 1.04 M triangles on `high`. Capping the
  frame at 200 m of river ahead keeps fast water inside the phone's budget: without the cap a five-stretch river
  drew 189 calls and 454 k triangles on a phone held upright.
- Building the whole river at load, on `phone`: 0.6 s for the longest of 300 rivers (1.3 km; ground 0.34 s, water
  0.2 s, props 0.05 s), 3.0 s with the CPU slowed 4×, 17–22 MB of geometry; a five-stretch river (1.8 km) 0.8 s and
  4 s ([ARCHITECTURE §6](ARCHITECTURE.md#6-rendering-structure) says why nothing is streamed yet).
- The camera rig costs about 10 µs of CPU a frame. On the GPU (`npm run perf -- --only game --uncapped`, interleaved
  with main at 7ba6e4e on the same machine at the same time) it makes no difference beyond the noise of other agents'
  work: quiet samples took 2.6–3.9 ms a frame on main and 3.1–3.5 ms with the camera, and both 11–14 ms while another
  agent loaded the GPU.

**What M5 measured** (2026-12-13): the helmsman's whole runs on seeds 1, 3 and 7 of the five-stretch river (1.7–2.1
km), sampled every 30 s of game time on the emulated phone. Props come in 300 m chunks drawn within 60 % of each
kind's reach (ARCHITECTURE §6), and the phone's are lean: one rock and one boulder shape, shadows from trees only,
and only the chunks near the raft drawn into its shadow map.

| Where | Draw calls, mean per run | at most | Triangles, mean per run | at most |
|---|---|---|---|---|
| `phone`, lean props | 93–104 | 140 | 173–184 k | 268 k |
| `phone`, every rock shape and prop shadow (seeds 1 and 7) | 108–119 | 163 | 196–207 k | 294 k |

- The highest frames are where the follow camera rides high over a canyon's or a landing's bank and sees far
  down the river (seed 7 at 360 s: 45 calls of terrain, 40 of props, 13 of water). Before the lean props, the shadow
  map alone drew 29 calls of props there: three tests casters by bounding sphere, and a 300 m chunk's sphere reaches
  an 80 m map from far off.
- `high` and `medium` are unchanged: every shape, every shadow.

**What M5's weather measured** (2026-12-13, counts only: this machine renders through SwiftShader, so no frame times).
The helmsman's run on seed 7 of the five-stretch river with the lean props, its first 600 s (1.15 km: the first
landing and the misty canyon), a sample every 10 s of game time on the emulated phone (585×1266, `phone`), each
weather held from the start. A sample is the frame drawn again where it stands, as most frames in play are:

| Weather | Draw calls, mean | at most | Triangles, mean | at most |
|---|---|---|---|---|
| clear | 100 | 143 | 200 k | 268 k |
| rain | 79 | 117 | 158 k | 217 k |
| storm | 80 | 121 | 158 k | 218 k |

- The worst frames are seed 7's at 360 s, the follow camera high over the misty canyon: 143 calls clear, 117 in
  rain and 121 in the storm. The rain's streaks are one draw call, its rings are in the ripple field's own step, and
  the fog banks are worked out in the composite, so the weather adds one call of its own; under a closed deck the
  sun's shadow map is not drawn, which takes 10–31 calls (23 on most frames) and 26–59 k triangles off each frame.
- A frame that re-bakes the sky draws about 55 calls more (the sky's cube map and its PMREM): a few dozen frames in a
  biome crossing, one each five minutes of the run's clock, and a few as a squall's sky steps. The walk's first
  frame after each 10 s jump re-bakes in a crossing and catches the ripples up (about 7 calls; in play they take a
  step a frame): at seed 7's first landing it drew 172 calls clear, 148 in rain and 154 in the storm. `metrics()`
  now counts every bake in the frame it holds up; when these were measured it missed the clock's, which are asked
  for just before a frame's count began.
- Before m5's merge (three stretches, every prop shape and shadow) clear peaked at 155 calls at seed 7's second
  landing, rain at 133 and the storm at 132; with the sun's shadow map still drawn, rain peaked at 156.
- The gallery's weather shots in the lab: on `high` at 1600×900 156–164 calls and 0.41–0.45 M triangles in rain,
  the storm and the headwind, and 251 calls and 0.72 M with the fog bank (it looks far down the river); on the
  phone 64–69 calls and 121 k triangles in rain and the storm, by day or at 22:00.
- To watch on a real phone: the composite's fog loop runs over up to 24 puffs for every pixel (sky included) while a
  bank is near, and the rain's streaks are drawn over the whole view; neither can be timed here.

**What the lanterns' light measured** (2026-12-13, SwiftShader on this shared machine, so only relative numbers). The
`lantern` scenario's raft at 22:00 in the lab on the emulated phone (585×1266, `phone`: one light for its two
lanterns), the follow camera, frames drawn back to back with no time passing and timed to a pixel read, in two rounds
interleaved with the commit before the light (a473a90), four timings of six frames each a round:

| Where | ms a frame, median | spread | Draw calls | Triangles |
|---|---|---|---|---|
| `phone`, with the lantern's light | 1,384 | 1,183–1,578 | 113 | 144 k |
| `phone`, before it | 1,401 | 1,221–1,477 | 113 | 144 k |

- The light costs nothing measurable here: a point light adds no draw call (it casts no shadow), and its cost per
  pixel is lost in the noise of a software renderer on a busy machine. The page's own frame time caps at 250 ms a
  frame, so it cannot tell these apart.
- To watch on a real phone: while a lantern is aboard every lit material and the water loop over the tier's lights
  on every pixel, by day too (dark, but still in the shaders, so that dusk recompiles nothing).

**What M6's effects measured** (2026-12-13, counts only, SwiftShader). The busiest place found: seed 11's river with
the idle bot, whose raft loses cells in rough water (busy music; breaks at ticks 5740, 5801 and 6170 before it is
wrecked), a frame drawn every tick from 5725 to 5830 and 6150 to the wreck on the emulated phone (390×844, `phone`),
and again once the cargo and the pieces were merged in, with the same counts on every tenth frame and at the most (no
package, mast or lantern is aboard); then the same river in the storm (breaks at 7587 and 8155), before those merges:

| Where | Draw calls | Triangles |
|---|---|---|
| `phone`, the seed's weather, splinters and splashes in the air | 124–136 | 186–193 k |
| the same, a frame that re-bakes the sky (tick 5812) | 185 | under 193 k |
| `phone`, the storm | 98–102 | 156–159 k |

- The splinters are one instanced draw call while any are live (none cast shadows) and at most 480 triangles on the
  phone (40 boxes); the splashes and drips go into the spray's existing pool, and the coins are DOM, so the effects
  cost one call at most. The sky's re-bake (its cube map and PMREM, about 55 calls) is the frame over the budget, as
  M5's weather found; split evenly over two frames it would still add about 27 calls to each, past 150 here, so it
  is left as it is for now.

**What M6's wide views measured** (2026-12-13, counts only, SwiftShader). The browser playtest checks every shot
against its tier's budget (PLAYTESTING §4), and here the auto tier gives SwiftShader the phone's tier at 1280×720: a
view as wide as a desktop's, or a phone's held sideways. The helmsman's runs on seeds 1, 3 and 5 drew up to 226 calls
and 421 k triangles a shot there (seed 1 at 206 s, seed 5 at 300 s), wherever the follow camera rode high and saw far
down the river. At seed 1's 206 s the ground took 117 of the 226 calls (91 for the grid's 96 m tiles, 19 for the
banks' 48 m chunks, 7 for rocks), the water's 48 m chunks 18, the props 27 and the shadow map 27. The phone now draws:

- the ground at 4.5 m between grid lines (from 3) in tiles of 64 cells (288 m, from 96), and a tile whose nearest
  point is more than 300 m from the camera at every other grid line, a quarter of its triangles
  (`Quality.terrainFar`). Each tile hangs a 6 m skirt from its edges, so where a coarse tile meets a fine one the eye
  meets ground, not sky, through the gap. Inside the river's corridor the grid sinks a cell's width short of the
  corridor's edge, so the slope up from its sunk vertices stays under the bank mesh at the wider step;
- the banks in 384 m chunks (from 48 m), the far ones at every other column (the water's edges and the outer ones
  kept, and every cross-section, for the waterfalls' lips);
- the water three of its 48 m chunks to a mesh (`Quality.waterChunks`): each vertex names its own layer of the field
  texture, so they merge as they are.

The same moments again, stepped as the playtest steps (100 ticks, then a frame) so the camera is where it was:

| `phone` | Draw calls | Triangles |
|---|---|---|
| 1280×720, nine moments of seeds 1 and 5: before (the playtests' shots) | 206–226 | 366–421 k |
| the same, with 64-cell tiles at 4.5 m, far ones coarse, banks in 192 m chunks | 126–149 | 314–359 k |
| the same, now | 116–137 | 307–356 k |
| with the dense forests (2026-12-14), seven of the nine (not seed 5's 540 and 570 s) | 110–131 | 310–358 k |
| held sideways (1266×585), four moments of seed 1: before, now | 211–229, 117–137 | 376–435 k, 307–351 k |
| held upright (585×1266), the same four: before, now | 125–145, 100–116 | 210–256 k, 262–267 k |

- The nine moments: seed 1 at 60, 206, 512 and 540 s, seed 5 at 300, 376, 384, 540 and 570 s. At seed 1's 206 s the
  ground now takes 35 calls and the water 11 (137 in all).
- The dense forests (§4) were measured at seven of the nine and at seed 10's 360, 390 and 420 s, where the phone
  draws 93–106 calls and 329–352 k triangles (it drew 90–101 and 321–345 k): its lighter trees keep it as it was.
- Bigger tiles alone (64 cells at 4.5 m) took the calls under budget and the triangles over it (up to 424 k): a
  288 m tile is drawn whole, out of sight or not. The far tiles' and chunks' coarser ranges pay for it. Held upright,
  the bigger tiles and chunks draw 11–55 k more triangles off screen than before, for 25–31 fewer calls.
- The phone gallery's seven shots look the same before and after. `high` and `medium` were measured next (below).
- The far tiles' switch at 300 m does not show. The same frame drawn by hand with the far tiles coarse and with every
  tile at full detail differs no more than two draws of one frame do: scattered single pixels, up to 0.2 % of a wide
  frame and 0.02 % of an upright one, none gathered on the far ground (three moments each of seeds 1 and 5 wide and
  of seed 1 upright; drawing every chunk of props however far does the same, at three of seed 1's). On a real phone
  it is not yet seen.

**What the desktop tiers measured** (2026-12-13, counts only, SwiftShader at 1280×720 with the tier forced by
`?quality`). A desktop gets `high` with a discrete GPU and `medium` with any other, so `medium` is most laptops' tier.
At the same nine moments, stepped the same way, five-stretch rivers put `medium` over its 300 calls at every one
(329–354) and `high` within 6 of its 400 (333–394). The ground took the most: at seed 1's 206 s, 176 of `high`'s 394
calls, for its 64 m tiles (32 cells of a 2 m grid) and 48 m bank chunks; the props' shadows in the two cascades took
116, the props 42 and the water 18. Both tiers now cut the ground as the phone does, at their own steps:

- tiles of 128 cells (256 m on `high`, 320 m on `medium`), the far ones at every other grid line past 400 m on `high`
  and 350 m on `medium`, with the phone's skirts;
- banks in 384 m chunks, the far ones at every other column, and the water three chunks to a mesh;
- `src/render/terrain.test.ts` holds every tier's coarse ranges facing up and its skirts upright and facing out.

| 1280×720, nine moments of seeds 1 and 5 | Draw calls | Triangles |
|---|---|---|
| `high` (budget 400 and 2 M): before | 333–394 | 827–1,029 k |
| `high`: now | 228–260 | 902–1,244 k |
| `medium` (budget 300 and 1.2 M): before | 329–354 | 615–779 k |
| `medium`: now | 219–245 | 697–910 k |
| `high`: with the dense forests (2026-12-14), seed 5's 60, 300 and 384 s | 216–260 | 1,252–1,544 k |
| `medium`: with the dense forests, seven of the nine | 215–249 | 778–1,077 k |

- At seed 1's 206 s `high`'s ground now takes 49 calls (176 before) and its water 11 (18). The props' shadows are now
  the biggest share of a desktop frame's calls, and they are as they were.
- The bigger tiles draw more triangles off screen: up to 160 k more on `medium` (910 k at seed 5's 384 s, three
  quarters of its budget) and 230 k more on `high`.
- The dense forests add their triangles, not calls: seed 5's 384 s now draws 1.08 M on `medium` (nine tenths of its
  budget; the props take 650 k of it) and 1.52 M on `high`. Seed 10's 360, 390 and 420 s draw 168–198 calls and
  947–995 k on `medium`.
- The far tiles' switch does not show on `medium` either: at seed 1's 206 s and 512 s, with 20 of its 29 tiles and
  chunks coarse, a frame drawn with them coarse and with them fine differs no more than two draws of one frame do
  (up to 0.22 % of the pixels, scattered over the frame), and drawing every chunk of props however far does the same.
- The gallery's shots that see furthest come out the same before and after (1600×900, SwiftShader): `biome-glacier`
  and `biome-redrock` pixel for pixel, `biome-mist` within 3 levels, and `bank-noon` (`medium`) with 8 pixels of
  1.44 million off by more than 24, along one faint line.
- The deployed build draws the same counts, and whole runs (`npm run playtest -- --quality ...`) hold the budgets all
  the way down: the helmsman on seed 1 at `medium` at most 243 calls and 788 k triangles over 56 shots, on seed 5 at
  `high` 258 and 1.24 M over 49. Seed 5's landing at 728 s, just below a rapid, shows a pale patch of water round the
  raft on `high`; the build before the change draws it too (56 of 921,600 pixels differ by more than 24).

## 8. How we know it looks great

- **The owner approves the look** at three gates: M1 (water), M4 (first playable) and M6, from the look gallery and
  a live build on a desktop and a phone.
- **The look gallery** ([PLAYTESTING §6](PLAYTESTING.md#6-the-look-gallery)) renders fixed shots: camera, seed,
  time, tier and weather. Approved shots become the bar, and every visual change shows before and
  after.
- **This document** keeps the direction, the palettes and the techniques; `shots/` keeps the shot list and the
  approved pictures.

## 9. The interface

The menus and the HUD share the game's softly lit, playful look, with a postal theme, since the game is about a bear
who delivers the post. `src/ui/style.css` holds it; `dev/hud.html` shows every state over a painted backdrop.

- **Materials.** Cards are warm paper (`#fbf3e2` to `#f1e2c3`, ink `#1d3b40`) lit from above: a light top edge, a
  soft drop shadow, rounded corners. Buttons are chunky pills that press down (a solid lower edge that closes up on
  press). The play button is the life-vest amber (`#f4a63a`); the rest are paper.
- **Over the scene** the HUD keeps to small dark glass pills (teal-black at 60 %, a pale rim), so its text reads on
  bright water and dark banks alike, and it covers little of the river: the strip at the top (stretches, docks,
  landings, falls and the harbour, the bear's head riding it), the distance and speed below it, one hint at a time,
  round sound and pause buttons in the corner. The wind shares the distance's pill, after a thin rule: an arrow the
  way it blows on the screen and its speed, green when it carries the raft and amber when it holds it back, with the
  word (headwind, tailwind) on a desktop; under 560 px the word goes so the pill clears the round buttons. A calm
  (under 1.5 m/s) hides it. Under the hint, for 3.5 s of run time each, paper pills say what an
  encounter did (`src/ui/toasts.ts`): a crate's coins or a fare on pale gold, a theft or a lost leg of the race in
  red, a toll on plain paper.
- **The postal theme.** The logo is a stamp (perforated edge, the bear in a hard hat over the river); a run ends on a
  postcard with a postmark: ARRIVED in green, LATE or STUCK in amber, SUNK, WRECKED, TIPPED or LOST in red. Records
  and stamps are written as a post office would.
- **The run's boards** (the post office's contracts, a landing's counter) are paper cards in three parts: a head with
  a teal tile (the office or the shop), the title, the clock and the coins as chips, and a round pause button at its
  far end; a body that scrolls on its own; and Done fixed in a foot, always in reach. From 640 px wide a landing's
  counter is two columns: the boon and the shop, then the contracts. Each pick is a paper row that presses down: an
  icon tile, the thing in bold with a line under it, and on the right an amber price chip or a state chip. Taken,
  bought and picked rows turn green with a tick (under 560 px only the tick shows); a row that can't be had now is
  faded but still pressable. A refused pick shakes its row, and a red tag over the foot says why for 3.5 s ("No room
  on the deck", "Not enough coins for the barrel"). A landing's counter has the next stretch's forecast under its
  head, a cloud and a line on a faint teal band the card's whole width, each part kept whole when it wraps.
- **The ledger** shows the run's clock (amber from dusk, blue after dark), the coins, "tied up" while moored, and what
  is owed where (up to five, metres to go, and after them what a perishable is worth now or how far an express one
  has left). Each package kind has its line icon there and on the boards: an envelope for letters, a box for a
  parcel, a glass for fragile, a weight for heavy, a fish for perishable, a hen for live. On a desktop it is a glass card in the top-left corner, as wide as the
  room left of the strip and its post office mark. On a phone held upright it is one line under the distance and the
  round buttons (the clock, the coins, how many to deliver and how far the next is) and the hint moves below it; on a
  phone on its side it keeps to the corner with its list folded into that line. It hides under menus.
- **The postcard** (the end card) fits the screen. Narrow, its summary scrolls between the stats and the buttons; from
  640 px it is two columns as tall as the taller side (up to the screen): the title, the stats and the buttons down the
  left, the summary down the right. The summary opens with the run's stamps: a perforated red stamp with the count,
  which drops in 0.45 s after the card shows and lands with the coin's ring at 560 ms, a chip for each line that paid,
  the next unlock with a bar, and Spend stamps. Then the postcards the run brought ("A postcard for you"), the river as
  a strip in the HUD's look (docks ticked where something was delivered, the bear where the run ended), the deliveries
  with what each paid, and what failed or was left aboard. On today's river the River cell becomes "Today's river: best
  1,240 m", and a run that beats the day's best gets a green "Best today!" by its distance.
- **A postcard from a recipient** is a slip of warmer paper, a little askew (alternate cards lean the other way), with a
  soft shadow: who wrote it and where they live in bold over a soft line, the words at 15.5 px, which card of how many
  in small capitals, and the signature in teal on the right after a dash. In its top corner is the bear's own stamp,
  perforated, their plant (a leaf, a flower, berries, clover or a sprig) in paper on their colour, and over its edge a
  red postmark printed with multiply: a double ring with their home and RAPID POST round it, the card's number in the
  middle and three wavy cancelling lines. On the end card each drops in from 0.75 s (then every 0.35 s) and its postmark
  lands half a second later with the stamp's thump; it presses like a button, opening that bear's story.
- **The stamp book** opens from the title (a Stamps button beside Settings, the count on a red badge at its corner)
  and from the end card, on two tabs as Settings has. Stamps: a big stamp with the stamps to spend and how runs earn
  them, the next unlock with its bar, then every unlock as a row with its price on a red chip, a lock and the price
  where the stamps don't reach yet (the row shakes when pressed), or owned in green; the records at the bottom.
  Postcards: a teal tile with how many of the 64 have come and how a bear is moved to write, then every bear as a row:
  their stamp (blank and grey before their first card), their name, home and a few words on who they are, and on the
  right a pip for each card (teal once come) over how many are still to come, or green with "every card" once their
  story is told. A row opens the bear's story: their big stamp and name, each card come as it came (the head names
  only which card), a dashed sealed place for each still to come, and buttons to the bears before and after.
- **Today's river** is a paper button on the title under the river's number, a calendar icon and the day's best on a
  teal tag ("best 1,240 m"), none before the first run on it.
- **Type.** No web fonts: the system's rounded face where there is one (`ui-rounded` on Apple, then Nunito or
  Segoe), heavy weights for titles and buttons, at least 13 px for any text on a phone.
- **Phones.** Everything fits portrait (390 px wide) and landscape (390 px tall): the title becomes a column top and
  bottom so the raft shows between; in landscape, cards pack into two columns. Controls are at least 44 px and stay
  inside the safe areas.
- **Focus.** A keyboard or gamepad player sees a thick amber ring on the focused control; a finger or a mouse does
  not. Menus open with a short rise and fade; with `prefers-reduced-motion`, menus, the end card's stamps, the
  recipients' cards and their postmarks, the shakes and the refusal tag simply appear.
- **Pictures** are SVG drawn in code (`src/ui/art.ts`): the bear stamp, line icons, the strip's marks, the recipients'
  stamp plants and the postmark. The home screen icons are drawn from the same bear by `node tools/icons.ts`.
