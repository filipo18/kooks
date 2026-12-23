import { expect, test } from 'vitest';
import { Game } from '../src/app/game.ts';
import { neutralControls, type Controls } from '../src/sim/controls.ts';
import { parseRecording, replay } from '../src/sim/recording.ts';
import { STAND_TIME, taken } from '../src/sim/surf/catch.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import { World } from '../src/sim/world.ts';
import { random, roughRiding, state } from './helpers.ts';

const lying = () => new World({ switches: { surf: true, paddle: true } });
/** Metres from the crest, positive on the beach side. */
const ahead = (w: World) => w.boardPos[0] - w.wave!.crestX(w.time);
/** What a rider feels as the wave taking over, and the moment the game says to stand up. */
const picked = (w: World) => taken(w.wave!, w.time, w.boardPos, w.boardVel);

function go(w: World, seconds: number, keys: (t: number) => Partial<Controls>, each?: (t: number) => void) {
  for (let i = 0; i < seconds * 120; i++) {
    w.step({ ...neutralControls(), ...keys(i / 120) });
    each?.(i / 120);
  }
  return w;
}

test('a sprint on flat water goes as fast as a person can paddle', () => {
  const w = go(lying(), 2.5, () => ({ trim: 1 }));
  expect(ahead(w)).toBeGreaterThan(8);
  expect(w.boardVel[0]).toBeGreaterThan(1.6);
  expect(w.boardVel[0]).toBeLessThan(2);
});

test('without paddling, or starting too late, the wave passes under', () => {
  for (const start of [Infinity, 3.2]) {
    const w = go(lying(), 9, (t) => ({ trim: t > start ? 1 : 0 }));
    expect(w.mode, `from ${start} s`).toBe('paddling');
    expect(ahead(w), `from ${start} s`).toBeLessThan(-5);
  }
});

test('pointed along the wave instead of at the beach, paddling doesn’t catch it', () => {
  const w = lying();
  let had = false;
  go(w, 9, () => ({ trim: 1, edge: 1 }), () => (had ||= picked(w)));
  expect(had).toBe(false);
});

test('A turns the nose left and D right', () => {
  const [left, right] = [-1, 1].map((edge) => go(lying(), 2, () => ({ trim: 1, edge })));
  expect(right.boardVel[2]).toBeGreaterThan(0.3);
  expect(left.boardVel[2]).toBeCloseTo(-right.boardVel[2], 1);
});

test('getting up takes half a second, and the legs take over with no jump in place or speed', () => {
  const w = lying();
  let pressed = -1;
  let up = -1;
  let last = [...w.riderPos, ...w.riderVel, ...w.boardPos, ...w.boardVel];
  let worst = 0;
  go(w, 6, (t) => {
    if (pressed < 0 && picked(w)) pressed = t;
    return { trim: 1, crouch: pressed >= 0 };
  }, (t) => {
    const now = [...w.riderPos, ...w.riderVel, ...w.boardPos, ...w.boardVel];
    if (up < 0 && w.mode === 'riding') {
      up = t;
      for (let i = 0; i < 3; i++) {
        worst = Math.max(worst, Math.abs(now[i + 3] - last[i + 3]));
        // It moves on at the speed it has.
        expect(Math.abs(now[i] - last[i] - now[i + 3] / 120)).toBeLessThan(0.003);
      }
    }
    last = now;
  });
  expect(up - pressed).toBeGreaterThan(STAND_TIME - 0.03);
  expect(up - pressed).toBeLessThan(STAND_TIME + 0.03);
  // Less than 3 g for one step.
  expect(worst).toBeLessThan(0.25);
  // Space and W are still down from catching the wave, and don't bend the legs or press the nose down.
  expect(w.mode).toBe('riding');
  expect(w.trim).toBe(0);
  expect(w.legTarget).toBeGreaterThan(0.6);
});

/**
 * Someone at the keyboard: they start paddling a while after the ride begins, press Space a reaction time after the wave
 * takes them, off by some more, and lean into the turn along the wave for about as long as it takes.
 */
function person(seed: number, start: number, side: 1 | -1 = 1) {
  const next = random(seed);
  const error = (size: number) => (next() * 2 - 1) * size;
  const w = lying();
  const from = start + error(0.2);
  const [late, hold, wait, turn] = [0.35 + error(0.25), 0.15 + error(0.08), 0.1 + error(0.2), 0.5 + error(0.2)];
  let had = -1;
  let up = -1;
  let stood = 0;
  go(w, 12, (t) => {
    if (had < 0 && picked(w)) had = t;
    if (up < 0 && w.mode === 'riding') up = t;
    const space = had + late;
    return {
      trim: t > from && (had < 0 || t < space + error(0.05)) ? 1 : 0,
      crouch: had >= 0 && t > space && t < space + hold,
      edge: had >= 0 && t > space + wait && t < space + wait + turn ? side : 0,
    };
  }, (t) => {
    if (up >= 0 && w.mode === 'riding' && ahead(w) > -1 && ahead(w) < 14) stood = t - up;
  });
  return { caught: had >= 0, stood };
}

test('a person who follows what the screen says catches it nearly every time, and one who waits too long doesn’t', () => {
  const rides = Array.from({ length: 24 }, (_, i) => person(i, 0.6 + (i % 6) * 0.2));
  expect(rides.filter((r) => r.caught).length).toBeGreaterThanOrEqual(23);
  expect(rides.filter((r) => r.stood > 3).length).toBeGreaterThanOrEqual(20);
  const late = Array.from({ length: 8 }, (_, i) => person(i, 3.3));
  expect(late.filter((r) => r.stood > 3).length).toBe(0);
});

test('any keys at all while lying or getting up never break a number', () => {
  for (let seed = 0; seed < 20; seed++) {
    const w = lying();
    for (const controls of roughRiding(seed, 1500)) {
      w.step(seed % 2 ? { ...controls, trim: Math.abs(controls.trim) } : controls);
      if (w.tumble) break;
      expect(state(w).every((n) => typeof n !== 'number' || Number.isFinite(n))).toBe(true);
    }
  }
});

test('a paddled ride repeats from its recording, a missed wave says why, and the next try starts by itself', () => {
  const game = new Game(defaultTuning(), { steadyCarving: true, softLanding: true, kiteParking: true, stallRecovery: true });
  game.change('paddle', 1);
  expect(game.world.mode).toBe('paddling');
  let seen: string | null = null;
  const play = (seconds: number, keys: (t: number) => Partial<Controls>) => {
    for (let i = 0; i < seconds * 60; i++) {
      game.frame(1 / 60, () => ({ ...neutralControls(), ...keys(i / 60) }));
      seen ??= game.watch.ending;
    }
  };
  play(8.5, (t) => ({ trim: t > 3.5 ? 1 : 0 }));
  expect(seen).toBe('paddled late');
  play(3, () => ({}));
  expect(game.world.mode).toBe('paddling');
  expect(ahead(game.world)).toBeGreaterThan(5);
  play(8, (t) => ({ trim: t < 4 ? 1 : 0, crouch: game.watch.caught }));
  const numbers = (w: World) => state(w).filter((_, i) => i !== 1);
  expect(numbers(replay(parseRecording(JSON.stringify(game.recording))))).toEqual(numbers(game.world));

  seen = null;
  play(0.1, (t) => ({ restart: t === 0 }));
  play(4, (t) => ({ trim: t < 1 ? 1 : 0, crouch: t > 1 }));
  expect(seen).toBe('stood early');
});
