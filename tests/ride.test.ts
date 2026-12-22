import { expect, test } from 'vitest';
import { DEG, NO_ASSISTS, ride, world } from './helpers.ts';

test('with no assists and no input, the rider planes steadily for 30 seconds', () => {
  const w = world({ assists: NO_ASSISTS });
  // A nudge, so a wobble would have something to grow from.
  w.boardSpin[0] = 0.5;
  const swing = [0, 0, 0];
  ride(w, 30, undefined, (t) => {
    const third = Math.min(2, Math.floor(t / 10));
    swing[third] = Math.max(swing[third], Math.abs(w.telemetry.bank) * DEG, Math.abs(w.telemetry.lean) * DEG);
  });
  expect(w.mode).toBe('riding');
  expect(w.telemetry.speed).toBeCloseTo(8, 1);
  expect(swing[1]).toBeLessThan(swing[0]);
  expect(swing[2]).toBeLessThan(0.5);
});

test('left and right turn opposite ways by the same amount', () => {
  const [left, right] = [-1, 1].map((edge) => ride(world(), 1.5, () => ({ edge })));
  expect(right.boardPos[2]).toBeGreaterThan(0.5);
  expect(left.boardPos[2]).toBeCloseTo(-right.boardPos[2], 6);
  expect(left.telemetry.turnRate).toBeCloseTo(-right.telemetry.turnRate, 6);
  expect(left.boardPos[0]).toBeCloseTo(right.boardPos[0], 6);
});

test('a plain edge holds, a harder one breaks the tail loose, and easing off brings it back', () => {
  const letsGoAt = world().tuning.finPeakAngle;
  let widest = 0;
  const watch = (w: ReturnType<typeof world>) => () => {
    widest = Math.max(widest, Math.abs(w.telemetry.tailSlide) * DEG);
  };
  const plain = world();
  ride(plain, 2, () => ({ edge: 1 }), watch(plain));
  expect(plain.mode).toBe('riding');
  expect(widest).toBeLessThan(letsGoAt * 0.8);

  // Unweight the board, then throw the back foot into the edge.
  widest = 0;
  const hard = world();
  ride(hard, 1.3, (t) => (t < 0.35 ? { crouch: true } : { edge: 1, trim: -1 }), watch(hard));
  expect(widest).toBeGreaterThan(letsGoAt * 2);
  ride(hard, 2);
  expect(hard.mode).toBe('riding');
  widest = 0;
  ride(hard, 1, undefined, watch(hard));
  expect(widest).toBeLessThan(letsGoAt * 0.5);
});

test('letting go of the rope brings the rider to a stop without a crash', () => {
  const w = world();
  ride(w, 10, () => ({ release: true }));
  expect(Math.hypot(w.riderVel[0], w.riderVel[2])).toBeLessThan(0.5);
  expect(w.mode).toBe('swimming');
  expect(w.crashCause).toBeNull();
});

test('a timed crouch and release gets airborne, and doing nothing does not', () => {
  const highest = (plan?: Parameters<typeof ride>[2]) => {
    const w = world();
    let best = -1;
    ride(w, 3, plan, () => (best = Math.max(best, w.telemetry.clearance)));
    expect(w.mode).toBe('riding');
    return best;
  };
  expect(highest((t) => ({ crouch: t < 0.5 }))).toBeGreaterThan(0.1);
  expect(highest()).toBeLessThan(0);
});

test('leaning much too far crashes, frees the feet and rope, and restarts clean', () => {
  const w = world({ assists: NO_ASSISTS, tuning: { maxLean: 70 } });
  let t = 0;
  while (w.mode === 'riding' && t++ < 1200) w.step({ edge: 1, trim: 0, power: 0, crouch: false, release: false, restart: false });
  expect(w.mode).toBe('crashed');
  expect(w.roped).toBe(false);
  expect(w.tumble).not.toBeNull();
  // Left alone, it restarts by itself after 3 seconds.
  ride(w, 2.9);
  expect(w.mode).toBe('crashed');
  ride(w, 0.2);
  expect(w.mode).toBe('riding');
  ride(w, 5);
  expect(w.mode).toBe('riding');
  expect(w.telemetry.speed).toBeCloseTo(8, 1);
  expect(w.telemetry.tension).toBeGreaterThan(50);
});

test('the restart key works at any moment', () => {
  const w = world();
  ride(w, 1.2, () => ({ edge: 1 }));
  w.step({ edge: 0, trim: 0, power: 0, crouch: false, release: false, restart: true });
  expect(w.mode).toBe('riding');
  expect(w.telemetry.lean).toBeCloseTo(0, 3);
  expect(w.telemetry.speed).toBeCloseTo(8, 1);
});

test('twice as many sample points barely changes the ride', () => {
  const plan = (t: number) => ({ edge: t < 1 ? 0 : t < 2.2 ? 1 : 0 });
  const measure = (stations: number, across: number) => {
    const w = world({ stations, across });
    const pull = ride(w, 1).telemetry.tension;
    let turn = 0;
    let lean = 0;
    ride(w, 3, (t) => plan(t + 1), () => {
      turn = Math.max(turn, w.telemetry.turnRate);
      lean = Math.max(lean, w.telemetry.lean);
    });
    return { pull, turn, lean, z: w.boardPos[2], pitch: w.telemetry.pitch };
  };
  const [few, many] = [measure(10, 3), measure(20, 3)];
  for (const key of ['pull', 'turn', 'lean', 'z'] as const) {
    expect(Math.abs(many[key] / few[key] - 1), key).toBeLessThan(0.15);
  }
});

test('a crouch, an edge and a weight shift all at once is survivable', () => {
  const w = world();
  ride(w, 1.5, () => ({ edge: 1, trim: 1, crouch: true, power: 1 }));
  expect(w.mode).toBe('riding');
});
