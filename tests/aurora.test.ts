import { Scene, ShaderMaterial, Vector3, type WebGLRenderer } from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { Motion } from '../src/render/motion.ts';
import { Sky } from '../src/render/sky.ts';
import { daylight } from '../src/render/sun.ts';

afterEach(() => vi.unstubAllGlobals());

function scene() {
  const render = vi.fn();
  const renderer = { render, autoClear: true, setRenderTarget: vi.fn() } as unknown as WebGLRenderer;
  vi.stubGlobal('fetch', vi.fn(async () => new Response()));
  vi.stubGlobal('createImageBitmap', async () => ({ close() {} }));
  const sky = new Sky(renderer, new Motion());
  const water = new ShaderMaterial();
  sky.underLights(water);
  return { sky, water, render };
}

test('the moon is behind the lip and turns with the sky', async () => {
  const { sky } = scene();
  sky.go('aurora');
  await sky.ready;
  const { sun } = sky.uniforms;
  const { x, y, z } = sun.value;
  expect(x).toBeLessThan(0);
  expect(y).toBeGreaterThan(0);
  expect(Math.abs(Math.atan2(z, x) * 180 / Math.PI - 170)).toBeLessThan(5);
  sky.face(-1);
  expect(sun.value.toArray()).toEqual([x, y, -z]);
  sky.face(0);
  expect(sun.value.y).toBe(y);
  const turn = sky.uniforms.skyTurn.value;
  expect(sun.value.x).toBeCloseTo(x * Math.cos(turn) + z * Math.sin(turn));
  expect(sun.value.z).toBeCloseTo(z * Math.cos(turn) - x * Math.sin(turn));
});

test('changing breaks releases the moving sky and restores the daylight shader and light', async () => {
  const { sky, water, render } = scene();
  const things = new Scene();
  const { curtains, sunlight } = sky.uniforms;
  for (let visit = 0; visit < 2; visit++) {
    sky.go('aurora');
    await sky.ready;
    expect(water.defines.AURORA).toBe(1);
    sky.shine(1 / 60, false, false, things, new Vector3());
    expect(things.children).toHaveLength(1);
    const target = curtains.value!.renderTarget!;
    expect(target.width).toBe(1024);
    const disposed = vi.fn();
    target.addEventListener('dispose', disposed);
    sky.go('shelf');
    await sky.ready;
    expect(disposed).toHaveBeenCalledOnce();
    expect(curtains.value).toBeNull();
    expect(things.children).toHaveLength(0);
    expect(things.fog).toBeNull();
    expect(water.defines.AURORA).toBeUndefined();
    render.mockClear();
    sky.shine(1 / 60, false);
    expect(render).not.toHaveBeenCalled();
    expect(sunlight.value.toArray()).toEqual(daylight('shelf').sunlight);
  }
});

test('a later choice wins while the night sky is loading', async () => {
  const { sky } = scene();
  sky.go('aurora');
  const late = sky.ready;
  sky.go('point');
  await Promise.all([late, sky.ready]);
  expect(sky.night).toBe(false);
  expect(sky.exposure).toBe(daylight('point').exposure);
});

test('reduced motion slows the lights without jumping when it changes', async () => {
  const { sky } = scene();
  sky.go('aurora');
  await sky.ready;
  const light = sky.uniforms.sunlight.value;
  sky.shine(0, false);
  const start = light.clone();
  sky.shine(0.5, true);
  const slow = light.clone();
  sky.shine(0, false);
  expect(light).toEqual(slow);
  sky.shine(0.5, false);
  expect(slow.g).toBeGreaterThan(start.g);
  expect(slow.g - start.g).toBeLessThan(light.g - slow.g);
});

test('day and night share the bay and switching back restores its sky and shadows', async () => {
  const { sky } = scene();
  sky.go('lofoten');
  await sky.ready;
  const dome = sky.backdrop!;
  const day = dome.fragmentShader;
  const mountains = dome.uniforms.mountains.value;
  const disposed = vi.fn();
  mountains.addEventListener('dispose', disposed);
  sky.go('aurora');
  await sky.ready;
  expect(sky.backdrop!.fragmentShader).not.toBe(day);
  expect(sky.backdrop!.uniforms.mountains.value).toBe(mountains);
  expect(sky.uniforms.sun.value.y).toBeCloseTo(Math.sin(28 * Math.PI / 180));
  sky.shine(1, false);
  sky.go('lofoten');
  await sky.ready;
  expect(sky.backdrop!.fragmentShader).toBe(day);
  expect(sky.backdrop!.uniforms.mountains.value).toBe(mountains);
  expect(sky.uniforms.sun.value.toArray()).toEqual(daylight('lofoten').sun);
  expect(sky.uniforms.sunlight.value.toArray()).toEqual(daylight('lofoten').sunlight);
  expect(disposed).not.toHaveBeenCalled();
  sky.go('shelf');
  await sky.ready;
  expect(sky.backdrop).toBeNull();
  expect(disposed).toHaveBeenCalledOnce();
});
