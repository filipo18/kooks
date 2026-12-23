import { neutralControls, type Controls } from '../src/sim/controls.ts';
import type { WaterSample } from '../src/sim/water.ts';
import type { World } from '../src/sim/world.ts';
import { random } from './helpers.ts';
import type { SurfWave, WaveTable } from '../src/sim/surf/wave.ts';

const GRAVITY = 9.81;

/**
 * A long wall that runs in and never breaks, as high and as steep as asked. `steepest` is in degrees. The water in it
 * moves as in a shallow wave, so it rushes up the face: at 50 degrees by about 5 m/s.
 */
export class WallWave implements SurfWave {
  readonly table: WaveTable = { rows: 0, columns: 0, from: 0, spacing: 1, data: new Float32Array(0) };
  readonly height: number;
  readonly speed: number;
  readonly side: 1 | -1;
  readonly depth: number;
  /** How far the front of the wave reaches, m. */
  readonly front: number;
  readonly back: number;
  private from = 0;

  constructor({ height = 2, steepest = 35, depth = 2.6, back = 9, side = 1 as 1 | -1 } = {}) {
    this.height = height;
    this.depth = depth;
    this.back = back;
    this.side = side;
    this.front = (STEEPEST_SHARE * height) / Math.tan((steepest * Math.PI) / 180);
    this.speed = Math.sqrt(GRAVITY * (depth + height));
  }

  begin(time: number): void {
    this.from = time;
  }

  crestX(time: number): number {
    return this.speed * (time - this.from);
  }

  breakZ(): number {
    return -1000 * this.side;
  }

  heightAt(ahead: number): number {
    return this.height / Math.cosh(ahead / (ahead > 0 ? this.front : this.back)) ** 2;
  }

  peelSpeed(): number {
    return 0;
  }

  readonly lasts = Infinity;

  barrelAt(): number {
    return 0;
  }

  foamAt(): number {
    return 0;
  }

  sample(x: number, y: number, _z: number, time: number, out: WaterSample): void {
    const ahead = x - this.crestX(time);
    const reach = ahead > 0 ? this.front : this.back;
    const height = this.heightAt(ahead);
    const slope = (-2 * height * Math.tanh(ahead / reach)) / reach;
    const upright = 1 / Math.sqrt(1 + slope * slope);
    out.depth = (height - y) * upright;
    out.normal[0] = -slope * upright;
    out.normal[1] = upright;
    out.normal[2] = 0;
    const along = (this.speed * height) / (this.depth + height);
    out.velocity[0] = along;
    out.velocity[1] = (along - this.speed) * slope * Math.min(1, Math.max(0, (y + this.depth) / (this.depth + height)));
    out.velocity[2] = 0;
  }
}

/** The steepest slope of the shape above, for a front as long as the wave is high. */
const STEEPEST_SHARE = 4 / (3 * Math.sqrt(3));

export interface SurferPlan {
  /** Turns up once this low and down once this high, as a share of the height of the wave. */
  low?: number;
  high?: number;
  /** How steeply they mean to cross the wave between turns, degrees. */
  angle?: number;
  /** How long before the turn should bite they press, s. They learn this from the feel of the board. */
  lead?: number;
  /** How long a turn goes on after the key comes up, as far as they have learned, s. */
  easing?: number;
  /** Holds S through the bottom turns, and through the top turns. */
  tail?: [boolean, boolean];
  /** Bends the legs on the way into a turn and pushes through it. */
  pump?: boolean;
  /** Presses keys up to this much too early or too late, s. */
  error?: number;
  /** Sees everything this late, s. */
  delay?: number;
  seed?: number;
}

interface Glimpse {
  height: number;
  climb: number;
  angle: number;
}

/**
 * Someone at the keyboard, linking turns up and down the face. Their keys are on or off, they see the wave late, guess
 * ahead from what they saw, and press too early or too late by chance. They know nothing the picture doesn't show.
 */
export class KeySurfer {
  /** Every turn begun, 1 up the face and -1 down it. */
  readonly turns: { way: 1 | -1; at: number }[] = [];
  private readonly plan: Required<SurferPlan>;
  private readonly next: () => number;
  private readonly seen: Glimpse[] = [];
  private way: 1 | -1 | 0 = 0;
  private last: 1 | -1 = 1;
  private keys = { edge: 0, trim: 0, crouch: false };
  private readonly coming: { at: number; keys: { edge: number; trim: number; crouch: boolean } }[] = [];

  constructor(plan: SurferPlan = {}) {
    this.plan = { low: 0.2, high: 0.6, angle: 15, lead: 0.3, easing: 0.35, tail: [false, false], pump: false, error: 0.1, delay: 0.2, seed: 1, ...plan };
    this.next = random(this.plan.seed);
  }

  /** The keys held on this step. Call it once before every step. */
  keysFor(world: World): Controls {
    const { plan, seen, coming } = this;
    const now = world.time;
    seen.push(glimpse(world));
    const late = Math.round(plan.delay * 120);
    const then = seen[Math.max(0, seen.length - 1 - late)];
    const before = seen[Math.max(0, seen.length - 1 - late - 12)];
    // What it will be by the time the key goes down, going by the last tenth of a second they saw.
    const ahead = plan.delay;
    const height = then.height + then.climb * (plan.delay + plan.lead);
    const angle = then.angle + (then.angle - before.angle) * 10 * (ahead + plan.easing);

    const press = (way: 1 | -1 | 0) => {
      this.way = way;
      if (way !== 0) {
        this.last = way;
        this.turns.push({ way, at: now });
      }
      const tail = way !== 0 && plan.tail[way > 0 ? 0 : 1];
      const keys = { edge: way * world.wave!.side, trim: tail ? -1 : 0, crouch: plan.pump && way === 0 };
      coming.push({ at: now + 2 * plan.error * this.next(), keys });
    };
    if (seen.length > late) {
      if (this.way > 0 && angle > plan.angle) press(0);
      else if (this.way < 0 && angle < -plan.angle) press(0);
      else if (this.way >= 0 && this.last > 0 && height > plan.high) press(-1);
      else if (this.way <= 0 && height < plan.low && (this.last < 0 || this.turns.length === 0 || (then.climb < 0.1 && angle < 0))) press(1);
      // Running level between the two, they don't wait for ever: up from low on the face, down from high.
      else if (this.way === 0 && Math.abs(then.climb) < 0.08 && Math.abs(angle) < 8) press(height < (plan.low + plan.high) / 2 ? 1 : -1);
    }
    while (coming.length > 0 && coming[0].at <= now) this.keys = coming.shift()!.keys;
    return { ...neutralControls(), ...this.keys };
  }
}

/** How high on the wave, how fast that grows, and which way across the wave: degrees up from straight along it. */
export function glimpse(world: World): Glimpse {
  const wave = world.wave!;
  const { boardPos: p, riderVel: v } = world;
  const over = v[0] - wave.speed;
  const up = Math.hypot(over, v[1]) * (over < 0 ? 1 : -1);
  return { height: p[1] / wave.height, climb: v[1] / wave.height, angle: (Math.atan2(up, v[2] * wave.side) * 180) / Math.PI };
}
