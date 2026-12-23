import { expect, test } from 'vitest';
import { Judge } from '../src/sim/surf/score.ts';
import { World } from '../src/sim/world.ts';
import { ride } from './helpers.ts';

const start = (seed: number) => new World({ switches: { surf: true }, seed });

test('weight forward and a back-to-front pump recover speed at the crest', () => {
  for (const seed of [0, 1, 3, 4]) {
    const speed = (back: number, front: number) => {
      const w = start(seed);
      const wave = w.wave!;
      ride(w, 190 / 120);
      const approach = Math.hypot(...w.riderVel);
      for (let i = 0; i < 120 && w.boardPos[1] < wave.height * 0.69; i++) {
        ride(w, 1 / 120, () => ({ edge: wave.side, crouch: true }));
      }
      expect(w.boardPos[1] / wave.height).toBeGreaterThan(0.6);
      expect(Math.hypot(...w.riderVel)).toBeLessThan(approach - 0.5);
      ride(w, 1, (t) => ({ trim: t < back ? -1 : front }));
      expect(w.mode).toBe('riding');
      return Math.hypot(...w.riderVel);
    };
    const coast = speed(0, 0);
    expect(speed(0, 1)).toBeGreaterThan(coast + 0.1);
    expect(speed(0.325, 1)).toBeGreaterThan(coast + 0.25);
  }
});

test('pumping down the line beats coasting or rapidly alternating S and W', () => {
  for (const seed of [0, 1, 4]) {
    const distance = (period: number, back: number) => {
      const w = start(seed);
      ride(w, 2);
      const from = w.riderPos[2];
      ride(w, 6, (t) => ({ trim: !period ? 0 : Math.round(t * 120) % period < back ? -1 : 1 }));
      expect(w.mode).toBe('riding');
      return w.wave!.side * (w.riderPos[2] - from);
    };
    const pumped = distance(132, 39);
    expect(pumped).toBeGreaterThan(distance(0, 0) + 4);
    expect(pumped).toBeGreaterThan(distance(32, 16) + 4);
  }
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

test('redirecting and extending at the lip gets the board clear and lands on the face', () => {
  for (const seed of [0, 1]) {
    const w = start(seed);
    const judge = new Judge();
    const up = w.wave!.side;
    ride(w, 5, (t) => ({
      edge: t < 1.5 ? 0 : t < 2.25 ? up : t < 2.8 ? -up : 0,
      crouch: t >= 1.5 && t < 2.5,
    }), () => judge.look(w, null));
    expect(judge.moves.find((m) => m.name === 'air')?.height).toBeGreaterThan(0.25);
    expect(w.mode).toBe('riding');
    expect(w.boardPos[0]).toBeGreaterThan(w.wave!.crestX(w.time));
  }
});

test('the board can ride over a breaking lip long enough to score a floater', () => {
  const w = start(1);
  const wave = w.wave!;
  const judge = new Judge();
  let climb = -1;
  ride(w, 9.5, (t) => {
    if (climb < 0 && (w.boardPos[2] - wave.breakZ(w.time)) * wave.side < 1.5) climb = t;
    if (climb < 0) return { trim: -1 };
    const elapsed = t - climb;
    if (elapsed < 1.25) return { edge: wave.side };
    return { edge: elapsed < 1.75 ? -wave.side : 0, trim: 1 };
  }, () => judge.look(w, null));
  expect(w.mode).toBe('riding');
  expect(judge.moves.find((m) => m.name === 'floater')?.lasted).toBeGreaterThan(0.45);
});
