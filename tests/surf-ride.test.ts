import { emptySample } from '../src/sim/water.ts';
import { expect, test } from 'vitest';
import { neutralControls, type Controls } from '../src/sim/controls.ts';
import { DEG, dot } from '../src/sim/math.ts';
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

// A turn lasts about a second on the face. Holding the rail for 1.7 s in flat water measures a stall.
function turn(seed: number, way: number, keys: Partial<Controls>) {
  const w = on(makeWave(seed));
  const edge = way * w.wave!.side;
  ride(w, 0.35, () => ({ edge: -edge }));
  ride(w, 0.4);
  const rates: number[] = [];
  let radius = Infinity;
  let start = Infinity;
  let angle = 0;
  let most = 0;
  let slip = 0;
  ride(w, 1, () => ({ edge, ...keys }), (t) => {
    const rate = -edge * dot(w.boardSpin, w.surfer!.n);
    if (rate > 30 * DEG) start = Math.min(start, t);
    angle += rate / 120;
    most = Math.max(most, angle);
    slip = Math.max(slip, Math.abs(w.telemetry.slide));
    rates.push(rate);
    const last = rates.slice(-30);
    if (last.length === 30) radius = Math.min(radius, w.telemetry.speed / Math.max(0.01, last.reduce((a, b) => a + b) / 30));
  });
  ride(w, 1);
  expect(w.mode).toBe('riding');
  expect(start).toBeLessThan(0.15);
  return { radius, degrees: most / DEG, slip: slip / DEG };
}

test('the nose comes round promptly in three distinct arcs, with the most slide off the tail', () => {
  for (const seed of [0, 4]) {
    for (const way of [1, -1]) {
      const plain = turn(seed, way, {});
      const drive = turn(seed, way, { crouch: true });
      const snap = turn(seed, way, { trim: -1 });
      expect(plain.radius).toBeGreaterThan(4.3);
      expect(plain.radius).toBeLessThan(6.3);
      expect(drive.radius).toBeGreaterThan(3);
      expect(drive.radius).toBeLessThan(4.6);
      expect(snap.radius).toBeGreaterThan(1.8);
      expect(snap.radius).toBeLessThan(3.2);
      expect(snap.slip).toBeGreaterThan(drive.slip + 10);
      expect(drive.degrees).toBeGreaterThan(80);
      expect(snap.degrees).toBeGreaterThan(95);
    }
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

test('weight forward speeds up the line and weight on the tail stalls the board', () => {
  const after = (trim: number) => {
    const w = on(makeWave(1));
    ride(w, 3);
    ride(w, 2, () => ({ trim }));
    expect(w.mode).toBe('riding');
    return w.telemetry.speed;
  };
  const neutral = after(0);
  expect(after(-1)).toBeLessThan(neutral - 0.5);
  expect(after(1)).toBeGreaterThan(neutral + 0.2);
});

test('off the water the feet can spin the board but cannot turn the pair', () => {
  const w = flat();
  w.boardPos[1] += 3;
  w.riderPos[1] += 3;
  w.boardVel[2] = w.riderVel[2] = 0;
  ride(w, 0.2, () => ({ edge: 1, trim: -1 }));
  expect(w.telemetry.airborne).toBe(true);
  expect(Math.abs(dot(w.boardSpin, w.surfer!.n))).toBeGreaterThan(1);
  const { boardMass, riderMass } = w.tuning;
  // Only the air on the rider can change sideways momentum here.
  const momentum = boardMass * w.boardVel[2] + riderMass * w.riderVel[2];
  expect(Math.abs(momentum)).toBeLessThan(0.2);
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

// The legs now load as the board drops and extend on the climb. No steering is needed to pump.
test('a full stroke gains speed down the line, mashing Space does not', () => {
  for (const seed of [1, 3, 4]) {
    const distance = (period: number) => {
      const w = on(makeWave(seed));
      ride(w, 2);
      const from = w.riderPos[2];
      ride(w, 8, (t) => ({ crouch: period > 0 && t % period < period * 0.45 }));
      expect(w.mode).toBe('riding');
      return w.wave!.side * (w.riderPos[2] - from);
    };
    const coast = distance(0);
    expect(distance(1.2)).toBeGreaterThan(coast + 2);
    expect(distance(0.3)).toBeLessThan(coast + 1);
  }
});

test('extending out of a loaded turn carries more energy than staying low', () => {
  const out = (seed: number, release: boolean) => {
    const w = on(makeWave(seed));
    const edge = w.wave!.side;
    ride(w, 0.35, () => ({ edge: -edge }));
    ride(w, 0.4);
    ride(w, 0.6, () => ({ edge, crouch: true }));
    ride(w, 0.5, (t) => ({ edge: t < 0.15 ? edge : 0, crouch: !release }));
    expect(w.mode).toBe('riding');
    return w.riderPos[1] + dot(w.riderVel, w.riderVel) / 19.62;
  };
  for (const seed of [0, 1, 3, 4]) expect(out(seed, true) - out(seed, false)).toBeGreaterThan(0.3);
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

test('plain and crouched turns redirect travel without throwing the tail out', () => {
  for (const seed of [0, 1, 3, 4]) {
    const wave = makeWave(seed);
    for (const edge of [-1, 1]) {
      for (const crouch of [false, true]) {
        const w = on(wave);
        ride(w, 1.2);
        const heading = () => Math.atan2(w.boardVel[2], w.boardVel[0]);
        const start = heading();
        let slide = 0;
        ride(w, 0.6, () => ({ edge, crouch }), () => {
          slide = Math.max(slide, Math.abs(w.telemetry.slide));
        });
        expect(slide / DEG).toBeLessThan(14);
        expect(edge * (heading() - start) / DEG).toBeGreaterThan(30);
        let release = 0;
        ride(w, 0.6, () => ({}), () => {
          release = Math.max(release, Math.abs(w.telemetry.slide));
        });
        expect(release / DEG).toBeLessThan(18);
        expect(Math.abs(w.telemetry.slide) / DEG).toBeLessThan(12);
        expect(w.mode).toBe('riding');
      }
    }
  }
});

test('a stopped surfer sinks into a swim away from the breaking lip', () => {
  const w = flat();
  w.boardVel.fill(0);
  w.riderVel.fill(0);
  for (let i = 0; i < 240 && w.mode === 'riding'; i++) w.step(neutralControls());
  expect(w.mode).toBe('swimming');
  expect(w.crashCause).toBeNull();
  const hips = emptySample();
  w.water.sample(...w.riderPos, w.time, hips);
  expect(hips.depth).toBeGreaterThan(0);
});
