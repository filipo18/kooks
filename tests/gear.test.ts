import { expect, test } from 'vitest';
import { BOARD_IDS, geared, RIDER_IDS } from '../src/sim/surf/gear.ts';
import { defaultTuning, parseTuning, TUNING } from '../src/sim/tuning.ts';

test('gear leaves the original settings alone and fits in a recording', () => {
  const base = defaultTuning();
  expect(geared(base, 'maya', 'shortboard')).toEqual(base);
  for (const rider of RIDER_IDS) {
    for (const board of BOARD_IDS) {
      const tuning = geared(base, rider, board);
      expect(parseTuning(JSON.stringify(tuning))).toEqual(tuning);
      expect(tuning.snapRadius).toBeLessThan(tuning.driveRadius);
      expect(tuning.driveRadius).toBeLessThan(tuning.carveRadius);
    }
  }
  expect(base).toEqual(defaultTuning());
  const high = { ...base, surfLaunch: TUNING.surfLaunch.max };
  expect(geared(high, 'noa', 'fish').surfLaunch).toBe(high.surfLaunch);
});
