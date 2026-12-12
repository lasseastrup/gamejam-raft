// The river where the bear is: how high the surface stands, how deep the water is down to the bed, and how fast it
// flows. Over SWIM.deep it swims and the flow carries it; shallower, over SWIM.wade, it wades on the bed.
import { emptySample, type RiverField } from '../river/field.ts';
import { SWIM } from '../rules/bear.ts';

export interface WaterAt {
  /** m: the surface's height (with its waves), and the bed's (or the bank's). */
  surface: number;
  bed: number;
  /** m: the water from the bed to the mean surface (without the standing waves, so it holds steady); 0 out of the channel. */
  depth: number;
  /** m/s: the water's velocity. */
  flowX: number;
  flowZ: number;
}

export class WaterProbe {
  readonly at: WaterAt = { surface: -Infinity, bed: -Infinity, depth: 0, flowX: 0, flowZ: 0 };
  private readonly sample = emptySample();
  private readonly river: RiverField;

  constructor(river: RiverField) {
    this.river = river;
  }

  /** Reads the water at (x, z) into `at`, and returns it. */
  read(x: number, z: number): WaterAt {
    const s = this.river.sample(x, z, this.sample, this.sample.segment);
    const a = this.at;
    a.surface = s.surfaceY;
    a.bed = s.groundY;
    a.depth = s.inChannel ? s.depth : 0;
    a.flowX = s.inChannel ? s.flowX : 0;
    a.flowZ = s.inChannel ? s.flowZ : 0;
    return a;
  }

  /** A second reading that leaves `at` and the search hint alone (for probing beside the bear). */
  peek(x: number, z: number, out: WaterAt): WaterAt {
    const s = this.river.sample(x, z, peekSample, this.sample.segment);
    out.surface = s.surfaceY;
    out.bed = s.groundY;
    out.depth = s.inChannel ? s.depth : 0;
    out.flowX = s.inChannel ? s.flowX : 0;
    out.flowZ = s.inChannel ? s.flowZ : 0;
    return out;
  }
}

const peekSample = emptySample();

/** Whether water this deep is for swimming: with a little give either way, so the bear does not flicker at the line. */
export function isDeep(depth: number, swimming: boolean): boolean {
  return depth > SWIM.deep + (swimming ? -SWIM.hysteresis : SWIM.hysteresis);
}
