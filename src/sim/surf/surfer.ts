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
  private line = 0;
  private drive = 0;
  spring = 0;
  private release = 0;
  private crouched = false;
  private lean = 0;
  private bank = 0;
  private pitch = 0;
  private yaw = 0;
  private back = 0;
  private shift = 0;
  private across = 0;
  private load = 0;

  start(legs: number): void {
    this.n.splice(0, 3, 0, 1, 0);
    this.fresh = true;
    this.crouched = false;
    this.shift = this.across = this.line = this.release = this.edge = this.drive = this.spring = this.yaw = this.load = this.back = 0;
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
    const hold = smoothstep(0.5, 3.5, speed);
    const side = wave.side;
    const climb = vel[1] - dot(through, n) * n[1];

    // Without an edge, match the speed of the wave across the face.
    const height = pos[1] / wave.height;
    const along = side * vel[2];
    const clear = side * (pos[2] - wave.breakZ(time));
    const pace = wave.peelSpeed(time);
    const near = 1 - smoothstep(6, 12, clear + 2.2 * (along - pace));
    this.line = clamp(this.line + this.edge * Math.abs(this.edge) * side * dt * 1.7, 0, 0.64);
    const bent = smoothstep(0.55, 1, (STANDING - this.legTarget) / t.surfBend);
    const pump = bent * (1 - Math.abs(this.edge));
    const target = 0.11 + Math.max(0.48 * near, this.line * smoothstep(5.5, 7.5, speed), 0.3 * trim, 0.38 * pump);
    const line = clamp(6 * (height - target), -1.2, 1.6);
    const over = vel[0] - wave.speed - dot(through, n) * n[0];
    const shore = clamp((over - line) * 1, -3.2, 2.6);
    const level = side * Math.max(clamp((2.5 - along) * 1.1 - 4 * (1 - f[0]) + Math.min(0, over + 0.6), -3.2, 1.8), shore);

    this.release = Math.max(0, this.release - dt * 4);
    if (this.crouched && !controls.crouch) this.release = this.load * bent;
    this.drive = approach(this.drive, controls.crouch ? 1 : 0, dt * t.surfResponse);
    this.edge += (edge - this.edge) * (1 - Math.exp(-dt * t.surfResponse * (edge === 0 ? 2 : 1)));
    const turning = Math.abs(this.edge);
    const tail = Math.max(0, -trim);
    const front = Math.max(0, trim);
    const radius = t.carveRadius + (t.driveRadius - t.carveRadius) * this.drive;
    const arc = radius + (t.snapRadius - radius) * tail;
    // At the top, lead with the nose and release the rail while there is still room to come down.
    const uphill = Math.min(0, over);
    const room = pos[0] - wave.crestX(time) + uphill * 0.18 - uphill ** 2 / (2 * G);
    const lift = Math.max(0, side * this.edge) * (1 - smoothstep(0.6, 3.1, room)) * smoothstep(0, 2.5, -uphill);
    const pivot = tail * smoothstep(0.35, 1, turning);
    const skid = smoothstep(0.65, 1.45, Math.abs(slip));
    const turn = this.edge * clamp((0.8 * speed + 2.7) / arc, 1, 3.2 + 1.15 * pivot) * (1 - 0.3 * front);
    const rate = (turn + (1 - Math.abs(edge)) * level) * hold;
    const letGo = this.release * smoothstep(0, 0.6, climb);
    this.yaw = -rate - slip * (5 - 4.65 * turning + 0.40 * lift + (4 - 1.6 * this.drive) * turning * (1 - smoothstep(3.5, 6.5, speed)) + 2.5 * skid - 1.15 * pivot) + side * 1.7 * letGo;
    this.yaw = clamp(this.yaw, -4.8, 4.8);

    // In a steady turn the push has to hold the rider up and bend the line.
    const bank = Math.atan2(G * r[1] + (rate * (1 - 1.05 * lift) - side * 3.4 * letGo) * speed, G * Math.max(0.45, n[1]));
    const limit = (t.surfTilt - 16 * (1 - Math.max(tail, this.drive)) - 10 * this.drive) * DEG;
    this.bank = clamp(bank, -limit, limit) * hold * (1 - 0.30 * skid * pivot);
    if (this.fresh) this.lean = Math.atan2(dot([rot[3], rot[4], rot[5]], r), dot([rot[3], rot[4], rot[5]], n));
    this.lean = approach(this.lean, this.bank * 0.90, 3.2 * dt);
    this.back = 0.1 * front - tail * (0.2 - 0.14 * turning) - 0.05 * this.release + 0.08 * skid * pivot;
    this.pitch = (t.surfPitch - 3 * front + tail * (20 - 18 * turning)) * DEG;
    this.fresh = false;

    this.load = Math.max(this.load - dt * 3, turning, smoothstep(0.1, 0.8, climb));
    if (this.crouched && !controls.crouch) this.spring = this.release;
    this.crouched = controls.crouch;
    if (airborne || this.crouched || this.legTarget >= STANDING + this.spring * 0.10) this.spring = 0;
    const goal = STANDING - (this.crouched ? t.surfBend : 0) + this.spring * 0.10;
    this.rise = dot(sample.velocity, n);
    this.legTarget = approach(this.legTarget, goal, (1.1 + this.spring * t.surfPush) * dt);
  }

  /** Hips from the middle of the board, and the spin asked of the board, in world space. */
  readonly hips: Vec3 = [0, 0, 0];
  readonly spin: Vec3 = [0, 0, 0];

  stand(rot: Mat3, stance: number, deck: number, wet: number, wound: Vec3, dt: number): void {
    this.face(rot);
    const { n, f, r, hips, spin } = this;
    const up: Vec3 = [rot[3], rot[4], rot[5]];
    const bank = Math.atan2(dot(up, r), dot(up, n));
    const pitch = Math.asin(clamp(dot([rot[0], rot[1], rot[2]], n), -1, 1));
    const shift = clamp(dot(wound, [rot[6], rot[7], rot[8]]) * 0.0025, -0.23, 0.16);
    const across = clamp(-dot(wound, f) * 0.002, -0.15, 0.15);
    this.shift += (shift - this.shift) * dt * 12;
    this.across += (across - this.across) * dt * 12;
    const roll = clamp(22 * (this.bank * (0.65 + 0.35 * wet) - bank), -7, 7);
    const tip = clamp(24 * (this.pitch - pitch + clamp(dot(wound, r) * 0.00055, -0.10, 0.10)), -5, 5);
    for (let i = 0; i < 3; i++) {
      hips[i] = (stance + this.back + this.shift) * f[i] + deck * up[i] + this.legTarget * ((0.92 - 0.41 * this.lean ** 2) * n[i] + Math.sin(this.lean) * r[i]) + this.across * (1 - 0.55 * this.drive) * r[i];
      spin[i] = roll * f[i] + tip * r[i] + (this.yaw + clamp(dot(wound, up) * 0.01, -0.6, 0.6) * (1 - 0.8 * Math.abs(this.edge))) * n[i];
    }
  }
}
