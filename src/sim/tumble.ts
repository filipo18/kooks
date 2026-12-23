import { clamp, cross, integrateRotation, length, rotationMatrix, type Quat, type Vec3 } from './math.ts';
import { emptySample, type Water } from './water.ts';
import type { World } from './world.ts';

/** The rider after a crash: one loose body, with lumps that hit the water one at a time. */
export interface Tumble {
  position: Vec3;
  velocity: Vec3;
  rotation: Quat;
  spin: Vec3;
  mass: number;
}

/** Body space: y runs from the feet to the head, x is the way the rider faces. */
const LUMPS: { at: Vec3; volume: number; area: number }[] = [
  { at: [0, 0.62, 0], volume: 0.008, area: 0.05 },
  { at: [0.05, 0.3, 0.2], volume: 0.021, area: 0.09 },
  { at: [0.05, 0.3, -0.2], volume: 0.021, area: 0.09 },
  { at: [0, 0, 0], volume: 0.016, area: 0.1 },
  { at: [0, -0.5, 0.22], volume: 0.011, area: 0.07 },
  { at: [0, -0.5, -0.22], volume: 0.011, area: 0.07 },
];
const RADIUS = 0.13;
/** How hard the body is to tip over, kg m2. */
export const BODY_INERTIA = 11;
const INERTIA: Vec3 = [BODY_INERTIA, 3, BODY_INERTIA];
const DENSITY = 1025;

export function createTumble(world: World): Tumble {
  const { riderPos, riderVel, boardPos, bodySpin, tipping } = world;
  const up = world.tipped([riderPos[0] - boardPos[0], riderPos[1] - boardPos[1], riderPos[2] - boardPos[2]]);
  const size = length(up);
  for (let i = 0; i < 3; i++) up[i] /= size;
  // The shortest turn from upright to the way the rider is leaning.
  const axis = cross([0, 1, 0], up);
  const rotation: Quat = [axis[0], axis[1], axis[2], 1 + up[1]];
  const norm = Math.hypot(...rotation) || 1;
  for (let i = 0; i < 4; i++) rotation[i] /= norm;

  // Feet stop with the board while the hips carry on, which is what throws people.
  const relative: Vec3 = [
    riderVel[0] - world.boardVel[0], riderVel[1] - world.boardVel[1], riderVel[2] - world.boardVel[2],
  ];
  const spin = cross(up, relative);
  for (let i = 0; i < 3; i++) spin[i] = clamp(spin[i] / size + bodySpin[i] / BODY_INERTIA + tipping[i], -9, 9);
  return { position: [...riderPos], velocity: [...riderVel], rotation, spin, mass: world.tuning.riderMass };
}

const rot = new Float64Array(9);
const sample = emptySample();

/** A swimming body also works to keep its head up. */
export function stepTumble(body: Tumble, water: Water, time: number, dt: number, swimming = false): void {
  const { position: p, velocity: v, spin: w } = body;
  rotationMatrix(body.rotation, rot);
  v[1] -= 9.81 * dt;
  for (const lump of LUMPS) {
    const arm: Vec3 = [0, 0, 0];
    for (let i = 0; i < 3; i++) arm[i] = rot[i] * lump.at[0] + rot[i + 3] * lump.at[1] + rot[i + 6] * lump.at[2];
    water.sample(p[0] + arm[0], p[1] + arm[1], p[2] + arm[2], time, sample);
    const under = clamp((sample.depth + RADIUS) / (2 * RADIUS), 0, 1);
    if (under <= 0) continue;
    const u = cross(w, arm);
    for (let i = 0; i < 3; i++) u[i] += v[i] - sample.velocity[i];
    const speed = length(u);
    // Hitting water fast and flat is firm, so fast crashes skip before they sink.
    const slap = 1 + 1.6 * clamp(-u[1] / 3, 0, 1) * (1 - under);
    const k = 0.5 * DENSITY * lump.area * under * (speed + 0.4);
    const push: Vec3 = [0, 0, 0];
    // An arm that is slowed to a stop within one step has nothing left to give.
    const share = body.mass / LUMPS.length;
    for (let i = 0; i < 3; i++) push[i] = -u[i] * (share / dt) * (1 - Math.exp((-k * (i === 1 ? slap : 0.5) * dt) / share));
    for (let i = 0; i < 3; i++) push[i] += DENSITY * 9.81 * lump.volume * under * sample.normal[i];
    const turn = cross(arm, push);
    for (let i = 0; i < 3; i++) {
      v[i] += (push[i] / body.mass) * dt;
      w[i] += (turn[i] / INERTIA[i]) * dt;
    }
  }
  if (swimming) {
    // Level the body's up, which is the middle column of its rotation.
    w[0] += ((-rot[5] * 60) / INERTIA[0]) * dt;
    w[2] += ((rot[3] * 60) / INERTIA[2]) * dt;
  }
  for (let i = 0; i < 3; i++) {
    w[i] *= 1 - (swimming ? 2 : 0.4) * dt;
    p[i] += v[i] * dt;
  }
  integrateRotation(body.rotation, w, dt);
}
