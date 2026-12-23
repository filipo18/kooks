import { expect, test } from 'vitest';
import { BREAK_IDS, BREAKS, breakOf, waveSeed } from '../src/sim/surf/breaks.ts';
import { waveLike } from '../src/sim/surf/breakWave.ts';
import { makeWave } from '../src/sim/surf/wave.ts';

test('a visit can find every set and direction within its search budget', () => {
  expect(breakOf(2 ** 32 - 1)).toBeNull();
  for (const id of BREAK_IDS) {
    const { sizes, lefts } = BREAKS[id];
    const waves = Array.from({ length: 2000 }, (_, i) => waveLike(waveSeed(id, i + 1)));
    expect(waves.every(({ height }) => sizes.some((size) => Math.abs(size - height) <= 0.07))).toBe(true);
    for (const side of lefts ? [-1, 1] : [1]) {
      for (const size of sizes) expect(waves.some((w) => w.side === side && Math.abs(size - w.height) <= 0.07)).toBe(true);
    }
    expect(waves.filter(({ side }) => side < 0).length / waves.length).toBeCloseTo(lefts, 1);
    for (const n of [0, 2 ** 32 - 1]) {
      const seed = waveSeed(id, n);
      expect(breakOf(seed)).toBe(id);
      const { height, side } = makeWave(seed);
      expect(waveLike(seed)).toEqual({ height, side });
    }
  }
});

test('the Nursery spills without forming a roof anywhere along the wave', () => {
  const { columns, rows, data } = makeWave(waveSeed('nursery', 0)).table;
  let steepest = Infinity;
  for (let row = 0; row < rows; row++) {
    for (let col = 1; col < columns; col++) {
      const i = 4 * (row * columns + col);
      steepest = Math.min(steepest, data[i - 4] - data[i]);
    }
  }
  expect(steepest).toBeGreaterThan(0);
});

test('the Jetty closes fast enough to catch a rider tucked in a barrel', () => {
  const wave = makeWave(waveSeed('jetty', 3));
  expect(wave.peelSpeed(wave.lasts + 4)).toBeGreaterThan(11);
});
