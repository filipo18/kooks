import { clamp, smoothstep } from '../math.ts';
import type { WaterSample } from '../water.ts';
import { drawBreak, REACH_BACK, REACH_FRONT, type BreakLook, type BreakTable } from './breakShape.ts';
import { BREAKS, breakOf, waveSeed, type BreakId } from './breaks.ts';
import type { SurfWave } from './wave.ts';

const GRAVITY = 9.81;
/** Waves break in water about this deep, in wave heights. */
const DEPTH = 1.22;
/** How far ahead of the break a ride begins, m. */
const HEAD_START = 6;
/** Over a whole ride, a rider this fast keeps up with the break, m/s. No break runs slower than SLOWEST of the wave's speed. */
const KEEP_UP: [number, number] = [7.5, 7.9];
const SLOWEST = 0.38;
/** Everything about the break's run is worked out this often, s. */
const TICK = 1 / 20;
/** Seconds the closing section takes to get going, and how fast it runs, next to the wave. */
const CLOSING = 3;
const CLOSE_OUT = 1.35;
/** A tucked rider in a small barrel can keep up with the old beach closeout. Minimum for the season, m/s. */
const CLOSING_SPEED = 12;
/** Water drawn up the face also drifts towards the break, by this share. */
const DRAWN_IN = 0.12;
/** How hard whitewater churns, next to the wave's speed. */
const CHURN = 0.13;

/** What makes one wave different from another. */
interface Character extends BreakLook {
  side: 1 | -1;
  /** Speed of the break along the wave in each section in turn, as a share of the wave's own. */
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
  height: 2, length: 1, throw: 1, side: 1,
  sections: [
    // Let the first lip peel more slowly before the faster section runs away.
    { lasts: 6, peel: 0.5 }, { lasts: 5, peel: 0.45 }, { lasts: 5, peel: 0.7 },
    { lasts: 7, peel: 0.38 }, { lasts: 8, peel: 0.72 },
    { lasts: 8, peel: 0.5 }, { lasts: 7, peel: 0.8 }, { lasts: 8, peel: 0.4 }, { lasts: 8, peel: 0.65 },
  ],
};

/** How fast a wave of this height runs at the beach, m/s. */
const speedOf = (height: number) => Math.sqrt(GRAVITY * height * (1 + DEPTH));

/** Peel in m/s along the crest. Each run alternates slower and faster sections. */
const COAST: Record<BreakId, { first: number; length: number; reach: number; peel: number; swing: number; seconds: number; runs: number }> = {
  nursery: { first: 1.5, length: 1.15, reach: 0, peel: 3.5, swing: 0.1, seconds: 48, runs: 7 },
  point: { first: 2, length: 1.04, reach: 0.9, peel: 3.75, swing: 0.28, seconds: 78, runs: 9 },
  jetty: { first: 1.85, length: 0.92, reach: 1.02, peel: 4.2, swing: 0.2, seconds: 32, runs: 7 },
  shelf: { first: 2.25, length: 0.94, reach: 1.19, peel: 3.85, swing: 0.18, seconds: 45, runs: 7 },
  widow: { first: 2.6, length: 0.97, reach: 1.13, peel: 4.45, swing: 0.25, seconds: 53, runs: 8 },
  lofoten: { first: 2, length: 1, reach: 1, peel: 3.95, swing: 0.22, seconds: 55, runs: 8 },
  aurora: { first: 1.8, length: 1.08, reach: 0.94, peel: 3.7, swing: 0.16, seconds: 70, runs: 8 },
};

function atBreak(id: BreakId, seed: number, next: () => number) {
  const { sizes, lefts } = BREAKS[id];
  const first = seed === waveSeed(id, 0);
  const side: 1 | -1 = (first ? lefts > 0.5 : next() < lefts) ? -1 : 1;
  const height = first ? COAST[id].first : clamp(sizes[Math.floor(next() * sizes.length)] + (next() - 0.5) * 0.1, sizes[0], sizes[sizes.length - 1]);
  return { height, side };
}

function coastWave(id: BreakId, seed: number): Character {
  const next = random(seed);
  const { height, side } = atBreak(id, seed, next);
  const { length, reach, peel, swing, seconds, runs } = COAST[id];
  const first = seed === waveSeed(id, 0);
  const steep = first ? 0 : next() - 0.5;
  const pace = peel * (first ? 0.93 : 0.96 + 0.08 * next()) / speedOf(height);
  const sections = [];
  for (let i = 0; i < runs; i++) {
    const lasts = (seconds / runs) * (first ? 1 : 0.75 + 0.5 * next());
    const change = swing * (first ? 0.65 : 0.7 + 0.6 * next());
    sections.push({ lasts, peel: pace * (1 + (i % 2 ? change : -change)) });
  }
  return { height, side, sections, length: length - 0.06 * steep, throw: reach + 0.1 * steep, spilling: id === 'nursery' };
}

function characterOf(seed: number): Character {
  if (seed === 0) return FRIENDLY;
  const id = breakOf(seed);
  if (id) return coastWave(id, seed);
  const next = random(seed);
  const between = (lo: number, hi: number) => lo + (hi - lo) * next();
  const side = next() < 0.3 ? -1 : 1;
  const height = between(1.4, 2.6);
  // Steep waves also throw further.
  const steep = next();
  const speed = speedOf(height);
  // Small waves run slowly, so their break runs faster. A rider at about 7.7 m/s then keeps up with any of them.
  const peel = Math.max(SLOWEST, Math.sqrt(Math.max(0, between(...KEEP_UP) ** 2 - speed ** 2)) / speed);
  const sections = [{ lasts: 5, peel: 0.85 }];
  let fast = next() < 0.5;
  for (let total = 5; total < 57;) {
    const lasts = between(4, 9);
    sections.push({ lasts, peel: fast ? between(1.1, 1.4) : between(0.6, 0.9) });
    total += lasts;
    fast = !fast;
  }
  // However the sections fall, the whole ride comes out at the wave's own pace.
  const mean = sections.reduce((sum, section) => sum + section.peel * section.lasts, 0) / sections.reduce((sum, section) => sum + section.lasts, 0);
  for (const section of sections) section.peel *= peel / mean;
  return { side, height, length: 1.12 - 0.22 * steep, throw: 0.86 + 0.24 * steep, sections };
}

/** What the wave of a seed is like, without the work of making it. */
export function waveLike(seed: number): { height: number; side: 1 | -1 } {
  const id = breakOf(seed);
  if (id) return atBreak(id, seed, random(seed));
  const { height, side } = characterOf(seed);
  return { height, side };
}

/** Where the lip can hang over the water, in wave heights from the break. Elsewhere the sheet is a plain hill. */
const FOLDS_FROM = -6.4;
const FOLDS_TO = 1.2;
/** The lip can touch the water in front from here on. */
const LANDS = -0.95;
/** Cells along x for the first guess on a plain hill, a wave height each this many. */
const GUESSES = 8;
/** Columns between two looks when searching a folded sheet. */
const STRIDE = 6;
/** The sheet can be this much nearer in between them, in wave heights. */
const BETWEEN = 0.2;
/** Two sides of a sheet of water thinner than about twice this share each other's push and speed, in wave heights. */
const THIN = 0.25;

/** One spot on the sheet: the point of the table before it, how far on to the next, and how deep the asked spot is under it. */
interface Spot {
  point: number;
  part: number;
  /** Metres to the asked spot, across the wave. Below 0 in the air. */
  under: number;
  /** The way out here, for its height. */
  up: number;
  /** -1 or 1 if the nearest spot is the first or last end of this part of the sheet, 0 if it is in between. */
  ended: -1 | 0 | 1;
}
const emptySpot = (): Spot => ({ point: 0, part: 0, under: 0, up: 1, ended: 0 });

/**
 * A wave that steepens, throws a lip, barrels and falls apart, while the break runs along it.
 *
 * Its shape only depends on the distance from the break, so the table never changes. What varies during a ride is
 * how fast the break runs.
 *
 * The surface is the table's own straight lines, as in the picture. The way out is smooth: it turns evenly from each
 * point of the table to the next, and the nearest spot is where that line out of the water passes through the board.
 *
 * Where the sheet folds, it is searched as three parts: the floor, the roof, and the outside of the lip. Between the
 * two sides of the lip the push out fades from one to the other. In the middle it is nearly nothing, as in any thin
 * sheet of falling water, and there the normal is shorter than 1.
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
  /** The same for the part that goes with the break: metres for each metre the break runs. */
  private readonly alongPeel: Float32Array;
  /** Along the crest towards the unbroken shoulder, m/s. */
  private readonly surge: Float32Array;
  /** The column to start from, for each row and cell along x. */
  private readonly guess: Uint8Array;
  /** The first and last row where the lip can hang over. */
  private readonly folds: [number, number];
  /** Where the floor ends and the roof begins, and the very edge of the lip. */
  private readonly wall: number;
  private readonly edge: number;

  // Where things are at one moment, kept while the time stays the same.
  private now = NaN;
  private since = 0;
  private crest = 0;
  private broken = 0;
  private peeling = 0;

  constructor(seed = 0) {
    const character = characterOf(seed);
    const { height, side, sections } = character;
    this.height = height;
    this.side = side;
    this.speed = speedOf(height);
    this.lasts = sections.reduce((sum, section) => sum + section.lasts, 0);
    this.table = drawBreak(character);
    const closeOut = breakOf(seed) ? Math.max(CLOSE_OUT, CLOSING_SPEED / this.speed) : CLOSE_OUT;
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
      this.peels[i] = this.speed * (peel + (closeOut - peel) * closing);
      if (i) this.run[i] = this.run[i - 1] + ((this.peels[i - 1] + this.peels[i]) / 2) * TICK;
    }
    const { rows, columns, from, spacing, data, start } = this.table;
    this.along = new Float32Array(rows * columns);
    this.alongPeel = new Float32Array(rows * columns);
    this.surge = new Float32Array(rows * columns);
    this.drawFlow();
    this.folds = character.spilling ? [-1, -1] : [(FOLDS_FROM * height - from) / spacing, (FOLDS_TO * height - from) / spacing];
    this.wall = start.face + 45;
    this.edge = start.edge + 8;
    const cells = (REACH_FRONT + REACH_BACK) * GUESSES;
    this.guess = new Uint8Array(rows * cells);
    for (let row = 0; row < rows; row++) {
      for (let cell = 0, column = 0; cell < cells; cell++) {
        const x = (REACH_FRONT - (cell + 0.5) / GUESSES) * height;
        while (column < columns - 2 && data[(row * columns + column + 1) * 4] > x) column++;
        this.guess[row * cells + cell] = column;
      }
    }
  }

  begin(time: number): void {
    this.began = time;
    this.now = NaN;
  }

  private lookAt(time: number): void {
    this.now = time;
    // Rounded, so a ride begun later is the very same ride.
    const since = Math.round((time - this.began) * 1e9) / 1e9;
    this.since = since;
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
  private drawFlow(): void {
    const { rows, columns, from, spacing, data, facing, start } = this.table;
    const { speed, height, along, alongPeel } = this;
    const still = Math.sqrt((1 + Math.hypot(1, 0.06)) / 2);
    for (let row = 0; row < rows; row++) {
      const s = (from + row * spacing) / height;
      const thrown = 1 - smoothstep(-0.5, 0.1, s);
      const white = 1 - smoothstep(-4.5, -2.6, s);
      const before = Math.max(0, row - 1);
      const after = Math.min(rows - 1, row + 1);
      const step = (after - before) * spacing;
      for (let column = 0; column < columns; column++) {
        const point = row * columns + column;
        const i = point * 4;
        const [ahead, up] = [facing[i], facing[i + 1]];
        const left = speed * speed - 2 * GRAVITY * data[i + 1];
        let flow = Math.sqrt((left + Math.hypot(left, 0.06 * speed * speed)) / 2) / still;
        // The lip moves as one: as this spot nears the break, where does its point of the sheet go?
        const lip = thrown * smoothstep(start.roof - 6, start.edge - 4, column) * (1 - smoothstep(start.top + 4, start.back + 12, column));
        const [a, b] = [(after * columns + column) * 4, (before * columns + column) * 4];
        const goes = ((data[a] - data[b]) * up - (data[a + 1] - data[b + 1]) * ahead) / step;
        flow *= 1 - lip;
        // Water spills forward and fans out towards the shoulder. Both
        // components run tangent to the moving sheet, fading in the foam.
        const spill = speed * smoothstep(0.7, 1, data[i + 1] / height) * (1 - smoothstep(-0.15, 0.6, s)) * (1 - white);
        this.surge[point] = 0.62 * spill;
        flow -= 0.3 * spill;
        // Whitewater: how much of the wave's speed the water has.
        const carried = 0.78 * smoothstep(start.face + 20, start.face + 50, column) * (1 - 0.75 * smoothstep(start.back - 8, start.back + 16, column));
        const kept = carried * (1 - smoothstep(columns - 16, columns - 4, column));
        along[point] = flow + white * (speed * (1 - kept) - flow);
        alongPeel[point] = lip * goes * (1 - white);
      }
    }
  }

  // The row the asked spot is in, and what the search found on each part of the sheet.
  private row = 0;
  private share = 0;
  private readonly floor = emptySpot();
  private readonly roof = emptySpot();
  private readonly outside = emptySpot();
  /** The nearest surface, the one behind it if the water is thin here, and how much that one counts. */
  private near = this.floor;
  private other = this.floor;
  private otherShare = 0;
  private depth = 0;

  /** Finds the nearest spot between two columns, starting from one that is roughly right. */
  private search(from: number, first: number, last: number, ahead: number, y: number, out: Spot): void {
    const { columns, data, facing } = this.table;
    const { share } = this;
    const rest = 1 - share;
    const at = this.row * columns;
    const next = columns * 4;
    let column = from;
    let i = (at + column) * 4;
    let dx = ahead - rest * data[i] - share * data[i + next];
    let dy = y - rest * data[i + 1] - share * data[i + next + 1];
    let here = dx * dx + dy * dy;
    for (let way = 1; way >= -1; way -= 2) {
      let moved = false;
      while (way > 0 ? column < last : column > first) {
        const j = (at + column + way) * 4;
        const ex = ahead - rest * data[j] - share * data[j + next];
        const ey = y - rest * data[j + 1] - share * data[j + next + 1];
        const there = ex * ex + ey * ey;
        if (there >= here) break;
        dx = ex;
        dy = ey;
        here = there;
        moved = true;
        column += way;
      }
      if (moved) break;
    }
    // On to the next point, or back to the one before?
    i = (at + column) * 4;
    const past = dy * (rest * facing[i] + share * facing[i + next]) - dx * (rest * facing[i + 1] + share * facing[i + next + 1]);
    out.ended = past >= 0 ? (column === last ? 1 : 0) : column === first ? -1 : 0;
    if (column === last || (past < 0 && column > first)) column--;
    i = (at + column) * 4;
    const j = i + next;
    const x0 = rest * data[i] + share * data[j];
    const y0 = rest * data[i + 1] + share * data[j + 1];
    const ex = rest * data[i + 4] + share * data[j + 4] - x0;
    const ey = rest * data[i + 5] + share * data[j + 5] - y0;
    const a0 = rest * facing[i] + share * facing[j];
    const u0 = rest * facing[i + 1] + share * facing[j + 1];
    const ea = rest * facing[i + 4] + share * facing[j + 4] - a0;
    const eu = rest * facing[i + 5] + share * facing[j + 5] - u0;
    dx = ahead - x0;
    dy = y - y0;
    let part = clamp((dx * ex + dy * ey) / (ex * ex + ey * ey), 0, 1);
    // The spot where the way out leads through the asked spot.
    for (let n = 0; n < 2; n++) {
      const px = dx - part * ex;
      const py = dy - part * ey;
      const a = a0 + part * ea;
      const u = u0 + part * eu;
      const change = -ey * a + py * ea + ex * u - px * eu;
      if (change < 0) part = clamp(part - (py * a - px * u) / change, 0, 1);
    }
    const px = dx - part * ex;
    const py = dy - part * ey;
    const a = a0 + part * ea;
    const u = u0 + part * eu;
    out.point = at + column;
    out.part = part;
    out.up = u;
    out.under = Math.sqrt(px * px + py * py) * (px * a + py * u > 0 ? -1 : 1);
  }

  private best = 0;
  /** Looks at a few columns of one part of a folded sheet. Leaves the best in `best`, and returns how far it is. */
  private scan(first: number, last: number, ahead: number, y: number): number {
    const { columns, data } = this.table;
    const { share } = this;
    const rest = 1 - share;
    const next = columns * 4;
    const at = this.row * columns;
    let best = first;
    let least = Infinity;
    for (let column = first; ; column = Math.min(last, column + STRIDE)) {
      const i = (at + column) * 4;
      const dx = ahead - rest * data[i] - share * data[i + next];
      const dy = y - rest * data[i + 1] - share * data[i + next + 1];
      const away = dx * dx + dy * dy;
      if (away < least) {
        best = column;
        least = away;
      }
      if (column === last) break;
    }
    this.best = best;
    return Math.sqrt(least);
  }

  /** Finds the nearest surface, across all parts of the sheet. False beyond both ends, where the sea is level. */
  private find(x: number, y: number, z: number): boolean {
    const { table, height, floor, roof, outside } = this;
    const ahead = x - this.crest;
    if (ahead >= REACH_FRONT * height || ahead <= -REACH_BACK * height) return false;
    const { columns, from, spacing } = table;
    const place = clamp((z * this.side - this.broken - from) / spacing, 0, table.rows - 1.000001);
    this.row = Math.floor(place);
    this.share = place - this.row;
    this.other = floor;
    this.otherShare = 0;
    this.near = floor;
    if (place < this.folds[0] || place > this.folds[1]) {
      const cells = (REACH_FRONT + REACH_BACK) * GUESSES;
      const cell = Math.min(cells - 1, Math.floor((REACH_FRONT - ahead / height) * GUESSES));
      this.search(this.guess[this.row * cells + cell], 0, columns - 1, ahead, y, floor);
      this.depth = floor.under;
      return true;
    }
    const { wall, edge } = this;
    this.scan(0, wall, ahead, y);
    this.search(this.best, 0, wall, ahead, y, floor);
    // Too far from the lip for it to matter.
    const far = Math.max(Math.abs(floor.under), THIN * height) + BETWEEN * height;
    const toRoof = this.scan(wall, edge, ahead, y);
    const roofFrom = this.best;
    const toOutside = this.scan(edge, columns - 1, ahead, y);
    if (toRoof > far && toOutside > far) {
      this.depth = floor.under;
      return true;
    }
    this.search(this.best, edge, columns - 1, ahead, y, outside);
    this.search(roofFrom, wall, edge, ahead, y, roof);
    const s = (from + place * spacing) / height;
    // The floor and the roof meet at the back of the barrel. Past that point, the other one has it.
    const inner = roof.ended !== -1 && (floor.ended === 1 || Math.abs(roof.under) < Math.abs(floor.under)) ? roof : floor;

    // Once the lip comes down it is water of its own, lying in the water in front.
    if (s < LANDS && floor.ended === 0 && floor.up > 0.5) {
      const inLip = roof.ended >= 0 && roof.under > 0 && outside.under > 0;
      if (inLip || floor.under > 0) {
        const side = roof.under < outside.under ? roof : outside;
        const lip = inLip ? side.under : 0;
        const water = Math.max(0, floor.under);
        this.depth = Math.max(lip, water);
        if (water === 0) this.between(roof, outside, 1);
        else {
          this.near = lip > water ? side : floor;
          this.other = lip > water ? floor : side;
          this.otherShare = Math.min(lip, water) ** 2 / (lip * lip + water * water);
        }
        return true;
      }
    }
    this.near = Math.abs(outside.under) < Math.abs(inner.under) ? outside : inner;
    this.depth = this.near.under;
    if (inner.under > 0 && outside.under > 0) this.between(inner, outside, 1 - smoothstep(0.7, FOLDS_TO, s));
    return true;
  }

  /** Shares the push between two sides of thin water. */
  private between(a: Spot, b: Spot, strength: number): void {
    const [near, other] = a.under < b.under ? [a, b] : [b, a];
    const thin = THIN * this.height;
    this.near = near;
    this.other = other;
    if (other.under >= thin) this.otherShare = 0;
    else {
      const [p, q] = [(near.under * (thin - other.under)) ** 2, (other.under * (thin - near.under)) ** 2];
      this.otherShare = p + q > 0 ? (strength * p) / (p + q) : 0;
    }
  }

  /** How far the sheet leans along the wave at a spot on it, for each metre out. */
  private leanAt({ point, part }: Spot): number {
    const { share, table: { facing, columns } } = this;
    const i = point * 4 + 2;
    const j = i + columns * 4;
    return (1 - share) * ((1 - part) * facing[i] + part * facing[i + 4]) + share * ((1 - part) * facing[j] + part * facing[j + 4]);
  }

  /** The way out and the speed of the water at a spot on the sheet, added on by its share. */
  private add(spot: Spot, weight: number, x: number, z: number, out: WaterSample): void {
    const { along, alongPeel, side, speed, share, since, peeling, table: { facing, columns } } = this;
    const { point, part } = spot;
    const [i, j] = [point * 4, (point + columns) * 4];
    const [w00, w01] = [(1 - share) * (1 - part), (1 - share) * part];
    const [w10, w11] = [share * (1 - part), share * part];
    let ahead = w00 * facing[i] + w01 * facing[i + 4] + w10 * facing[j] + w11 * facing[j + 4];
    let up = w00 * facing[i + 1] + w01 * facing[i + 5] + w10 * facing[j + 1] + w11 * facing[j + 5];
    const lean = w00 * facing[i + 2] + w01 * facing[i + 6] + w10 * facing[j + 2] + w11 * facing[j + 6];
    const foam = w00 * facing[i + 3] + w01 * facing[i + 7] + w10 * facing[j + 3] + w11 * facing[j + 7];
    const l = point + columns;
    let flow = w00 * along[point] + w01 * along[point + 1] + w10 * along[l] + w11 * along[l + 1]
      + peeling * (w00 * alongPeel[point] + w01 * alongPeel[point + 1] + w10 * alongPeel[l] + w11 * alongPeel[l + 1]);
    const size = 1 / Math.sqrt(ahead * ahead + up * up);
    ahead *= size;
    up *= size;
    const upright = weight / Math.sqrt(1 + lean * lean);
    out.normal[0] += ahead * upright;
    out.normal[1] += up * upright;
    out.normal[2] += lean * upright * side;

    let drift = DRAWN_IN * Math.max(0, flow * ahead) * (1 - foam);
    const { surge } = this;
    drift -= w00 * surge[point] + w01 * surge[point + 1] + w10 * surge[l] + w11 * surge[l + 1];
    if (foam > 0) {
      const churn = CHURN * speed * foam;
      const from = x - this.crest;
      flow += churn * Math.sin(2.1 * z + 7.3 * since) * Math.sin(1.7 * from - 5.1 * since);
      drift += churn * Math.sin(1.3 * z - 6.1 * since) * Math.sin(2.6 * from + 4.3 * since);
    }
    // Along the sheet the water runs at its own speed. Out of the sheet it has to move just as the sheet does.
    const rise = (peeling + drift) * lean;
    out.velocity[0] += weight * (speed - flow * up + rise * ahead);
    out.velocity[1] += weight * (flow * ahead + rise * up);
    out.velocity[2] -= weight * drift * side;
  }

  sample(x: number, y: number, z: number, time: number, out: WaterSample): void {
    if (time !== this.now) this.lookAt(time);
    out.normal[0] = out.normal[1] = out.normal[2] = 0;
    out.velocity[0] = out.velocity[1] = out.velocity[2] = 0;
    if (!this.find(x, y, z)) {
      out.depth = -y;
      out.normal[1] = 1;
      return;
    }
    const { otherShare, near } = this;
    this.add(near, 1 - otherShare, x, z, out);
    if (otherShare > 0) this.add(this.other, otherShare, x, z, out);
    // How steeply the nearest surface leans along the wave makes it nearer than it looks across the wave.
    let lean = this.leanAt(near);
    if (otherShare > 0) lean += otherShare * (this.leanAt(this.other) - lean);
    out.depth = this.depth / Math.sqrt(1 + lean * lean);
    // Deep down the water can only move level.
    if (out.depth > 0) out.velocity[1] *= Math.max(0, 1 - out.depth / ((1 + DEPTH) * this.height));
  }

  foamAt(x: number, y: number, z: number, time: number): number {
    if (time !== this.now) this.lookAt(time);
    if (!this.find(x, y, z)) return 0;
    const { near: { point, part }, share, table: { data, columns } } = this;
    const i = point * 4;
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
    this.find(x, y, z);
    return this.depth > 0.1 ? 0 : under * (0.35 + 0.65 * curtain);
  }
}
