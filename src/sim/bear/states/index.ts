// Every state's module, by name.
import type { StateModule } from '../state.ts';
import type { BearState } from '../types.ts';
import { air } from './air.ts';
import { climb } from './climb.ts';
import { dive } from './dive.ts';
import { ground } from './ground.ts';
import { hang } from './hang.ts';
import { longJump } from './longJump.ts';
import { pound } from './pound.ts';
import { slide } from './slide.ts';
import { station } from './station.ts';
import { stunned } from './stunned.ts';
import { swim } from './swim.ts';
import { teeter } from './teeter.ts';

export const STATES: Record<BearState, StateModule> = {
  ground, air, longJump, pound, dive, slide, hang, climb, swim, station, stunned, teeter,
};
