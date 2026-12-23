import { expect, test } from 'vitest';
import { TOW_HEIGHT } from '../src/sim/world.ts';
import { NO_ASSISTS, roughRiding, state, world } from './helpers.ts';

// The same ten minutes of random keys as on flat water, on a 2 m swell.
test.each([[1, {}], [2, {}], [3, {}], [4, {}], [5, NO_ASSISTS]] as const)('two rough minutes on a 2 m swell stay sane, seed %i', (seed, assists) => {
  const w = world({ seed, assists, switches: { waves: true }, tuning: { swellHeight: 2 } });
  let fastest = 0;
  let stretch = 0;
  let riding = 0;
  let sane = true;
  for (const controls of roughRiding(seed, 120 * 120)) {
    w.step(controls);
    if (w.mode !== 'riding') {
      w.restart();
      continue;
    }
    riding++;
    // A broken number spreads and never mends, so looking now and then is enough.
    if (w.tick % 20 === 0) sane &&= state(w).every((v) => typeof v !== 'number' || Number.isFinite(v));
    fastest = Math.max(fastest, Math.hypot(...w.boardVel), Math.hypot(...w.riderVel));
    stretch = Math.max(stretch, Math.hypot(w.riderPos[0] - w.towX, w.riderPos[1] - TOW_HEIGHT, w.riderPos[2]) / w.tuning.ropeLength - 1);
  }
  expect(sane).toBe(true);
  expect(fastest).toBeLessThan(25);
  expect(stretch).toBeLessThan(0.01);
  expect(riding).toBeGreaterThan(120 * 120 * 0.95);
}, 60000);
