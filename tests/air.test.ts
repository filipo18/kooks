import { expect, test } from 'vitest';
import type { Tuning } from '../src/sim/tuning.ts';
import type { World } from '../src/sim/world.ts';
import { DEG, ride, ropeOf, world } from './helpers.ts';

/** How far the body has tipped towards the tow, and how far the feet trail behind the hips, in degrees and m. */
function posture(w: World) {
  const x = w.towX - w.riderPos[0];
  const z = -w.riderPos[2];
  const size = Math.hypot(x, z);
  const behind = [0, 2].map((i) => w.riderPos[i] - w.boardPos[i]);
  return { tipped: ((w.bodyTilt[0] * z - w.bodyTilt[2] * x) / size) * DEG, trailing: (behind[0] * x + behind[1] * z) / size };
}

/** Cuts back until the rope is slack, and pops just before it catches. */
function popAsRopeCatches(towSpeed: number, turn: number, back: number, before: number) {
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
  return watch({ towSpeed }, pop, (t) => ({ edge: edge(t), crouch: t > pop - 0.4 && t < pop }));
}

/** Rides a plan with one pop in it, and follows the body from take-off until 2 s after landing. */
function watch(tuning: Partial<Tuning>, pop: number, plan: Parameters<typeof ride>[2]) {
  const w = world({ tuning });
  let up = 0;
  let down = 0;
  const seen = { pull: 0, tipped: 0, trailing: [0, 0, 0], standing: Infinity, crash: null as string | null };
  ride(w, pop + 3, plan, (t) => {
    if (t < pop || seen.crash) return;
    seen.crash = w.crashCause;
    const { airborne, clearance, tension } = w.telemetry;
    const { tipped, trailing } = posture(w);
    if (!up && clearance > 0.02) {
      up = t;
      seen.trailing[0] = trailing;
    }
    if (up && !down && airborne) {
      seen.pull = Math.max(seen.pull, tension);
      seen.tipped = tipped;
      seen.trailing[1] = Math.max(seen.trailing[1], trailing);
      seen.trailing[2] = trailing;
    } else if (up && t - up > 0.12) down ||= t;
    if (down && Math.hypot(...w.bodyTilt) * DEG > 4) seen.standing = t - down;
  });
  return seen;
}

test.each([[8, 1.7, 3], [11, 2, 3.6]])('a slack rope that catches in the air tips the body towards it, and the rider stands up again, at %i m/s', (towSpeed, turn, back) => {
  const { crash, pull, tipped, trailing, standing } = popAsRopeCatches(towSpeed, turn, back, 0.3);
  expect(crash).toBeNull();
  expect(pull).toBeLessThan(900);
  expect(tipped).toBeGreaterThan(10);
  expect(tipped).toBeLessThan(35);
  expect(standing).toBeLessThan(1);
  // The feet swing back with the body, and are home before the board touches down.
  const [start, most, landing] = trailing;
  expect(most - start).toBeGreaterThan(0.03);
  expect(most - landing).toBeGreaterThan(0.02);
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

test.each([[8, 1.1], [11, 1.3]])('a pop off a hard edge goes higher than a flat one, if it is timed right, at %i m/s', (towSpeed, times) => {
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
    // Too early and the load has gone. Too late and the legs still push out to the side.
    expect(height(side, -0.4)).toBeLessThan(1.05 * flat);
    expect(height(side, 0.2)).toBeLessThan(flat);
  }
});
