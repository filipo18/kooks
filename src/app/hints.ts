import type { Controls } from '../sim/controls.ts';
import type { Judge } from '../sim/surf/score.ts';
import type { Timed } from '../sim/surf/surfer.ts';
import { STEP, type World } from '../sim/world.ts';

export type Hint = 'speed' | 'pump' | 'bottom turn' | 'tap' | 'tight' | 'push' | 'air';

/** A hint stays up this long, s, and after it there is none for this long. */
const SHOWN = 5;
const QUIET = 5;
/** A player who hasn't done it after seeing it this often doesn't want to. */
const ENOUGH = 6;
/** Nothing is said in the first moments of a ride, s. */
const SETTLES = 1;
/** A press shorter than the first is a tap, and longer than the second is holding on, s. */
const TAP = 0.3;
const HELD = 0.8;
/** Good pumps that show a player has got it. */
const PUMPS = 3;

/** What the player is doing at this moment, and how long each key has been down, s. */
interface Now {
  /** Height on the wave, as a share of its own. */
  height: number;
  speed: number;
  /** How fast they climb the wave, and go along it, m/s. */
  climb: number;
  along: number;
  turning: number;
  forward: number;
  /** A or D together with S. */
  tight: number;
  crouched: number;
}

/** When each one helps, in the order they are learned. */
const HELPS: Record<Hint, (now: Now) => boolean> = {
  air: ({ height, climb, along, crouched }) => height > 0.4 && climb > 1 && along > 6 && crouched > 0.25,
  speed: ({ height, speed }) => height > 0.45 && speed < 9.5,
  // While they run along the wave, and not in the middle of a turn.
  pump: ({ height, speed, turning, crouched }) => height > 0.45 && speed < 10 && !turning && !crouched,
  'bottom turn': ({ height, climb }) => height < 0.4 && climb < 0.5,
  // Held so long that they are about to go over the top, or face the wrong way.
  tap: ({ turning, height, along }) => turning > HELD && (height > 0.85 || along < 1.5),
  tight: ({ height, climb }) => height > 0.55 && climb > 0.3,
  push: ({ height, speed }) => height < 0.45 && speed < 8.5,
};
const ORDER = Object.keys(HELPS) as Hint[];

/**
 * Says one thing at a time, at the moment it helps, until the player has done it. This is the one place that looks at
 * keys: whether a player has learned what a key does is about the key.
 */
export class Hints {
  /** The one to show now. */
  now: Hint | null = null;
  /** Off for the ride behind the start screen. */
  on = false;
  /** What the player has done, for good. */
  readonly done: Set<Hint>;
  private readonly learned: () => void;
  private readonly seen = new Map<Hint, number>();
  private left = 0;
  private quiet = 0;
  private riding = 0;
  private restarts = -1;
  private taps = 0;
  private moves = 0;
  /** Seconds since a tight turn was last held. */
  private sinceTight = Infinity;
  private trimmed = 0;
  private pumps = 0;
  private keys: Now = { height: 0, speed: 0, climb: 0, along: 0, turning: 0, forward: 0, tight: 0, crouched: 0 };

  /** learned() is called whenever something was done for the first time. */
  constructor(done: Iterable<Hint> = [], learned: () => void = () => {}) {
    this.done = new Set(done);
    this.learned = learned;
  }

  /** The player has learned this somewhere else. */
  know(hint: Hint): void {
    this.tick(hint);
  }

  /** Call after every step. */
  look({ wave, mode, restarts, time, boardPos, boardVel, telemetry }: World, controls: Controls, judge: Judge, timed: Timed | null = null): void {
    if (!this.on || !wave) {
      this.now = null;
      return;
    }
    if (restarts !== this.restarts) {
      this.restarts = restarts;
      this.riding = this.taps = this.moves = this.trimmed = 0;
      this.sinceTight = Infinity;
      this.now = null;
    }
    if (mode !== 'riding' || judge.ride) {
      this.now = null;
      return;
    }
    this.riding += STEP;
    const { keys } = this;
    const before = { ...keys };
    keys.height = boardPos[1] / wave.height;
    keys.speed = telemetry.speed;
    // Up the face is towards the crest as well as up.
    keys.climb = boardVel[1] + 0.5 * (wave.speed - boardVel[0]);
    keys.along = boardVel[2] * wave.side;
    keys.turning = controls.edge ? before.turning + STEP : 0;
    keys.forward = controls.trim > 0 ? before.forward + STEP : 0;
    keys.tight = controls.edge && controls.trim < 0 ? before.tight + STEP : 0;
    keys.crouched = controls.crouch ? before.crouched + STEP : 0;
    if (timed?.move === 'pump' && timed.timing === 'good' && ++this.pumps >= PUMPS) this.tick('pump');
    this.learn(before, judge, boardPos[0] > wave.crestX(time));

    this.quiet -= STEP;
    if (this.now && (this.left -= STEP) <= 0) this.hush();
    if (this.now || this.quiet > 0 || this.riding < SETTLES) return;
    const next = ORDER.find((hint) => !this.done.has(hint) && (this.seen.get(hint) ?? 0) < ENOUGH && HELPS[hint](keys));
    if (!next) return;
    this.now = next;
    this.left = SHOWN;
    this.seen.set(next, (this.seen.get(next) ?? 0) + 1);
  }

  private learn(before: Now, judge: Judge, onTheFace: boolean): void {
    const { keys } = this;
    if (keys.forward && keys.height > 0.45 && onTheFace && (this.trimmed += STEP) > 0.8) this.tick('speed');
    if (before.turning && !keys.turning && before.turning < TAP && ++this.taps >= 3) this.tick('tap');
    if (before.crouched > 0.2 && !keys.crouched) this.tick('push');
    this.sinceTight = keys.tight > 0.2 ? 0 : this.sinceTight + STEP;
    for (const { name } of judge.moves.slice(this.moves)) {
      if (name === 'bottom turn' || name === 'air') this.tick(name);
      if (this.sinceTight < 0.8) this.tick('tight');
    }
    this.moves = judge.moves.length;
  }

  private tick(hint: Hint): void {
    if (this.done.has(hint)) return;
    this.done.add(hint);
    if (this.now === hint) this.hush();
    this.learned();
  }

  private hush(): void {
    this.now = null;
    this.quiet = QUIET;
  }
}
