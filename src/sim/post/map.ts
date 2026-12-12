// The run laid along its river (docs/GAME-DESIGN.md §2): the post office's pool, the stretches, the landings between
// them and the harbour's bay. The run's phase is the section the raft is in, once it has left the post office.
import type { RiverField } from '../river/field.ts';
import type { GeneratedRiver } from '../river/generate.ts';
import { RUN } from '../rules/run.ts';

export type SectionKind = 'office' | 'stretch' | 'landing' | 'harbour';

export interface Section {
  kind: SectionKind;
  /** Which stretch (0 for the first), which landing (0 after the first stretch); 0 for the office and the harbour. */
  index: number;
  /** m along the river where it starts and ends. */
  s0: number;
  s1: number;
}

/** A generated river's sections in order; a hand-made river is one stretch its whole length. */
export function runSections(generated: GeneratedRiver | null, length: number): Section[] {
  if (!generated || generated.stretches.length === 0) return [{ kind: 'stretch', index: 0, s0: 0, s1: length }];
  const st = generated.stretches;
  const out: Section[] = [{ kind: 'office', index: 0, s0: 0, s1: st[0].s0 }];
  for (let k = 0; k < st.length; k++) {
    out.push({ kind: 'stretch', index: k, s0: st[k].s0, s1: st[k].s1 });
    if (k < st.length - 1) out.push({ kind: 'landing', index: k, s0: st[k].s1, s1: st[k + 1].s0 });
  }
  out.push({ kind: 'harbour', index: 0, s0: generated.harbour, s1: length });
  return out;
}

/** The section at `s` (m along the river): the last that starts at or before it. */
export function sectionAt(sections: readonly Section[], s: number): Section {
  let at = sections[0];
  for (const sec of sections) {
    if (sec.s0 <= s) at = sec;
    else break;
  }
  return at;
}

/** Where the post office's pool ends: past it a raft that started afloat in the pool has left the post office. */
export function officeEnd(sections: readonly Section[]): number {
  return sections[0].kind === 'office' ? sections[0].s1 : 0;
}

/**
 * Where arriving counts (m along the river): past the harbour's pier, so the last deliveries can be made there (by
 * throw, or moored, which arrives once nothing more is owed there); on a hand-made river, near its end. The HUD's
 * river strip draws the same line (ui/course.ts).
 */
export function finishLine(river: RiverField, generated: GeneratedRiver | null): number {
  if (!generated) return river.length - RUN.finishMargin;
  const pier = river.docks.find((k) => k.kind === 'harbour');
  return pier ? Math.min(river.length - RUN.finishMargin, pier.s + pier.length / 2 + RUN.pastPier) : generated.harbour + RUN.harbourIn;
}
