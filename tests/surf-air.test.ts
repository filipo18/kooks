import { expect, test } from 'vitest';
import { type Controls, neutralControls } from '../src/sim/controls.ts';
import { record, replay, startRecording } from '../src/sim/recording.ts';
import { waveSeed, type BreakId } from '../src/sim/surf/breaks.ts';
import { type BoardId, geared, type RiderId } from '../src/sim/surf/gear.ts';
import { RideWatch } from '../src/sim/surf/rideWatch.ts';
import { Judge, scoreRecording } from '../src/sim/surf/score.ts';
import { makeWave, type SurfWave } from '../src/sim/surf/wave.ts';
import { defaultTuning, type Tuning } from '../src/sim/tuning.ts';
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

/** Plays exact key times, counted in physics steps. Each entry holds from its step until the next one. */
function script(w: World, steps: number, keysAt: (i: number) => Partial<Controls>, seen?: (i: number) => void): void {
  for (let i = 0; i < steps; i++) {
    w.step({ ...neutralControls(), ...keysAt(i) });
    seen?.(i);
  }
}

const riding = (id: BreakId, number: number, rider: RiderId, board: BoardId, keys: Partial<Tuning> = {}) => {
  const wave = makeWave(waveSeed(id, number));
  return new World({ switches: { surf: true }, wave, tuning: { ...geared(defaultTuning(), rider, board), ...keys } });
};

test('only releasing Space on a deliberate climb reports air timing', () => {
  for (const [hold, timing] of [[0.3, 'early'], [0.55, 'good'], [1, 'late']] as const) {
    const { w } = pop('jetty', 1.2, 9, 'release', 0, undefined, 1.2 + hold);
    const timed = w.surfer!.timed;
    expect(timed).toMatchObject({ move: 'air', timing });
    expect(timed!.at).toBeCloseTo(1.2 + hold + STEP);
    expect(timed!.worth > 0).toBe(timing === 'good');
  }
  const w = riding('jetty', 0, 'maya', 'shortboard');
  script(w, 240, (i) => ({ edge: i < 50 ? -1 : 0, crouch: i < 50 }));
  expect(w.surfer!.timed).toBeNull();
});

/** Speed, a climb with Space, and a turn back toward shore for a while after letting go. */
function turnBack(id: BreakId, number: number, drop: number, height: number, seconds: number) {
  const w = riding(id, number, 'maya', 'shortboard');
  const { side } = w.wave!;
  const judge = new Judge();
  const top = drop * 120;
  let release = Infinity;
  let nose = 0;
  script(w, 600, (i) => {
    if (i > top + 36 && w.boardPos[1] > height * w.wave!.height && w.riderVel[1] > 0) release = Math.min(release, i);
    return {
      trim: i < top ? 1 : 0,
      crouch: i >= top && i < release,
      edge: i < top ? 0 : i < release ? side : i < release + seconds * 120 ? -side : 0,
    };
  }, (i) => {
    judge.look(w, null);
    if (i === release + 48) nose = w.surfer!.f[0];
  });
  return { w, nose, landed: judge.moves.some((m) => m.name === 'air'), crash: w.crashCause };
}

test('a short turn toward shore at take-off still lands on the Widow', () => {
  let landed = 0;
  for (const number of [0, 1, 2]) {
    for (const drop of [0.8, 1.6]) for (const height of [0.7, 0.8, 0.9]) landed += +turnBack('widow', number, drop, height, 0.3).landed;
  }
  expect(landed).toBeGreaterThanOrEqual(14);
  expect(turnBack('widow', 0, 1.2, 0.85, 0.3).nose).toBeGreaterThan(turnBack('widow', 0, 1.2, 0.85, 0).nose + 0.08);
  expect(turnBack('widow', 0, 1.2, 0.85, 0.75).crash).toBe('hard landing');
});

test('W after a fall is not timed', () => {
  const { w } = turnBack('widow', 0, 1.2, 0.85, 0.75);
  expect(w.mode).toBe('crashed');
  const before = w.surfer!.timed;
  script(w, 72, (i) => ({ trim: i < 24 || i >= 48 ? 1 : 0 }));
  expect(w.mode).toBe('crashed');
  expect(w.surfer!.timed).toBe(before);
});

test('driving up the face with the turn still held is not a missed air', () => {
  for (const id of ['point', 'jetty', 'widow'] as const) {
    for (const hold of [40, 50, 60]) {
      const w = riding(id, 0, 'maya', 'shortboard');
      const { side } = w.wave!;
      script(w, 300, (i) => ({ edge: i >= 180 && i < 204 + hold ? side : 0, crouch: i >= 180 && i < 180 + hold }));
      expect(w.surfer!.timed, `${id} ${hold}`).toBeNull();
    }
  }
});

test('a push too low on the face to fly is early', () => {
  for (const id of ['point', 'jetty', 'shelf', 'widow'] as const) {
    const w = riding(id, 0, 'maya', 'shortboard');
    let release = Infinity;
    script(w, 400, (i) => {
      if (i > 180 && w.boardPos[1] > 0.6 * w.wave!.height && w.riderVel[1] > 0) release = Math.min(release, i);
      const up = i >= 144 && i < release;
      return { trim: i < 144 ? 1 : 0, crouch: up, edge: up ? w.wave!.side : 0 };
    });
    expect(w.surfer!.timed).toMatchObject({ move: 'air', timing: 'early' });
  }
});

test('shifting weight at release rules out a launch, even as the weight crosses the middle', () => {
  const shift = riding('jetty', 0, 'maya', 'shortboard');
  let pushed = false;
  let clear = 0;
  script(shift, 360, (i) => ({
    trim: i < 144 ? 1 : i < 175 ? 0 : i < 205 ? -1 : 1,
    edge: i >= 144 && i < 216 ? shift.wave!.side : 0,
    crouch: i >= 144 && i < 216,
  }), (i) => {
    pushed ||= shift.surfer!.pushingOff;
    if (i > 216) clear = Math.max(clear, shift.telemetry.clearance);
  });
  expect(pushed).toBe(false);
  expect(clear).toBeLessThan(0.1);
  expect(shift.surfer!.timed).toBeNull();

  const slow = riding('jetty', 0, 'maya', 'shortboard', { surfKeys: 4 });
  pushed = false;
  script(slow, 360, (i) => ({
    trim: i < 144 ? 1 : i < 216 ? 0 : -1,
    edge: i >= 144 && i < 216 ? slow.wave!.side : 0,
    crouch: i >= 144 && i < 216,
  }), () => (pushed ||= slow.surfer!.pushingOff));
  expect(pushed).toBe(false);
});

test('a landing has to climb again before the next air', () => {
  const w = riding('widow', 1, 'maya', 'fish');
  const pushes: number[] = [];
  let before = false;
  script(w, 420, (i) => ({
    trim: i < 144 ? 1 : 0,
    edge: i >= 144 && i < 198 ? w.wave!.side : 0,
    crouch: (i >= 144 && i < 198) || (i >= 210 && i < 281),
  }), (i) => {
    if (w.surfer!.pushingOff && !before) pushes.push(i);
    before = w.surfer!.pushingOff;
  });
  expect(pushes).toEqual([198]);
});

test('compressing between turns never pushes off', () => {
  for (const id of ['jetty', 'widow'] as const) {
    const w = new World({ switches: { surf: true }, seed: waveSeed(id, 0) });
    const player = new KeySurfer({ pump: true });
    let crouched = 0;
    for (let i = 0; i < 12 / STEP; i++) {
      const keys = player.keysFor(w);
      crouched += keys.crouch ? 1 : 0;
      w.step(keys);
      expect(w.surfer!.pushingOff).toBe(false);
    }
    expect(crouched).toBeGreaterThan(60);
  }
});

test('an air is not credited while the board is off the water again', () => {
  // The second push that made this easy is gone, so lift the board by hand soon after touchdown.
  const w = riding('widow', 1, 'maya', 'fish');
  const judge = new Judge();
  let landed = -1;
  let hopped = -1;
  let credited = -1;
  let flying = 0;
  let down = 0;
  script(w, 600, (i) => ({
    trim: i < 144 ? 1 : 0,
    edge: i >= 144 && i < 198 ? w.wave!.side : 0,
    crouch: (i >= 144 && i < 198) || i >= 210,
  }), (i) => {
    if (landed > 0 && hopped < 0 && i > landed + 20) {
      hopped = i;
      w.boardVel[1] += 2.2;
      w.riderVel[1] += 2.2;
    }
    judge.look(w, null);
    if (w.telemetry.airborne) {
      flying += STEP;
      down = 0;
    } else {
      if (flying > 0.4 && landed < 0) landed = i;
      flying = 0;
      down += STEP;
    }
    if (credited < 0 && judge.moves.some((m) => m.name === 'air')) {
      credited = i;
      expect(w.telemetry.airborne).toBe(false);
      expect(down).toBeGreaterThan(0.3);
    }
  });
  expect(hopped).toBeGreaterThan(0);
  expect(credited).toBeGreaterThan(hopped + 42);
});
