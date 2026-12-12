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
| *(none: made at load)* `src/render/water/textures.ts` | The water's normal map, its foam texture (R: streaks for the curtains and spray; G: the ranked foam lace) and caustics | Procedural: seeded noise and Worley cells in code | Ours (the repository's licence) |
| *(none: made at load)* `src/render/ground.ts` | The ground's five layers (grass, earth, gravel, sand, rock): albedo and height | Procedural: seeded noise, Worley cells and painted blades in code | Ours |
| *(none: made at load)* `src/render/post/grade.ts` | The 32³ colour-grading LUT | Computed from the look's grade numbers | Ours |
| *(none: made at load)* `src/render/props.ts`, `src/render/docks.ts`, `src/render/fx/spray.ts` | Trees, bushes, grass, reeds, rocks, the jetties; spray and mist sprites | Procedural geometry and shaders in code | Ours |
| *(from three.js)* `three/examples/jsm/postprocessing/SMAAPass.js`, `three/examples/jsm/shaders/GTAOShader.js` | SMAA's area and search textures; GTAO's noise | Shipped inside three.js (embedded data, no files of ours) | MIT (three.js) |
