import { Vector3, type WebGLRenderer } from 'three';
import type { BoardShape } from '../sim/boardShape.ts';
import { clamp } from '../sim/math.ts';
import { STANCE_CENTRE } from '../sim/world.ts';
import { footingAt } from './boardMesh.ts';
import { settle } from './body/settle.ts';
import type { Skeleton } from './body/skeleton.ts';
import type { Stance } from './body/stance.ts';
import type { Pose } from './pose.ts';
import { RiderFigure, UP, type Ground } from './rider.ts';

/** How far ahead of and behind the middle of the stance the feet are, m. */
const FRONT_FOOT = 0.31;
const BACK_FOOT = -0.37;
/** How far the hips and the chest are open towards the nose with no turn, and how much a full turn adds or takes, rad. */
const HIPS_OPEN = 0.42;
const OPEN = 0.72;
const LEADS = 0.75;
/** The legs from the deck to the body's middle, standing tall and folded right up, m. */
const TALL = 0.96;
const FOLDED = 0.42;

/**
 * Someone surfing. The feet and the middle of the body's weight come from the physics. How low they are, how far the
 * chest folds over the knees, and which way the shoulders point come from the legs, the push in them, the edge and the turn.
 */
export class SurferFigure extends RiderFigure {
  /** Eased numbers: how low, how far the shoulders lead a turn, how far over, how far the weight is back, and the way the head points, rad. */
  private low = 0.3;
  private lead = 0;
  private over = 0;
  private tail = 0;
  private trim = 0;
  private gaze = 0;
  private reach = 0;
  private extension = 0;
  private opening = 0;
  private impact = 0;
  private falling = 0;

  private shape: BoardShape;
  private length: number;

  constructor(renderer: WebGLRenderer, shape: BoardShape, length: number) {
    super(renderer, true);
    this.shape = shape;
    this.length = length;
  }

  setBoard(shape: BoardShape, length: number): void {
    this.shape = shape;
    this.length = length;
  }

  protected override footing(_along: number, x: number, z: number): number {
    return footingAt(this.shape, this.length, x, z);
  }

  protected override stand(pose: Pose, ground: Ground, _tow: Vector3, out: Stance, skeleton: Skeleton): void {
    const { nose, top, side, board, middle } = ground;
    const between = board.clone().addScaledVector(nose, STANCE_CENTRE);
    const legs = middle.clone().sub(between);
    const reach = legs.length();
    const body = legs.clone().divideScalar(Math.max(0.1, reach));
    const dt = this.took;
    const first = this.fresh || !this.wasStanding;
    const ease = (now: number, wanted: number, quick: number) => (first ? wanted : now + (wanted - now) * (1 - Math.exp(-quick * dt)));
    // Leg speed leads the arms through the push, and reverses as the knees absorb the landing.
    const rate = first || dt <= 0 ? 0 : (reach - this.reach) / dt;
    this.reach = reach;
    this.extension = ease(this.extension, clamp(rate / 1.6, -1, 1), 10);
    this.low = ease(this.low, clamp((TALL - reach) / (TALL - FOLDED) + 0.11 * clamp(pose.load - 1, -0.6, 1.4) + 0.1 * Math.abs(pose.edge), 0, 1), 12);
    this.lead = ease(this.lead, clamp(0.68 * pose.edge + 0.2 * pose.turnRate, -1, 1), 10);
    this.over = ease(this.over, clamp(pose.lean / 0.8, -1.4, 1.4), 9);
    this.tail = ease(this.tail, clamp(-body.dot(nose) * 1.2 - 1.2 * Math.min(0, pose.pressure[0]), 0, 1), 9);
    this.trim = ease(this.trim, pose.trim, 16);
    // Open on release, then catch the landing with the chest and hands as the load returns.
    const climbing = clamp(pose.boardVel[1] / 3, 0, 1);
    const flight = clamp(pose.clearance / 0.35, 0, 1);
    this.opening = ease(this.opening, Math.max(climbing * Math.max(0, this.extension), flight), 14);
    const catchLoad = first ? 0 : this.falling * clamp((pose.load - 1) / 2, 0, 1);
    this.impact = Math.max(catchLoad, first ? 0 : this.impact * Math.exp(-7 * dt));
    this.falling = ease(this.falling, flight * clamp(-pose.boardVel[1] / 3, 0, 1), 10);
    const { low, lead, over, tail, extension, opening, impact } = this;
    const drive = Math.max(0, this.trim);
    const fold = Math.max(impact, clamp(low - 0.6 * extension, 0, 1) * (1 - opening) * (0.65 + 0.35 * drive));
    const stall = Math.max(0, -this.trim);
    const [toes, heels] = [clamp(over, 0, 1), clamp(-over, 0, 1)];

    // The front foot points part of the way to the nose. The back one is square, and its heel comes up as the knee drops in.
    const spread = Math.max(0, skeleton.joints.shoulderR.z - 0.176);
    this.plant(out, 0, ground, STANCE_CENTRE + FRONT_FOOT + spread * 0.55, side.clone().multiplyScalar(0.8).addScaledVector(nose, 0.6), (0.18 + 0.12 * drive) * low * low, skeleton);
    const lift = (0.1 + 0.32 * low + 0.19 * drive) * (1 - 0.8 * flight) * (1 - 0.8 * heels) * (1 - 0.65 * stall);
    this.plant(out, 1, ground, STANCE_CENTRE + BACK_FOOT - spread * 0.35, side.clone().addScaledVector(nose, 0.1), Math.max(0.055, lift), skeleton);
    out.knees[0].copy(side).multiplyScalar(0.75).addScaledVector(nose, 0.6 + 0.32 * drive).addScaledVector(top, 0.25);
    out.knees[1].copy(side).multiplyScalar(0.8).addScaledVector(nose, 0.28 + 0.47 * low + 0.34 * drive + 0.19 * toes).addScaledVector(top, 0.1);

    // Shoulders turn before the board does: away from the nose into a turn to the toes, past it into one to the heels.
    const open = OPEN - LEADS * lead + 0.18 * drive;
    const way = (angle: number) => side.clone().multiplyScalar(Math.cos(angle)).addScaledVector(nose, Math.sin(angle));
    const facing = way(open);
    // Shoulders stay more level than the legs. Low down the chest folds over the front knee, and with the weight on the
    // tail it goes forward to balance.
    const upright = body.clone().addScaledVector(UP, 0.85).normalize();
    // When the front foot takes the load, reach over that knee. Keep the head up on a stall.
    const forward = 0.1 + 0.18 * low + 0.7 * tail + 0.46 * drive - 0.15 * stall + 0.19 * fold + 0.26 * impact;
    const spine = upright.clone().addScaledVector(facing, 0.12 + 0.64 * low - 0.28 * opening - 0.12 * heels - 0.12 * extension).addScaledVector(nose, forward).normalize();
    const tilt = new Vector3(...pose.bodyTilt);
    if (tilt.lengthSq() > 1e-8) spine.applyAxisAngle(tilt.clone().normalize(), tilt.length());
    out.chestUp.copy(spine);
    out.chestFacing.copy(facing).addScaledVector(spine, -facing.dot(spine)).normalize();
    const hipsWay = way(HIPS_OPEN - 0.22 * lead + 0.1 * drive);
    out.hipsUp.copy(body).addScaledVector(UP, 0.25).normalize().addScaledVector(hipsWay, 0.12 + 0.5 * low).addScaledVector(nose, 0.35 * tail + 0.16 * drive).normalize();
    out.hipsFacing.copy(hipsWay).addScaledVector(out.hipsUp, -hipsWay.dot(out.hipsUp)).normalize();

    // The head looks along the way they go, and into a turn before it comes.
    const { boardVel: v } = pose;
    const heading = Math.atan2(nose.z, nose.x);
    const going = Math.hypot(v[0], v[2]) > 1 ? Math.atan2(v[2], v[0]) : heading;
    const chestWay = Math.atan2(out.chestFacing.z, out.chestFacing.x);
    const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
    // A sliding board can move almost sideways. Look through the turn instead of over the shoulder.
    const line = heading + 0.45 * clamp(wrap(going - heading), -1, 1);
    const lookAhead = line + 0.58 * lead + 0.1 * pose.turnRate;
    this.gaze = ease(this.gaze, clamp(wrap(lookAhead - chestWay), -1.18, 1.18), 9);
    out.look.set(Math.cos(chestWay + this.gaze), -0.12 - 0.12 * drive + 0.065 * stall, Math.sin(chestWay + this.gaze)).normalize();
    out.crown.copy(UP).addScaledVector(spine, 0.45).normalize();

    // Front arm out ahead and low, back arm out behind. In a turn the inside hand goes down to the water.
    const right = new Vector3().crossVectors(out.chestFacing, spine);
    right.setY(0.45 * right.y).normalize();
    const level = out.chestFacing.clone().setY(0.25 * out.chestFacing.y).normalize();
    const inside = side.clone().multiplyScalar(Math.sign(over) || 1).setY(0).normalize();
    const breath = 0.012 * Math.sin(this.time * 2.3);
    out.hips.copy(middle).addScaledVector(spine, -0.1);
    const shoulders = out.hips.clone().addScaledVector(spine, 0.44);
    out.hands[0].copy(shoulders).addScaledVector(right, -0.47 + 0.06 * low - 0.06 * stall).addScaledVector(level, 0.22 - 0.04 * low + 0.05 * toes)
      .addScaledVector(UP, -0.25 + 0.07 * low + breath + 0.15 * extension + 0.22 * toes - 0.1 * heels - 0.11 * drive + 0.12 * stall)
      .addScaledVector(inside, 0.18 * heels).addScaledVector(nose, 0.12 * drive + 0.12 * Math.max(0, extension));
    out.hands[1].copy(shoulders).addScaledVector(right, 0.51 + 0.07 * stall).addScaledVector(level, 0.015 + 0.09 * low)
      .addScaledVector(UP, -0.19 + 0.1 * low - breath + 0.09 * extension - 0.32 * toes + 0.18 * heels - 0.08 * stall)
      .addScaledVector(inside, 0.22 * toes - 0.08 * heels).addScaledVector(nose, -0.11 * drive - 0.07 * extension);
    out.hands[0].addScaledVector(right, 0.24 * fold - 0.08 * opening).addScaledVector(UP, 0.17 * opening - 0.34 * fold);
    out.hands[1].addScaledVector(right, 0.08 * fold + 0.12 * opening).addScaledVector(UP, 0.12 * opening - 0.18 * impact);
    ([0, 1] as const).forEach((i) => {
      const away = i === 0 ? -1 : 1;
      out.hands[i].addScaledVector(right, away * spread * 1.65).addScaledVector(UP, 0.18 * pose.flail + 0.05 * pose.flail * Math.sin(this.time * 11 + 2 * i));
      out.elbows[i].copy(UP).multiplyScalar(-0.8).addScaledVector(right, 0.38 * away).addScaledVector(level, -0.6).normalize();
      this.easyHand(out, i, shoulders.clone().addScaledVector(right, 0.2 * away), UP.clone().negate().addScaledVector(right, 0.3 * away).normalize(), i === 0 ? 0.18 : 0.3, skeleton);
      out.grip[i] = i === 0 ? 0.045 : 0.092;
    });
    // Keep a little flex in both knees on a loaded rail. Let the legs extend on release.
    // The rounded body mass fractions total 1.01. Solve around the rider so distance
    // travelled down the line cannot pull the hips away from the simulated centre.
    const places = [out.hips, ...out.hands, ...out.feet];
    for (const point of places) point.sub(middle);
    settle(out, new Vector3(), skeleton, false, 0.045 * Math.abs(lead) * (1 - Math.max(0, extension)));
    for (const point of places) point.add(middle);
  }
}
