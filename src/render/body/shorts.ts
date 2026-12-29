import { Matrix4, Vector3, type Bone } from 'three';
import { clamp, smoothstep } from '../../sim/math.ts';
import type { Pose } from '../pose.ts';
import { WITH_SHORTS } from './bones.ts';
import { hipJoints, limitLegs } from './settle.ts';
import { joint, type Skeleton } from './skeleton.ts';
import type { Stance } from './stance.ts';
import { Sway } from './sway.ts';

/** Metres in the standing body, matching the cut in scripts/clothes.ts. */
const CENTRE = new Vector3(0.034, 0.6, 0.126);

/** Between the middle of the rear knee and the middle of the front thigh, with cloth on both, m. */
const CLEAR = 0.225;

export class Shorts {
  private readonly legs;
  private readonly air = new Sway(3.2, 0.74);

  constructor(bones: Bone[]) {
    this.legs = ['L', 'R'].map((side, i) => ({
      thigh: bones[WITH_SHORTS.indexOf('thigh2' + side)],
      calf: bones[WITH_SHORTS.indexOf('calf' + side)],
      shin: bones[WITH_SHORTS.indexOf('shin1' + side)],
      hem: bones[WITH_SHORTS.indexOf('hem' + side)],
      centre: CENTRE.clone().setZ(i ? CENTRE.z : -CENTRE.z),
      swing: new Sway(3.8, 0.56),
    }));
  }

  /** When the rear knee folds in, leave space between the hems. Each knee
   * can still swing around the line from hip to ankle with both feet planted. */
  makeRoom(stance: Stance, skeleton: Skeleton, rising: boolean): void {
    // The pop-up blends two poses and can fold a knee past its limit.
    if (rising) limitLegs(stance, skeleton, true);
    const hips = hipJoints(stance, skeleton);
    for (let pass = 0; pass < 3; pass++) {
      const knees = hips.map((hip, i) => joint(hip, stance.feet[i], skeleton.thigh, skeleton.shin, stance.knees[i]));
      const across = knees[1].clone().sub(knees[0]);
      const overlap = 0.28 - across.length();
      if (overlap <= 0) break;
      across.normalize();
      knees.forEach((knee, i) => {
        const axis = stance.feet[i].clone().sub(hips[i]).normalize();
        const tangent = knee.sub(hips[i]).cross(axis);
        const turn = tangent.dot(across) * overlap / Math.max(0.02, tangent.lengthSq());
        stance.knees[i].applyAxisAngle(axis, i ? -turn : turn);
      });
    }
    // Folded deep, the rear knee can also meet the back of the front thigh. Swing it until it clears.
    const front = joint(hips[0], stance.feet[0], skeleton.thigh, skeleton.shin, stance.knees[0]);
    const thigh = front.clone().sub(hips[0]);
    const axis = stance.feet[1].clone().sub(hips[1]).normalize();
    const from = stance.knees[1].clone();
    const gap = (angle: number) => {
      const knee = joint(hips[1], stance.feet[1], skeleton.thigh, skeleton.shin, stance.knees[1].copy(from).applyAxisAngle(axis, angle)).sub(hips[0]);
      return knee.addScaledVector(thigh, -clamp(knee.dot(thigh) / thigh.lengthSq(), 0, 1)).length();
    };
    let turn = 0;
    for (let pass = 0; pass < 6; pass++) {
      const short = CLEAR - gap(turn);
      if (short < 0.001) break;
      const slope = (gap(turn + 0.02) - gap(turn - 0.02)) / 0.04;
      turn = clamp(turn + clamp(short / (Math.sign(slope) * Math.max(0.05, Math.abs(slope))), -0.3, 0.3), -0.9, 0.9);
    }
    stance.knees[1].copy(from).applyAxisAngle(axis, turn);
  }

  /** Follow each thigh relative to the board so the cloth lags a quick bend or turn.
   * In the air the openings fill. Spray pulls them back against the leg. */
  follow(pose: Pose | undefined, board: Vector3, fresh: boolean, dt: number): void {
    const riding = pose?.mode === 'riding';
    const wind = new Vector3();
    if (riding) wind.set(...pose.boardVel);
    const flight = riding ? smoothstep(0.01, 0.4, pose.clearance) : 0;
    const wet = !pose ? 0 : riding ? (0.45 + 0.55 * smoothstep(0, 6000, pose.splash)) * (1 - flight) : 1;
    const fill = flight * (0.25 + 0.75 * smoothstep(1, 10, wind.length()));
    if (fresh) this.air.cut();
    const air = this.air.follow(new Vector3(fill, wet, 0), dt);
    const centres = this.legs.map(leg => leg.centre.clone().applyMatrix4(leg.thigh.matrixWorld));
    const room = smoothstep(0.22, 0.36, centres[0].distanceTo(centres[1]));
    const scale = 1 + 0.14 * air.x * room - 0.045 * air.y;
    for (const [i, { thigh, shin, calf, hem, centre, swing }] of this.legs.entries()) {
      if (fresh) swing.cut();
      const at = centres[i].sub(board);
      const lag = swing.follow(at, dt).clone().sub(at);
      const inverse = new Matrix4().copy(thigh.matrixWorld).invert();
      const down = new Vector3(0, -1, 0).transformDirection(inverse);
      const drift = Math.min(0.015, lag.length() * 0.18);
      const shift = lag.transformDirection(inverse).multiplyScalar(drift);
      shift.addScaledVector(down, 0.006).addScaledVector(wind.clone().transformDirection(inverse), -0.003 - 0.012 * air.x);
      // The leg fills 77 mm of the 90 mm radius. Reserve room for the folds and lining.
      shift.y = 0;
      shift.clampLength(0, Math.max(0, scale * 0.09 - 0.083));
      const bend = new Vector3(0, -1, 0).transformDirection(shin.matrixWorld).transformDirection(inverse);
      const lift = 0.055 * smoothstep(-0.15, 0.85, bend.y);
      const pressure = Math.max(0, bend.y + 0.38);
      calf.matrixWorld.copy(shin.matrixWorld).multiply(new Matrix4().makeTranslation(0.0815 * pressure, 0, 0));
      calf.matrix.copy(calf.matrixWorld);
      // Ride up at the back as the calf comes close to the thigh.
      hem.matrixWorld.set(
        scale, 0, 0, centre.x * (1 - scale) + shift.x,
        -lift / 0.09, 1, 0, lift * (1 + centre.x / 0.09) + 0.006 * air.x,
        0, 0, scale, centre.z * (1 - scale) + shift.z,
        0, 0, 0, 1,
      ).premultiply(thigh.matrixWorld);
      hem.matrix.copy(hem.matrixWorld);
    }
  }
}
