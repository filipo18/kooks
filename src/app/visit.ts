import { waveLike } from '../sim/surf/breakWave.ts';

/** Heights of the waves in a set, from the smallest to the biggest, m. A visit begins on the third. */
const SIZES = [1.5, 1.75, 2, 2.2, 2.4, 2.55];
const FIRST = 2;
/** Waves in one set differ by up to this much, m. */
const SPREAD = 0.07;
export const SET = 3;
/** Rides shorter than this are short, and this many of them in a row bring an easier set, s. */
const SHORT = 8;
const TOO_MANY = 3;
/** A ride this long was a good one, and the next wave comes by itself, s. */
const GOOD = 12;
/** The next set is bigger if the best rides of this one were this long on average, s. */
const GROWS = 16;
/** Waves that go left turn up after this many good rides, and then this often. */
const RIGHTS = 3;
const LEFTS = 0.3;

/** How many seeds to look through for a wave that fits. About one in ten does, and one in thirty for a left. */
const TRIES = 2000;

/** One visit to the beach: which waves come, how big, and how it has been going. */
export class Visit {
  /** Seed of the wave being ridden. 0 is a friendly one, and every visit starts on it. */
  seed = 0;
  /** Which wave of the set it is, from 1. */
  wave = 1;
  /** Best score so far, or null. And whether the last ride beat an earlier one. */
  best: number | null = null;
  improved = false;
  private size = FIRST;
  private good = 0;
  /** Short rides in a row. */
  private short = 0;
  /** The longest ride on this wave, and on each wave of the set that was ridden, s. */
  private longest = 0;
  private last = 0;
  private lengths: number[] = [];
  /** How long the ride of this moment has been going, s. */
  private now = 0;
  /** The wave that comes next, for as long as nothing changes about what should come. */
  private coming: { seed: number; wanted: string } | null = null;
  private readonly chance: () => number;

  constructor(chance: () => number = Math.random) {
    this.chance = chance;
  }

  /** A ride is over. Without a fall or a lost wave the rider has just gone for another one. */
  rode(seconds: number, score: number | null, ended: boolean): void {
    this.now = 0;
    // Passing on a wave says nothing about how hard it is.
    if (!ended && seconds < SHORT) return;
    this.last = seconds;
    this.short = seconds < SHORT ? this.short + 1 : 0;
    if (seconds >= GOOD) this.good++;
    this.longest = Math.max(this.longest, seconds);
    this.improved = score !== null && this.best !== null && score > this.best;
    if (score !== null) this.best = Math.max(this.best ?? 0, score);
  }

  /** The next wave starts an easier set. */
  get easier(): boolean {
    return this.short >= TOO_MANY && this.size > 0;
  }

  /** After a good ride, or too many short ones, the next wave comes by itself. Otherwise the same one comes again. */
  get movesOn(): boolean {
    return this.last >= GOOD || this.short >= TOO_MANY;
  }

  /** What the next wave is, as things stand now. */
  private next(): { size: number; wave: number } {
    const { size, wave, lengths } = this;
    const longest = Math.max(this.longest, this.now);
    if (this.short >= TOO_MANY && this.now < SHORT) return { size: Math.max(0, size - 1), wave: 1 };
    if (wave < SET) return { size, wave: wave + 1 };
    const all = longest ? [...lengths, longest] : lengths;
    const mean = all.reduce((sum, length) => sum + length, 0) / (all.length || 1);
    return { size: mean >= GROWS ? Math.min(SIZES.length - 1, size + 1) : size, wave: 1 };
  }

  /** The seed of the next wave, so it can be made in good time. Say how long the ride has been going, s, or 0 if it is over. */
  peek(now = 0): number {
    this.now = now;
    const { size } = this.next();
    const lefts = this.good + (now >= GOOD ? 1 : 0) >= RIGHTS;
    const wanted = `${size} ${lefts}`;
    if (this.coming?.wanted !== wanted) this.coming = { seed: this.pick(SIZES[size], lefts), wanted };
    return this.coming.seed;
  }

  /** Goes on to the next wave. */
  moveOn(): void {
    const seed = this.peek();
    const { size, wave } = this.next();
    if (this.short >= TOO_MANY) this.short = 0;
    if (wave === 1) this.lengths = [];
    else if (this.longest) this.lengths.push(this.longest);
    Object.assign(this, { seed, size, wave });
    this.longest = this.last = 0;
    this.coming = null;
  }

  private pick(height: number, lefts: boolean): number {
    const side = lefts && this.chance() < LEFTS ? -1 : 1;
    let seed = 1;
    for (let i = 0; i < TRIES; i++) {
      seed = 1 + Math.floor(this.chance() * (2 ** 31 - 1));
      const wave = waveLike(seed);
      if (wave.side === side && Math.abs(wave.height - height) <= SPREAD) break;
    }
    return seed;
  }
}
