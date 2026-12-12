// Camera layers, which split the frame into the pipeline's passes (src/render/post/pipeline.ts): the opaque world
// first, then the water, which reads a copy of it, then what is drawn over the water.

/** Everything opaque: terrain, props, raft, bear, packages, sky. Three's default layer. */
export const LAYER_WORLD = 0;
/** The water's surfaces: drawn after the copy of the opaque scene they refract and reflect. */
export const LAYER_WATER = 1;
/** Spray, mist and splashes: blended over everything, after the water. */
export const LAYER_FX = 2;
