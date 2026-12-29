import { Quaternion, Vector3, type WebGLRenderer } from 'three';
import type { BoardShape } from '../sim/boardShape.ts';
import { clamp, DEG, smoothstep } from '../sim/math.ts';
import { STANCE_CENTRE } from '../sim/world.ts';
import { footingAt } from './boardMesh.ts';
import { hipJoints, limitLegs, middleOf, settle } from './body/settle.ts';
import { joint, type Skeleton } from './body/skeleton.ts';
import type { Stance } from './body/stance.ts';
import { SurfMoves } from './body/surfMoves.ts';
import { Sway } from './body/sway.ts';
import type { Pose } from './pose.ts';
import { RiderFigure, UP, type Ground } from './rider.ts';

/** Pace of adjustments, extra flexion in cm and width of arm swings. */
const STYLE = {
  maya: { pace: 1, bend: 0, sweep: 1 },
  teo: { pace: 0.94, bend: 3, sweep: 0.95 },
  noa: { pace: 1.22, bend: 1, sweep: 1.08 },
  sal: { pace: 0.88, bend: -1, sweep: 0.88 },
};

export class SurferFigure extends RiderFigure {
  private readonly moves = new SurfMoves();
  private readonly hips = new Sway(3.2, 0.74);
  private readonly water = new Sway(0.9, 0.87);
  private readonly roll = new Sway(2.4, 0.88);
  private readonly legs = new Sway(3.5, 0.8);
  private readonly belt = new Sway(2.8, 0.74);
  private readonly ribs = new Sway(2.55, 0.68);
  private readonly sight = new Sway(8, 0.8);
  private readonly sweep = [new Sway(3.2, 0.8), new Sway(2.35, 0.85)];
  private readonly previousHands = [new Vector3(), new Vector3()];
  private swivel = 0;
  private reach = 0;
  private extension = 0;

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
    const mass = middle.clone().sub(between);
    const dt = this.took;
    const first = this.fresh || !this.wasStanding;
    if (first) for (const part of [this.hips, this.water, this.roll, this.legs, this.belt, this.ribs, this.sight, ...this.sweep]) part.cut();
    const { pace, bend, sweep } = STYLE[this.rider];
    const t = pose.time * pace;
    const head = (i: number) => pose.boardPos[i] + 1.55 * (pose.riderPos[i] - pose.boardPos[i]);
    this.covered = pose.wave?.barrelAt(head(0), head(1), head(2), pose.time) ?? 0;
    // Slow changes in pressure, speed and board angle shift weight between the feet.
    const water = this.water.follow(new Vector3(pose.speed, nose.y, side.y), dt);
    const surge = clamp(pose.speed - water.x + 2.5 * (water.y - nose.y), -1, 1);
    const rock = clamp(2 * (side.y - water.z) + 1.5 * pose.slide, -1, 1);
    const shift = Math.sin(2.8 * t + 1.3 + 0.64 * Math.sin(1.7 * t)) + 0.55 * surge;
    const balance = Math.sin(4.3 * t + 0.4 * Math.sin(2.2 * t)) + 0.36 * Math.sin(8.7 * t) + 0.45 * rock;
    const goal = this.moves.sample(pose, shift, balance, this.covered, dt, first);
    const scale = (skeleton.thigh + skeleton.shin) / 0.86;
    const reach = mass.length();
    const rate = first || dt <= 0 ? 0 : (reach - this.reach) / dt;
    this.reach = reach;
    this.extension = first ? 0 : this.extension + (clamp(rate, -1, 1) - this.extension) * (1 - Math.exp(-14 * dt));

    // The feet pivot about the balls. Each knee swings around its own hip to ankle line.
    const knees = this.legs.follow(goal.legs, dt);
    const way = (angle: number) => side.clone().multiplyScalar(Math.cos(angle * DEG)).addScaledVector(nose, Math.sin(angle * DEG));
    this.plant(out, 0, ground, STANCE_CENTRE + 0.22 * scale, way(40), 0.018 + 0.009 * balance, skeleton);
    this.plant(out, 1, ground, STANCE_CENTRE - 0.33 * scale, way(10), knees.z * DEG, skeleton);
    out.knees[0].copy(way(knees.x + 2 * shift));
    out.knees[1].copy(way(knees.y + 3 * balance)).addScaledVector(top, 0.47);

    goal.hips.x += 2.2 * shift + 10 * clamp(mass.dot(nose), -0.25, 0.25);
    goal.hips.y += 2.1 * balance - bend + 11 * clamp(reach - 0.82, -0.16, 0.12);
    goal.hips.z += 1.9 * balance + 12 * clamp(mass.dot(side), -0.4, 0.4);
    const hips = this.hips.follow(goal.hips, dt);
    out.hips.copy(nose).multiplyScalar(hips.x).addScaledVector(top, hips.y).addScaledVector(side, hips.z)
      .multiplyScalar(0.01 * scale);
    // Between turns the knees take the roll. On a loaded rail the hips travel with it.
    const roll = this.roll.follow(top, dt);
    const unloaded = (1 - Math.abs(pose.edge)) * (1 - smoothstep(0, 0.18, pose.clearance));
    this.swivel = first ? unloaded : this.swivel + clamp(unloaded - this.swivel, -5 * dt, 5 * dt);
    const free = this.swivel;
    const upright = 0.01 * scale * hips.y;
    const lateral = out.hips.dot(side);
    const acrossDeck = 0.22 * roll.dot(side) + free * 0.27 * side.y;
    const room = 0.78 * (upright - 0.58) + 0.13 * smoothstep(0.35, 0.74, side.y);
    const offset = clamp(lateral + acrossDeck, -0.28, room);
    out.hips.addScaledVector(side, offset - lateral);
    const rise = clamp((upright - out.hips.y) / Math.max(0.36, top.y), -0.05, 0.21)
      * (1 - smoothstep(0.1, 0.48, pose.clearance));
    out.hips.addScaledVector(top, free * rise).add(between);

    // Keep a level reference for the chest and eyes when the rail rolls under the feet.
    const forward = nose.clone().setY(0).normalize();
    const across = forward.clone().cross(UP);
    const level = (angle: number) => across.clone().multiplyScalar(Math.cos(angle * DEG)).addScaledVector(forward, Math.sin(angle * DEG));
    const orient = (angle: Vector3, up: Vector3, facing: Vector3) => {
      up.copy(UP).applyAxisAngle(forward, angle.y * DEG).applyAxisAngle(across, -angle.x * DEG);
      facing.copy(level(angle.z)).applyQuaternion(new Quaternion().setFromUnitVectors(UP, up));
    };
    const belt = this.belt.follow(goal.belt, dt);
    const ribs = this.ribs.follow(goal.ribs, dt);
    orient(belt, out.hipsUp, out.hipsFacing);
    out.hipsUp.lerp(top, 0.48 * smoothstep(0.6, 1.3, out.hipsUp.angleTo(top))).normalize();

    // If the toes roll up under a bent knee, lift the seat and let the feet move across it.
    for (let pass = 0; pass < 3; pass++) {
      const joints = hipJoints(out, skeleton);
      let short = 0;
      for (let i = 0; i < 2; i++) {
        const knee = joint(joints[i], out.feet[i], skeleton.thigh, skeleton.shin, out.knees[i]);
        short = Math.max(short, 0.083 - knee.sub(out.feet[i]).dot(top));
      }
      if (short < 0.001) break;
      out.hips.addScaledVector(top, short * 0.65).addScaledVector(side, -short * 0.65);
    }

    const heading = ribs.z * 0.73 + goal.ribs.z * 0.27;
    orient(ribs.clone().setZ(heading), out.chestUp, out.chestFacing);
    const look = level(90 - 59 * pose.edge).setY(0.08 + 0.02 * shift - 0.12 * Math.abs(pose.edge) - 0.35 * smoothstep(0, 0.4, pose.clearance)).normalize();
    out.look.copy(this.sight.follow(look, dt)).normalize();
    out.crown.copy(UP).addScaledVector(out.chestUp, 0.3).normalize();

    const facing = level(heading);
    const right = facing.clone().cross(UP);
    const height = skeleton.joints.shoulderR.y - skeleton.joints.hipR.y;
    const shoulders = out.hips.clone().addScaledVector(out.chestUp.clone().add(out.hipsUp).normalize(), height);
    const arm = (skeleton.upper + skeleton.fore) / 0.5;
    for (const i of [0, 1] as const) {
      const away = i === 0 ? -1 : 1;
      const aim = i ? goal.rear : goal.front;
      const trail = this.sweep[i].follow(aim, dt);
      const wrist = aim.lerp(trail, 1 - smoothstep(0, 0.09, pose.clearance));
      const drift = i ? balance : shift;
      out.hands[i].copy(shoulders)
        .addScaledVector(right, away * arm * (0.19 + sweep * (wrist.x * 0.01 - 0.19) + 0.035 * drift))
        .addScaledVector(facing, arm * wrist.z * 0.01)
        .addScaledVector(UP, arm * (wrist.y * 0.01 + 0.036 * drift + 0.12 * this.extension) + 0.2 * pose.flail);
      out.elbows[i].copy(out.chestUp).multiplyScalar(-0.65).addScaledVector(right, 0.52 * away).normalize();
      out.fingers[i].copy(out.hands[i]).sub(shoulders).normalize();
      out.palms[i].copy(UP).negate().addScaledVector(right, -0.74 * away).normalize();
      out.grip[i] = (i ? 0.12 : 0.065) + 0.024 * drift;
    }

    // At low speed balance over the pressure point. At speed the rail can carry a lean.
    const planing = Math.max(smoothstep(1, 5, pose.speed), smoothstep(0.005, 0.16, pose.clearance));
    if (planing < 1) {
      const points = [out.hips, ...out.hands, ...out.feet];
      for (const point of points) point.sub(middle);
      settle(out, middleOf(out, skeleton).multiplyScalar(planing), skeleton);
      for (const point of points) point.add(middle);
    }
    limitLegs(out, skeleton, false, 0.05);
    out.hands.forEach((hand, i) => {
      hand.sub(middle);
      const last = this.previousHands[i];
      if (!first) hand.sub(last).clampLength(0, 4.8 * dt).add(last);
      last.copy(hand);
      hand.add(middle);
    });
  }
}
