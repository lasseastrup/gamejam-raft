// The bear's one material: its flat vertex colours, lit, with the helmet's shell (vertex alpha 0) painted in a tint:
// a team colour now, a recipient's hat later (docs/BEAR.md §1). The shell keeps its two shades' relative brightness.
import { Color, MeshStandardMaterial } from 'three';

/** The shell's brighter source colour (00958C) as linear luminance: a shell vertex this bright shows the tint itself. */
const SHELL = new Color('#00958c');
const SHELL_LUMA = 0.2126 * SHELL.r + 0.7152 * SHELL.g + 0.0722 * SHELL.b;

export interface BearMaterial extends MeshStandardMaterial {
  /** The helmet's colour; change it in place. */
  tint: Color;
}

export function bearMaterial(tint = new Color(0.0, 0.42, 0.38)): BearMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }) as BearMaterial;
  const uniform = { value: tint.clone() };
  material.tint = uniform.value;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTint = uniform;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTint;')
      .replace('#include <color_fragment>', `#include <color_fragment>
#ifdef USE_COLOR_ALPHA
  float shell = 1.0 - step(0.5, vColor.a);
  float luma = dot(vColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / ${SHELL_LUMA.toFixed(5)};
  diffuseColor.rgb = mix(diffuseColor.rgb, uTint * luma, shell);
  diffuseColor.a = opacity;
#endif`);
  };
  material.customProgramCacheKey = () => 'bear';
  return material;
}
