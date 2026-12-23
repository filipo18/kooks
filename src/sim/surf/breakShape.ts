import type { WaveTable } from './wave.ts';

/**
 * The shape of a breaking wave, drawn by hand as cross-sections and blended along the wave.
 *
 * Every length here is in wave heights. Each cross-section is a string of guide points for a smooth curve, and
 * the same point means the same thing in each: flat water, face, roof of the barrel, edge of the lip, top of the
 * lip, back. On a clean wave the lip's points sit close together on the crest, waiting to be thrown.
 */

/** Guide points, in order: how many belong to each part, and how many columns are drawn between two of them. */
const PARTS = [
  { name: 'flat', points: 3, columns: 4 },
  { name: 'face', points: 8, columns: 9 },
  { name: 'roof', points: 3, columns: 6 },
  { name: 'edge', points: 3, columns: 8 },
  { name: 'top', points: 4, columns: 6 },
  { name: 'back', points: 9, columns: 6 },
] as const;
const POINTS = PARTS.reduce((sum, part) => sum + part.points, 0);
type Part = (typeof PARTS)[number]['name'];

/** How far the drawing reaches in front of the crest and behind it. */
export const REACH_FRONT = 11;
export const REACH_BACK = 15;
/** Three level points at each end, so the sheet joins the sea flat. */
const FRONT_END = [REACH_FRONT + 1, 0, REACH_FRONT, 0, REACH_FRONT - 1, 0];
const BACK_END = [-REACH_BACK + 3, 0, -REACH_BACK, 0, -REACH_BACK - 3, 0];
/** The first and last row, and the space between rows. */
const FIRST = -27;
const LAST = 40;
const SPACING = 0.0625;

/** One cross-section, `at` heights ahead of the break. */
interface Section {
  at: number;
  /** x and y of every guide point, from the front to the back. */
  points: number[];
  /** Foam on each part, 0 to 1. The back has two: near the top, and further off. */
  foam: number[];
}

/** How low each guide point of a clean wave sits under the crest, as the square root of its share of the height. Behind the crest it is negative. */
const CLEAN = [
  0.995, 0.978, 0.935, 0.86, 0.755, 0.625, 0.475, 0.34,
  0.25, 0.19, 0.145, 0.105, 0.07, 0.04, 0.01, -0.03, -0.075, -0.13,
  -0.23, -0.4, -0.58, -0.75, -0.88, -0.96,
];

/** A wave that hasn't broken. `front` and `back` are how long its slopes are, and `skew` makes the top of the face steeper than the bottom. */
function clean(at: number, height: number, front: number, back: number, skew: number): Section {
  const points = [...FRONT_END];
  for (const low of CLEAN) {
    const y = 1 - low * low;
    points.push((low > 0 ? front * (1 - skew * y ** 1.5) : back) * Math.atanh(low), height * y);
  }
  return { at, points: [...points, ...BACK_END], foam: [0, 0, 0, 0, 0, 0, 0] };
}

/** A section drawn point by point. */
function drawn(at: number, foam: number[], ...parts: number[][]): Section {
  return { at, foam, points: [...FRONT_END, ...parts.flat(), ...BACK_END] };
}

/** From the open shoulder, through the break, to the whitewater. */
const SECTIONS: Section[] = [
  clean(LAST, 0.42, 3.1, 4.2, 0),
  clean(19, 0.62, 2.8, 4, 0.02),
  clean(11, 0.82, 2.1, 3.8, 0.05),
  clean(6.5, 0.94, 1.5, 3.6, 0.1),
  clean(3.6, 1.01, 1.2, 3.4, 0.16),
  clean(1.8, 1.07, 1.04, 3.2, 0.25),
  clean(0.8, 1.11, 0.97, 3, 0.4),
  // The top stands upright.
  drawn(0, [0, 0, 0, 0.1, 0, 0, 0],
    [2.75, 0.012, 1.85, 0.045, 1.17, 0.13, 0.74, 0.28, 0.465, 0.47, 0.305, 0.67, 0.22, 0.86, 0.195, 0.99],
    [0.197, 1.045, 0.205, 1.075, 0.212, 1.1], [0.208, 1.125, 0.185, 1.145, 0.148, 1.155],
    [0.105, 1.158, 0.05, 1.16, -0.03, 1.157, -0.13, 1.148],
    [-0.32, 1.11, -0.72, 0.98, -1.3, 0.75, -2.1, 0.47, -3.3, 0.22, -5.2, 0.07]),
  // The lip throws.
  drawn(-0.4, [0, 0, 0, 0.6, 0.12, 0, 0],
    [2.7, 0.01, 1.8, 0.04, 1.1, 0.11, 0.65, 0.24, 0.36, 0.43, 0.19, 0.64, 0.125, 0.84, 0.15, 0.99],
    [0.25, 1.045, 0.36, 1.045, 0.45, 1.005], [0.53, 0.945, 0.6, 0.965, 0.58, 1.045],
    [0.49, 1.11, 0.34, 1.15, 0.18, 1.165, 0, 1.155],
    [-0.28, 1.11, -0.72, 0.97, -1.3, 0.74, -2.1, 0.46, -3.3, 0.21, -5.2, 0.065]),
  drawn(-0.88, [0, 0, 0, 0.9, 0.3, 0.05, 0],
    [2.65, 0.01, 1.77, 0.035, 1.05, 0.09, 0.55, 0.2, 0.21, 0.38, 0.05, 0.6, 0, 0.82, 0.1, 0.98],
    [0.29, 1.035, 0.48, 1, 0.65, 0.89], [0.78, 0.7, 0.85, 0.665, 0.87, 0.75],
    [0.79, 0.93, 0.62, 1.08, 0.38, 1.15, 0.08, 1.16],
    [-0.25, 1.1, -0.72, 0.95, -1.3, 0.72, -2.1, 0.45, -3.3, 0.2, -5.2, 0.06]),
  // It lands, and the barrel is open.
  drawn(-1.45, [0.1, 0, 0, 1, 0.6, 0.2, 0.05],
    [2.7, 0.01, 1.85, 0.02, 1.15, 0.04, 0.53, 0.13, 0.1, 0.32, -0.09, 0.56, -0.07, 0.8, 0.07, 0.96],
    [0.31, 1.02, 0.59, 0.94, 0.85, 0.69], [1.04, 0.24, 1.12, -0.04, 1.21, 0.05],
    [1.18, 0.49, 1, 0.83, 0.68, 1.06, 0.25, 1.13],
    [-0.2, 1.07, -0.7, 0.92, -1.3, 0.7, -2.1, 0.43, -3.3, 0.19, -5.2, 0.055]),
  drawn(-2.5, [0.3, 0, 0, 1, 1, 0.7, 0.2],
    [2.7, 0.01, 1.9, 0.02, 1.2, 0.04, 0.6, 0.12, 0.17, 0.29, -0.02, 0.52, 0, 0.75, 0.14, 0.9],
    [0.38, 0.94, 0.65, 0.86, 0.9, 0.62], [1.09, 0.24, 1.2, -0.05, 1.34, 0.02],
    [1.38, 0.43, 1.18, 0.78, 0.8, 1, 0.32, 1.07],
    [-0.17, 1.01, -0.7, 0.87, -1.3, 0.66, -2.1, 0.41, -3.3, 0.18, -5.2, 0.05]),
  // It fills up from behind,
  drawn(-3.55, [0.5, 0.35, 0.5, 1, 1, 0.9, 0.35],
    [2.7, 0.01, 1.95, 0.02, 1.4, 0.04, 0.98, 0.1, 0.68, 0.21, 0.55, 0.37, 0.59, 0.52, 0.72, 0.6],
    [0.87, 0.6, 1.02, 0.52, 1.16, 0.37], [1.28, 0.18, 1.38, 0.0, 1.48, 0.07],
    [1.47, 0.43, 1.25, 0.7, 0.86, 0.87, 0.36, 0.93],
    [-0.15, 0.89, -0.7, 0.78, -1.3, 0.6, -2.1, 0.37, -3.3, 0.17, -5.2, 0.045]),
  drawn(-4.7, [0.5, 1, 1, 1, 1, 1, 0.45],
    [2.8, 0.01, 2.15, 0.02, 1.78, 0.035, 1.53, 0.075, 1.38, 0.14, 1.33, 0.21, 1.33, 0.27, 1.35, 0.315],
    [1.365, 0.35, 1.37, 0.385, 1.365, 0.42], [1.35, 0.46, 1.32, 0.5, 1.28, 0.545],
    [1.19, 0.61, 1.03, 0.68, 0.76, 0.74, 0.34, 0.765],
    [-0.15, 0.735, -0.7, 0.66, -1.3, 0.52, -2.1, 0.33, -3.3, 0.15, -5.2, 0.04]),
  // and rolls on as whitewater.
  drawn(-7.5, [0.35, 1, 1, 1, 1, 1, 0.45],
    [2.85, 0.01, 2.15, 0.02, 1.7, 0.04, 1.43, 0.09, 1.29, 0.16, 1.21, 0.23, 1.16, 0.29, 1.12, 0.34],
    [1.08, 0.385, 1.04, 0.425, 0.985, 0.46], [0.92, 0.492, 0.845, 0.52, 0.755, 0.543],
    [0.64, 0.562, 0.49, 0.577, 0.3, 0.583, 0.05, 0.575],
    [-0.35, 0.545, -0.85, 0.485, -1.45, 0.39, -2.3, 0.26, -3.6, 0.125, -5.6, 0.035]),
  drawn(-18, [0.25, 0.95, 0.95, 0.95, 0.95, 0.9, 0.35],
    [2.7, 0.01, 2, 0.02, 1.5, 0.04, 1.2, 0.085, 1.04, 0.15, 0.95, 0.21, 0.89, 0.265, 0.84, 0.31],
    [0.79, 0.35, 0.74, 0.385, 0.68, 0.415], [0.61, 0.442, 0.53, 0.465, 0.435, 0.485],
    [0.32, 0.5, 0.17, 0.51, -0.02, 0.513, -0.27, 0.505],
    [-0.65, 0.475, -1.15, 0.42, -1.75, 0.335, -2.6, 0.225, -3.9, 0.11, -6, 0.03]),
  drawn(FIRST, [0.15, 0.85, 0.85, 0.85, 0.85, 0.8, 0.25],
    [2.7, 0.008, 1.9, 0.016, 1.35, 0.034, 1.02, 0.07, 0.83, 0.12, 0.71, 0.17, 0.63, 0.215, 0.565, 0.25],
    [0.505, 0.28, 0.445, 0.307, 0.375, 0.332], [0.3, 0.353, 0.215, 0.371, 0.115, 0.386],
    [0, 0.398, -0.15, 0.406, -0.34, 0.408, -0.6, 0.4],
    [-0.97, 0.375, -1.45, 0.33, -2.05, 0.265, -2.9, 0.18, -4.2, 0.09, -6.2, 0.025]),
];

/** At the Nursery the crest crumbles down the face without pitching out over it. */
const SPILLING = [
  ...SECTIONS.filter(({ at }) => at >= 3.6),
  clean(1.8, 1.04, 1.2, 3.2, 0.14),
  { ...clean(0, 1.05, 1.16, 3, 0.14), foam: [0, 0, 0.1, 0.6, 0.2, 0, 0] },
  { ...clean(-1.5, 0.92, 1.14, 3, 0.12), foam: [0.1, 0.3, 0.8, 1, 1, 0.5, 0.1] },
  { ...clean(-4, 0.73, 1.12, 3, 0.1), foam: [0.3, 0.8, 1, 1, 1, 0.9, 0.4] },
  ...SECTIONS.filter(({ at }) => at <= -7.5),
];

/** Slopes of a curve through the points (at, value) that never overshoots them. Level at both ends. */
function slopes(at: number[], value: number[]): number[] {
  const n = at.length;
  const out = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const [before, after] = [at[i] - at[i - 1], at[i + 1] - at[i]];
    const [a, b] = [(value[i] - value[i - 1]) / before, (value[i + 1] - value[i]) / after];
    if (a * b > 0) out[i] = (3 * (before + after)) / ((2 * after + before) / a + (after + 2 * before) / b);
  }
  return out;
}

export interface BreakTable extends WaveTable {
  /**
   * Four more numbers a point: which way the sheet faces across the wave (ahead and up, length 1), how far it
   * leans along the wave for each metre out, and foam once more.
   */
  readonly facing: Float32Array;
  /** Each column's place in the string of guide points, and the first column of each part. */
  readonly start: Record<Part, number>;
}

export interface BreakLook {
  /** Height of the clean wave, m. */
  height: number;
  /** Stretches the face, 1 as drawn. Under 1 is steeper. */
  length: number;
  /** How far the lip is thrown, 1 as drawn. */
  throw: number;
  spilling?: boolean;
}

/** Draws the whole wave as one table of points. */
export function drawBreak(look: BreakLook): BreakTable {
  const { height } = look;
  const sections = [...(look.spilling ? SPILLING : SECTIONS)].sort((a, b) => a.at - b.at);
  const at = sections.map((section) => section.at);

  // Foam is given for each part, so spread it over the part's points.
  const foamOf = (section: Section): number[] => {
    const { foam } = section;
    return [
      0, 0, 0, 0, foam[0] / 3, foam[0], foam[1], foam[1], foam[1], foam[1], foam[1],
      foam[2], foam[2], (foam[2] + foam[3]) / 2, foam[3], foam[3], foam[3], foam[4], foam[4], foam[4], foam[4],
      foam[5], foam[5], (foam[5] + foam[6]) / 2, foam[6], foam[6], foam[6] / 2, 0, 0, 0,
    ];
  };
  const guides = sections.map((section) => {
    const foam = foamOf(section);
    return Array.from({ length: POINTS }, (_, i) => {
      let x = section.points[i * 2];
      // A steeper wave has a shorter face, and can throw its lip further. All whitewater is alike.
      if (look.spilling && section.at >= -4 && i >= 3 && x > 0) x *= 1 + (look.length - 1) * Math.max(0, 1 - x / 10);
      else if (section.at > -3 && i >= 3 && x > 0) {
        if (i < 11 || section.at > 0) x *= look.length;
        else if (section.at < 0 && i < 21) x *= look.throw;
      }
      return [x, section.points[i * 2 + 1], foam[i]];
    });
  });
  const lines = Array.from({ length: POINTS }, (_, i) => [0, 1, 2].map((k) => {
    const value = guides.map((guide) => guide[i][k]);
    return { value, slope: slopes(at, value) };
  }));

  // Where each column sits between the guide points.
  const places: number[] = [];
  const start = {} as Record<Part, number>;
  let point = 0;
  for (const part of PARTS) {
    start[part.name] = places.length;
    for (let i = 0; i < part.points; i++, point++) {
      if (point > 0 && point < POINTS - 2) for (let j = 0; j < part.columns; j++) places.push(point + j / part.columns);
    }
  }
  places.push(POINTS - 2);
  const columns = places.length;
  const rows = Math.round((LAST - FIRST) / SPACING) + 1;
  const data = new Float32Array(rows * columns * 4);
  const facing = new Float32Array(rows * columns * 4);

  // A smooth curve pulled by four guide points at a time, and its direction.
  const pull = places.map((place) => {
    const first = Math.min(POINTS - 4, Math.floor(place) - 1);
    const t = place - first - 1;
    return {
      first,
      weight: [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6],
      turn: [-((1 - t) ** 2) / 2, (3 * t * t - 4 * t) / 2, (-3 * t * t + 2 * t + 1) / 2, (t * t) / 2],
    };
  });

  const guide = new Float64Array(POINTS * 3);
  const change = new Float64Array(POINTS * 3);
  let section = 0;
  for (let row = 0; row < rows; row++) {
    const s = FIRST + row * SPACING;
    while (section < sections.length - 2 && s > at[section + 1]) section++;
    const gap = at[section + 1] - at[section];
    const t = (s - at[section]) / gap;
    for (let i = 0; i < POINTS; i++) {
      for (let k = 0; k < 3; k++) {
        const { value, slope } = lines[i][k];
        const [a, b] = [value[section], value[section + 1]];
        const [ta, tb] = [slope[section] * gap, slope[section + 1] * gap];
        guide[i * 3 + k] = a + t * (ta + t * (3 * (b - a) - 2 * ta - tb + t * (2 * (a - b) + ta + tb)));
        change[i * 3 + k] = (ta + t * (2 * (3 * (b - a) - 2 * ta - tb) + t * 3 * (2 * (a - b) + ta + tb))) / gap;
      }
    }
    for (let column = 0; column < columns; column++) {
      const { first, weight, turn } = pull[column];
      let [x, y, foam, dx, dy, sx, sy] = [0, 0, 0, 0, 0, 0, 0];
      for (let j = 0; j < 4; j++) {
        const i = (first + j) * 3;
        x += weight[j] * guide[i];
        y += weight[j] * guide[i + 1];
        foam += weight[j] * guide[i + 2];
        dx += turn[j] * guide[i];
        dy += turn[j] * guide[i + 1];
        sx += weight[j] * change[i];
        sy += weight[j] * change[i + 1];
      }
      const size = Math.hypot(dx, dy);
      const [ahead, up] = [dy / size, -dx / size];
      const to = (row * columns + column) * 4;
      data[to] = x * height;
      data[to + 1] = y * height;
      data[to + 2] = foam;
      facing[to] = ahead;
      facing[to + 1] = up;
      facing[to + 2] = -(ahead * sx + up * sy);
      facing[to + 3] = foam;
    }
  }
  return { rows, columns, from: FIRST * height, spacing: SPACING * height, data, facing, start };
}
