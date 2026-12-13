// The lanterns' light (docs/LOOK.md §3): from sunset each lantern on the raft lights the river round it with a warm
// point light, reaching about LOOK.lanternReach m: the deck, the bear, the packages and the banks take it, its glass
// glows, and the water takes it as a warm pool and glints in its ripples (water/material.ts). The light comes up as
// the sun goes down and is out by day.
//
// Every point light in the scene costs every lit material on every pixel, and adding one or taking it away recompiles
// them all. So a tier has a fixed number of them (Quality.lanterns), put in the scene the first time a lantern is
// aboard (while the raft is being built, where a moment's hitch does not matter) and kept, dark by day, until the next
// river; with more lanterns than lights, each light stands for a share of them, at their middle with their strength.
import { Color, type Material, type Matrix4, MathUtils, MeshStandardMaterial, PointLight, type Scene, Vector3, Vector4 } from 'three';
import { FITTINGS } from '../sim/rules/pieces.ts';
import type { Snapshot } from '../sim/sim.ts';
import { LOOK } from './look.ts';
import type { Quality } from './quality.ts';

type Fittings = Snapshot['raft']['fittings'];

/** A kerosene flame's colour: warm, against the moon's cool white (night.ts). */
const FLAME = new Color(1, 0.58, 0.26);
/** m over the deck: the lamp's middle, where the light comes from. */
const LAMP_Y = FITTINGS.lantern.parts[1].y;
/** How fast the light falls off with distance: gentler than the inverse square, so a lantern lights the water round
 * the raft and not only its own cell. */
export const LANTERN_DECAY = 1.2;
/** The sun's height (its direction's y) over which the lanterns come up: lit before sunset, full a little after. */
const DUSK = [-0.06, 0.1] as const;

/** What the water reads of the lanterns: how many lights, and each one's place (world; w its reach) and light. */
export interface Lamps {
  count: number;
  pos: readonly Vector4[];
  light: readonly Color[];
}

export class Lanterns implements Lamps {
  count = 0;
  readonly pos: Vector4[];
  readonly light: Color[];
  private readonly lights: PointLight[];
  private added = false;
  private fresh = false;
  private readonly glass: Material;
  private readonly at = new Vector3();

  /** `glass` is the lanterns' glass (render/build.ts), which glows while they are lit. */
  constructor(quality: Quality, glass: Material) {
    this.glass = glass;
    this.lights = Array.from({ length: quality.lanterns }, () => {
      const light = new PointLight(FLAME, 0, LOOK.lanternReach, LANTERN_DECAY);
      // The water is drawn in a pass of its own (layers.ts), and every pass must see the same lights.
      light.layers.enableAll();
      return light;
    });
    this.pos = this.lights.map(() => new Vector4());
    this.light = this.lights.map(() => new Color());
  }

  /** A new river: the lights go once a frame finds no lantern aboard. */
  newRiver(): void {
    this.fresh = true;
  }

  /**
   * Places the lights at the lanterns among `fittings` (in the raft's frame, which `raft` takes to the world) and sets
   * their strength for how far the sun is down (`sunY`, its direction's y).
   */
  update(scene: Scene, fittings: Fittings, raft: Matrix4, sunY: number): void {
    let n = 0;
    for (const f of fittings) if (f.kind === 'lantern') n++;
    if (n > 0 && !this.added) {
      for (const l of this.lights) scene.add(l);
      this.added = true;
    } else if (n === 0 && this.added && this.fresh) {
      for (const l of this.lights) scene.remove(l);
      this.added = false;
    }
    this.fresh = false;
    const lit = (1 - MathUtils.smoothstep(sunY, DUSK[0], DUSK[1])) * (n > 0 ? 1 : 0);
    if (this.glass instanceof MeshStandardMaterial) this.glass.emissiveIntensity = 0.12 + LOOK.lanternGlow * lit;
    this.count = n > 0 && lit > 0 ? Math.min(n, this.lights.length) : 0;
    const lanterns = fittings.filter((f) => f.kind === 'lantern').sort((a, b) => a.z - b.z || a.x - b.x);
    this.lights.forEach((light, k) => {
      if (k >= this.count) {
        light.intensity = 0;
        return;
      }
      // Light k stands for its share of the lanterns, bow to stern.
      const from = Math.floor((k * n) / this.count), to = Math.floor(((k + 1) * n) / this.count);
      this.at.set(0, LAMP_Y, 0);
      for (let i = from; i < to; i++) {
        this.at.x += lanterns[i].x / (to - from);
        this.at.z += lanterns[i].z / (to - from);
      }
      this.at.applyMatrix4(raft);
      light.position.copy(this.at);
      light.distance = LOOK.lanternReach;
      light.intensity = LOOK.lantern * lit * (to - from);
      this.pos[k].set(this.at.x, this.at.y, this.at.z, LOOK.lanternReach);
      this.light[k].copy(FLAME).multiplyScalar(light.intensity);
    });
  }

  dispose(): void {
    for (const l of this.lights) {
      l.removeFromParent();
      l.dispose();
    }
  }
}
