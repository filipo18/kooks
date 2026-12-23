import { statSync } from 'node:fs';
import { type WebGLRenderer } from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { BREAK_IDS, waveSeed } from '../src/sim/surf/breaks.ts';
import { Motion } from '../src/render/motion.ts';
import { Sky } from '../src/render/sky.ts';
import { daylight, SUN, SUNLIGHT, TURNED } from '../src/render/sun.ts';
import { bake } from '../src/render/surfBake.ts';
import { drawWave } from '../src/app/waves.ts';
import { paint } from '../src/render/passes.ts';

vi.mock('../src/render/passes.ts', async (real) => ({ ...await real<typeof import('../src/render/passes.ts')>(), paint: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test('each packed pair fits, and the sun stays behind the lip', () => {
  for (const id of BREAK_IDS) {
    const folder = 'src/render/sky/' + (id === 'jetty' ? '' : id + '/');
    expect(statSync(folder + 'sky.webp').size + statSync(folder + 'light.png').size).toBeLessThan(450000);
    const [x, y, z] = daylight(id).sun;
    expect(x).toBeLessThan(0);
    expect(y).toBeGreaterThan(0);
    expect(Math.hypot(x, y, z)).toBeCloseTo(1);
  }
  expect(daylight(null)).toEqual(daylight('jetty'));
});

test('the seed changes the shadow on the same sheet without moving its water', () => {
  const sheet = drawWave(0);
  const job = { ...sheet.table, data: sheet.drawn, height: sheet.wave.height };
  const beach = bake(job);
  const late = bake(job, waveSeed('point', 0));
  expect(late.light.some((value, i) => i % 4 === 0 && value !== beach.light[i])).toBe(true);
  expect(late.roof.every((value, i) => value === beach.roof[i])).toBe(true);
});

test('a late decode never replaces the latest choice, and every decoded bitmap closes', async () => {
  let release!: () => void, decoding!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  const started = new Promise<void>((resolve) => { decoding = resolve; });
  const close = vi.fn();
  const fetch = vi.fn(async () => new Response(new Blob()));
  vi.stubGlobal('fetch', fetch);
  let hold = false;
  vi.stubGlobal('createImageBitmap', async () => {
    if (hold) {
      decoding();
      await wait;
    }
    return { close };
  });
  const sky = new Sky({ setRenderTarget() {} } as unknown as WebGLRenderer, new Motion());
  await sky.ready;
  expect(fetch).toHaveBeenCalledTimes(2);
  hold = true;
  sky.go('point');
  const late = sky.ready;
  await started;
  hold = false;
  sky.go('shelf');
  sky.face(-1);
  await sky.ready;
  release();
  await late;
  // The plain sky, the original photograph and the reef.
  expect(paint).toHaveBeenCalledTimes(3);
  expect(close).toHaveBeenCalledTimes(6);
  const [x, y, z] = daylight('shelf').sun;
  expect(sky.uniforms.sun.value.toArray()).toEqual([x, y, -z]);
  sky.go('shelf');
  expect(fetch).toHaveBeenCalledTimes(6);
  sky.face(0);
  sky.go(null);
  await sky.ready;
  expect(sky.uniforms.sunlight.value.toArray()).toEqual(SUNLIGHT);
  expect(sky.uniforms.skyTurn.value).toBe(TURNED);
  expect(sky.uniforms.sun.value.y).toBe(SUN[1]);
});
