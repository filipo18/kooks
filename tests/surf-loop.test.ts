import { expect, test } from 'vitest';
import { callout, direction } from '../src/app/words.ts';
import { Game } from '../src/app/game.ts';
import { AGAIN_AFTER, RideWatch } from '../src/sim/surf/rideWatch.ts';
import { roar } from '../src/audio/sound.ts';
import { neutralControls, type Controls } from '../src/sim/controls.ts';
import { parseRecording, replay } from '../src/sim/recording.ts';
import { HillWave } from '../src/sim/surf/wave.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import type { Mode } from '../src/sim/world.ts';
import { random, state } from './helpers.ts';

const newGame = () => new Game(defaultTuning(), { steadyCarving: true, softLanding: true, kiteParking: true, stallRecovery: true });

/** Plays for some seconds at 60 pictures a second. */
function play(game: Game, seconds: number, keys: (t: number) => Partial<Controls> = () => ({}), each?: (t: number) => void) {
  for (let i = 0; i < seconds * 60; i++) {
    game.frame(1 / 60, () => ({ ...neutralControls(), ...keys(i / 60) }));
    each?.(i / 60);
  }
}

/** Every number of the ride, less the count of restarts, which the game carries on from ride to ride. */
const numbers = (game: Game) => state(game.world).filter((_, i) => i !== 1);
const again = (game: Game) => {
  const world = replay(parseRecording(JSON.stringify(game.recording)));
  return state(world).filter((_, i) => i !== 1);
};

test('a visit starts on wave 0, N brings another and R the same one, and each can be repeated from its recording', () => {
  const game = newGame();
  expect(game.recording.seed).toBe(0);
  let taps = 0;
  play(game, 4, (t) => ({ edge: t > 1 ? 1 : 0, restart: t > 2 && taps++ === 0 }));
  expect(game.recording.seed).toBe(0);
  expect(again(game)).toEqual(numbers(game));

  const [world, restarts] = [game.world, game.world.restarts];
  taps = 0;
  play(game, 3, () => ({ next: taps++ === 0, edge: -1 }));
  expect(game.world).not.toBe(world);
  // The camera starts over whenever this changes.
  expect(game.world.restarts).toBeGreaterThan(restarts);
  expect(game.recording.seed).toBeGreaterThan(0);
  expect(game.recording.seed).toBe(game.seed);
  expect(again(game)).toEqual(numbers(game));
});

test('whatever ends a ride, it says so and the next one starts by itself about 3 seconds later', () => {
  const next = random(4);
  const endings = new Set<string>();
  for (let n = 0; n < 8; n++) {
    const game = newGame();
    let keys: Partial<Controls> = {};
    let over = 0;
    let longest = 0;
    let rides = game.world.restarts;
    play(game, 25, (t) => {
      if (Math.floor(t / 0.7) !== Math.floor((t - 1 / 60) / 0.7)) keys = { edge: Math.floor(next() * 3) - 1, trim: Math.floor(next() * 3) - 1, crouch: next() < 0.3 };
      return keys;
    }, () => {
      if (game.watch.ending) endings.add(game.watch.ending);
      over = game.world.restarts === rides && game.watch.ending ? over + 1 / 60 : 0;
      rides = game.world.restarts;
      longest = Math.max(longest, over);
    });
    expect(longest).toBeLessThan(AGAIN_AFTER + 0.1);
    expect(again(game)).toEqual(numbers(game));
  }
  expect([...endings]).toEqual(expect.arrayContaining(['caught', 'stopped']));
});

test('a fall on the open face is called out and the ride restarts after three seconds', () => {
  const game = newGame();
  play(game, 1);
  const before = game.world.restarts;
  game.world.crash('fell in');
  play(game, AGAIN_AFTER - 0.1);
  expect(game.watch.ending).toBe('fell');
  expect(game.world.restarts).toBe(before);
  play(game, 0.2);
  expect(game.world.restarts).toBeGreaterThan(before);
  expect(game.watch.ending).toBeNull();
  expect(game.world.mode).toBe('riding');
});

test('turning up the face and over the top is called that, and brings the same wave back', () => {
  const game = newGame();
  let seen: string | null = null;
  play(game, 8, () => (seen ? {} : { edge: 1 }), () => (seen ??= game.watch.ending));
  expect(seen).toBe('behind');
  play(game, 1);
  expect(game.world.restarts).toBeGreaterThan(0);
  expect(game.recording.seed).toBe(0);
  expect(game.world.mode).toBe('riding');
});

test('far out in front of the wave the ride is over too, but not after a moment there', () => {
  const { world } = newGame();
  const at = (ahead: number) => ({ ...world, time: 0, restarts: 0, mode: 'riding', wave: world.wave, boardPos: [world.wave!.crestX(0) + ahead, 0, 0] }) as unknown as typeof world;
  const watch = new RideWatch();
  world.wave!.begin(0);
  for (let i = 0; i < 40; i++) watch.look(at(30), 1 / 120);
  expect(watch.ending).toBeNull();
  watch.look(at(5), 1 / 120);
  for (let i = 0; i < 60; i++) watch.look(at(30), 1 / 120);
  expect(watch.ending).toBe('flat');
});

test('broken numbers start a new ride instead of freezing the screen', () => {
  const game = newGame();
  play(game, 0.2);
  game.world.riderVel[1] = NaN;
  play(game, 0.2);
  expect(game.pose.boardPos.every(Number.isFinite)).toBe(true);
  expect(game.world.mode).toBe('riding');
});

test('R and N always bring a fresh ride within a tenth of a second', () => {
  const game = newGame();
  play(game, 12, () => ({ edge: 1 }));
  for (const key of ['restart', 'next'] as const) {
    const { restarts } = game.world;
    let taps = 0;
    play(game, 0.1, () => ({ [key]: taps++ === 0 }));
    expect(game.world.restarts).toBe(restarts + 1);
    expect(game.world.mode).toBe('riding');
  }
});

test('the break roars louder the nearer it is, and a wave that never breaks is silent', () => {
  const game = newGame();
  play(game, 1);
  expect(roar(game.pose)).toBeGreaterThan(0.2);
  const hill = new HillWave();
  hill.begin(0);
  expect(roar({ ...game.pose, wave: hill })).toBe(0);
  class Breaking extends HillWave {
    away = 0;
    override peelSpeed() {
      return 3;
    }
    override breakZ() {
      return -this.away * this.side;
    }
  }
  const wave = new Breaking();
  wave.begin(0);
  const at = (away: number) => {
    wave.away = away;
    return roar({ ...game.pose, wave, time: 1, riderPos: [wave.crestX(1) + 1, 1, 0] });
  };
  expect(at(3)).toBe(1);
  expect(at(10)).toBeCloseTo(0.5, 1);
  expect(at(40)).toBeLessThan(0.15);
  expect(at(-20)).toBe(1);
});

/** What the game calls a ride that ends in this spot, metres from the break and from the crest, so many seconds in. */
function called(clear: number, ahead: number, seconds: number, mode: Mode) {
  const { world } = newGame();
  const wave = world.wave!;
  const watch = new RideWatch();
  const at = (time: number) => ({ ...world, time, mode, wave, crashCause: null, boardPos: [wave.crestX(time) + ahead, 0.5, wave.breakZ(time) + clear * wave.side] }) as unknown as typeof world;
  watch.look({ ...at(0), mode: 'riding', boardPos: [2, 0.5, wave.breakZ(0) + 8] } as unknown as typeof world, 1 / 120);
  for (let i = 0; i < 60; i++) watch.look(at(seconds), 1 / 120);
  return watch.ending;
}

test('it tells being caught by the break, the wave closing out and running out on the shoulder apart', () => {
  expect(called(-3, 2, 10, 'crashed')).toBe('caught');
  expect(called(-3, 2, 10, 'swimming')).toBe('caught');
  expect(called(-30, 6, 10, 'riding')).toBe('caught');
  expect(called(-3, 2, 64, 'crashed')).toBe('closed out');
  expect(called(-30, 6, 70, 'riding')).toBe('closed out');
  expect(called(8, 2, 10, 'crashed')).toBe('fell');
  expect(called(8, 5, 10, 'swimming')).toBe('stopped');
  expect(called(8, -6, 10, 'riding')).toBe('behind');
  expect(called(40, -6, 10, 'riding')).toBe('shoulder');
  expect(called(8, 2, 10, 'riding')).toBeNull();
});

test('after a long ride the crash timer advances exactly one wave and clears the ending', () => {
  const game = newGame();
  play(game, 13);
  game.world.crash('fell in');
  play(game, AGAIN_AFTER - 0.1);
  expect(game.visit.movesOn).toBe(true);
  expect(game.seed).toBe(0);
  play(game, 0.3);
  expect(game.visit.wave).toBe(2);
  expect(game.seed).toBeGreaterThan(0);
  expect(game.world.restarts).toBe(1);
  expect(game.watch.ending).toBeNull();
  expect(again(game)).toEqual(numbers(game));
});

test('the left cue starts after paddling and standing up', () => {
  const game = newGame();
  game.visit.seed = 16;
  game.change('paddle', 1);
  const cue = () => direction(game.world, game.judge.seconds);
  expect(cue()).toBe('');
  play(game, 6, () => ({ trim: 1, crouch: game.watch.caught }));
  expect(game.world.mode).toBe('riding');
  expect(cue()).toContain('A goes up');
  play(game, 3);
  expect(cue()).toBe('');
});

test('an immediate bottom turn still scores while the landing stays on screen', () => {
  const game = newGame();
  play(game, 1.5);
  play(game, 39 / 60, () => ({ crouch: true, edge: 1 }));
  play(game, 12 / 60, () => ({ crouch: true, edge: -1 }));
  play(game, 6 / 60, () => ({ edge: -1 }));
  play(game, 2);
  expect(game.judge.moves.slice(-2).map(m => m.name)).toEqual(['air', 'bottom turn']);
  expect(callout(game.judge.moves)?.name).toBe('air');
});

test('changing fin area and surf rocker rebuilds the hull and replays the new ride', () => {
  const game = newGame();
  for (const [key, value] of [['finArea', 0.03], ['surfNoseRocker', 0.18], ['surfTailRocker', 0.06]] as const) {
    expect(game.change(key, value)).toBe(true);
    const board = game.world.board;
    if (key === 'finArea') expect(board.fins.reduce((sum, fin) => sum + fin.area, 0)).toBeCloseTo(value);
    else expect(board.bottomHeight(key === 'surfNoseRocker' ? 1 : -1) - board.bottomHeight(0)).toBeCloseTo(value);
    play(game, 1);
    expect(again(game)).toEqual(numbers(game));
  }
});
