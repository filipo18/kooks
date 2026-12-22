import { expect, test } from 'vitest';
import { TOW_HEIGHT } from '../src/sim/world.ts';
import { NO_ASSISTS, roughRiding, state, world } from './helpers.ts';

// Ten simulated minutes in all, split up so they can be blamed on a seed.
for (const [seed, assists] of [[1, {}], [2, {}], [3, {}], [4, {}], [5, NO_ASSISTS]] as const) {
  test(`two rough minutes stay sane, seed ${seed}${assists === NO_ASSISTS ? ', no assists' : ''}`, () => {
    const w = world({ assists });
    let fastest = 0;
    let stretch = 0;
    let riding = 0;
    for (const controls of roughRiding(seed, 120 * 120)) {
      w.step(controls);
      if (w.mode !== 'riding') {
        w.restart();
        continue;
      }
      riding++;
      const numbers = state(w).filter((v) => typeof v === 'number');
      if (!numbers.every(Number.isFinite)) throw new Error(`Broken number at step ${w.tick}`);
      fastest = Math.max(fastest, Math.hypot(...w.boardVel), Math.hypot(...w.riderVel));
      const rope = Math.hypot(w.riderPos[0] - w.towX, w.riderPos[1] - TOW_HEIGHT, w.riderPos[2]);
      stretch = Math.max(stretch, rope / w.tuning.ropeLength - 1);
    }
    expect(fastest).toBeLessThan(25);
    expect(stretch).toBeLessThan(0.01);
    expect(riding).toBeGreaterThan(120 * 120 * 0.95);
  });
}
