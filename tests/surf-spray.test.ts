import { expect, test, vi } from 'vitest';
import type { Film } from '../src/render/film.ts';
import { Motion } from '../src/render/motion.ts';
import { emptyPose } from '../src/render/pose.ts';
import type { Sky } from '../src/render/sky.ts';
import { SurfSpray } from '../src/render/surfSpray.ts';

// Only the emitted geometry is needed. No shader runs in this test.
function sprayFrom(roll: number, clearance = 0, turnRate = 0, load = 1) {
  const spray = new SurfSpray({ uniforms: {} } as Sky, new Motion(), { behind: {} } as Film);
  const pose = emptyPose();
  pose.turnRate = turnRate;
  pose.load = load;
  pose.clearance = clearance;
  pose.boardVel = [8, 0, 0];
  pose.boardRot = [Math.sin(roll / 2), 0, 0, Math.cos(roll / 2)];
  pose.splash = -1500;
  spray.update(pose, null, 1 / 60, 0, 720);
  const { kind, speed, from } = spray.drops.geometry.attributes;
  const drops = [];
  for (let i = 0; i < kind.count; i++) if (kind.getY(i) > 0) {
    drops.push({ side: speed.getZ(i), lift: speed.getY(i), forward: speed.getX(i), x: from.getX(i), life: kind.getY(i) });
  }
  return drops;
}

test('even with negative net power the loaded rail throws a fan to the outside of either turn', () => {
  const plain = sprayFrom(0);
  expect(plain.length).toBeGreaterThan(0);
  for (const roll of [-0.8, 0.8]) {
    const fan = sprayFrom(roll);
    expect(fan.length).toBeGreaterThan(3 * plain.length);
    expect(fan.every(({ side }) => side * roll < 0)).toBe(true);
    expect(sprayFrom(roll, 0.1)).toHaveLength(0);
  }
});

test('a loaded snap throws a taller fan from farther back than a steady carve', () => {
  using random = vi.spyOn(Math, 'random');
  random.mockReturnValue(0.75);
  const carve = sprayFrom(0.8, 0, 0.6, 1.4);
  const snap = sprayFrom(0.8, 0, 3, 1.4);
  expect(snap.length).toBeGreaterThan(carve.length);
  expect(snap.length).toBeGreaterThan(sprayFrom(0.8, 0, 3, 0.3).length);
  expect(snap.length).toBeLessThanOrEqual(Math.ceil(2720 / 60));
  expect(snap[0].x).toBeLessThan(carve[0].x);
  expect(snap[0].forward).toBeLessThan(carve[0].forward);
  expect(snap[0].lift).toBeGreaterThan(1.5 * carve[0].lift);
  expect(snap[0].lift).toBeGreaterThan(6);
  expect(snap[0].life).toBeGreaterThan(0.5);
  expect(snap[0].life).toBeLessThan(0.9);
  expect(sprayFrom(0, 0, 3, 1.4)).toEqual(sprayFrom(0));
  expect(sprayFrom(0.8, 0.1, 3, 1.4)).toHaveLength(0);
});

test('spray stops above the 5 mm contact threshold even during a loaded snap', () => {
  expect(sprayFrom(0.8, 0.005, 3, 1.4).length).toBeGreaterThan(0);
  expect(sprayFrom(0.8, 0.01, 3, 1.4)).toHaveLength(0);
});
