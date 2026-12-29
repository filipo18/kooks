import type { RiderId } from '../src/sim/surf/gear.ts';
import { add, bell, cross, dot, lerp, smooth, sub, unit, type P, type Weights } from './shape.ts';

type UV = [number, number];
/** Parts in order are skin, eye, outer fabric, lining and cord. */
export type Point = { p: number; u: UV; part: 0 | 1 | 2 | 3 | 4 };
type Pattern = {
  rider: RiderId;
  joints: Record<string, P>;
  v: P[];
  weights: Weights[];
  suit: number[];
  near: Set<number>[];
  normal: P[];
};

/** Pull the lining taut across hollows. Limit how far the cloth can sink into a convex surface. */
function relax({ v, suit, near, normal, rider }: Pattern) {
  let shell = v.slice();
  const covered = v.flatMap(([x, y, z], i) => {
    if (!near[i].size || suit[i] <= -0.06) return [];
    const chest = smooth(0.06, 0.12, x) * smooth(0.21, 0.1, Math.abs(z)) * bell(y - 1.31, 0.115);
    const seat = smooth(0.74, 0.84, y) * smooth(1.09, 1, y) * smooth(0.105, 0.033, Math.abs(z));
    return [{ i, give: 0.002 + 0.028 * chest + 0.015 * seat }];
  });
  for (let pass = 0; pass < 65; pass++) {
    const next = shell.slice();
    for (const { i, give } of covered) {
      let mean: P = [0, 0, 0];
      for (const j of near[i]) mean = add(mean, shell[j], 1 / near[i].size);
      const candidate = lerp(shell[i], mean, 0.55);
      const sink = dot(sub(v[i], candidate), normal[i]);
      const smoothPoint = add(candidate, normal[i], Math.max(0, sink - give));
      const d = sub(smoothPoint, v[i]);
      // Keep the pattern from sliding down the limbs.
      const slide = add(d, normal[i], -dot(d, normal[i]));
      next[i] = add(smoothPoint, slide, -0.18);
    }
    shell = next;
  }
  return shell.map((p, i) => {
    if (suit[i] < -0.06) return v[i];
    const thickness = rider === 'maya' ? 0.0016 : 0.0027;
    const binding = rider === 'teo' ? 0.0018 : v[i][1] > 1.48 ? 0.0014 : 0.004;
    const edge = bell(suit[i], 0.016);
    const outer = add(lerp(v[i], p, smooth(-0.006, 0.043, suit[i])), normal[i], thickness + binding * edge);
    // Dense rings in the source mesh leave points even after many passes. Stretch the front
    // panel over one broad arc, blending it into the sides and into the shoulder yoke.
    const [x, y, z] = outer;
    const cover = smooth(0.055, 0.102, x) * smooth(0.20, 0.127, Math.abs(z)) * smooth(0.15, 0.073, Math.abs(y - 1.31));
    if (rider !== 'teo' && cover) {
      const centre = rider === 'sal' ? 0.128 : rider === 'maya' ? 0.15 : 0.154;
      const span = bell(Math.abs(z) - 0.079, 0.065) * bell(y - 1.306, 0.07);
      const arc = centre - 1.45 * z * z - 1.96 * (y - 1.29) ** 2 + (rider === 'sal' ? 0.005 : 0.009) * span;
      outer[0] += (arc - x) * cover;
    }
    // A short gusset drops between the legs, below the crease of the seat.
    if (rider === 'maya') {
      const centre = bell(z, 0.064) * smooth(0, 0.073, suit[i]) * smooth(0.94, 0.821, y);
      outer[1] -= 0.039 * centre;
      outer[2] *= 1 - 0.58 * centre;
    }
    return outer;
  });
}

/** Loose panels fall from the hips. Below the seat, keep the leg opening round as the thigh narrows. */
function shorts(p: P, joints: Record<string, P>): P {
  const [x, y, z] = p;
  const sign = Math.sign(z);
  const waist = joints.hipR[1] + 0.114 - y - 0.09 * x;
  const free = smooth(0.032, 0.16, waist);
  const hang = smooth(0.92, 0.73, y);
  const centre = lerp(joints.hipR, joints.kneeR, (joints.hipR[1] - y) / (joints.hipR[1] - joints.kneeR[1]));
  // The thigh is fuller at the front and along the inseam than at the outside.
  centre[0] += 0.012 * hang;
  centre[2] -= 0.017 * hang;
  const dx = x - centre[0], dz = Math.abs(z) - centre[2];
  const a = Math.atan2(dz, dx);
  const fall = 0.84 - y;
  const hem = smooth(0.78, 0.64, y);
  const pleat = (0.008 * Math.cos(a * 6 + 4 * fall + sign) + 0.005 * Math.cos(a * 9 - fall * 7)) * hang * (1 - 0.78 * hem);
  // The outside hangs clear of the leg. Leave the inseam where it is
  // so the hems still have room when the rear knee turns in.
  const flare = 0.019 * hem * smooth(-0.08, 0.72, Math.sin(a));
  const depth = 0.104 - 0.018 * hem + flare + pleat + 0.004 * bell(fall - 0.1 - 0.03 * Math.sin(a), 0.024);
  const lower: P = [centre[0] + depth * Math.cos(a), y - 0.009 * hang - 0.036 * hem,
    sign * (centre[2] + (0.098 - 0.018 * hem + flare + pleat + 0.004 * Math.sin(fall * 29 + a * 2)) * Math.sin(a))];
  const run = Math.abs(z) - 0.092 - 0.23 * waist;
  const ridge = 0.01 * bell(run, 0.023) + 0.008 * bell(run + 0.055 - 0.17 * waist, 0.015)
    - 0.005 * bell(run - 0.025, 0.016) + 0.004 * bell(waist - 0.15 + Math.abs(z) * 0.28, 0.017) * smooth(0.036, 0.106, Math.abs(z));
  const loose = add(p, unit([x, 0, z]), free * 0.014 + smooth(0.035, 0.1, waist) * ridge * smooth(-0.125, 0.065, x));
  loose[1] -= 0.059 * free * bell(y - 0.845, 0.105) * bell(z, 0.09);
  const panel = lerp(loose, lower, hang);
  // Leave room for the leg and the rolled lining even in the deepest pleat.
  if (panel[1] < 0.72) {
    const radius = Math.hypot(panel[0] - 0.034, Math.abs(panel[2]) - 0.126);
    const extra = Math.max(0, 0.09 + 0.68 * pleat - radius) * smooth(0.72, 0.665, panel[1]);
    panel[0] += (panel[0] - 0.034) * extra / radius;
    panel[2] += (panel[2] - sign * 0.126) * extra / radius;
  }
  return panel;
}

/** Split only long edges inside a panel. Both faces sharing an edge use its same midpoint. */
function refine({ v, weights, suit }: Pattern, points: Point[], source: number[]) {
  const middle = new Map<number, number>();
  const midpoint = (a: number, b: number) => {
    const { p: i, u } = points[a], { p: j, u: w } = points[b];
    if (Math.min(suit[i], suit[j]) < 0.002 || Math.hypot(...sub(v[i], v[j])) < 0.017) return -1;
    const key = Math.min(a, b) * 65536 + Math.max(a, b);
    if (!middle.has(key)) {
      const p = v.push(lerp(v[i], v[j], 0.5)) - 1;
      weights.push(blend(weights[i], weights[j], 0.5));
      suit.push((suit[i] + suit[j]) * 0.5);
      middle.set(key, points.push({ p, u: [(u[0] + w[0]) / 2, (u[1] + w[1]) / 2], part: 2 }) - 1);
    }
    return middle.get(key)!;
  };
  const out: number[] = [];
  for (let t = 0; t < source.length; t += 3) {
    const tri = source.slice(t, t + 3);
    const mid = tri.map((i, k) => midpoint(i, tri[(k + 1) % 3]));
    const count = mid.filter(i => i >= 0).length;
    if (!count) {
      out.push(...tri);
      continue;
    }
    const start = mid.findIndex((m, k) => m >= 0 && (count === 3 || mid[(k + 2) % 3] < 0));
    const [a, b, c] = [0, 1, 2].map(k => tri[(start + k) % 3]);
    const [ab, bc, ca] = [0, 1, 2].map(k => mid[(start + k) % 3]);
    if (count === 1) out.push(a, ab, c, ab, b, c);
    if (count === 2) out.push(a, ab, c, ab, bc, c, ab, b, bc);
    if (count === 3) out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return out;
}

function blend(a: Weights, b: Weights, t: number) {
  const of = new Map<string, number>();
  for (const [name, weight] of a) of.set(name, weight * (1 - t));
  for (const [name, weight] of b) of.set(name, (of.get(name) ?? 0) + weight * t);
  return of;
}

/** Bunch the fabric at the sides of the waist. The finer wrinkles come from the bend map. */
function waistFold(p: P): P {
  const [x, y, z] = p;
  const side = smooth(0.048, 0.137, Math.abs(z)) * smooth(0.214, 0.164, Math.abs(z));
  const d = y - 1.106 - 0.22 * x;
  const lift = 0.0038 * bell(d + 0.036, 0.015) + 0.0043 * bell(d - 0.005 + 0.23 * x, 0.013)
    + 0.002 * bell(d - 0.051, 0.014);
  return add(p, unit([x, 0, z]), side * lift);
}

/** Cut the skin and cloth separately. Each crossing has two copies of the same interpolated weights. */
export function dress(pattern: Pattern, points: Point[], source: number[]) {
  const { v, weights, suit, joints, rider } = pattern;
  const shell = relax(pattern);
  const cloth = (p: P) => rider === 'teo' ? shorts(p, joints) : waistFold(p);
  if (rider === 'teo') {
    // Inside the opening the leg moves with the thigh. Give the knee its full
    // range of motion below the hem, where it is clear of the loose fabric.
    for (const [i, p] of v.entries()) {
      if (p[1] < 0.16 || p[1] > 0.69) continue;
      const side = p[2] > 0 ? 'R' : 'L';
      // Leave the shin and ankle in place as the back of the calf presses flat.
      if (p[1] < 0.565) {
        const muscle = smooth(0.16, 0.31, p[1]) * smooth(0.565, 0.475, p[1]) * Math.min(1, Math.max(0, (0.092 - p[0]) / 0.15));
        weights[i] = blend(weights[i], new Map([['calf' + side, 1]]), muscle);
        continue;
      }
      const share = smooth(0.565, 0.595, p[1]);
      weights[i] = blend(weights[i], new Map([['thigh2' + side, 1]]), share);
    }
  }
  const skin = v.slice();
  for (let i = 0; i < v.length; i++) if (suit[i] > 0) v[i] = shell[i];
  // The folded lining moves with the hem. The panel above it blends back
  // into the hip so that the belt stays still as the fabric swings.
  const hang = (p: P, of: Weights) => {
    if (rider !== 'teo' || p[1] > 0.815) return of;
    const side = p[2] > 0 ? 'R' : 'L';
    return blend(of, new Map([['hem' + side, 1]]), smooth(0.815, 0.66, p[1]));
  };
  const index: number[] = [];
  const cuts = new Map<string, number[]>();
  const extra: AddPoint = (place, of, inside, u, part) => {
    const p = v.push(place) - 1;
    weights.push(of);
    suit.push(inside);
    return points.push({ p, u, part }) - 1;
  };
  function cut(a: number, b: number) {
    const key = a < b ? a + ',' + b : b + ',' + a;
    if (cuts.has(key)) return cuts.get(key)!;
    const { p: i, u } = points[a], { p: j, u: w } = points[b];
    const t = suit[i] / (suit[i] - suit[j]);
    const uv: UV = [u[0] + (w[0] - u[0]) * t, u[1] + (w[1] - u[1]) * t];
    const of = blend(weights[i], weights[j], t);
    const inner = lerp(skin[i], skin[j], t);
    const outer = lerp(shell[i], shell[j], t);
    const leg = rider === 'teo' && inner[1] < 0.7;
    const collar = inner[1] > 1.48;
    const path = [cloth(outer)];
    const drape = hang(path[0], of);
    if (collar) {
      // Round the top of the seal back toward the neck. Each ring
      // follows the same skin weights, including under the chin.
      path.push(add(lerp(outer, inner, 0.35), [0.0005, 0.0012, 0]));
      path.push(add(lerp(outer, inner, 0.8), [0.0004, 0.0009, 0]));
    }
    if (leg) {
      // Turn the fabric up inside the open hem. The leg runs on into its shadow.
      const inside = lerp(path[0], [inner[0], path[0][1], inner[2]], 0.045);
      path.push(inside, add(inside, [0, 0.035, 0]));
    }
    path.push(inner);
    const pair = [extra(inner, of, -0.0005, uv, 0), extra(outer, of, 0.0005, uv, 2)];
    // The lining and laces use two small swatches in the unused corner of the eye map.
    const u0 = 0.976 + 0.005 * (cuts.size % 2);
    for (const [k, place] of path.entries()) {
      const y = collar ? 0.991 + k * 0.002 : 0.976 + k * 0.004;
      pair.push(extra(place, k < 3 && leg ? drape : of, 0.001, [u0, y], 3));
    }
    cuts.set(key, pair);
    return pair;
  }
  for (let offset = 0; offset < source.length; offset += 3) {
    const tri = source.slice(offset, offset + 3);
    const sides: number[][] = [[], []];
    const edges: number[][] = [];
    for (let k = 0; k < 3; k++) {
      const a = tri[k], b = tri[(k + 1) % 3];
      const side = Number(suit[points[a].p] > 0);
      if (side) points[a].part = 2;
      sides[side].push(a);
      if (side === Number(suit[points[b].p] > 0)) continue;
      const pair = cut(a, b);
      sides[0].push(pair[0]);
      sides[1].push(pair[1]);
      edges[side] = pair;
    }
    for (const side of sides) for (let k = 2; k < side.length; k++) index.push(side[0], side[k - 1], side[k]);
    if (edges.length) {
      const [a, b] = edges;
      for (let k = 2; k + 1 < a.length; k++) index.push(a[k], b[k], b[k + 1], a[k], b[k + 1], a[k + 1]);
    }
  }
  const finished = rider === 'teo' ? refine(pattern, points, index) : index;
  const panels = new Set(points.filter(point => point.part === 2).map(point => point.p));
  for (const i of panels) {
    v[i] = cloth(v[i]);
    weights[i] = hang(v[i], weights[i]);
  }
  if (rider === 'teo') drawstring(pattern, points, finished, extra);
  return finished;
}

type AddPoint = (place: P, of: Weights, inside: number, u: UV, part: Point['part']) => number;

/** A pair of loops and loose ends tied at the centre of the waistband. */
function drawstring({ joints, v, weights }: Pattern, points: Point[], index: number[], extra: AddPoint) {
  const y = joints.hipR[1] + 0.078;
  const front = points.filter(({ p, part }) => part === 2 && Math.abs(v[p][2]) < 0.036 && Math.abs(v[p][1] - y) < 0.04);
  const anchor = front.sort((a, b) => v[b.p][0] - v[a.p][0])[0].p;
  const x = v[anchor][0] - 0.004;
  for (const s of [-1, 1]) {
    const guide: P[] = [[x - 0.01, y, s * 0.016], [x + 0.005, y, s * 0.015], [x + 0.012, y - 0.004, 0],
      [x + 0.016, y - 0.002 + 0.006 * s, s * 0.034], [x + 0.022, y - 0.01 + 0.007 * s, s * 0.039], [x + 0.022, y - 0.017 + 0.005 * s, s * 0.027],
      [x + 0.016, y - 0.006, 0], [x + 0.019, y - 0.026, s * 0.009], [x + 0.026, y - 0.084 + s * 0.018, s * 0.023]];
    const path = guide.flatMap((p, i) => {
      if (!i) return [p];
      return [lerp(guide[i - 1], p, 0.25), lerp(guide[i - 1], p, 0.75)];
    });
    path.push(guide[guide.length - 1]);
    let previous: number[] = [];
    for (const [k, place] of path.entries()) {
      const axis = unit(sub(path[Math.min(k + 1, path.length - 1)], path[Math.max(0, k - 1)]));
      const up = unit(cross(axis, [1, 0, 0])), side = cross(axis, up);
      const ring = Array.from({ length: 6 }, (_, j) => {
        const a = j * Math.PI / 3;
        const p = add(add(place, up, Math.cos(a) * 0.003), side, Math.sin(a) * 0.003);
        return extra(p, weights[anchor], 0.01, [0.989 + j * 0.002, 0.976 + k * 0.001], 4);
      });
      if (k) for (let j = 0; j < ring.length; j++) {
        const n = (j + 1) % ring.length;
        index.push(previous[j], previous[n], ring[j], ring[j], previous[n], ring[n]);
      }
      previous = ring;
    }
  }
}
