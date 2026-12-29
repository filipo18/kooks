import { Vector3 } from 'three';
import { smoothstep } from '../../sim/math.ts';
import type { RiderId } from '../../sim/surf/gear.ts';
import type { Feeling } from './face.ts';
import type { Skeleton } from './skeleton.ts';
import { emptyStance } from './stance.ts';

const UP = new Vector3(0, 1, 0);

// The supporting leg, half the stance width and how far the free foot steps forward, m.
const BEACH = {
  maya: { support: 1, width: 0.11, step: 0.12, turn: 0.28, phase: 0.1 },
  teo: { support: -1, width: 0.145, step: 0.086, turn: -0.15, phase: 1.8 },
  noa: { support: -1, width: 0.135, step: -0.096, turn: 0.36, phase: 4.1 },
  sal: { support: 1, width: 0.124, step: 0.105, turn: 0.065, phase: 6.7 },
};

export function beachCentre(rider: RiderId): number {
  const { support, width, turn } = BEACH[rider];
  return support * width * 0.48 * Math.cos(turn);
}

// Vary the pauses between glances, blinks and gestures independently.
function event(t: number, interval: number) {
  const cycle = Math.floor(t / interval);
  const choice = Math.sin(cycle * 73.47 + interval * 19.7);
  const age = t - (cycle + 0.3 + 0.126 * choice) * interval;
  return { age, choice };
}

export function attention(rider: RiderId, time: number) {
  const t = time + BEACH[rider].phase;
  const { age, choice } = event(t, 7.7);
  const board = choice > 0;
  const duration = board ? 1.3 : 2.25;
  const head = smoothstep(0.12, 0.74, age) - smoothstep(duration, duration + 0.84, age);
  const eyes = smoothstep(0, 0.062, age) - smoothstep(duration - 0.08, duration, age);
  const focus = event(t, 1.53);
  const small = smoothstep(0, 0.045, focus.age) - smoothstep(0.53, 0.59, focus.age);
  const glance = (eyes - head) * (board ? -1 : 1);
  const blink = event(t, 4.25).age;
  const interest = smoothstep(-0.32, 0.6, age) - smoothstep(duration, duration + 1.1, age);
  const meet = smoothstep(0.08, 0.56, Math.sin(t * 0.91)) * (1 - eyes);
  const smile = 0.5 + 0.5 * Math.sin(t * 0.87 + Math.sin(t * 0.55));
  return {
    feeling: [0.025 + 0.045 * head, 0.055 * interest, 0, 0.094 * smile] as Feeling,
    yaw: head * (board ? -0.58 : 0.73),
    pitch: head * (board ? -0.31 : 0.05),
    x: -meet * (5.8 - 13 * BEACH[rider].turn) - 9 * glance - 4.7 * small * focus.choice + 1.25 * Math.sin(t * 0.63),
    y: 0.39 + 1.1 * meet + (board ? -4 : -1) * glance + 1.2 * small,
    blink: smoothstep(0, 0.064, blink) - smoothstep(0.081, 0.205, blink),
  };
}

export function resting(skeleton: Skeleton, rider: RiderId, time: number, gaze = attention(rider, time)) {
  const { joints: j, thigh, shin, ankle, upper, fore } = skeleton;
  const { support, width, step, turn, phase } = BEACH[rider];
  const pose = emptyStance();
  const t = time + phase;
  const breath = Math.sin(t * 1.45 + 0.62 * Math.sin(t * 0.47));
  const shift = event(t, 12.6);
  const change = smoothstep(0, 1.8, shift.age) - smoothstep(4.1 + shift.choice, 6.2 + shift.choice, shift.age);
  const weight = support * (0.73 - 1.32 * change + 0.045 * Math.sin(t * 0.71));
  const yaw = (p: Vector3) => p.applyAxisAngle(UP, -turn);
  const lean = 0.115 * weight;
  const sway = 0.024 * Math.sin(0.82 * t + 0.72 * breath);
  pose.hips.set(-0.012, 0, width * weight * 0.8);
  pose.hipsFacing.set(1, 0, 0);
  pose.hipsUp.set(0.065, 1, -lean).normalize();
  pose.shoulderDrop = 0.105 - 0.013 * breath;
  pose.chestFacing.set(1, 0, -0.36 * turn + sway + gaze.yaw * 0.18);
  pose.chestUp.set((rider === 'noa' ? 0.086 : rider === 'sal' ? 0.043 : 0.01) + 0.018 * breath, 1, lean * 0.76).normalize();
  pose.look.set(1, -0.065 + 0.018 * breath, Math.tan(gaze.yaw - 0.71 * turn + sway)).normalize();
  pose.look.y += gaze.pitch;
  pose.look.normalize();
  pose.crown.set(0, 1, -0.046 * weight + sway);

  // The higher hip takes the weight. Neither ankle moves, even through the transfer.
  const leg = (thigh + shin) * (0.991 - 0.009 * (1 - Math.abs(weight)));
  const sole = ankle - 0.005;
  const lateral = new Vector3().crossVectors(pose.hipsFacing, pose.hipsUp).normalize();
  let height = Infinity;
  for (const i of [0, 1] as const) {
    const sign = i ? 1 : -1;
    const planted = sign === support;
    const foot = pose.feet[i].set(-0.045 + (planted ? 0 : step), sole, width * sign);
    const hip = pose.hips.clone().addScaledVector(lateral, j.hipR.z * sign);
    height = Math.min(height, sole + Math.sqrt(leg ** 2 - (hip.z - foot.z) ** 2 - (hip.x - foot.x) ** 2) - hip.y);
    pose.toes[i].set(1, 0, sign * (planted ? 0.29 : 0.14)).normalize();
    pose.insteps[i].copy(UP);
    pose.knees[i].copy(pose.toes[i]);

    // Let each forearm swing a little as weight passes between the feet.
    const swing = 0.016 * Math.sin(t * 1.04 + sign * 1.9 + breath * 0.47);
    const reach = 0.097 + 0.04 * sign * weight + 0.018 * sign + swing;
    pose.hands[i].set(reach + 0.038 * turn * sign,
      j.shoulderR.y - j.hipR.y - (upper + fore) * 0.978 - sign * lean * 0.15 + 0.01 * sign,
      (j.shoulderR.z + 0.076 - 0.012 * sign * weight) * sign);
    pose.elbows[i].set(-1, -0.16, sign * 0.13);
    pose.fingers[i].set(0.12 + swing, -1, sign * 0.025);
    pose.palms[i].set(-0.47 + 0.07 * sign, 0, -sign);
    pose.grip[i] = 0.077 + 0.017 * breath + 0.025 * weight * sign;
  }
  pose.hips.y = height;
  for (const i of [0, 1] as const) {
    pose.hands[i].add(pose.hips);
    for (const pair of [pose.hands, pose.feet, pose.toes, pose.knees, pose.elbows, pose.palms, pose.fingers]) yaw(pair[i]);
  }
  for (const v of [pose.hips, pose.hipsFacing, pose.hipsUp, pose.chestFacing, pose.chestUp, pose.look, pose.crown]) yaw(v);
  return pose;
}
