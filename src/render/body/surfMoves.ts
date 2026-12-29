import { Vector3 } from 'three';
import { clamp, smoothstep } from '../../sim/math.ts';
import type { Pose } from '../pose.ts';

type Triple = [number, number, number];

/**
 * Hips in cm from stance centre, along the board, up and towards the toes.
 * Legs in degrees: front and rear knee towards the nose, then rear heel lift.
 * Belt and ribs in degrees: bow towards the nose, incline towards the toes,
 * turn from facing across the board to facing the nose.
 * Wrists in cm from between the shoulders: out, down or up, forward from the chest.
 */
function key(hips: Triple, legs: Triple, belt: Triple, ribs: Triple, front: Triple, rear: Triple) {
  return {
    hips: new Vector3(...hips), legs: new Vector3(...legs),
    belt: new Vector3(...belt), ribs: new Vector3(...ribs),
    front: new Vector3(...front), rear: new Vector3(...rear),
  };
}

type Shape = ReturnType<typeof key>;

const trim = key([-7, 77, -9], [37, 26, 2], [6, 1, 23], [22, 10, 43], [35, -39, 23], [42, -39, 13]);
const soft = key([-4, 70, -12], [42, 38, 3], [11, 3, 27], [31, 16, 50], [42, -33, 30], [49, -32, 13]);
const fold = key([-11, 48, -15], [46, 68, 17], [31, 16, 42], [67, 27, 62], [43, -48, 22], [45, -34, 17]);
const held = key([-9, 51, -14], [42, 60, 14], [23, 12, 35], [55, 22, 52], [38, -40, 19], [49, -32, 19]);

const reach = key([2, 74, -9], [54, 35, 14], [18, 8, 24], [44, 13, 35], [60, -26, 32], [51, -38, 13]);
const load = key([-4, 55, -12], [50, 59, 14], [22, 14, 33], [52, 23, 50], [46, -47, 21], [52, -47, 18]);
const extend = key([0, 79, -8], [46, 31, 8], [9, 6, 18], [26, 11, 34], [46, -23, 21], [63, -11, 15]);
const stall = key([-17, 61, -12], [36, 36, 4], [4, 3, 26], [18, 9, 54], [44, -3, 34], [43, -30, 24]);

const toes = {
  entry: key([-6, 70, -7], [39, 35, 4], [11, 23, 16], [32, 27, 9], [54, -24, 32], [45, -35, 18]),
  low: key([-13, 51, -9], [41, 54, 10], [34, 41, 25], [70, 49, 29], [44, -57, 26], [49, -32, 24]),
  drive: key([-6, 65, -5], [37, 34, 5], [15, 36, 16], [35, 41, 6], [52, -21, 33], [40, -43, 18]),
};
const heels = {
  entry: key([-7, 70, -11], [42, 32, 4], [11, -21, 34], [25, -19, 79], [52, -29, 31], [49, -24, 21]),
  low: key([-13, 51, -15], [48, 48, 8], [24, -40, 42], [41, -31, 88], [52, -52, 23], [50, -9, 36]),
  drive: key([-7, 65, -10], [40, 38, 4], [11, -36, 36], [28, -29, 80], [52, -37, 24], [48, -18, 30]),
};

const wind = key([-15, 75, -9], [38, 40, 9], [4, 24, 19], [6, 28, 20], [48, -17, 26], [43, 36, 24]);
const snap = key([-14, 58, -13], [49, 52, 8], [16, -24, 42], [36, -19, 94], [48, -42, 30], [54, -24, 26]);
const cut = key([-13, 69, -11], [38, 39, 6], [8, 24, 13], [18, 30, 3], [36, -4, 42], [65, -12, 22]);
const rebound = key([-8, 52, -13], [44, 58, 12], [25, 16, 29], [58, 18, 48], [45, -49, 29], [52, -41, 20]);

const tunnel = key([-10, 48, -13], [50, 67, 17], [30, 11, 33], [63, 23, 32], [45, -32, 24], [74, -18, 8]);

const takeoff = key([-7, 62, -10], [46, 51, 10], [22, 10, 32], [42, 17, 47], [46, -34, 24], [46, -41, 22]);
const tuck = key([6, 51, -14], [52, 69, 13], [22, 9, 18], [52, 16, 29], [50, 4, 26], [58, 31, 20]);
const reachDown = key([4, 76, -9], [42, 37, 5], [12, 4, 22], [28, 12, 44], [57, -22, 23], [57, -26, 22]);
const absorb = key([-8, 49, -14], [46, 61, 14], [28, 17, 32], [59, 22, 43], [50, -56, 23], [45, -49, 18]);

/** Reverse the turn around a half-open chest. The front foot stays left. */
function otherRail(shape: Shape): Shape {
  const opposite = emptyShape();
  blend(shape, shape, 0, opposite);
  for (const part of [opposite.belt, opposite.ribs]) {
    part.y = -part.y;
    part.z = 90 - part.z;
  }
  return opposite;
}

const leftWind = otherRail(wind);
const leftSnap = otherRail(snap);
const leftCut = otherRail(cut);
const leftRebound = otherRail(rebound);

function blend(a: Shape, b: Shape, t: number, out: Shape): Shape {
  for (const part of ['hips', 'legs', 'belt', 'ribs', 'front', 'rear'] as const) {
    out[part].lerpVectors(a[part], b[part], t);
  }
  return out;
}

export class SurfMoves {
  private readonly target = emptyShape();
  private readonly move = emptyShape();
  private stroke = 0;
  private pressing = false;
  private rail = 0;
  private elapsed = 0;
  private depth = 0;
  private held = 0;
  private cover = 0;
  private air = 0;
  private landing = 0;

  sample(pose: Pose, time: number, covered: number, dt: number, first: boolean) {
    const { target } = this;
    const shift = Math.sin(6.6 * time + 0.6 * Math.sin(2.5 * time));
    const weight = clamp(0.5 + 0.38 * shift + 0.18 * (pose.load - 1), 0, 1);
    blend(trim, soft, weight, target);

    const tail = Math.max(0, -pose.trim);
    const edge = Math.abs(pose.edge);
    const wanted = clamp(pose.bend - tail * 0.78, 0, 1);
    if (first) this.depth = wanted;
    this.pump(pose, dt, first);
    blend(target, stall, tail, target);
    this.carve(pose, edge, tail, dt, first);

    // The waist settles first. Keep folding the ribs and reaching through the low point.
    this.depth += clamp(wanted - this.depth, -3.7 * dt, 2.7 * dt);
    const low = smoothstep(0, 1, this.depth);
    if (first || this.depth === 0) this.held = 0;
    if (this.depth > 0.95) this.held += dt;
    const finish = smoothstep(0, 0.15, this.held);
    const upper = low * (0.65 + 0.35 * finish);
    const free = 1 - 0.52 * edge;
    const height = target.hips.y + (fold.hips.y - target.hips.y) * low;
    target.hips.lerp(fold.hips, low * free).setY(height);
    target.legs.lerp(fold.legs, low * free);
    target.belt.lerp(fold.belt, upper * free);
    target.ribs.lerp(fold.ribs, upper * free);
    target.front.lerp(fold.front, upper * free);
    target.rear.lerp(fold.rear, upper * free);
    blend(target, held, smoothstep(0.15, 0.54, this.held) * low * (1 - edge), target);

    const inside = smoothstep(0, 0.55, covered);
    this.cover = first ? inside : this.cover + clamp(inside - this.cover, -3 * dt, 3.5 * dt);
    blend(target, tunnel, this.cover, target);
    target.rear.z += this.cover * (pose.wave?.side ?? 1) * 24;
    if (pose.mode === 'paddling') blend(target, takeoff, 1, target);
    this.fly(pose, dt, first);
    return target;
  }

  private pump(pose: Pose, dt: number, first: boolean) {
    const { target } = this;
    // Reach ahead of the dip. A short tap only starts the reach.
    const pressing = pose.trim > 0.05;
    if (first || (pressing && !this.pressing)) this.stroke = 0;
    this.pressing = pressing;
    if (pressing || this.stroke > 0) {
      this.stroke += dt;
      const weight = pressing ? Math.min(1, 1.5 * pose.trim + smoothstep(0.08, 0.18, this.stroke)) : 1 - smoothstep(0.65, 0.98, this.stroke);
      blend(reach, load, smoothstep(0.12, 0.41, this.stroke), this.move);
      blend(this.move, extend, smoothstep(0.48, 0.78, this.stroke), this.move);
      blend(target, this.move, weight * (1 - 0.6 * smoothstep(0.8, 1.2, this.stroke)), target);
      if (!pressing && (this.stroke < 0.18 || weight === 0 || pose.trim < 0 || pose.edge || pose.bend > 0)) this.stroke = 0;
    }
  }

  private carve(pose: Pose, edge: number, tail: number, dt: number, first: boolean) {
    const { target } = this;
    // Change rails to start another arc. Keep driving if the same rail stays in.
    const rail = edge > 0.05 ? Math.sign(pose.edge) : 0;
    this.elapsed = first || this.rail !== rail ? 0 : this.elapsed + dt;
    this.rail = rail;
    if (!rail) return;
    const arc = rail > 0 ? toes : heels;
    const force = smoothstep(0.35, 1.4, Math.abs(pose.turnRate) * pose.speed / 9.81);
    const dip = smoothstep(0.01, 0.275, this.elapsed) * (0.72 + 0.28 * Math.max(force, smoothstep(1, 1.8, pose.load)));
    blend(arc.entry, arc.low, dip, this.move);
    blend(this.move, arc.drive, smoothstep(0.405, 0.79, this.elapsed), this.move);
    // The hips start up before the leading hand reaches the water.
    const through = smoothstep(0.17, 0.45, this.elapsed);
    const rise = smoothstep(0.57, 0.85, this.elapsed);
    for (const part of ['ribs', 'front', 'rear'] as const) {
      this.move[part].lerpVectors(arc.entry[part], arc.low[part], through).lerp(arc.drive[part], rise);
    }
    const high = pose.wave ? pose.boardPos[1] / pose.wave.height : 0;
    const climbing = smoothstep(0.2, 1.2, pose.boardVel[1]);
    const sliding = smoothstep(0.1, 0.64, Math.abs(pose.slide));
    const uphill = rail === pose.wave?.side;
    const lip = uphill ? smoothstep(0.25, 0.44, high) * climbing * (1 - 0.55 * this.depth) : smoothstep(0.4, 0.72, high);
    const crest = uphill ? (rail > 0 ? wind : leftWind) : (rail < 0 ? snap : leftSnap);
    blend(this.move, crest, lip, this.move);
    if (tail > 0) {
      const wrap = smoothstep(0.33, 0.66, this.elapsed);
      blend(this.move, rail > 0 ? cut : leftCut, tail * (0.5 + 0.5 * sliding), this.move);
      blend(this.move, rail > 0 ? rebound : leftRebound, tail * wrap, this.move);
    }
    blend(target, this.move, edge, target);
  }

  private fly(pose: Pose, dt: number, first: boolean) {
    const { target } = this;
    blend(target, reachDown, pose.launch, target);
    if (first) this.air = this.landing = 0;
    const flight = smoothstep(0.01, 0.18, pose.clearance);
    const dropping = smoothstep(0.2, 2.6, -pose.boardVel[1]);
    if (flight > 0) {
      this.landing = 0;
      this.air = Math.max(this.air, flight);
      blend(tuck, reachDown, dropping, this.move);
      blend(target, this.move, this.air, target);
    } else {
      this.landing = Math.max(0, this.landing - dt);
      if (this.air > 0 && pose.load > 1.1) {
        this.landing = 0.43 * this.air;
        this.air = 0;
      }
      this.air = Math.max(0, this.air - 4 * dt);
      blend(target, reachDown, this.air, target);
      blend(target, absorb, smoothstep(0, 0.27, this.landing), target);
    }
  }
}

function emptyShape(): Shape {
  return key([0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]);
}
