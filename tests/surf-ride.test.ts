import { expect, test } from 'vitest';
import { neutralControls, type Controls } from '../src/sim/controls.ts';
import { makeWave } from '../src/sim/surf/wave.ts';
import { World } from '../src/sim/world.ts';
import { glimpse, KeySurfer, WallWave } from './helpers-surf.ts';
import { ride, roughRiding, state } from './helpers.ts';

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
  for (const [error, least] of [[0.1, 9], [0.15, 8]]) {
    const rides = [0, 1, 2].flatMap((wave) => [1, 2, 3, 4].map((seed) => linked(on(makeWave(wave)), new KeySurfer({ seed, error }), 20)));
    expect(rides.filter((r) => r.seconds === 20 && r.turns >= 6).length, `${error} s off`).toBeGreaterThanOrEqual(least);
  }
});

/** The tightest a turn gets, m, as the speed over how fast the nose comes round for a quarter second, with keys held on flat water. */
function tightest(keys: Partial<Controls>) {
  const w = flat();
  const { n } = w.surfer!;
  const turning: number[] = [];
  let radius = Infinity;
  ride(w, 2.2, (t) => (t > 0.5 ? { edge: 1, ...keys } : {}), (t) => {
    if (t < 0.5) return;
    turning.push(-(w.boardSpin[0] * n[0] + w.boardSpin[1] * n[1] + w.boardSpin[2] * n[2]));
    const last = turning.slice(-30);
    if (last.length === 30) radius = Math.min(radius, w.telemetry.speed / Math.max(0.01, last.reduce((a, b) => a + b) / 30));
  });
  expect(w.mode).toBe('riding');
  return radius;
}

test('an edge alone turns wide, and with Space or off the tail much tighter', () => {
  const [plain, low, tail] = [tightest({}), tightest({ crouch: true }), tightest({ trim: -1 })];
  expect(plain).toBeGreaterThan(5.5);
  expect(plain).toBeLessThan(8);
  for (const hard of [low, tail]) {
    expect(hard).toBeLessThan(0.8 * plain);
    expect(hard).toBeGreaterThan(3);
  }
});

test('hard turns of any length, straight from the line, leave the rider standing', () => {
  for (const hard of [{ trim: -1 }, { crouch: true }]) {
    for (const edge of [1, -1]) {
      for (const seconds of [0.15, 0.3, 0.45, 0.6, 0.8]) {
        for (const seed of [0, 1, 3, 4]) {
          const w = on(makeWave(seed));
          ride(w, 1.2);
          ride(w, seconds + 1.5, (t) => (t < seconds ? { ...hard, edge: edge * w.wave!.side } : {}));
          expect(w.mode, `wave ${seed}, ${JSON.stringify(hard)}, edge ${edge}, ${seconds} s`).toBe('riding');
        }
      }
    }
  }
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

test('Space let go with nothing pressed into the legs is no hop', () => {
  for (const bend of [0.1, 0.3, 0.5]) {
    const w = flat();
    let air = 0;
    ride(w, 1.6, (t) => ({ crouch: t >= 0.8 - bend && t < 0.8 }), () => {
      if (w.telemetry.airborne) air++;
    });
    expect(w.mode).toBe('riding');
    expect(air, `${bend} s`).toBe(0);
  }
});

test('weaving with a push at the start of every drop gains more than nothing, and more than the same push too late', () => {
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
  for (const wave of [1, 3, 4]) {
    const nothing = energy(wave, () => ({})).height;
    const tooLate = energy(wave, pump(0.2)).height;
    for (const late of [-0.1, 0]) {
      const pumped = energy(wave, pump(late));
      expect(pumped.whole, `wave ${wave}, ${late} s late`).toBe(true);
      expect(pumped.height, `wave ${wave}, ${late} s late`).toBeGreaterThan(nothing + 0.1);
      expect(pumped.height, `wave ${wave}, ${late} s late`).toBeGreaterThan(tooLate + 0.1);
    }
  }
});

test('a left mirrors a right', () => {
  const keys = (t: number): Partial<Controls> => ({ edge: t > 1 && t < 1.4 ? 1 : t > 1.6 ? -1 : 0, crouch: t > 0.5 && t < 0.9 });
  // Not for longer: the smallest rounding grows, as it does in anything that balances.
  const right = ride(wall(2, 40), 2, keys);
  const left = ride(wall(2, 40, -1), 2, (t) => ({ ...keys(t), edge: -keys(t).edge! }));
  expect(right.mode).toBe('riding');
  expect(left.mode).toBe('riding');
  for (const [i, sign] of [1, 1, -1].entries()) expect(left.boardPos[i]).toBeCloseTo(sign * right.boardPos[i], 4);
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
