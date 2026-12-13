// The bear's controller against docs/BEAR.md §4: its numbers, riding the raft, the water, the heron, the tiller and
// what its paws do. Everything runs through Sim.step with InputFrames, as a person plays.
import { describe, expect, it } from 'vitest';
import { cos, sin } from '../core/dmath.ts';
import { worldToStick } from '../core/frames.ts';
import { ticksFor } from '../core/time.ts';
import { BTN, type InputFrame, NEUTRAL } from '../input.ts';
import { emptySample } from '../river/field.ts';
import { BEAR, CARRY, DIVE, EDGE, JUMP, LONG_JUMP, POUND, RESCUE, SWIM, THROW } from '../rules/bear.ts';
import { STARTER, TILLER } from '../rules/raft.ts';
import { SCENARIOS } from '../scenarios/index.ts';
import { Sim } from '../sim.ts';

const stick = (mx: number, my: number, buttons = 0): InputFrame => ({ mx, my, buttons, aim: 0 });

function steps(sim: Sim, input: InputFrame, ticks: number): void {
  for (let i = 0; i < ticks; i++) sim.step(input);
}

/** Presses a button for one tick and lets go for one. */
function press(sim: Sim, button: number): void {
  sim.step({ ...NEUTRAL, buttons: button });
  sim.step(NEUTRAL);
}

/** The stick that moves the bear along (dx, dz) in the raft's frame, `k` of the way over. */
function toward(sim: Sim, dx: number, dz: number, k: number): InputFrame {
  const o = sim.observe();
  const d = Math.sqrt(dx * dx + dz * dz) || 1;
  const c = cos(o.raft.yaw), s = sin(o.raft.yaw);
  const st = worldToStick(((dx * c + dz * s) / d) * k, ((-dx * s + dz * c) / d) * k, o.viewYaw);
  return stick(st.mx, st.my);
}

/** Walks the bear slowly to (x, z) on the deck (raft frame) and lets it come to rest. */
function walkTo(sim: Sim, x: number, z: number): void {
  for (let i = 0; i < ticksFor(6); i++) {
    const b = sim.observe().bear;
    const dx = x - b.x, dz = z - b.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < 0.05) break;
    sim.step(toward(sim, dx, dz, Math.min(0.3, d)));
  }
  steps(sim, NEUTRAL, ticksFor(0.3));
}

/** Turns the bear in place (nearly) to face along (dx, dz) in the raft's frame. */
function face(sim: Sim, dx: number, dz: number): void {
  steps(sim, toward(sim, dx, dz, 0.1), ticksFor(0.2));
  steps(sim, NEUTRAL, ticksFor(0.3));
}

describe('the bear (docs/BEAR.md §4)', () => {
  it('runs at its run speed, reaching 90 % of it in about 0.2 s, and stops and turns back about as fast', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'jumps' });
    steps(sim, NEUTRAL, ticksFor(1));
    steps(sim, stick(1, 0), ticksFor(0.2));
    expect(sim.observe().bear.speed).toBeGreaterThan(0.85 * BEAR.runSpeed);
    steps(sim, stick(1, 0), ticksFor(0.1));
    expect(sim.observe().bear.speed).toBeCloseTo(BEAR.runSpeed, 0);
    // Let go: it stops in run speed over its stopping rate.
    let stopped = 0;
    while (sim.observe().bear.speed > 0.01 && stopped < 50) {
      sim.step(NEUTRAL);
      stopped++;
    }
    expect(stopped * 0.02).toBeLessThan(BEAR.runSpeed / BEAR.stopping + 0.06);
    // Running the other way, the stick reversed turns it back within about 0.25 s.
    steps(sim, stick(-1, 0), ticksFor(0.3));
    let back = 0;
    while (sim.snapshot().bear.vx < 0 && back < 50) {
      sim.step(stick(1, 0));
      back++;
    }
    expect(back * 0.02).toBeLessThan(BEAR.runSpeed / BEAR.reversing + 0.06);
    expect(sim.observe().bear.state).toBe('ground');
    sim.dispose();
  });

  const jumpPeak = async (hold: number) => {
    const sim = await Sim.create({ seed: 1, scenario: 'jumps' });
    steps(sim, NEUTRAL, ticksFor(1));
    const y0 = sim.snapshot().bear.y;
    let peak = -Infinity, at = 0;
    for (let i = 1; i <= ticksFor(1.5); i++) {
      sim.step(i <= hold ? stick(0, 0, BTN.JUMP) : NEUTRAL);
      const b = sim.snapshot().bear;
      if (b.y > peak) {
        peak = b.y;
        at = i * 0.02;
      }
      if (b.events.some((e) => e.type === 'landed')) break;
    }
    expect(sim.observe().bear.state).toBe('ground');
    sim.dispose();
    return { height: peak - y0, at };
  };

  it('jumps about 0.6 m on a tap, and 1.5 m held, topping out 0.36 s after it leaves the ground', async () => {
    const tap = await jumpPeak(1);
    expect(tap.height).toBeGreaterThan(0.5);
    expect(tap.height).toBeLessThan(0.7);
    const held = await jumpPeak(ticksFor(1));
    expect(held.height).toBeCloseTo(JUMP.height, 1);
    expect(Math.abs(held.at - JUMP.apexTime)).toBeLessThan(0.03);
  });

  it('still jumps just after running off an edge, and jumps on landing when Jump came just before it', async () => {
    // Coyote time: off the bow at a run, Jump 0.06 s later still jumps.
    const sim = await Sim.create({ seed: 1, scenario: 'jumps' });
    steps(sim, NEUTRAL, ticksFor(0.5));
    let off = -1;
    for (let i = 0; i < ticksFor(2) && off < 0; i++) {
      sim.step(stick(0, 1));
      if (sim.snapshot().bear.events.some((e) => e.type === 'tookOff' && e.kind === 'walkOff')) off = i;
    }
    expect(off).toBeGreaterThan(0);
    steps(sim, stick(0, 1), 2);
    sim.step(stick(0, 1, BTN.JUMP));
    expect(sim.snapshot().bear.events.some((e) => e.type === 'tookOff' && e.kind === 'jump')).toBe(true);
    sim.dispose();

    // The jump buffer: Jump pressed 0.08 s before landing jumps again as it lands.
    const again = await Sim.create({ seed: 1, scenario: 'jumps' });
    steps(again, NEUTRAL, ticksFor(0.5));
    press(again, BTN.JUMP);
    for (let i = 0; i < ticksFor(1) && again.snapshot().bear.y > again.snapshot().raft.p[1] + 0.25; i++) again.step(NEUTRAL);
    // Falling at about 7 m/s, 0.25 m above the deck: about 0.04 s from it.
    let landed = 0, jumped = 0;
    for (let i = 1; i <= ticksFor(0.5) && !jumped; i++) {
      again.step(i === 1 ? stick(0, 0, BTN.JUMP) : NEUTRAL);
      for (const e of again.snapshot().bear.events) {
        if (e.type === 'landed') landed = i;
        if (e.type === 'tookOff' && e.kind === 'jump') jumped = i;
      }
    }
    expect(landed).toBeGreaterThan(0);
    expect(jumped - landed).toBeLessThanOrEqual(1);
    again.dispose();
  });

  it('long-jumps from a run: Crouch, then Jump, carries it about 6.3 m in about 0.9 s', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'jumps' });
    steps(sim, NEUTRAL, ticksFor(0.5));
    walkTo(sim, 0, 2.6);
    // Run toward the bow (up the screen), then crouch and jump.
    steps(sim, stick(0, 1), ticksFor(0.3));
    sim.step(stick(0, 1, BTN.CROUCH));
    sim.step(stick(0, 1, BTN.CROUCH | BTN.JUMP));
    const start = sim.observe().bear;
    const y0 = sim.snapshot().bear.y;
    expect(start.state).toBe('longJump');
    let t = 0, prevY = y0, prev = start, dist = 0, time = 0;
    for (let i = 1; i < ticksFor(2); i++) {
      sim.step(NEUTRAL);
      const y = sim.snapshot().bear.y;
      const b = sim.observe().bear;
      t = i * 0.02;
      // Back down at the height it left from: where and when, between this tick and the last.
      if (y <= y0 && prevY > y0) {
        const k = (prevY - y0) / (prevY - y);
        const x = prev.x + (b.x - prev.x) * k, z = prev.z + (b.z - prev.z) * k;
        dist = Math.sqrt((x - start.x) ** 2 + (z - start.z) ** 2);
        time = t - 0.02 * (1 - k) + 0.02;
        break;
      }
      prevY = y;
      prev = b;
    }
    const v = Math.sqrt(2 * LONG_JUMP.gravity * LONG_JUMP.height);
    const flight = (2 * v) / LONG_JUMP.gravity;
    expect(Math.abs(time - flight)).toBeLessThan(0.06);
    expect(Math.abs(dist - LONG_JUMP.speed * flight)).toBeLessThan(0.5);
    sim.dispose();
  });

  it('ground-pounds: a tuck in the air, then down at the pound speed, popping the packages near it off the deck', async () => {
    // The carry scenario's three packages all lie within the pound's reach of the bear just forward of the tiller's post.
    const sim = await Sim.create({ seed: 1, scenario: 'carry' });
    walkTo(sim, 0, 1.35);
    steps(sim, NEUTRAL, ticksFor(1));
    // Heights over the raft's middle, since the pound dunks the raft too.
    const above = () => {
      const s = sim.snapshot();
      return s.cargo.map((c) => c.p[1] - s.raft.p[1]);
    };
    const lying = above();
    steps(sim, stick(0, 0, BTN.JUMP), ticksFor(0.36));
    sim.step(stick(0, 0, BTN.CROUCH));
    expect(sim.observe().bear.state).toBe('pound');
    const tuckY = sim.snapshot().bear.y;
    steps(sim, NEUTRAL, ticksFor(POUND.tuck) - 2);
    expect(Math.abs(sim.snapshot().bear.y - tuckY)).toBeLessThan(0.05);
    let impact = 0;
    for (let i = 0; i < ticksFor(1) && !impact; i++) {
      sim.step(NEUTRAL);
      for (const e of sim.snapshot().bear.events) if (e.type === 'pounded') impact = -e.impactVy;
    }
    expect(impact).toBeGreaterThan(0.9 * POUND.speed);
    steps(sim, NEUTRAL, ticksFor(0.1));
    const popped = above().filter((y, i) => y > lying[i] + 0.1).length;
    expect(popped).toBeGreaterThanOrEqual(2);
    sim.dispose();
  });

  it('dives from a jump with Grab: a boost forward, then a belly slide where it lands', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'jumps' });
    steps(sim, NEUTRAL, ticksFor(0.5));
    walkTo(sim, 0, 2);
    face(sim, 0, -1);
    steps(sim, stick(0, 0, BTN.JUMP), ticksFor(0.1));
    const before = sim.observe().bear.speed;
    sim.step(stick(0, 0, BTN.JUMP | BTN.GRAB));
    const b = sim.observe().bear;
    expect(b.state).toBe('dive');
    expect(b.speed).toBeCloseTo(Math.min(DIVE.maxSpeed, before + DIVE.boost), 1);
    const seen = new Set<string>();
    for (let i = 0; i < ticksFor(3) && sim.observe().bear.state !== 'ground'; i++) {
      sim.step(NEUTRAL);
      seen.add(sim.observe().bear.state);
    }
    expect(seen.has('slide')).toBe(true);
    expect(sim.observe().bear.state).toBe('ground');
    expect(sim.observe().bear.onRaft).toBe(true);
    // Forward, toward the bow.
    expect(sim.observe().bear.z).toBeLessThan(2 - 0.5);
    sim.dispose();
  });

  it('rides a drifting raft, and one spinning at 1.5 rad/s, without creeping: under 1 cm in 10 s', async () => {
    for (const scenario of ['drift', 'spin']) {
      const sim = await Sim.create({ seed: 1, scenario });
      steps(sim, NEUTRAL, ticksFor(0.5));
      const a = sim.observe().bear;
      steps(sim, NEUTRAL, ticksFor(10));
      const b = sim.observe().bear;
      expect(b.state).toBe('ground');
      expect(Math.sqrt((b.x - a.x) ** 2 + (b.z - a.z) ** 2)).toBeLessThan(0.01);
      sim.dispose();
    }
  });

  it('jumping straight up from a raft moving at 4 m/s, it comes down within 0.1 m of where it left', async () => {
    // The rock river carries the raft at about 4 m/s for its first seconds.
    const sim = await Sim.create({ seed: 1, scenario: 'ram' });
    steps(sim, NEUTRAL, ticksFor(3));
    expect(sim.observe().raft.speed).toBeGreaterThan(3.7);
    const a = sim.observe().bear;
    let landed = false;
    for (let i = 0; i < ticksFor(2) && !landed; i++) {
      sim.step(i < ticksFor(0.36) ? stick(0, 0, BTN.JUMP) : NEUTRAL);
      landed = sim.snapshot().bear.events.some((e) => e.type === 'landed');
    }
    expect(landed).toBe(true);
    const b = sim.observe().bear;
    expect(b.onRaft).toBe(true);
    expect(Math.sqrt((b.x - a.x) ** 2 + (b.z - a.z) ** 2)).toBeLessThan(0.1);
    sim.dispose();
  });

  it('walking slowly to the deck\'s edge it stops and teeters, and goes over only when it pushes on', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'drift' });
    steps(sim, NEUTRAL, ticksFor(0.5));
    const slow = stick(0.3, 0);
    for (let i = 0; i < ticksFor(3) && sim.observe().bear.state !== 'teeter'; i++) sim.step(slow);
    expect(sim.observe().bear.state).toBe('teeter');
    steps(sim, NEUTRAL, ticksFor(1));
    expect(sim.observe().bear.onRaft).toBe(true);
    expect(sim.observe().bear.x).toBeGreaterThan(1.5 - BEAR.radius - EDGE.drop);
    // Pushing on at the edge, it goes over.
    steps(sim, slow, ticksFor(2));
    expect(sim.observe().bear.inWater).toBe(true);
    sim.dispose();
  });

  it('swims at 2 m/s relative to the water, and drifts with it when the stick is let go', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'swim-back' });
    const sample = emptySample();
    const at = () => {
      const b = sim.observe().bear;
      sim.river.sample(b.wx, b.wz, sample, -1);
      return { x: b.wx, z: b.wz, fx: sample.flowX, fz: sample.flowZ };
    };
    steps(sim, NEUTRAL, ticksFor(1));
    expect(sim.observe().bear.swimming).toBe(true);
    let a = at();
    steps(sim, NEUTRAL, ticksFor(2));
    let b = at();
    expect(Math.abs((b.x - a.x) / 2 - a.fx)).toBeLessThan(0.05);
    expect(Math.abs((b.z - a.z) / 2 - a.fz)).toBeLessThan(0.05);
    // Across the river (right on the stick, which the view keeps square to it here).
    steps(sim, stick(1, 0), ticksFor(1));
    a = at();
    steps(sim, stick(1, 0), ticksFor(2));
    b = at();
    const rx = (b.x - a.x) / 2 - (a.fx + b.fx) / 2, rz = (b.z - a.z) / 2 - (a.fz + b.fz) / 2;
    expect(Math.sqrt(rx * rx + rz * rz)).toBeCloseTo(SWIM.speed, 1);
    sim.dispose();
  });

  it('climbs out onto the raft with Jump within 1 m of its edge, and not from farther off', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'overboard' });
    steps(sim, NEUTRAL, ticksFor(0.5));
    expect(sim.observe().bear.canClimb).toBe(true);
    press(sim, BTN.JUMP);
    expect(sim.observe().bear.state).toBe('climb');
    steps(sim, NEUTRAL, ticksFor(1.5));
    const b = sim.observe().bear;
    expect(b.state).toBe('ground');
    expect(b.onRaft).toBe(true);
    expect(b.x).toBeLessThan(1.5);
    sim.dispose();

    const far = await Sim.create({ seed: 1, scenario: 'overboard' });
    steps(far, stick(1, 0), ticksFor(0.8));
    steps(far, NEUTRAL, ticksFor(0.5));
    expect(far.observe().bear.x).toBeGreaterThan(1.5 + 1 + BEAR.radius);
    expect(far.observe().bear.canClimb).toBe(false);
    press(far, BTN.JUMP);
    expect(far.observe().bear.state).toBe('swim');
    far.dispose();
  });

  it('climbs out onto a dock from the water as onto the raft', async () => {
    // The first dock of seed 1's river, with the raft 5.6 m off its tip and the bear swimming 0.6 m from it.
    const probe = await Sim.create({ seed: 1, scenario: 'drift' });
    const dock = probe.river.docks.find((k) => k.kind === 'dock')!;
    probe.dispose();
    const tip = dock.edge - dock.reach;
    SCENARIOS['test-dock'] = {
      name: 'test-dock',
      description: 'The bear in the water by a dock.',
      start: { raft: { s: dock.s, d: dock.side * (tip - 5.6), yawOffset: 0 }, layout: STARTER, carried: 0, bear: { x: dock.side * 5, z: 0, swimming: true } },
    };
    const sim = await Sim.create({ seed: 1, scenario: 'test-dock' });
    delete SCENARIOS['test-dock'];
    steps(sim, NEUTRAL, ticksFor(0.5));
    expect(sim.observe().bear.canClimb).toBe(true);
    press(sim, BTN.JUMP);
    steps(sim, NEUTRAL, ticksFor(1.6));
    const b = sim.observe().bear;
    expect(b.state).toBe('ground');
    expect(b.onRaft).toBe(false);
    expect(b.inWater).toBe(false);
    expect(Math.abs(b.wy - dock.deckY)).toBeLessThan(0.05);
    sim.dispose();
  });

  it('far from the raft too long, the heron carries it back aboard and takes one package for its trouble', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'swim-back' });
    // Swim off upstream, away from the raft the water carries on.
    let rescued = -1;
    for (let i = 0; i < ticksFor(60) && rescued < 0; i++) {
      sim.step(stick(0, -1));
      if (sim.snapshot().bear.events.some((e) => e.type === 'rescued')) rescued = i;
      const b = sim.observe().bear;
      if (b.away > 0) expect(Math.sqrt(b.x * b.x + b.z * b.z)).toBeGreaterThan(RESCUE.distance - 3);
    }
    expect(rescued).toBeGreaterThan(ticksFor(RESCUE.seconds));
    steps(sim, NEUTRAL, ticksFor(1));
    const b = sim.observe().bear;
    expect(b.onRaft).toBe(true);
    expect(b.state).toBe('ground');
    const lost = sim.observe().cargo.filter((c) => c.where === 'lost');
    expect(lost).toHaveLength(1);
    expect(sim.events.all.some((e) => e.type === 'heron' && e.took === lost[0].id)).toBe(true);
    sim.dispose();
  });

  it('jumping off pushes the raft down, and the raft rises without its weight while it is in the air', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'drift' });
    steps(sim, NEUTRAL, ticksFor(3));
    const y0 = sim.snapshot().raft.p[1];
    sim.step(stick(0, 0, BTN.JUMP));
    const pushed = sim.snapshot().raft.p[1];
    sim.step(stick(0, 0, BTN.JUMP));
    let low = Math.min(pushed, sim.snapshot().raft.p[1]), high = -Infinity;
    for (let i = 0; i < ticksFor(0.5); i++) {
      sim.step(stick(0, 0, BTN.JUMP));
      const y = sim.snapshot().raft.p[1];
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
    expect(low).toBeLessThan(y0 - 0.005);
    expect(high).toBeGreaterThan(low + 0.01);
    sim.dispose();
  });

  it('the tiller is a station: Use steps it to the grip, the stick then works the oar, and Use or Jump lets go', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'drift' });
    steps(sim, NEUTRAL, ticksFor(0.5));
    press(sim, BTN.USE);
    expect(sim.observe().bear.steering).toBe(true);
    expect(sim.observe().bear.atTiller).toBe(false);
    steps(sim, NEUTRAL, ticksFor(TILLER.stepTime));
    expect(sim.observe().bear.atTiller).toBe(true);
    const at = sim.observe().bear;
    steps(sim, stick(1, 0), ticksFor(1));
    expect(Math.abs(sim.snapshot().tiller.swing)).toBeGreaterThan(0.1);
    // The stick works the oar, not the legs.
    expect(Math.abs(sim.observe().bear.x - at.x) + Math.abs(sim.observe().bear.z - at.z)).toBeLessThan(0.05);
    press(sim, BTN.JUMP);
    expect(sim.observe().bear.state).toBe('air');
    expect(sim.observe().bear.steering).toBe(false);
    steps(sim, NEUTRAL, ticksFor(1));
    press(sim, BTN.USE);
    expect(sim.observe().bear.steering).toBe(true);
    press(sim, BTN.USE);
    expect(sim.observe().bear.steering).toBe(false);
    sim.dispose();
  });

  it('Grab picks up the package in reach, and Grab again sets it down on the deck in front of it', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'carry' });
    steps(sim, NEUTRAL, ticksFor(0.5));
    walkTo(sim, 0, 1.4);
    face(sim, -1, 0);
    press(sim, BTN.GRAB);
    const b = sim.observe().bear;
    expect(b.carrying).toEqual({ kind: 'package', id: 0 });
    expect(b.carry).toBe('low');
    expect(sim.observe().cargo[0].where).toBe('carried');
    press(sim, BTN.GRAB);
    steps(sim, NEUTRAL, ticksFor(1));
    expect(sim.observe().bear.carrying).toBeNull();
    const letters = sim.observe().cargo[0];
    expect(letters.where).toBe('aboard');
    // In front of it: farther left than its feet.
    expect(letters.deck!.x).toBeLessThan(sim.observe().bear.x - 0.3);
    sim.dispose();
  });

  it('a heavy package takes both paws: 0.6 times the pace, no jumping, and Throw only sets it down', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'carry' });
    steps(sim, NEUTRAL, ticksFor(0.5));
    walkTo(sim, 0, 0.7);
    face(sim, 0, -1);
    press(sim, BTN.GRAB);
    expect(sim.observe().bear.carry).toBe('heavy');
    press(sim, BTN.JUMP);
    expect(sim.observe().bear.state).toBe('ground');
    const feet = sim.observe().bear;
    for (let i = 0; i < 25; i++) sim.step({ ...NEUTRAL, buttons: BTN.THROW, aim: 1 });
    steps(sim, NEUTRAL, ticksFor(1));
    // Set down in front of it, not thrown.
    expect(sim.observe().bear.carry).toBe('none');
    const stove = sim.observe().cargo.find((c) => c.kind === 'heavy')!;
    expect(stove.where).toBe('aboard');
    expect(Math.hypot(stove.deck!.x - feet.x, stove.deck!.z - feet.z)).toBeLessThan(CARRY.putDown + 0.3);
    press(sim, BTN.GRAB);
    expect(sim.observe().bear.carry).toBe('heavy');
    steps(sim, stick(-1, 0), ticksFor(0.4));
    expect(sim.observe().bear.speed).toBeCloseTo(CARRY.heavySpeed * BEAR.runSpeed, 1);
    sim.dispose();
  });

  it('carrying something light, it jumps 80 % as high', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'carry' });
    steps(sim, NEUTRAL, ticksFor(0.5));
    walkTo(sim, 0, 1.4);
    face(sim, -1, 0);
    press(sim, BTN.GRAB);
    expect(sim.observe().bear.carry).toBe('low');
    const y0 = sim.snapshot().bear.y - sim.snapshot().raft.p[1];
    let peak = -Infinity;
    for (let i = 0; i < ticksFor(1); i++) {
      sim.step(stick(0, 0, BTN.JUMP));
      peak = Math.max(peak, sim.snapshot().bear.y - sim.snapshot().raft.p[1]);
    }
    expect(peak - y0).toBeGreaterThan(CARRY.lightJump * JUMP.height - 0.1);
    expect(peak - y0).toBeLessThan(CARRY.lightJump * JUMP.height + 0.1);
    sim.dispose();
  });

  it('Grab in the air drops what it carries', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'carry' });
    steps(sim, NEUTRAL, ticksFor(0.5));
    walkTo(sim, 0, 1.4);
    face(sim, -1, 0);
    press(sim, BTN.GRAB);
    expect(sim.observe().bear.carrying).not.toBeNull();
    steps(sim, stick(0, 0, BTN.JUMP), 5);
    sim.step(stick(0, 0, BTN.JUMP | BTN.GRAB));
    expect(sim.observe().bear.state).toBe('air');
    expect(sim.observe().bear.carrying).toBeNull();
    steps(sim, NEUTRAL, ticksFor(1.5));
    expect(sim.observe().cargo[0].where).toBe('aboard');
    sim.dispose();
  });

  /** Picks the letters up, faces the bow and throws them, aimed `aim` of the way over `aimTicks` ticks. */
  const throwLetters = async (aim: number, aimTicks: number) => {
    const sim = await Sim.create({ seed: 1, scenario: 'carry' });
    steps(sim, NEUTRAL, ticksFor(0.5));
    walkTo(sim, 0, 1.4);
    face(sim, -1, 0);
    press(sim, BTN.GRAB);
    face(sim, 0, -1);
    const from = sim.observe().bear;
    for (let i = 1; i <= aimTicks; i++) sim.step({ ...NEUTRAL, buttons: BTN.THROW, aim: (aim * i) / aimTicks });
    sim.step(NEUTRAL);
    let thrown = 0;
    for (let i = 1; i < ticksFor(1) && !thrown; i++) {
      sim.step(NEUTRAL);
      if (sim.snapshot().bear.events.some((e) => e.type === 'threw')) thrown = i + 1;
    }
    steps(sim, NEUTRAL, ticksFor(3));
    const letters = sim.observe().cargo[0];
    sim.dispose();
    return { thrown, from, letters };
  };

  it('Throw: held to aim, then let go, the package leaves 0.2 s later, short on a quick throw and far on a full one', async () => {
    const quick = await throwLetters(0, 1);
    expect(quick.thrown).toBe(ticksFor(THROW.release));
    // A quick throw lands on the deck ahead (toward the bow).
    expect(quick.letters.where).toBe('aboard');
    expect(quick.from.z - quick.letters.deck!.z).toBeGreaterThan(0.6 * THROW.near);
    // Fully aimed, it flies off the raft and over the water ahead.
    const full = await throwLetters(1, ticksFor(THROW.charge));
    expect(full.letters.where).not.toBe('aboard');
  });

  /** Takes the carry scenario's log, afloat 0.85 m off the raft's right side by its stern, from the deck's edge. */
  const takeLog = async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'carry' });
    walkTo(sim, 1.1, 1.45);
    face(sim, 1, 0);
    const grabbable = sim.observe().bear.grabbables.find((g) => g.kind === 'piece');
    expect(grabbable?.inReach).toBe(true);
    press(sim, BTN.GRAB);
    return sim;
  };

  it('Grab at the deck\'s edge picks up a piece afloat within reach, and Grab again builds it in where the ghost shows', async () => {
    const sim = await takeLog();
    const b = sim.observe().bear;
    expect(b.carrying?.kind).toBe('piece');
    expect(b.carry).toBe('high');
    // In its paws the log is no longer adrift.
    expect(sim.snapshot().bear.carriedPiece?.piece).toBe('log');
    expect(sim.snapshot().loose).toHaveLength(0);
    // Facing the water off the right side, the ghost shows the cell there, green.
    const ghost = sim.snapshot().ghost;
    expect(ghost?.valid).toBe(true);
    expect(ghost!.x).toBeGreaterThan(1.5);
    const cells = sim.observe().raft.cells;
    press(sim, BTN.GRAB);
    expect(sim.observe().bear.carrying).toBeNull();
    expect(sim.observe().raft.cells).toBe(cells + 1);
    expect(sim.observe().build.cells.some((c) => c.i === ghost!.i && c.j === ghost!.j)).toBe(true);
    sim.dispose();
  });

  it('with nowhere in reach to fit it, Grab sets the piece down on the deck in front of it', async () => {
    const sim = await takeLog();
    // From the deck's middle every free cell is out of reach: the ghost shows only taken ones, red.
    walkTo(sim, -0.3, -0.6);
    face(sim, -1, 0);
    expect(sim.snapshot().ghost?.valid ?? false).toBe(false);
    press(sim, BTN.GRAB);
    expect(sim.observe().bear.carrying).toBeNull();
    expect(sim.snapshot().bear.carriedPiece).toBeNull();
    steps(sim, NEUTRAL, ticksFor(1));
    const down = sim.observe().afloat.find((a) => a.from === 'bear');
    expect(down?.kind).toBe('log');
    sim.dispose();
  });

  it('cannot lift the piece it stands on: Grab on a log afloat leaves the log underfoot', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'carry' });
    // Set down on the log from above. A person gets there by climbing out of the water onto it: a chaos run did, took
    // it from under its feet, and the next touch of the body it rode trapped in Rapier.
    type Inner = {
      bear: { body: { place(x: number, y: number, z: number): void; ride(b: null): void } };
      loose: { body: { translation(): { x: number; y: number; z: number } } }[];
    };
    const inner = sim as unknown as Inner;
    const t = inner.loose[0].body.translation();
    inner.bear.body.ride(null);
    inner.bear.body.place(t.x, t.y + 0.02, t.z);
    // A one-cell log does not hold a bear up for long (half a second): Grab comes while it still stands on it.
    steps(sim, NEUTRAL, 3);
    const b = sim.observe().bear;
    expect(b.state).toBe('ground');
    expect(b.onRaft).toBe(false);
    expect(b.grabbables.find((g) => g.kind === 'piece')).toBeUndefined();
    press(sim, BTN.GRAB);
    steps(sim, NEUTRAL, ticksFor(1));
    expect(sim.observe().bear.carrying).toBeNull();
    expect(sim.observe().afloat).toHaveLength(1);
    sim.dispose();
  });
});
