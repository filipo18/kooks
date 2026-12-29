import type { Controls } from '../controls.ts';
import { approach, clamp, cross, DEG, dot, length, smoothstep, type Mat3, type Vec3 } from '../math.ts';
import type { Tuning } from '../tuning.ts';
import { emptySample } from '../water.ts';
import type { World } from '../world.ts';

const G = 9.81;
/** How fast a pump gives way to a turn, a tuck or a stall, 1/s. */
const FADE = 9;
const STANDING = 0.87;
/** Seconds pushing against the lip, then pulling the board up under the rider. */
const EXTEND = 0.16;
const TUCK = 0.46;
/** How fast the load from a climb leaves bent legs, 1/s. */
const POISE_FADE = 1.5;
/** Seconds back on the water before a climb can load the legs for another push. */
const SETTLED = 0.25;

/** Pressing W this long after letting go is late. After that it starts a new run of pumps, s. */
const FORGOTTEN = 2.4;

/** How a push was timed. A pump is short when W was not held long enough before letting go.
 * `at` is the time in the world, s, and `worth` runs from 0, nothing gained, to 1. */
export interface Timed {
  move: 'pump' | 'air';
  timing: 'early' | 'good' | 'late' | 'short';
  at: number;
  worth: number;
}

/** Ask the legs for a position of the hips and the feet for a rate of turn.
 * The hull, fins and water decide how much of that turn the pair can follow. */
export class Surfer {
  readonly n: Vec3 = [0, 1, 0];
  readonly f: Vec3 = [1, 0, 0];
  readonly r: Vec3 = [0, 0, 1];
  readonly hips: Vec3 = [0, 0, 0];
  readonly spin: Vec3 = [0, 0, 0];
  private readonly sample = emptySample();
  legTarget = STANDING;
  rise = 0;
  spring = 0;
  private fresh = true;
  private edge = 0;
  private line = 0;
  private drive = 0;
  private load = 0;
  private release = 0;
  private flight = 0;
  private turnedDown = false;
  landingSideways = false;
  /** The last push that was meant as a pump or an air, or null. A new object for each one. */
  timed: Timed | null = null;
  private launch = 0;
  private launchLoad = 0;
  /** The load a recent climb has left in the bent legs. */
  private poise = 0;
  private climbing = false;
  /** Seconds still to ride before the next push. */
  private unsettled = 0;
  /** Time loaded on the back foot, weighted by how far back the rider leans. */
  private back = 0;
  /** How long the front foot has been weighted, then light, in seconds. */
  private held = 0;
  /** How far a long push has settled, 0 to 1. */
  private settled = 0;
  private light = 0;
  private rebound = 0;
  private planted = 1;
  private bottom = 0;
  private top = 0;
  private lastHold = 0;
  private pumping = 0;
  private rail = 0;
  /** Whether the pump was on its way up, kept while it fades out. */
  private rising = false;
  private glide = 0;
  private crouched = false;
  private lean = 0;
  private bank = 0;
  private pitch = 0;
  private yaw = 0;
  private ahead = 0;
  private shift = 0;
  private across = 0;

  /** A long push settles into a small forward lean. */
  private get pressure(): number {
    return this.planted * (1 - 0.85 * this.settled);
  }

  /** A clean change of rail carries the board flat through the next climb. */
  sprayReduction(trim: number): number {
    return Math.max(0, 0.65 * trim * this.pressure, 0.98 * this.glide);
  }

  /** A change of rail here can come from the legs alone. */
  get onPumpLine(): boolean {
    return this.held > 0 || this.light > 0;
  }

  get pushingOff(): boolean {
    return this.launch > TUCK;
  }

  /** Build pressure as the rail comes round. The legs still extend at their usual speed. */
  get launchEffort(): number {
    if (!this.pushingOff) return 0;
    const elapsed = EXTEND + TUCK - this.launch;
    return this.launchLoad * (0.25 + 0.63 * smoothstep(0, 0.06, elapsed));
  }

  start(legs: number): void {
    this.n.splice(0, 3, 0, 1, 0);
    this.fresh = true;
    this.flight = 0;
    this.turnedDown = false;
    this.landingSideways = false;
    this.timed = null;
    this.launchLoad = this.launch = this.poise = this.unsettled = this.back = 0;
    this.stopPump();
    this.crouched = this.climbing = false;
    this.shift = this.across = this.line = this.edge = 0;
    this.release = this.drive = this.spring = this.load = 0;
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

  /** With the rail released, steer back to the chosen height. Carry a higher line
   * to outrun the break, then drop to regain speed if the climb costs too much. */
  private trimRate(w: World, speed: number, over: number, bent: number, dt: number): number {
    const { boardPos: pos, riderVel, time, trim, tuning: t } = w;
    const wave = w.wave!;
    const side = wave.side;
    const along = side * riderVel[2];
    const clear = side * (pos[2] - wave.breakZ(time));
    const near = 1 - smoothstep(6, 12, clear + 2.2 * (along - wave.peelSpeed(time)));
    this.line = clamp(this.line + this.edge * Math.abs(this.edge) * side * dt * t.surfLine, 0, 0.64);
    const pump = bent * (1 - Math.abs(this.edge));
    const high = Math.max(0.48 * near, this.line * smoothstep(5.5, 7.5, speed), t.surfPump * pump);
    const forward = Math.max(0, trim) * this.pressure;
    const stall = smoothstep(0.35, 0.6, this.back);
    const target = 0.11 + Math.max(high * (1 - 0.28 * forward), 0.35 * forward) * (1 - stall);
    const descent = clamp(6 * (pos[1] / wave.height - target), -1.2, 1.6);
    // If the nose has turned back into the break, first get it pointing along the wave.
    const recover = (2.5 - 2 * stall - along) * 1.1 - 4 * (1 - this.f[0]) + Math.min(0, over + 0.6);
    return side * Math.max(clamp(recover, -3.2, 1.8), clamp(over - descent, -3.2, 2.6));
  }

  /** Only a full compression into a turn or a climb gives the legs a push to spend. */
  private bend(crouch: boolean, tail: number, bent: number, climb: number, airborne: boolean, t: Tuning, dt: number): void {
    this.release = Math.max(0, this.release - dt * 4);
    if (this.crouched && !crouch) this.spring = this.release = this.load * bent;
    this.crouched = crouch;
    this.load = Math.max(this.load - dt * 3, Math.abs(this.edge), smoothstep(0.1, 0.8, climb));
    if (airborne || crouch || this.legTarget >= STANDING + this.spring * 0.1) this.spring = 0;
    if (airborne || tail < -0.15) this.back = 0;
    else if (tail > 0) this.back = Math.min(0.65, this.back + dt * tail);
    else this.back = Math.max(0, this.back - dt);
    const compression = this.flight > 0 ? Math.max(0, tail) : Math.min(0.78, this.back * 3);
    const fold = 0.9 * this.rebound * smoothstep(dt, 0.32, this.light) * (1 - smoothstep(0.92, 1.16, this.light));
    const goal = STANDING - (crouch ? 1 : Math.max(fold, compression)) * t.surfBend + this.spring * 0.1;
    this.legTarget = approach(this.legTarget, goal, (t.surfBendRate + this.spring * t.surfPush) * dt);
  }

  private stopPump(): void {
    this.planted = 1;
    this.rising = false;
    this.held = this.settled = this.light = this.rebound = this.lastHold = this.pumping = this.rail = this.glide = 0;
  }

  /** Something else takes over. The rail and the hips need a moment to come back from the pump. */
  private leavePump(pressing: boolean, dt: number): void {
    this.light = this.rebound = this.lastHold = 0;
    this.held = pressing ? Math.max(0, Math.min(this.held, 3.2) - 3 * dt) : 0;
    this.planted = approach(this.planted, 1, 4 * dt);
    this.fadePump(dt);
  }

  private fadePump(dt: number): void {
    this.pumping = approach(this.pumping, 0, FADE * dt);
    this.rail = approach(this.rail, 0, FADE * dt);
    this.glide = approach(this.glide, 0, FADE * dt);
  }

  private pushDown(height: number, time: number): void {
    // The board can still be dropping when W comes up. Count the rise from
    // the bottom it actually reached. Catch it just as the climb levels off.
    const rise = smoothstep(0.035, 0.105, this.top - this.bottom);
    // There has to be time for both the weight transfer and the bend.
    const transfer = smoothstep(0.81, 0.92, this.lastHold + this.light);
    const loaded = this.rebound * smoothstep(0.16, 0.36, this.light) * transfer;
    const ready = loaded * rise * smoothstep(0.26, 0.38, height);
    const lost = Math.max(smoothstep(0.05, 0.11, this.top - height), smoothstep(1.28, 1.48, this.light));
    const worth = ready * (1 - lost);
    const late = (lost > 0.4 && rise > 0.5) || this.light > 1.4;
    const timing = worth >= 0.6 ? 'good' : late ? 'late' : this.lastHold < 0.33 ? 'short' : 'early';
    this.timed = { move: 'pump', timing, at: time, worth };
    // After a miss the front foot has to take the weight again before it can push.
    // Long after letting go there is nothing left of the miss.
    this.planted = this.light > 1.65 ? 1 : worth;
    this.spring = 0.93 * worth;
    this.glide = worth;
    this.light = 0;
  }

  /** Take weight off the board and bend on the way up. The next press
   * extends the legs and changes rails, with a shallower bank than a turn. */
  private pump(w: World, controls: Controls, height: number, dt: number): void {
    this.settled = Math.max(smoothstep(2, 3.2, this.held), this.settled - 3 * dt);
    const pressing = controls.trim > 0.05;
    if (controls.crouch || controls.edge || controls.trim < 0 || this.unsettled || this.crouched || w.mode !== 'riding') {
      this.leavePump(pressing, dt);
      return;
    }
    if (pressing) {
      if (this.light > 0) this.pushDown(height, w.time);
      this.held += dt;
      this.planted = Math.max(this.planted, smoothstep(0.7, 0.95, this.held));
    } else if (this.held > 0) {
      // A tap leaves too little pressure under the front foot to unweight.
      this.lastHold = this.held;
      this.rebound = smoothstep(0.22, 0.37, this.held) * (0.26 + 0.74 * Math.sqrt(this.planted));
      this.held = 0;
      this.light = dt;
      this.bottom = this.top = height;
      return;
    } else if (this.light > 0) {
      this.light += dt;
      // Even after a miss, waiting for the board lets the knees load again.
      const recovered = smoothstep(0.8, 0.92, this.light + this.lastHold);
      this.rebound = Math.max(this.rebound, smoothstep(0.22, 0.37, this.lastHold) * recovered);
      if (height < this.bottom && this.top - this.bottom < 0.045) this.top = this.bottom = height;
      this.top = Math.max(this.top, height);
      if (this.light > FORGOTTEN) this.stopPump();
    }
    if (!this.lastHold) {
      this.fadePump(dt);
      return;
    }

    // Start lifting the nose before the end of the push. Otherwise the board
    // spends most of its time light still running down the face.
    const wave = w.wave!;
    const up = this.rising = this.light > 0;
    const clear = wave.side * (w.boardPos[2] - wave.breakZ(w.time)) / wave.height;
    const shoulder = smoothstep(13, 23, clear);
    const high = 0.205 + 0.02 * this.glide + w.tuning.surfPump + 0.05 * (wave.height - 1.5) * (1 - shoulder);
    const low = 0.35 - 0.1 * shoulder + 0.12 * smoothstep(0.18, 0.36, this.held);
    const aim = (up ? high : low) - 0.225 * shoulder;
    const weight = up ? this.rebound * (1 - smoothstep(0.92, 1.16, this.light))
      : (1 - smoothstep(0.6, 0.78, this.held)) * this.planted;
    const active = (1 - 0.04 * shoulder) * weight;
    // Allow room to change rails and keep some speed along the wave
    // when the nose is already pointing almost straight at the beach.
    const steer = clamp((aim - height) * 7.5 + (up ? 0.76 : 1.2) * (w.riderVel[0] - wave.speed), -1, 1);
    const recover = 1.2 * smoothstep(0.86, 0.99, this.f[0]) - 1;
    this.pumping = approach(this.pumping, active, 9 * dt);
    this.rail = approach(this.rail, Math.max(steer, recover) * active, 12 * dt);
    const settle = smoothstep(0.6, 0.9, this.held) + smoothstep(1, 1.3, this.light);
    this.glide = Math.max(0, this.glide - dt * (0.08 + 4 * settle));
  }

  /** The weight takes a moment to follow the keys, so shifting says whether the rider is asking for a shift now. */
  feel(w: World, rot: Mat3, controls: Controls, dt: number): void {
    const { crouch } = controls;
    const shifting = Math.abs(controls.trim) > 0.05;
    const { n, f, r, sample } = this;
    const { boardPos: pos, riderVel: vel, edge, trim, tuning: t } = w;
    const wave = w.wave!;
    const side = wave.side;
    w.water.sample(...pos, w.time, sample);
    const feel = this.fresh ? 1 : 1 - Math.exp(-dt / 0.035);
    for (let i = 0; i < 3; i++) n[i] += (sample.normal[i] - n[i]) * feel;
    const size = length(n) || 1;
    for (let i = 0; i < 3; i++) n[i] /= size;
    this.face(rot);
    this.rise = dot(sample.velocity, n);
    const through: Vec3 = [vel[0] - sample.velocity[0], vel[1] - sample.velocity[1], vel[2] - sample.velocity[2]];
    const forward = dot(through, f);
    const across = dot(through, r);
    const speed = Math.hypot(forward, across);
    const slip = Math.atan2(across, Math.max(1, forward));
    const hold = smoothstep(0.5, 3.5, speed);
    const climb = vel[1] - dot(through, n) * n[1];
    const over = vel[0] - wave.speed - dot(through, n) * n[0];
    const bent = smoothstep(0.55, 1, (STANDING - this.legTarget) / t.surfBend);
    const level = this.trimRate(w, speed, over, bent, dt);

    this.drive = approach(this.drive, crouch ? 1 : 0, dt * t.surfResponse);
    this.edge += (edge - this.edge) * (1 - Math.exp(-dt * t.surfResponse * (edge === 0 ? 2 : 1)));
    this.flight = (this.launch > 0 || this.flight > 0) && w.telemetry.airborne ? this.flight + dt : 0;
    this.launch = Math.max(0, this.launch - dt);
    this.unsettled = this.launch > 0 || this.flight > 0 ? SETTLED : Math.max(0, this.unsettled - dt);
    const height = pos[1] / wave.height;
    // Leave a weight shift to the feet. A fast run along the face can load the
    // tail directly. Changing rails early gives it a purchase at lower speed.
    const along = side * vel[2];
    const ramp = smoothstep(0.5, 1.2, climb) * smoothstep(0.52, 0.76, height);
    const ready = bent > 0.9 && speed > 4.5 && height > 0.58 && !w.telemetry.airborne && this.unsettled === 0;
    // The climb dies away over the last few tenths before the crest. Legs still
    // loaded from it can push off until the board stops rising.
    this.poise = Math.max(this.poise - POISE_FADE * dt, crouch && ready ? smoothstep(6.1, 7.05, along) * ramp : 0);
    const letGo = this.crouched && !crouch && !shifting && Math.abs(trim) < 0.05;
    if (letGo && ready && climb > 0.2) {
      const redirect = climb > 0.75 ? smoothstep(0, 0.4, -side * this.edge) * smoothstep(4, 5.3, along) : 0;
      this.launchLoad = Math.max(this.poise, redirect);
      this.poise = 0;
      if (this.launchLoad > 0.1) this.launch = EXTEND + TUCK;
    }
    // Letting go of Space with the turn still held is a drive up the face, not a missed air.
    const meant = this.climbing && (!controls.edge || height > 0.65);
    if (letGo && this.unsettled === 0 && (this.pushingOff || meant)) {
      // A weak push from low on the face barely leaves the water.
      const flies = this.pushingOff && (this.launchLoad > 0.26 || height > 0.7);
      const timing = flies ? 'good' : climb > 0.2 && !w.telemetry.airborne ? 'early' : 'late';
      this.timed = { move: 'air', timing, at: w.time, worth: this.pushingOff ? this.launchLoad : 0 };
    }
    // Remember a deliberate drive uphill even when the last part of the climb flattens out.
    this.climbing = crouch && !shifting && this.unsettled === 0 &&
      (this.climbing || (side * edge > 0.5 && bent > 0.5 && climb > 0.5));
    this.pump(w, controls, height, dt);
    this.bend(crouch, -trim * (1 - Math.abs(edge)), bent, climb, w.telemetry.airborne, t, dt);
    if (this.launch > 0 && !this.pushingOff) this.legTarget = 0.42;
    const turning = Math.abs(this.edge);
    const tail = Math.max(0, -trim);
    const front = Math.max(0, trim) * this.pressure;
    const radius = t.carveRadius + (t.driveRadius - t.carveRadius) * this.drive;
    const arc = radius + (t.snapRadius - radius) * tail;

    // Unweight before the crest, allowing for the time to change rails and the distance to stop climbing.
    const uphill = Math.min(0, over);
    const room = pos[0] - wave.crestX(w.time) + uphill * 0.18 - uphill ** 2 / (2 * G);
    const lift = Math.max(0, side * this.edge) * (1 - smoothstep(0.6, 3.1, room)) * smoothstep(0, 2.5, -uphill);
    const drop = smoothstep(0.45, 0.8, height) * (1 - turning) * (1 - smoothstep(0.1, 1.6, over));
    const push = side * (1.7 * this.release * smoothstep(0, 0.6, climb) + drop * (1.65 * front) * (1 - this.pumping));

    // Lead the path with the nose. A snap lets the tail go until it slides far enough to catch again.
    const pivot = tail * smoothstep(0.35, 1, turning);
    const skid = smoothstep(0.65, 1.45, Math.abs(slip));
    const steer = this.edge * (0.65 + 0.35 * turning);
    const turn = steer * clamp((0.8 * speed + 2.7) / arc, 1, 3.2 + t.surfPivot * pivot) * (1 - 0.3 * front);
    const pumping = this.pumping;
    const pumpRate = this.rail * (this.rail > 0 ? 4.2 : 3);
    const rate = (turn + (1 - Math.abs(edge)) * level * (1 - pumping) + side * pumpRate) * hold;
    const slow = (4 - 1.6 * this.drive) * turning * (1 - smoothstep(3.5, 6.5, speed));
    // As the rider comes off the rail, bring the nose back in line with travel through the water.
    const align = 0.55 + 11.45 * (1 - turning) ** 2 * (1 - pumping) ** 2 - 0.35 * pivot + 0.4 * lift + slow + 2.5 * skid - t.surfPivot * pivot;
    // The board can still skid under the rider as the hips cross back. Follow its track once planing.
    const slide = w.telemetry.slide;
    const catchUp = edge === 0 ? smoothstep(3, 5, speed) * smoothstep(0.08, 0.22, Math.abs(slide)) * slide : 0;
    this.yaw = clamp(-rate - slip * align + push - 20 * catchUp, -4.8, 4.8);
    // The breaking crest can run faster than the board. Sight along the lip
    // and steer across it instead of aligning with water rushing past the tail.
    const lip = smoothstep(0.74, 0.94, height) * (1 - smoothstep(0, 1.6, (pos[2] - wave.breakZ(w.time)) * side));
    if (lip > 0) {
      const aim = -side * Math.atan2(f[0], side * f[2]) - 0.6 * this.edge;
      this.yaw += lip * (clamp(4 * aim, -3, 3) - this.yaw);
    }

    // Lean into the resultant of support against gravity and the sideways push for the arc.
    const lateral = (rate * (1 - 1.05 * lift) - 2 * push) * speed;
    const bank = Math.atan2(G * r[1] + lateral, G * Math.max(0.45, n[1]));
    const low = t.surfTilt + (t.driveTilt - t.surfTilt) * this.drive;
    const limit = (low + (t.snapTilt - low) * tail) * DEG;
    const cap = limit * (1 - 0.4 * pumping);
    this.bank = clamp(bank, -cap, cap) * hold * (1 - 0.3 * skid * pivot);
    // Put the tail into the rising water and turn the rail toward shore while
    // it still has grip. A steeper approach needs a faster change of direction.
    if (this.pushingOff) {
      this.bank = -0.75 * side;
      this.yaw = side * Math.max(side * this.yaw, 4.5 * smoothstep(0.1, 3.8, -over));
    }
    if (this.fresh) {
      const up: Vec3 = [rot[3], rot[4], rot[5]];
      this.lean = Math.atan2(dot(up, r), dot(up, n));
      this.fresh = false;
    }
    // Move the hips back across the board as the legs extend. The rider
    // can then draw it uphill under bent knees as soon as the weight lifts.
    const crossBack = this.rising ? -0.47 : -0.7 + 1.38 * smoothstep(0.12, 0.33, this.held);
    const lean = this.bank * 0.9 * (1 - pumping) + side * pumping * crossBack;
    this.lean = approach(this.lean, lean, t.surfLeanRate * dt);
    const forwardTrim = front * (1 - pumping);
    const seat = t.weightShift * 0.78 * forwardTrim + pumping * (this.rising ? -0.1 : -0.04);
    this.ahead = seat - tail * (0.2 - 0.14 * turning) - 0.05 * this.release + 0.08 * skid * pivot;
    const noseLift = t.surfStall * (edge ? 1 : smoothstep(0.18, 0.48, this.back));
    const pitch = t.surfPitch - 3 * forwardTrim + (this.rising ? 5 : -1.25) * pumping;
    this.pitch = (pitch + tail * (noseLift * (1 - turning) + 2 * turning)) * DEG;
    if (this.pushingOff) this.pitch += 10 * DEG * this.launchLoad;

    // Bent knees give the rail a little more room to slide on touchdown.
    const give = 1 + 0.35 * Math.max(this.drive, tail);
    this.landingSideways = this.flight > 0.15 && dot(through, n) < -1 && speed > 3 && Math.abs(across) > forward * give;
    // Give the rider time to draw up the board before twisting it.
    if (this.flight > 0) {
      // The push has already swung the nose toward shore. Shorten the
      // twist in that direction as the board turns across its path.
      this.turnedDown ||= controls.edge * side < 0;
      const acrossPath = this.turnedDown && edge * side < 0 ? smoothstep(0.1, 0.55, side * slip) : 0;
      this.yaw = -3.15 * edge * smoothstep(0, 0.11, this.flight) * (1 - 0.72 * acrossPath);
      this.bank = 0.22 * edge;
      this.pitch += (6 * tail - 6 * front) * DEG;
    } else this.turnedDown = false;
  }

  /** Shift the hips so the support under the board takes spin back from the arms. */
  stand(rot: Mat3, stance: number, deck: number, wet: number, wound: Vec3, dt: number): void {
    this.face(rot);
    const { n, f, r, hips, spin } = this;
    const up: Vec3 = [rot[3], rot[4], rot[5]];
    const bank = Math.atan2(dot(up, r), dot(up, n));
    const pitch = Math.asin(clamp(dot([rot[0], rot[1], rot[2]], n), -1, 1));
    const shift = clamp(dot(wound, [rot[6], rot[7], rot[8]]) * 0.0025, -0.23, 0.16);
    const reach = 0.15 + 0.13 * (1 - this.load) * smoothstep(0.33, 0.55, Math.abs(r[1]));
    const across = clamp(-dot(wound, f) * 0.002, -reach, reach);
    this.shift += (shift - this.shift) * dt * 12;
    this.across += (across - this.across) * dt * 12;
    const roll = clamp(22 * (this.bank * (0.65 + 0.35 * wet) - bank), -7, 7);
    const tip = clamp(24 * (this.pitch - pitch + clamp(dot(wound, r) * 0.00055, -0.1, 0.1)), -5, 5);
    const yaw = this.yaw + clamp(dot(wound, up) * 0.01, -0.6, 0.6) * (1 - 0.8 * Math.abs(this.edge));
    const height = 0.92 - 0.41 * this.lean ** 2;
    const lean = Math.sin(this.lean);
    for (let i = 0; i < 3; i++) {
      hips[i] = (stance + this.ahead + this.shift) * f[i] + deck * up[i]
        + this.legTarget * (height * n[i] + lean * r[i]) + this.across * (1 - 0.55 * this.drive) * r[i];
      spin[i] = roll * f[i] + tip * r[i] + yaw * n[i];
    }
  }
}
