// Where the water is drawn: a ribbon along the river's centreline, carried on past both ends so it never stops in
// view, cut into chunks along the river. The field texture, the water's mesh, the terrain's banks and the props all
// place themselves with these, so they agree to the centimetre.
import type { RiverField } from '../../sim/river/field.ts';

/** m the ribbon runs on past both ends of the river, so the water does not stop in view. */
export const EXTEND_UP = 120;
export const EXTEND_DOWN = 480;
/** m the water reaches past the channel's edge, under the bank, so the shore is where the terrain meets it. */
export const SKIRT = 1.6;
/** m of river per chunk: one mesh, one layer of the field texture, culled as a whole. */
export const CHUNK_LENGTH = 48;

/** The centreline at s, carried straight on past the river's ends along their tangents. */
export function extendedCentre(river: RiverField, s: number): { x: number; z: number; tx: number; tz: number } {
  const clamped = Math.max(0, Math.min(river.length, s));
  const c = river.centre(clamped);
  const over = s - clamped;
  return { x: c.x + c.tx * over, z: c.z + c.tz * over, tx: c.tx, tz: c.tz };
}

/** The half width at s, held at the ends' widths past them. */
export function extendedHalfWidth(river: RiverField, s: number): number {
  return river.halfWidth(Math.max(0, Math.min(river.length, s)));
}

export interface RibbonLayout {
  /** s where the first chunk starts (negative: upstream of the river's start). */
  s0: number;
  chunks: number;
  /** m across the field covers either side of the centreline: the widest half width plus the skirt. */
  halfSpan: number;
}

export function ribbonLayout(river: RiverField): RibbonLayout {
  const s0 = -EXTEND_UP;
  const chunks = Math.ceil((river.length + EXTEND_UP + EXTEND_DOWN) / CHUNK_LENGTH);
  let widest = 0;
  for (let s = 0; s <= river.length; s += 2) widest = Math.max(widest, river.halfWidth(s));
  return { s0, chunks, halfSpan: widest + SKIRT + 0.5 };
}
