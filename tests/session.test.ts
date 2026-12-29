import { expect, test } from 'vitest';
import { asks, SESSIONS, sessionCalled, type Session } from '../src/app/season/sessions.ts';
import { Run } from '../src/app/season/run.ts';
import { BREAKS, SEASON_IDS } from '../src/sim/surf/breaks.ts';
import type { Move, MoveName, Ride } from '../src/sim/surf/score.ts';

const move = (name: MoveName, more: Partial<Move> = {}): Move => ({ name, at: 1, speed: 8, clear: 1, turned: 90, lasted: 1, height: 0.5, worth: 0.5, ...more });
const ride = (score: number | null, seconds = 10, moves: Move[] = []): Ride => ({ score, moves, lost: null, seconds, ending: 'fell' });
const heat: Session = { id: 'x', place: 'point', name: 'x', waves: 3, size: 0, goals: [{ kind: 'win' }, { kind: 'score', points: 6 }, { kind: 'total', points: 11 }], rival: { who: 'pip', scores: [4, 1, 3] } };
const with3 = (goals: Session['goals']): Session => ({ ...heat, goals, rival: undefined });

test('there are three sessions at every break in order, the last a heat, with waves that exist there', () => {
  expect(SESSIONS.map(({ place }) => place)).toEqual(SEASON_IDS.flatMap((place) => [place, place, place]));
  expect(new Set(SESSIONS.map(({ id }) => id)).size).toBe(15);
  SESSIONS.forEach(({ place, size, goals, rival, waves }, i) => {
    expect(BREAKS[place].sizes[size]).toBeGreaterThan(1);
    expect(Boolean(rival)).toBe(i % 3 === 2);
    expect(goals.some(({ kind }) => kind === 'win')).toBe(Boolean(rival));
    if (rival) expect(rival.scores).toHaveLength(waves);
    for (const goal of goals) expect(asks(goal, 'Pip')).toMatch(/^[A-Z][^—]+$/);
  });
});

test('a goal is met the moment it happens, is told once, and a fall does not take it away', () => {
  const run = new Run(with3([{ kind: 'ride', seconds: 8 }, { kind: 'move', move: 'turn', count: 2 }, { kind: 'mix', moves: ['bottom turn', 'air'] }]));
  expect(run.look(7.9, [], 1)).toEqual([]);
  expect(run.look(8, [], 1)).toHaveLength(1);
  expect(run.look(9, [], 1)).toEqual([]);
  expect(run.look(9, [move('bottom turn'), move('cutback')], 1)).toHaveLength(1);
  run.rode(ride(3, 9), 1);
  expect(run.met).toEqual([true, true, false]);
  // Moves on different waves don't add up.
  run.look(3, [move('air')], 1);
  expect(run.met[2]).toBe(false);
  run.look(4, [move('air'), move('bottom turn')], 1);
  expect(run.met[2]).toBe(true);
  expect(run.over).toBe(true);
});

test('a left counts only on a left, and a move has to last or rise as much as asked', () => {
  const run = new Run(with3([{ kind: 'ride', seconds: 5, side: -1 }, { kind: 'move', move: 'barrel', count: 1, least: 2 }, { kind: 'move', move: 'air', count: 1, least: 0.8 }]));
  run.look(9, [move('barrel', { lasted: 1.9 }), move('air', { height: 0.7, lasted: 3 })], 1);
  expect(run.met).toEqual([false, false, false]);
  run.look(5, [move('barrel', { lasted: 2 }), move('air', { height: 0.8 })], -1);
  expect(run.met).toEqual([true, true, true]);
});

test('rides too short for a score use up no wave', () => {
  const run = new Run(heat);
  for (let i = 0; i < 10; i++) run.rode(ride(null, 1), 1);
  expect(run.wave).toBe(1);
  expect(run.rivalScores).toEqual([]);
});

test('in a heat the best two waves count, the rival rides after you, and it is won only at the end', () => {
  const run = new Run(heat);
  run.rode(ride(3), 1);
  expect(run.rivalScores).toEqual([4]);
  expect(run.needed).toBe(1.1);
  run.rode(ride(6.2), 1);
  expect(run.met).toEqual([false, true, false]);
  expect(run.needed).toBeNull();
  expect(run.over).toBe(false);
  run.rode(ride(1), 1);
  expect(run.total).toBe(9.2);
  expect(run.rivalTotal).toBe(7);
  expect(run.over).toBe(true);
  expect(run.met).toEqual([true, true, false]);
  // Nothing more counts after the last wave.
  run.rode(ride(10), 1);
  expect(run.result).toEqual({ id: 'x', met: [true, true, false], best: 6.2, total: 9.2 });
});

test('a heat that is level is not won', () => {
  const run = new Run(heat);
  for (const score of [3.5, 3.5, 0]) run.rode(ride(score), 1);
  expect(run.total).toBe(run.rivalTotal);
  expect(run.met[0]).toBe(false);
});

test('every session can be found by its id', () => {
  for (const session of SESSIONS) expect(sessionCalled(session.id)).toBe(session);
});
