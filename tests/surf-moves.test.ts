import { expect, test } from 'vitest';
import { neutralControls } from '../src/sim/controls.ts';
import { record, replay, startRecording } from '../src/sim/recording.ts';
import { BREAK_IDS, waveSeed, type BreakId } from '../src/sim/surf/breaks.ts';
import { Judge } from '../src/sim/surf/score.ts';
import { STEP, World } from '../src/sim/world.ts';
import { random, ride } from './helpers.ts';

const start = (seed: number) => new World({ switches: { surf: true }, seed });

test('W reports one timing per push after the first, from the rise the board actually made', () => {
  for (const [wait, timing] of [[0.25, 'early'], [0.8, 'good'], [1.5, 'late']] as const) {
    const w = start(waveSeed('nursery', 0));
    const surfer = w.surfer!;
    ride(w, 2);
    ride(w, 0.5, () => ({ trim: 1 }));
    const standing = surfer.legTarget;
    ride(w, wait);
    expect(surfer.timed).toBeNull();
    const bent = surfer.legTarget;
    ride(w, STEP, () => ({ trim: 1 }));
    const timed = surfer.timed;
    expect(timed).toMatchObject({ move: 'pump', timing, at: w.time });
    expect(timed!.worth > 0.5).toBe(timing === 'good');
    ride(w, 0.25, () => ({ trim: 1 }));
    expect(surfer.timed).toBe(timed);
    if (timing === 'good') {
      expect(bent).toBeLessThan(standing - 0.15);
      expect(surfer.legTarget).toBeGreaterThan(bent + 0.15);
    }
    w.restart();
    expect(surfer.timed).toBeNull();
  }
});

test('a stall, turn or tuck interrupts the rhythm', () => {
  for (const keys of [{ trim: -1 }, { edge: 1 }, { trim: 1, crouch: true }]) {
    const w = start(waveSeed('shelf', 0));
    ride(w, 0.5, () => ({ trim: 1 }));
    ride(w, 0.5, () => keys);
    ride(w, 0.5, () => ({ trim: 1 }));
    expect(w.surfer!.timed).toBeNull();
  }
});

test('letting go of W too soon is called short, and a long wait late', () => {
  for (const [hold, wait, timing] of [[0.12, 0.8, 'short'], [0.3, 0.7, 'short'], [0.3, 1.1, 'short'], [0.5, 0.7, 'good'], [0.12, 1.8, 'late'], [0.5, 2, 'late'], [0.5, 2.6, undefined]] as const) {
    const w = start(waveSeed('widow', 0));
    ride(w, 2);
    ride(w, hold, () => ({ trim: 1 }));
    ride(w, wait);
    ride(w, STEP, () => ({ trim: 1 }));
    expect(w.surfer!.timed?.timing, `${hold} ${wait}`).toBe(timing);
  }
});

test('a restart forgets the pump', () => {
  const keys = (t: number) => ({ trim: t % 1 < 0.5 ? 1 : 0 });
  const w = start(waveSeed('jetty', 0));
  ride(w, 2.7, keys);
  w.restart();
  const fresh = start(waveSeed('jetty', 0));
  for (const world of [w, fresh]) ride(world, 3, keys);
  expect(w.boardPos).toEqual(fresh.boardPos);
  expect(w.riderVel).toEqual(fresh.riderVel);
});

test('tapping another key does not bring back the push of a long held W', () => {
  const distance = (keys: (tick: number) => object) => {
    const w = start(waveSeed('widow', 0));
    ride(w, 2);
    const from = w.riderPos[2];
    ride(w, 6, (t) => ({ trim: 1, ...keys(Math.round(t / STEP) % 240) }));
    return Math.abs(w.riderPos[2] - from);
  };
  const held = distance(() => ({}));
  expect(distance((tick) => ({ edge: tick === 239 ? 1 : 0 }))).toBeLessThan(held + 1);
  expect(distance((tick) => ({ crouch: tick === 239 }))).toBeLessThan(held + 1);
});

test('a turn, tuck or stall takes over from a pump without a kick', () => {
  for (const id of ['nursery', 'shelf', 'widow'] as const) {
    for (const keys of [{ crouch: true }, { trim: -1 }, { edge: 1 }, { edge: -1 }, { trim: 1, edge: -1 }]) {
      for (const phase of [0.2, 0.35, 0.55, 0.7]) {
        const w = start(waveSeed(id, 0));
        ride(w, 2);
        ride(w, 3 + phase, (t) => ({ trim: t % 1 < 0.5 ? 1 : 0 }));
        let last = [...w.boardVel];
        ride(w, 0.1, () => keys, () => {
          expect(Math.hypot(...last.map((v, i) => w.boardVel[i] - v))).toBeLessThan(0.9);
          last = [...w.boardVel];
        });
      }
    }
  }
});

// Watch the board drop, then come back up toward half height. Allow 0.15 s
// to react and vary both the press and release by the requested error.
function pumpKeys(w: World, seed: number, error: number) {
  const next = random(seed);
  let pressing = true;
  let since = 0;
  let due = Infinity;
  let last = 0;
  let low = Infinity;
  let high = 0;
  return (t: number) => {
    const height = w.boardPos[1] / w.wave!.height;
    const rising = height > last;
    last = height;
    if (height < low) low = high = height;
    high = Math.max(high, height);
    const top = rising ? height > Math.max(0.435, low + 0.08) : high - low > 0.12;
    const elapsed = t - since;
    const change = pressing ? (!rising && elapsed >= 0.26) || elapsed >= 0.37 : (top && elapsed >= 0.28) || elapsed >= 1.03;
    if (change && due === Infinity) due = t + (0.15 + error * (2 * next() - 1));
    if (t >= due) {
      pressing = !pressing;
      since = t;
      due = low = Infinity;
    }
    return { trim: pressing ? 1 : 0 };
  };
}

test('the same rhythm replays the board and every timing exactly', () => {
  const seed = waveSeed('nursery', 0);
  const w = start(seed);
  const recording = startRecording(w.tuning, w.assists, seed, w.switches);
  const pump = pumpKeys(w, 1, 0.15);
  const timings = [];
  for (let i = 0; i < 6 / STEP; i++) {
    const keys = { ...neutralControls(), ...pump(i * STEP) };
    record(recording, keys);
    w.step(keys);
    if (w.surfer!.timed?.at === w.time) timings.push(w.surfer!.timed);
  }
  expect(timings.length).toBeGreaterThan(2);
  const repeated: typeof timings = [];
  const again = replay(recording, (world) => {
    if (world.surfer!.timed?.at === world.time) repeated.push(world.surfer!.timed);
  });
  expect(repeated).toEqual(timings);
  expect(again.boardPos).toEqual(w.boardPos);
  expect(again.riderVel).toEqual(w.riderVel);
});

type Run = 'coast' | 'hold' | 'mash' | 'pump' | 'sloppy';

function downTheLine(id: BreakId, number: number, keys: Run) {
  const w = start(waveSeed(id, number));
  ride(w, 2);
  const from = w.riderPos[2];
  const pump = pumpKeys(w, number + 1, keys === 'sloppy' ? 0.15 : 0);
  let low = Infinity;
  let high = 0;
  let slide = 0;
  let launched = false;
  ride(w, 6, (t) => {
    if (keys === 'pump' || keys === 'sloppy') return pump(t);
    const mash = keys === 'mash' && Math.round(t * 120) % 30 < 15;
    return { trim: keys === 'hold' || mash ? 1 : 0 };
  }, () => {
    const height = w.boardPos[1] / w.wave!.height;
    low = Math.min(low, height);
    high = Math.max(high, height);
    slide = Math.max(slide, Math.abs(w.telemetry.slide));
    launched ||= w.surfer!.pushingOff;
  });
  expect(launched).toBe(false);
  expect(w.restarts).toBe(0);
  expect(w.mode).toBe('riding');
  if (keys === 'pump') {
    expect(high - low).toBeGreaterThan(0.3);
    expect(high - low).toBeLessThan(0.45);
    expect(slide).toBeLessThan(0.3);
    expect(w.surfer!.timed?.move).toBe('pump');
  }
  return w.wave!.side * (w.riderPos[2] - from);
}

test.each(BREAK_IDS)('watching the rise beats holding or mashing W at %s', (id) => {
  const distance = (keys: Run) =>
    [0, 1, 2].map((number) => downTheLine(id, number, keys)).sort((a, b) => a - b)[1];
  const held = distance('hold');
  const pumped = distance('pump');
  expect(held).toBeGreaterThan(distance('coast'));
  expect(pumped).toBeGreaterThan(held * 1.15);
  expect(pumped).toBeGreaterThan(distance('mash') + 4);
  expect(distance('sloppy')).toBeGreaterThan(held + (pumped - held) * 2 / 3);
});

test.each(BREAK_IDS)('the board keeps coming back up at a one to 1.3 second rhythm at %s', (id) => {
  for (const period of [120, 138, 156]) {
    const w = start(waveSeed(id, 0));
    ride(w, 2);
    let low = Infinity;
    let high = 0;
    let bottomAt = 0;
    let good = 0;
    let pushes = 0;
    ride(w, 9, (t) => {
      const tick = Math.round(t / STEP);
      const phase = tick % period;
      if (phase === 60) low = Infinity;
      if (phase >= 60) {
        const height = w.boardPos[1] / w.wave!.height;
        if (height < low) {
          low = high = height;
          bottomAt = phase - 60;
        }
        high = Math.max(high, height);
      }
      if (!phase && tick >= 3 * period) {
        expect(high - low, String(tick)).toBeGreaterThanOrEqual(0.12);
        expect(bottomAt * STEP).toBeLessThanOrEqual(0.2);
      }
      return { trim: phase < 60 ? 1 : 0 };
    }, () => {
      const timing = w.surfer!.timed;
      if (timing?.at !== w.time) return;
      pushes++;
      if (timing.timing === 'good') good++;
    });
    expect(pushes).toBe(Math.floor((9 / STEP - 1) / period));
    expect(good / pushes).toBeGreaterThanOrEqual(0.7);
    expect(w.restarts).toBe(0);
    expect(w.mode).toBe('riding');
  }
});

// Look at the last tenth of a second of climbing, seen 0.2 s late.
// An unsure player reacts up to 0.3 s later and varies the hold by 0.15 s.
function followRise(w: World, error: number) {
  const next = random(7);
  const seen: number[] = [];
  let pressing = true;
  let rose = false;
  let change = 0.5;
  let released = 0;
  return (t: number) => {
    seen.push(w.boardPos[1] / w.wave!.height);
    const rate = (seen[Math.max(0, seen.length - 24)] - seen[Math.max(0, seen.length - 36)]) / 0.1;
    if (pressing && t >= change) {
      pressing = rose = false;
      released = t;
      change = Infinity;
    } else if (!pressing) {
      rose ||= rate > 0.12;
      if (rose && rate < 0.1 && change === Infinity) change = t + 2 * error * next();
      if (t >= change || t - released > 1.6) {
        pressing = true;
        change = t + 0.5 + error * (2 * next() - 1);
      }
    }
    return { trim: pressing ? 1 : 0 };
  };
}

test.each(BREAK_IDS)('waiting for the rise to flatten pays more than pushing early or late at %s', (id) => {
  const run = (style: 'hold' | 'early' | 'late' | 'watch' | 'uneven', hold = 48) => {
    const w = start(waveSeed(id, 0));
    const react = followRise(w, style === 'uneven' ? 0.15 : 0);
    ride(w, 2);
    const from = w.riderPos[2];
    let good = 0;
    let pushes = 0;
    ride(w, 6, (t) => {
      if (style === 'watch' || style === 'uneven') return react(t);
      const tick = Math.round(t / STEP);
      const press = style === 'hold' || (style === 'early' ? tick % 96 < hold : tick % 240 < 60);
      return { trim: press ? 1 : 0 };
    }, () => {
      const timing = w.surfer!.timed;
      if (timing?.at !== w.time) return;
      pushes++;
      if (timing.timing === 'good') good++;
      if (style === 'early' || style === 'late') expect(timing.timing).toBe(style);
    });
    if (style === 'watch' || style === 'uneven') expect(good / pushes).toBeGreaterThanOrEqual(0.6);
    expect(w.restarts).toBe(0);
    expect(w.mode).toBe('riding');
    return w.wave!.side * (w.riderPos[2] - from);
  };
  const held = run('hold');
  const good = run('watch');
  expect(good).toBeGreaterThan(held * 1.2);
  expect(run('uneven')).toBeGreaterThan(held * 1.2);
  expect(run('early')).toBeLessThanOrEqual((held + good) / 2);
  expect(run('early', 72)).toBeLessThanOrEqual((held + good) / 2);
  expect(run('late')).toBeLessThanOrEqual((held + good) / 2);
});

test.each(BREAK_IDS)('pumping alone earns no turns at %s', (id) => {
  const w = start(waveSeed(id, 0));
  const judge = new Judge();
  let good = 0;
  ride(w, 20, (t) => ({ trim: t % 1.5 < 0.5 ? 1 : 0 }), () => {
    const timed = w.surfer!.timed;
    if (timed?.at === w.time && timed.timing === 'good') good++;
    judge.look(w, null);
  });
  expect(w.restarts).toBe(0);
  expect(w.mode).toBe('riding');
  expect(good).toBeGreaterThan(0);
  expect(judge.moves.filter(({ name }) => name === 'bottom turn' || name === 'top turn' || name === 'cutback')).toEqual([]);
});

test('stalling until the break arrives and tucking forward makes a barrel with a clean exit', () => {
  const w = start(0);
  const wave = w.wave!;
  const judge = new Judge();
  let inside = false;
  const lead = () => wave.side * (w.boardPos[2] - wave.breakZ(w.time));
  ride(w, 14, () => {
    inside ||= lead() < 0;
    return inside ? { trim: 1, crouch: true } : { trim: -1 };
  }, () => judge.look(w, null));
  expect(w.mode).toBe('riding');
  expect(judge.moves.find((m) => m.name === 'barrel')?.lasted).toBeGreaterThan(0.5);
  expect(lead()).toBeGreaterThan(0);
});

test('steering in an air turns the nose while momentum carries the rider through the landing', () => {
  for (const seed of [0, 1]) {
    const launch = (steerUntil: number) => {
      const w = start(seed);
      const judge = new Judge();
      const up = w.wave!.side;
      ride(w, 3.2, (t) => ({
        edge: t < 1.5 ? 0 : t < 2.15 ? up : t < 2.45 ? -up : t < steerUntil ? up : 0,
        crouch: t >= 1.5 && t < 2.35,
      }), () => judge.look(w, null));
      expect(w.telemetry.airborne).toBe(true);
      const nose = w.surfer!.f[0];
      const along = w.riderVel[2];
      ride(w, 1.8, () => ({}), () => judge.look(w, null));
      return { w, nose, along, air: judge.moves.find((m) => m.name === 'air') };
    };
    const straight = launch(0);
    const turned = launch(2.65);
    expect(turned.nose).toBeLessThan(straight.nose - 0.2);
    expect(Math.abs(turned.along - straight.along)).toBeLessThan(0.2);
    for (const { w, air } of [straight, turned]) {
      expect(air?.height).toBeGreaterThan(0.25);
      expect(w.mode).toBe('riding');
      expect(w.boardPos[0]).toBeGreaterThan(w.wave!.crestX(w.time));
    }
    const sideways = launch(3.2);
    expect(sideways.w.crashCause).toBe('hard landing');
    expect(sideways.air).toBeUndefined();
  }
});

test('timing the rail change controls how long a floater rides the lip before returning to the face', () => {
  const float = (seed: number, turn: number) => {
    const w = start(seed);
    const wave = w.wave!;
    const judge = new Judge();
    const lead = () => wave.side * (w.boardPos[2] - wave.breakZ(w.time));
    let climb = -1;
    ride(w, 13, (t) => {
      if (climb < 0 && lead() < 1.8) climb = t;
      if (climb < 0) return { trim: -1 };
      const elapsed = Math.round((t - climb) * 120);
      if (elapsed < 186) return { edge: wave.side };
      return { edge: elapsed < 186 + Math.round(120 * turn) ? -wave.side : 0, trim: 1 };
    }, () => judge.look(w, null));
    expect(w.restarts).toBe(0);
    expect(w.mode).toBe('riding');
    expect(w.boardPos[0] - wave.crestX(w.time)).toBeGreaterThan(1);
    expect(lead()).toBeGreaterThan(0);
    expect(wave.side * w.riderVel[2]).toBeGreaterThan(4);
    return judge.moves.find((m) => m.name === 'floater')?.lasted ?? 0;
  };
  for (const turn of [0.55, 0.6]) expect(float(0, turn)).toBeGreaterThan(0.45);
  const brief = float(1, 0.2);
  expect(brief).toBeGreaterThan(0.45);
  for (const turn of [0.3, 0.4, 0.5]) expect(float(1, turn)).toBeGreaterThan(brief);
  expect(float(1, 0.6)).toBeGreaterThan(brief + 0.3);
});

test('watching the crest lets a surfer adjust the floater exit after different stalls', () => {
  for (const stall of [716, 720, 724, 728]) {
    const w = start(0);
    const wave = w.wave!;
    const judge = new Judge();
    let crest = Infinity;
    ride(w, 13, (t) => {
      const tick = Math.round(t * 120);
      if (tick < stall) return { trim: -1 };
      if (w.boardPos[1] >= wave.height) crest = Math.min(crest, tick);
      if (tick < crest + 24) return { edge: wave.side };
      return { edge: tick < crest + 24 + 74 ? -wave.side : 0, trim: 1 };
    }, () => judge.look(w, null));
    expect(judge.moves.some((move) => move.name === 'floater'), String(stall)).toBe(true);
    expect(w.mode).toBe('riding');
    expect(w.restarts).toBe(0);
    expect(wave.side * (w.boardPos[2] - wave.breakZ(w.time))).toBeGreaterThan(0);
    expect(wave.side * w.riderVel[2]).toBeGreaterThan(4);
  }
});
