// The post office's build screen (InputFrame.build, docs/GAME-DESIGN.md §2): a piece built from the pile through the
// screen makes the same raft as one built by paw, a refused slot is refused for the same reason, a piece taken off
// goes back on the pile and leaves the raft whole, and a run that used the screen replays to its hash.
import { describe, expect, it } from 'vitest';
import { createBot } from './bots/index.ts';
import { Rng } from './core/rng.ts';
import { ticksFor } from './core/time.ts';
import { BTN, type BuildAction, CHOICE, type InputFrame, NEUTRAL } from './input.ts';
import { builtAt, check, type RaftPlan, SIDES, type Side } from './raft/build.ts';
import { Player, Recorder } from './replay.ts';
import type { BuildPiece } from './rules/pieces.ts';
import { DAMAGE } from './rules/raft.ts';
import { Sim } from './sim.ts';

const PIECES: readonly BuildPiece[] = ['log', 'barrel', 'deck', 'iron', 'tiller', 'net', 'bumper', 'lantern', 'mast', 'anchor'];

const place = (piece: BuildPiece, i: number, j: number, side: Side | null = null): BuildAction => ({ op: 'place', piece, i, j, side });
const take = (piece: BuildPiece, i: number, j: number, side: Side | null = null): BuildAction => ({ op: 'take', piece, i, j, side });

/** One tick of `input`; returns the events it made. */
function step(sim: Sim, input: InputFrame) {
  const from = sim.events.all.length;
  sim.step(input);
  return sim.events.all.slice(from);
}

/** One tick carrying `build`; returns the events it made. */
function act(sim: Sim, build: BuildAction, input: InputFrame = NEUTRAL) {
  return step(sim, { ...input, build });
}

/** Steps `n` ticks of `input`. */
function run(sim: Sim, n: number, input: InputFrame = NEUTRAL): void {
  for (let k = 0; k < n && !sim.outcome; k++) sim.step(input);
}

/** What the raft is, as the rules, the renderer and the water see it, wherever it lies. */
function hull(sim: Sim) {
  const snap = sim.snapshot();
  const obs = sim.observe();
  return {
    plan: sim.buildPlan(),
    cells: snap.raft.cells,
    nets: snap.raft.nets,
    fittings: snap.raft.fittings.map((f) => ({ ...f })),
    tiller: { x: snap.tiller.x, z: snap.tiller.z },
    displacement: obs.raft.displacement,
    beam: obs.raft.beam,
    length: obs.raft.length,
  };
}

/** Whether every cell holds to the tiller's through its neighbours, the tiller on a stern edge, with cells enough. */
function whole(plan: RaftPlan): boolean {
  const t = plan.tiller!;
  const has = (i: number, j: number) => plan.cells.some((c) => c.i === i && c.j === j);
  if (!has(t.i, t.j) || has(t.i, t.j + 1) || plan.cells.length < DAMAGE.minCells) return false;
  const seen = new Set([`${t.i},${t.j}`]);
  const todo = [t];
  while (todo.length) {
    const c = todo.pop()!;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = { i: c.i + di, j: c.j + dj };
      if (has(n.i, n.j) && !seen.has(`${n.i},${n.j}`)) {
        seen.add(`${n.i},${n.j}`);
        todo.push(n);
      }
    }
  }
  return seen.size === plan.cells.length;
}

describe('the build screen builds as the paws do', () => {
  it('a piece built through the screen makes the same raft as the same piece built by paw in that slot', async () => {
    // By paw: the helmsman's post office routine builds the pile in, one log at a time.
    const paw = await Sim.create({ seed: 7 });
    const bot = createBot('helmsman', 7);
    const built: { tick: number; i: number; j: number }[] = [];
    while (built.length < 6 && paw.tick < ticksFor(60)) {
      const tick = paw.tick;
      for (const e of step(paw, bot.next(paw.observe()))) if (e.type === 'build') built.push({ tick, i: e.i as number, j: e.j as number });
    }
    expect(built.length).toBe(6);
    // By the screen: the same logs into the same slots on the same ticks, the bear standing on the jetty.
    const screen = await Sim.create({ seed: 7 });
    for (const b of built) {
      run(screen, b.tick - screen.tick);
      const said = act(screen, place('log', b.i, b.j));
      expect(said.map((e) => e.type)).toEqual(['take', 'build']);
    }
    run(screen, paw.tick - screen.tick);
    expect(screen.tick).toBe(paw.tick);
    expect(hull(screen)).toEqual(hull(paw));
    expect(screen.pile()).toEqual(paw.pile());
    paw.dispose();
    screen.dispose();
  });

  it('fittings too: the same raft as the scripted build, which builds through the paws\' own place()', async () => {
    const scripted = await Sim.create({ seed: 1, scenario: 'slipway-build' });
    const screen = await Sim.create({ seed: 1, scenario: 'slipway' });
    const steps: [number, BuildAction][] = [
      [2, place('log', 2, 0)], [4, place('log', 2, 1)], [6, place('barrel', 3, 0)], [8, place('barrel', 3, 1)],
      [10, place('deck', 0, -1)], [12, place('log', 1, -1)], [14, place('net', 1, 0)], [16, place('bumper', 3, 0, 'right')],
      [18, place('lantern', 3, 1)],
    ];
    for (const [t, build] of steps) {
      run(screen, ticksFor(t) - screen.tick);
      act(screen, build);
    }
    run(screen, ticksFor(20) - screen.tick);
    run(scripted, ticksFor(20));
    expect(hull(screen)).toEqual(hull(scripted));
    expect(screen.pile()).toEqual(scripted.pile());
    // The worn log among them kept its HP, as it does by paw.
    expect(hull(screen).cells.some((c) => c.hp < 1)).toBe(true);
    expect(screen.snapshot().raft.p).toEqual(scripted.snapshot().raft.p);
    scripted.dispose();
    screen.dispose();
  });

  it('refuses a slot the paws may not build in for the same reason, and changes nothing', async () => {
    const sim = await Sim.create({ seed: 3 });
    const twin = await Sim.create({ seed: 3 });
    run(sim, 10);
    run(twin, 10);
    const plan = sim.buildPlan();
    expect(plan.jetty).toBe(-1);
    const seen = new Set<string>();
    for (const piece of PIECES) {
      for (let j = -3; j <= 3; j++) {
        for (let i = -2; i <= 4; i++) {
          for (const side of [null, ...SIDES]) {
            const rules = check(plan, piece, { i, j, side }).reason;
            const verdict = sim.buildCheck(place(piece, i, j, side));
            if (rules) {
              expect(verdict.reason).toBe(rules);
              seen.add(rules);
            } else {
              // What the rules allow, the run allows too, given a piece of the kind on the pile (logs only, here).
              expect(verdict.reason).toBe(piece === 'log' ? null : 'none left');
            }
          }
        }
      }
    }
    expect([...seen].sort()).toEqual(['apart', 'inner edge', 'jetty', 'no float', 'occupied', 'one tiller', 'tiller', 'wrong slot'].sort());
    // Sent, each is refused with the rules' reason, and the run goes on as if nothing was sent.
    for (const [build, why] of [
      [place('log', 1, 0), 'occupied'], [place('log', -1, 0), 'jetty'], [place('log', 4, 4), 'apart'],
      [place('bumper', 1, 1, 'stern'), 'tiller'], [place('barrel', 3, 0), 'none left'], [take('tiller', 1, 1, 'stern'), 'tiller'],
      [take('barrel', 0, 0), 'not there'],
    ] as const) {
      const said = act(sim, build);
      expect(said).toEqual([{ tick: sim.tick - 1, type: 'refused', ...build, why }]);
      twin.step(NEUTRAL);
    }
    run(sim, 50);
    run(twin, 50);
    expect(sim.hash()).toBe(twin.hash());
    sim.dispose();
    twin.dispose();
  });

  it('builds nothing once the raft is launched, nor where there is no slipway', async () => {
    const sim = await Sim.create({ seed: 2 });
    run(sim, 5);
    expect(sim.launch()).toBe(true);
    expect(act(sim, place('log', 1, -1))[0]).toMatchObject({ type: 'refused', why: 'closed' });
    const drift = await Sim.create({ seed: 2, scenario: 'drift' });
    expect(drift.buildCheck(take('log', 0, 0)).reason).toBe('closed');
    sim.dispose();
    drift.dispose();
  });
});

describe('taking a piece off at the post office', () => {
  it('lays it back on the pile as it is, and the raft carries on whole', async () => {
    const sim = await Sim.create({ seed: 5 });
    run(sim, 10);
    const start = hull(sim);
    act(sim, place('log', 1, -1));
    act(sim, place('log', 0, -1));
    expect(sim.pile().length).toBe(4);
    const said = act(sim, take('log', 1, -1));
    expect(said.map((e) => e.type)).toEqual(['unbuild', 'put']);
    expect(said[0]).toMatchObject({ piece: 'log', i: 1, j: -1, hp: 60, cells: 7 });
    expect(sim.pile().length).toBe(5);
    act(sim, take('log', 0, -1));
    run(sim, 100);
    // Back where it started: the same cells, the oar where it was, the pile whole again.
    expect(hull(sim)).toEqual(start);
    expect(sim.pile().map((p) => p.piece)).toEqual(['log', 'log', 'log', 'log', 'log', 'log']);
    sim.dispose();
  });

  it('brings the oar forward when the tiller\'s own cell comes off, and refuses what would leave the raft in pieces', async () => {
    const sim = await Sim.create({ seed: 5 });
    run(sim, 10);
    act(sim, place('log', 0, -1));
    act(sim, place('log', 1, -1));
    const z = sim.snapshot().tiller.z;
    expect(sim.buildPlan().tiller).toEqual({ i: 1, j: 1 });
    expect(act(sim, take('log', 1, 1)).map((e) => e.type)).toEqual(['unbuild', 'put']);
    expect(sim.buildPlan().tiller).toEqual({ i: 1, j: 0 });
    expect(sim.snapshot().tiller.z).toBeCloseTo(z - 1, 9);
    expect(whole(sim.buildPlan())).toBe(true);
    expect(sim.buildCheck(take('tiller', 1, 0, 'stern')).reason).toBe('tiller');
    // The tiller's cell now holds (2, 0) and (2, 1) to the raft, and (0, 0) holds (0, 1).
    expect(act(sim, take('log', 1, 0))[0]).toMatchObject({ type: 'refused', why: 'split' });
    expect(act(sim, take('log', 0, 0))[0]).toMatchObject({ type: 'refused', why: 'split' });
    act(sim, take('log', 0, 1));
    act(sim, take('log', 2, 1));
    act(sim, take('log', 0, -1));
    expect(sim.buildPlan().cells.length).toBe(4);
    expect(act(sim, take('log', 2, 0))[0]).toMatchObject({ type: 'refused', why: 'too few' });
    expect(whole(sim.buildPlan())).toBe(true);
    run(sim, 200);
    expect(sim.outcome).toBeNull();
    sim.dispose();
  });

  it('takes a fitting off before its cell, and nothing from under a package or the bear', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'slipway' });
    run(sim, 10);
    act(sim, place('log', 2, 0));
    act(sim, place('log', 2, 1));
    act(sim, place('net', 2, 0));
    expect(act(sim, take('log', 2, 0))[0]).toMatchObject({ type: 'refused', why: 'fitted' });
    expect(act(sim, take('net', 2, 0)).map((e) => e.type)).toEqual(['unbuild', 'put']);
    expect(act(sim, take('log', 2, 0)).map((e) => e.type)).toEqual(['unbuild', 'put']);
    // The bear stands on the raft in this scenario: walk it onto a cell's middle, then that cell will not come off.
    act(sim, place('log', 2, 0));
    run(sim, 12, { ...NEUTRAL, mx: 0.4 });
    run(sim, 60);
    const bear = sim.observe().bear;
    const plan = sim.buildPlan();
    const under = { i: Math.round(bear.x / 1 + plan.ci), j: Math.round(bear.z / 1 + plan.cj) };
    expect(under).toEqual({ i: 1, j: 0 });
    expect(sim.buildCheck(take('log', 1, 0)).reason).toBe('bear');
    expect(sim.buildCheck(take('log', 0, 0)).reason).toBeNull();
    sim.dispose();
    // A package on the deck: its cell stays.
    const office = await Sim.create({ seed: 4 });
    run(office, 5);
    office.step({ ...NEUTRAL, choice: CHOICE.CONTRACT });
    run(office, 100);
    const pkg = office.observe().cargo.find((c) => c.where === 'aboard' && c.deck);
    expect(pkg).toBeDefined();
    const p = office.buildPlan();
    const cell = { i: Math.round(pkg!.deck!.x + p.ci), j: Math.round(pkg!.deck!.z + p.cj) };
    act(office, place('log', 0, -1));
    act(office, place('log', 1, -1));
    act(office, place('log', 2, -1));
    expect(office.buildCheck(take('log', cell.i, cell.j)).reason).toBe('cargo');
    office.dispose();
  });

  it('keeps the raft whole and every piece accounted for, whatever is built and taken off', async () => {
    const sim = await Sim.create({ seed: 1, scenario: 'slipway' });
    run(sim, 10);
    const rng = new Rng(11, 'buildscreen');
    const count = () => sim.buildPlan().cells.length + sim.buildPlan().fittings.length + sim.pile().length;
    const pieces = count();
    let went = 0, refused = 0;
    for (let k = 0; k < 400; k++) {
      const plan = sim.buildPlan();
      let build: BuildAction;
      if (rng.chance(0.5) && sim.pile().length) {
        const pile = sim.pile();
        const piece = pile[rng.int(0, pile.length - 1)].piece;
        const sides: (Side | null)[] = piece === 'bumper' ? [...SIDES] : [null];
        // Mostly beside or on a cell of the raft, where a piece may well go; now and then anywhere near it.
        const c = plan.cells[rng.int(0, plan.cells.length - 1)];
        const [di, dj] = rng.chance(0.2) ? [rng.int(-3, 3), rng.int(-3, 3)] : [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]][rng.int(0, 4)];
        build = place(piece, c.i + di, c.j + dj, sides[rng.int(0, sides.length - 1)]);
      } else {
        const c = plan.cells[rng.int(0, plan.cells.length - 1)];
        const here = builtAt(plan, c.i, c.j);
        const b = here[rng.int(0, here.length - 1)];
        build = { op: 'take', piece: b.piece, ...b.ref };
      }
      const said = act(sim, build);
      if (said.some((e) => e.type === 'refused')) refused++;
      else went++;
      expect(whole(sim.buildPlan())).toBe(true);
      expect(count()).toBe(pieces);
    }
    expect(went).toBeGreaterThan(40);
    expect(refused).toBeGreaterThan(40);
    run(sim, 100);
    expect(sim.outcome).toBeNull();
    sim.dispose();
  });
});

describe('a run that used the build screen', () => {
  it('records its builds in the replay and plays back to the same hash', async () => {
    const sim = await Sim.create({ seed: 6 });
    const rec = new Recorder(sim.seed, sim.scenario, sim.unlocks);
    const builds = new Map<number, BuildAction>([
      [20, place('log', 0, -1)], [21, place('log', 1, -1)], [40, place('log', 2, -1)], [41, place('barrel', 0, -2)],
      [60, take('log', 1, -1)], [80, place('log', 1, -1)], [100, take('log', 1, 1)], [120, place('log', 1, 2)],
      [140, place('log', 0, -2)], [141, place('log', 0, -2)],
    ]);
    const hashes: string[] = [];
    for (let k = 0; k < 400; k++) {
      const input: InputFrame = { ...NEUTRAL, mx: k > 200 && k < 260 ? 0.6 : 0, buttons: k === 300 ? BTN.JUMP : 0 };
      const build = builds.get(k);
      if (build) input.build = build;
      rec.push(input);
      sim.step(input);
      if (sim.tick % 50 === 0) hashes.push(sim.hash());
    }
    // Refused: a barrel (none on this pile), a cell apart from the raft once the tiller's cell came off, and one built.
    expect(sim.events.all.filter((e) => e.type === 'build').length).toBe(5);
    expect(sim.events.all.filter((e) => e.type === 'unbuild').length).toBe(2);
    expect(sim.events.all.filter((e) => e.type === 'refused').map((e) => e.why)).toEqual(['none left', 'apart', 'occupied']);
    const replay = JSON.parse(JSON.stringify(rec.replay()));
    const again = await Sim.create({ seed: replay.seed, scenario: replay.scenario, unlocks: replay.unlocks });
    const player = new Player(replay);
    const replayed: string[] = [];
    for (let k = 0; k < replay.ticks; k++) {
      again.step(player.next());
      if (again.tick % 50 === 0) replayed.push(again.hash());
    }
    expect(replayed).toEqual(hashes);
    expect(again.hash()).toBe(sim.hash());
    expect(again.buildPlan()).toEqual(sim.buildPlan());
    sim.dispose();
    again.dispose();
  });
});
