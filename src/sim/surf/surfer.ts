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
const HOLLOW_FEEL = 0.05;
const WATER_FEEL = 0.01;

/** Where the feet feel the water, m ahead and to the right of the middle of the board. */
const FEET: [number, number][] = [[0.5, 0], [0, 0], [-0.5, 0], [0, 0.2], [0, -0.2]];
/** How far ahead the rider looks, s, and how far up the face, m. */
const LOOKS_AHEAD = 0.18;
const LOOKS_UP = 1.2;

/** How quickly the rider swings into the lean of a turn, 1/s, and how fast they do it going in and coming out, rad/s. A board can only roll so fast. */
const SWING_QUICK = 9;
const SWING_IN = 1.8;
const SWING_OUT = 4;
/** The same for a hard turn: quicker in, and slower out. A rider thrown this far over who stands up at once loses the board from under them. */
const SWING_IN_HARD = 2.4;
const SWING_OUT_HARD = 1.5;
const SWING_OUT_QUICK_HARD = 3;
/** How fast the lean the rider aims for can move while they keep up with it, rad/s, and in a hard turn. */
const AIM_MOVES = 4;
const AIM_MOVES_HARD = 6;
/** The lean under which a hard turn is over, rad. */
const TURN_OVER = 0.3;
/** The furthest the rider leans from the way out of the water, and the board banks, with more for a hard turn, rad. */
const MOST_LEAN = 68 * DEG;
const MOST_BANK = 55 * DEG;
const MOST_BANK_HARD = 70 * DEG;
/** How far the board tilts with the rider in a hard turn, rad. */
const TILT_HARD = 66 * DEG;
/** How much steeper than the rider the board goes to catch a fall, rad. In a hard turn a board much steeper only digs itself in. */
const BANK_CATCHES = 0.6;
const BANK_CATCHES_HARD = 0.15;
/** How far to a side of the middle the feet can press, m, and how hard the ankles twist the board off the water, and on it in a hard turn, N m. */
const RAIL_ROOM = 0.19;
const RAIL_ROOM_HARD = 0.22;
const ANKLES = 45;
const ANKLES_HARD = 105;

/** How far back the hips are, m, and how much further in a turn of one g. */
const HIPS_BACK = 0.08;
const HIPS_BACK_TURNING = 0.06;
/** How far W, S and S with an edge move the weight, m. */
const TRIM_FORWARD = 0.12;
const TRIM_STALL = 0.5;
const TRIM_DRIVE = 0.15;
/** The furthest back the feet press, m, and how much further to stall. */
const TAIL = -0.45;
const TAIL_STALL = 0.3;
/** The nose a rider keeps above the water, rad, and how much weight goes back when it is lower, m per rad. */
const NOSE_UP = 8 * DEG;
const NOSE_SAVES = 4;

/** How hard the hips turn the board, N m. */
const HIPS = 90;
const HIPS_HARD = 200;
/** How much of a stretch or a squeeze the knees take without pushing back harder, and the same crouched in a turn. */
const SOFT_KNEES = 0.6;
const SOFT_KNEES_LOW = 0.8;
/** The push between the feet and the water, in g, from which the legs have something to give back, and where it is all they can hold. */
const LOADS_FROM = 1.05;
const LOADS_FULLY = 1.6;
/** Climbing this fast loads them too, m/s. */
const CLIMB_FROM = 1.5;
const CLIMB_FULLY = 3;

/** With no edge held: how hard the rider steers for the line, how far ahead they see where the turn takes them, s, the most they turn for it, in g, how fast they climb or drop to find a good one, m/s, and how much faster with W. */
const TRIM_STEER = 3.5;
const TRIM_AHEAD = 0.3;
const TRIM_MOST = 0.6;
const TRIM_CLIMB = 0.8;
const TRIM_CLIMB_W = 0.6;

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
  /** How much steeper the face is a little higher up, rad. */
  private low = 0;
  private readonly lastN: Vec3 = [0, 1, 0];
  /** How hard the shape of the water presses the rider onto the board on top of gravity, m/s2. */
  private hollow = 0;
  private readonly sample = emptySample();
  private fresh = true;

  // --- What the rider is in the middle of.
  private edge = 0;
  private trim = 0;
  /** How far the rider has sunk into a crouch for a driven turn, 0 to 1. */
  private crouch = 0;
  /** How hard a turn the rider is in, 0 for a flowing one and 1 for the tightest. */
  private hard = 0;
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
  /** How much further back the hips have to be than planned, m, as the rider finds out, and how fast that changes. */
  private reach = 0;
  private reachVel = 0;
  /** What a push started from, 0 for upright and 1 for the deepest bend. */
  private spring = 0;
  private crouched = false;

  /** Begins to ride with legs this long, m. */
  start(legs: number): void {
    this.n.splice(0, 3, 0, 1, 0);
    for (const v of [this.shove, this.twist, this.water]) v.fill(0);
    this.press.fill(0);
    this.effort = 1;
    this.legTarget = this.legLength = legs;
    this.pushing = this.crouched = false;
    this.low = this.lean = this.rise = this.ahead = this.edge = this.trim = this.turn = this.swing = this.swingVel = 0;
    this.leanGoal = this.leanGoalVel = this.leanVel = this.aheadVel = this.reach = this.reachVel = this.spring = this.hollow = 0;
    this.letGo = this.crouch = this.hard = 0;
    this.fresh = true;
  }

  /** Once a step: feels the water under the board and moves the legs. `edge` and `trim` are already eased. */
  feel(water: Water, time: number, step: number, pos: Vec3, vel: Vec3, rot: Mat3, airborne: boolean, falling: boolean, controls: Controls, edge: number, trim: number, t: Tuning): void {
    const { n, f, r, sample, lastN } = this;
    this.edge = edge;
    this.trim = trim;
    this.crouch = approach(this.crouch, controls.crouch ? 1 : 0, 8 * step);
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
    const feels = this.fresh ? 1 : 1 - Math.exp(-step / WATER_FEEL);
    for (let i = 0; i < 3; i++) {
      n[i] += (out[i] / size - n[i]) * feels;
      this.water[i] += (flow[i] - this.water[i]) * feels;
    }
    const long = length(n) || 1;
    for (let i = 0; i < 3; i++) n[i] /= long;
    this.face(rot);
    const rise = dot(this.water, n);
    // A board that stays on the water is thrown out along `n` by the way the surface bends and speeds up under it.
    const thrown = this.fresh ? 0 : (rise - this.rise - dot(vel, n) + dot(vel, lastN)) / step;
    this.hollow += (clamp(thrown, -20, 25) - this.hollow) * (1 - Math.exp(-step / HOLLOW_FEEL));
    lastN.splice(0, 3, ...n);
    this.rise = rise;

    this.ahead += (this.look(water, time, pos, vel) - this.ahead) * feels;
    // Where the face is steeper higher up, the rider is low on the wave, and the other way round.
    const flat = Math.hypot(n[0], n[2]) || 1;
    water.sample(pos[0] - (LOOKS_UP * n[0]) / flat, pos[1] + (LOOKS_UP * flat) / Math.max(n[1], 0.3), pos[2] - (LOOKS_UP * n[2]) / flat, time, sample);
    this.low += (Math.acos(clamp(sample.normal[1], -1, 1)) - Math.acos(clamp(n[1], -1, 1)) - this.low) * (1 - Math.exp(-step / 0.1));

    this.fresh = false;
    this.bend(controls.crouch, airborne, falling, step, vel[1], t);
  }

  /** How much the water rises over the line of the board where the turn will have taken it, rad. */
  private look(water: Water, time: number, pos: Vec3, vel: Vec3): number {
    const { f, r, sample } = this;
    const ahead = LOOKS_AHEAD;
    const across = 0.5 * ahead * ahead * this.turn;
    const x = pos[0] + vel[0] * ahead + across * r[0];
    const y = pos[1] + vel[1] * ahead + across * r[1];
    const z = pos[2] + vel[2] * ahead + across * r[2];
    water.sample(x, y, z, time + ahead, sample);
    return -Math.asin(clamp(dot(sample.normal, f), -1, 1));
  }

  /** The deeper the bend, the harder and further the legs push when Space is let go. */
  private bend(crouch: boolean, airborne: boolean, falling: boolean, step: number, climb: number, t: Tuning): void {
    let target = STANDING;
    let speed = 0.9;
    if (crouch && !(airborne && falling)) {
      this.pushing = false;
      // In a turn the push is already heavy, so the rider sinks less and slower.
      target = STANDING - t.crouchDepth * (1 - 0.7 * Math.abs(this.edge));
      speed = 1.4 - Math.abs(this.edge);
    } else {
      if (this.crouched && !crouch) {
        // Legs give back what the turn or the hollow of the wave has pressed into them. On the flat that is next to nothing.
        const pressed = Math.hypot(GRAVITY * this.n[1] + this.hollow, this.turn) / GRAVITY;
        const loaded = Math.max(smoothstep(LOADS_FROM, LOADS_FULLY, pressed), smoothstep(CLIMB_FROM, CLIMB_FULLY, climb));
        this.spring = loaded * clamp((STANDING - this.legTarget) / (0.25 * t.crouchDepth), 0, 1);
        this.pushing = this.spring > 0;
      }
      if (this.pushing) {
        target = STANDING + (LEG_MAX - STANDING) * this.spring;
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
    // Weight on the tail or a crouch makes it a hard turn, and it stays one until the lean is gone, not just until the key comes up.
    this.hard = Math.max(driving, this.crouch * Math.abs(this.edge), Math.min(this.hard, smoothstep(0, TURN_OVER, Math.abs(this.lean))));
    const hard = this.hard;
    const full = t.surfLean + Math.max(driving * (t.surfLeanTail - t.surfLean), this.crouch * (t.surfLeanLow - t.surfLean));
    /** What presses the rider onto the water: gravity, less a steep face, more in a hollow and less over a hump. */
    const pressing = clamp(GRAVITY * n[1] + this.hollow, 0.3 * GRAVITY, 3 * GRAVITY) * wetness + GRAVITY * (1 - wetness);
    const hold = smoothstep(2, 7, speed) * Math.min(1, pressing / (0.8 * GRAVITY));
    const asked = this.edge * full * DEG * hold + Math.atan(this.trimLine(body.vel, speed) / GRAVITY);
    const outward = asked * this.swing < 0 || Math.abs(asked) < Math.abs(this.swing);
    const swing = outward ? mix(SWING_OUT, SWING_OUT_HARD, hard) : mix(SWING_IN, SWING_IN_HARD, hard);
    const quick = outward ? mix(SWING_QUICK, SWING_OUT_QUICK_HARD, hard) : SWING_QUICK;
    this.swingVel = clamp(this.swingVel + quick * (quick * (asked - this.swing) - 2 * this.swingVel) * dt, -swing, swing);
    this.swing += this.swingVel * dt;
    // Over a hump there is little to push against, and a hard turn waits for the weight to come back.
    this.turn = GRAVITY * Math.tan(this.swing) * (pressing / GRAVITY) ** (0.5 + (pressing < GRAVITY ? hard : 0));

    const aim = clamp(Math.atan2(this.turn + GRAVITY * r[1], pressing), -MOST_LEAN, MOST_LEAN) * (0.5 + 0.5 * wetness);
    const moves = mix(AIM_MOVES, AIM_MOVES_HARD, hard);
    this.leanGoalVel += (clamp((aim - this.leanGoal) / dt, -moves, moves) - this.leanGoalVel) * (1 - Math.exp(-dt / 0.03));
    this.leanGoal = aim;
    const leanError = lean - aim;
    const leanVelError = this.leanVel - this.leanGoalVel;

    // --- Side to side: bank the board to stay under the lean.
    const touch = Math.min(1, (11 / Math.max(speed, 1)) ** 2);
    const steer = (Math.sign(lean) || 1) * clamp(touch * (t.balanceStrength * leanError + 1.4 * t.leanDamping * leanVelError) * (Math.sign(lean) || 1), -BANK_CATCHES, mix(BANK_CATCHES, BANK_CATCHES_HARD, hard));
    const tilt = mix(t.surfTilt * DEG, TILT_HARD, hard);
    const most = mix(MOST_BANK, MOST_BANK_HARD, hard);
    const wantedBank = clamp(clamp(lean, -tilt, tilt) + steer * wetness, -most, most) * (0.4 + 0.6 * wetness);
    const rollTorque = 1600 * (wantedBank - bank);

    // --- Front to back.
    const working = Math.min(1.5, Math.abs(this.turn) / GRAVITY);
    const alone = 1 - Math.abs(this.edge);
    // A curved board on its rail can come round faster than the lean holds. Weight further forward straightens it.
    const needs = speed > 2 ? -(pressing * Math.tan(clamp(lean, -1.2, 1.2)) - GRAVITY * r[1]) / speed : 0;
    const spare = speed > 4 && this.turn * yaw < 0 ? clamp(Math.abs(yaw) - Math.abs(needs) - 0.2, 0, 2) : 0;
    const weight = this.trim * (this.trim > 0 ? TRIM_FORWARD : mix(TRIM_DRIVE, TRIM_STALL, alone)) + 0.15 * spare * hard;
    // The feet only go right to the tail to stall.
    const tail = TAIL - TAIL_STALL * Math.max(0, -this.trim) * alone;
    const off = hipsAhead + HIPS_BACK + HIPS_BACK_TURNING * working - weight - this.reach;
    const digging = clamp(this.ahead - 0.05, 0, 0.5) * smoothstep(3, 7, speed);
    const wantedPress = clamp(0.02 + weight - 0.1 * working - 0.5 * digging - NOSE_SAVES * Math.max(0, NOSE_UP - pitch), tail, 0.22);
    // The feet press ahead of the hips to bring them back, but never so far that the nose goes under.
    const noseRoom = clamp(0.4 * (1 - 0.6 * smoothstep(5, 9, speed)) + 7 * Math.min(0, pitch - 2 * DEG), -0.2, 0.4);
    const force = clamp(body.legForce, 200, 3500);
    // Bent legs pushing hard tip the hips over the feet far quicker, so the feet move less.
    const calm = Math.sqrt(clamp((t.riderMass * GRAVITY * body.legLength) / (force * STANDING), 0.2, 1));
    const pressAhead = clamp(wantedPress + calm * (3 * off + 0.32 * (this.aheadVel - this.reachVel)), tail - 0.08, noseRoom);
    const reach = clamp(this.reach + clamp(-2 * (pressAhead - wantedPress), -0.5, 0.5) * wetness * dt, -0.3, 0.25);
    this.reachVel += ((reach - this.reach) / dt - this.reachVel) * sense;
    this.reach = reach;
    const rail = mix(RAIL_ROOM, RAIL_ROOM_HARD, hard);
    const pressAcross = clamp(rollTorque / force, -rail, rail);
    press[0] = approach(press[0], pressAhead, 9 * dt);
    press[1] = approach(press[1], pressAcross, 9 * dt);

    // --- Ankles, hips and arms.
    const air = 1 - wetness;
    const ankles = ANKLES * air + ANKLES_HARD * wetness * hard;
    const roll = clamp(rollTorque - force * press[1], -ankles, ankles);
    const tip = clamp(60 * air * (4 * DEG - pitch), -45, 45);
    // The board should turn with the path it is on. Right is negative about n.
    const under = clamp(lean + 1.5 * leanError + 0.4 * leanVelError, -1.2, 1.2);
    // The hips lean inside the turn of the board and go round a smaller circle, so in a tight one the board has to come round faster to hold them.
    const inside = 1 + 3 * hard * Math.min(1, Math.abs(across * yaw) / Math.max(speed, 1));
    let coming = speed > 2 ? clamp((-inside * (pressing * Math.tan(under) - GRAVITY * r[1])) / speed, -3 - hard, 3 + hard) : 0;
    // Hardly ever against the lean: a tail this loaded breaks loose.
    if (coming * lean > 0) coming *= 1 - 0.7 * hard;
    const wound = dot(bodySpin, n);
    const turnTo = mix(HIPS, HIPS_HARD, hard) * clamp(coming - yaw - slip, -1, 1);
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
    const catching = 1 + 2 * (1 - hard) * clamp((lean - aim) * Math.sign(lean), 0, 0.5);
    this.effort = (0.9 * catching * give * wetness * Math.hypot(pressing, this.turn + GRAVITY * r[1])) / GRAVITY;
    const soft = this.pushing ? 0 : this.crouched ? SOFT_KNEES_LOW * Math.abs(this.edge) : SOFT_KNEES;
    this.legLength = this.legTarget + soft * clamp(body.legLength - this.legTarget, -0.25, 0.15);
  }

  /** The turn for the line, m/s2 to the right. With no edge held the rider runs level along the wave, a little below where it is steepest. */
  private trimLine(vel: Vec3, speed: number): number {
    const steep = this.r[1];
    const slope = Math.acos(clamp(this.n[1], -1, 1));
    // On the flat there is no climbing by turning, only running into the wave.
    const climbs = 0.1 + 0.9 * smoothstep(0.1, 0.4, slope);
    const wish = TRIM_CLIMB * (1 + TRIM_CLIMB_W * Math.max(0, this.trim)) * clamp(this.low / 0.25, -1, 1) * climbs;
    // How fast they climb with the water. The board bobbing on it as the legs pump says nothing about the line.
    const climb = vel[1] - this.n[1] * (dot(vel, this.n) - this.rise);
    const level = (-TRIM_STEER * (climb + TRIM_AHEAD * this.turn * steep - wish) * steep) / (steep * steep + 0.05);
    const most = TRIM_MOST * GRAVITY * smoothstep(2, 5, speed);
    return clamp(level, -most, most) * smoothstep(0.1, 0.6, this.letGo);
  }
}

function mix(from: number, to: number, share: number): number {
  return from + (to - from) * share;
}
