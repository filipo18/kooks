import { expect, test } from 'vitest';
import { Game } from '../src/app/game.ts';
import { neutralControls, type Controls } from '../src/sim/controls.ts';
import { DEG } from '../src/sim/math.ts';
import { parseRecording } from '../src/sim/recording.ts';
import { Judge, scoreRecording, type Ride } from '../src/sim/surf/score.ts';
import type { Ending } from '../src/sim/surf/rideWatch.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import { STEP, type World } from '../src/sim/world.ts';
import { random } from './helpers.ts';

/** One stretch of a ride drawn by hand on a wall 2 m high. */
interface Stretch {
  /** How long, s, and which way it goes over the wave at the end of it, degrees. */
  for: number;
  to?: number;
  height?: number;
  /** Wave heights from the break. */
  clear?: number;
  speed?: number;
  covered?: boolean;
  pumping?: boolean;
  white?: boolean;
  /** Metres clear of the water in the middle of it, and how far the board spins, degrees. */
  air?: number;
  spin?: number;
  bank?: number;
}

/** Judges a ride made of stretches. The wall is upright, so a direction over it is simply up and along. */
function judge(stretches: Stretch[], { side = 1 as 1 | -1, fell = false, ending = 'flat' as Ending } = {}): Ride {
  const judge = new Judge();
  let now = { covered: 0, foam: 0 };
  const at = { to: 0, height: 0.5, clear: 1, speed: 8.5 };
  const world = {
    restarts: 0, time: 0, mode: 'riding', edge: 0, surfer: { onPumpLine: false },
    boardPos: [0, 1, 0], boardVel: [0, 0, 0], riderPos: [0, 2, 0], boardRot: [0, 0, 0, 1],
    telemetry: { speed: 0, airborne: false, clearance: -0.05 },
    wave: {
      height: 2, side, speed: 0, crestX: () => 0, breakZ: () => 0, peelSpeed: () => 5,
      barrelAt: () => now.covered, foamAt: () => now.foam,
      sample: (_x: number, _y: number, _z: number, _t: number, out: { normal: number[] }) => (out.normal = [1, 0, 0]),
    },
  };
  const step = (ends: Ending | null) => judge.look(world as unknown as World, ends);
  for (const stretch of stretches) {
    world.surfer.onPumpLine = !!stretch.pumping;
    const from = at.to;
    Object.assign(at, stretch);
    const steps = Math.round(stretch.for / STEP);
    now = { covered: stretch.covered ? 1 : 0, foam: stretch.white ? 1 : 0 };
    for (let i = 1; i <= steps; i++) {
      const part = i / steps;
      const direction = (from + (at.to - from) * part) * DEG;
      const up = stretch.air ? 4 * stretch.air * part * (1 - part) : 0;
      world.time += STEP;
      world.boardPos = [0, 2 * at.height + up, side * 2 * at.clear];
      world.boardVel = [0, 6 * Math.sin(direction), 6 * side * Math.cos(direction)];
      const half = ((stretch.spin ?? 0) * part * DEG) / 2;
      const roll = ((stretch.bank ?? 0) * DEG) / 2;
      const [x, w] = [Math.sin(roll), Math.cos(roll)];
      const [s, c] = [Math.sin(half), Math.cos(half)];
      world.boardRot = [c * x, s * w, -s * x, c * w];
      world.telemetry = { speed: at.speed, airborne: up > 0, clearance: up || -0.05 };
      step(null);
    }
  }
  if (fell) world.mode = 'crashed';
  step(ending);
  return judge.ride!;
}
const names = (ride: Ride) => ride.moves.map(({ name }) => name);

const down: Stretch = { for: 0.6, to: -40, height: 0.6 };
const bottom: Stretch = { for: 0.8, to: 60, height: 0.2 };
const top: Stretch = { for: 0.7, to: -50, height: 0.85 };
const rest: Stretch = { for: 0.4 };

test('pumping either side of a steered turn leaves its full arc and score intact', () => {
  const approach = [down, rest];
  const arc = [bottom, rest, top, rest, bottom, rest, { for: 1, to: -130, height: 0.7 }, rest];
  const pumped = (stretch: Stretch) => ({ ...stretch, pumping: true });
  const clean = judge([...approach, ...arc]);
  expect(names(judge([...approach, ...arc.map(pumped)]))).toEqual([]);
  expect(judge([...approach.map(pumped), ...arc])).toEqual(clean);
  expect(judge([...approach, ...arc.map((part) => part === rest ? pumped(part) : part)])).toEqual(clean);
});

test('turns are named by where they are on the wave and which way they go, the same on a left', () => {
  const ride = [down, rest, bottom, rest, top, rest, bottom, rest, { for: 1, to: -130, height: 0.7 }, rest];
  const right = judge(ride);
  expect(names(right)).toEqual(['bottom turn', 'top turn', 'bottom turn', 'cutback']);
  const left = judge(ride, { side: -1 });
  expect(names(left)).toEqual(names(right));
  expect(left.score).toBe(right.score);
  expect(right.moves[1].turned).toBeGreaterThan(90);
});

test('small turns, slow ones and a straight line are not moves', () => {
  const wiggle = Array.from({ length: 40 }, (_, i): Stretch => ({ for: 0.25, to: i % 2 ? 14 : -14 }));
  expect(names(judge(wiggle))).toEqual([]);
  expect(names(judge([{ for: 3, to: -40, height: 0.8 }, { for: 4, to: 40, height: 0.2 }, { for: 4, to: -40, height: 0.8 }]))).toEqual([]);
  // Even a whole minute of a clean line close to the break is no more than a start.
  const line = judge([{ for: 60, to: 0 }]);
  expect(line.score).toBeGreaterThan(1);
  expect(line.score).toBeLessThan(3);
});

test('banking about the nose does not change the spin credited for an air', () => {
  const turn = (bank: number) => judge([rest, { for: 0.8, air: 0.7, spin: 60, bank }, rest]).moves[0].turned;
  expect(turn(0)).toBeGreaterThan(55);
  expect(turn(60)).toBeCloseTo(turn(0));
});

test('a barrel, a floater and an air', () => {
  const barrel = judge([rest, { for: 1.5, covered: true }, { for: 0.1 }, { for: 0.5, covered: true }, { for: 0.5 }]);
  expect(names(barrel)).toEqual(['barrel']);
  expect(barrel.moves[0].lasted).toBeCloseTo(2, 1);
  // Never came out.
  expect(names(judge([rest, { for: 1.5, covered: true }], { fell: true, ending: 'caught' }))).toEqual([]);
  expect(names(judge([rest, { for: 1, height: 0.9, white: true }, { for: 0.5, height: 0.4 }]))).toEqual(['floater']);
  expect(names(judge([rest, { for: 1, height: 0.2, white: true }, rest]))).toEqual([]);

  const air = judge([rest, { for: 0.8, height: 0.9, air: 0.7, spin: 200 }, { for: 0.6, height: 0.5 }]);
  expect(names(air)).toEqual(['air']);
  expect(air.moves[0].height).toBeCloseTo(0.7, 1);
  expect(air.moves[0].turned).toBeGreaterThan(180);
  // A hop is no air, and one that isn't landed is worth nothing.
  expect(names(judge([rest, { for: 0.25, air: 0.15 }, { for: 0.6 }]))).toEqual([]);
  expect(names(judge([rest, { for: 0.8, air: 0.7 }, { for: 0.1 }], { fell: true, ending: 'fell' }))).toEqual([]);
});

test('few big moves close to the break beat many small ones, and speed and variety count', () => {
  const big = judge([down, rest, bottom, rest, { ...top, to: -80 }, rest, bottom, rest, { for: 1, to: -140, height: 0.7 }, rest]).score!;
  const small = judge([down, ...Array.from({ length: 12 }, () => [{ ...bottom, to: 15 }, rest, { ...top, to: -35 }, rest]).flat()]).score!;
  expect(big).toBeGreaterThan(small + 1);
  const turns = (more: Partial<Stretch>) => judge([{ ...down, ...more }, rest, bottom, rest, top, rest]).score!;
  expect(turns({ clear: 1 })).toBeGreaterThan(turns({ clear: 6 }) + 1);
  expect(turns({ speed: 9.5 })).toBeGreaterThan(turns({ speed: 5 }) + 0.5);
  const twice = judge([down, bottom, top, rest, bottom, top, rest]).score!;
  const mixed = judge([down, bottom, top, rest, bottom, { for: 0.8, to: -130, height: 0.8 }, rest]).score!;
  expect(mixed).toBeGreaterThan(twice);
  // A very good ride leaves room for a better one.
  const best = judge([down, bottom, { ...top, to: -80 }, rest, { for: 2.5, covered: true }, rest, bottom, { for: 0.8, height: 0.9, air: 1.1, spin: 360 }, { for: 0.6 }]).score!;
  expect(best).toBeGreaterThan(8);
  expect(best).toBeLessThan(10);
});

test('a fall takes away the last move, and riding to the end does not', () => {
  const ride = [down, bottom, rest, top, rest];
  const stood = judge(ride);
  const fell = judge(ride, { fell: true, ending: 'fell' });
  expect(stood.lost).toBeNull();
  expect(fell.lost?.name).toBe('top turn');
  expect(names(fell)).toEqual(['bottom turn']);
  expect(fell.score).toBeLessThan(stood.score!);
  expect(judge(ride, { fell: true, ending: 'closed out' }).score).toBe(stood.score);
  expect(judge([{ for: 1 }]).score).toBeNull();
});

test('a recording is scored just as the rides were at the time', () => {
  const next = random(11);
  let judged = 0;
  for (let n = 0; n < 4; n++) {
    const game = new Game(defaultTuning(), { steadyCarving: true, softLanding: true, kiteParking: true, stallRecovery: true });
    if (n > 1) game.nextWave();
    let keys: Partial<Controls> = {};
    for (let i = 0; i < 25 * 60; i++) {
      if (i % 40 === 0) keys = { edge: Math.floor(next() * 3) - 1, trim: Math.floor(next() * 3) - 1, crouch: next() < 0.2, restart: next() < 0.05 };
      game.frame(1 / 60, () => ({ ...neutralControls(), ...keys }));
      keys.restart = false;
    }
    const { judge, recording } = game;
    const again = scoreRecording(parseRecording(JSON.stringify(recording)));
    judge.finish(null, false);
    expect(again).toEqual(judge.rides);
    judged += again.length;
  }
  expect(judged).toBeGreaterThan(6);
});

test('a small bounce earns nothing and a bigger air keeps gaining up to 1.3 m', () => {
  const air = (height: number) => judge([rest, { for: 0.7, air: height }, rest]).moves[0];
  expect(air(0.28)).toBeUndefined();
  expect(air(1.3).worth).toBeGreaterThan(air(1.1).worth);
  expect(air(1.6).worth).toBeCloseTo(air(1.3).worth);
});
