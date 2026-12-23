import { Vector3 } from 'three';
import type { Skeleton } from './skeleton.ts';
import { emptyStance } from './stance.ts';

/** At rest the weight settles over one leg. The other foot is a little further forward. */
export function resting(skeleton: Skeleton, t: number) {
  const { joints: j, thigh, shin, ankle, upper, fore } = skeleton;
  const pose = emptyStance();
  const breath = Math.sin(t * 1.65);
  const shift = Math.sin(t * 0.62 + 0.93);
  const broad = j.shoulderR.z;
  const step = broad * 0.92;
  const distance = Math.hypot(step - j.hipR.z + 0.043, 0.073);
  const height = ankle - 0.008 + Math.sqrt(((thigh + shin) * 0.991) ** 2 - distance ** 2);
  pose.hips.set(0.01, height + 0.004 * shift, 0.037 * shift);
  pose.hipsFacing.set(1, 0, 0.37);
  pose.hipsUp.set(0, 1, -0.035 * shift).normalize();
  pose.chestFacing.set(1, 0.02, 0.29 + 0.06 * shift);
  pose.chestUp.set(-0.02 - 0.014 * breath, 1, 0.03 * shift).normalize();
  const glance = 0.26 * Math.sin(t * 0.73) + 0.13 * Math.sin(t * 1.28) + 0.025;
  pose.look.set(1, -0.043 + 0.036 * Math.sin(1.11 * t), glance).normalize();
  pose.crown.set(0, 1, -0.07 + 0.05 * shift);
  for (const i of [0, 1] as const) {
    const sign = i ? 1 : -1;
    pose.feet[i].set(-0.01 - 0.055 * sign, ankle - 0.005, step * sign);
    pose.toes[i].set(1, 0, sign * 0.29 + 0.14).normalize();
    pose.insteps[i].set(0, 1, 0);
    pose.knees[i].copy(pose.toes[i]);
    pose.hands[i].copy(pose.hips).add(new Vector3(0.085 - sign * 0.075 + 0.012 * breath,
      j.shoulderR.y - j.hipR.y - (upper + fore) * 0.94 + 0.006 * shift * sign, (broad + 0.082) * sign - 0.008 * shift));
    pose.elbows[i].set(-1, -0.12, sign * 0.41);
    pose.fingers[i].set(0.09, -1, sign * 0.01).normalize();
    pose.palms[i].set(-0.37, 0, -sign).normalize();
    pose.grip[i] = 0.058 + 0.02 * breath;
  }
  return pose;
}
