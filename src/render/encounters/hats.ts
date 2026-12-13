// The other bears' hats (render/encounters): the trader's straw sun hat and the toll keeper's peaked cap, worn over
// the bear's helmet on its head bone (BearView.wear), the helmet painted in the bear's fur under them. Built in
// metres standing on the helmet's rim, +y up and +z the way the bear faces. The helmet is about 0.36 m across and
// 0.19 m tall, its ears poking out at the sides, so the crowns clear 0.21 m.
import type { BufferGeometry } from 'three';
import { CylinderGeometry } from 'three';
import { Parts, type Rgb } from './shapes.ts';

export type HatKind = 'straw' | 'cap';

const STRAW: Rgb = [0.95, 0.81, 0.47];
const STRAW_SHADE: Rgb = [0.86, 0.69, 0.36];
const RIBBON: Rgb = [0.82, 0.2, 0.15];
const NAVY: Rgb = [0.17, 0.23, 0.5];
const PEAK: Rgb = [0.09, 0.1, 0.16];
const GOLD: Rgb = [0.96, 0.75, 0.26];

export function hatGeometry(kind: HatKind): BufferGeometry {
  const p = new Parts();
  if (kind === 'straw') {
    // A rounded crown with a red ribbon, and a wide brim drooping a little all round: a summer trader's.
    // The brim stands clear of the helmet's visor (0.07 m up at the front).
    p.rod(STRAW, 0.19, 0.22, 0.2, { y: 0.12 }, 20);
    p.ball(STRAW, 0.19, 0.06, 0.19, { y: 0.22 }, 1.5);
    p.rod(RIBBON, 0.212, 0.218, 0.05, { y: 0.11 }, 20, 0.04);
    p.rod(STRAW_SHADE, 0.21, 0.4, 0.05, { y: 0.06 }, 28, 0.25);
  } else {
    // An official's cap: a navy band, a flat top a little wider, a dark peak over the helmet's visor, a gold cord and
    // badge, so the keeper reads as the one who takes the toll.
    // It sits above the helmet's visor (0.07 m up at the front), the fur-painted rim showing under it as the head's.
    p.rod(NAVY, 0.225, 0.215, 0.15, { y: 0.135 }, 20);
    p.rod(NAVY, 0.25, 0.235, 0.05, { y: 0.23 }, 22, 0.15);
    p.add(new CylinderGeometry(0.2, 0.2, 0.018, 16, 1, false, -Math.PI / 2, Math.PI), PEAK, { y: 0.075, z: 0.1, rx: 0.12 }, undefined, 0.1);
    p.ring(GOLD, 0.219, 0.007, { y: 0.088, rx: Math.PI / 2 });
    p.box(GOLD, 0.06, 0.06, 0.02, { y: 0.16, z: 0.222 });
  }
  return p.merge()!;
}
