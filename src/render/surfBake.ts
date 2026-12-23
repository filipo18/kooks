import { breakOf } from '../sim/surf/breaks.ts';
import { daylight } from './sun.ts';

/** The sheet to light: rows along the wave, and four numbers a point: metres ahead of the crest, height, foam, and one spare. */
export interface BakeJob {
  data: Float32Array;
  rows: number;
  columns: number;
  from: number;
  spacing: number;
  /** Height of the clean wave, m. Everything is worked out on a wave 2 m high and scaled back. */
  height: number;
}

/**
 * What the light needs to know about each point of the sheet. The wave only slides along and the sun stands still, so
 * it is worked out once for each wave. Lengths are in units of half the wave's height, and numbers are half precision,
 * which every graphics card can blend.
 */
export interface Baked {
  /** For each point: water the sunlight has crossed to get here, the two edges of the open sky in the cut, rad, and how thick the water is. */
  light: Uint16Array;
  /** Seen from above, for steps ahead and along: top of the water, foam, how flat it is (1 level, 0 upright), and splash. */
  roof: Uint16Array;
}

/** What the roof map covers: units ahead of the crest, and along from the break. */
export const ROOF = { back: -9, front: 7, first: -40, last: 6, wide: 160, tall: 368 } as const;
/** Where the lip starts to throw, where it lands and where the tube has shut, in units from the break. */
export const TURNS = [-0.25, -2.6, -8] as const;

/** Size of the cells that say where there is water, and the box they fill, in units. */
const WIDE = 0.055;
const HIGH = 0.035;
const [LOW, TOP] = [-0.6, 2.75];
const [NEAR, FAR] = [-12, 9];
const ANGLES = 26;

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

/** Rows to look at, close together where the wave breaks and far apart where it hardly changes. */
function pick(first: number, last: number, step: number, gap: (s: number) => number): number[] {
  const rows = [first];
  while (rows.at(-1)! < last) rows.push(Math.min(last, rows.at(-1)! + Math.max(1, Math.round(gap(rows.at(-1)!) / step))));
  return rows;
}

export function bake({ data: metres, rows, columns, from, spacing, height }: BakeJob, seed = 0): Baked {
  const { sun } = daylight(breakOf(seed));
  const unit = height / 2;
  const data = metres.map((v, i) => (i % 4 < 2 ? v / unit : v));
  const step = spacing / unit;
  const start = from / unit;
  const s = (row: number) => start + row * step;

  // Water, air and foam in small cells, in slices across the wave.
  const wide = Math.round((FAR - NEAR) / WIDE);
  const tall = Math.round((TOP - LOW) / HIGH);
  const slices = pick(0, rows - 1, step, (row) => (s(row) < -11 ? 1.2 : s(row) < 4 ? 0.24 : 2.5));
  const sliceOf = new Uint16Array(rows);
  slices.forEach((row, i) => {
    const next = slices[i + 1] ?? row;
    for (let r = row; r <= next; r++) sliceOf[r] = r - row < next - r || next === row ? i : i + 1;
  });
  const cells = new Uint8Array(slices.length * wide * tall);
  slices.forEach((row, slice) => {
    const base = slice * tall * wide;
    // Going up any line, each crossing of the sheet swaps water for air. First mark the crossings.
    for (let c = 0; c + 1 < columns; c++) {
      const a = (row * columns + c) * 4;
      const [xa, ya, xb, yb] = [data[a], data[a + 1], data[a + 4], data[a + 5]];
      const first = Math.max(0, Math.ceil((Math.min(xa, xb) - NEAR) / WIDE - 0.5));
      const last = Math.min(wide, Math.ceil((Math.max(xa, xb) - NEAR) / WIDE - 0.5));
      for (let i = first; i < last; i++) {
        const y = ya + ((yb - ya) * (NEAR + (i + 0.5) * WIDE - xa)) / (xb - xa);
        const j = clamp(Math.floor((y - LOW) / HIGH), 0, tall - 1);
        cells[base + j * wide + i] ^= data[a + 2] > 0.6 ? 3 : 1;
      }
    }
    // Then come down from the air above. 1 is water and 2 is foamy water.
    for (let i = 0; i < wide; i++) {
      let water = 0;
      for (let j = tall - 1; j >= 0; j--) {
        const o = base + j * wide + i;
        const mark = cells[o];
        if (mark & 1) water = water ? 0 : mark & 2 ? 2 : 1;
        cells[o] = water;
      }
    }
  });
  const at = (x: number, y: number, row: number): number => {
    if (y < LOW) return 1;
    const i = Math.floor((x - NEAR) / WIDE);
    const j = Math.floor((y - LOW) / HIGH);
    if (i < 0 || i >= wide || j >= tall) return y < 0 ? 1 : 0;
    return cells[(sliceOf[clamp(Math.round(row), 0, rows - 1)] * tall + j) * wide + i];
  };

  // Light for some rows and every other column.
  const lit = pick(0, rows - 1, step, (row) => (s(row) < -11 ? 2.4 : s(row) < -9 ? 0.6 : s(row) < 1 ? 0.24 : s(row) < 5 ? 0.8 : 6));
  const across = pick(0, columns - 1, 1, () => 2);
  const deep = across.length;
  let found = new Float32Array(lit.length * deep * 4);
  lit.forEach((row, r) => {
    const [before, after] = [Math.max(0, row - 1), Math.min(rows - 1, row + 1)];
    across.forEach((c, k) => {
      const o = (r * deep + k) * 4;
      const i = (row * columns + c) * 4;
      const [left, right] = [(row * columns + Math.max(0, c - 1)) * 4, (row * columns + Math.min(columns - 1, c + 1)) * 4];
      const [low, high] = [(before * columns + c) * 4, (after * columns + c) * 4];
      const [x, y] = [data[i], data[i + 1]];
      const [cx, cy] = [data[right] - data[left], data[right + 1] - data[left + 1]];
      const [zx, zy] = [data[high] - data[low], data[high + 1] - data[low + 1]];
      const zz = (after - before) * step;
      // Columns run from the beach to the sea, so this points out of the water.
      let [nx, ny, nz] = [cy * zz, -cx * zz, cx * zy - cy * zx];
      const size = Math.hypot(nx, ny, nz);
      // Where the lip isn't out yet its points lie on top of each other and have no direction of their own.
      if (size < 1e-5) {
        for (let n = 0; n < 4; n++) found[o + n] = found[o - 4 + n];
        return;
      }
      [nx, ny, nz] = [nx / size, ny / size, nz / size];
      let thick = 0;
      while (thick < 3 && at(x - nx * (thick + 0.03), y - ny * (thick + 0.03), row - (nz * thick) / step)) thick += 0.05;
      let crossed = 0;
      for (let d = 0.05; d < 9; d += 0.06) {
        const h = y + ny * 0.04 + sun[1] * d;
        if (h > TOP) break;
        const cell = at(x + nx * 0.04 + sun[0] * d, h, row + (sun[2] * d) / step);
        crossed += cell === 2 ? 0.45 : cell ? 0.06 : 0;
      }
      // Look round in the cut for the widest opening to the sky.
      let [best, bestFrom, run] = [0, 0, 0];
      for (let a = 0; a <= ANGLES; a++) {
        const angle = (Math.PI * (a + 0.5)) / ANGLES;
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        let open = a < ANGLES && cos * nx + sin * ny > -0.05;
        for (let d = 0.07; open && d < 6; d += d < 1 ? 0.07 : 0.2) {
          const h = y + ny * 0.05 + sin * d;
          if (h > TOP) break;
          if (at(x + nx * 0.05 + cos * d, h, row)) open = false;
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
      found.set([Math.min(crossed, 8), lo, hi, thick], o);
    });
  });
  // Rays give stairs. Two rounds of averaging with the neighbours takes them out.
  for (let round = 0; round < 2; round++) {
    const old = found;
    found = new Float32Array(old.length);
    for (let r = 0; r < lit.length; r++) {
      for (let k = 0; k < deep; k++) {
        const o = (r * deep + k) * 4;
        let count = 0;
        for (let q = Math.max(0, r - 1); q <= Math.min(lit.length - 1, r + 1); q++) {
          for (let m = Math.max(0, k - 1); m <= Math.min(deep - 1, k + 1); m++, count++) {
            for (let n = 0; n < 4; n++) found[o + n] += old[(q * deep + m) * 4 + n];
          }
        }
        for (let n = 0; n < 4; n++) found[o + n] /= count;
      }
    }
  }
  // Fill in every row and column between.
  const light = new Float32Array(rows * columns * 4);
  for (let r = 0; r + 1 < lit.length; r++) {
    for (let row = lit[r]; row <= lit[r + 1]; row++) {
      const v = (row - lit[r]) / (lit[r + 1] - lit[r]);
      for (let k = 0; k + 1 < deep; k++) {
        for (let c = across[k]; c <= across[k + 1]; c++) {
          const u = (c - across[k]) / (across[k + 1] - across[k]);
          const [a, b] = [(r * deep + k) * 4, ((r + 1) * deep + k) * 4];
          for (let n = 0; n < 4; n++) {
            const low = found[a + n] + (found[a + 4 + n] - found[a + n]) * u;
            const high = found[b + n] + (found[b + 4 + n] - found[b + n]) * u;
            light[(row * columns + c) * 4 + n] = low + (high - low) * v;
          }
        }
      }
    }
  }
  return { light: halves(light), roof: halves(roofOf(data, columns, (z) => clamp(Math.round((z - start) / step), 0, rows - 1), at)) };
}

/** Numbers of 0 or more in half precision. */
function halves(from: Float32Array): Uint16Array {
  const to = new Uint16Array(from.length);
  const float = new Float32Array(1);
  const bits = new Uint32Array(float.buffer);
  for (let i = 0; i < from.length; i++) {
    float[0] = from[i];
    // The exponent moves down by 112 and the fraction loses 13 bits. Anything tiny becomes 0.
    const half = ((bits[0] >>> 13) & 0x3ffff) - (112 << 10);
    to[i] = from[i] > 0 && half > 0 ? Math.min(half, 0x7bff) : 0;
  }
  return to;
}

/** The wave seen from above, for the whitewater to stand on. */
function roofOf(data: Float32Array, columns: number, rowAt: (s: number) => number, at: (x: number, y: number, row: number) => number): Float32Array {
  const { wide, tall, back, front, first, last } = ROOF;
  const [, lands, shuts] = TURNS;
  const raw = new Float32Array(wide * tall * 4);
  const [apart, along] = [(front - back) / wide, (last - first) / tall];
  /** The furthest the lip reaches out over the face in a row, where its water comes down. */
  const footOf = (row: number) => {
    let [inmost, foot, reach] = [Infinity, 0, 0];
    for (let c = 0; c < columns; c++) {
      const x = data[(row * columns + c) * 4];
      inmost = Math.min(inmost, x);
      if (x - inmost > reach) [reach, foot] = [x - inmost, x];
    }
    return foot;
  };
  const landed = footOf(rowAt(lands));
  for (let j = 0; j < tall; j++) {
    const s = first + (j + 0.5) * along;
    const row = rowAt(s);
    const tops = new Float32Array(wide).fill(-1);
    const foams = new Float32Array(wide);
    for (let c = 0; c + 1 < columns; c++) {
      const a = (row * columns + c) * 4;
      const steps = Math.max(1, Math.ceil(Math.abs(data[a + 4] - data[a]) / (apart * 0.6)));
      for (let n = 0; n < steps; n++) {
        const x = data[a] + ((data[a + 4] - data[a]) * n) / steps;
        const y = data[a + 1] + ((data[a + 5] - data[a + 1]) * n) / steps;
        const i = Math.floor((x - back) / apart);
        if (i >= 0 && i < wide && y > tops[i]) [tops[i], foams[i]] = [y, data[a + 2]];
      }
    }
    // A lip with air under it keeps its foam on its own surface. Only what lies on water heaps up. Air counts only once
    // there has been water above it, because beside a steep front there is air from the start.
    const hollow = Array.from(tops, (top, i) => {
      if (s < shuts - 2) return false;
      const x = back + (i + 0.5) * apart;
      let [air, wet] = [0, false];
      for (let y = top; y > 0.05 && air < 0.3; y -= 0.03) {
        if (at(x, y, row)) [wet, air] = [true, 0];
        else if (wet) air += 0.03;
      }
      return air >= 0.3;
    });
    const since = lands + 0.5 - s;
    const jump = clamp(since / 1.6, 0, 1) * clamp((11 - since) / 8.5, 0, 1);
    const foot = (s > lands ? landed : footOf(row) || landed) + 0.35 - 0.04 * since;
    for (let i = 0; i < wide; i++) {
      if (tops[i] === -1) [tops[i], foams[i]] = i ? [tops[i - 1], foams[i - 1]] : [0, 0];
      let foam = hollow[i] || hollow[i - 1] || hollow[i + 1] ? 0 : foams[i];
      foam *= clamp((lands - s) / (lands - shuts) - 0.35, 0, 0.65) / 0.65;
      // Where the lip lands, water jumps up again: ahead of the lip, a little way behind the break.
      const off = (back + (i + 0.5) * apart - foot) / (back + (i + 0.5) * apart > foot ? 0.75 : 1.2);
      raw.set([tops[i], foam, 0, 1.15 * jump * Math.exp(-off * off)], (j * wide + i) * 4);
    }
  }
  // Softened, and with the slope added, so lumps stand straight out from steep places too.
  const roof = new Float32Array(raw.length);
  const cell = (j: number, i: number, k: number) => raw[(clamp(j, 0, tall - 1) * wide + clamp(i, 0, wide - 1)) * 4 + k];
  for (let j = 0; j < tall; j++) {
    for (let i = 0; i < wide; i++) {
      const to = (j * wide + i) * 4;
      for (const k of [0, 1, 3]) {
        let sum = 0;
        for (let r = -1; r <= 1; r++) for (let q = -1; q <= 1; q++) sum += cell(j + r, i + q, k) * (2 - Math.abs(r)) * (2 - Math.abs(q));
        roof[to + k] = sum / 16;
      }
      roof[to + 2] = 1 / Math.hypot(1, (cell(j, i + 1, 0) - cell(j, i - 1, 0)) / (2 * apart), (cell(j + 1, i, 0) - cell(j - 1, i, 0)) / (2 * along));
    }
  }
  return roof;
}
