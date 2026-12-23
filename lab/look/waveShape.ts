import type { WaveTable } from '../../src/sim/surf/wave.ts';

/** Head-high: metres from still water to the top of the wave where it breaks. */
export const HEIGHT = 2;
/** How fast the wave runs at the beach, and how fast the break runs along it, m/s. */
export const SPEED = 6.6;
export const PEEL = 7.5;

const GRAVITY = 9.81;
/** How fast the lip is thrown ahead of the wave, and upwards, m/s. */
const THROW = 3;
const LIFT = 0.55;
/** The lip starts to throw this far ahead of the break, m. */
const FIRST = 0.8;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

type Point = [ahead: number, height: number, foam: number];

/**
 * One cut across the wave, as the 22 points a smooth curve is drawn from: flat water, up the face, along the
 * underside of the lip to its tip, back over the top, and down the back. The lip is a jet: each bit of water flies
 * on its own from the moment it left the top, so further behind the break it hangs further down.
 */
function cut(s: number): Point[] {
  const near = smooth(38, 2, s);
  const steep = smooth(26, 0.5, s) ** 1.5;
  const height = HEIGHT * mix(0.5, 1, near);
  const trough = mix(-0.03, -0.16, near);
  const lands = 0.74;
  const flown = Math.min(lands, Math.max(0, (FIRST - s) / PEEL));
  const thrown = smooth(0, 0.42, flown);
  const landed = smooth(-4.6, -8, s);

  // The face: a slice of an ellipse that leans past upright as the lip goes.
  const root = mix(mix(0.015, 0.09, steep), 0.34, thrown);
  const top = height - root;
  const turn = mix(mix(1.05, 1.5, steep), 2.55, thrown);
  const wide = mix(mix(6.5, 1.75, steep), 1.2, thrown);
  const tall = (top - trough) / (1 - Math.cos(turn));
  const rootX = mix(0, 0.12, thrown);
  const middle = rootX + wide * Math.sin(turn);
  const face = (part: number): Point => {
    const angle = turn * part;
    const x = middle - wide * Math.sin(angle);
    const y = trough + tall * (1 - Math.cos(angle));
    // Far from the break the face is a plain round swell.
    const t = part;
    const swell = trough + (top - trough) * t * t * (3 - 2 * t);
    return [mix(middle * (1 - t), x, 0.25 + 0.75 * steep), mix(swell, y, 0.25 + 0.75 * steep), 0];
  };
  const jet = (share: number, thick: number): Point => {
    const t = flown * share;
    const vy = LIFT - GRAVITY * t;
    const long = Math.hypot(THROW, vy);
    return [rootX + THROW * t - (vy / long) * thick, top + LIFT * t - (GRAVITY * t * t) / 2 + (THROW / long) * thick, 0];
  };
  const back = (x: number) => height / Math.cosh(x / mix(7, 4.4, near)) ** 2;
  const edge = smooth(0.02, 0.2, flown);
  const points: Point[] = [
    [40, 0, 0], [20, 0, 0], [11, 0, 0], [middle + 4, trough * 0.25, 0], [middle + 1.6, trough * 0.8, 0],
    face(0), face(0.22), face(0.42), face(0.62), face(0.82), face(1),
    jet(0.35, 0), jet(0.7, 0), jet(0.93, 0),
    jet(1, mix(root * 0.3, 0.03, thrown)),
    jet(0.93, mix(root * 0.6, 0.09, thrown)), jet(0.6, mix(root * 0.8, 0.17, thrown)), jet(0.2, mix(root * 0.9, 0.27, thrown)),
    [-0.45, back(0.12), 0], [-2.2, back(1.9), 0], [-6.5, back(6.2), 0], [-13, back(12.7), 0], [-30, 0, 0],
  ];
  // Foam: the edge of the lip tears up first, then the outside of the curtain.
  points[13][2] = 0.5 * edge;
  points[14][2] = edge;
  points[15][2] = 0.9 * edge;
  points[16][2] = 0.62 * smooth(0.05, 0.4, flown);
  points[17][2] = 0.4 * smooth(0.2, 0.6, flown);
  if (landed > 0) {
    // Broken: a rough heap that runs on ahead and sinks slowly, with foam left behind it.
    const old = smooth(-8, -60, s);
    const heap = mix(1.25, 0.6, old);
    const shape: Point[] = [
      [40, 0, 0], [20, 0, 0], [11, 0, 0], [7, 0, 0.0], [5, -0.03, 0.05],
      [4, 0, 0.5], [3.7, 0.1, 1], [3.5, 0.3, 1], [3.2, 0.5, 1], [2.9, 0.68, 1], [2.5, 0.82, 1],
      [2.1, 0.92, 1], [1.7, 0.98, 1], [1.2, 1, 1], [0.7, 1, 1], [0.2, 0.98, 1], [-0.4, 0.94, 1], [-1.1, 0.86, 0.95],
      [-2, 0.74, 0.9], [-4, 0.5, 0.8], [-8, 0.24, 0.7], [-14, 0.08, 0.62], [-30, 0, 0.5],
    ].map(([x, y, f]) => [x - 2.2 * (1 - landed) - 0.8 * old * Math.sign(Math.max(0, x)), y * heap, f]);
    for (let i = 0; i < points.length; i++) for (let k = 0; k < 3; k++) points[i][k] = mix(points[i][k], shape[i][k], landed);
    points[0][0] = 40;
  }
  return points;
}

const COLUMNS = 176;
/** The columns at the edge of the lip and on top of the wave. */
export const LIP = [Math.round((14 / 22) * (COLUMNS - 1)), Math.round((18 / 22) * (COLUMNS - 1))];

/** The whole wave as a folding sheet, in the game's own format. */
export function drawWave(columns = COLUMNS, from = -30, to = 40, spacing = 0.25): WaveTable {
  const rows = Math.round((to - from) / spacing) + 1;
  const data = new Float32Array(rows * columns * 4);
  for (let row = 0; row < rows; row++) {
    const points = cut(from + row * spacing);
    const last = points.length - 1;
    for (let column = 0; column < columns; column++) {
      const at = (column / (columns - 1)) * last;
      const i = Math.min(last - 1, Math.floor(at));
      const t = at - i;
      // A cubic B-spline: smooth everywhere, so light runs over it without creases.
      const weights = [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
      for (let k = 0; k < 3; k++) {
        const ends = (n: number) => (n < 0 ? 2 * points[0][k] - points[1][k] : n > last ? 2 * points[last][k] - points[last - 1][k] : points[n][k]);
        let sum = 0;
        for (let w = 0; w < 4; w++) sum += weights[w] * ends(i - 1 + w);
        data[(row * columns + column) * 4 + k] = k === 2 ? Math.min(1, Math.max(0, sum)) : sum;
      }
    }
  }
  return { rows, columns, from, spacing, data };
}
