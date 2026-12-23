import { clamp, smoothstep } from '../math.ts';
import type { WaterSample } from '../water.ts';
import { drawBreak, type BreakLook, type BreakTable } from './breakShape.ts';
import type { SurfWave } from './wave.ts';

const GRAVITY = 9.81;
/** Waves break in water about this deep, in wave heights. */
const DEPTH = 1.28;
/** How far ahead of the break a ride begins, m. */
const HEAD_START = 6;
/** Everything about the break's run is worked out this often, s. */
const TICK = 1 / 20;
/** Seconds the closing section takes to get going, and how fast it runs, next to the wave. */
const CLOSING = 3;
const CLOSE_OUT = 1.9;
/** Water drawn up the face also drifts towards the break, by this share. */
const DRAWN_IN = 0.12;
/** How hard whitewater churns, next to the wave's speed. */
const CHURN = 0.13;

/** What makes one wave different from another. */
interface Character extends BreakLook {
  side: 1 | -1;
  /** Speed of the break along the wave, as a share of the wave's own: the usual, then for each section in turn. */
  peel: number;
  sections: { lasts: number; peel: number }[];
}

/** Repeatable random numbers from 0 to 1. */
function random(seed: number): () => number {
  let state = Math.imul(seed + 1, 0x9e3779b1) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A clean, head-high right with a long wall. It starts slowly, and nothing on it has to be raced flat out. */
const FRIENDLY: Character = {
  height: 2, length: 1, throw: 1, side: 1, peel: 0.56,
  sections: [
    { lasts: 7, peel: 0.45 }, { lasts: 9, peel: 0.62 }, { lasts: 7, peel: 0.38 }, { lasts: 8, peel: 0.72 },
    { lasts: 8, peel: 0.5 }, { lasts: 7, peel: 0.8 }, { lasts: 8, peel: 0.4 }, { lasts: 8, peel: 0.65 },
  ],
};

function characterOf(seed: number): Character {
  if (seed === 0) return FRIENDLY;
  const next = random(seed);
  const between = (lo: number, hi: number) => lo + (hi - lo) * next();
  const side = next() < 0.3 ? -1 : 1;
  const height = between(1.4, 2.6);
  // Steep waves also throw further.
  const steep = next();
  const peel = between(0.5, 0.68);
  const sections = [{ lasts: 5, peel: Math.min(peel, 0.52) }];
  let fast = next() < 0.5;
  for (let total = 5; total < 57;) {
    const lasts = between(4, 9);
    sections.push({ lasts, peel: fast ? peel + between(0.08, 0.3) : peel - between(0.06, 0.24) });
    total += lasts;
    fast = !fast;
  }
  return { side, height, length: 1.12 - 0.22 * steep, throw: 0.86 + 0.24 * steep, peel, sections };
}

/** Guide cells for the search: their size in wave heights, what they cover, and how many rows share one. */
const CELL = 0.125;
const CELLS_X = 232;
const CELLS_Y = 26;
const FRONT_X = 11;
const LOWEST = -1;
const ROWS_A_CELL = 2;
/** A cell can be near this many separate parts of the sheet: the floor, the roof and the top of the lip. */
const NEAR = 5;
/** Columns closer together than this are one part. */
const SAME = 5;
/** A spot can be this much nearer to a part than its cell's middle is, in wave heights, and how finely that is kept. */
const CLOSER = 0.14;
const FINE = 0.01;

/**
 * A wave that steepens, throws a lip, barrels and falls apart, while the break runs along it.
 *
 * Its shape only depends on the distance from the break, so the table never changes. What varies during a ride is
 * how fast the break runs.
 *
 * The surface is the table's own straight lines, as in the picture. The way out is smooth: it turns evenly from each
 * point of the table to the next, and the nearest spot is where that line out of the water passes through the board.
 */
export class BreakingWave implements SurfWave {
  readonly table: BreakTable;
  readonly height: number;
  readonly speed: number;
  readonly side: 1 | -1;
  readonly lasts: number;
  private began = 0;

  /** Where the break is and how fast it runs, every TICK from the start. */
  private readonly run: Float64Array;
  private readonly peels: Float64Array;

  /** For each point of the table: how fast the water runs along the sheet, up and over, as seen from the wave, m/s. */
  private readonly along: Float32Array;
  /** Columns to start the search from, plus one, for each cell. All 0 until someone asks about that cell. */
  private readonly guide: Uint8Array;
  /** How far each of those parts is at least from anywhere in the cell, in steps of FINE. */
  private readonly least: Uint8Array;
  private readonly cellRows: number;

  // Where things are at one moment, kept while the time stays the same.
  private now = NaN;
  private crest = 0;
  private broken = 0;
  private peeling = 0;

  constructor(seed = 0) {
    const character = characterOf(seed);
    const { height, side, sections } = character;
    this.height = height;
    this.side = side;
    this.speed = Math.sqrt(GRAVITY * height * (1 + DEPTH));
    this.lasts = sections.reduce((sum, section) => sum + section.lasts, 0);
    this.table = drawBreak(character);
    const count = Math.round((this.lasts + CLOSING) / TICK) + 1;
    this.peels = new Float64Array(count);
    this.run = new Float64Array(count);
    let [ends, section] = [sections[0].lasts, 0];
    let peel = sections[0].peel;
    for (let i = 0; i < count; i++) {
      const t = i * TICK;
      while (t > ends && section < sections.length - 1) ends += sections[++section].lasts;
      // The break never changes its speed at once.
      if (t < this.lasts) peel += (sections[section].peel - peel) * TICK * 1.1;
      const closing = smoothstep(this.lasts, this.lasts + CLOSING, t);
      this.peels[i] = this.speed * (peel + (CLOSE_OUT - peel) * closing);
      if (i) this.run[i] = this.run[i - 1] + ((this.peels[i - 1] + this.peels[i]) / 2) * TICK;
    }
    this.along = this.drawFlow(character.peel * this.speed);
    this.cellRows = Math.ceil(this.table.rows / ROWS_A_CELL) + 1;
    this.guide = new Uint8Array(this.cellRows * CELLS_X * CELLS_Y * NEAR);
    this.least = new Uint8Array(this.guide.length);
  }

  begin(time: number): void {
    this.began = time;
    this.now = NaN;
  }

  private lookAt(time: number): void {
    this.now = time;
    const since = time - this.began;
    this.crest = this.speed * since;
    const { run, peels } = this;
    const last = peels.length - 1;
    const place = since / TICK;
    let gone: number;
    if (place <= 0) {
      this.peeling = peels[0];
      gone = peels[0] * since;
    } else if (place >= last) {
      this.peeling = peels[last];
      gone = run[last] + peels[last] * (since - last * TICK);
    } else {
      const i = Math.floor(place);
      const part = place - i;
      this.peeling = peels[i] + (peels[i + 1] - peels[i]) * part;
      gone = run[i] + ((peels[i] + this.peeling) / 2) * part * TICK;
    }
    this.broken = gone - HEAD_START;
  }

  crestX(time: number): number {
    if (time !== this.now) this.lookAt(time);
    return this.crest;
  }

  breakZ(time: number): number {
    if (time !== this.now) this.lookAt(time);
    return this.broken * this.side;
  }

  peelSpeed(time: number): number {
    if (time !== this.now) this.lookAt(time);
    return this.peeling;
  }

  /**
   * The water runs in from the front as fast as the wave runs at it, and slows as it climbs, like a ball rolling up a
   * hill. That leaves it nearly still at the beach in the trough, and nearly as fast as the wave at the crest.
   * The lip falls freely, and whitewater is carried along in front and left behind at the back.
   */
  private drawFlow(peel: number): Float32Array {
    const { rows, columns, from, spacing, data, facing, start } = this.table;
    const { speed, height } = this;
    const out = new Float32Array(rows * columns);
    for (let row = 0; row < rows; row++) {
      const s = (from + row * spacing) / height;
      const thrown = 1 - smoothstep(-0.5, 0, s);
      const white = 1 - smoothstep(-4.3, -2.4, s);
      const before = Math.max(0, row - 1) * columns;
      const after = Math.min(rows - 1, row + 1) * columns;
      for (let column = 0; column < columns; column++) {
        const i = (row * columns + column) * 4;
        const [ahead, up] = [facing[i], facing[i + 1]];
        const left = speed * speed - 2 * GRAVITY * data[i + 1];
        let flow = Math.sqrt((left + Math.hypot(left, 0.06 * speed * speed)) / 2);
        // The top of the lip moves with the lip: as this spot nears the break, where does its point of the sheet go?
        const lip = thrown * smoothstep(start.edge - 6, start.edge + 6, column) * (1 - smoothstep(start.back - 6, start.back + 12, column));
        const step = (after - before) / columns * spacing;
        const goesX = (-peel * (data[(after + column) * 4] - data[(before + column) * 4])) / step;
        const goesY = (-peel * (data[(after + column) * 4 + 1] - data[(before + column) * 4 + 1])) / step;
        flow += lip * (goesX * -up + goesY * ahead - flow);
        // Whitewater: how much of the wave's speed the water has.
        const carried = 0.78 * smoothstep(start.face + 20, start.face + 50, column) * (1 - 0.75 * smoothstep(start.back - 8, start.back + 16, column));
        const kept = carried * (1 - smoothstep(columns - 16, columns - 4, column));
        flow += white * (speed * (1 - kept) - flow);
        out[row * columns + column] = flow;
      }
    }
    return out;
  }

  // What the search found: the point before, how far on to the next, and how deep the asked spot is under it.
  private column = 0;
  private part = 0;
  private under = 0;

  /** Finds the nearest spot of the sheet, starting from one column. `at` is the row's first point, `share` how far on to the next row. */
  private search(from: number, at: number, share: number, ahead: number, y: number): void {
    const { columns, data, facing } = this.table;
    const next = columns;
    const rest = 1 - share;
    // How far the spot is past a point of the sheet, measured along the sheet.
    const past = (column: number): number => {
      const i = (at + column) * 4;
      const j = i + next * 4;
      const dx = ahead - rest * data[i] - share * data[j];
      const dy = y - rest * data[i + 1] - share * data[j + 1];
      return dy * (rest * facing[i] + share * facing[j]) - dx * (rest * facing[i + 1] + share * facing[j + 1]);
    };
    let column = from;
    let here = past(column);
    let there = here;
    if (here >= 0) {
      while (column < columns - 1) {
        there = past(column + 1);
        if (there < 0) break;
        column++;
        here = there;
      }
      if (column === columns - 1) {
        column--;
        [here, there] = [1, 0];
      }
    } else {
      while (column > 0) {
        there = here;
        here = past(--column);
        if (here >= 0) break;
      }
      if (here < 0) [here, there] = [0, 1];
    }
    // The spot between the two points where the way out leads through the asked spot.
    const i = (at + column) * 4;
    const j = i + next * 4;
    const x0 = rest * data[i] + share * data[j];
    const y0 = rest * data[i + 1] + share * data[j + 1];
    const x1 = rest * data[i + 4] + share * data[j + 4];
    const y1 = rest * data[i + 5] + share * data[j + 5];
    const a0 = rest * facing[i] + share * facing[j];
    const u0 = rest * facing[i + 1] + share * facing[j + 1];
    const a1 = rest * facing[i + 4] + share * facing[j + 4];
    const u1 = rest * facing[i + 5] + share * facing[j + 5];
    let part = here / (here - there);
    for (let n = 0; n < 2; n++) {
      const [ex, ey] = [x1 - x0, y1 - y0];
      const [ea, eu] = [a1 - a0, u1 - u0];
      const [dx, dy] = [ahead - x0 - part * ex, y - y0 - part * ey];
      const [a, u] = [a0 + part * ea, u0 + part * eu];
      const miss = dy * a - dx * u;
      const change = -ey * a + dy * ea + ex * u - dx * eu;
      if (change < 0) part = clamp(part - miss / change, 0, 1);
    }
    const a = a0 + part * (a1 - a0);
    const u = u0 + part * (u1 - u0);
    this.column = column;
    this.part = part;
    this.under = -((ahead - x0 - part * (x1 - x0)) * a + (y - y0 - part * (y1 - y0)) * u) / Math.sqrt(a * a + u * u);
  }

  /** Looks up which parts of the sheet are near a cell. */
  private fill(cell: number, cellRow: number, cellX: number, cellY: number): void {
    const { rows, columns, data } = this.table;
    const { height, guide, least } = this;
    const x = (FRONT_X - (cellX + 0.5) * CELL) * height;
    const y = (LOWEST + (cellY + 0.5) * CELL) * height;
    const found: [number, number][] = [];
    // The lip can come out between one row and the next, so look at every row this cell stands for.
    for (let n = 0; n <= ROWS_A_CELL; n++) {
      const row = Math.min(rows - 1, cellRow * ROWS_A_CELL + n) * columns;
      const far = (column: number) => Math.hypot(data[(row + column) * 4] - x, data[(row + column) * 4 + 1] - y);
      let [before, here] = [Infinity, far(0)];
      for (let column = 0; column < columns; column++) {
        const after = column < columns - 1 ? far(column + 1) : Infinity;
        if (here < before && here <= after) found.push([here, column]);
        [before, here] = [here, after];
      }
    }
    found.sort((a, b) => a[0] - b[0]);
    let n = 0;
    for (const [distance, column] of found) {
      if (n === NEAR || distance > found[0][0] + 0.6 * height) break;
      let known = false;
      for (let k = 0; k < n; k++) known ||= Math.abs(guide[cell + k] - 1 - column) < SAME;
      if (known) continue;
      least[cell + n] = clamp((distance / height - CLOSER) / FINE, 0, 255);
      guide[cell + n++] = column + 1;
    }
  }

  /** How far on to the next row the last asked spot was. */
  private share = 0;
  /** Finds the nearest surface, and returns the point of the table just before it. */
  private nearest(x: number, y: number, z: number): number {
    const { table, height, guide, least } = this;
    const ahead = x - this.crest;
    const place = clamp((z * this.side - this.broken - table.from) / table.spacing, 0, table.rows - 1.000001);
    const row = Math.floor(place);
    const at = row * table.columns;
    const share = place - row;
    this.share = share;
    const cellX = clamp(Math.floor((FRONT_X - ahead / height) / CELL), 0, CELLS_X - 1);
    const cellY = clamp(Math.floor((y / height - LOWEST) / CELL), 0, CELLS_Y - 1);
    const cellRow = Math.floor(row / ROWS_A_CELL);
    const cell = ((cellRow * CELLS_X + cellX) * CELLS_Y + cellY) * NEAR;
    if (guide[cell] === 0) this.fill(cell, cellRow, cellX, cellY);
    this.search(guide[cell] - 1, at, share, ahead, y);
    if (guide[cell + 1] > 0) {
      let { column, part, under } = this;
      for (let n = 1; n < NEAR && guide[cell + n] > 0 && least[cell + n] * FINE * height < Math.abs(under); n++) {
        this.search(guide[cell + n] - 1, at, share, ahead, y);
        if (Math.abs(this.under) < Math.abs(under)) ({ column, part, under } = this);
      }
      this.column = column;
      this.part = part;
      this.under = under;
    }
    return at + this.column;
  }

  sample(x: number, y: number, z: number, time: number, out: WaterSample): void {
    if (time !== this.now) this.lookAt(time);
    const point = this.nearest(x, y, z);
    const { along, side, speed, part, under, share, table: { facing, columns } } = this;
    const [i, j] = [point * 4, (point + columns) * 4];
    const [w00, w01] = [(1 - share) * (1 - part), (1 - share) * part];
    const [w10, w11] = [share * (1 - part), share * part];
    let ahead = w00 * facing[i] + w01 * facing[i + 4] + w10 * facing[j] + w11 * facing[j + 4];
    let up = w00 * facing[i + 1] + w01 * facing[i + 5] + w10 * facing[j + 1] + w11 * facing[j + 5];
    const lean = w00 * facing[i + 2] + w01 * facing[i + 6] + w10 * facing[j + 2] + w11 * facing[j + 6];
    const foam = w00 * facing[i + 3] + w01 * facing[i + 7] + w10 * facing[j + 3] + w11 * facing[j + 7];
    let flow = w00 * along[point] + w01 * along[point + 1] + w10 * along[point + columns] + w11 * along[point + columns + 1];
    const size = 1 / Math.sqrt(ahead * ahead + up * up);
    ahead *= size;
    up *= size;
    const upright = 1 / Math.sqrt(1 + lean * lean);
    out.depth = under * upright;
    out.normal[0] = ahead * upright;
    out.normal[1] = up * upright;
    out.normal[2] = lean * upright * side;

    let drift = DRAWN_IN * Math.max(0, flow * ahead) * (1 - foam);
    if (foam > 0.02) {
      const churn = CHURN * speed * foam;
      flow += churn * Math.sin(2.1 * z + 7.3 * time) * Math.sin(1.7 * (x - this.crest) - 5.1 * time);
      drift += churn * Math.sin(1.3 * z - 6.1 * time) * Math.sin(2.6 * (x - this.crest) + 4.3 * time);
    }
    // Along the sheet the water runs at its own speed. Out of the sheet it has to move just as the sheet does.
    const rise = (this.peeling + drift) * lean;
    out.velocity[0] = speed - flow * up + rise * ahead;
    out.velocity[1] = flow * ahead + rise * up;
    out.velocity[2] = -drift * side;
    // Deep down the water can only move level.
    if (under > 0) out.velocity[1] *= Math.max(0, 1 - under / ((1 + DEPTH) * this.height));
  }

  foamAt(x: number, y: number, z: number, time: number): number {
    if (time !== this.now) this.lookAt(time);
    const i = this.nearest(x, y, z) * 4;
    const { part, share, table: { data, columns } } = this;
    const j = i + columns * 4;
    return clamp((1 - share) * ((1 - part) * data[i + 2] + part * data[i + 6]) + share * ((1 - part) * data[j + 2] + part * data[j + 6]), 0, 1);
  }

  /** Under the roof counts for a part, and behind the falling curtain for the rest. */
  barrelAt(x: number, y: number, z: number, time: number): number {
    if (time !== this.now) this.lookAt(time);
    const { height, table: { from, spacing, rows, columns, data, start } } = this;
    const place = (z * this.side - this.broken - from) / spacing;
    if (place < 0 || place > rows - 1) return 0;
    const row = Math.min(rows - 2, Math.floor(place));
    const share = place - row;
    const at = (column: number, k: number) => {
      const i = (row * columns + column) * 4 + k;
      return data[i] * (1 - share) + data[i + columns * 4] * share;
    };
    const ahead = x - this.crest;
    // The part of the lip that reaches out furthest, and how high its lowest point hangs.
    let [reach, edge, roof] = [-Infinity, Infinity, -Infinity];
    for (let column = start.face; column < start.top; column++) {
      if (column >= start.roof) {
        reach = Math.max(reach, at(column, 0));
        edge = Math.min(edge, at(column, 1));
      }
      // The sheet faces down where it is a roof, and runs towards the beach there.
      const [x0, x1] = [at(column, 0), at(column + 1, 0)];
      if (x1 > x0 && ahead >= x0 && ahead < x1) {
        roof = Math.max(roof, at(column, 1) + ((ahead - x0) / (x1 - x0)) * (at(column + 1, 1) - at(column, 1)));
      }
    }
    if (roof === -Infinity) return 0;
    const under = smoothstep(-0.02, 0.1, (roof - y) / height) * smoothstep(0, 0.3, (reach - ahead) / height);
    const curtain = smoothstep(0, 0.5, (roof - edge) / height);
    // Inside the water isn't inside the barrel.
    this.nearest(x, y, z);
    return this.under > 0.1 ? 0 : under * (0.35 + 0.65 * curtain);
  }
}
