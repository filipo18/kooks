import type { Vec3 } from './math.ts';
import type { Tuning } from './tuning.ts';

/** One patch of the bottom, in the board's own space: x to the nose, y up, z to the right. */
export interface HullPoint {
  position: Vec3;
  /** Points out of the bottom, so mostly down. */
  normal: Vec3;
  /** Bottom area this point stands for, m2. */
  area: number;
  /** Share of the board's volume, m3. */
  volume: number;
  /** Height of foam above this point, m. */
  thickness: number;
}

/** A patch that resists sliding sideways: a stretch of rail, or a fin. */
export interface SidePoint {
  position: Vec3;
  area: number;
  /** The rail a patch belongs to: -1 left, 1 right. Fins are 0 and hold both ways. */
  side: -1 | 0 | 1;
}

export interface BoardShape {
  hull: HullPoint[];
  rails: SidePoint[];
  fins: SidePoint[];
  deckHeight: number;
  halfWidth(along: number): number;
  bottomHeight(along: number): number;
  thickness: number;
}

export const RAIL_HEIGHT = 0.05;

/** The board for a wave: the same one, with its nose and tail bent up to fit the hollow at the foot of it. */
export function surfBoard(tuning: Tuning): Tuning {
  return { ...tuning, noseRocker: tuning.surfNoseRocker, tailRocker: tuning.surfTailRocker };
}

export function buildBoard(tuning: Tuning, stations = 10, across = 3): BoardShape {
  const { boardLength: length, boardWidth: width } = tuning;
  const volume = tuning.boardVolume / 1000;

  const halfWidth = (s: number) =>
    s < 0 ? (width / 2) * (1 - 0.36 * (-s) ** 2.4) : (width / 2) * Math.max(0, 1 - s ** 2.6) ** 0.72;
  const rocker = (s: number) => (s < 0 ? tuning.tailRocker * (-s) ** 2.2 : tuning.noseRocker * s ** 2.6);
  const slope = (s: number) => (rocker(s + 1e-4) - rocker(s - 1e-4)) / (1e-4 * length);

  const step = 2 / stations;
  const at = Array.from({ length: stations }, (_, i) => -1 + (i + 0.5) * step);
  const foil = (s: number) => 1 - 0.35 * s * s;
  const foiledArea = at.reduce((sum, s) => sum + 2 * halfWidth(s) * (length / stations) * foil(s), 0);
  const thickness = volume / foiledArea;
  const bottom = -thickness / 2;

  const hull: HullPoint[] = [];
  const rails: SidePoint[] = [];
  for (const s of at) {
    const half = halfWidth(s);
    const tilt = slope(s);
    const inverse = 1 / Math.sqrt(1 + tilt * tilt);
    for (let j = 0; j < across; j++) {
      const lane = -1 + ((j + 0.5) * 2) / across;
      hull.push({
        position: [(s * length) / 2, bottom + rocker(s), lane * half],
        normal: [tilt * inverse, -inverse, 0],
        area: (2 * half * length) / stations / across,
        volume: (((2 * half * length) / stations) * foil(s) * thickness) / across,
        thickness: thickness * foil(s),
      });
    }
    for (const side of [-1, 1] as const) {
      rails.push({ position: [(s * length) / 2, bottom + rocker(s), side * half], area: (length / stations) * RAIL_HEIGHT, side });
    }
  }

  // Three fins: one on the centre line near the tail, two further forward and out.
  const finDepth = 0.07;
  const fin = (s: number, z: number, share: number): SidePoint => ({
    position: [(s * length) / 2, bottom + rocker(s) - finDepth, z],
    area: tuning.finArea * share,
    side: 0,
  });
  const fins = [fin(-0.9, 0, 0.36), fin(-0.7, -0.62 * halfWidth(-0.7), 0.32), fin(-0.7, 0.62 * halfWidth(-0.7), 0.32)];

  return { hull, rails, fins, deckHeight: thickness / 2, halfWidth, bottomHeight: (s) => bottom + rocker(s), thickness };
}
