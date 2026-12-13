// The run's course as the HUD's river strip draws it: where the run finishes, its stretches, and the marks along it
// (the post office, docks, landings, falls, the harbour). Read from the river and the run's scenario; the finish line
// is the sim's own (src/sim/post/map.ts finishLine).
import type { SimEvent } from '../sim/core/events.ts';
import type { RiverField } from '../sim/river/field.ts';
import { finishLine } from '../sim/post/map.ts';
import { generatedRiver } from '../sim/river/generate.ts';
import { SCENARIOS } from '../sim/scenarios/index.ts';

export type MarkKind = 'office' | 'dock' | 'landing' | 'harbour' | 'falls';

export interface Course {
  river: RiverField;
  /** m along the river where the run counts as finished. */
  finish: number;
  /** Stretches as shares of the finish (0–1), for the strip's shading; none on a hand-made river. */
  stretches: { from: number; to: number }[];
  marks: { at: number; kind: MarkKind }[];
}

/** What a run shows of itself: the sim, or a stand-in on the HUD's development page. */
export interface RunInfo {
  seed: number;
  scenario: string;
  river: RiverField;
  /** The run's event log (the sim's), for the HUD's notes of what happened (ui/toasts.ts). */
  events?: { readonly all: readonly SimEvent[] };
}

export function courseOf(run: RunInfo): Course {
  const river = run.river;
  const handMade = SCENARIOS[run.scenario]?.river !== undefined;
  const generated = handMade ? null : generatedRiver(run.seed);
  // A stand-in river that is not the seed's (the development page) falls back to the hand-made rule.
  const gen = generated && generated.river === river ? generated : null;
  const finish = Math.max(1, finishLine(river, gen));
  const share = (s: number) => Math.max(0, Math.min(1, s / finish));
  const stretches = gen ? gen.stretches.map((st) => ({ from: share(st.s0), to: share(st.s1) })) : [];
  const marks: Course['marks'] = [{ at: 0, kind: 'office' }];
  for (const d of river.docks) {
    marks.push({ at: share(d.s), kind: d.kind === 'harbour' ? 'harbour' : d.kind === 'post' ? 'landing' : 'dock' });
  }
  if (!river.docks.some((d) => d.kind === 'harbour')) marks.push({ at: 1, kind: 'harbour' });
  for (const f of river.falls) if (f.s < finish) marks.push({ at: share(f.s), kind: 'falls' });
  return { river, finish, stretches, marks };
}
