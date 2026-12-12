// What happened, tick by tick: the run's timeline. Animation, sound, the HUD, playtest reports and bots all read it;
// nothing in the simulation reads it back.

export interface SimEvent {
  tick: number;
  type: string;
  [key: string]: unknown;
}

export class EventLog {
  readonly all: SimEvent[] = [];

  push(event: SimEvent): void {
    this.all.push(event);
  }

  /** Events from `tick` on (inclusive). */
  since(tick: number): SimEvent[] {
    let i = this.all.length;
    while (i > 0 && this.all[i - 1].tick >= tick) i--;
    return this.all.slice(i);
  }
}
