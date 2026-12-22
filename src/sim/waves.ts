import { approach, DEG, smoothstep } from './math.ts';
import type { Tuning } from './tuning.ts';
import { flatWater, type Water, type WaterSample } from './water.ts';

const GRAVITY = 9.81;
/** Seconds the waves take to rise or lie down when they are switched on or off. */
const FADE = 3;
/** How fast a changed setting takes hold, 1/s. */
const EASE = 1.6;
/** Steeper than this, height over length times pi, open swell would break. The height gives way instead. */
const STEEPEST = 0.36;

/** The swells, next to the settings: share of the length, share of the height, and degrees off the direction. */
const SWELLS = [{ length: 1, height: 1, turn: 0 }, { length: 0.62, height: 0.4, turn: -17 }];
/** The chop: length in metres, and degrees off the wind. All equally steep, and none a neat multiple of another. */
const CHOP = [
  { length: 8.9, turn: 12 }, { length: 7.3, turn: -21 }, { length: 6.1, turn: 31 },
  { length: 5.3, turn: -8 }, { length: 4.6, turn: 20 }, { length: 4, turn: -34 },
];
const CHOP_SIZE = Math.hypot(...CHOP.map((wave) => wave.length));
export const SWELL_COUNT = SWELLS.length;
export const WAVE_COUNT = SWELLS.length + CHOP.length;

/** The one list of waves, at one moment. The physics rides it and the picture draws a copy of it. */
export interface WaveList {
  /** Where the phases are counted from, x and z. It keeps up with the board, so the numbers stay small. */
  readonly anchor: [number, number];
  /** Crests passed per metre along x and z, in radians. This is the direction and the length together. */
  readonly kx: Float64Array;
  readonly kz: Float64Array;
  /** Half of each wave's height, m. */
  readonly size: Float64Array;
  /** How far through its cycle each wave is at the anchor, radians. 0 is a crest. */
  readonly phase: Float64Array;
}

export const emptyWaves = (): WaveList => ({
  anchor: [0, 0],
  kx: new Float64Array(WAVE_COUNT), kz: new Float64Array(WAVE_COUNT),
  size: new Float64Array(WAVE_COUNT), phase: new Float64Array(WAVE_COUNT),
});

/** The list part way between two moments, or a plain copy with t = 1. */
export function blendWaves(a: WaveList, b: WaveList, t: number, out: WaveList): void {
  for (let i = 0; i < 2; i++) out.anchor[i] = a.anchor[i] + (b.anchor[i] - a.anchor[i]) * t;
  for (const key of ['kx', 'kz', 'size', 'phase'] as const) {
    for (let i = 0; i < WAVE_COUNT; i++) out[key][i] = a[key][i] + (b[key][i] - a[key][i]) * t;
  }
}

/** Height of the surface above a spot, m. A smaller count leaves out the chop. */
export function waveHeight(waves: WaveList, x: number, z: number, count = WAVE_COUNT): number {
  const { anchor, kx, kz, size, phase } = waves;
  let height = 0;
  for (let i = 0; i < count; i++) {
    const c = Math.cos(kx[i] * (x - anchor[0]) + kz[i] * (z - anchor[1]) + phase[i]);
    height += size[i] * c + 0.5 * Math.hypot(kx[i], kz[i]) * size[i] * size[i] * (2 * c * c - 1);
  }
  return height;
}

/** Where the water now at x and z would lie with the waves gone. Foam is remembered by that spot, and rocks with the water. */
export function restingSpot(waves: WaveList, x: number, z: number): [number, number] {
  const { anchor, kx, kz, size, phase } = waves;
  let spot: [number, number] = [x, z];
  for (let n = 0; n < 3; n++) {
    const moved = [0, 0];
    for (let i = 0; i < WAVE_COUNT; i++) {
      const s = Math.sin(kx[i] * (spot[0] - anchor[0]) + kz[i] * (spot[1] - anchor[1]) + phase[i]);
      const share = (size[i] * s) / (Math.hypot(kx[i], kz[i]) || 1);
      moved[0] -= kx[i] * share;
      moved[1] -= kz[i] * share;
    }
    spot = [x - moved[0], z - moved[1]];
  }
  return spot;
}

/** Repeatable random numbers from 0 to 1. */
function random(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Sine and cosine together, good to a hundred-millionth. The physics asks for thousands of them a step, and this is
 * several times quicker than asking for each. It also gives the same answer in every browser.
 */
const wheel = { sin: 0, cos: 0 };
function spin(angle: number): void {
  const quarter = Math.round(angle * (2 / Math.PI));
  const r = angle - quarter * (Math.PI / 2);
  const q = r * r;
  const s = r * (1 + q * (-1 / 6 + q * (1 / 120 + q * (-1 / 5040 + q / 362880))));
  const c = 1 + q * (-1 / 2 + q * (1 / 24 + q * (-1 / 720 + q * (1 / 40320 - q / 3628800))));
  const turned = quarter & 1;
  const back = quarter & 2 ? -1 : 1;
  wheel.sin = back * (turned ? c : s);
  wheel.cos = back * (turned ? -s : c);
}

/**
 * Open water: swell and chop, each a deep-water wave with a rounded trough and a sharper crest.
 * It keeps its own clock, because its settings can change in the middle of a ride. A breaking wave
 * can wrap this and answer for itself near the break.
 */
export class Sea implements Water {
  readonly waves = emptyWaves();
  /** How far up the waves are, 0 to 1. At 0 this is exactly the flat water. */
  fade = 0;
  private readonly seed: number;
  private rides = 0;
  /** Swell height, length, direction and chop as they are now, on their way to the settings, and how fast they move. */
  private readonly now = [0, 1, 0, 0];
  private readonly moving = [0, 0, 0, 0];
  /** Per wave: size of (kx, kz), turn of the phase per second, and growth of the size, m/s. */
  private readonly k = new Float64Array(WAVE_COUNT);
  private readonly turn = new Float64Array(WAVE_COUNT);
  private readonly growth = new Float64Array(WAVE_COUNT);
  private readonly cos = new Float64Array(WAVE_COUNT);
  private readonly lift = new Float64Array(WAVE_COUNT);

  constructor(seed = 0) {
    this.seed = seed;
  }

  /** Flat water, with the next ride's waves ready to rise. */
  begin(tuning: Tuning): void {
    this.fade = 0;
    const next = random(this.seed * 7919 + this.rides++);
    for (let i = 0; i < WAVE_COUNT; i++) this.waves.phase[i] = next() * 2 * Math.PI;
    this.settle(tuning);
    this.shape(0);
  }

  private settle(t: Tuning): void {
    [t.swellHeight, t.swellLength, t.swellDirection, t.chop].forEach((value, i) => (this.now[i] = value));
    this.moving.fill(0);
  }

  /** Moves the sea towards its switch and its settings. */
  follow(t: Tuning, on: boolean, dt: number): void {
    if (this.fade === 0 && !on) return;
    if (this.fade === 0) this.settle(t);
    this.fade = approach(this.fade, on ? 1 : 0, dt / FADE);
    const { now, moving } = this;
    const wanted = [t.swellHeight, t.swellLength, t.swellDirection, t.chop];
    for (let i = 0; i < now.length; i++) {
      moving[i] += (EASE * EASE * (wanted[i] - now[i]) - 2 * EASE * moving[i]) * dt;
      now[i] += moving[i] * dt;
    }
    this.shape(dt);
  }

  /** Works the list of waves out from the settings. */
  private shape(dt: number): void {
    const { waves, k, turn, growth } = this;
    const [height, length, direction, chop] = this.now;
    const up = smoothstep(0, 1, this.fade);
    const set = (i: number, long: number, heading: number, size: number) => {
      k[i] = (2 * Math.PI) / long;
      waves.kx[i] = -Math.sin(heading * DEG) * k[i];
      waves.kz[i] = Math.cos(heading * DEG) * k[i];
      turn[i] = Math.sqrt(GRAVITY * k[i]);
      growth[i] = dt > 0 ? (size - waves.size[i]) / dt : 0;
      waves.size[i] = size;
    };
    const steepness = SWELLS.reduce((sum, wave) => sum + (Math.PI * wave.height * height) / (wave.length * length), 0);
    const room = Math.min(1, STEEPEST / (steepness + 1e-9));
    SWELLS.forEach((wave, i) => set(i, wave.length * length, direction + wave.turn, 0.5 * wave.height * height * room * up));
    // The height of a mixed sea is counted as four times its typical distance from level.
    CHOP.forEach((wave, i) => set(SWELLS.length + i, wave.length, wave.turn, (Math.SQRT2 / 4) * chop * (wave.length / CHOP_SIZE) * up));
  }

  /** Lets time pass. The anchor moves to x and z without changing the sea. */
  advance(dt: number, x: number, z: number): void {
    const { anchor, kx, kz, phase } = this.waves;
    const dx = x - anchor[0];
    const dz = z - anchor[1];
    for (let i = 0; i < WAVE_COUNT; i++) phase[i] += kx[i] * dx + kz[i] * dz - this.turn[i] * dt;
    anchor[0] = x;
    anchor[1] = z;
  }

  sample(x: number, y: number, z: number, time: number, out: WaterSample): void {
    if (this.fade === 0) return flatWater.sample(x, y, z, time, out);
    const { waves: { anchor, kx, kz, size, phase }, k, turn, growth, cos, lift } = this;
    const dx = x - anchor[0];
    const dz = z - anchor[1];
    let height = 0;
    let slopeX = 0;
    let slopeZ = 0;
    for (let i = 0; i < WAVE_COUNT; i++) {
      spin(kx[i] * dx + kz[i] * dz + phase[i]);
      const { sin: s, cos: c } = wheel;
      const a = size[i];
      const ka = k[i] * a;
      const twice = 2 * c * c - 1;
      height += a * c + 0.5 * ka * a * twice;
      // Change in height for each radian. The second part sharpens crests and flattens troughs.
      const slope = -a * s * (1 + 2 * ka * c);
      slopeX += kx[i] * slope;
      slopeZ += kz[i] * slope;
      cos[i] = c;
      lift[i] = -turn[i] * slope + growth[i] * (c + ka * twice);
    }
    const upright = 1 / Math.sqrt(1 + slopeX * slopeX + slopeZ * slopeZ);
    const depth = (height - y) * upright;
    out.depth = depth;
    out.normal[0] = -slopeX * upright;
    out.normal[1] = upright;
    out.normal[2] = -slopeZ * upright;

    // Water goes round in circles as a wave passes, forwards on the crest and back in the trough, less the deeper it is.
    const under = Math.max(0, depth);
    let u = 0;
    let v = 0;
    let w = 0;
    for (let i = 0; i < WAVE_COUNT; i++) {
      // e to the minus k times depth, near enough, and much quicker.
      const d = k[i] * under;
      const fade = 1 / (1 + d * (1 + d * (1 / 2 + d * (1 / 6 + d / 24))));
      const along = (size[i] * turn[i] * cos[i] * fade) / k[i];
      u += kx[i] * along;
      w += kz[i] * along;
      v += lift[i] * fade;
    }
    out.velocity[0] = u;
    // The last part keeps water at the surface on the surface as it moves along a slope.
    out.velocity[1] = v + u * slopeX + w * slopeZ;
    out.velocity[2] = w;
  }
}
