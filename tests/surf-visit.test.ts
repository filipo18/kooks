import { expect, test } from 'vitest';
import { Hints, type Hint } from '../src/app/hints.ts';
import type { Timed } from '../src/sim/surf/surfer.ts';
import { SET, Visit } from '../src/app/visit.ts';
import { drawWave, partsOf, revive } from '../src/app/waves.ts';
import { neutralControls, type Controls } from '../src/sim/controls.ts';
import { waveLike } from '../src/sim/surf/breakWave.ts';
import { Judge, type Move } from '../src/sim/surf/score.ts';
import { makeWave } from '../src/sim/surf/wave.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import { STEP, World } from '../src/sim/world.ts';
import { random, state } from './helpers.ts';

/** Rides so many waves for this long each and says how high they were and which way they went. */
function ride(visit: Visit, waves: number, seconds: number) {
  return Array.from({ length: waves }, () => {
    const { height, side } = waveLike(visit.seed);
    visit.rode(seconds, 3, true);
    visit.moveOn();
    return { height, side };
  });
}
const mean = (waves: { height: number }[]) => waves.reduce((sum, { height }) => sum + height, 0) / waves.length;

test('waves come in sets of three of one size, which grows while the rides are long', () => {
  const visit = new Visit(random(3));
  expect(visit.seed).toBe(0);
  const sets = Array.from({ length: 5 }, () => ride(visit, SET, 25));
  for (const set of sets) for (const { height } of set) expect(Math.abs(height - mean(set))).toBeLessThan(0.15);
  for (let i = 1; i < 4; i++) expect(mean(sets[i])).toBeGreaterThan(mean(sets[i - 1]) + 0.05);
  expect(mean(sets[4])).toBeLessThan(2.65);
});

test('three short rides in a row bring an easier set, and passing on waves changes nothing', () => {
  const visit = new Visit(random(5));
  for (let i = 0; i < 2; i++) visit.rode(4, null, true);
  expect(visit.movesOn).toBe(false);
  visit.rode(4, null, true);
  expect(visit.movesOn).toBe(true);
  expect(visit.easier).toBe(true);
  visit.moveOn();
  expect(visit.wave).toBe(1);
  const smaller = waveLike(visit.seed).height;
  expect(smaller).toBeLessThan(1.9);
  for (let i = 0; i < 7; i++) {
    visit.rode(1, null, false);
    visit.moveOn();
    expect(Math.abs(waveLike(visit.seed).height - smaller)).toBeLessThan(0.15);
  }
  // However badly it goes, there is always a wave.
  for (let i = 0; i < 30; i++) {
    visit.rode(2, 0, true);
    if (visit.movesOn) visit.moveOn();
  }
  expect(waveLike(visit.seed).height).toBeGreaterThan(1.39);
});

test('lefts wait until a few rides went well', () => {
  let lefts = 0;
  for (let n = 0; n < 20; n++) {
    const visit = new Visit(random(n));
    for (const { side } of ride(visit, 3, 20)) expect(side).toBe(1);
    lefts += ride(visit, 10, 20).filter(({ side }) => side < 0).length;
  }
  expect(lefts).toBeGreaterThan(30);
  expect(lefts).toBeLessThan(90);
});

test('the wave that was prepared is the one that comes', () => {
  const visit = new Visit(random(8));
  for (let n = 0; n < 40; n++) {
    const seconds = 3 + 9 * (n % 4);
    const early = visit.peek(seconds);
    expect(visit.peek(seconds)).toBe(early);
    visit.rode(seconds, 1, seconds >= 8);
    visit.moveOn();
    expect(visit.seed).toBe(early);
  }
});

test('a wave made on another thread is the same wave to the last digit', () => {
  const sheet = drawWave(12);
  const { drift } = drawWave(12);
  const there = revive(structuredClone(sheet, { transfer: partsOf(sheet) }));
  expect(there.table).toBe(there.wave.table);
  expect(there.drift).toEqual(drift);
  const go = (wave: World['wave']) => {
    const world = new World({ tuning: defaultTuning(), switches: { surf: true, kite: false, waves: false }, seed: 12, wave });
    for (let i = 0; i < 600; i++) world.step({ ...neutralControls(), edge: i % 200 < 60 ? 1 : 0 });
    return state(world);
  };
  expect(go(there.wave)).toEqual(go(makeWave(12)));
});

/** Holds these keys for some seconds with the rider at one spot on the wave, and lists the hints that showed. */
function say(hints: Hints, judge: Judge, seconds: number, { keys = {} as Partial<Controls>, height = 0.6, up = 0, speed = 8 } = {}) {
  const wave = { height: 2, speed: 9, side: 1, crestX: () => 0 };
  const shown = new Set<Hint | null>();
  for (let i = 0; i < seconds / STEP; i++) {
    const world = { wave, mode: 'riding', restarts: 0, time: 0, boardPos: [1, 2 * height, 0], boardVel: [9, up, 7], telemetry: { speed } };
    hints.look(world as unknown as World, { ...neutralControls(), ...keys }, judge);
    shown.add(hints.now);
  }
  shown.delete(null);
  return [...shown];
}

/** Tells the hints about some pumps in a row. */
function pump(hints: Hints, judge: Judge, timing: Timed['timing'], times = 1) {
  const world = { wave: { height: 2, speed: 9, side: 1, crestX: () => 0 }, mode: 'riding', restarts: 0, time: 0, boardPos: [1, 1.2, 0], boardVel: [9, 0, 7], telemetry: { speed: 8 } };
  for (let i = 0; i < times; i++) hints.look(world as unknown as World, neutralControls(), judge, { move: 'pump', timing, at: i, worth: 1 });
}

test('hints come one at a time when they help, and are gone for good once done', () => {
  let saved: Hint[] = [];
  const hints = new Hints([], () => (saved = [...hints.done]));
  const judge = new Judge();
  expect(say(hints, judge, 5)).toEqual([]);
  hints.on = true;
  expect(say(hints, judge, 0.9)).toEqual([]);
  expect(say(hints, judge, 4)).toEqual(['speed']);
  say(hints, judge, 1, { keys: { trim: 1 } });
  expect(hints.now).toBeNull();
  expect(saved).toEqual(['speed']);
  // A moment of quiet, then the next thing that helps.
  expect(say(hints, judge, 4)).toEqual([]);
  expect(say(hints, judge, 2)).toEqual(['pump']);
  pump(hints, judge, 'late');
  pump(hints, judge, 'good', 2);
  expect(hints.now).toBe('pump');
  pump(hints, judge, 'good');
  expect(hints.now).toBeNull();
  say(hints, judge, 4);
  expect(say(hints, judge, 4, { height: 0.2 })).toEqual(['bottom turn']);
  judge.moves.push({ name: 'bottom turn' } as Move);
  say(hints, judge, 0.1);
  expect(hints.now).toBeNull();
  expect(say(hints, judge, 7, { keys: { edge: 1 }, height: 0.9, up: 1 })).toEqual(['tap']);
  say(hints, judge, 0.1);
  for (let i = 0; i < 3; i++) {
    say(hints, judge, 0.15, { keys: { edge: 1 } });
    say(hints, judge, 0.3);
  }
  expect(saved).toEqual(['speed', 'pump', 'bottom turn', 'tap']);
  expect(say(hints, judge, 7, { height: 0.7, up: 2 })).toEqual(['tight']);
  say(hints, judge, 0.5, { keys: { edge: -1, trim: -1 } });
  judge.moves.push({ name: 'top turn' } as Move);
  say(hints, judge, 0.1);
  expect(say(hints, judge, 7, { height: 0.2 })).toEqual(['push']);
  say(hints, judge, 0.4, { keys: { crouch: true } });
  say(hints, judge, 0.1);
  expect(saved).toHaveLength(6);

  const later = new Hints(saved);
  later.on = true;
  expect(say(later, new Judge(), 20, { height: 0.2 })).toEqual([]);
  // Nobody has to look at the same words for ever.
  const stubborn = new Hints();
  stubborn.on = true;
  say(stubborn, new Judge(), 140);
  expect(say(stubborn, new Judge(), 20)).toEqual([]);
});

test('a fast crouched climb prompts an air until one is landed', () => {
  const hints = new Hints(['speed', 'pump', 'bottom turn', 'tap', 'tight', 'push']);
  hints.on = true;
  const judge = new Judge();
  const climb = { keys: { edge: 1, crouch: true }, height: 0.6, up: 2 };
  expect(say(hints, judge, 1.5, climb)).toEqual(['air']);
  judge.moves.push({ name: 'air' } as Move);
  expect(say(hints, judge, 12, climb)).toEqual([]);
  expect(hints.done.has('air')).toBe(true);
});
