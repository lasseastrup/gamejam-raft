// The fixed step. Everything in the simulation advances in ticks of exactly this length, the same as Featherless's
// physics step, so feel numbers carry over and a run replays exactly.

export const TICK_RATE = 50;
export const DT = 0.02;

export const ticksFor = (seconds: number): number => Math.round(seconds * TICK_RATE);
export const secondsFor = (ticks: number): number => ticks * DT;
