import { neutralControls, type Controls } from '../src/sim/controls.ts';
import { rotationMatrix } from '../src/sim/math.ts';
import { defaultTuning, type Tuning } from '../src/sim/tuning.ts';
import { TOW_HEIGHT, World, type WorldOptions } from '../src/sim/world.ts';

export const DEG = 180 / Math.PI;
export const NO_ASSISTS = { steadyCarving: false, softLanding: false, kiteParking: false, stallRecovery: false };

export function random(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random keys, held for a tenth of a second to a bit over a second, like someone mashing a keyboard. */
export function* roughRiding(seed: number, steps: number): Generator<Controls> {
  const next = random(seed);
  const pick = <T,>(from: T[]) => from[Math.floor(next() * from.length)];
  let controls = neutralControls();
  let left = 0;
  for (let i = 0; i < steps; i++) {
    if (left-- <= 0) {
      controls = { ...neutralControls(), edge: pick([-1, 0, 1]), trim: pick([-1, 0, 0, 1]), crouch: next() < 0.3 };
      left = 12 + Math.floor(next() * 150);
    }
    yield controls;
  }
}

/** Hard out to one side, back towards the rope, then a few small corrections, some with the weight forward. */
export function cutBack(next: () => number, side: number) {
  const pick = <T,>(from: T[]) => from[Math.floor(next() * from.length)];
  let end = 0;
  const hold = (seconds: number, edge: number, trim: number) => ({ until: (end += seconds), keys: { edge, trim } });
  const parts = [hold(1 + 3 * next(), side, 0), hold(0.5 + 2 * next(), -side, 0)];
  for (let i = 0; i < 3; i++) parts.push(hold(0.2 + next(), pick([-1, 0, 0, 1]), pick([0, 1])));
  return { seconds: end + 1.5, plan: (t: number): Partial<Controls> => parts.find((part) => t < part.until)?.keys ?? {} };
}

export const world = (options: Omit<WorldOptions, 'tuning'> & { tuning?: Partial<Tuning> } = {}) =>
  new World({ ...options, tuning: { ...defaultTuning(), ...options.tuning } });

/** Rides for some seconds. `plan` says which controls are held at each moment; the rest are neutral. */
export function ride(w: World, seconds: number, plan: (t: number) => Partial<Controls> = () => ({}), each?: (t: number) => void) {
  const steps = Math.round(seconds * 120);
  for (let i = 0; i < steps; i++) {
    w.step({ ...neutralControls(), ...plan(i / 120) });
    each?.(i / 120);
  }
  return w;
}

/**
 * Rope to spare at the hands, m, how much nearer the tow the hips are than a straight arm and rope would hold them,
 * and how far the nose points off the way the rope pulls, in degrees.
 */
export function ropeOf(w: World) {
  const rot = new Float64Array(9);
  rotationMatrix(w.boardRot, rot);
  const over = w.tipped([0, 1, 0]).map((n) => n * w.pullHeight);
  const x = w.towX - w.riderPos[0] - over[0];
  const z = -w.riderPos[2] - over[2];
  const turn = (Math.atan2(rot[2], rot[0]) - Math.atan2(z, x)) * DEG;
  const nearer = w.tuning.ropeLength - Math.hypot(x, TOW_HEIGHT - w.riderPos[1] - over[1] + w.pullHeight, z);
  return {
    slack: nearer - w.armsIn,
    nearer,
    off: Math.abs(((turn + 540) % 360) - 180),
  };
}

/** Adds up how far something has turned, in degrees, right positive. Give it the heading at every step. */
export function turned() {
  let last = 0;
  let total = 0;
  return (x: number, z: number) => {
    const now = Math.atan2(z, x);
    total += Math.atan2(Math.sin(now - last), Math.cos(now - last)) * DEG;
    last = now;
    return total;
  };
}

/** Where the nose points, along x and z. */
export function noseOf(w: World): [number, number] {
  const rot = new Float64Array(9);
  rotationMatrix(w.boardRot, rot);
  return [rot[0], rot[2]];
}

/**
 * Lets go of the rope and turns. `all` is how far round the board's path goes until it is slower than `slowest`, m/s,
 * and `rider` how far the rider's goes until 1.5 m/s, both in degrees.
 */
export function freeTurn(towSpeed: number, plan: (t: number) => Partial<Controls>, slowest = 2.5) {
  const w = ride(world({ tuning: { towSpeed } }), 1);
  const path = turned();
  const riderPath = turned();
  let all = 0;
  let rider = 0;
  let quarter = Infinity;
  let fell: string | null = null;
  let done = false;
  ride(w, 7, (t) => ({ release: true, ...plan(t) }), (t) => {
    fell ??= w.crashCause;
    if (w.mode === 'riding' && Math.hypot(w.riderVel[0], w.riderVel[2]) > 1.5) rider = Math.abs(riderPath(w.riderVel[0], w.riderVel[2]));
    done ||= fell !== null || w.telemetry.speed < slowest;
    if (done) return;
    all = Math.abs(path(w.boardVel[0], w.boardVel[2]));
    if (all >= 90) quarter = Math.min(quarter, t);
  });
  return { all, rider, quarter, fell };
}

/** Lets go after `start` seconds, then holds an edge, with S down whenever `pressed` says. Tells if the rider fell. */
export function fallsTurning(w: World, start: number, seconds: number, edge: number, pressed: (t: number) => boolean) {
  let fell = false;
  ride(w, start);
  ride(w, seconds, (t) => ({ release: true, edge, trim: pressed(t) ? -1 : 0 }), () => (fell ||= w.crashCause !== null));
  return fell || w.restarts > 0;
}

/** Every number that makes up the state of a ride. */
export const state = (w: World) => [
  w.tick, w.restarts, w.mode, ...w.boardPos, ...w.boardRot, ...w.boardVel, ...w.boardSpin, ...w.riderPos, ...w.riderVel,
  ...w.bodySpin, ...w.bodyTilt, ...w.tipping, w.towX, w.towSpeed, w.edge, w.trim, w.legTarget, w.armsIn, ...w.pressure, ...Object.values(w.telemetry),
  ...(w.kite ? [...w.kite.position, ...w.kite.velocity, ...w.kite.nose, w.kite.power, w.kite.bar, w.kite.steering, w.kite.place, w.kite.wet] : []),
  ...(w.tumble ? [...w.tumble.position, ...w.tumble.velocity, ...w.tumble.rotation, ...w.tumble.spin] : []),
];
