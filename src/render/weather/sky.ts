// The weather in the sky and its light (docs/LOOK.md §3). A fair sky only gathers more cloud; past that it closes
// over into a grey deck, which the sky's shader (three's Sky.js, patched here) draws over the clear sky, darker and
// bluer in the storm, lit from within by lightning. The CPU works out the same grey's light, so the haze, the
// ambient light and the environment bake agree with the deck the player sees: under a closed sky the sun is all but
// gone, and the light on level ground is a share of a clear day's (LOOK.overcastLight, LOOK.stormLight), grey.
import { Color, Vector3 } from 'three';
import type { Sky } from 'three/examples/jsm/objects/Sky.js';
import { LOOK } from '../look.ts';

/** The weather the sky shows: each 0..1, quantized by the caller so the light is re-baked only now and then. */
export interface SkyWeather {
  /** Extra cloud in a fair sky. */
  cover: number;
  /** How far the sky has closed over into a grey deck. */
  grey: number;
  /** The storm. */
  storm: number;
}

export const CLEAR_SKY: Readonly<SkyWeather> = { cover: 0, grey: 0, storm: 0 };

/** Linear tints (luminance 1) of a grey sky's light, and of the storm's. */
const GREY_TINT = new Color(0.94, 0.99, 1.07);
const STORM_TINT = new Color(0.8, 0.9, 1.06);
/** The deck's radiance at the zenith and at the horizon, against the mean a level surface sees. */
const ZENITH = 1.25, HORIZON = 0.8;
/** The lightning's colour, in the sky's units at full flash (LOOK.flash 1). */
export const FLASH_COLOR = new Color(0.75, 0.85, 1).multiplyScalar(2.5);

const lum = (c: Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/**
 * What the weather does to the light, worked out from the clear sky's: the sun's share (the moon's at night), the
 * sky's light on level ground and the horizon's colour, both in place, and the deck's colours for the shader. `level`
 * is the clear sky's light on level ground (the sun's or the moon's, and the sky's); a grey sky keeps a little of
 * `skyLight`'s hue (a grey dusk is still a dusk); `night` is how far into the night it is (0 by day, night.ts).
 */
export function weatherLight(w: Readonly<SkyWeather>, level: Color, skyLight: Color, horizon: Color, deck: { zenith: Color; horizon: Color }, night = 0): number {
  const total = lum(level);
  // The storm's heavy underside darkens the day; the night is already as dark as it can be and still read (night.ts),
  // so after dark the storm's light comes most of the way back to the grey sky's.
  const stormLight = LOOK.stormLight + (LOOK.overcastLight - LOOK.stormLight) * LOOK.stormNight * night;
  // The grey sky's mean radiance: its light on level ground over π, keeping a quarter of the clear light's hue.
  const hue = new Color().copy(skyLight).multiplyScalar(1 / Math.max(1e-6, lum(skyLight)));
  const grey = new Color().copy(GREY_TINT).lerp(hue, 0.25).multiplyScalar((total * LOOK.overcastLight) / Math.PI);
  const storm = new Color().copy(STORM_TINT).lerp(hue, 0.15).multiplyScalar((total * stormLight) / Math.PI);
  const mean = grey.lerp(storm, w.storm);
  deck.zenith.copy(mean).multiplyScalar(ZENITH);
  deck.horizon.copy(mean).multiplyScalar(HORIZON);
  // A closed sky's light on level ground is its mean radiance times π; the horizon is the deck's.
  const g = w.grey;
  skyLight.lerp(new Color().copy(mean).multiplyScalar(Math.PI), g);
  horizon.lerp(deck.horizon, g);
  // The sun's share of its clear light.
  return 1 - (1 - LOOK.overcastSun) * g - LOOK.overcastSun * 0.9 * w.storm;
}

/**
 * Adds the weather to Sky.js's shader: `uOvercast` blends a grey deck over the clear sky (its colours `uDeckZenith`
 * and `uDeckHorizon`, rolling with the clouds' own noise), `uStorm` darkens its underside, and `uFlash` lights it from
 * within, brightest toward `uFlashDir`. Call once, before the sky is first drawn.
 */
export function patchSky(sky: Sky): void {
  const m = sky.material;
  Object.assign(m.uniforms, {
    uOvercast: { value: 0 },
    uStorm: { value: 0 },
    uDeckZenith: { value: new Color() },
    uDeckHorizon: { value: new Color() },
    uFlash: { value: new Color() },
    uFlashDir: { value: new Vector3(0, 0, -1) },
  });
  m.fragmentShader = m.fragmentShader
    .replace('uniform float time;', `uniform float time;
uniform float uOvercast;
uniform float uStorm;
uniform vec3 uDeckZenith;
uniform vec3 uDeckHorizon;
uniform vec3 uFlash;
uniform vec3 uFlashDir;`)
    .replace('gl_FragColor = vec4( texColor, 1.0 );', `// The weather (src/render/weather/sky.ts).
if ( uOvercast > 0.0 || uFlash.g > 0.0 ) {
  float up = max( direction.y, 0.0 );
  vec2 deckUV = direction.xz / ( up + 0.08 ) * cloudScale * 700.0 + time * cloudSpeed * 500.0;
  float lumps = clamp( fbm( deckUV, time * cloudSpeed * 150.0 ) * 0.6 + 0.5, 0.0, 1.0 );
  vec3 deck = mix( uDeckHorizon, uDeckZenith, smoothstep( 0.0, 0.7, up ) );
  // Darker bases where the deck is thick, paler where it thins; a storm's underside heavier still.
  deck *= mix( 0.78 - 0.2 * uStorm, 1.18, lumps );
  texColor = mix( texColor, deck, uOvercast );
  // Lightning lights the deck from within: a little all over, the cloud low over the strike most, and the thin
  // places in it brighter than the thick.
  float toward = max( dot( normalize( direction.xz + 1e-5 ), normalize( uFlashDir.xz + 1e-5 ) ), 0.0 );
  float low = 1.0 - smoothstep( 0.0, 0.6, direction.y );
  float glow = 0.1 + 1.8 * pow( toward, 10.0 ) * low;
  texColor += uFlash * glow * ( 0.5 + lumps ) * smoothstep( -0.1, 0.06, direction.y );
}
gl_FragColor = vec4( texColor, 1.0 );`);
  m.needsUpdate = true;
}
