import { expect, test } from 'vitest';
import type { Film } from '../src/render/film.ts';
import { Motion } from '../src/render/motion.ts';
import { emptyPose } from '../src/render/pose.ts';
import type { Sky } from '../src/render/sky.ts';
import { SurfSpray } from '../src/render/surfSpray.ts';

// Only the emitted geometry is needed. No shader runs in this test.
function sprayFrom(roll: number, clearance = 0) {
  const spray = new SurfSpray({ uniforms: {} } as Sky, new Motion(), { behind: {} } as Film);
  const pose = emptyPose();
  pose.clearance = clearance;
  pose.boardVel = [8, 0, 0];
  pose.boardRot = [Math.sin(roll / 2), 0, 0, Math.cos(roll / 2)];
  pose.splash = -1500;
  spray.update(pose, null, 1 / 60, 0, 720);
  const { kind, speed } = spray.drops.geometry.attributes;
  const sideways: number[] = [];
  for (let i = 0; i < kind.count; i++) if (kind.getY(i) > 0) sideways.push(speed.getZ(i));
  return sideways;
}

test('even with negative net power the loaded rail throws a fan to the outside of either turn', () => {
  const plain = sprayFrom(0);
  expect(plain.length).toBeGreaterThan(0);
  for (const roll of [-0.8, 0.8]) {
    const fan = sprayFrom(roll);
    expect(fan.length).toBeGreaterThan(3 * plain.length);
    expect(fan.every((v) => v * roll < 0)).toBe(true);
    expect(sprayFrom(roll, 0.1)).toHaveLength(0);
  }
});
