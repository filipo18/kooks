import { MeshBasicMaterial, ShaderLib } from 'three';
import { expect, test } from 'vitest';
import { FINE, SeaUniforms, shapeSea, WAVE_LINES } from '../src/render/water.ts';
import { applySetting, parseRecording, record, replay, startRecording } from '../src/sim/recording.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import { emptySample } from '../src/sim/water.ts';
import { waveHeight } from '../src/sim/waves.ts';
import { World } from '../src/sim/world.ts';
import { NO_ASSISTS, random, ride, roughRiding, state, world } from './helpers.ts';

const waves = { waves: true };
const seaOf = (w: World) => [w.sea.fade, ...w.sea.waves.anchor, ...Object.values(w.sea.waves).flatMap((list) => [...list])];

/** Height of the surface as the physics sees it: where the depth comes out as 0. */
function physicsHeight(w: World, x: number, z: number): number {
  const out = emptySample();
  let y = 0;
  for (let i = 0; i < 4; i++) {
    w.water.sample(x, y, z, w.time, out);
    y += out.depth / out.normal[1];
  }
  return y;
}

/** The graphics card's own lines, run here with numbers rounded the way the card holds them. */
const drawnWave = new Function('kx', 'kz', 'size', 'phase', 'x', 'z', `
  const { sin, cos, sqrt } = Math;
  let height = 0, slope = 0, slopeX = 0, slopeZ = 0, movedX = 0, movedZ = 0;
  ${WAVE_LINES.replaceAll('float ', 'const ')}
  return height;
`) as (...numbers: number[]) => number;

test('the picture and the physics put the surface at the same height', () => {
  const next = random(8);
  const w = world({ seed: 5, switches: waves, tuning: { swellHeight: 3, chop: 0.3 } });
  const uniforms = new SeaUniforms();
  const drawn = (x: number, z: number, centreX: number, centreZ: number) => uniforms.seaWaves.value.reduce(
    (sum, wave) => sum + Math.fround(drawnWave(...[wave.x, wave.y, wave.z, wave.w, x - centreX, z - centreZ].map(Math.fround))), 0);
  let worst = 0;
  let highest = 0;
  for (let i = 0; i < 40; i++) {
    ride(w, 1 + next());
    // The picture's zero is up to 100 m from the rider, and up to 2 km in this test. The board is a few metres from the camera.
    const originX = Math.round(w.boardPos[0] / 200) * 200 + (i % 2) * 2000;
    const [cameraX, cameraZ] = [w.boardPos[0] - 5, w.boardPos[2] + next()];
    uniforms.set(w.sea.waves, cameraX, cameraZ, originX);
    for (let k = 0; k < 25; k++) {
      const far = k < 15 ? 2 : 30;
      const [x, z] = [w.boardPos[0] + (next() - 0.5) * far, w.boardPos[2] + (next() - 0.5) * far];
      const real = physicsHeight(w, x, z);
      expect(waveHeight(w.sea.waves, x, z)).toBeCloseTo(real, 6);
      highest = Math.max(highest, Math.abs(real));
      worst = Math.max(worst, Math.abs(drawn(x, z, cameraX, cameraZ) - real));
      // Between two corners of the mesh the picture is a straight line.
      const middle = (drawn(x - FINE / 2, z, cameraX, cameraZ) + drawn(x + FINE / 2, z, cameraX, cameraZ)) / 2;
      worst = Math.max(worst, Math.abs(middle - real));
    }
  }
  expect(highest).toBeGreaterThan(1);
  expect(worst).toBeLessThan(0.01);
});

test('the lines that shape the sea still find their places in the shaders of three.js', () => {
  const sea = { vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader };
  expect(() => shapeSea(sea)).not.toThrow();
  expect(() => shapeSea({ vertexShader: '', fragmentShader: '' })).toThrow();
  const flat = new MeshBasicMaterial();
  new SeaUniforms().lay(flat);
  const { vertexShader, fragmentShader } = ShaderLib.basic;
  expect(() => flat.onBeforeCompile({ uniforms: {}, vertexShader, fragmentShader } as never, null as never)).not.toThrow();
});

test('water at the surface stays at the surface, so its speed is the speed of the water', () => {
  const w = world({ switches: waves, tuning: { swellHeight: 2.5 } });
  const out = emptySample();
  ride(w, 1);
  const p = [4, waveHeight(w.sea.waves, 4, -3), -3];
  let worst = 0;
  let fastest = 0;
  for (let i = 0; i < 480 * 8; i++) {
    if (i % 4 === 0) w.sea.follow(w.tuning, true, 1 / 120);
    w.sea.sample(p[0], p[1], p[2], 0, out);
    for (let k = 0; k < 3; k++) p[k] += out.velocity[k] / 480;
    fastest = Math.max(fastest, Math.hypot(...out.velocity));
    w.sea.advance(1 / 480, 0, 0);
    worst = Math.max(worst, Math.abs(p[1] - waveHeight(w.sea.waves, p[0], p[2])));
  }
  expect(worst).toBeLessThan(0.02);
  // The shape of a 45 m swell runs at 8.4 m/s. The water in it is far slower.
  expect(fastest).toBeGreaterThan(1);
  expect(fastest).toBeLessThan(3.5);
});

test.each([[5, 1], [8, 2], [11, 3]])('with no keys the rider stays up for a minute and never flies, at %i m/s', (towSpeed, seed) => {
  for (const assists of [{}, NO_ASSISTS]) {
    const w = world({ seed, switches: waves, assists, tuning: { towSpeed } });
    let air = 0;
    let longest = 0;
    let highest = 0;
    ride(w, 60, undefined, () => {
      air = w.telemetry.clearance > 0 ? air + 1 / 120 : 0;
      longest = Math.max(longest, air);
      highest = Math.max(highest, w.riderPos[1]);
    });
    expect(w.mode).toBe('riding');
    expect(w.restarts).toBe(0);
    expect(longest).toBeLessThan(0.15);
    expect(highest).toBeGreaterThan(1.2);
  }
});

test('linked turns on a 2 m swell hold', () => {
  const next = random(2);
  for (let i = 0; i < 8; i++) {
    const [start, each, side] = [3.5 + 3 * next(), 0.8 + 0.8 * next(), i % 2 ? 1 : -1];
    const w = world({ seed: i, switches: waves, tuning: { swellHeight: 2 } });
    ride(w, start + 7, (t) => ({ edge: t < start || t > start + 6 ? 0 : Math.floor((t - start) / each) % 2 ? side : -side }));
    expect(w.crashCause, `ride ${i}`).toBeNull();
    expect(w.restarts, `ride ${i}`).toBe(0);
  }
});

test('riding on a swell accounts for its energy', () => {
  const w = world({ seed: 2, switches: waves, tuning: { swellHeight: 2.5 } });
  ride(w, 20, (t) => ({ edge: [0, 1, -1, 0][Math.floor(t) % 4], crouch: Math.floor(t * 2) % 5 === 4 }));
  expect(w.mode).toBe('riding');
  expect(w.restarts).toBe(0);
  expect(Math.abs(w.energy.error)).toBeLessThan(0.02 * w.energy.rope);
});

test('a board and rider drifting on a swell do not gain energy without end', () => {
  const w = world({ seed: 3, passiveLegs: true, neverCrash: true, roped: false, switches: waves, tuning: { swellHeight: 2.5 } });
  ride(w, 20);
  const most = [0, 0];
  for (const half of [0, 1]) ride(w, 40, undefined, () => (most[half] = Math.max(most[half], Math.hypot(...w.riderVel))));
  // The water itself moves at up to about 2.5 m/s here.
  expect(Math.max(...most)).toBeLessThan(4);
  expect(most[1]).toBeLessThan(most[0] * 1.3);
});

test('waves switched on and off, and changed, in the middle of a ride replay exactly', () => {
  const assists = { steadyCarving: true, softLanding: true, kiteParking: true, stallRecovery: true };
  const recording = startRecording(defaultTuning(), assists, 11);
  const w = new World({ tuning: { ...recording.tuning }, assists, seed: 11 });
  const changes: Record<number, [Parameters<typeof applySetting>[1], number]> = {
    300: ['waves', 1], 900: ['swellHeight', 2.2], 1000: ['swellDirection', -60], 1100: ['swellLength', 70], 1500: ['waves', 0], 1700: ['waves', 1], 2600: ['chop', 0.3],
  };
  let step = 0;
  for (const controls of roughRiding(4, 3600)) {
    if (changes[step]) {
      recording.changes.push([step, ...changes[step]]);
      applySetting(w, ...changes[step]);
    }
    const keys = { ...controls, restart: step === 2000 };
    record(recording, keys);
    w.step(keys);
    step++;
  }
  const again = replay(parseRecording(JSON.stringify(recording)));
  expect(state(again)).toEqual(state(w));
  expect(seaOf(again)).toEqual(seaOf(w));
  expect(w.sea.fade).toBeGreaterThan(0);
});

test('the sea rises from flat, changes without a jolt, and lies down flat again', () => {
  const w = world({ seed: 2, switches: waves });
  expect(w.sea.fade).toBe(0);
  let before = 0;
  let jolt = 0;
  const watch = () => {
    jolt = Math.max(jolt, Math.abs(w.riderVel[1] - before) * 120);
    before = w.riderVel[1];
  };
  ride(w, 5, undefined, watch);
  applySetting(w, 'swellHeight', 2.5);
  applySetting(w, 'swellLength', 80);
  applySetting(w, 'swellDirection', -40);
  ride(w, 6, undefined, watch);
  applySetting(w, 'waves', 0);
  ride(w, 3.1, undefined, watch);
  expect(w.mode).toBe('riding');
  expect(jolt).toBeLessThan(9.81 / 2);
  const out = emptySample();
  w.water.sample(3, -0.4, 5, w.time, out);
  expect(out).toEqual({ depth: 0.4, normal: [0, 1, 0], velocity: [0, 0, 0] });
});
