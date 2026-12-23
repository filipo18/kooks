import { expect, test } from 'vitest';
import type { Controls } from '../src/sim/controls.ts';
import { TOW_HEIGHT } from '../src/sim/world.ts';
import { ride, ropeOf, world } from './helpers.ts';

/** Out to one side, a correction back towards the rope, then nothing. */
const correction = (out: number, back: number, side = 1) => (t: number): Partial<Controls> => ({
  edge: t < out ? side : t < out + back ? -side : 0,
});

/** Men hold just under 200 N with a bent arm. Arms being pulled straight hold up to 1.4 times that, here with a bit to spare, N. */
const MOST_BENT = 575;

test.each([
  // Rides that overtake the rope by 0.2 to 0.35 m. Without the arms it hangs slack for 0.8 to 1.4 s.
  [5, 2.5, 0.6], [8, 1.5, 0.8], [8, 2.5, 0.7], [11, 2.5, 0.8],
])('the arms take in a short slack, so the rope stays tight, at %i m/s after %f s out', (towSpeed, out, back) => {
  for (const side of [-1, 1]) {
    const w = world({ tuning: { towSpeed } });
    let nearest = 0;
    let slackest = 0;
    let limp = 0;
    ride(w, out + back + 3, correction(out, back, side), (t) => {
      if (t < out) return;
      const { nearer, slack } = ropeOf(w);
      nearest = Math.max(nearest, nearer);
      slackest = Math.max(slackest, slack);
      if (w.telemetry.tension === 0) limp += 1 / 120;
    });
    expect(w.mode).toBe('riding');
    expect(limp).toBeLessThan(0.25);
    expect(slackest).toBeLessThan(0.06);
    // The arms had something to take in.
    expect(nearest).toBeGreaterThan(0.15);
  }
});

test.each([5, 8, 11, 14])('after a real slack the arms draw in no faster than a person can, and give as the pull comes back, at %i m/s', (towSpeed) => {
  const w = world({ tuning: { towSpeed } });
  let last = 0;
  let fastest = 0;
  let furthest = 0;
  let gaveFrom = 0;
  let straightAt = 0;
  let bent = 0;
  let hardest = 0;
  ride(w, 10, (t) => ({ edge: t < 3 ? -1 : t < 5 ? 1 : 0 }), (t) => {
    const { armsIn } = w;
    const { tension } = w.telemetry;
    fastest = Math.max(fastest, (armsIn - last) * 120);
    furthest = Math.max(furthest, armsIn);
    if (armsIn > 0.5) {
      [gaveFrom, straightAt] = [t, 0];
      bent = Math.max(bent, tension);
    }
    if (gaveFrom && !straightAt) {
      hardest = Math.max(hardest, tension);
      if (armsIn < 0.05) straightAt = t;
    }
    last = armsIn;
  });
  expect(w.mode).toBe('riding');
  expect(furthest).toBeCloseTo(0.55, 2);
  expect(fastest).toBeLessThan(1.5);
  expect(straightAt - gaveFrom).toBeGreaterThan(0.25);
  expect(straightAt - gaveFrom).toBeLessThan(1.5);
  expect(bent).toBeLessThan(MOST_BENT);
  // Firmly, but under what the rider weighs.
  expect(hardest).toBeGreaterThan(200);
  expect(hardest).toBeLessThan(736);
});

test.each([
  // Cut backs held until the board is hard on its edge just as the rope comes tight. Arms that don't give hold over 1000 N.
  [8, 1.7, 4.4],
])('a yank draws the handle out of bent arms, at %i m/s', (towSpeed, turn, back) => {
  const w = world({ tuning: { towSpeed } });
  let bent = 0;
  let straight = 0;
  ride(w, back + 1, (t) => ({ edge: t < turn ? 1 : t < back ? -1 : 0 }), (t) => {
    if (t < turn + 0.5) return;
    if (w.armsIn > 0.5) bent = Math.max(bent, w.telemetry.tension);
    if (w.armsIn < 0.1) straight = Math.max(straight, w.telemetry.tension);
  });
  expect(w.mode).toBe('riding');
  expect(bent).toBeGreaterThan(400);
  expect(bent).toBeLessThan(MOST_BENT);
  // Straight arms take the rest of it.
  expect(straight).toBeGreaterThan(700);
});

test('the arms start to draw in a moment after the pull is gone, not at once', () => {
  const w = ride(world(), 3);
  w.towSpeed = 6;
  expect(ride(w, 0.1).armsIn).toBeLessThan(0.01);
  expect(ride(w, 0.3).armsIn).toBeGreaterThan(0.15);
});

test('the arms take energy out of the pull, and all of it is accounted for', () => {
  const w = world();
  let towed = 0;
  let soaked = 0;
  let last = w.armsIn;
  ride(w, 20, (t) => ({ edge: Math.floor(t / 1.1) % 2 ? -1 : 1 }), () => {
    const along = w.towX - w.riderPos[0];
    const { tension } = w.telemetry;
    // A tight rope passes on everything the tow puts in.
    towed += (tension * w.towSpeed * along) / Math.hypot(along, TOW_HEIGHT - w.riderPos[1], w.riderPos[2]) / 120;
    soaked += tension * (last - w.armsIn);
    last = w.armsIn;
  });
  expect(w.mode).toBe('riding');
  const { rope, arms, error } = w.energy;
  expect(soaked).toBeGreaterThan(100);
  expect(Math.abs(arms + soaked)).toBeLessThan(0.1 * soaked);
  expect(Math.abs(rope - towed)).toBeLessThan(0.01 * towed);
  expect(Math.abs(error)).toBeLessThan(1);
});

test('a steady pull holds the arms out, and letting go, falling and restarting put them back there', () => {
  const drawnIn = () => {
    const w = ride(world(), 4.5, correction(2.5, 1.3));
    expect(w.armsIn).toBeGreaterThan(0.4);
    return w;
  };
  const keys = (w: ReturnType<typeof world>, controls: Partial<Controls>) => ride(w, 1 / 120, () => controls);
  expect(ride(world(), 5).armsIn).toBeLessThan(0.01);
  expect(keys(drawnIn(), { release: true }).armsIn).toBe(0);
  expect(keys(drawnIn(), { restart: true }).armsIn).toBeLessThan(0.01);
  const fallen = drawnIn();
  fallen.crash('fell in');
  expect(fallen.armsIn).toBe(0);
});

test('a kite pulls on the harness and leaves the arms alone', () => {
  const w = world({ switches: { kite: true } });
  let furthest = 0;
  ride(w, 4, correction(2, 1), () => {
    furthest = Math.max(furthest, w.armsIn);
  });
  expect(furthest).toBe(0);
});
