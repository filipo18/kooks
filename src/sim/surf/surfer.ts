import type { Controls } from '../controls.ts';
import { approach, clamp, cross, DEG, dot, length, smoothstep, type Mat3, type Vec3 } from '../math.ts';
import type { Tuning } from '../tuning.ts';
import { emptySample, type Water } from '../water.ts';
import type { SurfWave } from './wave.ts';

const G = 9.81;
const STANDING = 0.87;

export class Surfer {
  readonly n: Vec3 = [0, 1, 0];
  readonly f: Vec3 = [1, 0, 0];
  readonly r: Vec3 = [0, 0, 1];
  private readonly sample = emptySample();
  legTarget = STANDING;
  rise = 0;
  private fresh = true;
  private edge = 0;
  private drive = 0;
  private spring = 0;
  private crouched = false;
  private lean = 0;
  private bank = 0;
  private pitch = 0;
  private yaw = 0;
  private back = 0;
  private load = 0;

  start(legs: number): void {
    this.n.splice(0, 3, 0, 1, 0);
    this.fresh = true;
    this.crouched = false;
    this.edge = this.drive = this.spring = this.yaw = this.load = this.back = 0;
    this.legTarget = legs;
  }

  /** The line of the nose and the rail, in the plane of the water. */
  private face(rot: Mat3): void {
    const { n, f, r } = this;
    const into = rot[0] * n[0] + rot[1] * n[1] + rot[2] * n[2];
    for (let i = 0; i < 3; i++) f[i] = rot[i] - into * n[i];
    const inverse = 1 / (length(f) || 1);
    for (let i = 0; i < 3; i++) f[i] *= inverse;
    r.splice(0, 3, ...cross(f, n));
  }

  feel(wave: SurfWave, water: Water, time: number, dt: number, pos: Vec3, vel: Vec3, rot: Mat3, airborne: boolean, controls: Controls, edge: number, trim: number, t: Tuning): void {
    const { n, f, r, sample } = this;
    water.sample(...pos, time, sample);
    const feel = this.fresh ? 1 : 1 - Math.exp(-dt / 0.035);
    for (let i = 0; i < 3; i++) n[i] += (sample.normal[i] - n[i]) * feel;
    const size = length(n) || 1;
    for (let i = 0; i < 3; i++) n[i] /= size;
    this.face(rot);
    const through: Vec3 = [vel[0] - sample.velocity[0], vel[1] - sample.velocity[1], vel[2] - sample.velocity[2]];
    const forward = dot(through, f);
    const across = dot(through, r);
    const speed = Math.hypot(forward, across);
    const slip = Math.atan2(across, Math.max(1, forward));
    const hold = smoothstep(1, 5, speed);
    const side = wave.side;
    const climb = vel[1] - dot(through, n) * n[1];

    // Without an edge, match the speed of the wave across the face.
    const height = pos[1] / wave.height;
    const line = clamp(3 * (height - 0.12), -0.8, 0.8);
    const over = vel[0] - wave.speed - dot(through, n) * n[0];
    const level = side * Math.max(clamp((2 - vel[2] * side) * 0.55, -2.3, 1.5), clamp((over - line) * 0.75, -2.3, 2.3) * smoothstep(0.02, 0.22, Math.abs(n[0])));

    this.drive = approach(this.drive, controls.crouch ? 1 : 0, dt * t.surfResponse);
    this.edge += (edge - this.edge) * (1 - Math.exp(-dt * t.surfResponse));
    const turning = Math.abs(this.edge);
    const tail = Math.max(0, -trim);
    const front = Math.max(0, trim);
    const radius = t.carveRadius + (t.driveRadius - t.carveRadius) * this.drive;
    const arc = radius + (t.snapRadius - radius) * tail;
    const turn = this.edge * clamp((0.55 * length(vel) + 4.2) / arc, 1, 3.4) * (1 - 0.3 * front);
    const rate = (turn + (1 - turning) * level) * hold;
    this.yaw = -rate - slip * (6 - 5.85 * turning);

    // In a steady turn the push has to hold the rider up and bend the line.
    const bank = Math.atan2(G * r[1] + rate * speed, G * Math.max(0.45, n[1]));
    const limit = (t.surfTilt - 12 * (1 - Math.max(tail, this.drive))) * DEG;
    this.bank = clamp(bank, -limit, limit) * hold;
    if (this.fresh) this.lean = Math.atan2(dot([rot[3], rot[4], rot[5]], r), dot([rot[3], rot[4], rot[5]], n));
    this.lean = approach(this.lean, this.bank * 0.94, 3.2 * dt);
    this.back = 0.1 * front - tail * (0.2 - 0.14 * turning);
    this.pitch = (t.surfPitch - 3 * front + tail * (13 - 9 * turning)) * DEG;
    this.fresh = false;

    this.load = Math.max(this.load - dt * 3, turning, smoothstep(0.3, 1.7, climb));
    if (this.crouched && !controls.crouch) this.spring = this.load * clamp((STANDING - this.legTarget) / t.surfBend, 0, 1);
    this.crouched = controls.crouch;
    if (airborne || this.crouched || this.legTarget >= STANDING + this.spring * 0.18) this.spring = 0;
    const goal = STANDING - (this.crouched ? t.surfBend : 0) + this.spring * 0.18;
    this.rise = dot(sample.velocity, n);
    this.legTarget = approach(this.legTarget, goal, (this.crouched ? 1 : 0.8 + this.spring * t.surfPush) * dt);
  }

  /** Hips from the middle of the board, and the spin asked of the board, in world space. */
  readonly hips: Vec3 = [0, 0, 0];
  readonly spin: Vec3 = [0, 0, 0];

  stand(rot: Mat3, stance: number, deck: number, wet: number, wound: Vec3): void {
    this.face(rot);
    const { n, f, r, hips, spin } = this;
    const up: Vec3 = [rot[3], rot[4], rot[5]];
    const bank = Math.atan2(dot(up, r), dot(up, n));
    const pitch = Math.asin(clamp(dot([rot[0], rot[1], rot[2]], n), -1, 1));
    const shift = clamp(dot(wound, r) * 0.0025, -0.23, 0.16);
    const across = clamp(-dot(wound, f) * 0.0016, -0.12, 0.12);
    const roll = clamp(22 * (this.bank * (0.65 + 0.35 * wet) - bank), -8, 8);
    const tip = clamp(24 * (this.pitch - pitch + clamp(dot(wound, r) * 0.00055, -0.10, 0.10)), -5, 5);
    for (let i = 0; i < 3; i++) {
      hips[i] = (stance + this.back + shift) * f[i] + deck * up[i] + this.legTarget * ((0.92 - 0.39 * this.lean ** 2) * n[i] + Math.sin(this.lean) * r[i]) + across * r[i];
      spin[i] = roll * f[i] + tip * r[i] + (this.yaw + clamp(dot(wound, n) * 0.005, -0.32, 0.32) * (1 - Math.abs(this.edge))) * n[i];
    }
  }
}
