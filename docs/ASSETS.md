# Assets

Every model, texture, sound and clip in the repository, where it came from, and its licence. The repository is
public, so only what we may publish goes in.

## Rules

- **A new asset gets a line here in the same change.**
- **Allowed:** what we make (code, Blender scripts, procedural), CC0 libraries (Poly Haven, ambientCG, Kenney,
  Quaternius, CC0 sound libraries), and Triband's own assets under the same rules as Triband-gamejam.
- **Never in the repo:** Featherless's source files (FBX rigs and animations). Build scripts read them by path from
  `FEATHERLESS_DIR`; only the baked result goes in.
- **Clips** follow the clearance table in [BEAR §2](BEAR.md#2-the-animations): only Featherless's in-house
  `Sasquatch_Animations.fbx` clips and our own scripted ones until the owner clears more.
- Built files live in `public/`; their sources and scripts in `art/`.

## List

| File | What | Origin | Licence |
|---|---|---|---|
| `public/models/bear.glb` | The bear: one skinned mesh (1,227 vertices, flat vertex colours, the helmet's shell masked for tinting) on the 18-bone Shred Planet skeleton, with 42 clips: 31 of Featherless's retargeted and 11 scripted. Built by `npm run art:bear` (`art/bear/build_bear.py`, `art/bear/clips.json`, `art/bear/clips/*.py`) and compressed with gltf-transform (meshopt); about 730 KB. | The mesh: Triband's BearGeneric (Triband-gamejam `art/bear/src/BearGeneric.fbx`, read by path). The clips: Featherless's in-house `Sasquatch_Animations.fbx` (read by path from `FEATHERLESS_DIR`, cleared in [BEAR §2](BEAR.md#2-the-animations)) retargeted, and our own scripted clips. No Featherless file enters the repo. | Triband's own |
| `src/sim/rules/climbs.json` | The two climbs' root paths and the edges they climb, baked from Climb_Low and Climb_High by the same build. | Derived from the same clips | Triband's own |
| *(none: made at load)* `src/render/water/textures.ts` | The water's normal map, its foam texture (R: streaks for the curtains and spray; G: the ranked foam lace) and caustics | Procedural: seeded noise and Worley cells in code | Ours (the repository's licence) |
| *(none: made at load)* `src/render/ground.ts` | The ground's five layers (grass, earth, gravel, sand, rock): albedo and height | Procedural: seeded noise, Worley cells and painted blades in code | Ours |
| *(none: made at load)* `src/render/post/grade.ts` | The 32³ colour-grading LUT | Computed from the look's grade numbers | Ours |
| *(none: made at load)* `src/render/props.ts`, `src/render/docks.ts`, `src/render/fx/spray.ts` | Trees, bushes, grass, reeds, rocks, the jetties; spray and mist sprites | Procedural geometry and shaders in code | Ours |
| *(from three.js)* `three/examples/jsm/postprocessing/SMAAPass.js`, `three/examples/jsm/shaders/GTAOShader.js` | SMAA's area and search textures; GTAO's noise | Shipped inside three.js (embedded data, no files of ours) | MIT (three.js) |
