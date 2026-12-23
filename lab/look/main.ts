import {
  AddEquation, BufferAttribute, BufferGeometry, Color, CustomBlending, DataTexture, DataUtils, DepthTexture, FloatType, GLSL3, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Matrix4, Mesh, NearestFilter, NoToneMapping, OneFactor, OneMinusSrcAlphaFactor, PerspectiveCamera,
  RGBAFormat, Scene, ShaderMaterial, SphereGeometry, SrcAlphaFactor, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget, type Texture,
} from 'three';
import { light, ROOF } from './bake.ts';
import { FINISH, GROW, SHRINK, SMOOTH_EDGES } from './shaders/camera.ts';
import { COMMON } from './shaders/common.ts';
import { DROPS_FRAGMENT, DROPS_VERTEX } from './shaders/drops.ts';
import { SHEET_VERTEX } from './shaders/sheet.ts';
import { SKY_FRAGMENT, SKY_LOOKUP, SKY_VERTEX } from './shaders/sky.ts';
import { WATER_FRAGMENT } from './shaders/water.ts';
import { WHITEWATER } from './shaders/whitewater.ts';
import { fullscreen, makeTiles, paint } from './tiles.ts';
import { CardTimer } from './timer.ts';
import { BreakingWave } from '../../src/sim/surf/breakWave.ts';
import { drawWave, LIP, PEEL, SPEED } from './waveShape.ts';

const ask = new URLSearchParams(location.search);
const renderer = new WebGLRenderer({ canvas: document.querySelector('#view') as HTMLCanvasElement, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = NoToneMapping;
renderer.info.autoReset = false;
const timer = new CardTimer(renderer);

const height = Number(ask.get('sun') ?? 32) * (Math.PI / 180);
const turn = Number(ask.get('turn') ?? 222) * (Math.PI / 180);
const sun = new Vector3(Math.cos(height) * Math.cos(turn), Math.sin(height), Math.cos(height) * Math.sin(turn));
const tiles = makeTiles(renderer, sun);

// The lab's own wave, or with ?wave=0 (or any other seed) the one the game rides.
const seed = ask.get('wave');
const real = seed === null ? null : new BreakingWave(Number(seed));
const table = real ? real.table : drawWave();
const side = real ? real.side : 1;
/** The columns at the edge of the lip and on top of the wave. */
const lip = real ? [real.table.start.edge + 6, real.table.start.back] : LIP;
const lit = light(table, lip[0], [sun.x, sun.y, sun.z], side);
const data = (values: Float32Array): Texture => {
  const t = new DataTexture(values, table.columns, table.rows, RGBAFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
};
/** Half-precision numbers, because not every phone and Mac can blend between full ones. */
const roof = new DataTexture(Uint16Array.from(lit.roof, (v) => DataUtils.toHalfFloat(v)), ...lit.roofSize, RGBAFormat, HalfFloatType);
roof.minFilter = roof.magFilter = LinearFilter;
roof.needsUpdate = true;

/** Parts that can be left out, to see and to measure what each is worth. */
const PARTS = ['SURFACE_FOAM', 'FINE_FOAM', 'FINE_RIPPLES', 'GLOW', 'REFLECTIONS', 'GLITTER', 'VOLUME', 'DROPS', 'SPILL'] as const;
type Part = (typeof PARTS)[number];
const off = new Set<string>((ask.get('off') ?? '').split(',').filter(Boolean));

const shared = {
  time: { value: 0 }, eye: { value: new Vector3() }, sun: { value: sun }, sunlight: { value: new Color(5.0, 4.55, 3.85) },
  skyMap: { value: tiles.sky }, rippleTile: { value: tiles.ripple }, foamTile: { value: tiles.foam }, heapTile: { value: tiles.heap },
  waveTable: { value: data(table.data) }, waveNormal: { value: data(lit.normal) }, waveLight: { value: data(lit.light) }, waveFlow: { value: data(lit.flow) },
  waveAt: { value: new Vector4(0, 0, 1, 0) }, waveSize: { value: new Vector4(table.rows, table.columns, table.from, table.spacing) },
  roofMap: { value: roof }, roofSpan: { value: new Vector2(...ROOF) }, depthMap: { value: null as Texture | null }, unproject: { value: new Matrix4() },
  pixelAngle: { value: 0.001 }, speeds: { value: new Vector2(real?.speed ?? SPEED, PEEL) }, turns: { value: new Vector3(...lit.turns) }, lipAt: { value: new Vector2(...lip) }, screen: { value: new Vector2() },
  absorb: { value: new Color(0.80, 0.12, 0.135) }, scatter: { value: new Color(0.8, 1.0, 0.85) },
  glowSize: { value: Number(ask.get('glow') ?? 1.25) }, rippleSize: { value: 1 }, oldFoam: { value: 0.4 }, exposure: { value: 0.62 },
};

/** The sheet's corners as column and metres from the break: fine by the lip, wider further off, out to the horizon. */
function sheetGeometry(): BufferGeometry {
  const extra = 40;
  const along: number[] = [];
  for (let s = -14; s <= 9; s += 0.1) along.push(s);
  for (let s = 9.2, step = 0.2; s < 2500; s += step, step *= 1.085) along.push(s);
  for (let s = -14.2, step = 0.2; s > -2500; s -= step, step *= 1.085) along.unshift(s);
  const wide = table.columns + 2 * extra;
  const position = new Float32Array(along.length * wide * 3);
  const index: number[] = [];
  along.forEach((s, j) => {
    for (let i = 0; i < wide; i++) {
      const at = j * wide + i;
      position.set([i - extra, s, 0], at * 3);
      if (i && j) index.push(at - wide - 1, at - wide, at - 1, at - 1, at - wide, at);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

const defines = Object.fromEntries(PARTS.filter((p) => !off.has(p)).map((p) => [p, '']));
const water = new Mesh(sheetGeometry(), new ShaderMaterial({ glslVersion: GLSL3, vertexShader: SHEET_VERTEX, fragmentShader: WATER_FRAGMENT, uniforms: shared, defines: { ...defines }, side: 2 }));
water.frustumCulled = false;
const dome = new Mesh(new SphereGeometry(1, 32, 24), new ShaderMaterial({ glslVersion: GLSL3, vertexShader: SKY_VERTEX, fragmentShader: COMMON + SKY_LOOKUP + SKY_FRAGMENT, uniforms: shared, side: 1, depthWrite: false }));
dome.frustumCulled = false;
dome.renderOrder = 1;
const scene = new Scene();
scene.add(water, dome);

const DROPS = 12000;
const dropShape = new InstancedBufferGeometry();
dropShape.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
dropShape.setIndex([0, 1, 2, 0, 2, 3]);
dropShape.setAttribute('number', new InstancedBufferAttribute(Float32Array.from({ length: DROPS }, (_, i) => i), 1));
dropShape.instanceCount = DROPS;
const drops = new Mesh(dropShape, new ShaderMaterial({
  glslVersion: GLSL3, vertexShader: DROPS_VERTEX, fragmentShader: DROPS_FRAGMENT, uniforms: shared, transparent: true, depthWrite: false,
  blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
}));
drops.frustumCulled = false;
const dropScene = new Scene();
dropScene.add(drops);
const whitewater = fullscreen(WHITEWATER, shared);

const camera = new PerspectiveCamera(55, 16 / 9, 0.1, 6000);
/** Where to stand, counted from the crest and the break: ahead, up, along. */
const VIEWS: Record<string, { at: [number, number, number]; to: [number, number, number]; fov: number }> = {
  surfer: { at: [3.3, 0.95, 5.2], to: [0.75, 0.95, -1.5], fov: 58 },
  barrel: { at: [0.95, 0.75, -2.6], to: [1.35, 0.95, 4], fov: 78 },
  beach: { at: [46, 2.4, 9], to: [0, 1.0, -1.5], fov: 17 },
  line: { at: [3.4, 1.5, 3.5], to: [0.9, 0.9, 11], fov: 66 },
  ride: { at: [4.2, 2.2, -4.5], to: [0.6, 0.7, 6], fov: 62 },
  broken: { at: [6.5, 1.3, -11], to: [0.5, 0.7, -15], fov: 62 },
  wide: { at: [16, 3.0, 12], to: [0, 0.8, -2], fov: 45 },
};
let view = VIEWS[ask.get('view') ?? 'surfer'] ?? VIEWS.surfer;

const size = new Vector2();
const target = (type: typeof HalfFloatType, w: number, h: number, samples = 0) =>
  new WebGLRenderTarget(w, h, { type, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, samples, depthBuffer: false });
let picture: WebGLRenderTarget;
let steps: WebGLRenderTarget[] = [];
let cloud: WebGLRenderTarget;
let developed: WebGLRenderTarget;
const samples = Number(ask.get('samples') ?? 0);
const pixel = { value: new Vector2() };
const from = { value: null as Texture | null };
const first = { value: 0 };
const shrink = fullscreen(SHRINK, { picture: from, pixel, first });
const grow = fullscreen(GROW, { picture: from, pixel });
grow.blending = 2;
const smoothEdges = fullscreen(SMOOTH_EDGES, { picture: from, pixel });
const finish = fullscreen(FINISH, {
  picture: { value: null }, spill: { value: null }, volume: { value: null }, exposure: shared.exposure, time: shared.time, pixel,
}, { ...defines });

function resize(): void {
  const [w, h] = [innerWidth, innerHeight];
  renderer.setPixelRatio(Math.min(devicePixelRatio, Math.sqrt((1920 * 1080) / (w * h))));
  renderer.setSize(w, h, false);
  renderer.getDrawingBufferSize(size);
  shared.screen.value.copy(size);
  picture?.dispose();
  cloud?.dispose();
  developed?.dispose();
  steps.forEach((s) => s.dispose());
  picture = target(HalfFloatType, size.x, size.y, samples);
  picture.depthTexture = new DepthTexture(size.x, size.y, UnsignedIntType);
  picture.depthBuffer = true;
  shared.depthMap.value = picture.depthTexture;
  developed = new WebGLRenderTarget(size.x, size.y, { depthBuffer: false });
  cloud = target(HalfFloatType, Math.ceil(size.x / 2), Math.ceil(size.y / 2));
  steps = [1, 2, 3, 4, 5].map((n) => target(HalfFloatType, Math.max(1, size.x >> n), Math.max(1, size.y >> n)));
  camera.aspect = w / h;
}
addEventListener('resize', resize);
resize();

function draw(): void {
  const t = shared.time.value;
  const crest = real ? real.crestX(t) : SPEED * t;
  // The table's rows count along +z, and the break runs towards +z.
  const breakZ = real ? real.breakZ(t) : PEEL * t;
  if (real) shared.speeds.value.y = real.peelSpeed(t);
  shared.waveAt.value.set(crest, breakZ, side, 0);
  const [cx, cz] = [crest, breakZ];
  camera.position.set(cx + view.at[0], view.at[1], cz + side * view.at[2]);
  camera.lookAt(cx + view.to[0], view.to[1], cz + side * view.to[2]);
  camera.fov = view.fov;
  camera.updateProjectionMatrix();
  shared.eye.value.copy(camera.position);
  shared.pixelAngle.value = (2 * Math.tan((view.fov * Math.PI) / 360)) / cloud.height;

  timer.run('water and sky', () => {
    renderer.setRenderTarget(picture);
    renderer.render(scene, camera);
  });
  if (!off.has('VOLUME')) {
    shared.unproject.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
    timer.run('whitewater', () => paint(renderer, whitewater, cloud));
  }
  if (!off.has('DROPS')) {
    timer.run('drops', () => {
      renderer.autoClear = false;
      renderer.setRenderTarget(picture);
      renderer.render(dropScene, camera);
      renderer.autoClear = true;
    });
  }
  if (!off.has('SPILL')) {
    timer.run('spill of light', () => {
      let source: WebGLRenderTarget = picture;
      steps.forEach((to, i) => {
        from.value = source.texture;
        pixel.value.set(0.5 / to.width, 0.5 / to.height);
        first.value = i === 0 ? 1 : 0;
        paint(renderer, shrink, to);
        source = to;
      });
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      for (let i = steps.length - 1; i > 0; i--) {
        from.value = steps[i].texture;
        pixel.value.set(1 / steps[i].width, 1 / steps[i].height);
        paint(renderer, grow, steps[i - 1]);
      }
      renderer.autoClear = auto;
    });
  }
  finish.uniforms.picture.value = picture.texture;
  finish.uniforms.volume.value = cloud.texture;
  finish.uniforms.spill.value = steps[0].texture;
  timer.run('camera', () => {
    paint(renderer, finish, developed);
    from.value = developed.texture;
    pixel.value.set(1 / size.x, 1 / size.y);
    paint(renderer, smoothEdges, null);
  });
  timer.collect();
}

let speed = Number(ask.get('speed') ?? 0.15);
shared.time.value = Number(ask.get('t') ?? 3);
let last = performance.now();
let running = true;
function loop(now: number): void {
  if (running) {
    shared.time.value += (Math.min(100, now - last) / 1000) * speed;
    draw();
  }
  last = now;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

document.body.classList.toggle('bare', ask.has('bare'));
const bar = document.querySelector('#bar')!;
const button = (label: string, press: (b: HTMLButtonElement) => void) => {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = () => press(b);
  bar.append(b);
  return b;
};
for (const name of Object.keys(VIEWS)) button(name, () => (view = VIEWS[name]));
for (const rate of [0, 0.15, 1]) button(rate ? `${rate}x` : 'freeze', () => (speed = rate));
function setPart(part: Part, on: boolean): void {
  if (on) off.delete(part);
  else off.add(part);
  for (const material of [water.material, finish]) {
    if (on) material.defines[part] = '';
    else delete material.defines[part];
    material.needsUpdate = true;
  }
}
for (const part of PARTS) {
  const b = button(part.toLowerCase().replace('_', ' '), () => {
    setPart(part, off.has(part));
    b.setAttribute('aria-pressed', String(!off.has(part)));
  });
  b.setAttribute('aria-pressed', String(!off.has(part)));
}
setInterval(() => {
  const costs = timer.middles();
  const lines = Object.entries(costs).map(([name, ms]) => `${name} ${ms.toFixed(2)} ms`);
  document.querySelector('#cost')!.textContent = [...lines, `all ${Object.values(costs).reduce((a, b) => a + b, 0).toFixed(2)} ms`].join('\n');
}, 500);

/** For the scripts that take pictures and measure. */
Object.assign(window, {
  lab: { renderer, shared, timer, draw, setPart, PARTS, VIEWS, bakeTook: lit.took, turns: lit.turns, look: (name: string) => (view = VIEWS[name]), run: (on: boolean) => (running = on), at: (t: number) => (shared.time.value = t), rate: (v: number) => (speed = v) },
});
