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
    const drive = speed(0, 1);
    const pump = speed(0.325, 1);
    expect(drive).toBeGreaterThan(coast + 0.1);
    expect(pump).toBeGreaterThan(coast + 0.25);
    expect(pump).toBeGreaterThan(drive + 0.05);
  }
});

test('driving or pumping down the line beats coasting or rapidly alternating S and W', () => {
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
    const coast = distance(0, 0);
    const drive = distance(1, 0);
    expect(drive).toBeGreaterThan(coast + 4);
    expect(pumped).toBeGreaterThan(coast + 4);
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
