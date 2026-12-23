import type { BoardShape } from '../boardShape.ts';
import type { Controls } from '../controls.ts';
import { approach, clamp, cross, DEG, length, smoothstep, type Mat3, type Quat, type Vec3 } from '../math.ts';
import { emptySample, type Water } from '../water.ts';
import type { SurfWave } from './wave.ts';

const GRAVITY = 9.81;
const WATER_DENSITY = 1025;

/** How far in front of the crest a rider waits for the wave, m. */
const WAIT_AHEAD = 22.5;
/** How far ahead of the break they wait, in wave heights, counted from when the wave picks them up. Nearer it is too steep to
 * get to the feet, further out too flat to be picked up. And how fast they come away from the wave on the way there, m/s. */
const BREAK_AHEAD = 6;
const MOVING = 1.4;
/** Where the weight of a lying rider is, m from the middle of the board and above the deck. */
const LIE_AT = -0.12;
const LIE_ABOVE = 0.11;
/** How far they can slide it forward and back by arching their back, and to a side, m, and how quickly, 1/s. */
const SLIDE_AHEAD = 0.1;
const SLIDE_BACK = 0.22;
const ROLL_OUT = 0.1;
const SLIDE_RATE = 5;
/** The nose they try to hold above the slope of the water, rad, and how much higher with S. */
const NOSE_UP = 3 * DEG;
const NOSE_UP_S = 9 * DEG;

/** Lumps of a lying body: along the board from the weight, above the deck and out to the side, m, then size, m3, and drag area, m2. */
const LYING: { at: Vec3; volume: number; drag: number }[] = [
  { at: [0.72, 0.24, 0], volume: 0.005, drag: 0.012 },
  { at: [0.38, 0.13, 0.11], volume: 0.013, drag: 0.016 },
  { at: [0.38, 0.13, -0.11], volume: 0.013, drag: 0.016 },
  { at: [0, 0.1, 0], volume: 0.015, drag: 0.012 },
  { at: [-0.38, 0.08, 0.1], volume: 0.008, drag: 0.009 },
  { at: [-0.38, 0.08, -0.1], volume: 0.008, drag: 0.009 },
  { at: [-0.85, 0.05, 0.1], volume: 0.004, drag: 0.006 },
  { at: [-0.85, 0.05, -0.1], volume: 0.004, drag: 0.006 },
];
const LUMP_RADIUS = 0.11;
/** A board that skims pushes the water aside in front of the body. From the first speed it starts to, and from the second only this share still drags, m/s. */
const SKIM_FROM = 2.2;
const SKIM = 4.2;
const SKIM_DRAG = 0.2;
/** How hard a lying body is to roll, to turn and to tip up, kg m2. */
const LYING_INERTIA: Vec3 = [1.6, 13, 13];

/**
 * Two arms at a sprint push this hard at a standstill, N, and not at all once the board keeps up with the hands, m/s.
 * At 1.8 m/s that leaves about 110 N, or 200 W, which a fit surfer manages for some seconds.
 */
const PADDLE = 200;
const HANDS = 4;
/** Strokes a second, both arms counted, and how much the push comes and goes with them. */
const STROKES = 1.1;
const PULSE = 0.25;
/** How fast the arms get going and stop, 1/s. */
const PADDLE_RAMP = 4;
/** One hand sweeping or dragging turns the board this hard, N m, from this far out, m. */
const SWEEP = 34;
const SWEEP_ARM = 0.4;

/** How long it takes to get to the feet, s, and how bent the legs still are then, m. */
export const STAND_TIME = 0.5;
const CROUCHED = 0.55;
/** The share of that time in which they push off. */
const PUSH_OFF = 0.33;
/** The nose this far under, m, and pointing this far down into the water, rad, for this long, s, throws the rider off. */
const NOSE_UNDER = 0.28;
const NOSE_DOWN = 14 * DEG;
const NOSE_FOR = 0.12;

/**
 * A rider slower than the wave slides up its face as far as that speed takes them. If they stop below this share of its
 * height they run down again by themselves, and the wave has them. They also have to be quick enough to stand on the
 * board, as a share of the wave's speed.
 */
const TAKEN_BELOW = 0.77;
const TAKEN_SPEED = 0.68;
const here = emptySample();

/** Whether the wave has picked up a lying rider, so that it is time to stand. */
export function taken(wave: SurfWave, time: number, [x, y, z]: Vec3, [speed]: Vec3): boolean {
  if (speed < TAKEN_SPEED * wave.speed || x < wave.crestX(time)) return false;
  wave.sample(x, y, z, time, here);
  const climb = Math.max(0, wave.speed - speed) ** 2 / (2 * GRAVITY);
  return y + here.depth + climb < TAKEN_BELOW * wave.height;
}

/** The parts of the world a lying rider pushes on. The board, its spin and the rider are the unknowns of `a` x = `b`, three numbers each. */
export interface Footing {
  readonly a: Float64Array;
  readonly b: Float64Array;
  readonly rot: Mat3;
  readonly board: BoardShape;
  readonly water: Water;
  readonly boardPos: Vec3;
  readonly boardVel: Vec3;
  readonly boardSpin: Vec3;
  readonly riderPos: Vec3;
  readonly riderVel: Vec3;
  /** Resistance against a point of the board moving along n: k newtons for each m/s off `flow`. */
  resist(n0: number, n1: number, n2: number, arm: Vec3, k: number, flow: number): void;
}

const N = 9;
/** Mass the joint counts as, kg. Far above the rider's, so it doesn't give. */
const FIRM = 1e5;

/**
 * A rider lying on the board, and then getting up. They are a mass held to the board by a joint that is part of the same
 * solve, so whatever lifts or stops the board does it to both. What they can do is move their weight a little and push
 * water with their hands. Only the wave can get them up to its speed.
 */
export class Paddler {
  /** 0 lying, 1 on the feet. */
  rise = 0;
  /** How hard they paddle, 0 to 1, and where the arms are, in turns. */
  effort = 0;
  stroke = 0;
  /** Which keys still count for lying down. They start to count for standing once let go. */
  private spaceUsed = false;
  private wUsed = false;
  private standing = false;
  private turn = 0;
  private back = 0;
  private ahead = 0;
  private out = 0;
  private noseUnder = 0;
  private readonly sample = emptySample();
  /** Where the weight should be, from the board, in the world's directions. */
  private readonly goal: Vec3 = [0, 0, 0];

  get up(): boolean {
    return this.rise >= 1;
  }

  /** Reads the keys once a step. Returns what is left for a standing rider. */
  read(controls: Controls, dt: number): Controls {
    if (!this.up) {
      this.wUsed = controls.trim > 0;
      if (controls.crouch) this.standing = this.spaceUsed = true;
      const wants = this.standing ? 0 : Math.max(0, controls.trim);
      this.effort = approach(this.effort, wants, PADDLE_RAMP * dt);
      this.stroke += this.effort * STROKES * dt;
      this.turn = approach(this.turn, clamp(controls.edge, -1, 1), PADDLE_RAMP * dt);
      this.back = approach(this.back, Math.max(0, -controls.trim), PADDLE_RAMP * dt);
      if (this.standing) this.rise = Math.min(1, this.rise + dt / STAND_TIME);
      return controls;
    }
    this.spaceUsed &&= controls.crouch;
    this.wUsed &&= controls.trim > 0;
    return this.spaceUsed || this.wUsed ? { ...controls, crouch: controls.crouch && !this.spaceUsed, trim: this.wUsed ? 0 : controls.trim } : controls;
  }

  /** What throws a rider off before they stand: a nose that digs in, or a board that rolls over. */
  thrown({ rot, board, boardPos: p, water }: Footing, time: number, h: number): 'nose dive' | 'flipped' | null {
    const { sample } = this;
    const tip = board.hull[board.hull.length - 2].position;
    water.sample(p[0] + rot[0] * tip[0] + rot[3] * tip[1], p[1] + rot[1] * tip[0] + rot[4] * tip[1], p[2] + rot[2] * tip[0] + rot[5] * tip[1], time, sample);
    const n = sample.normal;
    const down = -Math.asin(clamp(rot[0] * n[0] + rot[1] * n[1] + rot[2] * n[2], -1, 1));
    this.noseUnder = sample.depth > NOSE_UNDER && down > NOSE_DOWN ? this.noseUnder + h : 0;
    if (this.noseUnder > NOSE_FOR) return 'nose dive';
    return rot[4] < 0.1 ? 'flipped' : null;
  }

  /** Everything the rider does to the board in one substep of `h` seconds. */
  push(w: Footing, stance: number, time: number, h: number): void {
    const { a, b, rot, board, boardPos: p, boardVel: v, boardSpin: spin } = w;
    const { sample, goal } = this;
    const lying = 1 - smoothstep(0, 0.6, this.rise);
    const world = (at: Vec3): Vec3 => [0, 1, 2].map((i) => rot[i] * at[0] + rot[i + 3] * at[1] + rot[i + 6] * at[2]) as Vec3;
    const force = (f: Vec3, arm: Vec3) => {
      const twist = cross(arm, f);
      for (let i = 0; i < 3; i++) {
        b[i] += f[i] * h;
        b[i + 3] += twist[i] * h;
      }
    };

    // The lying body turns with the board.
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        let s = 0;
        for (let k = 0; k < 3; k++) s += rot[k * 3 + i] * LYING_INERTIA[k] * rot[k * 3 + j];
        a[(i + 3) * N + j + 3] += lying * s;
        b[i + 3] += lying * s * spin[j];
      }
    }

    // What the rider feels of the water under them.
    w.water.sample(p[0], p[1], p[2], time, sample);
    const n: Vec3 = [...sample.normal];
    const flow: Vec3 = [...sample.velocity];
    const flat = Math.hypot(rot[0], rot[2]) || 1;
    const [f0, f2] = [rot[0] / flat, rot[2] / flat];
    const wet = smoothstep(-0.25, -0.1, sample.depth);
    const through = (v[0] - flow[0]) * f0 + (v[2] - flow[2]) * f2;

    // It floats and drags.
    const shelter = 1 - (1 - SKIM_DRAG) * smoothstep(SKIM_FROM, SKIM, through);
    for (const lump of LYING) {
      const arm = world([lump.at[0] + LIE_AT, lump.at[1] + board.deckHeight, lump.at[2]]);
      w.water.sample(p[0] + arm[0], p[1] + arm[1], p[2] + arm[2], time, sample);
      const under = lying * clamp((sample.depth + LUMP_RADIUS) / (2 * LUMP_RADIUS), 0, 1);
      if (under <= 0) continue;
      const lift = WATER_DENSITY * GRAVITY * lump.volume * under;
      force(sample.normal.map((n) => n * lift) as Vec3, arm);
      const u = cross(spin, arm).map((n, i) => n + v[i] - sample.velocity[i]) as Vec3;
      const k = 0.5 * WATER_DENSITY * lump.drag * shelter * under * (length(u) + 0.3);
      for (let i = 0; i < 3; i++) w.resist(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0, arm, k, sample.velocity[i]);
    }

    // Hands. They pull along the water, from both sides in turn.
    const paddling = lying * wet * PADDLE * this.effort * (1 + PULSE * Math.sin(4 * Math.PI * this.stroke)) * clamp(1 - through / HANDS, 0, 1);
    const slope = -(f0 * n[0] + f2 * n[2]) / n[1];
    const size = Math.hypot(1, slope);
    force([(f0 * paddling) / size, (slope * paddling) / size, (f2 * paddling) / size], world([0.3, 0, 0]));
    const sweep = lying * wet * SWEEP * this.turn;
    // Positive is a right turn, which is about the way down.
    b[4] -= sweep * h;
    // A hand that turns the board without paddling drags.
    const drag = (Math.abs(sweep) / SWEEP_ARM) * (1 - this.effort) * clamp(through / 1.5, 0, 1);
    force([-f0 * drag, 0, -f2 * drag], [0, 0, 0]);

    // Weight. They hold the nose a little above the water, and roll onto the side they turn to.
    const pitch = Math.asin(clamp(rot[1], -1, 1)) - Math.atan(slope);
    const pitchVel = spin[2] * f0 - spin[0] * f2;
    const off = NOSE_UP + NOSE_UP_S * this.back - pitch - 0.25 * pitchVel;
    this.ahead += (clamp(-1.2 * off, -SLIDE_BACK, SLIDE_AHEAD) - this.ahead) * SLIDE_RATE * h;
    // How far the board is rolled off the slope of the water across it, right side down positive.
    const across = Math.asin(clamp(rot[7], -1, 1)) - Math.atan((f2 * n[0] - f0 * n[2]) / n[1]);
    const rollVel = spin[0] * f0 + spin[2] * f2;
    const steady = clamp(0.3 * across - 0.05 * rollVel, -ROLL_OUT, ROLL_OUT);
    this.out += (clamp(ROLL_OUT * 0.8 * this.turn * lying + steady, -ROLL_OUT, ROLL_OUT) - this.out) * SLIDE_RATE * h;

    // Getting up: from there to the feet, along a path that starts and ends at rest. They push off hard and slow down
    // gently, because slowing down takes the weight off the board.
    const s = this.rise < PUSH_OFF ? this.rise ** 2 / PUSH_OFF : 1 - (1 - this.rise) ** 2 / (1 - PUSH_OFF);
    const low = world([LIE_AT + this.ahead, board.deckHeight + LIE_ABOVE, this.out]);
    const foot = world([stance + this.ahead, board.deckHeight, this.out]);
    const tall: Vec3 = [n[0], n[1] + 1, n[2]];
    const reach = CROUCHED / length(tall);
    const from = w.riderPos.map((x, i) => x - p[i]) as Vec3;
    for (let i = 0; i < 3; i++) goal[i] = low[i] * (1 - s) + (foot[i] + tall[i] * reach) * s;

    // The joint. So firm that the solve can only answer with the weight moving as wanted.
    for (let i = 0; i < 3; i++) {
      const wanted = clamp((0.25 * (goal[i] - from[i])) / h, -4, 4);
      // Along axis i: rider speed less the speed of the board where the rider is.
      const j = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      j[i] = -1;
      const e: Vec3 = [i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0];
      const turned = cross(from, e);
      for (let c = 0; c < 3; c++) j[c + 3] = -turned[c];
      j[i + 6] = 1;
      for (let r = 0; r < N; r++) {
        if (j[r] === 0) continue;
        b[r] += FIRM * j[r] * wanted;
        for (let c = 0; c < N; c++) a[r * N + c] += FIRM * j[r] * j[c];
      }
    }
  }
}

/** Lying on the flat in front of the wave, facing the beach, as deep in the water as rider and board float. */
export function startLying(wave: SurfWave, time: number, board: BoardShape, mass: number): { boardPos: Vec3; boardRot: Quat; riderPos: Vec3 } {
  const x = wave.crestX(time) + WAIT_AHEAD;
  // The break runs along the wave while it comes in.
  const z = wave.peelSpeed(time) > 0 ? wave.breakZ(time + WAIT_AHEAD / (wave.speed - MOVING)) + wave.side * BREAK_AHEAD * wave.height : 0;
  const sample = emptySample();
  const lifted = (y: number) => {
    let volume = 0;
    for (const { position: at, volume: v, thickness } of board.hull) {
      wave.sample(x + at[0], y + at[1], z + at[2], time, sample);
      volume += v * clamp(sample.depth / thickness, 0, 1);
    }
    for (const { at, volume: v } of LYING) {
      wave.sample(x + LIE_AT + at[0], y + board.deckHeight + at[1], z + at[2], time, sample);
      volume += v * clamp((sample.depth + LUMP_RADIUS) / (2 * LUMP_RADIUS), 0, 1);
    }
    return volume * WATER_DENSITY;
  };
  let [low, high] = [-1, 1];
  for (let i = 0; i < 30; i++) {
    const y = (low + high) / 2;
    if (lifted(y) > mass) low = y;
    else high = y;
  }
  return { boardPos: [x, low, z], boardRot: [0, 0, 0, 1], riderPos: [x + LIE_AT, low + board.deckHeight + LIE_ABOVE, z] };
}
