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

test('with more power the edge still gains ground, until there is too much to hold', () => {
  const gained = (startPower: number) => {
    const w = kiteRide({ startPower });
    ride(w, 20, () => ({ edge: -1 }));
    return w.mode === 'riding' ? -w.boardPos[2] : -Infinity;
  };
  expect(gained(40)).toBeGreaterThan(15);
  expect(gained(55)).toBeGreaterThan(15);
  expect(gained(70)).toBeLessThan(-30);
});

test.each([30, 45])('with the bar in %i percent, the rider turns round with the kite and back again, however it is timed', (startPower) => {
  let made = 0;
  for (let i = 0; i < 8; i++) {
    const next = random(i + 1);
    const w = kiteRide({ startPower });
    ride(w, 1 + 2 * next());
    turnRound(w, 1, 20 + 20 * next(), 0.5 + next());
    const wentBack = w.boardVel[0] < -3;
    ride(w, 5 + 5 * next(), () => ({ edge: 1 }));
    turnRound(w, -1, 20 + 20 * next(), 0.5 + next());
    if (wentBack && w.mode === 'riding' && w.boardVel[0] > 3) made++;
  }
  expect(made).toBeGreaterThanOrEqual(7);
}, 60000);

test.each([-1, 1])('an arrow and the edge key to side %i for a moment, or for seconds, leave the rider riding with the kite on their own side', (side) => {
  for (const held of [0.2, 0.3, 0.6, 1, 1.4, 1.8, 2.2, 3]) {
    for (const start of [2, 14]) {
      const w = kiteRide();
      // By the later start they have turned round and ride the other way.
      ride(w, start + held + 10, (t) => {
        if (start > 9 && t > 2 && t < 5) return { edge: 1, steer: 1 };
        return t > start && t < start + held ? { edge: side, steer: side } : {};
      });
      const when = `${held} s from ${start} s`;
      expect(w.mode, when).toBe('riding');
      expect(kiteOf(w).clock() * -w.riderVel[0], when).toBeGreaterThan(0);
      expect(w.telemetry.speed, when).toBeGreaterThan(6);
      expect(w.telemetry.tension, when).toBeGreaterThan(200);
    }
  }
}, 20000);

test.each([-1, 1])('sending the kite to side %i against the edge for a moment, without a jump, leaves the rider riding', (side) => {
  for (const held of [0.2, 0.3, 0.6, 0.8, 1, 1.2, 1.4]) {
    for (const start of [2, 14]) {
      const w = kiteRide();
      ride(w, start + held + 10, (t) => {
        if (start > 9 && t > 2 && t < 5) return { edge: 1, steer: 1 };
        return t > start && t < start + held ? { edge: -side, steer: side } : {};
      });
      expect(w.mode, `${held} s from ${start} s`).toBe('riding');
      expect(w.telemetry.speed, `${held} s from ${start} s`).toBeGreaterThan(5);
    }
  }
}, 20000);

test.each([['alone', 0, 10], ['with the edge on its side', 1, 9], ['against the edge', -1, 9]])('half a minute of short presses of an arrow %s rarely ends a ride', (_, edged, least) => {
  let rode = 0;
  for (let i = 0; i < 10; i++) {
    const next = random(i + 1);
    const w = kiteRide();
    let until = 0;
    let rests = 0;
    let steer = 0;
    ride(w, 30, (t) => {
      if (t >= rests) {
        steer = next() < 0.5 ? -1 : 1;
        until = t + 0.2 + 1.2 * next();
        rests = until + 0.5 + 2.5 * next();
      }
      return t < until ? { steer, edge: edged * steer } : {};
    });
    if (w.mode === 'riding' && w.restarts === 0) rode++;
  }
  expect(rode).toBeGreaterThanOrEqual(least);
}, 20000);

test('long presses of an arrow against a held edge do not flip the rider', () => {
  let rode = 0;
  for (let i = 0; i < 10; i++) {
    const next = random(71 * i + 3);
    const w = kiteRide();
    const presses = Array.from({ length: 12 }, (_, k) => ({ from: 1 + 2.5 * k, for: 0.8 + 1.4 * next() }));
    ride(w, 30, (t) => {
      const press = presses.find((p) => t >= p.from && t < p.from + p.for);
      return press ? { steer: 1, edge: -1 } : { edge: -1 };
    });
    if (w.mode === 'riding' && w.restarts === 0) rode++;
  }
  expect(rode).toBeGreaterThanOrEqual(9);
}, 30000);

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

test('with parking on, a dive still pulls hard, comes out above the water and parks', () => {
  const w = kiteRide();
  ride(w, 2);
  const parked = w.telemetry.tension;
  let most = 0;
  let lowest = Infinity;
  ride(w, 10, (t) => (t < 2.5 ? { steer: -1, edge: -1 } : {}), () => {
    most = Math.max(most, w.telemetry.tension);
    lowest = Math.min(lowest, kiteOf(w).position[1]);
  });
  expect(most).toBeGreaterThan(1.5 * parked);
  expect(lowest).toBeGreaterThan(2);
  expect(w.mode).toBe('riding');
  expect(kiteOf(w).clock() * DEG).toBeGreaterThan(-70);
  expect(w.telemetry.tension).toBeLessThan(1.3 * parked);
});

test('the bar stays where the player leaves it', () => {
  const w = kiteRide({ startPower: 45 });
  ride(w, 1.5, () => ({ power: -1 }));
  const left = kiteOf(w).power;
  expect(left).toBeLessThan(0.1);
  ride(w, 4, () => ({}), () => expect(kiteOf(w).bar).toBeLessThanOrEqual(left + 1e-9));
});

test('with the bar all the way in the kite stalls and falls, unless recovery lets it out', () => {
  const held = (stallRecovery: boolean) => {
    const w = kiteRide({}, { stallRecovery });
    let stalled = 0;
    let lowest = Infinity;
    ride(w, 10, () => ({ power: 1, edge: 1 }), () => {
      if (kiteOf(w).hold < 0.5) stalled += 1 / 120;
      lowest = Math.min(lowest, kiteOf(w).position[1]);
    });
    return { w, stalled, lowest };
  };
  const alone = held(false);
  expect(alone.stalled).toBeGreaterThan(2);
  expect(alone.lowest).toBeLessThan(3);
  const helped = held(true);
  expect(helped.stalled).toBeLessThan(0.3);
  expect(helped.lowest).toBeGreaterThan(8);
  expect(helped.w.mode).toBe('riding');
});

test('a rider who lets go of the kite coasts to a stop, and the kite falls in the water', () => {
  const w = kiteRide();
  ride(w, 3);
  const height = kiteOf(w).position[1];
  ride(w, 1 / 120, () => ({ release: true }));
  expect(w.telemetry.tension).toBe(0);
  ride(w, 2, () => ({}), () => expect(w.telemetry.tension).toBe(0));
  expect(w.mode).toBe('riding');
  expect(kiteOf(w).position[1]).toBeLessThan(height - 2);
  ride(w, 6, () => ({}), () => expect(w.telemetry.tension).toBe(0));
  expect(w.mode).toBe('swimming');
  expect(kiteOf(w).position[1]).toBeLessThan(1.5);
  expect(Math.hypot(...kiteOf(w).velocity)).toBeLessThan(2);
});

/** Holds the edge and bends the knees, sends the kite up, then pulls the bar in and springs. */
function jump(w: World, next: () => number, held: number) {
  const late = () => 0.4 * (next() - 0.5);
  const bend = 2 + late();
  const pull = 4.2 + late();
  const straight = pull + late();
  const out = pull + held + late();
  const back = 5 + late();
  let landed = Infinity;
  let highest = 0;
  let air = 0;
  ride(w, 14, (t) => ({
    edge: t < straight ? -1 : 0,
    crouch: t > bend && t < pull,
    steer: t > 3 && t < back ? 1 : 0,
    power: t > pull && t < out ? 1 : t > landed && t < landed + 1.2 ? -1 : 0,
  }), (t) => {
    highest = Math.max(highest, w.telemetry.clearance);
    if (t > pull && w.telemetry.clearance > 0.05) air += 1 / 120;
    else if (air > 0.3) landed = Math.min(landed, t);
  });
  return { highest, air };
}

test('the kite lifts a rider over a metre into the air, and sets them down on their feet', () => {
  const next = random(11);
  const jumps = Array.from({ length: 12 }, (_, i) => {
    const w = kiteRide();
    return { ...jump(w, next, i % 2 ? 1.2 : 0.7), rode: w.mode === 'riding' && w.restarts === 0 };
  });
  expect(jumps.filter((j) => j.rode).length).toBeGreaterThanOrEqual(10);
  const middle = (values: number[]) => values.sort((a, b) => a - b)[6];
  expect(middle(jumps.map((j) => j.highest))).toBeGreaterThan(0.9);
  expect(middle(jumps.map((j) => j.air))).toBeGreaterThan(1.2);
}, 20000);

/** The keys of a jump riding right, with the bar pulled in this long after the arrow. */
const jumpKeys = (pull: number) => (t: number) => ({
  edge: t < 3 + pull ? -1 : 0,
  crouch: t > 2 && t < 3 + pull,
  steer: t > 3 && t < 5 ? 1 : 0,
  power: t > 3 + pull && t < 3.7 + pull ? 1 : t > 6.3 && t < 7 ? -1 : t > 8 && t < 8.7 ? 1 : 0,
});

test.each([1, 1.2, 1.4, 1.6])('a jump with the bar pulled in %f s after the arrow lands, and the rider rides on with the kite ahead', (pull) => {
  const w = kiteRide();
  let highest = 0;
  ride(w, 14, jumpKeys(pull), () => { highest = Math.max(highest, w.telemetry.clearance); });
  expect(highest).toBeGreaterThan(0.5);
  expect(w.mode).toBe('riding');
  expect(w.restarts).toBe(0);
  expect(kiteOf(w).clock() * DEG).toBeLessThan(-30);
  expect(w.telemetry.speed).toBeGreaterThan(7);
});

test('with parking off nothing steers a kite that climbs off the water', () => {
  const w = kiteRide({ startPower: 35 }, { kiteParking: false });
  ride(w, 1.5);
  ride(w, 2.5, () => ({ steer: -1 }));
  let steered = 0;
  let climbing = 0;
  ride(w, 15, () => ({}), () => {
    if (!kiteOf(w).relaunching) return;
    // The bar takes a moment to come back to the middle.
    if (++climbing > 60) steered = Math.max(steered, Math.abs(kiteOf(w).steering));
  });
  expect(climbing).toBeGreaterThan(60);
  expect(steered).toBeLessThan(0.05);
});

test.each([45, 60, 90, 110])('a rider of %i kg starts with a bar that suits them', (riderMass) => {
  const w = ride(kiteRide({ riderMass }), 20);
  expect(w.mode).toBe('riding');
  expect(w.telemetry.speed).toBeGreaterThan(5);
  expect(Math.abs(w.boardPos[2])).toBeLessThan(12);
});

test.each([[9, 7], [9, 14], [12, 6], [12, 13], [16, 7], [16, 12]])('a ride on %i m2 in %i m/s of wind starts with a bar the rider can hold', (kiteArea, windSpeed) => {
  const w = ride(kiteRide({ kiteArea, windSpeed }), 40);
  expect(w.mode).toBe('riding');
  expect(w.telemetry.speed).toBeGreaterThan(5);
});

test('changing the size of the kite while riding changes its weight and its pull', () => {
  const w = kiteRide();
  ride(w, 5);
  const [weight, pull] = [kiteOf(w).give(0), w.telemetry.tension];
  w.tuning.kiteArea = 9;
  ride(w, 3);
  expect(kiteOf(w).give(0)).toBeGreaterThan(1.15 * weight);
  expect(w.telemetry.tension).toBeLessThan(0.9 * pull);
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

test('a kite that falls in the water climbs off it at the edge of the wind without much pull', () => {
  const w = kiteRide({ startPower: 35 }, { kiteParking: false });
  ride(w, 1.5);
  ride(w, 2.5, () => ({ steer: -1 }));
  const seen: string[] = [];
  let most = 0;
  w.assists.kiteParking = true;
  ride(w, 15, () => ({}), () => {
    const now = kiteOf(w).wet > 0 ? 'wet' : kiteOf(w).relaunching ? 'relaunching' : 'flying';
    if (seen.at(-1) !== now) seen.push(now);
    if (now !== 'flying') most = Math.max(most, w.telemetry.tension);
  });
  expect(seen).toEqual(['flying', 'wet', 'relaunching', 'flying'].slice(seen[0] === 'wet' ? 1 : 0));
  expect(most).toBeLessThan(750);
  expect(w.mode).toBe('riding');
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
