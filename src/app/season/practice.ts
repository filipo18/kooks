import type { BreakId } from '../../sim/surf/breaks.ts';
import type { Move } from '../../sim/surf/score.ts';
import type { Timed } from '../../sim/surf/surfer.ts';
import { STEP } from '../../sim/world.ts';
import type { Line } from './story.ts';

export const PRACTICE_IDS = ['pump', 'air'] as const;
export type PracticeId = (typeof PRACTICE_IDS)[number];

/** Something to learn, with as many waves as it takes. There are no stars in it and nothing to lose. */
export interface Practice {
  id: PracticeId;
  place: BreakId;
  /** Which of the sizes of this break its waves are. */
  size: number;
  name: string;
  /** The session it gets a player ready for. */
  before: string;
  /** How often it has to work, and what that is called. */
  need: number;
  asks: string;
  /** How to do it, in keys. Its waves all break right. */
  how: string;
  opening: Line[];
  passed: Line[];
}

export const PRACTICES: Record<PracticeId, Practice> = {
  pump: {
    id: 'pump', place: 'nursery', size: 1, name: 'Pumping', before: 'nursery-2', need: 5, asks: 'Five good pumps',
    how: 'Press W as you come over the top. Let go to float back up. Then W again',
    opening: [{ who: 'mo', text: 'You stand on that board like you’re waiting for a bus. Push it down the wave, then get light and let it come back up. You make your own speed, kook. Nobody hands it out.' }],
    passed: [{ who: 'mo', text: 'There. Hear the water change? That’s you doing that, not the wave.' }],
  },
  air: {
    id: 'air', place: 'jetty', size: 1, name: 'Leaving the water', before: 'jetty-2', need: 1, asks: 'Land an air',
    how: 'Speed with W. Then hold D and Space up the wave, and let go of both about three quarters up',
    opening: [{ who: 'mo', text: 'Noa wants to show you something. I’m against it, so try it first where nobody’s counting. Let go while you’re still going up. Coming down is included.' }],
    passed: [{ who: 'mo', text: 'I looked away. I heard the landing, though. It sounded like only one of you.' }],
  },
};

/** The one that gets a player ready for this session, if there is one. */
export const practiceBefore = (session: string): Practice | null => PRACTICE_IDS.map((id) => PRACTICES[id]).find(({ before }) => before === session) ?? null;

const ADVICE: Record<Timed['move'], Partial<Record<Timed['timing'], string>>> = {
  pump: {
    early: 'Early. Wait until the board stops rising, then press W',
    good: 'Good. Let go to float back up, then W again at the top',
    late: 'Late. Press W sooner, just as you come over the top',
    short: 'Too short. Hold W for half a second, then let go',
  },
  air: {
    early: 'Early. Hold on until you are higher up the wave',
    good: 'Good. Press Space again to land',
    late: 'Late. Let go while you are still going up',
  },
};

/** How to land is said for this long after leaving the water, s. */
const LANDING = 2;

/** One go at a practice. */
export class Drill {
  readonly practice: Practice;
  have = 0;
  /** What to do, or what to do differently after the last try. */
  advice: string;
  private moves = 0;
  /** Seconds the advice still holds. */
  private holds = Infinity;

  constructor(practice: Practice) {
    this.practice = practice;
    this.advice = practice.how;
  }

  get done(): boolean {
    return this.have >= this.practice.need;
  }

  /** A new wave begins. What worked still counts, and what was said about the last try no longer helps. */
  begin(): void {
    this.moves = 0;
    this.explain();
  }

  private explain(): void {
    this.holds = Infinity;
    this.advice = this.practice.how;
  }

  /** Call after every step, with a push that was just made and the moves of this wave. Returns whether that was the last one it took. */
  look(timed: Timed | null, moves: readonly Move[]): boolean {
    const { id, need } = this.practice;
    const { done } = this;
    const landed = moves.slice(Math.min(this.moves, moves.length)).filter(({ name }) => name === 'air').length;
    this.moves = moves.length;
    const more = id === 'air' ? landed : timed?.move === 'pump' && timed.timing === 'good' ? 1 : 0;
    this.have = Math.min(need, this.have + more);
    if (this.done) this.advice = 'That’s it. Enjoy the wave, or press N to go back';
    else if (timed?.move === id) {
      this.advice = ADVICE[id][timed.timing] ?? this.practice.how;
      this.holds = id === 'air' && timed.timing === 'good' ? LANDING : Infinity;
    } else if ((this.holds -= STEP) <= 0) this.explain();
    return this.done && !done;
  }
}
