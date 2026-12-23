import { Vector3 } from 'three';
import type { RiderId } from '../../sim/surf/gear.ts';
import type { Skeleton } from './skeleton.ts';
import { emptyStance } from './stance.ts';

const UP = new Vector3(0, 1, 0);

// The supporting leg, half the stance width and how far the free foot steps forward, m.
const BEACH = {
  maya: { support: 1, width: 0.11, step: 0.146, turn: 0.32 },
  teo: { support: -1, width: 0.145, step: 0.086, turn: -0.22 },
  noa: { support: -1, width: 0.135, step: -0.116, turn: 0.46 },
  sal: { support: 1, width: 0.124, step: 0.105, turn: 0.065 },
};

export function beachCentre(rider: RiderId): number {
  const { support, width, turn } = BEACH[rider];
  return support * width * 0.62 * Math.cos(turn);
}

export function resting(skeleton: Skeleton, rider: RiderId, t: number) {
  const { joints: j, thigh, shin, ankle, upper, fore } = skeleton;
  const { support, width, step, turn } = BEACH[rider];
  const pose = emptyStance();
  const breath = Math.sin(t * 1.65);
  const shift = Math.sin(t * 0.62 + 0.93);
  const bounce = rider === 'noa' ? 0.5 + 0.5 * Math.sin(t * 3.45) : 0;
  const yaw = (p: Vector3) => p.applyAxisAngle(UP, -turn);
  const lean = support * (0.117 + 0.016 * shift);
  pose.hips.set(0, 0, support * (width * 0.62 + 0.012 * shift));
  pose.hipsFacing.set(1, 0, 0);
  pose.hipsUp.set(0, 1, -lean).normalize();
  pose.chestFacing.set(1, 0, -0.32 * turn + 0.035 * shift);
  pose.chestUp.set((rider === 'noa' ? 0.16 : rider === 'sal' ? 0.095 : 0) + 0.024 * breath, 1, lean * 0.86).normalize();
  const glance = 0.21 * Math.sin(t * 0.73) + 0.085 * Math.sin(t * 1.28) - 0.78 * turn;
  pose.look.set(1, -0.043 + 0.036 * Math.sin(1.11 * t), glance).normalize();
  pose.crown.set(0, 1, -0.055 * support + 0.035 * shift);

  // Raise the pelvis until the supporting knee is almost straight. Its hip
  // sits higher, leaving the other knee room to bend without moving either sole.
  const leg = (thigh + shin) * (0.992 - 0.002 * shift - 0.016 * bounce);
  const hip = pose.hips.clone().addScaledVector(new Vector3(0, -pose.hipsUp.z, pose.hipsUp.y), support * j.hipR.z);
  const sole = ankle - 0.005;
  pose.hips.y = sole + Math.sqrt(leg ** 2 - (hip.z - support * width) ** 2 - 0.045 ** 2) - hip.y;
  for (const i of [0, 1] as const) {
    const sign = i ? 1 : -1;
    const planted = sign === support;
    pose.feet[i].set(-0.045 + (planted ? 0 : step), sole, width * sign);
    pose.toes[i].set(1, 0, sign * (planted ? 0.29 : 0.14)).normalize();
    pose.insteps[i].copy(UP);
    pose.knees[i].copy(pose.toes[i]);
    pose.hands[i].set(0.048 + 0.012 * breath + 0.055 * turn * sign,
      j.shoulderR.y - j.hipR.y - (upper + fore) * 0.93 - sign * lean * 0.15,
      (j.shoulderR.z + 0.082) * sign);
    pose.elbows[i].set(-1, -0.18, sign * 0.42);
    pose.fingers[i].set(0.18, -1, -sign * 0.014);
    pose.palms[i].set(-0.32, 0, -sign);
    pose.grip[i] = 0.09 + 0.022 * breath;
  }

  if (rider === 'maya') {
    // Rest the heel of the hand just above the hip.
    pose.hands[1].set(0.039, 0.11, 0.197);
    pose.elbows[1].set(-0.46, 0, 1);
    pose.fingers[1].set(1, -0.49, -0.32);
    pose.palms[1].set(-0.24, 0, -1);
    pose.grip[1] = 0.016;
  } else if (rider === 'teo') {
    // Cradle the right elbow in the open left palm.
    pose.hands[0].set(0.245, 0.171 + 0.004 * breath, 0.044);
    pose.elbows[0].set(0.21, -1, -1.16);
    pose.fingers[0].set(-0.2, 0.18, 1);
    pose.palms[0].set(0.19, 1, -0.42);
    pose.grip[0] = 0.135;
    pose.hands[1].set(0.269, 0.365 + 0.004 * breath, -0.084);
    pose.elbows[1].set(0.21, -1, 1.16);
    pose.fingers[1].set(-0.37, 0.14, -1);
    pose.palms[1].set(-1, -0.35, 0.42);
  } else if (rider === 'noa') {
    pose.hands[1].set(0.254 + 0.018 * bounce, 0.081 + 0.026 * bounce, 0.154);
    pose.fingers[1].set(0.63, -0.57, -0.61);
    pose.hands[0].set(-0.033, 0.002 + 0.009 * bounce, -0.259);
    pose.grip[1] = 0.19;
  } else {
    // Hands behind the back, one resting over the opposite wrist.
    for (const i of [0, 1] as const) {
      const sign = i ? 1 : -1;
      pose.hands[i].set(-0.204 - 0.044 * sign, 0.088 + 0.025 * sign, 0.068 * sign);
      pose.elbows[i].set(-0.56, -0.37, sign);
      pose.fingers[i].set(0.04, -0.51, -sign);
      pose.palms[i].set(sign, -0.1, 0);
    }
  }
  for (const i of [0, 1] as const) {
    pose.hands[i].add(pose.hips);
    for (const pair of [pose.hands, pose.feet, pose.toes, pose.knees, pose.elbows, pose.palms, pose.fingers]) yaw(pair[i]);
  }
  for (const v of [pose.hips, pose.hipsFacing, pose.hipsUp, pose.chestFacing, pose.chestUp, pose.look, pose.crown]) yaw(v);
  return pose;
}
