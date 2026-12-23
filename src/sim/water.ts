import type { Vec3 } from './math.ts';

export interface WaterSample {
  /** Metres below the nearest surface. Negative above the water. */
  depth: number;
  /** The way out of the water. Length 1, or shorter in the middle of a thin sheet, where both sides push alike. */
  normal: Vec3;
  /** How fast the water itself moves here, not the shape of a wave. */
  velocity: Vec3;
}

/**
 * The only thing the physics knows about the water. It asks about a point in space, not a spot on
 * a map, so a barrel with water above and below the rider fits the same question.
 */
export interface Water {
  sample(x: number, y: number, z: number, time: number, out: WaterSample): void;
}

export const flatWater: Water = {
  sample(_x, y, _z, _time, out) {
    out.depth = -y;
    out.normal[0] = out.normal[2] = 0;
    out.normal[1] = 1;
    out.velocity[0] = out.velocity[1] = out.velocity[2] = 0;
  },
};

export const emptySample = (): WaterSample => ({ depth: 0, normal: [0, 1, 0], velocity: [0, 0, 0] });
