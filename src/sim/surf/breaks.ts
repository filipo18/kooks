/** The five waves of the season, in the order they open. */
export const SEASON_IDS = ['nursery', 'point', 'jetty', 'shelf', 'widow'] as const;
/** Every wave there is. The trips north are open from the start. New ones go last, so that old seeds keep their waves. */
export const BREAK_IDS = [...SEASON_IDS, 'lofoten', 'aurora'] as const;
export type BreakId = (typeof BREAK_IDS)[number];

export interface BreakSpec {
  /** Wave heights of the sets here, from the smallest to the biggest, m. */
  sizes: readonly number[];
  /** Share of the waves that go left. */
  lefts: number;
}

export const BREAKS: Record<BreakId, BreakSpec> = {
  nursery: { sizes: [1.2, 1.4, 1.5, 1.6], lefts: 0 },
  point: { sizes: [1.6, 1.8, 2, 2.1], lefts: 0 },
  jetty: { sizes: [1.5, 1.7, 1.85, 2], lefts: 0.5 },
  shelf: { sizes: [1.9, 2.1, 2.25, 2.4], lefts: 0.8 },
  widow: { sizes: [2.6, 2.8, 3, 3.2], lefts: 0 },
  // The same bay twice. By day it breaks both ways off the boulders. At night it is smaller, longer and all rights.
  lofoten: { sizes: [1.8, 2, 2.2, 2.4], lefts: 0.4 },
  aurora: { sizes: [1.6, 1.8, 1.95, 2.1], lefts: 0 },
};

/** A seed says which break its wave comes from, so everything that keeps a seed can bring the same wave back. */
const EACH = 2 ** 32;

/** The seed of one wave of a break. n is a whole number from 0 up to 2^32, and 0 is the friendliest wave there. */
export const waveSeed = (id: BreakId, n: number): number => (BREAK_IDS.indexOf(id) + 1) * EACH + n;

/** Which break a seed belongs to. Seeds under 2^32 are the open beach the game had before the season. */
export const breakOf = (seed: number): BreakId | null => BREAK_IDS[Math.floor(seed / EACH) - 1] ?? null;
