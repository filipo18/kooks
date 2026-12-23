import type { Controls } from '../controls.ts';
import { approach, clamp, cross, DEG, dot, length, smoothstep, type Mat3, type Vec3 } from '../math.ts';
import type { Tuning } from '../tuning.ts';
import { emptySample, type Water } from '../water.ts';

const GRAVITY = 9.81;

/** Leg length upright, m, and the furthest legs reach. */
const STANDING = 0.87;
const LEG_MAX = 1.06;
/** Seconds over which the rider senses movement of the body, and of the water and the board. */
const REACTION = 0.015;
const PUSH_FEEL = 0.15;
const HOLLOW_FEEL = 0.05;

/** Where the feet feel the water, m ahead and to the right of the middle of the board. */
const FEET: [number, number][] = [[0.5, 0], [0, 0], [-0.5, 0], [0, 0.2], [0, -0.2]];
/** How far ahead the rider looks, s. */
const LOOKS_AHEAD = 0.18;

export interface Body {
  /** Feet to hips, m, and how fast that changes, m/s, both against the still world. */
  rel: Vec3;
  relVel: Vec3;
  /** The board's axes, and its speed and spin. */
  rot: Mat3;
  vel: Vec3;
  hipVel: Vec3;
  spin: Vec3;
  /** What the legs push with, N. */
  legForce: number;
  /** How long they are, m. */
  legLength: number;
  /** 1 with the board pressed on the water, 0 off it. */
  wetness: number;
  /** Spin held in the arms and hips, N m s. */
  bodySpin: Vec3;
}

/**
 * How a surfer stands on a wave and turns. Everything here is measured from the water under the board, however steep
 * that is, with gravity still pulling straight down: `n` is the way out of the water, `f` the way the nose points along
 * it, and `r` the way the right rail points along it.
 *
 * Standing still on the board means having the hips in line with the push of the water. That push holds up the rider's
 * weight and also makes every turn, so a turn is a lean: far enough that the push points where the turn goes.
 */
export class Surfer {
  // --- What the rider does, read by the world after every stand().
  /** Where the feet press, m ahead and to the right of the middle of the stance. */
  readonly press: [number, number] = [0, 0];
  /** Sideways push of the feet and twist of the ankles, N and N m. */
  readonly shove: Vec3 = [0, 0, 0];
  readonly twist: Vec3 = [0, 0, 0];
  /** How hard the legs stand, as a share of the rider's weight. */
  effort = 1;
  legTarget = STANDING;
  legLength = STANDING;
  /** The legs are pushing off. */
  pushing = false;
  readonly f: Vec3 = [1, 0, 0];
  readonly r: Vec3 = [0, 0, 1];
  lean = 0;

  // --- What the rider feels.
  readonly n: Vec3 = [0, 1, 0];
  private readonly water: Vec3 = [0, 0, 0];
  /** How fast the surface comes out along `n`, m/s. */
  private rise = 0;
  /** How much the water ahead rises over the line of the board, rad. */
  private ahead = 0;
  private further = 0;
  /** How much steeper the face is a little higher up, rad. */
  private low = 0;
  private hang = 0;
  private readonly lastN: Vec3 = [0, 1, 0];
  /** How hard the shape of the water presses the rider onto the board on top of gravity, m/s2. */
  private hollow = 0;
  private readonly push: Vec3 = [0, 0, 0];
  private readonly lastVel: Vec3 = [0, 0, 0];
  private readonly sample = emptySample();
  private fresh = true;

  // --- What the rider is in the middle of.
  private edge = 0;
  private trim = 0;
  private letGo = 1;
  /** The lean for the turn the rider is moving into, rad to the right, and how fast they swing into it. */
  private swing = 0;
  private swingVel = 0;
  /** The turn that makes, m/s2 to the right. */
  private turn = 0;
  private leanGoal = 0;
  private leanGoalVel = 0;
  private leanVel = 0;
  private aheadVel = 0;
  private bankHabit = 0;
  private reach = 0;
  private reachVel = 0;
  wantedBank = 0;
  dbgBack = 0;
  dbgPress = 0;
  /** What a push started from, 0 for upright and 1 for the deepest bend. */
  private spring = 0;
  private crouched = false;

  /** Begins to ride with legs this long, m. */
  start(vel: Vec3, legs: number): void {
    this.n.splice(0, 3, 0, 1, 0);
    for (const v of [this.shove, this.twist, this.water, this.push]) v.fill(0);
    this.lastVel.splice(0, 3, ...vel);
    this.press.fill(0);
    this.effort = 1;
    this.legTarget = this.legLength = legs;
    this.pushing = this.crouched = false;
    this.low = this.further = this.hang = this.lean = this.rise = this.ahead = this.edge = this.trim = this.turn = this.swing = this.swingVel = 0;
    this.leanGoal = this.leanGoalVel = this.leanVel = this.aheadVel = this.bankHabit = this.reach = this.reachVel = this.spring = this.hollow = 0;
    this.letGo = E('L0', 0);
    this.fresh = true;
  }

  /** Once a step: feels the water under the board and moves the legs. `edge` and `trim` are already eased. */
  feel(water: Water, time: number, step: number, pos: Vec3, vel: Vec3, rot: Mat3, airborne: boolean, falling: boolean, controls: Controls, edge: number, trim: number, t: Tuning): void {
    const { n, f, r, sample, lastVel } = this;
    this.edge = edge;
    this.trim = trim;
    this.letGo = controls.edge === 0 ? this.letGo + step : 0;
    this.face(rot);
    const out: Vec3 = [0, 0, 0];
    const flow: Vec3 = [0, 0, 0];
    for (const [ahead, right] of FEET) {
      water.sample(pos[0] + ahead * f[0] + right * r[0], pos[1] + ahead * f[1] + right * r[1], pos[2] + ahead * f[2] + right * r[2], time, sample);
      for (let i = 0; i < 3; i++) {
        out[i] += sample.normal[i];
        flow[i] += sample.velocity[i] / FEET.length;
      }
    }
    const size = length(out) || 1;
    const feels = this.fresh ? 1 : 1 - Math.exp(-step / E('WF', 0.01));
    for (let i = 0; i < 3; i++) {
      n[i] += (out[i] / size - n[i]) * feels;
      this.water[i] += (flow[i] - this.water[i]) * feels;
    }
    const long = length(n) || 1;
    for (let i = 0; i < 3; i++) n[i] /= long;
    this.face(rot);
    const rise = dot(this.water, n);
    // A board that stays on the water is thrown out along `n` by the way the surface bends and speeds up under it.
    const { lastN } = this;
    const thrown = this.fresh ? 0 : (rise - this.rise - dot(vel, n) + dot(vel, lastN)) / step;
    this.hollow += (clamp(thrown, -20, 25) - this.hollow) * (1 - Math.exp(-step / HOLLOW_FEEL));
    lastN.splice(0, 3, ...n);
    this.rise = rise;

    this.ahead += (this.look(water, time, pos, vel, LOOKS_AHEAD) - this.ahead) * feels;
    // Where the face is steeper higher up, the rider is low on the wave, and the other way round.
    const flat = Math.hypot(n[0], n[2]) || 1;
    const higher = E('UP', 1.2);
    water.sample(pos[0] - (higher * n[0]) / flat, pos[1] + (higher * flat) / Math.max(n[1], 0.3), pos[2] - (higher * n[2]) / flat, time, sample);
    this.low += (Math.acos(clamp(sample.normal[1], -1, 1)) - Math.acos(clamp(n[1], -1, 1)) - this.low) * (1 - Math.exp(-step / 0.1));

    const pushes = 1 - Math.exp(-step / PUSH_FEEL);
    for (let i = 0; i < 3; i++) {
      if (!this.fresh) this.push[i] += (clamp((vel[i] - lastVel[i]) / step, -60, 60) - this.push[i]) * pushes;
      lastVel[i] = vel[i];
    }
    this.fresh = false;
    this.bend(controls.crouch, airborne, falling, step, t);
  }

  /** How much the water rises over the line of the board where the turn will have taken it, rad. */
  private look(water: Water, time: number, pos: Vec3, vel: Vec3, ahead: number): number {
    const { f, r, sample } = this;
    const across = 0.5 * ahead * ahead * this.turn;
    const x = pos[0] + vel[0] * ahead + across * r[0];
    const y = pos[1] + vel[1] * ahead + across * r[1];
    const z = pos[2] + vel[2] * ahead + across * r[2];
    water.sample(x, y, z, time + ahead, sample);
    return -Math.asin(clamp(dot(sample.normal, f), -1, 1));
  }

  /** The deeper the bend, the harder and further the legs push when Space is let go. */
  private bend(crouch: boolean, airborne: boolean, falling: boolean, step: number, t: Tuning): void {
    let target = STANDING;
    let speed = 0.9;
    if (crouch && !(airborne && falling)) {
      this.pushing = false;
      target = STANDING - t.crouchDepth;
      speed = 1.4;
    } else {
      if (this.crouched && !crouch) {
        this.spring = clamp((STANDING - this.legTarget) / t.crouchDepth, 0, 1);
        this.pushing = this.spring > 0;
      }
      if (this.pushing) {
        target = STANDING + (LEG_MAX - STANDING) * this.spring ** 2;
        speed = t.popSpeed * (0.35 + 0.65 * this.spring);
        if (this.legTarget >= target || airborne) this.pushing = false;
      } else if (airborne) {
        // Up: the board comes up after the rider. Down: the legs reach for the water.
        target = falling ? 0.95 : 0.7;
        speed = 2;
      }
    }
    this.crouched = crouch;
    this.legTarget = approach(this.legTarget, target, speed * step);
  }

  /** Works out `f` and `r` along the water from where the nose points. */
  private face(rot: Mat3): void {
    const { n, f, r } = this;
    const into = rot[0] * n[0] + rot[1] * n[1] + rot[2] * n[2];
    for (let i = 0; i < 3; i++) f[i] = rot[i] - into * n[i];
    const size = length(f);
    // A nose straight out of the water: the deck shows the way instead.
    if (size < 0.05) {
      const deck = rot[3] * n[0] + rot[4] * n[1] + rot[5] * n[2];
      for (let i = 0; i < 3; i++) f[i] = (deck * n[i] - rot[i + 3]) * Math.sign(into);
    }
    const inverse = 1 / (length(f) || 1);
    for (let i = 0; i < 3; i++) f[i] *= inverse;
    r.splice(0, 3, ...cross(f, n));
  }

  stand(body: Body, t: Tuning, dt: number): void {
    const { rot, spin, rel, wetness, bodySpin } = body;
    this.face(rot);
    const { n, f, r, press, shove, twist } = this;
    const sense = 1 - Math.exp(-dt / REACTION);

    const hipsAhead = dot(rel, f);
    const across = dot(rel, r);
    const up = Math.max(0.15, dot(rel, n));
    const yaw = dot(spin, n);
    // As felt by someone who turns with the board.
    const acrossVel = dot(body.relVel, r) - yaw * -hipsAhead;
    const upVel = dot(body.relVel, n);
    this.aheadVel += (dot(body.relVel, f) - yaw * across - this.aheadVel) * sense;
    this.leanVel += ((acrossVel * up - upVel * across) / (up * up + across * across) - this.leanVel) * sense;
    const lean = this.lean = Math.atan2(across, up);
    const bank = Math.atan2(rot[3] * r[0] + rot[4] * r[1] + rot[5] * r[2], rot[3] * n[0] + rot[4] * n[1] + rot[5] * n[2]);
    const pitch = Math.asin(clamp(dot([rot[0], rot[1], rot[2]], n), -1, 1));

    const through: Vec3 = [body.vel[0] - this.water[0], body.vel[1] - this.water[1], body.vel[2] - this.water[2]];
    const throughAhead = dot(through, f);
    const throughRight = dot(through, r);
    const speed = Math.hypot(throughAhead, throughRight);
    const slip = speed > 1 ? Math.atan2(throughRight, throughAhead) : 0;

    // --- The turn asked for, as a push to the side.
    const driving = Math.max(0, -this.trim) * Math.abs(this.edge);
    /** What presses the rider onto the water: gravity, less a steep face, more in a hollow and less over a hump. */
    const pressing = clamp(GRAVITY * n[1] + this.hollow, 0.3 * GRAVITY, 3 * GRAVITY) * wetness + GRAVITY * (1 - wetness);
    const hold = smoothstep(E('H0', 2), E('H1', 7), speed) * Math.min(1, pressing / (0.8 * GRAVITY));
    const keyed = this.edge * (t.surfLean + t.surfDrive * driving) * DEG * hold;
    const asked = keyed + Math.atan(this.trimLine(body.vel, speed) / GRAVITY);
    const quick = E('LQ', 9);
    const swing = asked * this.swing < 0 || Math.abs(asked) < Math.abs(this.swing) ? E('LO', 4) : E('LR', 1.8);
    this.swingVel = clamp(this.swingVel + (quick * quick * (asked - this.swing) - 2 * quick * this.swingVel) * dt, -swing, swing);
    this.swing += this.swingVel * dt;
    this.turn = GRAVITY * Math.tan(this.swing) * (pressing / GRAVITY) ** E('PX', 0.5);

    const aim = clamp(Math.atan2(this.turn + GRAVITY * r[1], pressing), -MOST_LEAN, MOST_LEAN) * (0.5 + 0.5 * wetness);
    this.leanGoalVel += (clamp((aim - this.leanGoal) / dt, -4, 4) - this.leanGoalVel) * (1 - Math.exp(-dt / E('GV', 0.03)));
    this.leanGoal = aim;
    const leanError = lean - aim;
    const leanVelError = this.leanVel - this.leanGoalVel;

    // --- Side to side: bank the board to stay under the lean.
    this.bankHabit = clamp(this.bankHabit + E('HG', 0) * leanError * wetness * dt, -E('HL', 0.7), E('HL', 0.7));
    const touch = Math.min(1, (11 / Math.max(speed, 1)) ** 2);
    const steer = clamp(touch * (t.balanceStrength * leanError + 1.4 * t.leanDamping * leanVelError), -0.6, 0.6);
    const tilt = (t.surfTilt + t.surfDrive * driving) * DEG;
    const most = MOST_BANK + E('MD', 18) * DEG * driving;
    const wantedBank = clamp(clamp(lean + this.bankHabit * wetness, -tilt, tilt) + steer * wetness, -most, most) * (0.4 + 0.6 * wetness);
    this.wantedBank = wantedBank;
    const rollTorque = 1600 * (wantedBank - bank);

    // --- Front to back.
    const working = Math.min(1.5, Math.abs(this.turn) / GRAVITY);
    const quickBack = E('QB', 0) * smoothstep(E('Q0', 8), E('Q1', 12), speed);
    const weight = this.trim * (this.trim > 0 ? E('WW', 0.12) : E('WB', 0.5) + (E('WS', 0.05) - E('WB', 0.5)) * Math.abs(this.edge));
    /** The feet only go right to the tail to stall. */
    const tail = E('PM', -0.36) - E('PS', 0.3) * Math.max(0, -this.trim) * (1 - Math.abs(this.edge));
    const back = -E('HB', 0.08) - 0.06 * working - quickBack + E('WF2', 1) * weight;
    const hang = -E('DH', 0) * clamp(this.further - 0.05, 0, 0.4) * smoothstep(3, 7, speed);
    const hangVel = clamp(8 * (hang - this.hang), -E('HR', 0.6), 0.3);
    this.hang += hangVel * dt;
    const off = hipsAhead - back - this.reach - this.hang;
    const digging = E('DG', 1) * clamp(this.ahead - E('DM', 0.05), 0, 0.5) * smoothstep(3, 7, speed);
    const wantedPress = clamp(0.02 - E('QP', 1) * quickBack + E('HW', 1) * this.hang + weight - E('WT', 0.1) * working - 0.5 * digging - E('PG', 4) * Math.max(0, E('PF', 8) * DEG * clamp((8 / Math.max(speed, 1)) ** E('PV', 1), 0.4, 1.3) - pitch), tail, 0.22);
    this.dbgBack = back; this.dbgPress = wantedPress;
    const noseRoom = clamp(E('NR', 0.4) * (1 - 0.6 * smoothstep(5, 9, speed)) + 7 * Math.min(0, pitch - E('NP', 2) * DEG) - E('NA', 0) * clamp(this.further, 0, 0.4), E('NM', -0.2), 0.4);
    const movingTo = E('TV', 1) * (this.reachVel + hangVel);
    const pressAhead = clamp(wantedPress + 3 * off + 0.32 * (this.aheadVel - movingTo), tail - 0.08, noseRoom);
    const reach = clamp(this.reach + clamp(-E('IF', 1.5) * (pressAhead - wantedPress), -E('RR', 0.5), E('RR', 0.5)) * wetness * dt, -E('RL', 0.3), 0.25);
    this.reachVel += ((reach - this.reach) / dt - this.reachVel) * sense;
    this.reach = reach;
    const force = clamp(body.legForce, 200, 3500);
    const pressAcross = clamp(rollTorque / force, -0.19, 0.19);
    press[0] = approach(press[0], pressAhead, 9 * dt);
    press[1] = approach(press[1], pressAcross, 9 * dt);

    // --- Ankles, hips and arms.
    const air = 1 - wetness;
    const roll = clamp((rollTorque - force * press[1]) * air, -45, 45);
    const tip = clamp(60 * air * (4 * DEG - pitch), -45, 45);
    // The board should turn with the path it is on. Right is negative about n.
    const under = clamp(lean + E('YK', 1.5) * leanError + E('YD', 0.4) * leanVelError, -1.2, 1.2);
    const coming = speed > 2 ? clamp(-(pressing * Math.tan(under) - GRAVITY * r[1]) / speed, -3, 3) : 0;
    const effort = HIPS;
    const wound = dot(bodySpin, n);
    const turnTo = clamp(effort * (-E('YS', 1) * slip - E('YG', 1) * (yaw - coming)), -effort, effort);
    const room = clamp(1 + (wound * Math.sign(turnTo)) / (1.3 * t.bodySwing + 1e-6), 0, 1);
    const yawTwist = turnTo * room + 2 * wound * wetness;
    for (let i = 0; i < 3; i++) twist[i] = roll * f[i] + tip * r[i] + yawTwist * n[i];

    const reachUp = length(rel);
    const rollSpin = dot(bodySpin, f);
    const pitchSpin = dot(bodySpin, r);
    let shoveRight = clamp(-t.riderMass * reachUp * (60 * leanError + 14 * leanVelError), -260, 260);
    let shoveAhead = clamp(-900 * off - 160 * this.aheadVel, -220, 220);
    shoveRight = shoveRight * clamp(1 + (rollSpin * Math.sign(shoveRight)) / t.bodySwing, 0, 1) + (rollSpin * 2.5) / reachUp;
    shoveAhead = shoveAhead * clamp(1 - (pitchSpin * Math.sign(shoveAhead)) / t.bodySwing, 0, 1) - (pitchSpin * 2.5) / reachUp;
    for (let i = 0; i < 3; i++) shove[i] = shoveAhead * f[i] + shoveRight * r[i];

    // --- Legs brace for the weight they are about to carry.
    // Knees go soft when the body rises by itself, and firm when it drops, to catch it.
    const rising = dot(body.hipVel, n) - this.rise;
    const give = this.pushing ? 1 : clamp(1 - 0.9 * rising, 0, 1.6);
    const catching = 1 + E('CA', 2) * clamp((lean - aim) * Math.sign(lean), 0, 0.5);
    this.effort = (0.9 * catching * give * wetness * Math.hypot(pressing, this.turn + GRAVITY * r[1])) / GRAVITY;
    const soft = this.pushing || this.crouched ? 0 : E('SO', 0.6);
    this.legLength = this.legTarget + soft * clamp(body.legLength - this.legTarget, -0.25, 0.15);
  }

  /** With no edge held the rider levels out along the wave, wherever they are on it. */
  private trimLine(vel: Vec3, speed: number): number {
    const { r } = this;
    const steep = r[1];
    const slope = Math.acos(clamp(this.n[1], -1, 1));
    const wish = E('CR', 0.8) * (1 + E('WC', 0.6) * Math.max(0, this.trim)) * clamp(E('WE', 0) * Math.max(0, this.trim) + this.low / 0.25, -1, 1) * (E('CF', 0.1) + (1 - E('CF', 0.1)) * smoothstep(E('C0', 0.1), E('C1', 0.4), slope));
    const climb = vel[1] - wish;
    const level = (-E('TG', 3) * climb * steep) / (steep * steep + 0.05);
    const most = E('TM', 0.6) * GRAVITY * smoothstep(2, 5, speed);
    return clamp(level, -most, most) * smoothstep(0.1, 0.6, this.letGo);
  }
}

const E = (k: string, d: number) => Number(globalThis.process?.env[k] ?? d);
const HIPS = Number(globalThis.process?.env.HI ?? 90);
const MOST_LEAN = 62 * DEG;
const MOST_BANK = E('MB', 55) * DEG;
