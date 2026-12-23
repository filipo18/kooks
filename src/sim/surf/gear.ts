import type { Tuning } from '../tuning.ts';

export const RIDER_IDS = ['maya', 'teo', 'noa', 'sal'] as const;
export type RiderId = (typeof RIDER_IDS)[number];
export const BOARD_IDS = ['door', 'shortboard', 'fish', 'needle'] as const;
export type BoardId = (typeof BOARD_IDS)[number];

/** What a surfer changes about the ride, as a share of each number. Maya changes nothing. */
export const RIDERS: Record<RiderId, Partial<Tuning>> = { maya: {}, teo: {}, noa: {}, sal: {} };

/** What a board changes. The numbers of its own shape are given outright, and the rest as a share. The shortboard changes nothing. */
export const BOARDS: Record<BoardId, { shape: Partial<Tuning>; ride: Partial<Tuning> }> = {
  door: { shape: {}, ride: {} },
  shortboard: { shape: {}, ride: {} },
  fish: { shape: {}, ride: {} },
  needle: { shape: {}, ride: {} },
};

/** The settings for this surfer on this board. Everything they change goes through the settings, so a recording holds it all. */
export function geared(base: Tuning, rider: RiderId, board: BoardId): Tuning {
  const { shape, ride } = BOARDS[board];
  const tuning = { ...base, ...shape };
  for (const shares of [ride, RIDERS[rider]]) for (const key of Object.keys(shares) as (keyof Tuning)[]) tuning[key] *= shares[key]!;
  return tuning;
}
