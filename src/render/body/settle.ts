import { Vector3 } from 'three';
import { joint, type Skeleton } from './skeleton.ts';
import type { Pair, Stance } from './stance.ts';

/** Shares of a person's weight, and how far up the back from the hips the trunk's and the head's are, m. */
const TRUNK = 0.5;
const TRUNK_UP = 0.21;
const HEAD = 0.08;
const HEAD_UP = 0.68;
const ARM = 0.05;
const SHOULDER_UP = 0.45;
const THIGH = 0.105;
const SHIN = 0.06;
/** A leg folds no further than this, hip to ankle, and hardly ever goes quite straight, m. */
const SHORTEST = 0.29;
const LONGEST = 0.985;

/** Where the hip joints are for a pose. */
export function hipJoints(stance: Stance, skeleton: Skeleton): Pair<Vector3> {
  const right = new Vector3().crossVectors(stance.hipsFacing, stance.hipsUp).normalize();
  const half = skeleton.joints.hipR.z;
  return [stance.hips.clone().addScaledVector(right, -half), stance.hips.clone().addScaledVector(right, half)];
}

/** The middle of the weight of a pose. */
export function middleOf(stance: Stance, skeleton: Skeleton): Vector3 {
  const back = stance.hipsUp.clone().add(stance.chestUp).normalize();
  const middle = stance.hips.clone().multiplyScalar(TRUNK + HEAD).addScaledVector(back, TRUNK * TRUNK_UP + HEAD * HEAD_UP);
  const shoulders = stance.hips.clone().addScaledVector(back, SHOULDER_UP);
  hipJoints(stance, skeleton).forEach((hip, i) => {
    const knee = joint(hip, stance.feet[i], skeleton.thigh, skeleton.shin, stance.knees[i]);
    middle.addScaledVector(hip.add(knee), THIGH / 2).addScaledVector(knee, SHIN / 2).addScaledVector(stance.feet[i], SHIN / 2);
    middle.addScaledVector(shoulders, ARM / 2).addScaledVector(stance.hands[i], ARM / 2);
  });
  return middle;
}

/**
 * Moves the hips, and everything above them, until the body's weight is where the physics has it. The feet stay. Where
 * the legs can't reach, they win. `held` keeps the hands where they are too.
 */
export function settle(stance: Stance, middle: Vector3, skeleton: Skeleton, held = false, flex = 0): void {
  const shift = (by: Vector3) => {
    stance.hips.add(by);
    if (!held) for (const hand of stance.hands) hand.add(by);
  };
  const longest = (skeleton.thigh + skeleton.shin) * (LONGEST - flex);
  for (let pass = 0; pass < 6; pass++) {
    shift(middle.clone().sub(middleOf(stance, skeleton)).multiplyScalar(1.1));
    for (let again = 0; again < 2; again++) {
      hipJoints(stance, skeleton).forEach((hip, i) => {
        const leg = hip.sub(stance.feet[i]);
        const size = leg.length() || 1;
        const right = Math.min(longest, Math.max(SHORTEST, size));
        if (right !== size) shift(leg.multiplyScalar(right / size - 1));
      });
    }
  }
}
