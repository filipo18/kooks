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
  /** Seen from above, for every step ahead and row: top of the water, foam, how deep the water under it is, and splash. */
  readonly roof: Float32Array;
  readonly roofSize: readonly [columns: number, rows: number];
  readonly took: number;
}

const CELL = 0.05;
const TALL = 0.03;
const [LOW, HIGH] = [-0.6, 2.7];
const [NEAR, FAR] = [-12, 9];
/** The roof map covers this much, metres ahead of the crest. */
export const ROOF = [-9, 7] as const;

export function light(table: WaveTable, sun: readonly [number, number, number], side: 1 | -1 = 1): Lit {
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
      const [lo, hi] = [(Math.PI * bestFrom) / ANGLES, (Math.PI * (bestFrom + best)) / ANGLES];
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
    const cliff = Array.from(tops, (top, i) => [i - 1, i + 1].some((n) => n >= 0 && n < roofColumns && Math.abs(tops[n] - top) > 0.22));
    for (let i = 0; i < roofColumns; i++) {
      if (cliff[i] && tops[i] !== -1) foams[i] = 0;
      if (tops[i] === -1) [tops[i], foams[i]] = i ? [tops[i - 1], foams[i - 1]] : [0, 0];
      const x = ROOF[0] + ((i + 0.5) / roofColumns) * (ROOF[1] - ROOF[0]);
      let shell = 0.03;
      while (shell < 1.5 && at(x, tops[i] - shell, row)) shell += 0.03;
      // A lip with air under it keeps its foam on its own surface. Only what lies on water heaps up.
      let hollow = false;
      for (let y = tops[i] - shell; y > 0.05 && !hollow; y -= 0.05) hollow = at(x, y, row) === 0;
      if (hollow) foams[i] = 0;
      // Where the lip lands, water jumps up again: ahead of the lip, a little way behind the break.
      const s = table.from + row * spacing;
      const jump = Math.max(0, Math.min(1, (-3.7 - s) / 1.6)) * Math.max(0, Math.min(1, (s + 15) / 8.5));
      const across = (x - 2.6 + 0.05 * (s + 5)) / (x > 2.6 ? 0.75 : 1.2);
      roof.set([tops[i], foams[i], shell, 1.15 * jump * Math.exp(-across * across)], (row * roofColumns + i) * 4);
    }
  }
  return { normal, light: lit, flow, roof, roofSize: [roofColumns, rows], took: performance.now() - began };
}
