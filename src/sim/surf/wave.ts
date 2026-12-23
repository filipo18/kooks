import type { Water, WaterSample } from '../water.ts';
import { BreakingWave } from './breakWave.ts';

/**
 * The shape of a wave, as a sheet of points. The physics and the picture both read this one table, so the board
 * never floats above the water you see.
 *
 * Rows go along the wave, by distance from the break: below 0 the wave has already broken there, above 0 it is
 * still clean. Columns go across it, from the flat water in front, up the face, over the top (and later down the
 * lip) to the back. A column is a point on the sheet, not a spot on a map, so the sheet can fold over itself.
 */
export interface WaveTable {
  readonly rows: number;
  readonly columns: number;
  /** Metres from the break of the first row, and between rows. Past either end the last row carries on. */
  readonly from: number;
  readonly spacing: number;
  /** Four numbers a point, row by row: metres ahead of the crest, height in metres, foam 0 to 1, and one spare. */
  readonly data: Float32Array;
}

/**
 * A wave to surf. It runs towards the beach along +x and stretches along z. Still water is at y = 0.
 * Times are the world's own clock, in seconds.
 */
export interface SurfWave extends Water {
  readonly table: WaveTable;
  /** Height of the clean wave, trough to crest, m. */
  readonly height: number;
  /** How fast the wave runs at the beach, m/s. */
  readonly speed: number;
  /** Which way it peels, and the rider rides: 1 along +z (a right), -1 along -z (a left). */
  readonly side: 1 | -1;
  /** Puts the wave back where a ride starts. The same wave comes again every time. */
  begin(time: number): void;
  /** Where the crest is, m along x. */
  crestX(time: number): number;
  /** Where the break is, m along z. Distance from the break is (z - breakZ) * side. */
  breakZ(time: number): number;
  /** How fast the break runs along the wave, m/s. A rider has to go sqrt(speed² + peel²) to stay the same distance ahead. */
  peelSpeed(time: number): number;
  /** Seconds from begin() until the wave closes out. The break then outruns any rider. */
  readonly lasts: number;
  /** How much a spot is inside the barrel: 0 out in the open, 1 behind the curtain of the lip. */
  barrelAt(x: number, y: number, z: number, time: number): number;
  /** How white and rough the water nearest to a spot is, 0 to 1. It is the foam in the table. */
  foamAt(x: number, y: number, z: number, time: number): number;
}

const GRAVITY = 9.81;
/** Depth of the water in front of the wave, m. */
const DEPTH = 2.6;
/** How far the front and the back of the wave reach, m. */
const FRONT = 3;
const BACK = 9;

/**
 * An endless wall that never breaks: the first wave to surf, and the simplest that keeps every promise above.
 * The water under it moves as in a shallow wave, so none of it passes through the surface.
 */
export class HillWave implements SurfWave {
  readonly table: WaveTable;
  readonly height: number;
  readonly speed: number;
  readonly side: 1 | -1;
  private from = 0;

  constructor(height = 2, side: 1 | -1 = 1) {
    this.height = height;
    this.side = side;
    this.speed = Math.sqrt(GRAVITY * (DEPTH + height));
    const columns = 128;
    const data = new Float32Array(2 * columns * 4);
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < columns; i++) {
        const ahead = 14 - (48 * i) / (columns - 1);
        data.set([ahead, this.heightAt(ahead), 0, 0], (row * columns + i) * 4);
      }
    }
    this.table = { rows: 2, columns, from: 0, spacing: 1, data };
  }

  private heightAt(ahead: number): number {
    return this.height / Math.cosh(ahead / (ahead > 0 ? FRONT : BACK)) ** 2;
  }

  begin(time: number): void {
    this.from = time;
  }

  crestX(time: number): number {
    return this.speed * (time - this.from);
  }

  breakZ(): number {
    return -1000 * this.side;
  }

  readonly lasts = Infinity;

  peelSpeed(): number {
    return 0;
  }

  barrelAt(): number {
    return 0;
  }

  foamAt(): number {
    return 0;
  }

  sample(x: number, y: number, _z: number, time: number, out: WaterSample): void {
    const ahead = x - this.crestX(time);
    const height = this.heightAt(ahead);
    const slope = (-2 * height * Math.tanh(ahead / (ahead > 0 ? FRONT : BACK))) / (ahead > 0 ? FRONT : BACK);
    const upright = 1 / Math.sqrt(1 + slope * slope);
    out.depth = (height - y) * upright;
    out.normal[0] = -slope * upright;
    out.normal[1] = upright;
    out.normal[2] = 0;
    const along = (this.speed * height) / (DEPTH + height);
    const up = Math.min(1, Math.max(0, (y + DEPTH) / (DEPTH + height)));
    out.velocity[0] = along;
    out.velocity[1] = (along - this.speed) * slope * up;
    out.velocity[2] = 0;
  }
}

/** The wave for a ride. The same seed always gives the same wave, and 0 is a friendly one. */
export function makeWave(seed: number): SurfWave {
  return new BreakingWave(seed);
}
