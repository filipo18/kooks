import { Quaternion, Vector3, type WebGLRenderer } from 'three';
import type { BoardShape } from '../sim/boardShape.ts';
import { clamp, smoothstep } from '../sim/math.ts';
import { STANCE_CENTRE } from '../sim/world.ts';
import { footingAt } from './boardMesh.ts';
import { limitLegs, settle } from './body/settle.ts';
import type { Skeleton } from './body/skeleton.ts';
import type { Stance } from './body/stance.ts';
import type { Pose } from './pose.ts';
import { RiderFigure, UP, type Ground } from './rider.ts';

/** How far ahead of and behind the middle of the stance the feet are, m. */
const FRONT_FOOT = 0.31;
const BACK_FOOT = -0.37;
// Pace of weight shifts, extra knee bend in metres, lean and arm travel.
const STYLE = {
  maya: { pace: 1, bend: 0.023, lean: 1, sweep: 1.05 },
  teo: { pace: 0.94, bend: 0.067, lean: 1.25, sweep: 0.91 },
  noa: { pace: 1.32, bend: 0.034, lean: 1.04, sweep: 1.17 },
  sal: { pace: 0.8, bend: 0, lean: 0.72, sweep: 0.74 },
};

/** The legs from the deck to the body's middle, standing tall and folded right up, m. */
const TALL = 0.96;
const FOLDED = 0.42;

/** The quickest a hand is thrown across the body, m/s. */
const HAND_SPEED = 7;

/**
 * Someone surfing. The feet and the middle of the body's weight come from the physics. How low they are, how far the
 * chest folds over the knees, and which way the shoulders point come from the legs, the push in them, the edge and the turn.
 */
export class SurferFigure extends RiderFigure {
  /** These follow the same turn at different rates, starting with the eyes. */
  private low = 0.3;
  private lead = 0;
  private hipTurn = 0;
  private cover = 0;
  private pump = 0;
  private over = 0;
  private tail = 0;
  private trim = 0;
  private gaze = 0;
  private reach = 0;
  private extension = 0;
  private opening = 0;
  private readonly previousHips = new Vector3();
  private readonly previousHands = [new Vector3(), new Vector3()];
  private rail = 0;
  private shock = 0;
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
    const { pace, bend, lean, sweep } = STYLE[this.rider];
    const t = pose.time * pace;
    const balance = Math.sin(3.7 * t + 0.5 * Math.sin(2.1 * t)) + 0.46 * Math.sin(6.7 * t);
    const shift = Math.sin(t * 2.74 + 1.6) + 0.38 * Math.sin(t * 5.2);
    const { wave, boardPos: p, riderPos: m } = pose;
    const high = wave ? smoothstep(0.35, 0.8, p[1] / wave.height) : 0;
    const head = (i: number) => p[i] + 1.55 * (m[i] - p[i]);
    const covered = wave?.barrelAt(head(0), head(1), head(2), pose.time) ?? 0;
    this.covered = covered;
    this.cover = ease(this.cover, smoothstep(0, 0.55, covered), 9);

    // Look into the turn on the first input. The shoulders wind up against the board
    // and release as the tail slides. The pelvis follows the shoulder.
    const slide = clamp(pose.slide, -1, 1);
    const intent = clamp(pose.edge + 0.08 * pose.turnRate, -1, 1);
    this.gaze = ease(this.gaze, intent, 34);
    this.lead = ease(this.lead, intent + 0.42 * slide, 14 * pace);
    this.hipTurn = ease(this.hipTurn, this.lead, 9 * pace);
    this.over = ease(this.over, clamp(0.6 * pose.lean + 0.72 * this.hipTurn, -1, 1), 12 * pace);
    this.tail = ease(this.tail, clamp(-body.dot(nose) - Math.min(0, pose.pressure[0]), 0, 1), 9);
    this.trim = ease(this.trim, pose.trim, 18 * pace);
    const drive = Math.max(0, this.trim);
    this.pump = ease(this.pump, drive, 4 * pace);
    const push = drive - this.pump;
    const stall = Math.max(0, -this.trim);
    // World marks the board airborne when the lowest point is 5 mm clear.
    const flight = smoothstep(0.005, 0.27, pose.clearance);
    const descending = clamp(-pose.boardVel[1] / 3, 0, 1);
    const rate = first || dt <= 0 ? 0 : (reach - this.reach) / dt;
    this.reach = reach;
    this.extension = ease(this.extension, clamp(rate / 1.6, -1, 1), 12 * pace);
    const catchLoad = first ? 0 : this.falling * clamp((pose.load - 1) / 2, 0, 1);
    this.shock = Math.max(catchLoad, first ? 0 : this.shock * Math.exp(-5 * dt));
    this.impact = ease(this.impact, this.shock, 28);
    this.falling = ease(this.falling, flight * descending, 10);
    this.opening = ease(this.opening, flight, 15);
    const { lead, hipTurn, over, tail, extension, opening, impact, cover } = this;
    const turn = Math.abs(hipTurn);
    const bottom = turn * (1 - high) * (1 - opening);
    const release = high * turn * (1 - opening);
    // When the tail breaks loose, wrap the chest over the forward thigh.
    const wrap = Math.abs(slide) * stall * opening;
    const tuck = opening * (1 - 0.83 * descending);
    const spreadArms = opening * (1 - 0.82 * smoothstep(0.25, 1, descending));
    const load = clamp(pose.load - 1, -0.6, 1.4);
    this.low = ease(this.low, clamp((TALL - reach) / (TALL - FOLDED) + 0.1 * load + 0.24 * bottom + bend, 0, 1), 13 * pace);
    const low = this.low;
    // Reach down the line just before the dip. The back elbow opens as the
    // front leg extends, then both hands come in on the unweighted climb.
    const pressing = Math.max(0, push) * (1 - opening);
    const rising = drive * Math.max(0, extension) * (1 - opening);
    const toes = Math.max(0, over);
    const heels = Math.max(0, -over);

    // Both feet turn about the ball. Dropping the trailing knee lifts that heel.
    const spread = Math.max(0, skeleton.joints.shoulderR.z - 0.176);
    this.plant(out, 0, ground, STANCE_CENTRE + FRONT_FOOT + spread * 0.55, side.clone().multiplyScalar(0.8).addScaledVector(nose, 0.6), (0.18 + 0.12 * (drive - pressing)) * low * low, skeleton);
    const lift = (0.1 + 0.32 * low + 0.19 * drive + 0.02 * shift) * (1 - 0.34 * opening - 0.31 * wrap) * (1 - 0.37 * heels) * (1 - 0.48 * stall);
    this.plant(out, 1, ground, STANCE_CENTRE + BACK_FOOT - spread * 0.35, side.clone().addScaledVector(nose, 0.1), Math.max(0.055, lift), skeleton);
    out.knees[0].copy(side).multiplyScalar(0.78).addScaledVector(nose, 0.66 + 0.29 * drive + 0.18 * pressing - 0.18 * hipTurn).addScaledVector(top, 0.18);
    out.knees[1].copy(side).multiplyScalar(0.68).addScaledVector(nose, 0.59 - 0.08 * low + 0.18 * tuck + 0.04 * balance).addScaledVector(top, 0.08);

    // Use the horizon for the upper body, even when the board rolls onto the opposite rail.
    const forward = nose.clone().setY(0).normalize();
    const across = forward.clone().cross(UP);
    const way = (angle: number) => across.clone().multiplyScalar(Math.cos(angle)).addScaledVector(forward, Math.sin(angle));
    const open = 0.85 - (0.73 + 0.18 * high) * lead - 0.16 * drive + 0.035 * shift - 0.23 * opening;
    const facing = way(open);
    const belt = way(0.49 - 0.31 * hipTurn + 0.12 * drive);
    const fold = low * 0.43 + 0.72 * bottom + 1.14 * impact + 0.56 * tuck + 0.29 * cover + 0.43 * wrap - 0.16 * release;
    const spine = out.chestUp.copy(UP).addScaledVector(body, 0.36)
      .addScaledVector(across, lean * (0.42 * over + 0.28 * bottom * hipTurn) + 0.024 * balance)
      .addScaledVector(facing, lean * (0.14 + fold))
      .addScaledVector(forward, 0.11 + 0.35 * bottom + 0.5 * tail + 0.56 * drive - 0.25 * stall + 0.27 * push + 0.63 * impact - 0.18 * extension).normalize();
    const tilt = new Vector3(...pose.bodyTilt);
    if (tilt.lengthSq() > 1e-8) spine.applyAxisAngle(tilt.clone().normalize(), tilt.length());
    out.chestFacing.copy(facing).applyQuaternion(new Quaternion().setFromUnitVectors(UP, spine));
    out.hipsUp.copy(body).addScaledVector(UP, 0.85).addScaledVector(belt, 0.16 + 0.68 * low)
      .addScaledVector(forward, 0.38 * tail + 0.29 * drive).normalize();
    const roll = smoothstep(0.52, 1.32, out.hipsUp.angleTo(top));
    out.hipsUp.lerp(top, 0.38 * roll).normalize();
    out.hipsFacing.copy(belt).applyQuaternion(new Quaternion().setFromUnitVectors(UP, out.hipsUp));

    // The chin clears the shoulder and stays up inside the curl. Spot the landing in flight.
    const look = Math.PI / 2 - (0.93 + 0.39 * stall) * this.gaze - 0.26 * slide;
    const pitch = -0.09 + 0.18 * bottom - 0.21 * release - 0.37 * opening - 0.09 * drive + 0.19 * cover + 0.018 * balance;
    out.look.copy(way(open + clamp(look - open, -1.12, 1.12))).setY(pitch).normalize();
    out.crown.copy(UP).addScaledVector(spine, 0.4).normalize();

    // The leading arm reaches down the line. The other elbow stays bent behind the ribs.
    const right = facing.clone().cross(UP);
    const height = skeleton.joints.shoulderR.y - skeleton.joints.hipR.y;
    out.hips.copy(middle).addScaledVector(spine, -0.1);
    const shoulders = out.hips.clone().addScaledVector(spine.clone().add(out.hipsUp).normalize(), height);
    const stroke = sweep * (0.13 * extension * (1 - opening) - 0.13 * push);
    const front = -0.31 + 0.37 * release * smoothstep(-0.18, 0.38, extension) - 0.1 * drive + 0.16 * stall + stroke + sweep * (0.15 * toes - 0.16 * heels + 0.04 * balance);
    const rear = -0.29 - 0.2 * bottom + 0.11 * drive - stroke * 0.5 - 0.13 * stall * turn + sweep * (0.18 * heels - 0.24 * toes + 0.044 * shift);
    out.hands[0].copy(shoulders).addScaledVector(right, -0.34 - spread - 0.17 * heels - 0.21 * opening + 0.09 * wrap)
      .addScaledVector(facing, 0.21 + 0.11 * stall * turn + 0.1 * toes + 0.09 * drive + 0.035 * shift)
      .addScaledVector(forward, 0.14 * pressing)
      .addScaledVector(UP, front - 0.38 * wrap + 0.33 * spreadArms - 0.38 * impact + 0.14 * cover);
    out.hands[1].copy(shoulders).addScaledVector(right, 0.42 + spread + 0.145 * drive + 0.08 * rising + 0.055 * turn - 0.095 * stall * turn + 0.34 * opening - 0.31 * wrap)
      .addScaledVector(facing, 0.11 + 0.09 * toes - 0.035 * balance)
      .addScaledVector(UP, rear - 0.23 * wrap + 0.54 * spreadArms - 0.23 * impact)
      .addScaledVector(forward, -0.115 - 0.18 * drive).addScaledVector(across, cover * (wave?.side ?? 1) * 0.32);
    // Sweep the low hand past the rising rail. Let the elbow trail the roll.
    this.rail = ease(this.rail, out.chestFacing.clone().cross(spine).dot(top), 18);
    for (const i of [0, 1] as const) {
      const away = i === 0 ? -1 : 1;
      const liftHand = smoothstep(0.38, 0.95, -away * this.rail);
      out.hands[i].addScaledVector(spine, 0.27 * liftHand).addScaledVector(UP, pose.flail * (0.18 + 0.08 * Math.sin(t * 11 + 2 * i)));
      out.elbows[i].copy(UP).multiplyScalar(-0.49 + 0.4 * spreadArms + 0.27 * drive + (i ? 0.42 * rising : 0)).addScaledVector(right, 0.38 * away).addScaledVector(facing, -0.85).normalize();
      out.fingers[i].copy(out.hands[i]).sub(shoulders).normalize();
      out.palms[i].copy(UP).negate().addScaledVector(right, -0.74 * away).normalize();
      out.grip[i] = (i ? 0.12 : 0.065) + 0.024 * shift;
    }
    // Take the shock in the knees first, keeping the planted feet fixed.
    const places = [out.hips, ...out.hands, ...out.feet];
    for (const point of places) point.sub(middle);
    const sink = bend + 0.041 * bottom + 0.21 * impact + 0.092 * tuck - 0.008 * balance - 0.065 * push + 0.12 * wrap;
    const weight = body.clone().multiplyScalar(-sink);
    settle(out, weight, skeleton, false, 0.025 * turn + 0.075 * turn * stall);
    if (!first) {
      const lag = this.previousHips.clone().sub(out.hips).multiplyScalar(Math.exp(-26 * dt));
      for (const point of [out.hips, ...out.hands]) point.add(lag);
    }
    // When the board rolls faster than the body the rear hip can fall below
    // the ankle. Keep the pelvis above the deck so the knee still points forward.
    const offset = legs.clone().add(out.hips);
    const acrossDeck = offset.dot(side);
    const up = Math.max(0, 0.375 + bend * 0.23 + 0.062 * roll - offset.dot(top));
    const room = smoothstep(0.39, 0.76, offset.dot(top));
    const centre = clamp(acrossDeck, -0.31, -0.036 + 0.26 * room - 0.105 * roll * (1 - room)) - acrossDeck;
    for (const point of [out.hips, ...out.hands]) point.addScaledVector(top, up).addScaledVector(side, centre);
    limitLegs(out, skeleton);
    this.previousHips.copy(out.hips);
    out.hands.forEach((hand, i) => {
      const last = this.previousHands[i];
      if (!first) hand.sub(last).clampLength(0, HAND_SPEED * dt).add(last);
      last.copy(hand);
    });
    for (const point of places) point.add(middle);
  }
}
