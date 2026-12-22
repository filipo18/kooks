import { expect, test } from 'vitest';
import type { Controls } from '../src/sim/controls.ts';
import { DEG, NO_ASSISTS, random, ride, world } from './helpers.ts';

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

test('a plain edge holds', () => {
  const w = world();
  let widest = 0;
  ride(w, 2, () => ({ edge: 1 }), () => {
    widest = Math.max(widest, Math.abs(w.telemetry.tailSlide) * DEG);
  });
  expect(w.mode).toBe('riding');
  expect(widest).toBeLessThan(w.tuning.finPeakAngle * 0.8);
});

test.each([
  ['from a straight run', 8, 0], ['from a straight run', 11, 0], ['from a straight run', 14, 0],
  ['in the middle of a turn', 8, 0.9], ['in the middle of a turn', 11, 0.9],
])('weight back on an edge slides the tail without a hop, %s at %i m/s', (_, towSpeed, turnFirst) => {
  for (const side of [-1, 1]) {
    const w = world({ tuning: { towSpeed } });
    ride(w, 1);
    ride(w, turnFirst, () => ({ edge: side }));

    let narrowest = Infinity;
    let widest = 0;
    let highest = -Infinity;
    ride(w, 3, () => ({ edge: side, trim: -1 }), (t) => {
      const slide = Math.abs(w.telemetry.slide) * DEG;
      widest = Math.max(widest, slide);
      highest = Math.max(highest, w.telemetry.clearance);
      if (t > 1) narrowest = Math.min(narrowest, slide);
    });
    expect(w.mode).toBe('riding');
    expect(highest).toBeLessThan(0);
    expect(narrowest).toBeGreaterThan(20);
    expect(widest).toBeLessThan(60);

    ride(w, 1);
    let left = 0;
    ride(w, 1, undefined, () => {
      left = Math.max(left, Math.abs(w.telemetry.slide) * DEG);
    });
    expect(w.mode).toBe('riding');
    expect(left).toBeLessThan(8);
  }
});

test.each([8, 11, 14])('coming out of a slide does not crash, at %i m/s', (towSpeed) => {
  const next = random(4);
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1;
    const slid = 0.6 + next();
    const after = slid + 0.8 + next();
    const waysOut: Record<string, (t: number) => Partial<Controls>> = {
      'let go of S first': (t) => ({ edge: t < after ? side : 0, trim: t < slid ? -1 : 0 }),
      'let go of the edge first': (t) => ({ edge: t < slid ? side : 0, trim: t < after ? -1 : 0 }),
      'swap edges': (t) => ({ edge: t < slid ? side : t < after ? -side : 0, trim: t < after ? -1 : 0 }),
      'let go of the rope': (t) => ({ edge: t < slid ? side : 0, trim: t < slid ? -1 : 0, release: t >= slid }),
    };
    // At full speed, weight forward out of a hard turn can catch the nose, slide or no slide.
    if (towSpeed < 14) {
      waysOut['throw the weight forward'] = (t) => ({ edge: t < after ? side : 0, trim: t < slid ? -1 : t < after ? 1 : 0 });
    }
    for (const [name, plan] of Object.entries(waysOut)) {
      const w = ride(world({ tuning: { towSpeed } }), after + 2, plan);
      const what = `${name}, after ${slid.toFixed(2)} s`;
      expect(w.crashCause, what).toBeNull();
      expect(w.restarts, what).toBe(0);
    }
  }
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
