import { statSync } from 'node:fs';
import { Mesh, Raycaster, Texture, Vector3, type WebGLRenderer } from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { SEASON_IDS, waveSeed } from '../src/sim/surf/breaks.ts';
import { ridges, skyline } from '../scripts/lofoten.ts';
import { Motion } from '../src/render/motion.ts';
import { Sky } from '../src/render/sky.ts';
import { daylight, SUN, SUNLIGHT, TURNED } from '../src/render/sun.ts';
import { bake } from '../src/render/surfBake.ts';
import { drawWave } from '../src/app/waves.ts';
import { buildBoard, surfBoard } from '../src/sim/boardShape.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import { boardMesh, deckAt, footingAt, PLUG } from '../src/render/boardMesh.ts';
import { paint } from '../src/render/passes.ts';

vi.mock('../src/render/drawOnto.ts', () => ({ drawOnto: () => [new Texture(), new Texture()] }));
vi.mock('../src/render/passes.ts', async (real) => ({ ...await real<typeof import('../src/render/passes.ts')>(), paint: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test('each packed pair fits, and the sun stays behind the lip', () => {
  for (const id of [...SEASON_IDS, 'lofoten'] as const) {
    const folder = 'src/render/sky/' + (id === 'jetty' ? '' : id + '/');
    const sky = statSync(folder + 'sky.webp').size + statSync(folder + 'light.png').size;
    expect(sky).toBeLessThan(450000);
    if (id === 'lofoten') expect(sky + statSync(folder + 'land.webp').size).toBeLessThan(2500000);
    const [x, y, z] = daylight(id).sun;
    expect(x).toBeLessThan(0);
    expect(y).toBeGreaterThan(0);
    expect(Math.hypot(x, y, z)).toBeCloseTo(1);
  }
  expect(daylight(null)).toEqual(daylight('jetty'));
});

test('the Lofoten walls surround the rider and leave open sea under the sun', () => {
  const high = (bearing: number) => Math.max(...ridges.map(line => skyline(line, bearing)));
  for (const bearing of [-90, 0, 55, 90, 120, 137]) expect(high(bearing)).toBeGreaterThan(7);
  const [x, , z] = daylight('lofoten').sun;
  const sun = Math.atan2(z, x) * 180 / Math.PI;
  for (const bearing of [sun - 2, sun, sun + 2]) expect(high(bearing)).toBe(0);
  expect(high(sun - 17)).toBeGreaterThan(4);
  expect(high(sun + 12 - 360)).toBeGreaterThan(4);
});

test('the sharp shore is loaded on demand, shared with the beach, and released when leaving', async () => {
  const close = vi.fn();
  const fetch = vi.fn(async () => new Response(new Blob()));
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('createImageBitmap', async () => ({ close }));
  const sky = new Sky({ setRenderTarget() {} } as unknown as WebGLRenderer, new Motion());
  await sky.ready;
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(sky.backdrop).toBeNull();
  sky.go('lofoten');
  await sky.ready;
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(sky.backdrop).toBe(sky.dome.material);
  const mountain = sky.dome.material.uniforms.mountains.value as Texture;
  const dispose = vi.spyOn(mountain, 'dispose');
  sky.face(-1);
  expect(sky.uniforms.skySide.value).toBe(-1);
  sky.face(0);
  expect(sky.backdrop?.uniforms.mountains.value).toBe(mountain);
  sky.go('shelf');
  await sky.ready;
  expect(dispose).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledTimes(7);
  expect(sky.backdrop).toBeNull();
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

const sizes = [
  ['door', 2.4, 0.56, 64],
  ['shortboard', 1.78, 0.48, 28],
  ['fish', 1.68, 0.53, 32],
  ['needle', 2.05, 0.47, 34],
] as const;

test.each(sizes)('%s has the deck the feet stand on', (id, length, width, volume) => {
  const shape = buildBoard(surfBoard({ ...defaultTuning(), boardLength: length, boardWidth: width, boardVolume: volume }));
  const board = boardMesh(shape, length, {} as WebGLRenderer, id);
  board.updateMatrixWorld();
  const hull = board.children[0] as Mesh;
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  for (const x of [-0.62, -0.57, -0.53, 0.08, 0.11, 0.18]) {
    for (const z of [-0.11, -0.07, 0, 0.031, 0.085]) {
      ray.ray.origin.set(x, 1, z);
      const deck = ray.intersectObject(hull)[0].point.y;
      const footing = ray.intersectObject(board)[0].point.y;
      expect(Math.abs(deck - deckAt(shape, length, x, z))).toBeLessThan(0.001);
      expect(Math.abs(footing - footingAt(shape, length, x, z))).toBeLessThan(0.001);
    }
  }
  if (id === 'fish') {
    // Two keels and the loop where the leash starts, between the forks of the tail.
    expect(board.children).toHaveLength(4);
    ray.ray.origin.set(PLUG, 1, 0);
    expect(ray.intersectObject(board)[0].point.y).toBeCloseTo(0.03, 2);
    for (const z of [-0.12, 0, 0.12]) {
      ray.ray.origin.set(-length / 2 + 0.05, 1, z);
      expect(ray.intersectObject(hull).length > 0).toBe(z !== 0);
    }
  }
});
