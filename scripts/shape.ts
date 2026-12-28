export type P = [number, number, number];
export type Weights = Map<string, number>;
export const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: P, b: P, s = 1): P => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: P, b: P): P => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: P): P => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const lerp = (a: P, b: P, t: number) => add(a, sub(b, a), t);
export const bell = (d: number, width: number) => Math.exp(-((d / width) ** 2));

/** Keep the spread of the hands and the feet on the deck. Move the arms with the shoulders. */
export function build([x, y, z]: P, breadth: number, inset: number): P {
  const side = Math.abs(z);
  const trunk = smooth(0.9, 1.21, y) * smooth(1.59, 1.45, y);
  const arm = smooth(0.18, 0.26, side) * smooth(0.82, 0.94, y);
  const width = breadth * smooth(0, 0.18, side) * Math.max(trunk, arm);
  // Slope from the neck to the outside of the shoulder. Move the arm and
  // its joints together, keeping the added width across the lower ribs.
  const shoulder = smooth(0.067, 0.19, side) * Math.max(smooth(1.19, 1.38, y) * smooth(1.52, 1.58, y), arm);
  return [x, y - 0.015 * shoulder, z + Math.sign(z) * (width - inset * shoulder)];
}

/** Shape changes follow the sides of each bone. Leave the underside of the foot untouched. */
export function contours(p: P, normal: P, j: Record<string, P>, of: Weights) {
  const s = p[2] > 0 ? 'R' : 'L';
  const joint = (name: string) => j[name + s];
  const [x, y] = p, z = Math.abs(p[2]);
  const around = (c: P, r: number) => bell(Math.hypot(...sub(p, c)), r);
  let move = 0, nail = 0;
  if (y > 1.15 && y < 1.59 && z < 0.27) {
    const clavicle = joint('clavicle')[1] + z * 0.13 - 0.013;
    const span = smooth(0.005, 0.048, z) * smooth(0.21, 0.145, z);
    if (x > 0.05) {
      move += span * (0.006 * bell(y - clavicle, 0.016) - 0.003 * bell(y - clavicle - 0.025, 0.02));
    } else if (x < -0.035) {
      move += 0.009 * bell(z - 0.102 - (y - 1.36) * 0.17, 0.048) * bell(y - 1.37, 0.095);
    }
    move += 0.007 * bell(z - 0.089, 0.054) * bell(y - (joint('shoulder')[1] + 0.086 - 0.23 * z), 0.046);
    move += 0.003 * around(joint('shoulder'), 0.09);
  }
  if (z > 0.26 && y > 0.85) {
    const wrist = joint('hand'), elbow = joint('elbow');
    const fore = sub(wrist, elbow);
    const t = dot(sub(p, elbow), fore) / dot(fore, fore);
    move += 0.006 * bell(t - 0.31, 0.24) - 0.0015 * bell(t - 0.87, 0.09);
    if (t > 0.88) {
      const along = sub(joint('finger31'), wrist);
      const back = unit(cross(along, sub(joint('finger51'), joint('finger21'))));
      if (s === 'R') back.forEach((v, i) => back[i] = -v);
      const dorsal = smooth(0.05, 0.65, dot(normal, back));
      for (let f = 1; f <= 5; f++) {
        const [base, mid, end, tip] = [1, 2, 3, 4].map(k => joint('finger' + f + k));
        const bone = sub(base, wrist);
        const run = dot(sub(p, wrist), bone) / dot(bone, bone);
        const toward = sub(p, lerp(wrist, base, run));
        const tendon = Math.abs(dot(toward, unit(cross(back, bone))));
        move += dorsal * (0.0046 * around(base, 0.017) + 0.0028 * bell(tendon, 0.006) * bell(run - 0.63, 0.35));
        if (![1, 2, 3].some(k => of.has('finger' + f + k + s))) continue;
        move += 0.0019 * around(mid, 0.014) + 0.001 * around(end, 0.011);
        const axis = unit(sub(tip, end));
        const across = unit(cross(axis, f === 1 ? sub(joint('finger31'), base) : back));
        const out = cross(across, axis);
        const at = sub(p, tip);
        const length = (dot(at, axis) + 0.007) / 0.007;
        const width = dot(at, across) / (f === 1 ? 0.007 : f === 5 ? 0.0045 : 0.0056);
        const top = dot(at, out) * (f === 1 ? -1 : 1);
        nail = Math.max(nail, smooth(0.001, 0.004, top) * smooth(1.65, 0.45, length ** 4 + width ** 4));
        for (const point of [mid, end]) {
          const crease = dot(sub(p, point), axis);
          move -= 0.0007 * bell(crease, 0.0025);
        }
      }
    }
  } else if (y < 0.72) {
    const knee = joint('knee'), ankle = joint('foot');
    const leg = sub(knee, ankle);
    const t = dot(sub(p, ankle), leg) / dot(leg, leg);
    const side = (z - Math.abs(lerp(ankle, knee, t)[2]));
    const rear = smooth(0.04, -0.045, x - knee[0]);
    move += (0.004 + 0.006 * rear) * bell(t - 0.68 - side * 0.95, 0.21);
    move += 0.006 * bell(y - knee[1], 0.033) * bell(side, 0.035) * (1 - rear);
    move += 0.004 * bell(y - knee[1] + 0.018, 0.027) * smooth(0.02, 0.05, Math.abs(side));
    move += 0.004 * bell(y - ankle[1] + 0.21 * side, 0.019) * bell(x - ankle[0], 0.023);
    if (y < 0.1) {
      move *= smooth(0.035, 0.062, y);
      for (let k = 1; k <= 5; k++) {
        const toe = joint('tip' + k);
        const d = sub(p, toe);
        const width = k === 1 ? 0.008 : 0.005;
        nail = Math.max(nail, smooth(0.35, 0.8, normal[1]) * smooth(1.6, 0.55, ((d[0] + 0.005) / width) ** 4 + (d[2] / width) ** 4));
        move += 0.0018 * bell(d[2] + (p[2] - ankle[2]) * 0.15, 0.007) * bell(d[0] + 0.085, 0.037) * smooth(0.025, 0.055, y);
      }
    }
  }
  return { place: add(p, normal, move), nail };
}

/** Add a little flexion to the last two joints. Move their rest positions with the skin. */
export function restFingers(v: P[], joints: Record<string, P>, weights: Weights[]) {
  for (const side of ['L', 'R']) {
    const hand = (n: number) => joints['finger' + n + side];
    const along = sub(hand(31), joints['hand' + side]);
    const across = sub(hand(51), hand(21));
    const inward = unit(side === 'R' ? cross(along, across) : cross(across, along));
    for (let f = 2; f <= 5; f++) {
      for (let k = 2; k <= 3; k++) {
        const base = hand(10 * f + k);
        const direction = sub(hand(10 * f + k + 1), base);
        const axis = unit(cross(direction, inward));
        const angle = (k === 2 ? 0.095 : 0.056) * (0.56 + f * 0.13);
        const bend = (p: P) => {
          const radial = cross(axis, sub(p, base));
          return add(add(p, radial, Math.sin(angle)), cross(axis, radial), 1 - Math.cos(angle));
        };
        const bone = 'finger' + f + k + side;
        for (const [i, of] of weights.entries()) {
          const share = (of.get(bone) ?? 0) + (k === 2 ? of.get('finger' + f + '3' + side) ?? 0 : 0);
          if (share) v[i] = lerp(v[i], bend(v[i]), share);
        }
        for (let n = k + 1; n <= 4; n++) joints['finger' + f + n + side] = bend(hand(10 * f + n));
      }
    }
  }
}
