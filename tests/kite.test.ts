import { describe, expect, test } from 'vitest';
import type { Controls } from '../src/sim/controls.ts';
import type { World } from '../src/sim/world.ts';
import { DEG, NO_ASSISTS, random, ride, state, world } from './helpers.ts';

const kiteRide = (tuning = {}, assists = {}) => world({ switches: { kite: true }, tuning, assists });
const kiteOf = (w: World) => w.kite!;

/** Sends the kite over to the side they will ride to, and turns after it a moment later. Stops steering once it is well across. */
function turnRound(w: World, way: number, across: number, late: number): void {
  let sent = false;
  ride(w, 9, (t) => {
    if (kiteOf(w).clock() * DEG * way > across) sent = true;
    const turning = t > late && w.boardVel[0] * way > -5;
    return { steer: sent ? 0 : way, edge: turning ? way : 0 };
  });
}

describe.each([['on', {}], ['off', NO_ASSISTS]])('with every assist %s', (_, assists) => {
  test('a rider who presses nothing rides on across the wind for a minute', () => {
    const w = kiteRide({}, assists);
    let slack = 0;
    let highest = 0;
    ride(w, 60, () => ({}), () => {
      slack = Math.max(slack, kiteOf(w).slack);
      highest = Math.max(highest, w.telemetry.clearance);
      expect(w.telemetry.speed).toBeGreaterThan(5);
      expect(w.telemetry.speed).toBeLessThan(11);
      expect(w.telemetry.tension).toBeGreaterThan(250);
      expect(w.telemetry.tension).toBeLessThan(700);
    });
    expect(w.mode).toBe('riding');
    expect(slack).toBeLessThan(0.05);
    expect(highest).toBe(0);
    expect(Math.abs(w.energy.error)).toBeLessThan(5);
    expect(w.energy.wind).toBeGreaterThan(10000);
  });

  test('holding the edge into the wind gains ground against it', () => {
    const w = kiteRide({}, assists);
    ride(w, 20, () => ({ edge: -1 }));
    expect(w.mode).toBe('riding');
    expect(w.boardPos[2]).toBeLessThan(-8);
  });

  test('weight back on either edge lets the tail out a little without throwing the rider', () => {
    for (const edge of [-1, 1]) {
      for (const held of [1, 2, 3]) {
        const w = kiteRide({}, assists);
        ride(w, 4 + held + 5, (t) => (t > 4 && t < 4 + held ? { edge, trim: -1 } : {}));
        expect(w.mode, `edge ${edge} for ${held} s`).toBe('riding');
      }
    }
  });
});

test('either edge can be held for a minute without touching the kite', () => {
  for (const edge of [-1, 1]) expect(ride(kiteRide(), 60, () => ({ edge })).mode).toBe('riding');
});

test('the rider turns round with the kite and back again, however it is timed', () => {
  let made = 0;
  for (let i = 0; i < 8; i++) {
    const next = random(i + 1);
    const w = kiteRide();
    ride(w, 1 + 2 * next());
    turnRound(w, 1, 20 + 20 * next(), 0.5 + next());
    const wentBack = w.boardVel[0] < -3;
    ride(w, 5 + 5 * next(), () => ({ edge: 1 }));
    turnRound(w, -1, 20 + 20 * next(), 0.5 + next());
    if (wentBack && w.mode === 'riding' && w.boardVel[0] > 3) made++;
  }
  expect(made).toBeGreaterThanOrEqual(7);
}, 60000);

test('riding the other way, the edge into the wind gains ground too', () => {
  const w = kiteRide();
  turnRound(w, 1, 40, 1);
  ride(w, 8, () => ({ edge: 1 }));
  const from = w.boardPos[2];
  ride(w, 20, () => ({ edge: 1 }));
  expect(w.mode).toBe('riding');
  expect(w.boardVel[0]).toBeLessThan(-4);
  expect(from - w.boardPos[2]).toBeGreaterThan(8);
});

test('a dive at least doubles the pull, and letting the bar out at least halves it', () => {
  const pull = (w: World, seconds: number, keys: Partial<Controls>) => {
    let most = 0;
    let least = Infinity;
    ride(w, seconds, () => keys, () => {
      if (w.mode !== 'riding') return;
      most = Math.max(most, w.telemetry.tension);
      least = Math.min(least, w.telemetry.tension);
    });
    return { most, least };
  };
  const diving = kiteRide({}, { kiteParking: false });
  const parked = pull(diving, 1, {}).most;
  const down = pull(diving, 1.4, { steer: -1 }).most;
  expect(Math.max(down, pull(diving, 2, {}).most)).toBeGreaterThan(2 * parked);

  const easing = kiteRide({ startPower: 45 });
  const before = pull(easing, 1, {}).least;
  expect(pull(easing, 2, { power: -1 }).least).toBeLessThan(before / 2);
});

test('ten minutes of random keys break nothing', () => {
  let fastest = 0;
  let stretch = 0;
  for (let seed = 0; seed < 5; seed++) {
    const w = kiteRide({}, seed % 2 ? NO_ASSISTS : {});
    const next = random(seed + 1);
    const pick = <T,>(from: T[]) => from[Math.floor(next() * from.length)];
    let keys: Partial<Controls> = {};
    let until = 0;
    ride(w, 120, (t) => {
      if (w.mode !== 'riding') return { restart: true };
      if (t >= until) {
        until = t + 0.1 + 1.25 * next();
        keys = { edge: pick([-1, 0, 1]), trim: pick([-1, 0, 0, 1]), steer: pick([-1, 0, 0, 1]), power: pick([-1, 0, 0, 1]), crouch: next() < 0.3 };
      }
      return keys;
    }, () => {
      fastest = Math.max(fastest, Math.hypot(...(w.boardVel as [number, number, number])));
      if (w.roped) stretch = Math.max(stretch, -kiteOf(w).slack / w.tuning.lineLength);
      if (w.tick % 12 === 0 && !state(w).every((n) => typeof n === 'string' || typeof n === 'boolean' || Number.isFinite(n))) throw new Error('a number broke');
    });
  }
  expect(fastest).toBeLessThan(25);
  expect(stretch).toBeLessThan(0.01);
}, 60000);

test('a kite that falls in the water relaunches by itself', () => {
  const w = kiteRide({ startPower: 20 }, { kiteParking: false });
  ride(w, 1.2, () => ({ steer: -1 }));
  const seen: string[] = [];
  ride(w, 6, () => ({}), () => {
    const now = kiteOf(w).wet > 0 ? 'wet' : kiteOf(w).relaunching ? 'relaunching' : 'flying';
    if (seen.at(-1) !== now) seen.push(now);
  });
  expect(seen.slice(0, 3)).toEqual(['flying', 'wet', 'relaunching']);
});

test('on a one metre swell a kite rider rides on, and still gains ground against the wind', () => {
  for (const seed of [1, 2, 3]) {
    const w = world({ seed, switches: { kite: true, waves: true } });
    ride(w, 10);
    const from = w.boardPos[2];
    ride(w, 20, () => ({ edge: -1 }));
    expect(w.mode).toBe('riding');
    expect(from - w.boardPos[2]).toBeGreaterThan(8);
    expect(Math.abs(w.energy.error)).toBeLessThan(0.02 * w.energy.wind);
  }
});
