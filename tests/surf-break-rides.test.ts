import { expect, test } from 'vitest';
import { neutralControls, type Controls } from '../src/sim/controls.ts';
import { BREAK_IDS, waveSeed, type BreakId } from '../src/sim/surf/breaks.ts';
import { BOARD_IDS, geared, RIDER_IDS, type BoardId, type RiderId } from '../src/sim/surf/gear.ts';
import { RideWatch } from '../src/sim/surf/rideWatch.ts';
import { Judge } from '../src/sim/surf/score.ts';
import { makeWave, type SurfWave } from '../src/sim/surf/wave.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import { STEP, World } from '../src/sim/world.ts';
import { KeySurfer } from './helpers-surf.ts';

function start(wave: SurfWave, rider: RiderId, board: BoardId) {
  return new World({ switches: { surf: true }, wave, tuning: geared(defaultTuning(), rider, board) });
}

test.each(BREAK_IDS)('every pairing can link turns at %s', (id) => {
  const wave = makeWave(waveSeed(id, 3));
  const seconds = id === 'nursery' || id === 'point' ? 20 : id === 'widow' ? 15 : 12;
  if (id === 'widow') expect(wave.height).toBe(3.2);
  for (const rider of RIDER_IDS) {
    for (const board of BOARD_IDS) {
      const w = start(wave, rider, board);
      const player = new KeySurfer({ seed: 4 });
      const watch = new RideWatch();
      for (let i = 0; i < seconds / STEP && !watch.ending; i++) {
        w.step(player.keysFor(w));
        watch.look(w, STEP);
      }
      expect(watch.ending, `${rider} on ${board}`).toBeNull();
      expect(player.turns.length).toBeGreaterThan(2);
    }
  }
});

function firstWave(id: BreakId, rider: RiderId, seconds: number, plan: (t: number, lead: number) => Partial<Controls>) {
  const wave = makeWave(waveSeed(id, 0));
  const w = start(wave, rider, 'shortboard');
  const judge = new Judge();
  const watch = new RideWatch();
  for (let i = 0; i < seconds / STEP && !watch.ending; i++) {
    const lead = (w.boardPos[2] - wave.breakZ(w.time)) * wave.side;
    w.step({ ...neutralControls(), ...plan(i / 120, lead) });
    watch.look(w, STEP);
    judge.look(w, watch.ending);
  }
  expect(watch.ending).toBeNull();
  expect((w.boardPos[2] - wave.breakZ(w.time)) * wave.side).toBeGreaterThan(0);
  return judge.moves;
}

test('a snap back down the wall at Long Point makes a cutback', () => {
  const moves = firstWave('point', 'maya', 10, (t) => t >= 1.5 && t < 2.45 ? { edge: -1, trim: -1 } : {});
  expect(moves.some((move) => move.name === 'cutback')).toBe(true);
});

test('Noa gets more air than Maya or Sal off the same Jetty lip', () => {
  const jump = (rider: RiderId) => {
    const moves = firstWave('jetty', rider, 6, (t) => ({
      edge: t < 1.5 ? 0 : t < 2.15 ? 1 : t < 2.45 ? -1 : 0,
      crouch: t >= 1.5 && t < 2.35,
    }));
    return moves.find((move) => move.name === 'air')?.height ?? 0;
  };
  const maya = jump('maya');
  expect(jump('noa')).toBeGreaterThan(maya + 0.2);
  expect(maya).toBeGreaterThan(jump('sal') + 0.1);
});

test.each(['maya', 'sal'] as const)('%s stalls, tucks and comes out of a barrel at Razor Shelf', (rider) => {
  let inside = false;
  const moves = firstWave('shelf', rider, 17, (_, lead) => {
    inside ||= lead < 0;
    return inside ? { trim: 1, crouch: true } : { trim: -1 };
  });
  expect(moves.find((move) => move.name === 'barrel')?.lasted).toBeGreaterThan(1);
});

test('Teo can lean forward on the smallest Nursery wave without sinking the nose', () => {
  const wave = makeWave(waveSeed('nursery', 9));
  expect(wave.height).toBe(1.2);
  for (const board of BOARD_IDS) {
    const w = start(wave, 'teo', board);
    const watch = new RideWatch();
    for (let i = 0; i < 8 / STEP; i++) {
      w.step({ ...neutralControls(), trim: i > 120 ? 1 : 0 });
      watch.look(w, STEP);
    }
    expect(watch.ending, board).toBeNull();
  }
});
