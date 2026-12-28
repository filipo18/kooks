import { expect, test } from 'vitest';
import { neutralControls } from '../src/sim/controls.ts';
import { record, replay, startRecording } from '../src/sim/recording.ts';
import { waveSeed, type BreakId } from '../src/sim/surf/breaks.ts';
import { RideWatch } from '../src/sim/surf/rideWatch.ts';
import { Judge, scoreRecording } from '../src/sim/surf/score.ts';
import { makeWave, type SurfWave } from '../src/sim/surf/wave.ts';
import { STEP, World } from '../src/sim/world.ts';
import { KeySurfer } from './helpers-surf.ts';

type Plan = 'release' | 'slow' | 'stand' | 'old' | 'bend' | 'tail';

function pop(id: BreakId, drop: number, height: number, plan: Plan = 'release', turn = 0, wave: SurfWave = makeWave(waveSeed(id, 0)), at = Infinity) {
  const seed = waveSeed(id, 0);
  const w = new World({ switches: { surf: true }, seed, wave });
  const recording = startRecording(w.tuning, w.assists, seed, w.switches);
  const watch = new RideWatch();
  const judge = new Judge();
  let release = at;
  let speed = 0;
  let force = 0;
  let flight = 0;
  let longest = 0;
  let ahead = 0;
  let along = 0;
  let peak = 0;
  for (let i = 0; i < 6 / STEP && !watch.ending; i++) {
    const t = i / 120;
    if (t > drop + 0.3 && w.boardPos[1] > height * wave.height && w.riderVel[1] > 0) release = Math.min(t, release);
    if (t === release) speed = wave.side * w.riderVel[2];
    const keys = plan === 'old' ? {
      edge: wave.side * (t < 1.5 ? 0 : t < 2.15 ? 1 : t < 2.45 ? -1 : 0),
      crouch: t >= 1.5 && t < 2.35,
    } : {
      trim: t < drop ? (plan === 'slow' ? -1 : 1) : plan === 'tail' && t > release + 0.3 ? -1 : 0,
      edge: t > drop && t < release + turn ? wave.side : 0,
      crouch: (plan !== 'stand' && t > drop && t < release) || (plan === 'bend' && t > release + 0.3),
    };
    const controls = { ...neutralControls(), ...keys };
    record(recording, controls);
    w.step(controls);
    watch.look(w, STEP);
    judge.look(w, watch.ending);
    if (w.surfer!.pushingOff) force = Math.max(force, w.telemetry.legForce);
    if (w.telemetry.airborne) {
      flight += STEP;
      peak = Math.max(peak, w.telemetry.clearance);
    } else {
      if (flight > longest) {
        longest = flight;
        ahead = w.boardPos[0] - wave.crestX(w.time);
        along = wave.side * w.riderVel[2];
      }
      flight = 0;
    }
  }
  const air = (judge.ride?.moves ?? judge.moves).find((m) => m.name === 'air');
  return { w, recording, judge, longest, peak, air, ahead, along, speed, force };
}

test.each(['jetty', 'point', 'widow'] as const)('release on the way up at %s gives a rideable air', (id) => {
  const wave = makeWave(waveSeed(id, 0));
  const attempts = [0.8, 1.2, 1.6].flatMap((drop) => [0.65, 0.75, 0.85, 0.95].map((h) => pop(id, drop, h, 'release', 0, wave)));
  const times = attempts.map((a) => a.longest).sort((a, b) => a - b);
  const median = (times[5] + times[6]) / 2;
  expect(median).toBeGreaterThan(0.35);
  expect(median).toBeLessThan(id === 'widow' ? 1.1 : 0.8);
  const landed = attempts.filter((a) => a.air && a.ahead > -0.5 && a.along > 2);
  expect(landed.length).toBeGreaterThanOrEqual(6);
  expect(Math.max(...attempts.map((a) => a.air?.lasted ?? 0))).toBeGreaterThan(0.68);
});

test.each(['jetty', 'point', 'widow'] as const)('letting go late at %s loses height a little at a time', (id) => {
  const wave = makeWave(waveSeed(id, 0));
  const times = [0.6, 0.65, 0.7, 0.75, 0.8].map((hold) => pop(id, 1.2, 9, 'release', 0, wave, 1.2 + hold).longest);
  for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThan(times[i - 1] - 0.2);
  expect(times.at(-1)).toBeGreaterThan(0.35);
});

test('speed and compression matter at the lip', () => {
  const fast = pop('jetty', 1.2, 0.75);
  const slow = pop('jetty', 1.2, 0.75, 'slow');
  const standing = pop('jetty', 1.2, 0.75, 'stand');
  expect(fast.force).toBeLessThan(4000);
  expect(fast.speed).toBeGreaterThan(slow.speed + 1);
  expect(fast.longest).toBeGreaterThan(slow.longest);
  expect(fast.peak).toBeGreaterThan(slow.peak + 0.25);
  expect(slow.air).toBeUndefined();
  expect(standing.air).toBeUndefined();
  expect(standing.longest).toBeLessThan(0.3);
});

test('bending the knees saves a glancing landing, but a sideways board catches', () => {
  const stiff = pop('jetty', 1.2, 0.75, 'release', 0.5);
  expect(stiff.w.crashCause).toBe('hard landing');
  for (const plan of ['bend', 'tail'] as const) {
    expect(pop('jetty', 1.2, 0.75, plan, 0.5).air).toBeDefined();
    expect(pop('jetty', 1.2, 0.75, plan, 0.7).air).toBeUndefined();
  }
});

test('linked turns stay on the face without a pop', () => {
  const w = new World({ switches: { surf: true }, seed: waveSeed('jetty', 0) });
  const player = new KeySurfer();
  const judge = new Judge();
  for (let i = 0; i < 15 / STEP; i++) {
    w.step(player.keysFor(w));
    judge.look(w, null);
  }
  expect(player.turns.length).toBeGreaterThan(3);
  expect(judge.moves.some((m) => m.name === 'air')).toBe(false);
});

test('the early rail change still clears the Jetty lip', () => {
  const { air, force } = pop('jetty', 1.5, 0.8, 'old');
  expect(force).toBeLessThan(4000);
  expect(air?.height).toBeGreaterThan(0.9);
  expect(air?.lasted).toBeGreaterThan(0.7);
});

test('the pop, tuck and landing replay exactly', () => {
  const { w, recording, judge, air } = pop('jetty', 1.2, 0.75, 'bend');
  expect(air).toBeDefined();
  const again = replay(recording);
  expect(again.boardPos).toEqual(w.boardPos);
  expect(again.riderVel).toEqual(w.riderVel);
  judge.finish(null, false);
  expect(scoreRecording(recording)).toEqual(judge.rides);
});
