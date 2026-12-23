import type { Move, Ride } from '../../sim/surf/score.ts';
import type { Goal, Session } from './sessions.ts';

const TURNS = new Set(['bottom turn', 'top turn', 'cutback']);
const round = (points: number) => Math.round(points * 10) / 10;
/** A barrel or an air counts for as much as the screen says it was. */
const shown = (much: number) => Number(much.toFixed(1));
/** The best two waves of a heat count, out of 20. */
export const bestTwo = (scores: readonly number[]) => round([...scores].sort((a, b) => b - a).slice(0, 2).reduce((sum, score) => sum + score, 0));

/** How a session went. */
export interface Result {
  id: string;
  /** Which of its goals were met. */
  met: readonly boolean[];
  /** The best single wave, and the best two together. */
  best: number;
  total: number;
}

/** A goal as it stands on the wave being ridden: how far along it is, of how much. */
export function standingOf(goal: Goal, seconds: number, moves: readonly Move[], side: 1 | -1): { have: number; need: number } {
  if (goal.kind === 'ride') return { have: goal.side && goal.side !== side ? 0 : Math.min(goal.seconds, Math.floor(seconds)), need: goal.seconds };
  if (goal.kind === 'move') {
    const { move, count, least = 0 } = goal;
    const have = moves.filter(({ name, lasted, height }) => (move === 'turn' ? TURNS.has(name) : name === move) && shown(name === 'air' ? height : lasted) >= least).length;
    return { have: Math.min(have, count), need: count };
  }
  if (goal.kind === 'mix') return { have: goal.moves.filter((move) => moves.some(({ name }) => name === move)).length, need: goal.moves.length };
  return { have: 0, need: 1 };
}

/**
 * One go at a session. It is told what happens on each wave and knows what that means for the goals.
 * A goal that has been met stays met, even if the ride ends in a fall.
 */
export class Run {
  readonly session: Session;
  readonly met: boolean[];
  /** What each wave ridden so far was worth. */
  readonly scores: number[] = [];

  constructor(session: Session) {
    this.session = session;
    this.met = session.goals.map(() => false);
  }

  /** Which wave this is, from 1. */
  get wave(): number {
    return Math.min(this.session.waves, this.scores.length + 1);
  }

  /** Every wave has been ridden, or there is nothing left to do. */
  get over(): boolean {
    return this.scores.length >= this.session.waves || this.met.every(Boolean);
  }

  get best(): number {
    return Math.max(0, ...this.scores);
  }

  get total(): number {
    return bestTwo(this.scores);
  }

  /** What the rival has scored by now: they ride a wave after each of yours. */
  get rivalScores(): readonly number[] {
    return this.session.rival?.scores.slice(0, this.over ? undefined : this.scores.length) ?? [];
  }

  get rivalTotal(): number {
    return bestTwo(this.rivalScores);
  }

  /** Who has the heat now that it is over. A tie isn't a win. */
  get tied(): boolean {
    return this.total === this.rivalTotal;
  }

  /** What the next wave has to score to go ahead, or null when ahead already or when one wave can't do it. */
  get needed(): number | null {
    if (!this.session.rival || this.total > this.rivalTotal) return null;
    const points = round(this.rivalTotal - this.best + 0.1);
    return points <= 10 ? points : null;
  }

  /** Call while a wave is being ridden. Returns the goals that were met just now. */
  look(seconds: number, moves: readonly Move[], side: 1 | -1): Goal[] {
    return this.meet((goal) => {
      const { have, need } = standingOf(goal, seconds, moves, side);
      return have >= need;
    });
  }

  /** A wave is over. One too short to have a score wasn't really ridden, and doesn't count. */
  rode({ score, seconds, moves }: Ride, side: 1 | -1): Goal[] {
    if (score === null || this.scores.length >= this.session.waves) return [];
    const now = this.look(seconds, moves, side);
    this.scores.push(score);
    now.push(...this.meet((goal) => (goal.kind === 'score' && this.best >= goal.points) || (goal.kind === 'total' && this.total >= goal.points)));
    // Nobody has won before the last wave is in.
    if (this.scores.length >= this.session.waves) now.push(...this.meet((goal) => goal.kind === 'win' && this.total > this.rivalTotal));
    return now;
  }

  get result(): Result {
    return { id: this.session.id, met: [...this.met], best: this.best, total: this.total };
  }

  private meet(done: (goal: Goal) => boolean): Goal[] {
    return this.session.goals.filter((goal, i) => !this.met[i] && (this.met[i] = done(goal)));
  }
}
