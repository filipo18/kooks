import { neutralControls, type Controls } from '../src/sim/controls.ts';
import { defaultTuning, type Tuning } from '../src/sim/tuning.ts';
import { World, type WorldOptions } from '../src/sim/world.ts';

export const DEG = 180 / Math.PI;
export const NO_ASSISTS = { steadyCarving: false, softLanding: false };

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

/** Every number that makes up the state of a ride. */
export const state = (w: World) => [
  w.tick, w.restarts, w.mode, ...w.boardPos, ...w.boardRot, ...w.boardVel, ...w.boardSpin, ...w.riderPos, ...w.riderVel,
  ...w.bodySpin, w.towX, w.towSpeed, w.edge, w.trim, w.legTarget, ...w.pressure, ...Object.values(w.telemetry),
  ...(w.tumble ? [...w.tumble.position, ...w.tumble.velocity, ...w.tumble.rotation, ...w.tumble.spin] : []),
];
