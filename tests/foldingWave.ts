import type { SurfWave, WaveTable } from '../src/sim/surf/wave.ts';
import type { WaterSample } from '../src/sim/water.ts';

/**
 * A rough wave that folds over itself, for testing the picture without the real one. Shapes drawn by hand at a few
 * distances from the break, blended in between: a clean shoulder, a steep wall, a thrown lip, a barrel, a heap of
 * foam and a low line of whitewater. Each point is metres ahead, height and foam.
 */
type Shape = [ahead: number, height: number, foam: number][];
const SHAPES: [number, Shape][] = [
  [-26, [[14, 0, 0], [7, 0, 0], [4.6, 0.02, 0.5], [4.3, 0.18, 1], [4, 0.4, 1], [3.6, 0.55, 1], [3.1, 0.65, 1], [2.5, 0.7, 1], [1.8, 0.72, 1], [1, 0.7, 1], [-1, 0.6, 0.85], [-4, 0.4, 0.6], [-9, 0.12, 0.4], [-18, 0, 0.3], [-34, 0, 0.15]]],
  [-9, [[14, 0, 0], [7, 0, 0], [4.9, 0.02, 0.6], [4.6, 0.3, 1], [4.2, 0.65, 1], [3.7, 0.85, 1], [3.1, 0.95, 1], [2.4, 1, 1], [1.7, 1.02, 1], [0.8, 1, 1], [-1, 0.9, 0.9], [-3.5, 0.6, 0.65], [-8, 0.15, 0.45], [-17, 0, 0.3], [-34, 0, 0.1]]],
  [-3.5, [[14, 0, 0], [7, 0, 0], [4.6, 0.02, 0.6], [4.2, 0.35, 1], [3.8, 0.75, 1], [3.4, 1.05, 1], [2.9, 1.2, 1], [2.4, 1.3, 1], [1.8, 1.38, 1], [0.8, 1.45, 1], [-1, 1.3, 0.75], [-3.5, 0.8, 0.4], [-8, 0.2, 0.2], [-17, 0, 0.1], [-34, 0, 0]]],
  [0, [[14, 0, 0], [6, 0, 0], [3.2, 0, 0.1], [1.2, 0.06, 0.05], [0, 0.45, 0], [-0.45, 1, 0], [-0.1, 1.5, 0], [0.8, 1.66, 0], [1.7, 1.15, 0.2], [2.3, 0.1, 1], [2.25, 0.95, 0.6], [1.2, 1.85, 0.15], [-0.6, 1.95, 0], [-6, 0.6, 0], [-34, 0, 0]]],
  [2, [[14, 0, 0], [6, 0, 0], [3, 0.02, 0], [1.2, 0.12, 0], [0.2, 0.5, 0], [-0.15, 1, 0], [0.05, 1.5, 0], [0.6, 1.75, 0], [1.2, 1.55, 0.15], [1.6, 1.1, 0.8], [1.45, 1.6, 0.35], [0.7, 1.98, 0.1], [-0.8, 1.98, 0], [-6, 0.65, 0], [-34, 0, 0]]],
  [4.5, [[14, 0, 0], [6.5, 0, 0], [3.4, 0.05, 0], [1.7, 0.25, 0], [0.75, 0.65, 0], [0.35, 1.1, 0], [0.2, 1.5, 0], [0.18, 1.75, 0], [0.25, 1.88, 0], [0.32, 1.95, 0.3], [0.15, 2, 0.1], [-0.2, 2.02, 0], [-1.5, 1.8, 0], [-7, 0.6, 0], [-34, 0, 0]]],
  [10, [[14, 0, 0], [7, 0.03, 0], [4.2, 0.18, 0], [2.7, 0.5, 0], [1.8, 0.9, 0], [1.2, 1.3, 0], [0.85, 1.6, 0], [0.6, 1.78, 0], [0.4, 1.88, 0], [0.2, 1.93, 0], [0, 1.95, 0], [-0.7, 1.88, 0], [-2.2, 1.55, 0], [-8, 0.5, 0], [-34, 0, 0]]],
  [30, [[14, 0, 0], [8, 0.06, 0], [5.5, 0.25, 0], [4, 0.52, 0], [3, 0.8, 0], [2.2, 1.05, 0], [1.6, 1.22, 0], [1.1, 1.34, 0], [0.7, 1.42, 0], [0.3, 1.45, 0], [0, 1.46, 0], [-1.4, 1.35, 0], [-3.5, 1, 0], [-9, 0.35, 0], [-34, 0, 0]]],
];

const COLUMNS = 160;
const FROM = -26;
const SPACING = 0.5;

const curve = (p: number[], t: number) =>
  0.5 * (2 * p[1] + (p[2] - p[0]) * t + (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3]) * t * t + (3 * p[1] - p[0] - 3 * p[2] + p[3]) * t ** 3);

/** More columns where the shape is tight, few on the flats. */
function drawnAt(shape: Shape, column: number): [number, number, number] {
  const s = column / (COLUMNS - 1);
  const last = shape.length - 1;
  const at = Math.min(last - 1e-6, last * s);
  const i = Math.floor(at);
  const four = [i - 1, i, i + 1, i + 2].map((k) => shape[Math.min(last, Math.max(0, k))]);
  const [x, y, f] = [0, 1, 2].map((k) => curve(four.map((p) => p[k]), at - i));
  return [x, Math.max(0, y), Math.min(1, Math.max(0, f))];
}

export class FoldingWave implements SurfWave {
  readonly table: WaveTable;
  readonly height = 2;
  readonly speed = 6.7;
  readonly side: 1 | -1;
  readonly peel: number;
  private from = 0;

  constructor(side: 1 | -1 = 1, peel = 6.5) {
    this.side = side;
    this.peel = peel;
    const rows = Math.round((30 - FROM) / SPACING) + 1;
    const data = new Float32Array(rows * COLUMNS * 4);
    for (let row = 0; row < rows; row++) {
      const r = FROM + row * SPACING;
      const next = Math.max(1, SHAPES.findIndex(([at]) => at >= r));
      const [[low, a], [high, b]] = [SHAPES[next - 1], SHAPES[next]];
      const t = (r - low) / (high - low);
      const s = t * t * (3 - 2 * t);
      for (let i = 0; i < COLUMNS; i++) {
        const [p, q] = [drawnAt(a, i), drawnAt(b, i)];
        data.set([0, 1, 2].map((k) => p[k] + (q[k] - p[k]) * s), (row * COLUMNS + i) * 4);
      }
    }
    this.table = { rows, columns: COLUMNS, from: FROM, spacing: SPACING, data };
  }

  begin(time: number): void {
    this.from = time;
  }

  crestX(time: number): number {
    return this.speed * (time - this.from);
  }

  breakZ(time: number): number {
    return this.side * (this.peel * (time - this.from) - 9);
  }

  sample(x: number, y: number, z: number, time: number, out: WaterSample): void {
    const { rows, data } = this.table;
    const ahead = x - this.crestX(time);
    const row = Math.min(rows - 1, Math.max(0, ((z - this.breakZ(time)) * this.side - FROM) / SPACING));
    const low = Math.min(rows - 2, Math.floor(row));
    const read = (i: number, k: number) => {
      const a = data[(low * COLUMNS + i) * 4 + k];
      return a + (data[((low + 1) * COLUMNS + i) * 4 + k] - a) * (row - low);
    };
    let [least, nx, ny, foam, inside] = [Infinity, 0, 1, 0, 1];
    let [x0, y0] = [read(0, 0), read(0, 1)];
    for (let i = 1; i < COLUMNS; i++) {
      const [x1, y1] = [read(i, 0), read(i, 1)];
      const [dx, dy] = [x1 - x0, y1 - y0];
      const size = dx * dx + dy * dy;
      if (size > 1e-10) {
        const t = Math.min(1, Math.max(0, ((ahead - x0) * dx + (y - y0) * dy) / size));
        const [px, py] = [ahead - x0 - t * dx, y - y0 - t * dy];
        const away = Math.hypot(px, py);
        if (away < least) {
          least = away;
          // The front to back way along the sheet, turned towards the air.
          [nx, ny] = [dy / Math.sqrt(size), -dx / Math.sqrt(size)];
          foam = read(i, 2);
          inside = px * nx + py * ny > 0 ? -1 : 1;
        }
      }
      [x0, y0] = [x1, y1];
    }
    out.depth = inside * least;
    out.normal[0] = nx;
    out.normal[1] = ny;
    out.normal[2] = 0;
    const pace = this.speed * (1 - 0.3 * Math.min(1, Math.max(0, y / 2)));
    const carried = 0.65 * foam;
    out.velocity[0] = (this.speed - ny * pace) * (1 - carried) + this.speed * carried;
    out.velocity[1] = nx * pace * (1 - carried);
    out.velocity[2] = 0;
  }
}
