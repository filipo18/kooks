import { Quaternion, Vector3, type WebGLRenderer } from 'three';
import type { BoardShape } from '../sim/boardShape.ts';
import { clamp, smoothstep } from '../sim/math.ts';
import { STANCE_CENTRE } from '../sim/world.ts';
import { footingAt } from './boardMesh.ts';
import { limitLegs, middleOf, settle } from './body/settle.ts';
import type { Skeleton } from './body/skeleton.ts';
import type { Stance } from './body/stance.ts';
import type { Pose } from './pose.ts';
import { RiderFigure, UP, type Ground } from './rider.ts';

/** How far ahead of and behind the middle of the stance the feet are, m. */
const FRONT_FOOT = 0.28;
const BACK_FOOT = -0.35;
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
const HAND_SPEED = 5.7;

/**
 * The board sets the feet. The simulated mass gives the direction of the lean
 * and the length of the push. The knees take up the rest of the movement.
 */
export class SurferFigure extends RiderFigure {
  /** These follow the same turn at different rates, starting with the eyes. */
  private low = 0.3;
  private compression = 0;
  private carve = 0;
  private climb = 0;
  private skid = 0;
  private readonly bearing = new Vector3();
  private readonly sight = new Vector3();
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
    const high = wave ? smoothstep(0.26, 0.69, p[1] / wave.height) : 0;
    const head = (i: number) => p[i] + 1.55 * (m[i] - p[i]);
    const covered = wave?.barrelAt(head(0), head(1), head(2), pose.time) ?? 0;
    this.covered = covered;
    this.cover = ease(this.cover, smoothstep(0, 0.55, covered), 9);

    // Look into the turn on the first input. The shoulders wind up against the board
    // and release as the tail slides. The pelvis follows the shoulder.
    const slide = clamp(pose.slide, -1, 1);
    const intent = clamp(pose.edge + 0.04 * pose.turnRate, -1, 1);
    this.gaze = ease(this.gaze, clamp(1.48 * intent, -1, 1), 44);
    this.lead = ease(this.lead, clamp(1.2 * intent + 0.24 * slide, -1, 1), 13 * pace);
    this.hipTurn = ease(this.hipTurn, this.lead, 7 * pace);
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
    const arc = Math.max(turn, Math.abs(lead), 0.65 * Math.abs(pose.edge));
    const cornering = smoothstep(0.35, 1.3, Math.abs(pose.turnRate) * pose.speed / 9.81);
    // Take the load as the rail bites, then push back through the legs
    // as the hips catch up. Changing rail starts a new compression.
    this.carve = ease(this.carve, hipTurn, 3.8 * Math.sqrt(pace));
    const press = smoothstep(0.29, 0.95, this.carve * hipTurn);
    const force = smoothstep(0.75, 1.75, pose.load);
    const entry = arc * (0.22 + 0.26 * cornering + 0.52 * force) * (1 - press * 0.82);
    this.compression = ease(this.compression, entry * (1 - high) * (1 - opening), 14 * pace);
    const bottom = this.compression;
    const release = high * turn * (1 - opening);
    // When the tail breaks loose, wrap the chest over the forward thigh.
    this.skid = ease(this.skid, smoothstep(0.24, 0.88, Math.abs(slide)) * stall, 10);
    const wrap = this.skid;
    const climbing = smoothstep(0.2, 1.65, pose.boardVel[1]) * high * smoothstep(0.56, 0.83, reach) * (1 - opening);
    this.climb = ease(this.climb, climbing, climbing > this.climb ? 14 : 6);
    const throwArm = this.climb * (1 - stall) * (1 - opening);
    const unwind = wrap * (1 - high);
    const tuck = opening * (1 - 0.83 * descending);
    const spreadArms = opening * (1 - 0.82 * smoothstep(0.25, 1, descending));
    const load = clamp(pose.load - 1, -0.6, 1.4);
    this.low = ease(this.low, clamp((TALL - reach) / (TALL - FOLDED) + 0.1 * load + 0.49 * bottom + bend, 0, 1), 13 * pace);
    const low = this.low;
    // Reach down the line just before the dip. The back elbow opens as the
    // front leg extends, then both hands come in on the unweighted climb.
    const pressing = Math.max(0, push) * (1 - opening);
    const rising = drive * Math.max(0, extension) * (1 - opening);
    const toes = Math.max(0, over);
    const heels = Math.max(0, -over);
    const leadingHeel = Math.max(0, -lead);

    const planing = Math.max(smoothstep(1, 5, pose.speed), opening);
    const coast = planing * (1 - arc) * (1 - Math.abs(this.trim)) * (1 - opening) * (1 - cover);
    const adjust = coast * (0.72 * Math.sin(7.7 * t + 0.5 * shift) + 0.28 * Math.sin(11.3 * t));

    // In trim both soles rest on the deck. Only the deep fold rolls onto the ball.
    const spread = Math.max(0, skeleton.joints.shoulderR.z - 0.176);
    const frontLift = 0.014 + 0.008 * adjust + 0.04 * bottom;
    this.plant(out, 0, ground, STANCE_CENTRE + FRONT_FOOT + spread * 0.55, side.clone().multiplyScalar(0.8).addScaledVector(nose, 0.6), frontLift, skeleton);
    const lift = 0.05 - 0.008 * adjust + (0.08 * bottom + 0.22 * drive + 0.06 * tuck + 0.08 * cover) * (1 - 0.6 * heels);
    this.plant(out, 1, ground, STANCE_CENTRE + BACK_FOOT - spread * 0.35, side.clone().addScaledVector(nose, 0.16), lift, skeleton);
    out.knees[0].copy(side).multiplyScalar(0.8).addScaledVector(nose, 0.67 + 0.1 * adjust + 0.29 * drive + 0.18 * pressing - 0.15 * hipTurn).addScaledVector(top, 0.14);
    out.knees[1].copy(side).addScaledVector(nose, 0.12 + 0.28 * bottom + 0.16 * heels + 0.28 * drive + 0.67 * tuck + 0.1 * adjust)
      .addScaledVector(top, 0.44 + 0.61 * bottom + 0.34 * tuck);

    // Use the horizon for the upper body, even when the board rolls onto the opposite rail.
    const forward = nose.clone().setY(0).normalize();
    const across = forward.clone().cross(UP);
    const way = (angle: number) => across.clone().multiplyScalar(Math.cos(angle)).addScaledVector(forward, Math.sin(angle));
    const open = 0.68 - (0.63 + 0.34 * high) * lead - 0.16 * drive + 0.035 * shift - 0.23 * opening;
    const facing = this.bearing.lerp(way(open), first ? 1 : 1 - Math.exp(-32 * dt)).normalize();
    const belt = way(0.26 - 0.19 * hipTurn + 0.12 * drive);
    const fold = low * 0.43 + 0.85 * bottom + 1.14 * impact + 0.85 * tuck + 0.76 * cover + 0.61 * wrap - 0.16 * release;
    const insideTurn = turn * (1 - high) * (1 - opening);
    const forwardBend = 0.64 + 0.19 * coast + 0.78 * bottom + 0.26 * insideTurn + 0.34 * cover + 1.1 * tuck + 0.4 * tail - 0.28 * stall
      + 0.56 * drive + 0.25 * wrap + 0.27 * push + 0.63 * impact - 0.18 * extension;
    const spine = out.chestUp.copy(UP).addScaledVector(body, 0.36)
      .addScaledVector(across, lean * (0.58 * over + 0.57 * bottom * hipTurn) + 0.024 * balance)
      .addScaledVector(facing, lean * (0.14 + fold))
      .addScaledVector(forward, forwardBend).normalize();
    const tilt = new Vector3(...pose.bodyTilt);
    if (tilt.lengthSq() > 1e-8) spine.applyAxisAngle(tilt.clone().normalize(), tilt.length());
    out.chestFacing.copy(facing).applyQuaternion(new Quaternion().setFromUnitVectors(UP, spine));
    // Tuck the pelvis under the spine so the chest can round over the thigh.
    out.hipsUp.copy(top).addScaledVector(UP, 1.4).addScaledVector(across, 0.82 * bottom * hipTurn).addScaledVector(belt, -0.12 + 0.23 * low)
      .addScaledVector(forward, 0.16 - 0.24 * coast + 0.34 * bottom + 0.68 * tuck + 0.34 * wrap + 0.18 * tail + 0.25 * drive).normalize();
    const roll = smoothstep(0.52, 1.32, out.hipsUp.angleTo(top));
    out.hipsUp.lerp(top, 0.38 * roll).normalize();
    out.hipsFacing.copy(belt).applyQuaternion(new Quaternion().setFromUnitVectors(UP, out.hipsUp));

    // The chin clears the shoulder and stays up inside the curl. Spot the landing in flight.
    const look = Math.PI / 2 - (0.92 + 0.42 * stall) * this.gaze - 0.12 * slide;
    const pitch = -0.09 + 0.29 * bottom - 0.23 * release - 0.37 * opening - 0.09 * drive + 0.19 * cover
      + 0.018 * balance + 0.18 * coast + 0.24 * heels * insideTurn + 0.13 * toes * insideTurn;
    out.look.copy(way(open + clamp(look - open, -1.12, 1.12))).setY(pitch).normalize();
    this.sight.lerp(out.look, first ? 1 : 1 - Math.exp(-32 * dt)).normalize();
    out.look.copy(this.sight);
    out.crown.copy(UP).addScaledVector(spine, 0.4).normalize();

    // The simulated mass can run past a foot in a turn. Carry that reach in
    // the chest, keeping the pelvis between the feet and softening both knees.
    const ahead = clamp(legs.dot(nose), -0.24, 0.28);
    const acrossDeck = clamp(legs.dot(side), -0.45, 0.35);
    const weighted = -0.055 + 0.038 * coast + 0.26 * ahead + 0.06 * drive - 0.105 * stall - 0.068 * release;
    const along = weighted * (1 - opening) + 0.06 * opening + 0.015 * tuck;
    const lateral = -0.09 + 0.24 * acrossDeck + 0.028 * hipTurn - 0.1 * leadingHeel * (1 - high) * (1 - opening) + 0.014 * balance - 0.092 * tuck;
    const sink = 0.18 * bottom + 0.024 * insideTurn - 0.035 * bottom * heels + 0.225 * cover + 0.19 * impact
      + 0.12 * tuck + 0.09 * stall + 0.07 * wrap - 0.16 * unwind;
    const rise = 0.11 * push + 0.04 * drive + 0.048 * release + 0.075 * throwArm + 0.015 * shift;
    const stance = 0.713 - bend + 0.61 * (reach - 0.87) - sink + rise - 0.026 * load + 0.058 * adjust;
    // Bring both knees up in flight and reach down as the board descends.
    const up = clamp(stance * (1 - opening) + 0.8 * opening - 0.3 * tuck, 0.42 + 0.06 * roll, 0.8);
    out.hips.copy(nose).multiplyScalar(along).addScaledVector(top, up).addScaledVector(side, lateral);
    if (!first) out.hips.lerp(this.previousHips, Math.exp(-24 * dt));
    const acrossHips = out.hips.dot(side);
    out.hips.addScaledVector(side, clamp(acrossHips, -0.29, 0.005) - acrossHips);
    this.previousHips.copy(out.hips);
    out.hips.add(between);

    // Reach down the line on the toes. On the heels the front hand skims
    // the face and the rear arm comes around the chest.
    const right = facing.clone().cross(UP);
    const height = skeleton.joints.shoulderR.y - skeleton.joints.hipR.y;
    const shoulders = out.hips.clone().addScaledVector(spine.clone().add(out.hipsUp).normalize(), height);
    const stroke = sweep * (0.18 * extension * (1 - opening) - 0.13 * push);
    const inside = toes * (0.55 * bottom + 0.45 * insideTurn);
    const backhand = heels * bottom;
    const front = -0.31 + stroke + sweep * (0.28 * throwArm - 0.24 * high * leadingHeel + 0.055 * inside
      - 0.17 * low * turn * (1 - opening) - 0.27 * backhand + 0.032 * balance);
    const rear = -0.34 + 0.12 * drive - 0.5 * stroke + sweep * (0.38 * backhand - 0.51 * inside + 0.12 * release + 0.034 * shift);
    out.hands[0].copy(shoulders).addScaledVector(right, -0.39 - spread - 0.17 * heels - 0.15 * inside + 0.12 * wrap - 0.04 * throwArm - 0.12 * opening)
      .addScaledVector(facing, 0.24 + 0.16 * inside + 0.06 * throwArm + 0.18 * stall + 0.035 * shift)
      .addScaledVector(forward, 0.19 * pressing + 0.07 * cover)
      .addScaledVector(UP, front + 0.23 * stall * (1 - wrap) * (1 - turn) + 0.28 * spreadArms - 0.31 * impact + 0.18 * cover);
    out.hands[1].copy(shoulders).addScaledVector(right, 0.5 - 0.12 * coast + spread + 0.17 * drive + 0.08 * rising + 0.27 * opening - 0.21 * inside + 0.14 * wrap + 0.16 * cover)
      .addScaledVector(facing, 0.25 + 0.06 * coast + 0.04 * inside + 0.21 * backhand - 0.035 * balance)
      .addScaledVector(UP, rear + 0.86 * spreadArms - 0.1 * (opening - spreadArms) - 0.23 * impact + 0.18 * wrap)
      .addScaledVector(forward, -0.18 * drive - 0.16 * cover + 0.18 * backhand).addScaledVector(across, cover * (wave?.side ?? 1) * 0.32);
    // Sweep the low hand past the rising rail. Let the elbow trail the roll.
    this.rail = ease(this.rail, out.chestFacing.clone().cross(spine).dot(top), 18);
    for (const i of [0, 1] as const) {
      const away = i === 0 ? -1 : 1;
      const liftHand = smoothstep(0.38, 0.95, -away * this.rail);
      out.hands[i].addScaledVector(spine, 0.27 * liftHand).addScaledVector(UP, pose.flail * (0.18 + 0.08 * Math.sin(t * 11 + 2 * i)));
      out.elbows[i].copy(spine).multiplyScalar(-0.54 + 0.4 * spreadArms + 0.27 * drive + (i ? 0.42 * rising : 0))
        .addScaledVector(right, 0.56 * away).normalize();
      out.fingers[i].copy(out.hands[i]).sub(shoulders).normalize();
      out.palms[i].copy(UP).negate().addScaledVector(right, -0.74 * away).normalize();
      out.grip[i] = (i ? 0.12 : 0.065) + 0.024 * shift;
    }
    // At low speed balance over the pressure point. At speed the bank
    // and the load let the hips come inside the arc.
    if (planing < 1) {
      const points = [out.hips, ...out.hands, ...out.feet];
      for (const point of points) point.sub(middle);
      settle(out, middleOf(out, skeleton).multiplyScalar(planing), skeleton);
      for (const point of points) point.add(middle);
    }
    limitLegs(out, skeleton, false, planing * (0.035 + 0.045 * turn));
    out.hands.forEach((hand, i) => {
      hand.sub(between);
      const last = this.previousHands[i];
      if (!first) hand.sub(last).clampLength(0, HAND_SPEED * dt).add(last);
      last.copy(hand);
      hand.add(between);
    });
  }
}
