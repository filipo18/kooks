import { expect, test } from 'vitest';
import type { Tuning } from '../src/sim/tuning.ts';
import { ARMS_REACH, DRAWN_LOWER, HELD_AT, type World } from '../src/sim/world.ts';
import { DEG, random, ride, ropeOf, world } from './helpers.ts';

/** How far the body has tipped towards the tow, and how far the feet have swung back past straight under the hips, in degrees. */
function posture(w: World) {
  const x = w.towX - w.riderPos[0];
  const z = -w.riderPos[2];
  const size = Math.hypot(x, z);
  const [ahead, up, across] = [0, 1, 2].map((i) => w.riderPos[i] - w.boardPos[i]);
  return { tipped: ((w.bodyTilt[0] * z - w.bodyTilt[2] * x) / size) * DEG, legs: Math.atan2((ahead * x + across * z) / size, up) * DEG };
}

/** Cuts back until the rope is slack, and pops just before it catches. */
function popAsRopeCatches(towSpeed: number, turn: number, back: number, before: number, swing = true) {
  const edge = (t: number) => (t < turn ? 1 : t < back ? -1 : 0);
  let slackest = 0;
  let caught = 0;
  const probe = world({ tuning: { towSpeed } });
  ride(probe, 8, (t) => ({ edge: edge(t) }), (t) => {
    if (caught || t < turn) return;
    if (probe.telemetry.tension === 0) slackest = Math.max(slackest, ropeOf(probe).slack);
    else if (slackest > 0.4) caught = t;
  });
  expect(caught).toBeGreaterThan(0);
  const pop = caught - before;
  return watch({ towSpeed }, pop, (t) => ({ edge: edge(t), crouch: t > pop - 0.4 && t < pop }), swing);
}

/** Rides a plan with one pop in it, and follows the body from take-off until 2 s after landing, with or without the legs swinging. */
function watch(tuning: Partial<Tuning>, pop: number, plan: Parameters<typeof ride>[2], swing = true) {
  const w = world({ tuning });
  if (!swing) Object.assign(w, { trailLegs: () => 0 });
  let up = 0;
  let down = 0;
  const seen = { pull: 0, tipped: 0, furthest: 0, legs: { start: 0, most: -90, landing: 0 }, standing: Infinity, crash: null as string | null };
  ride(w, pop + 3, plan, (t) => {
    if (t < pop || seen.crash) return;
    seen.crash = w.crashCause;
    const { airborne, clearance, tension } = w.telemetry;
    const { tipped, legs } = posture(w);
    if (!up && clearance > 0.02) {
      up = t;
      seen.legs.start = legs;
    }
    if (!up) return;
    if (!down && airborne) {
      seen.pull = Math.max(seen.pull, tension);
      seen.tipped = tipped;
      seen.legs.most = Math.max(seen.legs.most, legs);
      seen.legs.landing = legs;
    } else if (t - up > 0.12) down ||= t;
    seen.furthest = Math.max(seen.furthest, tipped);
    if (down && Math.hypot(...w.bodyTilt) * DEG > 4) seen.standing = t - down;
  });
  return seen;
}

test.each([[8, 1.7, 3, 6], [11, 2, 3.6, 8]])('a slack rope that catches in the air tips the body towards it, and the rider stands up again, at %i m/s', (towSpeed, turn, back, further) => {
  const { crash, pull, tipped, furthest, legs, standing } = popAsRopeCatches(towSpeed, turn, back, 0.2);
  expect(crash).toBeNull();
  expect(pull).toBeLessThan(900);
  expect(tipped).toBeGreaterThan(10);
  expect(furthest).toBeGreaterThan(15);
  expect(furthest).toBeLessThan(35);
  expect(standing).toBeLessThan(1);
  // The legs fly back, much further than they would by themselves, and are home before the board touches down.
  const still = popAsRopeCatches(towSpeed, turn, back, 0.2, false).legs;
  expect(Math.abs(legs.start - still.start)).toBeLessThan(1);
  expect(legs.most - legs.start).toBeGreaterThan(still.most - still.start + further);
  expect(legs.landing).toBeLessThan(legs.most - further / 2);
});

/** Many slack ropes, with a pop somewhere around the moment each one catches. S is held from the end of the cut back or not at all. */
function popsAroundCatches(towSpeed: number, trim: 0 | -1, slacks: number) {
  const seen = { rides: 0, falls: 0, legs: 0 };
  for (let k = 0; seen.rides < 3 * slacks; k++) {
    const next = random(17 * k + 3);
    const side = k % 2 ? 1 : -1;
    const turn = 1 + 1.6 * next();
    const back = turn + 0.8 + 1.4 * next();
    const keys = (t: number) => ({ edge: t < turn ? side : t < back ? -side : 0, trim: t > back ? trim : 0 });
    let slackest = 0;
    let caught = 0;
    const probe = world({ tuning: { towSpeed } });
    ride(probe, 7, keys, (t) => {
      if (caught || t < turn) return;
      if (probe.telemetry.tension === 0) slackest = Math.max(slackest, ropeOf(probe).slack);
      if (slackest > 0.3 && probe.telemetry.tension > 250) caught = t;
    });
    if (!caught) continue;
    for (const late of [-0.25, -0.1, 0.05]) {
      const pop = caught + late;
      const w = world({ tuning: { towSpeed } });
      let [start, most, up] = [0, -90, 0];
      ride(w, pop + 1.8, (t) => ({ ...keys(t), crouch: t > pop - 0.4 && t < pop }), (t) => {
        if (t < pop || t > pop + 0.7) return;
        const { legs } = posture(w);
        if (!up && w.telemetry.clearance > 0.02) [up, start] = [t, legs];
        if (up && w.telemetry.airborne) most = Math.max(most, legs);
      });
      seen.rides++;
      if (w.mode !== 'riding' || w.restarts > 0) seen.falls++;
      else if (most - start > 6) seen.legs++;
    }
  }
  return seen;
}

test.each([11, 14])('weight held back through a jump as the rope catches does not throw the rider, at %i m/s', (towSpeed) => {
  const { rides, falls } = popsAroundCatches(towSpeed, -1, 10);
  expect(falls).toBeLessThan(0.1 * rides);
});

test.each([[11, 0.35], [14, 0.6]])('the legs fly back in a good share of the jumps as the rope catches, at %i m/s', (towSpeed, share) => {
  const { rides, falls, legs } = popsAroundCatches(towSpeed, 0, 10);
  expect(legs).toBeGreaterThan(share * rides);
  expect(falls).toBeLessThan(0.1 * rides);
});

test('a harder pull tips the body more', () => {
  // A plain pop on a tight rope, then the same with the tow speeding up through it.
  const [steady, harder, hardest] = [0, 1.5, 4].map((towAcceleration) =>
    watch({ towSpeed: 8, towAcceleration }, 0.5, (t) => ({ crouch: t < 0.5, power: t < 0.9 ? 1 : 0 })));
  for (const { crash } of [steady, harder, hardest]) expect(crash).toBeNull();
  expect(steady.tipped).toBeLessThan(8);
  expect(harder.tipped).toBeGreaterThan(1.3 * steady.tipped);
  expect(hardest.tipped).toBeGreaterThan(1.3 * harder.tipped);
});

test('hopping and turning on a fast tow never tips the body very far', () => {
  for (let seed = 1; seed <= 14; seed++) {
    const next = random(seed * 97);
    const keys: { until: number; edge: number; pop: number }[] = [];
    for (let end = 0; end < 12;) {
      const start = end;
      end += 0.4 + 2 * next();
      keys.push({ until: end, edge: [-1, 1, 0, -1, 1][Math.floor(5 * next())], pop: next() < 0.6 ? start + (end - start) * next() : -1 });
    }
    const w = world({ seed, tuning: { towSpeed: 14 } });
    ride(w, 12, (t) => {
      const { edge, pop } = keys.find(({ until }) => t < until)!;
      return { edge, crouch: t > pop - 0.4 && t < pop };
    }, () => {
      if (w.mode === 'riding') expect(Math.hypot(...w.bodyTilt) * DEG).toBeLessThan(55);
    });
  }
});

test('a body tipped too far to get back up is a fall that says so', () => {
  const w = ride(world(), 1);
  w.bodyTilt[2] = -1.2;
  ride(w, 0.1);
  expect(w.mode).toBe('riding');
  w.bodyTilt[2] = -1.4;
  ride(w, 0.1);
  expect(w.crashCause).toBe('pulled over');
});

test('the pull takes hold where the hands are, lower the further in they hold the handle', () => {
  const w = world();
  const height = (armsIn: number) => {
    w.armsIn = armsIn;
    return w['handleHeight']();
  };
  expect(height(0)).toBeCloseTo(HELD_AT, 6);
  expect(height(ARMS_REACH / 2)).toBeCloseTo(HELD_AT - DRAWN_LOWER / 2, 6);
  expect(height(ARMS_REACH)).toBeCloseTo(HELD_AT - DRAWN_LOWER, 6);
});

test('a fall starts from the way the body was tipped, and a restart stands it up', () => {
  const lookingUp = (tilt: number) => {
    const w = world();
    w.bodyTilt[2] = tilt;
    w.crash('fell in');
    const [x, y, z, s] = w.tumble!.rotation;
    // Where the head is from the hips, ahead and up.
    return { w, angle: Math.atan2(2 * (x * y - z * s), 1 - 2 * (x * x + z * z)) };
  };
  const { w, angle } = lookingUp(-0.6);
  expect(angle - lookingUp(0).angle).toBeCloseTo(0.6, 2);
  w.restart();
  expect(Math.hypot(...w.bodyTilt, ...w.tipping)).toBeLessThan(1e-6);
});

test.each([[8, 1.1, 1.03], [11, 1.45, 1.45]])('a pop off a hard edge goes higher than a flat one, if it is timed right, at %i m/s', (towSpeed, times, late) => {
  /** Pops after 1.5 s, with the edge let go this long after the legs start to push. */
  const height = (edge: number, letGo: number) => {
    const w = world({ tuning: { towSpeed } });
    let highest = 0;
    ride(w, 3.5, (t) => ({ edge: t < 1.5 + letGo ? edge : 0, crouch: t > 1.1 && t < 1.5 }), (t) => {
      if (t > 1.5 && t < 2.5) highest = Math.max(highest, w.telemetry.clearance);
    });
    expect(w.crashCause).toBeNull();
    return highest;
  };
  const flat = height(0, 0);
  for (const side of [-1, 1]) {
    expect(height(side, 0)).toBeGreaterThan(times * flat);
    expect(height(side, 0.05)).toBeGreaterThan(late * flat);
    // Too early and the load has gone. Too late and the legs still push out to the side.
    expect(height(side, -0.4)).toBeLessThan(1.05 * flat);
    expect(height(side, 0.2)).toBeLessThan(flat);
  }
});
