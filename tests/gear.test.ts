import { expect, test } from 'vitest';
import { DEG, dot } from '../src/sim/math.ts';
import { BOARD_IDS, geared, RIDER_IDS } from '../src/sim/surf/gear.ts';
import { makeWave } from '../src/sim/surf/wave.ts';
import { defaultTuning, parseTuning, TUNING } from '../src/sim/tuning.ts';
import { World } from '../src/sim/world.ts';
import { ride } from './helpers.ts';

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

test('all boards grip through a carve and a drive, and each gear turns sooner', () => {
  const wave = makeWave(0);
  for (const rider of RIDER_IDS) {
    for (const board of BOARD_IDS) {
      const start = () => new World({ switches: { surf: true }, wave, tuning: geared(defaultTuning(), rider, board) });
      const who = `${rider} on ${board}`;
      for (const edge of [-1, 1]) {
        for (const crouch of [false, true]) {
          const w = ride(start(), 1.2);
          let slide = 0;
          ride(w, 0.6, () => ({ edge, crouch }), () => {
            slide = Math.max(slide, Math.abs(w.telemetry.slide) / DEG);
          });
          expect(slide, who).toBeLessThan(14);
          expect(w.mode, who).toBe('riding');
        }
      }
      const sixty = (trim: number, crouch: boolean) => {
        const w = ride(start(), 0.35, () => ({ edge: 1 }));
        ride(w, 0.4);
        let turn = 0;
        let time = Infinity;
        ride(w, 1, () => ({ edge: -1, trim, crouch }), (t) => {
          turn += dot(w.boardSpin, w.surfer!.n) / 120;
          if (turn >= 60 * DEG) time = Math.min(time, t);
        });
        return time;
      };
      const carve = sixty(0, false);
      const drive = sixty(0, true);
      const snap = sixty(-1, false);
      expect(carve, who).toBeLessThan(0.9);
      expect(drive, who).toBeLessThan(carve - 0.06);
      expect(snap, who).toBeLessThan(drive - 0.06);
    }
  }
});
