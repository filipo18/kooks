import { expect, test } from 'vitest';
import { ride, world } from './helpers.ts';

/** Total energy with nothing adding any. It may only go down, beyond a small calculation error. */
function watch(w: ReturnType<typeof world>, seconds: number) {
  let last = w.mechanicalEnergy();
  const start = last;
  let biggestRise = 0;
  let totalRise = 0;
  ride(w, seconds, undefined, () => {
    const now = w.mechanicalEnergy();
    biggestRise = Math.max(biggestRise, now - last);
    totalRise += Math.max(0, now - last);
    last = now;
  });
  return { start, end: last, biggestRise, totalRise };
}

const passive = { passiveLegs: true, neverCrash: true, roped: false } as const;

test('an 8 m/s glide only loses energy', () => {
  const { start, end, biggestRise, totalRise } = watch(world(passive), 20);
  expect(end).toBeLessThan(start - 2000);
  expect(biggestRise).toBeLessThan(0.5);
  expect(totalRise).toBeLessThan(5);
});

test('a board let go under water only loses energy', () => {
  const w = world(passive);
  w.boardPos[1] -= 1;
  w.riderPos[1] -= 1;
  w.boardVel.fill(0);
  w.riderVel.fill(0);
  const { start, end, biggestRise, totalRise } = watch(w, 20);
  expect(end).toBeLessThan(start);
  expect(biggestRise).toBeLessThan(0.5);
  expect(totalRise).toBeLessThan(5);
});

test('normal riding accounts for its energy', () => {
  const w = world();
  ride(w, 20, (t) => ({ edge: [0, 1, -1, 0][Math.floor(t) % 4], crouch: Math.floor(t * 2) % 5 === 4 }));
  expect(w.mode).toBe('riding');
  const { rope, water, error } = w.energy;
  expect(rope).toBeGreaterThan(5000);
  expect(water).toBeLessThan(-5000);
  expect(Math.abs(error)).toBeLessThan(0.02 * rope);
});
