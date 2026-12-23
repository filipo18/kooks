import { expect, test } from 'vitest';
import { ride, ropeOf, world } from './helpers.ts';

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

test.each([[8, 1.1, 1.7], [11, 1.5, 1.5]])('the tow puts in all the rope does to a jumping rider, tipping the body included, at %i m/s', (towSpeed, turn, jump) => {
  const w = world({ tuning: { towSpeed } });
  let towed = 0;
  let pull = 0;
  let along = 0;
  let last = 0;
  const pullRope = w['pullRope'].bind(w);
  // The tow moves its end of the rope along. What that takes up in slack, arms included, never gets to the rider.
  w['pullRope'] = () => {
    const { slack } = ropeOf(w);
    towed += pull * (along + slack - last);
    last = slack;
    pull = pullRope();
    along = (-w['g'][6] * w.towSpeed) / 480;
    return pull;
  };
  let jumps = 0;
  let up = false;
  let tipped = 0;
  ride(w, 15, (t) => ({ edge: Math.floor(t / turn) % 2 ? -1 : 1, crouch: t % jump < 0.4 }), () => {
    if (w.telemetry.airborne && !up) jumps++;
    up = w.telemetry.airborne;
    tipped = Math.max(tipped, Math.hypot(...w.bodyTilt));
  });
  expect(w.mode).toBe('riding');
  expect(w.restarts).toBe(0);
  expect(jumps).toBeGreaterThan(8);
  expect(tipped).toBeGreaterThan(0.15);
  // Out of about 30 kJ.
  expect(Math.abs(w.energy.rope - towed)).toBeLessThan(10);
});
