import { expect, test } from 'vitest';
import { neutralControls } from '../src/sim/controls.ts';
import { emptySample } from '../src/sim/water.ts';
import { World } from '../src/sim/world.ts';

const surf = () => new World({ switches: { surf: true } });

test('a surf ride starts on the face, with no rope or kite, and the wave alone carries it', () => {
  const world = surf();
  expect(world.roped).toBe(false);
  expect(world.kite).toBeNull();
  for (let i = 0; i < 120 * 15; i++) world.step();
  expect(world.mode).toBe('riding');
  expect(world.telemetry.speed).toBeGreaterThan(5);
  expect(world.energy.rope).toBe(0);
});

test('a restart brings the very same wave and start back', () => {
  const world = surf();
  const from = [...world.boardPos, ...world.boardVel, ...world.boardRot, ...world.riderPos];
  for (let i = 0; i < 300; i++) world.step({ ...neutralControls(), edge: 1 });
  world.step({ ...neutralControls(), restart: true });
  [...world.boardPos, ...world.boardVel, ...world.boardRot, ...world.riderPos].forEach((value, i) => expect(value).toBeCloseTo(from[i], 9));
});

test('the table the picture draws is the surface the physics feels', () => {
  const wave = surf().wave!;
  const { data, columns } = wave.table;
  const sample = emptySample();
  wave.begin(0);
  // The first row, wherever the break has got to.
  const z = wave.breakZ(2) + wave.side * wave.table.from;
  for (let i = 0; i < columns; i++) {
    wave.sample(wave.crestX(2) + data[i * 4], data[i * 4 + 1], z, 2, sample);
    expect(Math.abs(sample.depth)).toBeLessThan(0.002);
  }
});

test('entry keeps up with the crest and has a modest lead along the wave', () => {
  for (const seed of [0, 1, 2, 3, 4, 9]) {
    const { boardVel, wave } = new World({ switches: { surf: true }, seed });
    expect(boardVel[0]).toBeCloseTo(wave!.speed);
    expect(boardVel[2] * wave!.side).toBeGreaterThan(wave!.peelSpeed(0));
    expect(Math.hypot(...boardVel)).toBeGreaterThan(8);
    expect(Math.hypot(...boardVel)).toBeLessThan(9.2);
  }
});
