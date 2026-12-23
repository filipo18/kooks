import { expect, test } from 'vitest';
import { neutralControls, type Controls } from '../src/sim/controls.ts';
import { makeWave } from '../src/sim/surf/wave.ts';
import { World } from '../src/sim/world.ts';
import { glimpse, KeySurfer, WallWave } from './helpers-surf.ts';
import { DEG, random, ride, roughRiding, state } from './helpers.ts';

const on = (wave: WallWave | ReturnType<typeof makeWave>) => new World({ switches: { surf: true }, wave });
const wall = (height: number, steepest: number, side: 1 | -1 = 1) => on(new WallWave({ height, steepest, side }));
/** Water so flat and deep that only the rider makes a turn, at about 10 m/s. */
const flat = (side: 1 | -1 = 1) => on(new WallWave({ height: 0.01, steepest: 1, depth: 8, side }));

/** Turns made: every time the path swings from down the face to up it, or back. */
function linked(w: World, surfer: KeySurfer, seconds: number) {
  let way = 0;
  let turns = 0;
  let steps = 0;
  for (; steps < seconds * 120 && w.mode === 'riding'; steps++) {
    w.step(surfer.keysFor(w));
    const { angle } = glimpse(w);
    if (Math.abs(angle) > 8 && Math.sign(angle) !== way) {
      way = Math.sign(angle);
      turns++;
    }
  }
  return { turns, seconds: steps / 120 };
}

test('with no keys the rider holds a line for 20 s, on faces from 20 to 50 degrees and on breaking waves', () => {
  const rides = [wall(1, 20), wall(2, 20), wall(2, 30), wall(2, 40), wall(3, 40), wall(3, 50), ...[0, 1, 2, 3, 4, 5].map((seed) => on(makeWave(seed)))];
  rides.forEach((w, i) => {
    ride(w, 20);
    expect(w.mode, `ride ${i}`).toBe('riding');
    expect(glimpse(w).height, `ride ${i}`).toBeGreaterThan(0.1);
    expect(glimpse(w).height, `ride ${i}`).toBeLessThan(0.7);
  });
});

test('someone at the keyboard links ten turns without falling or losing the wave', () => {
  for (const [height, steepest] of [[1.5, 30], [2, 40], [3, 40]]) {
    const rides = [1, 2, 3, 4].map((seed) => linked(wall(height, steepest), new KeySurfer({ seed }), 21));
    expect(rides.filter((r) => r.turns >= 10).length, `${height} m, ${steepest}°`).toBeGreaterThanOrEqual(3);
  }
});

test('turns on breaking waves mostly last the whole ride, also when pressed 0.15 s off', () => {
  for (const [error, least] of [[0.1, 9], [0.15, 6]]) {
    const rides = [0, 1, 2].flatMap((wave) => [1, 2, 3, 4].map((seed) => linked(on(makeWave(wave)), new KeySurfer({ seed, error }), 20)));
    expect(rides.filter((r) => r.seconds === 20 && r.turns >= 8).length, `${error} s off`).toBeGreaterThanOrEqual(least);
  }
});

/** The tightest turn, m, and the time to come round 90 degrees, s, with the edge held on flat water. */
function hardTurn(trim: number, side: 1 | -1 = 1) {
  const w = flat(side);
  const way: number[] = [];
  const speed: number[] = [];
  let round = 0;
  ride(w, 2.6, (t) => (t > 0.5 ? { edge: side, trim } : {}), (t) => {
    way.push(Math.atan2(w.boardVel[2], w.boardVel[0]));
    speed.push(w.telemetry.speed);
    const turned = Math.abs(way[way.length - 1] - way[0]) * DEG;
    if (round === 0 && turned > 90) round = t - 0.5;
  });
  let radius = Infinity;
  for (let i = 90; i < way.length - 12; i++) {
    if (speed[i] > 6.5) radius = Math.min(radius, (speed[i] * 0.2) / Math.abs(way[i + 12] - way[i - 12]));
  }
  return { radius, round, w };
}

test('a turn off the tail is as tight as a surfer makes it, and tighter than one from the middle of the board', () => {
  const middle = hardTurn(0);
  const tail = hardTurn(-1);
  expect(middle.w.mode).toBe('riding');
  expect(tail.w.mode).toBe('riding');
  expect(middle.radius).toBeLessThan(6);
  expect(tail.radius).toBeLessThan(5);
  expect(tail.radius).toBeGreaterThan(3);
  expect(tail.radius).toBeLessThan(0.9 * middle.radius);
  expect(tail.round).toBeLessThan(middle.round);
});

test('a tap barely bends the line, and a longer press turns further', () => {
  const furthest = (seconds: number) => {
    const w = on(makeWave(1));
    ride(w, 6);
    let most = 0;
    ride(w, 1.5, (t) => (t < seconds ? { edge: 1 } : {}), () => (most = Math.max(most, glimpse(w).angle)));
    expect(w.mode).toBe('riding');
    return most;
  };
  const [tap, half] = [furthest(0.1), furthest(0.5)];
  expect(tap).toBeLessThan(10);
  expect(half).toBeGreaterThan(tap + 8);
});

test('the weight on the tail by itself stalls the board', () => {
  const after = (trim: number) => {
    const w = on(makeWave(1));
    ride(w, 3);
    ride(w, 2, () => ({ trim }));
    expect(w.mode).toBe('riding');
    return w.telemetry.speed;
  };
  expect(after(-1)).toBeLessThan(after(0) - 0.5);
});

test('the deeper the legs bend, the harder they push: a short bend stays on the water, a deep one leaves it', () => {
  const pushes = [0.1, 0.2, 0.3, 0.5].map((bend) => {
    const w = flat();
    let up = 0;
    let air = 0;
    ride(w, 1.5, (t) => ({ crouch: t >= 0.8 - bend && t < 0.8 }), (t) => {
      if (t < 0.8) return;
      up = Math.max(up, w.riderVel[1]);
      if (w.telemetry.airborne) air++;
    });
    return { up, air };
  });
  for (let i = 1; i < pushes.length; i++) expect(pushes[i].up).toBeGreaterThan(pushes[i - 1].up + 0.1);
  expect(pushes[0].air).toBe(0);
  expect(pushes[1].air).toBe(0);
  expect(pushes[3].air).toBeGreaterThan(10);
});

test('weaving with a push at the start of every drop gains more than keys at random, and more than nothing', () => {
  /** Height plus speed, as metres of height, on average from 4 s to 16 s. A fall counts for as long as it lasted. */
  const energy = (seed: number, keys: (t: number) => Partial<Controls>) => {
    const w = on(makeWave(seed));
    const { side } = w.wave!;
    let sum = 0;
    let steps = 0;
    ride(w, 16, (t) => ({ ...keys(t), edge: (keys(t).edge ?? 0) * side }), (t) => {
      if (t < 4 || w.mode !== 'riding') return;
      sum += w.telemetry.speed ** 2 / 19.62 + w.boardPos[1];
      steps++;
    });
    return { height: sum / steps, whole: w.mode === 'riding' };
  };
  /** Up for 0.3 s, down for 0.3 s, with the legs let go as the way down begins, or this much later, s. */
  const pump = (late: number) => (t: number) => {
    const at = (t - 2) % 2.4;
    const bent = (at - late + 2.4) % 2.4;
    return t < 2 ? {} : { edge: at < 0.3 ? 1 : at >= 1.2 && at < 1.5 ? -1 : 0, crouch: bent > 0.75 && bent < 1.2 };
  };
  /** The same presses at any moment. */
  const byChance = (seed: number) => {
    const next = random(seed);
    const presses = Array.from({ length: 14 }, () => ({ at: 2 + 14 * next(), way: next() < 0.5 ? 1 : -1, bend: 2 + 14 * next() }));
    return (t: number) => ({
      edge: presses.find(({ at }) => t >= at && t < at + 0.3)?.way ?? 0,
      crouch: presses.some(({ bend }) => t >= bend && t < bend + 0.45),
    });
  };
  for (const wave of [1, 3, 4]) {
    const nothing = energy(wave, () => ({})).height;
    const guesses = [1, 2, 3, 4].map((seed) => energy(wave, byChance(seed)).height);
    const chance = guesses.reduce((a, b) => a + b) / guesses.length;
    for (const late of [-0.1, 0, 0.1]) {
      const pumped = energy(wave, pump(late));
      expect(pumped.whole, `wave ${wave}, ${late} s late`).toBe(true);
      expect(pumped.height, `wave ${wave}, ${late} s late`).toBeGreaterThan(nothing + 0.15);
      expect(pumped.height, `wave ${wave}, ${late} s late`).toBeGreaterThan(chance + 0.1);
    }
  }
});

test('a left mirrors a right', () => {
  const keys = (t: number): Partial<Controls> => ({ edge: t > 1.2 && t < 1.8 ? 1 : t > 2.2 ? -1 : 0, crouch: t > 0.5 && t < 0.9 });
  // Not for longer: the smallest rounding grows, as it does in anything that balances.
  const right = ride(wall(2, 40), 3, keys);
  const left = ride(wall(2, 40, -1), 3, (t) => ({ ...keys(t), edge: -keys(t).edge! }));
  expect(right.mode).toBe('riding');
  expect(left.mode).toBe('riding');
  for (const [i, sign] of [1, 1, -1].entries()) expect(left.boardPos[i]).toBeCloseTo(sign * right.boardPos[i], 5);
});

test('random keys on any wave never break a number', () => {
  const waves = [0, 1, 2, 3, 6, 7].map((seed) => () => makeWave(seed));
  for (const [height, steepest] of [[1, 40], [2, 60], [3, 80]]) waves.push(() => new WallWave({ height, steepest }) as never);
  waves.forEach((wave, i) => {
    const w = on(wave());
    for (const controls of roughRiding(i, 2400)) {
      w.step({ ...neutralControls(), ...controls });
      expect(state(w).every((n) => typeof n !== 'number' || Number.isFinite(n)), `wave ${i}`).toBe(true);
    }
  });
});
