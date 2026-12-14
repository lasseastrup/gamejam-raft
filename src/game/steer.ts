// Point to steer (docs/GAME-DESIGN.md §3): at the tiller the stick says where to go, as the player sees it on the
// screen, and the raft turns that way and rows there. The tiller itself is worked in the raft's own frame (x turns, y
// rows: sim.ts), which makes turning and rowing at once a juggle, so the page turns the player's stick into that one
// before the sim sees it. The sim never knows: input still reaches it only as InputFrames, a replay keeps the frames
// this made, and the bots, the hashes and the balance are untouched. It reads the raft's yaw and the view's from the
// snapshots the page already keeps, and works them out with dmath, so it gives the same frames in every engine.
import { atan2, HALF_PI, PI, wrapAngle } from '../sim/core/dmath.ts';
import { yawOfQuat } from '../sim/core/frames.ts';
import { DT } from '../sim/core/time.ts';
import type { InputFrame } from '../sim/input.ts';
import { STEER } from '../sim/rules/raft.ts';
import type { Snapshot } from '../sim/sim.ts';

/** How the stick works the tiller: it points where to go (the default), or turns and rows the raft as it is. */
export type TillerMode = 'point' | 'classic';
export const TILLER_MODES: readonly TillerMode[] = ['point', 'classic'];

export interface Steered {
  /** The tiller's stick: x turns the raft (right turns it right), y rows (up ahead, down back). */
  mx: number;
  my: number;
  /** The stick is pulled down the screen (STEER.backFrom), for the next tick's `wasDown`. */
  down: boolean;
}

const DEGREES = 180 / PI;

/**
 * The tiller's stick that takes the raft where the player's stick (sx right, sy up the screen) points: under the view's
 * yaw, for a raft facing `yaw` and turning at `yawRate` (rad/s, positive to the left), numbers in STEER. `wasDown` is
 * the last tick's `down`, so a stick held near the line between rowing and back-rowing does not flicker across it.
 */
export function steerToward(
  sx: number, sy: number, viewYaw: number, yaw: number, yawRate: number, wasDown = false,
): Steered {
  const len = Math.min(1, Math.sqrt(sx * sx + sy * sy));
  if (!(len >= STEER.dead)) return { mx: 0, my: 0, down: false };
  // The stick's angle from straight up the screen, clockwise; up the screen is the view's yaw, and yaw grows to the
  // left, so the heading it asks for is the view's yaw less that angle.
  const off = atan2(sx, sy);
  const down = Math.abs(off) * DEGREES > (wasDown ? STEER.backUntil : STEER.backFrom);
  const ahead = wrapAngle(viewYaw - off - yaw);
  // Pulled back, it back-rows with the stern toward the stick, as rafters slow against the current, rather than
  // spinning the raft round; but a raft already facing that way rows straight there.
  const back = down && Math.abs(ahead) > HALF_PI;
  const err = back ? wrapAngle(ahead + PI) : ahead;
  // Right on the tiller turns the raft right (its yaw falls), so it steers by -err, easing off as it already turns.
  const most = Math.min(1, len / STEER.turnFull);
  const turn = Math.max(-most, Math.min(most, -(STEER.turn * err - STEER.damp * yawRate)));
  // It rows the more the nearer it faces the way, and only with what the turn leaves, so the turn keeps its stroke.
  const k = Math.max(0, Math.min(1, (STEER.rowNone - Math.abs(err) * DEGREES) / (STEER.rowNone - STEER.rowFull)));
  const row = Math.min(len * k * k * (3 - 2 * k), Math.sqrt(Math.max(0, 1 - turn * turn)));
  return { mx: turn, my: back ? -row : row, down };
}

/** The assist as the page runs it, tick by tick: it keeps whether the stick was pulled down between ticks. */
export class PointSteer {
  private down = false;

  /**
   * The frame for the sim's next tick, from the player's: steered while the last snapshot has the bear at the oar,
   * else as it is (the stick walks the bear). `prev` and `next` are the last two snapshots, for the raft's turn rate.
   */
  frame(input: InputFrame, prev: Snapshot, next: Snapshot): InputFrame {
    if (!next.tiller.held) {
      this.down = false;
      return input;
    }
    const yaw = raftYaw(next), ticks = next.tick - prev.tick;
    const rate = ticks > 0 ? wrapAngle(yaw - raftYaw(prev)) / (ticks * DT) : 0;
    const s = steerToward(input.mx, input.my, next.viewYaw, yaw, rate, this.down);
    this.down = s.down;
    return { ...input, mx: s.mx, my: s.my };
  }

  reset(): void {
    this.down = false;
  }
}

function raftYaw(snap: Snapshot): number {
  const q = snap.raft.q;
  return yawOfQuat({ x: q[0], y: q[1], z: q[2], w: q[3] });
}
