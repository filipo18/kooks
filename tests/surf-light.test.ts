import { expect, test } from 'vitest';
import { lightWave, partsOf, revive } from '../src/app/waves.ts';
import { ROOF } from '../src/render/surfBake.ts';
import { SurfQuality } from '../src/render/surfQuality.ts';

test('the light on a wave is worked out for every point, and comes over from another thread whole', () => {
  const sheet = lightWave(4);
  const { rows, columns } = sheet.table;
  const { baked } = revive(structuredClone(sheet, { transfer: partsOf(sheet) }));
  expect(baked!.light.length).toBe(rows * columns * 4);
  expect(baked!.roof.length).toBe(ROOF.wide * ROOF.tall * 4);
  // From 0x7c00 on, half precision means infinite or not a number.
  for (const numbers of [baked!.light, baked!.roof]) expect(numbers.every((half) => half < 0x7c00)).toBe(true);
  // Some of the wave has the sun behind it, and some of it is open to the sky.
  expect(baked!.light.some((half, i) => i % 4 === 0 && half > 0x3c00)).toBe(true);
  expect(baked!.light.some((half, i) => i % 4 === 2 && half > 0x4200)).toBe(true);
});

const run = (quality: SurfQuality, seconds: number, took: (i: number) => number) => {
  for (let i = 0, t = 0; t < seconds; i++) {
    t += took(i);
    quality.look(took(i));
  }
};

test('a stutter changes nothing, and a slow computer gets fewer pixels first', () => {
  const quality = new SurfQuality();
  run(quality, 20, (i) => (i % 40 === 0 ? 0.1 : 1 / 60));
  expect(quality.step.pixels).toBe(1);
  run(quality, 14, () => 1 / 40);
  expect(quality.step.pixels).toBeLessThan(1);
  expect(quality.step.whitewater).toBe(true);
  // Once it keeps up it stays as it is.
  run(quality, 5, () => 1 / 60);
  const { step } = quality;
  run(quality, 20, () => 1 / 60);
  expect(quality.step).toBe(step);
});

test('it goes back to the full picture when leaving things out does not help, and the player can always choose', () => {
  const quality = new SurfQuality();
  run(quality, 90, () => 1 / 30);
  expect(quality.step.pixels).toBe(1);
  quality.choose(true);
  expect(quality.step.whitewater).toBe(false);
  quality.choose(false);
  expect(quality.step.whitewater).toBe(true);
});

test('a very slow GPU sheds pixels in seconds, keeping the volumetric foam if that is enough', () => {
  const quality = new SurfQuality();
  run(quality, 4, () => 1 / 18);
  expect(quality.step.pixels).toBe(0.7);
  run(quality, 10, () => 1 / 60);
  expect(quality.step.whitewater).toBe(true);
  expect(quality.step.fine).toBe(true);
  run(quality, 5, () => 1 / 18);
  expect(quality.step.whitewater).toBe(false);
});
