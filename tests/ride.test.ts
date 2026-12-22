import { expect, test } from 'vitest';
import type { Controls } from '../src/sim/controls.ts';
import { cutBack, DEG, NO_ASSISTS, random, ride, ropeOf, world } from './helpers.ts';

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
      'throw the weight forward': (t) => ({ edge: t < after ? side : 0, trim: t < slid ? -1 : t < after ? 1 : 0 }),
    };
    for (const [name, plan] of Object.entries(waysOut)) {
      const w = ride(world({ tuning: { towSpeed } }), after + 2, plan);
      const what = `${name}, after ${slid.toFixed(2)} s`;
      expect(w.crashCause, what).toBeNull();
      expect(w.restarts, what).toBe(0);
    }
  }
});

test.each([
  // Rides in which a rope that snatches throws the rider 2 to 4 times out of 12.
  [5, 36], [8, 1], [11, 58], [14, 26],
])('a slack rope coming tight with the nose along the pull does not throw the rider, at %i m/s', (towSpeed, seed) => {
  const next = random(seed);
  let pulls = 0;
  for (let i = 0; i < 12; i++) {
    const { seconds, plan } = cutBack(next, i % 2 ? 1 : -1);
    const w = world({ tuning: { towSpeed } });
    let fell: string | null = null;
    let slackest = 0;
    let off = Infinity;
    ride(w, seconds, plan, () => {
      fell ??= w.crashCause;
      if (fell) return;
      const rope = ropeOf(w);
      if (w.telemetry.tension === 0) slackest = Math.max(slackest, rope.slack);
      else {
        if (slackest > 0.25) {
          off = rope.off;
          if (off < 40) pulls++;
        }
        slackest = 0;
      }
    });
    // Further off than this the rope pulls from the side, and a fall is fair.
    if (off < 40) expect(fell, `ride ${i}`).toBeNull();
  }
  expect(pulls).toBeGreaterThan(3);
});

test.each([5, 8, 11, 14])('a rope with over 1 m of slack brings the board back up to speed without a yank, at %i m/s', (towSpeed) => {
  const w = world({ tuning: { towSpeed } });
  let slackest = 0;
  let tightAt = Infinity;
  let slowest = Infinity;
  let backAt = Infinity;
  let hardest = 0;
  ride(w, 12, (t) => ({ edge: t < 3 ? -1 : t < 5 ? 1 : 0 }), (t) => {
    const { tension, speed } = w.telemetry;
    if (tightAt === Infinity) {
      if (tension === 0) slackest = Math.max(slackest, ropeOf(w).slack);
      else if (slackest > 1) tightAt = t;
      else slackest = 0;
    }
    if (tightAt === Infinity) return;
    slowest = Math.min(slowest, speed);
    hardest = Math.max(hardest, tension);
    if (speed > 0.95 * towSpeed) backAt = Math.min(backAt, t);
  });
  expect(w.mode).toBe('riding');
  expect(slowest).toBeLessThan(0.7 * towSpeed);
  // The rider weighs 736 N. A steady tow is under 300 N, so this is still a proper pull.
  expect(hardest).toBeGreaterThan(400);
  expect(hardest).toBeLessThan(850);
  expect(backAt - tightAt).toBeLessThan(2.5);
});

test.each([5, 8, 11, 14])('the pull of a slack rope builds up instead of starting in one step, at %i m/s', (towSpeed) => {
  const w = world({ tuning: { towSpeed } });
  const pull: number[] = [];
  let slackest = 0;
  ride(w, 12, (t) => ({ edge: t < 3 ? -1 : t < 5 ? 1 : 0 }), () => {
    const { tension } = w.telemetry;
    if (pull.length || (tension > 0 && slackest > 1)) pull.push(tension);
    else slackest = tension === 0 ? Math.max(slackest, ropeOf(w).slack) : 0;
  });
  const hardest = Math.max(...pull);
  expect(pull[0]).toBeLessThan(40);
  const built = (pull.findIndex((tension) => tension > 0.9 * hardest) - pull.findIndex((tension) => tension > 40)) / 120;
  expect(built).toBeGreaterThan(0.3);
  expect(built).toBeLessThan(1);
});

test.each<[string, number, (t: number) => Partial<Controls>]>([
  ['the rope let go', 0.5, () => ({ release: true })],
  ['the tow slowing down', 1, () => ({ power: -1 })],
  ['the rope slack after a cut back', 5.3, (t) => ({ edge: t < 3 ? -1 : t < 5 ? 1 : 0 })],
])('W puts the nose down with %s', (_, from, plan) => {
  const nose = (trim: number) => {
    const w = world();
    const angles: number[] = [];
    ride(w, from + 2.5, (t) => ({ ...plan(t), trim: t > from ? trim : 0 }), (t) => {
      if (t > from + 0.5 && w.telemetry.tension === 0) angles.push(w.telemetry.pitch * DEG);
    });
    expect(w.mode).toBe('riding');
    expect(angles.length).toBeGreaterThan(120);
    return angles.reduce((sum, angle) => sum + angle) / angles.length;
  };
  expect(nose(1)).toBeLessThan(nose(0) - 1);
});

test.each([11, 14])('letting go of W and a full turn together does not catch the nose, at %i m/s', (towSpeed) => {
  const next = random(4);
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1;
    const from = 0.3 + next();
    const to = from + 0.6 + 1.5 * next();
    const w = ride(world({ tuning: { towSpeed } }), to + 2, (t) => ({ edge: t < to ? side : 0, trim: t > from && t < to ? 1 : 0 }));
    expect(w.crashCause, `W from ${from.toFixed(2)} to ${to.toFixed(2)} s`).toBeNull();
  }
});

test.each([8, 11, 14])('tapping S over and over in a full turn does not throw the rider, at %i m/s', (towSpeed) => {
  for (const from of [0.5, 0.9]) {
    for (const tap of [0.15, 0.2, 0.25, 0.3, 0.35]) {
      const w = world({ tuning: { towSpeed } });
      const pressed = (t: number) => t > from && t < 4 && Math.floor((t - from) / tap) % 2 === 0;
      let widest = 0;
      ride(w, 5.2, (t) => ({ edge: t < 4 ? 1 : 0, trim: pressed(t) ? -1 : 0 }), () => {
        widest = Math.max(widest, Math.abs(w.telemetry.slide) * DEG);
      });
      const what = `${tap} s taps from ${from} s`;
      expect(w.crashCause, what).toBeNull();
      // A tap still does something. A plain turn slips under 5 degrees.
      expect(widest, what).toBeGreaterThan(5);
    }
  }
});

test('S late in a long turn, then the other edge, does not throw the rider', () => {
  for (const turn of [2.2, 2.6, 3, 3.4]) {
    const w = world({ tuning: { towSpeed: 14 } });
    ride(w, turn + 3, (t) => ({ edge: t < turn ? 1 : t < turn + 1.5 ? -1 : 0, trim: t > turn - 0.3 && t < turn + 1.5 ? -1 : 0 }));
    expect(w.crashCause, `after ${turn} s`).toBeNull();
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
  while (w.mode === 'riding' && t++ < 1200) w.step({ edge: 1, trim: 0, steer: 0, power: 0, crouch: false, release: false, restart: false });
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
  w.step({ edge: 0, trim: 0, steer: 0, power: 0, crouch: false, release: false, restart: true });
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
