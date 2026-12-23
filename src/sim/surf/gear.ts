import { TUNING, type Tuning } from '../tuning.ts';

export const RIDER_IDS = ['maya', 'teo', 'noa', 'sal'] as const;
export type RiderId = (typeof RIDER_IDS)[number];
export const BOARD_IDS = ['door', 'shortboard', 'fish', 'needle'] as const;
export type BoardId = (typeof BOARD_IDS)[number];

/** What a surfer changes about the ride, as a share of each number. Maya changes nothing. */
export const RIDERS: Record<RiderId, Partial<Tuning>> = {
  maya: {},
  teo: {
    riderMass: 1.14, weightShift: 0.75, surfStall: 1.09, surfLeanRate: 0.79,
    surfResponse: 0.83, driveRadius: 0.85, driveTilt: 1.12, surfBend: 1.08, surfPush: 1.18,
  },
  noa: {
    riderMass: 0.84, surfLeanRate: 1.2, surfBendRate: 1.25, surfLaunch: 1.17,
    surfPump: 1.18, driveTilt: 0.9, driveRadius: 1.08,
  },
  sal: {
    riderMass: 1.04, surfLeanRate: 0.9, snapRadius: 1.2, surfPivot: 0.78,
    surfStall: 1.15, surfBend: 1.16, surfLaunch: 0.72, surfPump: 0.85,
  },
};

/** What a board changes. The numbers of its own shape are given outright, and the rest as a share. The shortboard changes nothing. */
export const BOARDS: Record<BoardId, { shape: Partial<Tuning>; ride: Partial<Tuning> }> = {
  door: {
    shape: { boardLength: 2.4, boardWidth: 0.56, boardVolume: 64, boardMass: 5.2, surfNoseRocker: 0.26, surfTailRocker: 0.095, finArea: 0.018 },
    ride: {
      surfLaunch: 0.89, surfStall: 0.84, surfLift: 0.84, surfDrag: 1.1,
      carveRadius: 1.19, driveRadius: 1.16, snapRadius: 1.22, surfTilt: 0.9, surfPivot: 0.82,
    },
  },
  shortboard: { shape: {}, ride: {} },
  fish: {
    shape: { boardLength: 1.68, boardWidth: 0.53, boardVolume: 32, boardMass: 3.2, surfNoseRocker: 0.17, surfTailRocker: 0.06, finArea: 0.021 },
    ride: {
      surfStall: 0.92, surfLift: 1.05, surfDrag: 0.76, surfFinHold: 1.08, railGrip: 1.08,
      carveRadius: 0.9, driveRadius: 0.92, snapRadius: 0.9, surfPivot: 1.1,
    },
  },
  needle: {
    shape: { boardLength: 2.05, boardWidth: 0.47, boardVolume: 34, boardMass: 3.95, surfNoseRocker: 0.25, surfTailRocker: 0.095, finArea: 0.02 },
    ride: {
      surfLift: 1.1, surfDrag: 0.88, surfFinHold: 1.4, railGrip: 1.14,
      carveRadius: 1.1, driveRadius: 1.08, snapRadius: 1.12, surfPivot: 0.9,
    },
  },
};

/** The settings for this surfer on this board. Everything they change goes through the settings, so a recording holds it all. */
export function geared(base: Tuning, rider: RiderId, board: BoardId): Tuning {
  const { shape, ride } = BOARDS[board];
  const tuning = { ...base, ...shape };
  for (const shares of [ride, RIDERS[rider]]) for (const key of Object.keys(shares) as (keyof Tuning)[]) tuning[key] *= shares[key]!;
  for (const key of Object.keys(tuning) as (keyof Tuning)[]) {
    const { min, max } = TUNING[key];
    tuning[key] = Math.min(max, Math.max(min, tuning[key]));
  }
  return tuning;
}
