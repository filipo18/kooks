import { PerspectiveCamera, Vector3, type ShaderMaterial } from 'three';
import { expect, test } from 'vitest';
import { emptyPose, readPose, type Pose } from '../src/render/pose.ts';
import { SurfCamera } from '../src/render/surfCamera.ts';
import { SurfSheet } from '../src/render/surfSheet.ts';
import { SurfWaveSurface } from '../src/render/surfWave.ts';
import { neutralControls, type Controls } from '../src/sim/controls.ts';
import { HillWave, makeWave } from '../src/sim/surf/wave.ts';
import { emptySample } from '../src/sim/water.ts';
import { World } from '../src/sim/world.ts';

/** Seeds of a right and a left. */
const [RIGHT, LEFT] = [1, -1].map((side) => Array.from({ length: 50 }, (_, seed) => seed).find((seed) => makeWave(seed).side === side)!);

test('the pattern on the water stays with the water, up the face and over the back', () => {
  for (const wave of [new HillWave(), makeWave(RIGHT), makeWave(LEFT)]) {
    wave.begin(0);
    const sheet = new SurfSheet(wave, 0);
    const sample = emptySample();
    const start = wave.breakZ(0) + wave.side * 14;
    const rest = (x: number, y: number, z: number, t: number) => {
      const at = sheet.nearest(x - wave.crestX(t), y, z, t);
      const row = sheet.row(z, t);
      return [x - sheet.driftAt(row, at.column, 0), z - sheet.driftAt(row, at.column, 1), at.height, at.ahead] as const;
    };
    // Follow one bit of water from the flat until the wave has gone by.
    let [x, y, z] = [9, 0, start];
    const from = rest(x, y, z, 0);
    let highest = 0;
    let furthest = 0;
    for (let t = 0; t < 1.5; t += 0.005) {
      wave.sample(x, y, z, t, sample);
      x += sample.velocity[0] * 0.005;
      y += sample.velocity[1] * 0.005;
      z += sample.velocity[2] * 0.005;
      const now = rest(x, y, z, t + 0.005);
      [y, x] = [now[2], wave.crestX(t + 0.005) + now[3]];
      highest = Math.max(highest, y);
      furthest = Math.max(furthest, Math.hypot(now[0] - from[0], now[1] - from[1]));
    }
    expect(highest).toBeGreaterThan(0.5 * wave.height);
    // It has travelled 10 m or more across the wave by then.
    expect(furthest).toBeLessThan(1);
  }
});

/** A ride filmed at 60 frames a second. */
function film(seed: number, seconds: number, keys: (t: number) => Partial<Controls>, aspect: number, seen: (camera: PerspectiveCamera, pose: Pose, world: World, t: number) => void): void {
  const world = new World({ switches: { surf: true }, seed });
  const pose = emptyPose();
  readPose(world, pose);
  const sheet = new SurfSheet(world.wave!, 0);
  const camera = new PerspectiveCamera(60, aspect, 0.1, 900);
  const film = new SurfCamera();
  film.update(camera, pose, sheet, 0, 0, true);
  for (let i = 1; i < seconds * 60; i++) {
    for (let k = 0; k < 2; k++) world.step({ ...neutralControls(), ...keys(i / 60) });
    // A new ride is a cut, as in the game.
    const cut = pose.restarts !== world.restarts;
    readPose(world, pose);
    film.update(camera, pose, sheet, 1 / 60, 0, cut);
    camera.updateMatrixWorld();
    seen(camera, pose, world, i / 60);
  }
}

const busy = (t: number) => ({ edge: Math.sign(Math.sin(t * 2.3)), trim: Math.sign(Math.sin(t * 1.1)), crouch: Math.sin(t * 3.1) > 0.4 });

test.each([['right', RIGHT, {}], ['left', LEFT, {}], ['right, every key', RIGHT, null], ['left, every key', LEFT, null], ['held up the face', RIGHT, { edge: 1 }], ['held down the face', LEFT, { edge: 1 }]] as const)(
  'the camera stays out of the water, level, and on the rider: %s', (_name, seed, keys) => {
    const sample = emptySample();
    let driest = Infinity;
    let furthest = 0;
    film(seed, 16, keys ? () => keys : busy, 16 / 9, (camera, pose, world, t) => {
      const { x, y, z } = camera.position;
      world.wave!.sample(x, y, z, world.time, sample);
      driest = Math.min(driest, -sample.depth);
      const rider = new Vector3(...pose.riderPos).project(camera);
      if (t > 0.5) furthest = Math.max(furthest, Math.abs(rider.x), Math.abs(rider.y));
      expect(new Vector3(1, 0, 0).applyQuaternion(camera.quaternion).y).toBeCloseTo(0, 6);
      expect(rider.z).toBeLessThan(1);
    });
    expect(driest).toBeGreaterThan(0.4);
    expect(furthest).toBeLessThan(0.9);
  });

test('tapping a key does not swing the view', () => {
  let [last, fastest] = [NaN, 0];
  film(RIGHT, 6, (t) => ({ edge: t % 0.8 < 0.12 ? (t % 1.6 < 0.8 ? 1 : -1) : 0 }), 16 / 9, (camera, _pose, _world, t) => {
    const ahead = camera.getWorldDirection(new Vector3());
    const way = Math.atan2(ahead.z, ahead.x);
    if (t > 1) fastest = Math.max(fastest, Math.abs(way - last) * 60);
    last = way;
  });
  expect((fastest * 180) / Math.PI).toBeLessThan(15);
});

test('a tall, narrow window still shows the rider and the top of the wave beside them', () => {
  film(RIGHT, 5, () => ({}), 0.5, (camera, pose, world) => {
    const rider = new Vector3(...pose.riderPos).project(camera);
    const crest = new Vector3(world.wave!.crestX(world.time), world.wave!.height, pose.riderPos[2] + 3 * world.wave!.side).project(camera);
    for (const at of [rider, crest]) expect(Math.max(Math.abs(at.x), Math.abs(at.y))).toBeLessThan(0.95);
  });
});

test('the next wave is drawn even when the light of neither has been worked out', () => {
  const surface = new SurfWaveSurface({ uniforms: {} } as never);
  for (const seed of [RIGHT, LEFT]) {
    const wave = makeWave(seed);
    wave.begin(0);
    surface.follow(wave, 0, 0, 0, 1 / 60);
    const { waveSize, unit, waveTable } = (surface.mesh.material as ShaderMaterial).uniforms;
    expect(unit.value).toBe(wave.height / 2);
    expect(waveSize.value.x).toBe(wave.table.rows);
    expect(waveTable.value).not.toBeNull();
  }
});
