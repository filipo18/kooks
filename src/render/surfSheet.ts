import { emptySample } from '../sim/water.ts';
import type { SurfWave, WaveTable } from '../sim/surf/wave.ts';

/** Numbers for each point of the drift table. */
export const DRIFT = 4;
/** The drift is worked out on at most this many rows and filled in between. */
const DRIFT_ROWS = 72;
/** Water never crosses the wave slower than this share of the wave's speed. Foam that rides along would never arrive. */
const SLOWEST = 0.3;

export interface SheetPoint {
  /** Metres ahead of the crest, and height. */
  ahead: number;
  height: number;
  foam: number;
  column: number;
  /** Metres under the surface. Negative in the air. */
  depth: number;
}

/** Reads the wave's table for the picture: heights, the nearest water, and where the water on it came from. */
export class SurfSheet {
  readonly wave: SurfWave;
  readonly table: WaveTable;
  /**
   * For each point of the table: how far the water there has been carried along x and z since the wave reached it, m,
   * then metres along the sheet from its front, and how far it has thrown a lip, m.
   */
  readonly drift: Float32Array;
  /** For each row, the column at the tip of a thrown lip, and the first one covered in foam. -1 for none. */
  readonly lips: number[];
  readonly fronts: number[];

  constructor(wave: SurfWave, time: number) {
    this.wave = wave;
    this.table = wave.table;
    const { rows, columns, data } = this.table;
    const each = Array.from({ length: rows }, (_, row) => row);
    this.lips = each.map((row) => this.lip(row));
    this.fronts = each.map((row) => {
      for (let i = 0; i < columns; i++) if (data[(row * columns + i) * 4 + 2] > 0.6) return i;
      return -1;
    });
    this.drift = this.follow(time);
  }

  /** Which row of the table a spot along the wave is, not rounded. */
  row(z: number, time: number): number {
    const { from, spacing, rows } = this.table;
    return Math.min(rows - 1, Math.max(0, ((z - this.wave.breakZ(time)) * this.wave.side - from) / spacing));
  }

  /** One number of the table, blended between rows. */
  read(row: number, column: number, item: number, data: Float32Array = this.table.data): number {
    const { rows, columns } = this.table;
    const low = Math.min(rows - 1, Math.max(0, Math.floor(row)));
    const high = Math.min(rows - 1, low + 1);
    const a = data[(low * columns + column) * 4 + item];
    return a + (data[(high * columns + column) * 4 + item] - a) * (row - low);
  }

  /** The highest water near a spot, eased off with distance, so a camera kept above it moves smoothly. */
  top(ahead: number, z: number, time: number): number {
    const row = this.row(z, time);
    let most = 0;
    for (let i = 0; i < this.table.columns; i++) {
      const away = this.read(row, i, 0) - ahead;
      if (Math.abs(away) < 6) most = Math.max(most, this.read(row, i, 1) - 0.07 * away * away);
    }
    return most;
  }

  /** The point of the sheet nearest to a spot. */
  nearest(ahead: number, height: number, z: number, time: number): SheetPoint {
    const row = this.row(z, time);
    const found: SheetPoint = { ahead: 0, height: 0, foam: 0, column: 0, depth: 0 };
    let least = Infinity;
    let [x0, y0, f0] = [0, 0, 0];
    for (let i = 0; i < this.table.columns; i++) {
      const [x, y, f] = [this.read(row, i, 0), this.read(row, i, 1), this.read(row, i, 2)];
      if (i > 0) {
        const [dx, dy] = [x - x0, y - y0];
        const t = Math.min(1, Math.max(0, ((ahead - x0) * dx + (height - y0) * dy) / (dx * dx + dy * dy || 1)));
        const away = Math.hypot(x0 + t * dx - ahead, y0 + t * dy - height);
        if (away < least) {
          least = away;
          // The air is on the left of someone walking the sheet from the front to the back, seen from the break.
          const inAir = (ahead - x0) * dy - (height - y0) * dx > 0;
          Object.assign(found, { ahead: x0 + t * dx, height: y0 + t * dy, foam: f0 + t * (f - f0), column: i - 1 + t, depth: inAir ? -away : away });
        }
      }
      [x0, y0, f0] = [x, y, f];
    }
    return found;
  }

  /** One number of the drift at a point of the sheet, blended both ways. */
  driftAt(row: number, column: number, item: number): number {
    const low = Math.floor(column);
    const a = this.read(row, low, item, this.drift);
    const b = this.read(row, Math.min(this.table.columns - 1, low + 1), item, this.drift);
    return a + (b - a) * (column - low);
  }

  /**
   * The tip of a lip thrown out over the face, or -1 where there is none. Going up the face the sheet comes back
   * towards the beach, and the tip is where that turns round.
   */
  private lip(row: number): number {
    const { columns } = this.table;
    let [furthestIn, tip, reach, best] = [Infinity, -1, 0, -1];
    for (let i = 0; i < columns; i++) {
      const ahead = this.read(row, i, 0);
      if (ahead < furthestIn) {
        furthestIn = ahead;
        tip = i;
      } else if (ahead > this.read(row, tip, 0)) tip = i;
      const out = this.read(row, tip, 0) - furthestIn;
      if (out > reach) [reach, best] = [out, tip];
    }
    return reach > 0.25 ? best : -1;
  }

  /**
   * Follows the water across the wave, from the flat in front, up the face and out over the back. Each point is
   * reached from the column before it and from a row that is further from the break, because the break runs to meet it.
   */
  private follow(time: number): Float32Array {
    const { wave, table } = this;
    const { rows, columns, from, spacing, data } = table;
    const drift = new Float32Array(rows * columns * DRIFT);
    const sample = emptySample();
    const peel = (wave.breakZ(time + 1) - wave.breakZ(time)) * wave.side;
    const [crest, start] = [wave.crestX(time), wave.breakZ(time)];
    const every = Math.max(1, Math.ceil(rows / DRIFT_ROWS));
    const picked = Array.from({ length: Math.ceil((rows - 1) / every) + 1 }, (_, i) => Math.min(rows - 1, i * every));
    // The far flat ends of the sheet can hold nearly still water, which is as good as at rest.
    for (let i = 1; i < columns; i++) {
      for (const row of picked) {
        const at = (row * columns + i) * 4;
        const [ahead, height] = [data[at], data[at + 1]];
        const [dx, dy] = [ahead - data[at - 4], height - data[at - 3]];
        const step = Math.hypot(dx, dy);
        const z = start + (from + row * spacing) * wave.side;
        wave.sample(crest + ahead - dx / 2, height - dy / 2, z, time, sample);
        const pace = step > 1e-6 ? ((sample.velocity[0] - wave.speed) * dx + sample.velocity[1] * dy) / step : 0;
        const took = step / Math.max(SLOWEST * wave.speed, pace);
        const along = sample.velocity[2] * wave.side * took;
        const came = Math.min(rows - 1, Math.max(0, row + (peel * took - along) / spacing));
        const before = this.read(came, i - 1, 0);
        drift[at] = this.read(came, i - 1, 0, drift) + wave.speed * took + ahead - before;
        drift[at + 1] = this.read(came, i - 1, 1, drift) + along * wave.side;
        drift[at + 2] = drift[at - 2] + step;
      }
      // Fill in the rows between.
      for (let row = 0; row < rows; row++) {
        const low = Math.floor(row / every) * every;
        if (low === row) continue;
        const high = Math.min(rows - 1, low + every);
        if (high === row) continue;
        for (let k = 0; k < 3; k++) {
          const a = drift[(low * columns + i) * 4 + k];
          drift[(row * columns + i) * 4 + k] = a + ((drift[(high * columns + i) * 4 + k] - a) * (row - low)) / (high - low);
        }
      }
    }
    for (let row = 0; row < rows; row++) {
      const tip = this.lips[row];
      const reach = tip < 0 ? 0 : this.read(row, tip, 0) - Math.min(...Array.from({ length: tip + 1 }, (_, i) => this.read(row, i, 0)));
      for (let i = 0; i < columns; i++) drift[(row * columns + i) * 4 + 3] = tip < 0 ? 0 : reach * Math.exp(-((((i - tip) / columns) * 14) ** 2));
    }
    return drift;
  }
}
