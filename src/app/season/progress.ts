import { BREAK_IDS, SEASON_IDS, type BreakId } from '../../sim/surf/breaks.ts';
import { BOARD_IDS, RIDER_IDS, type BoardId, type RiderId } from '../../sim/surf/gear.ts';
import { PRACTICE_IDS, type PracticeId } from './practice.ts';
import type { Result } from './run.ts';
import { SESSIONS, sessionCalled, sessionsAt, type Session } from './sessions.ts';

/** Stars at a break that open its heat. */
export const FOR_HEAT = 2;
/** Stars in all that Mo gives the Fish for. */
export const FOR_FISH = 5;
/** Whose heat has to be won before they, or a board, come along. */
const EARNED: { riders: Partial<Record<RiderId, string>>; boards: Partial<Record<BoardId, string>> } = {
  riders: { noa: 'jetty-3', sal: 'shelf-3' },
  boards: { needle: 'jetty-3' },
};

/** What a session has changed. */
export interface News {
  /** Which goals were met for the first time. */
  stars: boolean[];
  /** The session was got through for the first time. */
  passed: boolean;
  places: BreakId[];
  heats: Session[];
  riders: RiderId[];
  boards: BoardId[];
}

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T => list.includes(value as T);
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** How far the season has come. What is open follows from the stars, so the two can never disagree. */
export class Progress {
  /** For each session, a bit for every goal that was ever met. */
  private readonly met = new Map<string, number>();
  /** The best single wave at each break, sessions and free surf together. */
  readonly records = new Map<BreakId, number>();
  /** What was practised until it worked. */
  readonly practised = new Set<PracticeId>();
  rider: RiderId = 'maya';
  board: BoardId = 'shortboard';
  /** Who was the first to win on the Widow. That name is on the wall for good. */
  winner: RiderId | null = null;
  /** Whether the player has said who they are. Until then the season hasn't begun. */
  begun = false;

  /** Reads what save() wrote. Anything that makes no sense is left out, and the rest is kept. */
  static load(text: string | null): Progress {
    const progress = new Progress();
    let saved: unknown;
    try {
      saved = JSON.parse(text ?? 'null');
    } catch {
      return progress;
    }
    if (!isObject(saved) || saved.version !== 1) return progress;
    if (isObject(saved.met)) {
      for (const session of SESSIONS) {
        const { id } = session;
        const bits = saved.met[id];
        // They are in order, so a session that isn't open by now was never surfed.
        if (!progress.isReady(session)) continue;
        if (typeof bits === 'number' && Number.isInteger(bits) && bits > 0 && bits < 8) progress.met.set(id, bits);
      }
    }
    if (isObject(saved.records)) {
      for (const place of BREAK_IDS) {
        const best = saved.records[place];
        if (typeof best === 'number' && best > 0 && best <= 10) progress.records.set(place, best);
      }
    }
    if (Array.isArray(saved.practised)) for (const id of PRACTICE_IDS) if (saved.practised.includes(id)) progress.practised.add(id);
    progress.begun = saved.begun === true;
    if (progress.finished) progress.winner = isOneOf(RIDER_IDS, saved.winner) ? saved.winner : null;
    if (isOneOf(progress.riders, saved.rider)) progress.rider = saved.rider;
    if (isOneOf(progress.boards, saved.board)) progress.board = saved.board;
    return progress;
  }

  save(): string {
    const { rider, board, begun, winner } = this;
    return JSON.stringify({ version: 1, begun, rider, board, winner, practised: [...this.practised], met: Object.fromEntries(this.met), records: Object.fromEntries(this.records) });
  }

  /** Which goals of a session were ever met. */
  goals(id: string): boolean[] {
    const bits = this.met.get(id) ?? 0;
    return [0, 1, 2].map((i) => (bits & (1 << i)) > 0);
  }

  /** Got through: the first goal is the one that counts. */
  passed(id: string): boolean {
    return this.goals(id)[0];
  }

  starsAt(place: BreakId): number {
    return sessionsAt(place).reduce((sum, { id }) => sum + this.goals(id).filter(Boolean).length, 0);
  }

  get stars(): number {
    return SEASON_IDS.reduce((sum, place) => sum + this.starsAt(place), 0);
  }

  /** Winning the heat at one break opens the next. The trips north are always open. */
  isOpen(place: BreakId): boolean {
    const before = SEASON_IDS[SEASON_IDS.findIndex((id) => id === place) - 1];
    return !before || this.passed(sessionsAt(before)[2].id);
  }

  isReady(session: Session): boolean {
    if (!this.isOpen(session.place)) return false;
    return !session.rival || this.passed(session.id) || this.starsAt(session.place) >= FOR_HEAT;
  }

  get riders(): RiderId[] {
    return RIDER_IDS.filter((id) => !EARNED.riders[id] || this.passed(EARNED.riders[id]));
  }

  get boards(): BoardId[] {
    return BOARD_IDS.filter((id) => (id === 'fish' ? this.stars >= FOR_FISH : !EARNED.boards[id] || this.passed(EARNED.boards[id])));
  }

  /** The Widow has been ridden and the name is on the wall. */
  get finished(): boolean {
    return this.passed(SESSIONS[SESSIONS.length - 1].id);
  }

  /** What there is to do at the furthest break that is open, or the last session of all. Anything skipped on the way there can wait. */
  get next(): Session {
    const furthest = SEASON_IDS.filter((place) => this.isOpen(place)).at(-1)!;
    return sessionsAt(furthest).find((session) => !this.passed(session.id) && this.isReady(session)) ?? SESSIONS[SESSIONS.length - 1];
  }

  /** Remembers the best wave at a break. */
  surfed(place: BreakId, score: number): boolean {
    if (score <= (this.records.get(place) ?? 0)) return false;
    this.records.set(place, score);
    return true;
  }

  /** Counts a session. Doing worse than before takes nothing away. */
  finish({ id, met, best }: Result): News {
    const session = sessionCalled(id)!;
    const before = { goals: this.goals(id), places: BREAK_IDS.filter((place) => this.isOpen(place)), heats: this.heats, riders: this.riders, boards: this.boards };
    this.met.set(id, (this.met.get(id) ?? 0) | met.reduce((bits, done, i) => (done ? bits | (1 << i) : bits), 0));
    this.surfed(session.place, best);
    if (this.finished) this.winner ??= this.rider;
    const fresh = <T>(now: readonly T[], then: readonly T[]) => now.filter((one) => !then.includes(one));
    return {
      stars: this.goals(id).map((done, i) => done && !before.goals[i]),
      passed: this.passed(id) && !before.goals[0],
      places: fresh(BREAK_IDS.filter((place) => this.isOpen(place)), before.places),
      heats: fresh(this.heats, before.heats),
      riders: fresh(this.riders, before.riders),
      boards: fresh(this.boards, before.boards),
    };
  }

  private get heats(): Session[] {
    return SESSIONS.filter((session) => session.rival && this.isReady(session));
  }
}
