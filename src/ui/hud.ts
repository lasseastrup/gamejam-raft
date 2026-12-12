// The heads-up display: how far down the river, the end-of-run card and the pause card, plus the debug panel with
// ?debug. Plain DOM over the canvas; it reads observations and never touches the sim.
import type { Observation } from '../sim/observe.ts';
import type { Outcome } from '../sim/sim.ts';

const ENDINGS: Record<Outcome, { title: string; line: string }> = {
  finished: { title: 'Made it!', line: 'The raft reached the end of the river.' },
  timeout: { title: 'Out of time', line: 'The day ran out before the river did.' },
  stuck: { title: 'Stuck', line: 'The raft ran aground and stayed there.' },
  sunk: { title: 'Sunk', line: 'More aboard than the floats could hold: the raft went under.' },
  capsized: { title: 'Capsized', line: 'The raft tipped over.' },
  wrecked: { title: 'Wrecked', line: 'The rocks broke the raft apart.' },
  outside: { title: 'Lost the river', line: 'The raft left the water. That should not happen: please send the replay.' },
  broken: { title: 'Something broke', line: 'The simulation hit an impossible state. Please send the replay.' },
};

export class Hud {
  readonly root: HTMLDivElement;
  onRestart: () => void = () => {};
  onResume: () => void = () => {};
  private readonly bar: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly label: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private hintText = '';
  private readonly card: HTMLDivElement;
  private readonly pauseCard: HTMLDivElement;
  private readonly debugPanel: HTMLPreElement | null;
  private shownOutcome: Outcome | null = null;
  private replayLink: string | null = null;
  /** The run's rules were changed with the debug menu: the end card says so. */
  private tuned = false;

  constructor(parent: HTMLElement, debug: boolean) {
    this.root = document.createElement('div');
    this.root.className = 'hud';
    this.bar = document.createElement('div');
    this.bar.className = 'hud-bar';
    this.fill = document.createElement('div');
    this.fill.className = 'hud-fill';
    this.bar.appendChild(this.fill);
    this.label = document.createElement('div');
    this.label.className = 'hud-label';
    this.hint = document.createElement('div');
    this.hint.className = 'hud-hint';
    this.card = document.createElement('div');
    this.card.className = 'card';
    this.card.hidden = true;
    this.pauseCard = document.createElement('div');
    this.pauseCard.className = 'card';
    this.pauseCard.hidden = true;
    this.pauseCard.innerHTML = '<h1>Paused</h1><p>Esc, Start or the button to go on.</p>';
    const resume = document.createElement('button');
    resume.textContent = 'Resume';
    resume.addEventListener('click', () => this.onResume());
    this.pauseCard.appendChild(resume);
    this.debugPanel = debug ? document.createElement('pre') : null;
    if (this.debugPanel) this.debugPanel.className = 'hud-debug';
    this.root.append(this.bar, this.label, this.hint, this.card, this.pauseCard);
    if (this.debugPanel) this.root.appendChild(this.debugPanel);
    parent.appendChild(this.root);
  }

  update(obs: Observation, length: number): void {
    const progress = Math.max(0, Math.min(1, obs.raft.s / length));
    this.fill.style.width = `${(progress * 100).toFixed(1)}%`;
    this.label.textContent = `${Math.round(obs.raft.s)} / ${Math.round(length)} m · ${obs.raft.speed.toFixed(1)} m/s`;
    // Say what the controls do now.
    const key = (k: string) => `<span class="key"> (${k})</span>`;
    const bear = obs.bear;
    const piece = bear.carrying !== null && bear.carrying.kind !== 'package';
    const lever = bear.nearUsable === 'lever';
    const pile = bear.grabbables.some((g) => g.kind === 'pile' && g.inReach);
    const hint = bear.steering
      ? `At the tiller: left and right turn, up rows, down back-rows · Use${key('Q')} lets go`
      : bear.canClimb
        ? `Jump${key('Space')} climbs out`
        : bear.swimming
          ? 'Swim back to the raft and jump by its edge'
          : piece
            ? obs.build.ghost?.valid
              ? `Grab${key('E')} builds it in where the ghost shows`
              : `Face the raft till the ghost shows green · Grab${key('E')} puts it down`
            : bear.carry === 'heavy'
              ? `Grab${key('E')} puts it down · too heavy to throw`
              : bear.carrying
                ? `Grab${key('E')} puts it down · hold Throw${key('F')} to aim, let go to throw`
                : lever || pile
                  ? [pile ? `Grab${key('E')} takes a piece off the pile` : '', lever ? `Use${key('Q')} pulls the lever: the raft goes` : '']
                    .filter((s) => s).join(' · ')
                  : bear.nearTiller
                    ? `Use${key('Q')} takes the tiller`
                    : obs.build.held
                      ? 'Build the pile into the raft, then pull the lever by the slip'
                      : 'The stick runs · Jump, Grab and Throw · the tiller is at the stern';
    if (hint !== this.hintText) this.hint.innerHTML = this.hintText = hint;
    const outcome = obs.outcome as Outcome | null;
    if (outcome !== this.shownOutcome) {
      this.shownOutcome = outcome;
      this.showEnd(outcome, obs);
    }
  }

  private showEnd(outcome: Outcome | null, obs: Observation): void {
    this.card.hidden = outcome === null;
    if (!outcome) return;
    const e = ENDINGS[outcome];
    this.card.innerHTML = `<h1>${e.title}</h1><p>${e.line}</p><p class="stats">${Math.round(obs.raft.s)} m in ${formatTime(obs.time)} · seed ${obs.seed}` +
      `${this.tuned ? ' · <span class="tuned" title="Rules changed with the debug menu">tuned</span>' : ''}</p>`;
    const again = document.createElement('button');
    again.textContent = 'Go again (R)';
    again.addEventListener('click', () => this.onRestart());
    this.card.appendChild(again);
    if (this.replayLink) {
      const a = document.createElement('a');
      a.href = this.replayLink;
      a.download = `rapid-post-${obs.seed}.json`;
      a.textContent = 'Save replay';
      a.className = 'replay-link';
      this.card.appendChild(a);
    }
  }

  /** A tuned run (rules changed with the debug menu): marked on the end card. */
  setTuned(tuned: boolean): void {
    this.tuned = tuned;
  }

  /** With ?record, the end card offers the run's replay as a file. */
  setReplay(url: string | null): void {
    this.replayLink = url;
  }

  setPaused(paused: boolean, ended: boolean): void {
    this.pauseCard.hidden = !paused || ended;
  }

  debug(text: string): void {
    if (this.debugPanel) this.debugPanel.textContent = text;
  }
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
