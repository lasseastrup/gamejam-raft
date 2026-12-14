// Building by hand: where a piece may go and where the ghost puts it (raft/build.ts), what building one in does to the
// raft (raft/raft.ts place), and what each piece then does on the water. Bounds are loose where physics decides.
import { beforeAll, describe, expect, it } from 'vitest';
import { PI } from '../core/dmath.ts';
import { rotate } from '../core/frames.ts';
import { DT, ticksFor } from '../core/time.ts';
import { NEUTRAL } from '../input.ts';
import { initPhysics, RAPIER, type World } from '../physics/rapier.ts';
import { emptySample } from '../river/field.ts';
import { FITTINGS, massOf, PIECES, pieceMass } from '../rules/pieces.ts';
import { DAMAGE, STARTER } from '../rules/raft.ts';
import { Sim } from '../sim.ts';
import { builtAt, check, checkTakeOff, findSlot, poseOf, type RaftPlan, slotAt, slotNear, takeSlot } from './build.ts';
import { emptyMotion, impactDamage, type Knock, motionOf, Wear } from './damage.ts';
import { Loose } from './loose.ts';
import { Raft } from './raft.ts';

beforeAll(async () => {
  await initPhysics();
});

/** A world without gravity or water: only the bodies and what they do to each other. */
function space(): World {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  world.timestep = DT;
  return world;
}

/** The starter raft (3 × 4 logs, its tiller on the stern edge of cell (1, 3)) as the rules see it. */
function starterPlan(fittings: RaftPlan['fittings'] = []): RaftPlan {
  const cells: { i: number; j: number; kind: 'log' }[] = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) cells.push({ i, j, kind: 'log' });
  return { cells, ci: 1, cj: 1.5, fittings, tiller: { i: 1, j: 3 } };
}

/** Facing right, ahead, left and astern in the raft's frame (a yaw of 0 faces the bow, -z). */
const RIGHT = -PI / 2, AHEAD = 0, LEFT = PI / 2;

describe('where a piece may go', () => {
  const plan = starterPlan([{ kind: 'bumper', i: 2, j: 0, side: 'right' }, { kind: 'net', i: 0, j: 1, side: null }]);
  const reason = (piece: Parameters<typeof check>[1], i: number, j: number, side: Parameters<typeof check>[2]['side'] = null) =>
    check(plan, piece, { i, j, side }).reason;

  it('snaps a float piece into an empty cell beside the raft', () => {
    expect(reason('log', 3, 1)).toBeNull();
    expect(reason('barrel', -1, 2)).toBeNull();
    expect(reason('deck', 1, -1)).toBeNull();
    expect(reason('log', 1, 4)).toBeNull();
  });

  it('refuses an occupied cell, one not beside the raft, and one that would outgrow 6 × 8', () => {
    expect(reason('log', 1, 1)).toBe('occupied');
    expect(reason('log', 4, 1)).toBe('apart');
    expect(reason('log', 3, -1)).toBe('apart');
    // Three more columns fit (6 across); a fourth does not.
    const wide = starterPlan();
    for (const i of [3, 4, 5]) (wide.cells as { i: number; j: number; kind: 'log' }[]).push({ i, j: 0, kind: 'log' });
    expect(check(wide, 'log', { i: 6, j: 0, side: null }).reason).toBe('too big');
    expect(check(wide, 'log', { i: -1, j: 0, side: null }).reason).toBe('too big');
    const long = starterPlan();
    for (const j of [4, 5, 6, 7]) (long.cells as { i: number; j: number; kind: 'log' }[]).push({ i: 0, j, kind: 'log' });
    expect(check(long, 'log', { i: 0, j: -1, side: null }).reason).toBe('too big');
    expect(check(long, 'log', { i: 1, j: 7, side: null }).reason).toBeNull();
  });

  it('puts a top piece on a float cell, one to a cell and none on the tiller\'s', () => {
    expect(reason('net', 1, 1)).toBeNull();
    expect(reason('lantern', 2, 0)).toBeNull();
    expect(reason('net', 3, 1)).toBe('no float');
    expect(reason('lantern', 0, 1)).toBe('taken');
    expect(reason('net', 1, 3)).toBe('tiller');
  });

  it('hangs a bumper on an outer side only, and keeps one tiller per raft', () => {
    expect(reason('bumper', 0, 0, 'left')).toBeNull();
    expect(reason('bumper', 1, 0, 'bow')).toBeNull();
    expect(reason('bumper', 1, 1, 'right')).toBe('inner edge');
    expect(reason('bumper', 0, 2, 'stern')).toBe('inner edge');
    expect(reason('bumper', 2, 0, 'right')).toBe('taken');
    expect(reason('bumper', 3, 0, 'right')).toBe('no float');
    expect(reason('bumper', 1, 3, 'stern')).toBe('tiller');
    expect(reason('tiller', 0, 3, 'stern')).toBe('one tiller');
    expect(check({ ...plan, tiller: null }, 'tiller', { i: 0, j: 3, side: 'stern' }).reason).toBeNull();
    expect(reason('bumper', 0, 0)).toBe('wrong slot');
    expect(reason('log', 3, 1, 'right')).toBe('wrong slot');
  });

  it('makes room: the oar goes back for a cell built astern of it, a bumper moves out for a cell built where it hangs', () => {
    const astern = check(plan, 'log', { i: 1, j: 4, side: null });
    expect(astern.moves.tiller).toEqual({ i: 1, j: 4 });
    const beside = check(plan, 'log', { i: 3, j: 0, side: null });
    expect(beside.moves.bumpers).toEqual([{ index: 0, i: 3, j: 0, side: 'right' }]);
    // A bumper with a cell beyond the new one has nowhere to go.
    const blocked = starterPlan([{ kind: 'bumper', i: 2, j: 0, side: 'right' }]);
    (blocked.cells as { i: number; j: number; kind: 'log' }[]).push({ i: 4, j: 0, kind: 'log' });
    expect(check(blocked, 'log', { i: 3, j: 0, side: null }).reason).toBe('bumper');
  });

  it('turns every piece the right way: a bumper faces out, the tiller astern, floats and top pieces square on their cell', () => {
    const p = starterPlan();
    expect(poseOf(p, { i: 3, j: 1, side: null })).toEqual({ x: 2, y: 0, z: -0.5, yaw: 0 });
    const right = slotAt(p, 'bumper', { i: 2, j: 1, side: 'right' });
    expect([right.x, right.z, right.yaw]).toEqual([1.5, -0.5, -PI / 2]);
    expect(slotAt(p, 'bumper', { i: 0, j: 0, side: 'left' }).yaw).toBe(PI / 2);
    expect(slotAt(p, 'bumper', { i: 1, j: 0, side: 'bow' }).yaw).toBe(0);
    const tiller = slotAt({ ...p, tiller: null }, 'tiller', { i: 1, j: 3, side: 'stern' });
    expect([tiller.x, tiller.z, tiller.yaw, tiller.valid]).toEqual([0, 2, PI, true]);
  });
});

describe('what may come off again (the post office\'s build screen)', () => {
  const plan = starterPlan([{ kind: 'bumper', i: 2, j: 0, side: 'right' }, { kind: 'net', i: 0, j: 1, side: null }]);
  const off = (piece: Parameters<typeof checkTakeOff>[1], i: number, j: number, side: Parameters<typeof checkTakeOff>[2]['side'] = null) =>
    checkTakeOff(plan, piece, { i, j, side });

  it('takes a fitting off its slot, and a bare cell whose going leaves the raft whole', () => {
    expect(off('bumper', 2, 0, 'right')).toEqual({ reason: null, tiller: null });
    expect(off('net', 0, 1)).toEqual({ reason: null, tiller: null });
    // A corner, and a cell of the bow row whose neighbours still hold through the row behind.
    expect(off('log', 0, 0).reason).toBeNull();
    expect(off('log', 1, 0).reason).toBeNull();
  });

  it('refuses what is not there, a cell with a fitting on it or hanging from it, and the tiller itself', () => {
    expect(off('barrel', 1, 1).reason).toBe('not there');
    expect(off('log', 5, 5).reason).toBe('not there');
    expect(off('lantern', 1, 1).reason).toBe('not there');
    expect(off('bumper', 2, 0, 'bow').reason).toBe('not there');
    expect(off('log', 1, 1, 'right').reason).toBe('not there');
    expect(off('log', 2, 0).reason).toBe('fitted');
    expect(off('log', 0, 1).reason).toBe('fitted');
    expect(off('tiller', 1, 3, 'stern').reason).toBe('tiller');
    expect(off('tiller', 0, 3, 'stern').reason).toBe('not there');
  });

  it('keeps every cell left holding to the tiller\'s, and never fewer than a raft needs', () => {
    // A line of three: its middle holds the ends together.
    const line: RaftPlan = { cells: [0, 1, 2, 3, 4].map((i) => ({ i, j: 0, kind: 'log' as const })), ci: 2, cj: 0, fittings: [], tiller: { i: 2, j: 0 } };
    expect(checkTakeOff(line, 'log', { i: 1, j: 0, side: null }).reason).toBe('split');
    expect(checkTakeOff(line, 'log', { i: 4, j: 0, side: null }).reason).toBeNull();
    const four: RaftPlan = { ...line, cells: line.cells.slice(0, 4) };
    expect(checkTakeOff(four, 'log', { i: 3, j: 0, side: null }).reason).toBe('too few');
    expect(DAMAGE.minCells).toBe(4);
  });

  it('brings the oar forward with the tiller\'s own cell, as building astern of it took the oar back', () => {
    const fwd = off('log', 1, 3);
    expect(fwd).toEqual({ reason: null, tiller: { i: 1, j: 2 } });
    // Undoing a cell built astern of the tiller puts the oar back where it was.
    const grown = check(plan, 'log', { i: 1, j: 4, side: null });
    expect(grown.moves.tiller).toEqual({ i: 1, j: 4 });
    const after: RaftPlan = { ...plan, cells: [...plan.cells, { i: 1, j: 4, kind: 'log' }], tiller: grown.moves.tiller };
    expect(checkTakeOff(after, 'log', { i: 1, j: 4, side: null })).toEqual({ reason: null, tiller: { i: 1, j: 3 } });
    // Not onto a deck with something on it, nor off a cell with none ahead of it.
    const netted = starterPlan([{ kind: 'net', i: 1, j: 2, side: null }]);
    expect(checkTakeOff(netted, 'log', { i: 1, j: 3, side: null }).reason).toBe('tiller');
    const stub: RaftPlan = { ...plan, cells: [...plan.cells, { i: 3, j: 3, kind: 'log' }, { i: 3, j: 2, kind: 'log' }], tiller: { i: 3, j: 3 } };
    expect(checkTakeOff(stub, 'log', { i: 3, j: 3, side: null }).reason).toBeNull();
    const alone: RaftPlan = { ...plan, cells: [...plan.cells, { i: 3, j: 0, kind: 'log' }], tiller: { i: 3, j: 0 } };
    expect(checkTakeOff(alone, 'log', { i: 3, j: 0, side: null }).reason).toBe('tiller');
  });

  it('poses what comes off where it is, and lists what is built in a cell, fittings first', () => {
    const slot = takeSlot(plan, 'bumper', { i: 2, j: 0, side: 'right' });
    expect([slot.x, slot.z, slot.valid, slot.reason]).toEqual([1.5, -1.5, true, null]);
    expect(takeSlot(plan, 'log', { i: 2, j: 0, side: null }).reason).toBe('fitted');
    expect(builtAt(plan, 2, 0).map((b) => b.piece)).toEqual(['bumper', 'log']);
    expect(builtAt(plan, 1, 3)).toEqual([{ piece: 'tiller', ref: { i: 1, j: 3, side: 'stern' } }, { piece: 'log', ref: { i: 1, j: 3, side: null } }]);
    expect(builtAt(plan, 7, 7)).toEqual([]);
  });

  it('finds the slot under a pointer: the cell for a float or top piece, the nearest side for an edge piece', () => {
    const p = starterPlan();
    expect(slotNear(p, 'log', { x: 2.1, z: -1.3 }, 0.9)).toEqual({ i: 3, j: 0, side: null });
    expect(slotNear(p, 'net', { x: -0.2, z: 0.2 }, 0.9)).toEqual({ i: 1, j: 2, side: null });
    expect(slotNear(p, 'bumper', { x: 1.45, z: -0.4 }, 0.9)).toEqual({ i: 2, j: 1, side: 'right' });
    expect(slotNear(p, 'log', { x: 9, z: 9 }, 0.9)).toBeNull();
  });
});

describe('the ghost: where a piece snaps from where the bear stands and looks', () => {
  const plan = starterPlan();

  it('picks the nearest valid slot in front of the bear', () => {
    // At the right edge of row 1, looking out: the cell beyond it.
    const out = findSlot(plan, 'log', { x: 1.3, z: -0.5 }, RIGHT)!;
    expect([out.i, out.j, out.valid]).toEqual([3, 1, true]);
    // At the bow edge, looking ahead: the cell ahead of it, not the one ahead of its neighbour.
    const ahead = findSlot(plan, 'barrel', { x: -0.9, z: -1.8 }, AHEAD)!;
    expect([ahead.i, ahead.j, ahead.valid]).toEqual([0, -1, true]);
    // At the left edge of row 3, looking out: astern of it is the tiller's way, ahead is out of reach of nothing.
    const left = findSlot(plan, 'deck', { x: -1.3, z: 1.4 }, LEFT)!;
    expect([left.i, left.j]).toEqual([-1, 3]);
    // A bumper hangs on the side the bear faces, and a net goes on the cell under its feet.
    const bumper = findSlot(plan, 'bumper', { x: 1.3, z: 0.5 }, RIGHT)!;
    expect([bumper.i, bumper.j, bumper.side, bumper.yaw]).toEqual([2, 2, 'right', -PI / 2]);
    // A net goes on the cell ahead of the bear, or the one under its feet when there is only water ahead.
    const net = findSlot(plan, 'net', { x: 0.1, z: -0.4 }, RIGHT)!;
    expect([net.i, net.j, net.valid]).toEqual([2, 1, true]);
    const edge = findSlot(plan, 'net', { x: 1.2, z: -0.4 }, RIGHT)!;
    expect([edge.i, edge.j, edge.valid]).toEqual([2, 1, true]);
  });

  it('shows the best refused slot when nothing in reach is valid, and nothing when nothing is in reach', () => {
    // In the middle of the raft holding a log: every cell in reach is taken.
    const middle = findSlot(plan, 'log', { x: 0, z: 0 }, RIGHT)!;
    expect(middle.valid).toBe(false);
    expect(middle.reason).toBe('occupied');
    expect(findSlot(plan, 'tiller', { x: 0, z: 1.7 }, PI)!.reason).toBe('one tiller');
    expect(findSlot(plan, 'log', { x: 6, z: 0 }, RIGHT)).toBeNull();
  });
});

/** Steps `world` `ticks` times, reading the raft's wear after each step; returns every knock. */
function knocks(world: World, raft: Raft, ticks: number): Knock[] {
  const wear = new Wear(raft.pieces.length);
  const before = emptyMotion();
  const out: Knock[] = [];
  for (let t = 0; t < ticks; t++) {
    motionOf(raft.body, before);
    const contacts = raft.contacts;
    const from = out.length;
    world.step();
    wear.read(world, contacts, before, raft.hp, out);
    for (const k of out.slice(from)) if (k.contact >= 0) raft.absorb(contacts[k.contact].collider, k.absorbed);
  }
  return out;
}

describe('building a piece in', () => {
  it('grows the grid on any side and keeps every cell where it was', () => {
    const world = space();
    const raft = new Raft(world, STARTER, { x: 0, y: 0, z: 0, yaw: 0 });
    const before = raft.hull.cells.map((c) => [c.i, c.j, c.x, c.z]);
    const placed = raft.place('barrel', PIECES.barrel.hp, { i: -1, j: 0, side: null })!;
    expect(placed.regrid).not.toBeNull();
    expect([raft.i0, raft.j0, raft.cols, raft.rows]).toEqual([-1, 0, 4, 4]);
    for (const [i, j, x, z] of before) expect(raft.hull.cells.find((c) => c.i === i && c.j === j)).toMatchObject({ x, z });
    expect(raft.hull.cells.find((c) => c.i === -1 && c.j === 0)).toMatchObject({ kind: 'barrel', x: -2, z: -1.5 });
    // Every old slot moved one along, and HP went with its cell.
    expect(Array.from(placed.regrid!)).toEqual([1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15]);
    expect(raft.hp[raft.slot(-1, 0)]).toBe(PIECES.barrel.hp);
    expect(raft.hp[raft.slot(1, 1)]).toBe(PIECES.log.hp);
    expect(raft.place('log', 60, { i: 1, j: -1, side: null })!.regrid).not.toBeNull();
    expect([raft.i0, raft.j0, raft.cols, raft.rows, raft.hull.cells.length]).toEqual([-1, -1, 4, 5, 14]);
    world.free();
  });

  it('keeps the raft\'s pose and motion: every point moves on as it was moving', () => {
    const world = space();
    const raft = new Raft(world, STARTER, { x: 3, y: 0.2, z: -4, yaw: 0.7 });
    raft.body.setLinvel({ x: 1.2, y: 0, z: -0.8 }, true);
    raft.body.setAngvel({ x: 0, y: 0.4, z: 0 }, true);
    const pointVel = (px: number, pz: number) => {
      const v = raft.body.linvel(), w = raft.body.angvel(), c = raft.body.worldCom();
      const rx = px - c.x, ry = 0.2 - c.y, rz = pz - c.z;
      return { x: v.x + w.y * rz - w.z * ry, z: v.z + w.x * ry - w.y * rx };
    };
    const t0 = raft.body.translation(), q0 = raft.body.rotation(), w0 = raft.body.angvel();
    const v0 = pointVel(3, -4);
    const mass0 = raft.body.mass();
    expect(raft.place('log', 60, { i: 3, j: 2, side: null })).not.toBeNull();
    // Rapier keeps masses in single precision.
    expect(raft.body.mass()).toBeCloseTo(mass0 + pieceMass(PIECES.log), 2);
    expect(raft.body.translation()).toEqual(t0);
    expect(raft.body.rotation()).toEqual(q0);
    expect(raft.body.angvel()).toEqual(w0);
    // To Rapier's single precision.
    const v1 = pointVel(3, -4);
    expect(v1.x).toBeCloseTo(v0.x, 5);
    expect(v1.z).toBeCloseTo(v0.z, 5);
    world.free();
  });

  it('refuses a slot it may not take and changes nothing', () => {
    const world = space();
    const raft = new Raft(world, STARTER, { x: 0, y: 0, z: 0, yaw: 0 });
    const mass = raft.body.mass();
    expect(raft.place('log', 60, { i: 1, j: 1, side: null })).toBeNull();
    expect(raft.place('log', 60, { i: 5, j: 1, side: null })).toBeNull();
    expect(raft.place('net', 30, { i: 3, j: 1, side: null })).toBeNull();
    expect(raft.place('bumper', 60, { i: 1, j: 1, side: 'left' })).toBeNull();
    expect(raft.place('tiller', 80, { i: 0, j: 3, side: 'stern' })).toBeNull();
    expect(raft.body.mass()).toBe(mass);
    expect(raft.hull.cells.length).toBe(12);
    world.free();
  });

  it('keeps the HP a worn piece comes with', () => {
    const world = space();
    const raft = new Raft(world, STARTER, { x: 0, y: 0, z: 0, yaw: 0 });
    raft.place('log', 22.5, { i: 3, j: 0, side: null });
    raft.place('bumper', 41, { i: 3, j: 0, side: 'right' });
    expect(raft.hp[raft.slot(3, 0)]).toBe(22.5);
    expect(raft.fittings.find((f) => f.kind === 'bumper')!.hp).toBe(41);
    // A cell broken off a grown raft floats off from where it was, and keeps its HP for building in again.
    raft.place('log', 50, { i: -1, j: 0, side: null });
    raft.hp[raft.slot(-1, 0)] = 0;
    const off = raft.breakOff(raft.broken())!;
    const loose = Loose.brokenOff(world, 0, off.fragments[0], raft.body, motionOf(raft.body, emptyMotion()), -1);
    expect(loose.hull.cells[0]).toMatchObject({ i: -1, j: 0, x: -2, z: -1.5 });
    expect(loose.hp[0]).toBeCloseTo(DAMAGE.looseHp * PIECES.log.hp, 9);
    world.free();
  });

  it('takes the oar back to the new stern, and moves a bumper out of the new cell\'s way', () => {
    const world = space();
    const raft = new Raft(world, STARTER, { x: 0, y: 0, z: 0, yaw: 0 });
    expect(raft.tiller.post).toEqual({ x: 0, z: 2 });
    raft.place('log', 60, { i: 1, j: 4, side: null });
    expect(raft.tiller.post).toEqual({ x: 0, z: 3 });
    expect(raft.plan().tiller).toEqual({ i: 1, j: 4 });
    raft.place('bumper', 60, { i: 2, j: 1, side: 'right' });
    raft.place('log', 60, { i: 3, j: 1, side: null });
    expect(raft.fittings.map((f) => [f.kind, f.i, f.j, f.side])).toEqual([['bumper', 3, 1, 'right']]);
    world.free();
  });

  it('weighs what the pieces weigh: fittings as dead weight on the deck', () => {
    const world = space();
    const raft = new Raft(world, STARTER, { x: 0, y: 0, z: 0, yaw: 0 });
    const mass = raft.mass;
    raft.place('net', 30, { i: 0, j: 0, side: null });
    raft.place('lantern', 20, { i: 2, j: 0, side: null });
    raft.place('bumper', 60, { i: 0, j: 1, side: 'left' });
    expect(raft.mass).toBeCloseTo(mass + massOf('net') + massOf('lantern') + massOf('bumper'), 9);
    expect(massOf('lantern')).toBeCloseTo(5, 9);
    expect(massOf('bumper')).toBe(10);
    expect(massOf('tiller')).toBe(15);
    expect(FITTINGS.tiller.hp).toBe(80);
    expect(raft.nets).toEqual([raft.slot(0, 0)]);
    world.free();
  });
});

describe('a bumper', () => {
  /** The starter raft running sideways at 4 m/s into a wall that only its right cell of row 1 meets. */
  const ram = (bumper: boolean) => {
    const world = space();
    const raft = new Raft(world, STARTER, { x: 0, y: 0, z: 0, yaw: 0 });
    if (bumper) raft.place('bumper', 60, { i: 2, j: 1, side: 'right' });
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 1, 0.4).setTranslation(2.6, -0.2, -0.5));
    raft.body.setLinvel({ x: 4, y: 0, z: 0 }, true);
    const hp = raft.hp[raft.slot(2, 1)];
    const all = knocks(world, raft, 40);
    const lost = hp - raft.hp[raft.slot(2, 1)];
    const tyre = raft.fittings.find((f) => f.kind === 'bumper')?.hp ?? null;
    world.free();
    return { all, lost, tyre };
  };

  it('halves the HP a knock costs its cell, and its tyre takes the rest', () => {
    const bare = ram(false), padded = ram(true);
    expect(bare.all.length).toBeGreaterThan(0);
    expect(bare.lost).toBeCloseTo(impactDamage(4), 0);
    expect(padded.lost).toBeCloseTo(bare.lost * DAMAGE.bumper, 0);
    expect(padded.tyre).toBeCloseTo(60 - bare.lost * (1 - DAMAGE.bumper), 0);
  });
});

/** The deck's height above the water at (x, z) in the raft's frame, over a second. */
function deckAbove(sim: Sim, x: number, z: number): number {
  let sum = 0;
  const n = 50;
  const s = emptySample(), at = { x: 0, y: 0, z: 0 };
  for (let k = 0; k < n; k++) {
    sim.step(NEUTRAL);
    const r = sim.snapshot().raft;
    rotate({ x: r.q[0], y: r.q[1], z: r.q[2], w: r.q[3] }, x, 0, z, at);
    sim.river.sample(r.p[0] + at.x, r.p[2] + at.z, s);
    sum += r.p[1] + at.y - s.surfaceY;
  }
  return sum / n;
}

/** A scenario's raft settled, then two cells of `piece` built on its right side and settled again. */
async function sideBuilt(scenario: string, piece: 'log' | 'barrel' | 'deck') {
  const sim = await Sim.create({ seed: 1, scenario });
  for (let t = 0; t < ticksFor(6); t++) sim.step(NEUTRAL);
  const before = { edge: deckAbove(sim, 1.5, 0), mass: sim.observe().raft.mass };
  expect(sim.place(piece, PIECES[piece].hp, { i: 3, j: 1, side: null })).not.toBeNull();
  expect(sim.place(piece, PIECES[piece].hp, { i: 3, j: 2, side: null })).not.toBeNull();
  for (let t = 0; t < ticksFor(8); t++) sim.step(NEUTRAL);
  const after = { edge: deckAbove(sim, 1.5, 0), mass: sim.observe().raft.mass };
  sim.dispose();
  return { before, after };
}

describe('what each piece does on the water', () => {
  it('a log bundle at a side lifts the deck there and adds its weight', async () => {
    const logs = await sideBuilt('planks', 'log');
    expect(logs.after.edge).toBeGreaterThan(logs.before.edge + 0.02);
    expect(logs.after.mass - logs.before.mass).toBeCloseTo(2 * pieceMass(PIECES.log), 6);
  });

  it('a barrel lifts more for its weight than a log', async () => {
    const logs = await sideBuilt('planks', 'log');
    const barrels = await sideBuilt('planks', 'barrel');
    expect(barrels.after.mass - barrels.before.mass).toBeCloseTo(2 * pieceMass(PIECES.barrel), 6);
    expect(barrels.after.mass - barrels.before.mass).toBeLessThan(logs.after.mass - logs.before.mass);
    expect(barrels.after.edge).toBeGreaterThan(logs.after.edge + 0.01);
  });

  it('a plank deck only adds weight: the side it is built on sinks', async () => {
    const planks = await sideBuilt('drift', 'deck');
    expect(planks.after.mass - planks.before.mass).toBeCloseTo(2 * pieceMass(PIECES.deck), 6);
    expect(planks.after.edge).toBeLessThan(planks.before.edge - 0.005);
  });
});
