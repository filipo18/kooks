import { expect, test } from 'vitest';
import { Game } from '../src/app/game.ts';
import { Run } from '../src/app/season/run.ts';
import { SESSIONS, type Goal, type Session } from '../src/app/season/sessions.ts';
import { Visit } from '../src/app/visit.ts';
import { AGAIN_AFTER } from '../src/sim/surf/rideWatch.ts';
import { BREAK_IDS, BREAKS, breakOf } from '../src/sim/surf/breaks.ts';
import { waveLike } from '../src/sim/surf/breakWave.ts';
import { geared } from '../src/sim/surf/gear.ts';
import { neutralControls, type Controls } from '../src/sim/controls.ts';
import { parseRecording, replay } from '../src/sim/recording.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import { random, state } from './helpers.ts';

const newGame = () => new Game(defaultTuning(), { steadyCarving: true, softLanding: true, kiteParking: true, stallRecovery: true });
function play(game: Game, seconds: number, keys: Partial<Controls> = {}) {
  for (let i = 0; i < seconds * 60; i++) game.frame(1 / 60, () => ({ ...neutralControls(), ...keys }));
}
const tap = (game: Game, key: 'next' | 'restart') => {
  let taps = 0;
  for (let i = 0; i < 6; i++) game.frame(1 / 60, () => ({ ...neutralControls(), [key]: taps++ === 0 }));
};
const session = (more: Partial<Session> = {}): Session => ({ ...SESSIONS[0], waves: 2, goals: [{ kind: 'ride', seconds: 3 }, { kind: 'score', points: 9.9 }, { kind: 'ride', seconds: 99 }], ...more });
const setOut = (game: Game, of: Session) => {
  const run = new Run(of);
  game.setOut({ place: of.place, size: of.size, session: true }, run);
  return run;
};

test('a session runs its waves one after another and then stands still until something new begins', () => {
  const game = newGame();
  const run = setOut(game, session());
  const goals: Goal[] = [];
  game.onGoals = (met) => goals.push(...met);
  const first = game.seed;
  expect(breakOf(first)).toBe('nursery');
  play(game, 4);
  expect(goals).toHaveLength(1);
  game.world.crash('fell in');
  play(game, AGAIN_AFTER + 0.3);
  expect(run.scores).toHaveLength(1);
  expect(game.seed).not.toBe(first);
  expect(breakOf(game.seed)).toBe('nursery');
  expect(game.finished).toBe(false);
  play(game, 3);
  game.world.crash('fell in');
  play(game, AGAIN_AFTER + 0.3);
  expect(run.scores).toHaveLength(2);
  expect(game.finished).toBe(true);
  const { time } = game.world;
  play(game, 1);
  expect(game.world.time).toBe(time);
  expect(goals).toHaveLength(1);
  setOut(game, session());
  play(game, 0.5);
  expect(game.finished).toBe(false);
  expect(game.world.mode).toBe('riding');
});

test('R and N each use up a wave that was ridden, once, and one that hardly began is free', () => {
  const game = newGame();
  const run = setOut(game, session({ waves: 3 }));
  play(game, 1);
  tap(game, 'restart');
  tap(game, 'next');
  expect(run.scores).toHaveLength(0);
  play(game, 3);
  const { seed } = game;
  tap(game, 'restart');
  expect(run.scores).toHaveLength(1);
  expect(game.seed).toBe(seed);
  play(game, 3);
  tap(game, 'next');
  expect(run.scores).toHaveLength(2);
  play(game, 3);
  tap(game, 'next');
  expect(game.finished).toBe(true);
});

test('in a heat a wave that has a score is not ridden twice', () => {
  const game = newGame();
  const run = setOut(game, session({ waves: 4, rival: { who: 'pip', scores: [1, 1, 1, 1] } }));
  const { seed } = game;
  play(game, 1);
  tap(game, 'restart');
  expect(game.seed).toBe(seed);
  play(game, 3);
  tap(game, 'restart');
  expect(run.scores).toHaveLength(1);
  const second = game.seed;
  expect(second).not.toBe(seed);
  play(game, 3);
  game.world.crash('fell in');
  play(game, 0.5);
  tap(game, 'restart');
  expect(run.scores).toHaveLength(2);
  expect(game.seed).not.toBe(second);
});

test('leaving a session in the middle of a ride counts nothing more', () => {
  const game = newGame();
  const run = setOut(game, session());
  play(game, 4);
  game.setOut({ place: 'nursery' });
  expect(run.scores).toHaveLength(0);
  expect(game.run).toBeNull();
  play(game, 1);
  expect(run.scores).toHaveLength(0);
});

test('a session is over as soon as all its goals are met, and that ride counts too', () => {
  const game = newGame();
  const run = setOut(game, session({ waves: 5, goals: [{ kind: 'ride', seconds: 2 }, { kind: 'ride', seconds: 2 }, { kind: 'ride', seconds: 3 }] }));
  play(game, 4);
  expect(game.finished).toBe(false);
  tap(game, 'next');
  expect(run.scores).toHaveLength(1);
  expect(game.finished).toBe(true);
});

test('a move counts for as much as the screen says it was', () => {
  const run = new Run(session({ goals: [{ kind: 'move', move: 'barrel', count: 1, least: 2.5 }, { kind: 'move', move: 'air', count: 1, least: 0.8 }, { kind: 'win' }] }));
  const move = { at: 1, points: 1, turned: 0, lasted: 0, height: 0 };
  run.look(5, [{ ...move, name: 'barrel', lasted: 2.499999999999994 }, { ...move, name: 'air', height: 0.7575 }] as never, 1);
  expect(run.met).toEqual([true, true, false]);
  run.look(5, [{ ...move, name: 'barrel', lasted: 2.44 }] as never, 1);
  const short = new Run(session({ goals: [{ kind: 'move', move: 'barrel', count: 1, least: 2.5 }, { kind: 'win' }, { kind: 'win' }] }));
  short.look(5, [{ ...move, name: 'barrel', lasted: 2.44 }] as never, 1);
  expect(short.met[0]).toBe(false);
});

test('waves come from the break and size that was asked for, and lefts are spread over a session', () => {
  for (const place of BREAK_IDS) {
    const visit = new Visit(random(4), { place, size: 1, session: true, any: true });
    let lefts = 0;
    for (let i = 0; i < 10; i++) {
      expect(breakOf(visit.seed)).toBe(place);
      const { height, side } = waveLike(visit.seed);
      expect(Math.abs(height - BREAKS[place].sizes[1])).toBeLessThan(0.08);
      if (side < 0) lefts++;
      visit.rode(3, 1, true);
      expect(visit.movesOn).toBe(true);
      visit.moveOn();
    }
    expect(lefts).toBe(Math.round(10 * BREAKS[place].lefts));
  }
});

test('another surfer on another board rides differently, and the ride can be repeated from its recording', () => {
  const game = newGame();
  const ride = () => {
    game.setOut({ place: 'point' });
    play(game, 3, { edge: 1 });
    return state(game.world).filter((_, i) => i !== 1);
  };
  const plain = ride();
  game.equip('teo', 'needle');
  const other = ride();
  expect(game.tuning).toEqual(geared(defaultTuning(), 'teo', 'needle'));
  expect(other).not.toEqual(plain);
  expect(state(replay(parseRecording(JSON.stringify(game.recording)))).filter((_, i) => i !== 1)).toEqual(other);
  game.equip('maya', 'shortboard');
  expect(ride()).toEqual(plain);
});
