import { expect, test } from 'vitest';
import { Game } from '../src/app/game.ts';
import { Hints, type Hint } from '../src/app/hints.ts';
import { Rhythm } from '../src/app/rhythm.ts';
import { tripFor } from '../src/app/season/plan.ts';
import { Drill, practiceBefore, PRACTICES, PRACTICE_IDS } from '../src/app/season/practice.ts';
import { Progress } from '../src/app/season/progress.ts';
import { SESSIONS, sessionCalled } from '../src/app/season/sessions.ts';
import { Visit } from '../src/app/visit.ts';
import { timing } from '../src/app/words.ts';
import { BREAKS, breakOf } from '../src/sim/surf/breaks.ts';
import { waveLike } from '../src/sim/surf/breakWave.ts';
import type { Move } from '../src/sim/surf/score.ts';
import type { Timed } from '../src/sim/surf/surfer.ts';
import { neutralControls, type Controls } from '../src/sim/controls.ts';
import { AGAIN_AFTER } from '../src/sim/surf/rideWatch.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import { random } from './helpers.ts';

const push = (when: Timed['timing'] = 'good', move: Timed['move'] = 'pump'): Timed => ({ move, timing: when, at: 0, worth: 1 });
const air = { name: 'air' } as Move;
const turn = { name: 'top turn' } as Move;

test('good pumps in a row are counted once each, and a bad one, a long break or a new ride starts over', () => {
  const rhythm = new Rhythm();
  let time = 0;
  let restarts = 0;
  const look = (timed: Timed | null) => rhythm.look({ surfer: { timed }, restarts, time });
  expect(look(null)).toBeNull();
  const first = push();
  expect(look(first)).toBe(first);
  expect(look(first)).toBeNull();
  time = 1;
  look(push());
  expect(rhythm.row).toBe(2);
  // An air in between says nothing about the pumps.
  look(push('late', 'air'));
  expect(rhythm.row).toBe(2);
  time = 2;
  look(push('early'));
  expect(rhythm.row).toBe(0);
  look(push());
  time = 5;
  look(push());
  expect(rhythm.row).toBe(1);
  restarts = 1;
  time = 0;
  expect(look(null)).toBeNull();
  expect(rhythm.row).toBe(0);
  expect(rhythm.look({ restarts, time })).toBeNull();
});

test('a push is called by its timing, with how many good ones that makes', () => {
  expect(timing(push(), 1)).toBe('Good');
  expect(timing(push(), 4)).toBe('Good ×4');
  expect(timing(push('early'), 0)).toBe('Early');
  expect(timing(push('good', 'air'), 0)).toBe('Good');
});

test('pumping is learned with good pumps only, and the advice follows the last try', () => {
  const drill = new Drill(PRACTICES.pump);
  expect(drill.advice).toBe(PRACTICES.pump.how);
  drill.look(push('early'), []);
  expect(drill.advice).toMatch(/^Early/);
  drill.look(push('good', 'air'), []);
  expect(drill.advice).toMatch(/^Early/);
  for (let i = 1; i < 5; i++) expect(drill.look(push(), [air])).toBe(false);
  expect(drill.look(push('late'), [])).toBe(false);
  expect(drill.have).toBe(4);
  expect(drill.look(push(), [])).toBe(true);
  expect(drill.advice).toMatch(/press N/);
  // It is told once.
  expect(drill.look(push(), [])).toBe(false);
  expect(drill.have).toBe(5);
});

test('an air is learned by landing one, not by taking off, and also on a wave with fewer moves than the last', () => {
  const drill = new Drill(PRACTICES.air);
  drill.look(null, [turn, turn, turn]);
  expect(drill.look(push('good', 'air'), [turn, turn, turn])).toBe(false);
  drill.look(null, []);
  expect(drill.look(null, [air])).toBe(true);
});

test('each practice comes before the session it is for, at the same break, in words that fit', () => {
  for (const id of PRACTICE_IDS) {
    const practice = PRACTICES[id];
    const session = sessionCalled(practice.before)!;
    expect(session.place).toBe(practice.place);
    expect(practiceBefore(session.id)).toBe(practice);
    expect(BREAKS[practice.place].sizes[practice.size]).toBeGreaterThan(1);
    for (const { text } of [...practice.opening, ...practice.passed]) {
      expect(text.length).toBeLessThan(200);
      expect(text).not.toMatch(/—/);
    }
  }
  expect(practiceBefore(SESSIONS[0].id)).toBeNull();
});

test('what a practice taught is not hinted at again', () => {
  let saved: Hint[] = [];
  const hints = new Hints(['speed'], () => (saved = [...hints.done]));
  hints.know('pump');
  expect(saved).toEqual(['speed', 'pump']);
});

test('what was practised is kept, and a season saved before there was any still loads', () => {
  const progress = Progress.load('{"version":1,"begun":true,"rider":"teo","board":"door","met":{"nursery-1":3},"records":{}}');
  expect(progress.stars).toBe(2);
  expect(progress.practised.size).toBe(0);
  progress.practised.add('pump');
  expect([...Progress.load(progress.save()).practised]).toEqual(['pump']);
  expect(Progress.load(progress.save()).stars).toBe(2);
  for (const junk of ['"pump"', '7', '{"pump":1}', '["moon",null]']) expect(Progress.load(`{"version":1,"practised":${junk}}`).practised.size).toBe(0);
});

test('what was said about a landing is gone once it is over, and on the next wave', () => {
  const drill = new Drill(PRACTICES.air);
  const { how } = PRACTICES.air;
  const wait = (seconds: number, moves: Move[] = []) => {
    for (let i = 0; i < seconds * 120; i++) drill.look(null, moves);
  };
  drill.look(push('good', 'air'), [turn]);
  wait(1, [turn]);
  expect(drill.advice).toMatch(/land/);
  wait(1.5, [turn]);
  expect(drill.advice).toBe(how);
  drill.look(push('late', 'air'), [turn]);
  wait(5, [turn]);
  expect(drill.advice).toMatch(/^Late/);
  drill.begin();
  expect(drill.advice).toBe(how);
  // The same landing is not counted again when the words change.
  const twice = new Drill({ ...PRACTICES.air, need: 2 });
  twice.look(push('good', 'air'), []);
  for (let i = 0; i < 400; i++) twice.look(null, [air]);
  expect(twice.have).toBe(1);
  twice.begin();
  twice.look(null, [air]);
  expect(twice.done).toBe(true);
  twice.begin();
  expect(twice.look(null, [])).toBe(false);
  expect(twice.advice).toMatch(/press N/);
});

test('the waves for each plan are the ones it asks for', () => {
  expect(tripFor({ place: 'jetty', session: null, practice: PRACTICES.air })).toEqual({ place: 'jetty', size: 1, session: true, any: false, rights: true });
  expect(tripFor({ place: 'nursery', session: SESSIONS[0] })).toEqual({ place: 'nursery', size: 0, session: true, any: false, rights: false });
  expect(tripFor({ place: 'jetty', session: SESSIONS[7] })).toEqual({ place: 'jetty', size: 1, session: true, any: true, rights: false });
  expect(tripFor({ place: 'point', session: null })).toEqual({ place: 'point', size: 0, session: false, any: false, rights: false });
});

test('the waves of a practice all break right', () => {
  const visit = new Visit(random(4), tripFor({ place: 'jetty', session: null, practice: PRACTICES.air }));
  for (let i = 0; i < 10; i++) {
    expect(breakOf(visit.seed)).toBe('jetty');
    expect(waveLike(visit.seed).side).toBe(1);
    visit.rode(3, 1, true);
    visit.moveOn();
  }
});

const newGame = () => new Game(defaultTuning(), { steadyCarving: true, softLanding: true, kiteParking: true, stallRecovery: true });
function play(game: Game, seconds: number, keys: Partial<Controls> = {}) {
  for (let i = 0; i < seconds * 60; i++) game.frame(1 / 60, () => ({ ...neutralControls(), ...keys }));
}

test('a practice goes on for as many waves as it takes, and stops after the wave on which it worked', () => {
  const game = newGame();
  const drill = new Drill(PRACTICES.pump);
  const told: string[] = [];
  game.onPush = ({ timing: when }) => told.push(when);
  game.onPractised = () => told.push('done');
  game.setOut({ place: 'nursery', size: 1, session: true, rights: true }, null, drill);
  expect(game.hints.on).toBe(false);
  for (let wave = 0; wave < 3; wave++) {
    const { seed } = game;
    play(game, 0.5);
    game.world.crash('fell in');
    play(game, AGAIN_AFTER + 0.3);
    expect(game.finished).toBe(false);
    expect(game.seed).not.toBe(seed);
  }
  const tell = (when: Timed['timing']) => {
    game.world.surfer!.timed = push(when);
    play(game, 1 / 60);
  };
  tell('late');
  for (let i = 0; i < 5; i++) tell('good');
  expect(told).toEqual(['late', 'good', 'good', 'good', 'good', 'good', 'done']);
  // The wave is still there to be ridden.
  play(game, 0.5);
  expect(game.finished).toBe(false);
  let taps = 0;
  for (let i = 0; i < 4; i++) game.frame(1 / 60, () => ({ ...neutralControls(), restart: taps++ === 0 }));
  expect(game.finished).toBe(true);
  game.setOut({ place: 'nursery' });
  expect(game.drill).toBeNull();
  expect(game.hints.on).toBe(true);
  play(game, 0.5);
  expect(game.finished).toBe(false);
});
