import type { WaveTable } from '../../src/sim/surf/wave.ts';

/**
 * What the light needs to know about each point of the sheet, worked out once from the table. The wave only slides
 * along, and the sun stands still, so none of this has to be done again while it runs.
 */
export interface Lit {
  /** Outward direction, and how thick the water behind the surface is, m. */
  readonly normal: Float32Array;
  /** Water the sunlight has crossed to get here, m; open sky 0 to 1; and the two edges of the open sky, rad, seen in the cut. */
  readonly light: Float32Array;
  /** Where the water here came from, in metres along the flat; how far it is stretched; two spare. */
  readonly flow: Float32Array;
  /** Seen from above, for every step ahead and row: top of the water, foam, how flat it is (1 level, 0 upright), and splash. */
  readonly roof: Float32Array;
  readonly roofSize: readonly [columns: number, rows: number];
  /** Metres from the break where the lip starts to throw, where it lands and where the tube has shut. All below about 1. */
  readonly turns: readonly [throws: number, lands: number, shuts: number];
  readonly took: number;
}

const CELL = 0.05;
const TALL = 0.03;
const [LOW, HIGH] = [-0.6, 2.7];
const [NEAR, FAR] = [-12, 9];
/** The roof map covers this much, metres ahead of the crest. */
export const ROOF = [-9, 7] as const;

/** tip is the column at the edge of the lip. */
export function light(table: WaveTable, tip: number, sun: readonly [number, number, number], side: 1 | -1): Lit {
  const began = performance.now();
  const { rows, columns, data, spacing } = table;
  const wide = Math.round((FAR - NEAR) / CELL);
  const tall = Math.round((HIGH - LOW) / TALL);
  // Water, air and foam in small cells. Going up any line, each crossing of the sheet swaps water for air.
  const cells = new Uint8Array(rows * wide * tall);
  const crossings: { y: number; foam: number }[] = [];
  for (let row = 0; row < rows; row++) {
    const lines: (typeof crossings)[] = Array.from({ length: wide }, () => []);
    for (let c = 0; c + 1 < columns; c++) {
      const a = (row * columns + c) * 4;
      const [xa, ya, fa, xb, yb] = [data[a], data[a + 1], data[a + 2], data[a + 4], data[a + 5]];
      const first = Math.ceil((Math.min(xa, xb) - NEAR) / CELL - 0.5);
      const last = Math.ceil((Math.max(xa, xb) - NEAR) / CELL - 0.5);
      for (let i = Math.max(0, first); i < Math.min(wide, last); i++) {
        const x = NEAR + (i + 0.5) * CELL;
        lines[i].push({ y: ya + ((yb - ya) * (x - xa)) / (xb - xa), foam: fa });
      }
    }
    for (let i = 0; i < wide; i++) {
      const line = lines[i].sort((p, q) => p.y - q.y);
      let next = 0;
      for (let j = 0; j < tall; j++) {
        const y = LOW + (j + 0.5) * TALL;
        while (next < line.length && line[next].y < y) next++;
        if (next % 2 === 0 && next < line.length) cells[(row * tall + j) * wide + i] = line[next].foam > 0.6 ? 2 : 1;
      }
    }
  }
  const at = (x: number, y: number, row: number): number => {
    if (y < LOW) return 1;
    const i = Math.floor((x - NEAR) / CELL);
    const j = Math.floor((y - LOW) / TALL);
    const r = Math.round(row);
    if (i < 0 || i >= wide || j >= tall) return y < 0 ? 1 : 0;
    return cells[(Math.min(rows - 1, Math.max(0, r)) * tall + j) * wide + i];
  };

  const normal = new Float32Array(data.length);
  const lit = new Float32Array(data.length);
  const flow = new Float32Array(data.length);
  const ANGLES = 40;
  for (let row = 0; row < rows; row++) {
    let label = data[row * columns * 4];
    for (let c = 0; c < columns; c++) {
      const i = (row * columns + c) * 4;
      const get = (r: number, k: number, part: number) => data[(Math.min(rows - 1, Math.max(0, r)) * columns + Math.min(columns - 1, Math.max(0, k))) * 4 + part];
      const [x, y] = [data[i], data[i + 1]];
      const cx = get(row, c + 1, 0) - get(row, c - 1, 0);
      const cy = get(row, c + 1, 1) - get(row, c - 1, 1);
      const zx = get(row + 1, c, 0) - get(row - 1, c, 0);
      const zy = get(row + 1, c, 1) - get(row - 1, c, 1);
      const zz = 2 * spacing;
      // Columns run from the beach to the sea, so this points out of the water.
      let nx = cy * zz;
      let ny = -cx * zz;
      let nz = cx * zy - cy * zx;
      const size = Math.hypot(nx, ny, nz);
      // Where the lip isn't out yet its points lie on top of each other and have no direction of their own.
      if (size < 1e-4) {
        for (let k = 0; k < 4; k++) [normal[i + k], lit[i + k]] = [normal[i - 4 + k], lit[i - 4 + k]];
        flow.set([label, flow[i - 3], 0, 0], i);
        continue;
      }
      nx /= size;
      ny /= size;
      nz /= size;
      let thick = 0;
      while (thick < 3 && at(x - nx * (thick + 0.02), y - ny * (thick + 0.02), row - (nz * thick) / spacing)) thick += 0.04;
      let crossed = 0;
      for (let d = 0.04; d < 14; d += 0.05) {
        const h = y + ny * 0.03 + sun[1] * d;
        if (h > HIGH) break;
        const cell = at(x + nx * 0.03 + sun[0] * d, h, row + (sun[2] * side * d) / spacing);
        crossed += cell === 2 ? 0.4 : cell ? 0.05 : 0;
      }
      // Look round in the cut for the widest opening to the sky.
      let best = 0;
      let bestFrom = 0;
      let run = 0;
      for (let a = 0; a <= ANGLES; a++) {
        const angle = (Math.PI * (a + 0.5)) / ANGLES;
        let open = a < ANGLES && Math.cos(angle) * nx + Math.sin(angle) * ny > -0.05;
        for (let d = 0.06; open && d < 7; d += d < 1 ? 0.05 : 0.12) {
          const h = y + ny * 0.05 + Math.sin(angle) * d;
          if (h > HIGH) break;
          if (at(x + nx * 0.05 + Math.cos(angle) * d, h, row)) open = false;
        }
        if (open) run++;
        else {
          if (run > best) [best, bestFrom] = [run, a - run];
          run = 0;
        }
      }
      let [lo, hi] = [(Math.PI * bestFrom) / ANGLES, (Math.PI * (bestFrom + best)) / ANGLES];
      // At the lowest angles the cells' own stairs get in the way.
      if (lo < 0.25) lo = 0;
      if (hi > Math.PI - 0.25) hi = Math.PI;
      normal.set([nx, ny, nz * side, thick], i);
      lit.set([Math.min(crossed, 8), (Math.cos(lo) - Math.cos(hi)) / 2, lo, hi], i);
      // Water climbing the face is drawn out, so a metre of face holds less than a metre of the flat's foam.
      const stretch = 1 + 1.5 * Math.min(1, Math.max(0, y / 1.2)) * Math.min(1, Math.abs(cy) / (Math.hypot(cx, cy) || 1) + 0.25);
      if (c) label -= Math.hypot(x - data[i - 4], y - data[i - 3]) / stretch;
      flow.set([label, stretch, 0, 0], i);
    }
  }
  // Rays give stairs. Two rounds of averaging with the neighbours takes them out.
  for (let round = 0; round < 2; round++) {
    for (const [field, parts] of [[normal, [3]], [lit, [0, 1, 2, 3]]] as const) {
      const old = field.slice();
      for (let row = 0; row < rows; row++) {
        for (let c = 0; c < columns; c++) {
          for (const k of parts) {
            let sum = 0;
            let count = 0;
            for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) {
              for (let q = Math.max(0, c - 1); q <= Math.min(columns - 1, c + 1); q++) {
                sum += old[(r * columns + q) * 4 + k];
                count++;
              }
            }
            field[(row * columns + c) * 4 + k] = sum / count;
          }
        }
      }
    }
  }

  // When the lip leaves, lands and shuts the tube, read off the edge of the lip and the air behind it.
  let [throws, lands, shuts] = [NaN, NaN, NaN];
  for (let row = rows - 1; row >= 0; row--) {
    const s = table.from + row * spacing;
    const a = (row * columns + tip) * 4;
    if (Number.isNaN(throws)) {
      // Thrown: the edge hangs out over a part of the face.
      let wall = data[a];
      for (let c = Math.max(0, tip - 60); c < tip; c++) wall = Math.min(wall, data[(row * columns + c) * 4]);
      if (data[a] - wall > 0.12) throws = s;
    } else if (Number.isNaN(lands)) {
      let lowest = data[a + 1];
      for (let c = tip - 8; c <= tip + 8; c++) lowest = Math.min(lowest, data[(row * columns + c) * 4 + 1]);
      if (lowest < 0.2) lands = s;
    } else if (Number.isNaN(shuts)) {
      let air = 0;
      for (let y = 0.1; y < 1.8; y += 0.1) for (let x = -1; x < data[a]; x += 0.1) if (at(x, y, row) === 0 && at(x, Math.min(2.6, y + 0.9), row)) air++;
      if (air < 12) shuts = s;
    }
  }
  const tipRow = (s: number) => Math.min(rows - 1, Math.max(0, Math.round((s - table.from) / spacing)));
  const roofColumns = 160;
  const roof = new Float32Array(roofColumns * rows * 4);
  for (let row = 0; row < rows; row++) {
    const tops = new Float32Array(roofColumns).fill(-1);
    const foams = new Float32Array(roofColumns);
    for (let c = 0; c + 1 < columns; c++) {
      const a = (row * columns + c) * 4;
      for (let step = 0; step < 8; step++) {
        const t = step / 8;
        const x = data[a] + (data[a + 4] - data[a]) * t;
        const y = data[a + 1] + (data[a + 5] - data[a + 1]) * t;
        const i = Math.floor(((x - ROOF[0]) / (ROOF[1] - ROOF[0])) * roofColumns);
        if (i >= 0 && i < roofColumns && y > tops[i]) {
          tops[i] = y;
          foams[i] = data[a + 2];
        }
      }
    }
    // Just past the edge of the lip the top falls away at once. Foam there would be smeared down the drop.
    const hollow = Array.from(tops, (top, i) => {
      const x = ROOF[0] + ((i + 0.5) / roofColumns) * (ROOF[1] - ROOF[0]);
      // Air counts only once there has been water above it. Beside a steep front there is air from the start.
      let air = 0;
      let wet = false;
      for (let y = top; y > 0.05 && air < 0.3; y -= 0.02) {
        if (at(x, y, row)) [wet, air] = [true, 0];
        else if (wet) air += 0.02;
      }
      return air >= 0.3;
    });
    for (let i = 0; i < roofColumns; i++) {
      if (tops[i] === -1) [tops[i], foams[i]] = i ? [tops[i - 1], foams[i - 1]] : [0, 0];
      const x = ROOF[0] + ((i + 0.5) / roofColumns) * (ROOF[1] - ROOF[0]);
      const s = table.from + row * spacing;
      // A lip with air under it keeps its foam on its own surface. Only what lies on water heaps up.
      if (hollow[i] || hollow[i - 1] || hollow[i + 1]) foams[i] = 0;
      foams[i] *= Math.max(0, Math.min(1, (lands - s) / (lands - shuts) - 0.35) / 0.65);
      // Where the lip lands, water jumps up again: ahead of the lip, a little way behind the break.
      const since = lands + 0.5 - s;
      const jump = Math.max(0, Math.min(1, since / 1.6)) * Math.max(0, Math.min(1, (11 - since) / 8.5));
      const foot = data[(tipRow(Math.max(lands, s)) * columns + tip) * 4] + 0.35 - 0.04 * since;
      const across = (x - foot) / (x > foot ? 0.75 : 1.2);
      roof.set([tops[i], foams[i], 0, 1.15 * jump * Math.exp(-across * across)], (row * roofColumns + i) * 4);
    }
  }
  // Softened, and with the slope added, so lumps stand straight out from steep places too.
  const sharp = roof.slice();
  const cell = (r: number, i: number, k: number) => sharp[(Math.min(rows - 1, Math.max(0, r)) * roofColumns + Math.min(roofColumns - 1, Math.max(0, i))) * 4 + k];
  const wideCell = (ROOF[1] - ROOF[0]) / roofColumns;
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i < roofColumns; i++) {
      const to = (row * roofColumns + i) * 4;
      for (const k of [0, 1, 3]) {
        let sum = 0;
        for (let r = -1; r <= 1; r++) for (let q = -1; q <= 1; q++) sum += cell(row + r, i + q, k) * (2 - Math.abs(r)) * (2 - Math.abs(q));
        roof[to + k] = sum / 16;
      }
      const across = (cell(row, i + 1, 0) - cell(row, i - 1, 0)) / (2 * wideCell);
      const along = (cell(row + 1, i, 0) - cell(row - 1, i, 0)) / (2 * spacing);
      roof[to + 2] = 1 / Math.hypot(1, across, along);
    }
  }
  return { normal, light: lit, flow, roof, roofSize: [roofColumns, rows], turns: [throws, lands, shuts], took: performance.now() - began };
}
