import { expect, test } from 'vitest';
import type { Controls } from '../src/sim/controls.ts';
import { cutBack, DEG, fallsTurning, freeTurn, noseOf, NO_ASSISTS, random, ride, ropeOf, turned, world } from './helpers.ts';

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
  [5, 24], [8, 1], [11, 58], [14, 26],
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
  // Leaning home while it builds puts the peak a little later.
  expect(built).toBeLessThan(1.2);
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

test.each([5, 6.5, 8])('W held while cutting back on a slack rope does not throw the rider, at %f m/s', (towSpeed) => {
  const next = random(4);
  for (let i = 0; i < 12; i++) {
    const side = i % 2 ? 1 : -1;
    const turn = 1 + 3 * next();
    const back = turn + 0.8 + 2.4 * next();
    const w = ride(world({ tuning: { towSpeed } }), back + 2, (t) => (t < turn ? { edge: side } : t < back ? { edge: -side, trim: 1 } : {}));
    expect(w.crashCause, `cut back from ${turn.toFixed(2)} to ${back.toFixed(2)} s`).toBeNull();
    expect(w.restarts).toBe(0);
  }
});

test.each([5, 8, 11, 14])('weight back with no edge slows a free board, from %i m/s', (towSpeed) => {
  const speedAfter = (trim: number) => {
    const w = world({ tuning: { towSpeed } });
    ride(w, 1);
    ride(w, 1.5, () => ({ release: true, trim }));
    expect(w.mode).toBe('riding');
    return Math.hypot(w.riderVel[0], w.riderVel[2]);
  };
  expect(speedAfter(-1)).toBeLessThan(speedAfter(0) - 0.6);
});

test('weight back on the way to the rope leaves less of it slack', () => {
  const slackWith = (trim: number) => {
    const next = random(11);
    let total = 0;
    for (let i = 0; i < 10; i++) {
      const side = i % 2 ? 1 : -1;
      const out = 1.2 + 2 * next();
      const back = out + 0.6 + 1.2 * next();
      const w = world();
      let slackest = 0;
      ride(w, back + 3, (t) => ({ edge: t < out ? side : t < back ? -side : 0, trim: t > back ? trim : 0 }), (t) => {
        if (t > out) slackest = Math.max(slackest, ropeOf(w).slack);
      });
      expect(w.mode, `ride ${i}`).toBe('riding');
      expect(w.restarts, `ride ${i}`).toBe(0);
      total += slackest;
    }
    return total;
  };
  expect(slackWith(-1)).toBeLessThan(0.85 * slackWith(0));
});

test.each([8, 11, 14])('weight back in the air after a jump still lands, at %i m/s', (towSpeed) => {
  for (const from of [0.4, 0.5, 0.6, 0.7]) {
    const w = world({ tuning: { towSpeed } });
    ride(w, 3, (t) => ({ crouch: t < 0.4, trim: t > from ? -1 : 0 }));
    expect(w.mode, `S from ${from} s`).toBe('riding');
    expect(w.restarts, `S from ${from} s`).toBe(0);
  }
});

test.each([11, 14])('weight back just after a turn rides on, at %i m/s', (towSpeed) => {
  const w = world({ tuning: { towSpeed } });
  ride(w, 7.7, (t) => ({ edge: t < 2 ? -1 : t < 5 ? 1 : 0, trim: t > 5.2 ? -1 : 0 }));
  expect(w.mode).toBe('riding');
  expect(w.restarts).toBe(0);
});

// Leaning home in full while braking throws the rider in each of these.
test.each([[1.9, 3.8, 3.8, 5.9], [2.6, 4, 3.1, 7.7], [2.5, 3.4, 2.2, 6.8]])('weight kept back all the way home and into the next turn holds: turn %f s, back until %f, S from %f, next edge at %f', (turn, back, from, next) => {
  const w = world({ tuning: { towSpeed: 14 } });
  ride(w, 12, (t) => ({ edge: t < turn ? 1 : t < back ? -1 : t > next && t < next + 0.5 ? -1 : 0, trim: t > from ? -1 : 0 }));
  expect(w.mode).toBe('riding');
  expect(w.restarts).toBe(0);
});

test.each([[8, 3], [11, 3], [14, 1.5]])('weight kept back when a slide ends waits for the body to unwind, at %i m/s after %f s', (towSpeed, slide) => {
  const w = world({ tuning: { towSpeed } });
  ride(w, 3 + slide + 2.5, (t) => ({ edge: t < 3 ? -1 : t < 3 + slide ? 1 : 0, trim: t > 3 ? -1 : 0 }));
  expect(w.mode).toBe('riding');
  expect(w.restarts).toBe(0);
});

test.each([[8, 2], [11, 2], [14, 1]])('weight back holds on a swell, at %i m/s on %i m', (towSpeed, swellHeight) => {
  for (const seed of [2, 3, 4]) {
    const w = world({ seed, switches: { waves: true }, tuning: { towSpeed, swellHeight } });
    ride(w, 1.7);
    ride(w, 0.6, () => ({ edge: seed % 2 ? 1 : -1 }));
    ride(w, 15, () => ({ trim: -1 }));
    expect(w.mode, `sea ${seed}`).toBe('riding');
    expect(w.restarts, `sea ${seed}`).toBe(0);
  }
});

test.each([[5, 1.4], [6.5, 1.35], [8, 1.2], [11, 1], [14, 1]])('weight back behind a tight rope at %s m/s rides on, and pulls at least %s times as hard', (towSpeed, harder) => {
  const w = world({ tuning: { towSpeed } });
  const before = ride(w, 1).telemetry.tension;
  // A nudge, so a drift to one side would have something to grow from.
  ride(w, 0.25, () => ({ edge: 0.6 }));
  ride(w, 1);
  let loosest = Infinity;
  let highest = -Infinity;
  let pull = 0;
  ride(w, 14, () => ({ trim: -1 }), (t) => {
    loosest = Math.min(loosest, w.telemetry.tension);
    highest = Math.max(highest, w.telemetry.clearance);
    if (t >= 4) pull += w.telemetry.tension / 1200;
  });
  expect(w.mode).toBe('riding');
  expect(w.restarts).toBe(0);
  expect(loosest).toBeGreaterThan(0);
  expect(highest).toBeLessThan(0);
  expect(pull).toBeGreaterThan(harder * before);
  ride(w, 2);
  expect(w.mode).toBe('riding');
  expect(Math.abs(w.telemetry.speed / towSpeed - 1)).toBeLessThan(0.05);
  expect(Math.abs(w.telemetry.tension / before - 1)).toBeLessThan(0.1);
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

test.each([[8, 145], [11, 195], [14, 230]])('with no rope, an edge alone keeps turning as the board slows, from %i m/s', (towSpeed, least) => {
  for (const side of [-1, 1]) {
    const turn = freeTurn(towSpeed, () => ({ edge: side }));
    expect(turn.fell).toBeNull();
    expect(turn.all).toBeGreaterThan(least);
  }
});

test.each([
  [8, 145, 2.3], [11, 195, 2.3], [14, 235, 3],
])('with speed and no rope, S and an edge turn the board right round, at %i m/s', (towSpeed, least, soon) => {
  const edgeOnly = freeTurn(towSpeed, () => ({ edge: 1 }));
  for (const side of [-1, 1]) {
    for (const from of [0, 0.3, 1]) {
      const turn = freeTurn(towSpeed, (t) => ({ edge: side, trim: t >= from ? -1 : 0 }));
      const what = `side ${side}, S after ${from} s`;
      expect(turn.fell, what).toBeNull();
      expect(turn.all, what).toBeGreaterThan(least);
      // S uses up the speed sooner, so the board comes round a little less than with an edge alone. The rider hardly does.
      expect(turn.all, what).toBeGreaterThan(edgeOnly.all * 0.94);
      expect(turn.rider, what).toBeGreaterThan(edgeOnly.rider * 0.97);
      expect(turn.quarter, what).toBeLessThan(soon);
      expect(turn.quarter, what).toBeLessThan(edgeOnly.quarter);
    }
  }
});

test.each([5, 6, 7])('S and an edge pressed together in a slow turn with no rope turn the rider, not just the board, at %i m/s', (towSpeed) => {
  const edgeOnly = freeTurn(towSpeed, () => ({ edge: 1 }));
  for (const side of [-1, 1]) {
    for (const from of [0, 0.3]) {
      const turn = freeTurn(towSpeed, (t) => ({ edge: side, trim: t >= from ? -1 : 0 }));
      const what = `side ${side}, S after ${from} s`;
      expect(turn.fell, what).toBeNull();
      expect(turn.rider, what).toBeGreaterThan(edgeOnly.rider);
    }
  }
});

test.each([5, 6.5])('tapping S in a slow turn with no rope does not throw the rider, at %f m/s', (towSpeed) => {
  const next = random(towSpeed * 100 + 3);
  for (let i = 0; i < 40; i++) {
    const [every, tap, from, start] = [0.3 + 0.6 * next(), 0.1 + 0.3 * next(), next(), 1 + next()];
    const w = world({ tuning: { towSpeed } });
    expect(fallsTurning(w, start, 3.2, i % 2 ? 1 : -1, (t) => (t + from) % every < tap), `ride ${i}`).toBe(false);
  }
});

test.each([[11, 325], [14, 360]])('S late in a turn with no rope spins the board, from %i m/s', (towSpeed, least) => {
  for (const side of [-1, 1]) {
    const w = ride(world({ tuning: { towSpeed } }), 1);
    const nose = turned();
    let round = 0;
    let from = 0;
    let since = -1;
    let swung = 0;
    ride(w, 7, () => ({ release: true, edge: side, trim: since >= 0 ? -1 : 0 }), () => {
      round = Math.max(round, side * nose(...noseOf(w)));
      if (since < 0 && w.telemetry.speed > 3.9) return;
      if (since < 0) {
        from = round;
        since = 0;
      }
      since += 1 / 120;
      if (since < 0.8) swung = round - from;
    });
    expect(w.crashCause).toBeNull();
    expect(swung).toBeGreaterThan(90);
    expect(round).toBeGreaterThan(least);
    // It takes the last of the speed. With no rope the rider ends up in the water.
    expect(w.mode).toBe('swimming');
  }
});

test('letting go of the keys after a half turn lets the board run straight on, back the way it came', () => {
  const w = ride(world({ tuning: { towSpeed: 14 } }), 1);
  const path = turned();
  let all = 0;
  let turning = true;
  let since = 0;
  ride(w, 5, () => ({ release: true, edge: turning ? 1 : 0, trim: turning ? -1 : 0 }), () => {
    if (w.telemetry.speed < 1.5) return;
    all = path(w.boardVel[0], w.boardVel[2]);
    turning &&= all < 170;
    if (turning) return;
    since += 1 / 120;
    if (since < 0.9) return;
    expect(Math.abs(w.telemetry.slide) * DEG).toBeLessThan(10);
    expect(Math.abs(all - 180)).toBeLessThan(25);
  });
  expect(since).toBeGreaterThan(1);
  expect(w.crashCause).toBeNull();
});

/** Turns hard to one side, lets go, and watches the way back. Metres are towards the side they went to. */
function wayBack(towSpeed: number, side: number, held: number, assists = {}) {
  const w = world({ tuning: { towSpeed }, assists });
  const back = { behindAt: Infinity, past: 0, settledAt: 0, lean: 0, rocking: 0, slack: 0 };
  let last = 0;
  ride(w, held + 11, (t) => ({ edge: t < held ? side : 0 }), (t) => {
    const after = t - held;
    if (after < 0.7) return;
    const out = w.riderPos[2] * side;
    if (out < 1) back.behindAt = Math.min(back.behindAt, after);
    back.past = Math.max(back.past, -out);
    if (Math.abs(out) > 1.5) back.settledAt = after;
    const lean = w.telemetry.lean * DEG;
    back.lean = Math.max(back.lean, Math.abs(lean));
    if (after > 0.8) back.rocking += Math.abs(lean - last);
    last = lean;
    back.slack = Math.max(back.slack, ropeOf(w).slack);
  });
  expect(w.mode).toBe('riding');
  expect(w.restarts).toBe(0);
  return back;
}

test.each([
  // Wider and slower takes longer: the board has to lose its speed first, or it would outrun the rope.
  [5, 1.5, 5.7], [8, 1.5, 7], [8, 2.5, 8.8], [11, 2.5, 7.4], [14, 2.5, 6.5],
])('with the keys let go, the rider comes back behind the rope and stays there, at %i m/s after %f s', (towSpeed, held, soon) => {
  for (const side of [-1, 1]) {
    const { behindAt, past, settledAt, lean, rocking, slack } = wayBack(towSpeed, side, held);
    expect(behindAt).toBeLessThan(soon);
    expect(past).toBeLessThan(2);
    expect(settledAt).toBeLessThan(9);
    expect(lean).toBeLessThan(26);
    // Every degree of lean, back and forth. One lean in and one to straighten up come to about 100.
    expect(rocking).toBeLessThan(125);
    expect(slack).toBeLessThan(0.5);
  }
});

test('with no assists, the rider comes back behind the rope too', () => {
  const { behindAt, past, lean, slack } = wayBack(11, 1, 1.5, NO_ASSISTS);
  expect(behindAt).toBeLessThan(7.2);
  expect(past).toBeLessThan(2);
  expect(lean).toBeLessThan(26);
  expect(slack).toBeLessThan(0.5);
});

test('with the kite on, the rider does not steer back behind the tow', () => {
  const w = world({ switches: { kite: true } });
  ride(w, 1.5, () => ({ edge: 1 }));
  ride(w, 2);
  const out = w.boardPos[2];
  ride(w, 10);
  expect(out).toBeGreaterThan(2);
  expect(w.boardPos[2]).toBeGreaterThan(out - 1);
});

test.each([8, 14])('a short pause between two turns does not steer the board, at %i m/s', (towSpeed) => {
  // The same ride with the pause filled by the lightest touch of an edge, which keeps the rider from heading back.
  const [free, held] = [0, 1e-9].map((pause) => {
    const w = world({ tuning: { towSpeed } });
    ride(w, 1.2, () => ({ edge: 1 }));
    ride(w, 0.3, () => ({ edge: pause }));
    const lean = w.telemetry.lean * DEG;
    ride(w, 1.2, () => ({ edge: -1 }));
    return { lean, out: w.boardPos[2] };
  });
  expect(Math.abs(free.lean - held.lean)).toBeLessThan(2);
  expect(Math.abs(free.out - held.out)).toBeLessThan(0.1);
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
  while (w.mode === 'riding' && t++ < 1200) w.step({ edge: 1, trim: 0, steer: 0, power: 0, crouch: false, release: false, restart: false, next: false });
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
  w.step({ edge: 0, trim: 0, steer: 0, power: 0, crouch: false, release: false, restart: true, next: false });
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

test('S brakes a long board without throwing the rider over the tail', () => {
  for (const boardLength of [1.9, 2.2, 2.4, 2.8]) for (const towSpeed of [6.5, 8, 11, 14]) {
    const w = ride(world({ tuning: { boardLength, towSpeed } }), 5, (t) => ({ edge: t < 0.2 ? 0.6 : 0, trim: t > 1 ? -1 : 0 }));
    expect(w.crashCause, `${boardLength} m board at ${towSpeed} m/s`).toBeNull();
  }
});

test('S pressed as the board lands from a pop waits until the legs can take it', () => {
  let falls = 0;
  for (const towSpeed of [11, 14]) {
    const next = random(77);
    for (let i = 0; i < 30; i++) {
      const [held, wait, every] = [0.15 + 0.4 * next(), 0.7 * next(), 1.4 + next()];
      const w = ride(world({ seed: i + 1, tuning: { towSpeed } }), 8, (time) => {
        const t = time % every - held - wait;
        return { crouch: time % every < held, trim: t > -0.2 && t < 0.6 ? -1 : 0 };
      });
      if (w.crashCause || w.restarts) falls++;
    }
  }
  expect(falls).toBeLessThan(6);
});

test.each([2.75, 3.5, 4.25])('S held behind a slow tow drags steadily, at %f m/s', (towSpeed) => {
  const w = ride(world({ tuning: { towSpeed } }), 12, () => ({ trim: -1 }));
  let slowest = Infinity;
  let fastest = 0;
  ride(w, 6, () => ({ trim: -1 }), () => {
    slowest = Math.min(slowest, w.telemetry.speed);
    fastest = Math.max(fastest, w.telemetry.speed);
  });
  expect(fastest - slowest).toBeLessThan(0.1);
});

test.each([[8, 2], [11, 3.5]])('S held after a turn still lets the rider settle behind the rope, at %i m/s', (towSpeed, most) => {
  const w = ride(world({ tuning: { towSpeed } }), 1.5, () => ({ edge: 1 }));
  let past = 0;
  ride(w, 14, () => ({ trim: -1 }), () => { past = Math.max(past, -w.riderPos[2]); });
  expect(past).toBeLessThan(most);
  expect(Math.abs(w.riderPos[2])).toBeLessThan(1);
});
