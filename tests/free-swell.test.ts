import { expect, test } from 'vitest';
import { fallsTurning, random, world } from './helpers.ts';

const swell = { waves: true };

test.each([['alone', false], ['and S', true]])('with no rope, turns with an edge %s hold on the default swell', (_, back) => {
  const next = random(1);
  for (let i = 0; i < 12; i++) {
    const [start, from] = [1 + 3 * next(), next()];
    const w = world({ seed: i, switches: swell, tuning: { towSpeed: i % 4 < 2 ? 11 : 14 } });
    expect(fallsTurning(w, start, 5, i % 2 ? 1 : -1, (t) => back && t >= from), `ride ${i}`).toBe(false);
  }
});

test.each([11, 14])('tapping S in a turn with no rope on the default swell seldom throws the rider, at %i m/s', (towSpeed) => {
  const next = random(1);
  let falls = 0;
  for (let i = 0; i < 20; i++) {
    const [start, from, every, tap] = [1 + 3 * next(), next(), 0.3 + 0.6 * next(), 0.1 + 0.3 * next()];
    const w = world({ seed: i, switches: swell, tuning: { towSpeed } });
    if (fallsTurning(w, start, 4.5, i % 2 ? 1 : -1, (t) => t >= from && (t - from) % every < tap)) falls++;
  }
  // Over many more rides, about 1 in 40 falls.
  expect(falls).toBeLessThan(3);
});
