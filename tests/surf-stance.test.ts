import { readFileSync } from 'node:fs';
import { Line3, MeshStandardMaterial, Quaternion, Vector3, type WebGLRenderer } from 'three';
import { expect, test, vi } from 'vitest';
import { footingAt } from '../src/render/boardMesh.ts';
import { attention, resting } from '../src/render/body/beach.ts';
import { readBody, theBody } from '../src/render/body/bodyFile.ts';
import { Wardrobe } from '../src/render/body/model.ts';
import { Skeleton } from '../src/render/body/skeleton.ts';
import { blendPose, emptyPose, readPose } from '../src/render/pose.ts';
import { SurferFigure } from '../src/render/surfRider.ts';
import { buildBoard, surfBoard } from '../src/sim/boardShape.ts';
import { neutralControls } from '../src/sim/controls.ts';
import { BOARD_IDS, geared, RIDER_IDS, type RiderId } from '../src/sim/surf/gear.ts';
import { taken } from '../src/sim/surf/catch.ts';
import { waveSeed } from '../src/sim/surf/breaks.ts';
import { makeWave } from '../src/sim/surf/wave.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import { World } from '../src/sim/world.ts';

vi.mock('../src/render/body/bodyFile.ts', { spy: true });
vi.mock('../src/render/body/skin.ts', () => ({ prepareSkin: () => [], suitMaterial: () => new MeshStandardMaterial() }));

function body(id: RiderId) {
  const data = readFileSync(new URL(`../src/render/body/${id}.bin`, import.meta.url));
  return readBody(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
}

async function surfer(id: RiderId) {
  const renderer = {} as WebGLRenderer;
  const settings = surfBoard(defaultTuning());
  const figure = new SurferFigure(renderer, buildBoard(settings), settings.boardLength);
  vi.mocked(theBody).mockResolvedValueOnce(body(id));
  await figure.wear(id);
  const { skeleton } = Wardrobe.for(renderer).model!;
  return { figure, skeleton };
}

const tow = new Vector3();
const dt = 1 / 60;

test.each([30, 60, 144])('Space folds and releases smoothly at %i pictures per second', async (fps) => {
  const { figure, skeleton } = await surfer('maya');
  const world = new World({ switches: { surf: true }, seed: waveSeed('jetty', 0) });
  const steps = [emptyPose()];
  readPose(world, steps[0]);
  for (let i = 0; i < 360; i++) {
    world.step({ ...neutralControls(), crouch: i >= 120 && i < 240 });
    const step = emptyPose();
    readPose(world, step);
    steps.push(step);
  }

  const pose = emptyPose();
  const heights: number[] = [], folds: number[] = [];
  const upAxis = new Vector3(0, 1, 0);
  let fastest = 0;
  for (let frame = 0; frame < 3 * fps; frame++) {
    const tick = frame * 120 / fps;
    const i = Math.floor(tick);
    blendPose(steps[i], steps[i + 1], tick - i, pose);
    figure.update(pose, 0, tow, 1 / fps);
    // Measure the rise against gravity. The deck normal swings through 46° on release.
    const height = skeleton.at('pelvis', 'pelvis').y - pose.boardPos[1];
    if (frame > fps) fastest = Math.max(fastest, Math.abs(height - heights[frame - 1]) * fps);
    heights.push(height);
    const spine = skeleton.at('chest', 'neck1').sub(skeleton.at('pelvis', 'pelvis'));
    folds.push(spine.angleTo(upAxis));
  }
  const start = heights[fps];
  const minimum = Math.min(...heights.slice(fps, 2 * fps));
  const drop = start - minimum;
  const down = heights.slice(fps).findIndex(y => y < start - 0.9 * drop) / fps;
  const up = heights.slice(2 * fps).findIndex(y => y > start - 0.1 * drop) / fps;
  const lowest = heights.indexOf(minimum, fps);
  const deepest = folds.indexOf(Math.max(...folds.slice(fps, 2 * fps)), fps);
  const overlap = (deepest - lowest) / fps;
  expect(overlap).toBeGreaterThan(0.12);
  expect(overlap).toBeLessThan(0.28);
  expect(folds[deepest] - folds[lowest]).toBeGreaterThan(0.08);
  expect(drop).toBeGreaterThan(0.19);
  expect(down).toBeGreaterThan(0.32);
  expect(down).toBeLessThan(0.57);
  expect(up).toBeGreaterThan(0.19);
  expect(up).toBeLessThan(0.46);
  expect(fastest).toBeLessThan(1.9);
});

test.each([30, 60, 144])('the board rolls under the rider as Space is released at %i fps', async (fps) => {
  const { figure, skeleton } = await surfer('maya');
  const tuning = geared(defaultTuning(), 'maya', 'shortboard');
  figure.setBoard(buildBoard(surfBoard(tuning)), tuning.boardLength);
  const world = new World({ switches: { surf: true }, tuning, wave: makeWave(waveSeed('jetty', 0)) });
  const steps = [emptyPose()];
  readPose(world, steps[0]);
  for (let tick = 0; tick < 564; tick++) {
    const pump = tick >= 120 && tick < 180 || tick >= 252 && tick < 312;
    world.step({ ...neutralControls(), trim: +pump, crouch: tick >= 384 && tick < 504 });
    const step = emptyPose();
    readPose(world, step);
    steps.push(step);
  }

  const pose = emptyPose();
  let hips = 0, head = 0, bank = 0;
  const release = Math.floor(4.2 * fps);
  for (let frame = 0; frame <= release + 0.4 * fps; frame++) {
    const tick = frame * 120 / fps;
    const i = Math.floor(tick);
    blendPose(steps[i], steps[i + 1], tick - i, pose);
    figure.update(pose, 0, tow, 1 / fps);
    if (frame < release) continue;
    const seat = skeleton.at('pelvis', 'pelvis').y;
    const chin = skeleton.at('head', 'head').y;
    if (frame === release) {
      hips = seat;
      head = chin;
    }
    bank = Math.max(bank, new Vector3(0, 0, 1).applyQuaternion(new Quaternion(...pose.boardRot)).y);
    expect(seat).toBeGreaterThan(hips - 0.03);
    expect(chin).toBeGreaterThan(head - 0.03);
    const elapsed = (frame - release) / fps;
    if (elapsed < 0.18) expect(chin - head).toBeLessThan(0.14);
    if (elapsed > 0.35) expect(chin - head).toBeGreaterThan(0.16);
  }
  expect(bank).toBeGreaterThan(0.5);
});

test.each(RIDER_IDS)('%s keeps both knees soft at pump peaks and on the way out of turns', async (id) => {
  const { figure, skeleton } = await surfer(id);
  const tuning = geared(defaultTuning(), id, 'shortboard');
  figure.setBoard(buildBoard(surfBoard(tuning)), tuning.boardLength);
  const pose = emptyPose();
  for (const turning of [false, true]) {
    const world = new World({ switches: { surf: true }, tuning, wave: makeWave(waveSeed('jetty', 0)) });
    for (let frame = 0; frame < (turning ? 360 : 194); frame++) {
      const t = frame / 60;
      const crouch = turning && t >= 3.6 && t < 4.4;
      const edge = t >= 0.8 && t < 1.6 || crouch ? 1 : t >= 2.2 && t < 3.2 || t >= 4.8 && t < 5.6 ? -1 : 0;
      const trim = t >= 1 && t < 1.5 || t >= 2.1 && t < 2.6 ? 1 : 0;
      const keys = { ...neutralControls(), edge: turning ? edge : 0, trim: turning ? 0 : trim, crouch };
      world.step(keys);
      world.step(keys);
      readPose(world, pose);
      figure.update(pose, 0, tow, dt);
      const exit = turning ? t >= 3.3 && t < 3.6 || t >= 5.7 : t >= 1.8 && t < 2.1 || t >= 2.9;
      if (!exit) continue;
      expect(world.mode).toBe('riding');
      for (const side of ['L', 'R']) {
        const knee = skeleton.at('shin1' + side, 'knee' + side);
        const thigh = skeleton.at('thigh1' + side, 'hip' + side).sub(knee);
        const shin = knee.sub(skeleton.at('foot' + side, 'foot' + side));
        expect(thigh.angleTo(shin)).toBeGreaterThan(40 * Math.PI / 180);
      }
      const forward = new Vector3(1, 0, 0).applyQuaternion(new Quaternion(...pose.boardRot)).setY(0).normalize();
      const spine = skeleton.at('chest', 'neck1').sub(skeleton.at('pelvis', 'pelvis'));
      expect(Math.atan2(spine.dot(forward), spine.y)).toBeGreaterThan(15 * Math.PI / 180);
    }
  }
});

test.each(RIDER_IDS)('%s drops the back knee inward and folds the chest over the front thigh', async (id) => {
  const { figure, skeleton } = await surfer(id);
  const pose = { ...emptyPose(), roped: false, speed: 8 };
  pose.riderPos = [-0.2, 0.82, 0];
  const measure = () => {
    const knee = skeleton.at('shin1R', 'kneeR');
    const front = skeleton.at('shin1L', 'kneeL');
    const chest = skeleton.at('chest', 'neck1');
    return { knee, gap: knee.distanceTo(front), above: chest.y - front.y, forward: chest.x - skeleton.at('pelvis', 'pelvis').x };
  };
  figure.update(pose, 0, tow, dt);
  const high = measure();
  pose.bend = 1;
  for (let frame = 1; frame <= 36; frame++) {
    pose.time = frame * dt;
    figure.update(pose, 0, tow, dt);
  }
  const low = measure();
  expect(low.knee.x - high.knee.x).toBeGreaterThan(0.09);
  expect(high.gap - low.gap).toBeGreaterThan(0.07);
  expect(high.above - low.above).toBeGreaterThan(0.28);
  expect(low.forward - high.forward).toBeGreaterThan(0.15);
  expect(low.knee.y).toBeGreaterThan(skeleton.at('footR', 'footR').y);
  for (const side of ['L', 'R']) {
    const knee = skeleton.at('shin1' + side, 'knee' + side);
    expect(knee.z - skeleton.at('foot' + side, 'foot' + side).z).toBeGreaterThan(0.07);
  }
});

test.each(['jetty', 'shelf'] as const)('hips and head lean into the loaded rail at the %s', async (place) => {
  const { figure, skeleton } = await surfer('maya');
  const world = new World({ switches: { surf: true }, seed: waveSeed(place, 0) });
  const sign = world.wave!.side;
  const pose = emptyPose();
  for (let frame = 0; frame < 120; frame++) {
    const t = frame * dt;
    const edge = t < 0.5 ? 0 : t < 1.1 ? -sign : t < 1.4 ? 0 : sign;
    const keys = { ...neutralControls(), edge };
    world.step(keys);
    world.step(keys);
    readPose(world, pose);
    figure.update(pose, 0, tow, dt);
    if (t < 1.8) continue;
    const inside = new Vector3(1, 0, 0).applyQuaternion(new Quaternion(...pose.boardRot))
      .cross(new Vector3(0, 1, 0)).normalize().multiplyScalar(sign);
    const feet = skeleton.at('footL', 'footL').lerp(skeleton.at('footR', 'footR'), 0.5);
    const hips = skeleton.at('pelvis', 'pelvis');
    expect(hips.clone().sub(feet).dot(inside)).toBeGreaterThan(0.17);
    expect(skeleton.at('head', 'head').sub(hips).dot(inside)).toBeGreaterThan(0.21);
  }
});

test.each(RIDER_IDS)('%s keeps adjusting through every half second of trim, crouch and drive', async (id) => {
  const { figure, skeleton } = await surfer(id);
  const pose = { ...emptyPose(), roped: false, speed: 8 };
  pose.riderPos = [-0.2, 0.82, 0];
  // Hold the deck still so board motion cannot count as a correction.
  const path: Vector3[][] = [];
  for (let frame = 0; frame < 540; frame++) {
    pose.time = frame * dt;
    pose.bend = frame >= 180 && frame < 360 ? 1 : 0;
    pose.edge = frame >= 360 ? 1 : 0;
    figure.update(pose, 0, tow, dt);
    const joints = ['pelvis', 'handL', 'handR'].map(name => skeleton.at(name, name));
    path.push(joints);
    if (path.length <= 30) continue;
    const start = path.shift()!;
    expect(path.some(sample => sample.some((p, i) => p.distanceTo(start[i]) > 0.015))).toBe(true);
  }
});

test.each(RIDER_IDS)('%s looks into the turn within three frames, before the hips follow', async (id) => {
  const { figure, skeleton } = await surfer(id);
  const pose = emptyPose();
  pose.roped = false;
  pose.riderPos = [-0.2, 0.81, 0];
  const turns = () => ['head', 'chest', 'pelvis'].map((name) => skeleton.turn(name));
  for (const sign of [-1, 1]) {
    pose.restarts++;
    pose.edge = 0;
    figure.update(pose, 0, tow, dt);
    const before = turns();
    for (let frame = 1; frame <= 3; frame++) {
      pose.edge = sign * frame * dt * defaultTuning().surfKeys;
      figure.update(pose, 0, tow, dt);
    }
    const [head, chest, hips] = turns().map((q, i) => q.angleTo(before[i]));
    expect(head).toBeGreaterThan(0.15);
    expect(chest).toBeGreaterThan(0.045);
    expect(head).toBeGreaterThan(chest);
    expect(chest).toBeGreaterThan(hips);
  }
});

test.each(RIDER_IDS)('%s keeps feet planted, joints bent and hands clear on each board', async (id) => {
  const { figure, skeleton } = await surfer(id);
  const pose = emptyPose();
  let restart = 0;
  for (const board of BOARD_IDS) {
    const tuning = geared(defaultTuning(), id, board);
    const shape = buildBoard(surfBoard(tuning));
    figure.setBoard(shape, tuning.boardLength);
    const world = new World({ switches: { surf: true }, seed: 0, tuning });
    const previous = new Map<string, Vector3>();
    const worst: Record<string, number> = {};
    const limit = (name: string, value: number) => {
      worst[name] = Math.max(worst[name] ?? -Infinity, value);
    };
    restart++;
    for (let frame = 0; frame < 270; frame++) {
      const t = frame * dt;
      const keys = { ...neutralControls(), edge: t < 1.5 ? 0 : t < 2.15 ? 1 : t < 2.45 ? -1 : t < 2.65 ? 1 : 0, crouch: t >= 1.5 && t < 2.35 };
      world.step(keys);
      world.step(keys);
      if (world.mode !== 'riding') break;
      readPose(world, pose);
      pose.restarts = restart;
      figure.update(pose, 0, tow, dt);
      const origin = new Vector3(...pose.boardPos);
      const inverse = new Quaternion(...pose.boardRot).invert();
      const local = (v: Vector3) => v.clone().sub(origin).applyQuaternion(inverse);
      const trunk = new Line3(skeleton.at('pelvis', 'pelvis'), skeleton.at('chest', 'neck1'));
      const distance = (v: Vector3, line: Line3) => line.closestPointToPoint(v, true, new Vector3()).distanceTo(v);
      const movement = (key: string, v: Vector3) => {
        const rel = v.clone().sub(new Vector3(...pose.riderPos));
        const last = previous.get(key);
        if (last) limit(key, rel.distanceTo(last));
        previous.set(key, rel);
      };
      movement('head', skeleton.at('head', 'crown'));
      limit('neck', skeleton.turn('head').angleTo(skeleton.turn('chest')));
      for (const s of ['L', 'R']) {
        const joint = (bone: string, name = bone) => skeleton.at(bone + s, name + s);
        const hip = joint('thigh1', 'hip'), knee = joint('shin1', 'knee'), ankle = joint('foot');
        const shoulder = joint('upper1', 'shoulder'), elbow = joint('fore1', 'elbow'), wrist = joint('hand');
        const flex = (a: Vector3, b: Vector3, c: Vector3) => a.clone().sub(b).angleTo(b.clone().sub(c));
        limit('knee', flex(hip, knee, ankle));
        limit('elbow', flex(shoulder, elbow, wrist));
        limit('straight', -flex(shoulder, elbow, wrist));
        const ball = local(joint('foot', 'toes'));
        limit('sole', Math.abs(ball.y - skeleton.joints.toesL.y - footingAt(shape, tuning.boardLength, ball.x, ball.z)));
        movement('knee' + s, knee);
        movement('wrist' + s, wrist);
        movement('elbow' + s, elbow);
        const thigh = new Line3(hip, knee);
        const other = s === 'L' ? 'R' : 'L';
        const across = new Line3(skeleton.at('thigh1' + other, 'hip' + other), skeleton.at('shin1' + other, 'knee' + other));
        limit('below', local(ankle).y - local(knee).y);
        for (const hand of [wrist, joint('finger31'), joint('finger33', 'finger34'), joint('finger13', 'finger14')]) {
          limit('trunk', -distance(hand, trunk));
          limit('thigh', -Math.min(distance(hand, thigh), distance(hand, across)));
          const p = local(hand);
          if (Math.abs(p.z) < tuning.boardWidth / 2 && Math.abs(p.x) < tuning.boardLength / 2) {
            limit('deck', footingAt(shape, tuning.boardLength, p.x, p.z) - p.y);
          }
        }
      }
    }
    expect(world.time).toBeGreaterThan(2);
    // Limits are radians, clearances are metres, motion is relative to the rider at 60 Hz.
    expect(worst.sole, board).toBeLessThan(0.001);
    expect(worst.neck, board).toBeLessThan(1.35);
    expect(worst.knee, board).toBeLessThan(2.56);
    expect(worst.below, board).toBeLessThan(0);
    expect(worst.elbow, board).toBeLessThan(2.45);
    expect(-worst.straight, board).toBeGreaterThan(0.3);
    expect(-worst.thigh, board).toBeGreaterThan(0.12);
    expect(-worst.trunk, board).toBeGreaterThan(0.18);
    if ('deck' in worst) expect(-worst.deck, board).toBeGreaterThan(0.025);
    expect(worst.head, board).toBeLessThan(0.14);
    for (const side of ['L', 'R']) {
      expect(worst['knee' + side], board).toBeLessThan(0.13);
      expect(worst['elbow' + side], board).toBeLessThan(0.15);
      expect(worst['wrist' + side], board).toBeLessThan(0.17);
    }
  }
});

test.each(RIDER_IDS)('%s pushes out of peak compression on either rail and returns to flat-footed trim', async (id) => {
  const { figure, skeleton } = await surfer(id);
  const pose = emptyPose();
  for (const place of ['jetty', 'shelf'] as const) {
    const world = new World({ switches: { surf: true }, seed: waveSeed(place, 0) });
    const up = world.wave!.side;
    const planted: Vector3[] = [];
    let slip = 0, nearest = Infinity, bend = Infinity, heel = 0;
    let shin = Infinity, forward = Infinity;
    const heights: number[] = [], loads: number[] = [], trim: number[] = [];
    for (let frame = 0; frame < 360; frame++) {
      const t = frame * dt;
      const edge = t < 0.5 ? 0 : t < 1.1 ? -up : t < 1.4 ? 0 : t < 2.6 ? up : t < 2.8 ? 0 : t < 3.8 ? -up : 0;
      const keys = { ...neutralControls(), edge };
      world.step(keys);
      world.step(keys);
      readPose(world, pose);
      figure.update(pose, 0, tow, dt);
      const inverse = new Quaternion(...pose.boardRot).invert();
      const local = (v: Vector3) => v.sub(new Vector3(...pose.boardPos)).applyQuaternion(inverse);
      if (pose.time >= 1.5 && pose.time <= 2.5) {
        heights.push(local(skeleton.at('pelvis', 'pelvis')).y);
        loads.push(pose.load);
      }
      if (t >= 5.3) {
        trim.push(local(skeleton.at('pelvis', 'pelvis')).y);
        expect(new Vector3(1, 0, 0).applyQuaternion(skeleton.turn('head')).y).toBeGreaterThan(0);
      }
      for (const [i, side] of ['L', 'R'].entries()) {
        const joint = (bone: string, name: string) => local(skeleton.at(bone + side, name + side));
        const ball = joint('foot', 'toes');
        planted[i] ??= ball;
        slip = Math.max(slip, ball.distanceTo(planted[i]));
        const knee = joint('shin1', 'knee'), ankle = joint('foot', 'foot');
        nearest = Math.min(nearest, knee.y - ankle.y);
        if (side === 'R' && pose.time >= 1.65 && pose.time <= 2.5) {
          shin = Math.min(shin, (knee.y - ankle.y) / skeleton.shin);
          forward = Math.min(forward, knee.x - ankle.x);
        }
        if (t >= 1.9 && t <= 2.4) {
          const hip = joint('thigh1', 'hip');
          bend = Math.min(bend, hip.sub(knee).angleTo(knee.sub(ankle)));
        }
        if (t > 5.3) heel = Math.max(heel, ankle.y - ball.y - skeleton.ankle + skeleton.joints.toesL.y);
      }
    }
    expect(world.mode).toBe('riding');
    // Look for a push by 2.2 s, still holding the same rail through 2.5 s.
    const low = Math.min(...heights);
    const peak = loads.indexOf(Math.max(...loads));
    expect(Math.abs(heights.indexOf(low) - peak), place).toBeLessThan(7);
    expect(heights[0] - low, place).toBeGreaterThan(0.025);
    expect(heights.at(-19)! - low, place).toBeGreaterThan(0.045);
    expect(heights.at(-1)! - low, place).toBeGreaterThan(0.11);
    expect(slip, place).toBeLessThan(0.001);
    expect(nearest, place).toBeGreaterThan(0);
    // The low point is a drop knee. Keep it off the deck without forcing the shin upright.
    expect(shin, place).toBeGreaterThan(Math.sin(10 * Math.PI / 180));
    expect(shin, place).toBeLessThan(Math.sin(32 * Math.PI / 180));
    expect(forward, place).toBeGreaterThan(0.05);
    expect(bend, place).toBeGreaterThan(1.45);
    expect(heel, place).toBeLessThan(0.01);
    expect(Math.max(...trim) - Math.min(...trim), place).toBeGreaterThan(0.035);
  }
});

test.each(RIDER_IDS)('%s sweeps the hands below the face coming out of a turn', async (id) => {
  const { figure, skeleton } = await surfer(id);
  const pose = emptyPose();
  for (const cutback of [true, false]) {
    const world = new World({ switches: { surf: true }, seed: cutback ? waveSeed('point', 0) : 0 });
    let gap = Infinity;
    for (let frame = 0; frame < 159; frame++) {
      const t = frame * dt;
      const reversal = cutback ? 2.45 : 2.15;
      const edge = t < 1.5 ? 0 : t < reversal ? 1 : cutback ? 0 : -1;
      const keys = { ...neutralControls(), edge, trim: cutback ? -edge : 0 };
      world.step(keys);
      world.step(keys);
      readPose(world, pose);
      figure.update(pose, 0, tow, dt);
      if (pose.time < 2.4) continue;
      const head = skeleton.at('head', 'head').y;
      for (const s of ['L', 'R']) {
        const wrist = skeleton.at('hand' + s, 'hand' + s);
        const tip = skeleton.at('finger33' + s, 'finger34' + s);
        gap = Math.min(gap, head - Math.max(wrist.y, tip.y));
      }
    }
    expect(gap).toBeGreaterThan(0.08);
  }
});

test.each(RIDER_IDS)('%s folds the front knee on take-off and sweeps the elbow through a cutback', async (id) => {
  const { figure, skeleton } = await surfer(id);
  const pose = emptyPose();
  for (const paddle of [true, false]) {
    const world = new World({ switches: { surf: true, paddle }, seed: paddle ? 0 : waveSeed('point', 0) });
    let stand = false, bend = 0, movement = 0;
    let last: Vector3 | undefined;
    for (let tick = 0; tick < (paddle ? 630 : 390); tick++) {
      const t = tick / 120;
      if (paddle) stand ||= taken(world.wave!, world.time, world.boardPos, world.boardVel);
      const edge = !paddle && t >= 1.5 && t < 2.45 ? 1 : 0;
      world.step({ ...neutralControls(), edge, trim: paddle ? 1 : -edge, crouch: stand });
      if (tick % 2 === 0) continue;
      readPose(world, pose);
      figure.update(pose, 0, tow, dt);
      const knee = skeleton.at('shin1L', 'kneeL');
      const thigh = skeleton.at('thigh1L', 'hipL').sub(knee);
      bend = Math.max(bend, thigh.angleTo(knee.sub(skeleton.at('footL', 'footL'))));
      const elbow = skeleton.at('fore1L', 'elbowL').sub(new Vector3(...pose.riderPos));
      if (last) movement = Math.max(movement, elbow.distanceTo(last));
      last = elbow;
    }
    expect(world.mode).toBe('riding');
    expect(bend).toBeLessThan(2.56);
    expect(movement).toBeLessThan(0.15);
  }
});

test.each(RIDER_IDS)('%s changes weight on the sand with both soles still', (id) => {
  const skeleton = new Skeleton(body(id).joints);
  const start = resting(skeleton, id, 0);
  let min = Infinity, max = -Infinity, blinks = 0, closed = false;
  let slip = 0, clearance = Infinity, boardSide = Infinity, slope = Infinity;
  for (let frame = 0; frame < 72 * 20; frame++) {
    const gaze = attention(id, frame / 20);
    const pose = resting(skeleton, id, frame / 20, gaze);
    skeleton.solve(pose);
    min = Math.min(min, pose.hips.z);
    max = Math.max(max, pose.hips.z);
    if (!closed && gaze.blink > 0.8) blinks++;
    closed = gaze.blink > 0.8;
    for (const [i, side] of ['L', 'R'].entries()) {
      const collarbone = skeleton.at('clavicle' + side, 'clavicle' + side);
      const shoulder = skeleton.at('upper1' + side, 'shoulder' + side);
      slope = Math.min(slope, collarbone.y - shoulder.y);
      slip = Math.max(slip, skeleton.at('foot' + side, 'foot' + side).distanceTo(start.feet[i]));
      const thigh = new Line3(skeleton.at('thigh1' + side, 'hip' + side), skeleton.at('shin1' + side, 'knee' + side));
      for (const bone of ['hand', 'finger13', 'finger33', 'finger53']) {
        const point = skeleton.at(bone + side, bone + side);
        clearance = Math.min(clearance, thigh.closestPointToPoint(point, true, new Vector3()).distanceTo(point));
        boardSide = Math.min(boardSide, point.z);
      }
    }
  }
  expect(slope).toBeGreaterThan(0.015);
  expect(slip).toBeLessThan(0.001);
  expect(clearance).toBeGreaterThan(0.095);
  expect(boardSide).toBeGreaterThan(-0.4);
  expect(max - min).toBeGreaterThan(0.095);
  expect(blinks).toBeGreaterThan(10);
});

test.each([0.45, 0.95])('the rider unfolds before landing from a %ss air', async (duration) => {
  const { figure, skeleton } = await surfer('maya');
  const pose = emptyPose();
  pose.roped = false;
  // Hold the simulated stance fixed so only the flight can change the pose.
  const heights = [];
  for (let frame = -5; frame <= Math.round(60 * duration); frame++) {
    const t = Math.max(0, frame * dt);
    pose.clearance = 4.9 * t * (duration - t);
    pose.boardVel[1] = 4.9 * (duration - 2 * t);
    pose.boardPos[1] = pose.clearance;
    pose.riderPos = [-0.2, 0.82 + pose.clearance, 0];
    figure.update(pose, 0, tow, dt);
    if (frame >= 0) heights.push({
      hips: skeleton.at('pelvis', 'pelvis').y - pose.clearance,
      along: skeleton.at('pelvis', 'pelvis').x,
      wrist: skeleton.at('handR', 'handR').y - pose.clearance,
    });
  }
  const apex = heights[Math.floor(heights.length / 2)];
  const end = heights.at(-1)!;
  expect(apex.along).toBeGreaterThan(heights[0].along + 0.04);
  expect(heights[0].hips - apex.hips).toBeGreaterThan(0.035);
  expect(end.hips - apex.hips).toBeGreaterThan(0.025);
  expect(apex.wrist - end.wrist).toBeGreaterThan(0.08);
});

test.each([['teo', 'jetty', 'shortboard'], ['noa', 'shelf', 'fish'], ['maya', 'widow', 'needle'], ['sal', 'point', 'door']] as const)('%s keeps up with wild reversals at %s', async (id, place, board) => {
  const { figure, skeleton } = await surfer(id);
  const tuning = geared(defaultTuning(), id, board);
  figure.setBoard(buildBoard(surfBoard(tuning)), tuning.boardLength);
  for (const number of [0, 1, 2]) {
    const world = new World({ switches: { surf: true }, wave: makeWave(waveSeed(place, number)), tuning });
    const pose = emptyPose();
    const last = new Map<string, Vector3>();
    let hand = 0;
    let neck = 0;
    for (let i = 0; i < 960 && world.mode === 'riding'; i++) {
      world.step({ ...neutralControls(), trim: -1, edge: Math.floor(i / 60) % 2 ? -1 : 1, crouch: i % 100 < 45 });
      if (i % 2 || world.mode !== 'riding') continue;
      readPose(world, pose);
      pose.restarts = number + 1;
      figure.update(pose, 0, tow, dt);
      neck = Math.max(neck, skeleton.turn('head').angleTo(skeleton.turn('chest')));
      for (const wrist of ['handL', 'handR']) {
        const now = skeleton.at(wrist, wrist).sub(new Vector3(...pose.riderPos));
        const before = last.get(wrist);
        if (before) hand = Math.max(hand, now.distanceTo(before));
        last.set(wrist, now);
      }
    }
    expect(neck, `neck ${number}`).toBeLessThan(1.35);
    // Keys no rider would press. Going round the knee and the board may still hurry a hand a little.
    expect(hand, `hand ${number}`).toBeLessThan(0.2);
  }
});

test('the trailing arms clear the chest and knees through a tumbling fall', async () => {
  const { figure, skeleton } = await surfer('teo');
  const world = new World({ switches: { surf: true }, seed: 0 });
  const pose = emptyPose();
  const up = world.wave!.side;
  let frames = 0, nearestKnee = Infinity, nearestChest = Infinity;
  for (let tick = 0; tick < 540; tick++) {
    const t = tick / 120;
    const edge = t < 1.5 ? 0 : t < 2.15 ? up : t < 2.45 ? -up : t < 3.2 ? up : 0;
    world.step({ ...neutralControls(), edge, crouch: t >= 1.5 && t < 2.35 });
    if (tick % 2 === 0) continue;
    readPose(world, pose);
    figure.update(pose, 0, tow, dt);
    if (pose.mode !== 'crashed') continue;
    frames++;
    const chest = new Line3(skeleton.at('pelvis', 'pelvis'), skeleton.at('chest', 'neck1'));
    for (const side of ['L', 'R']) {
      const knee = skeleton.at('shin1' + side, 'knee' + side);
      for (const point of [skeleton.at('hand' + side, 'hand' + side), skeleton.at('finger33' + side, 'finger34' + side)]) {
        nearestKnee = Math.min(nearestKnee, point.distanceTo(knee));
        nearestChest = Math.min(nearestChest, chest.closestPointToPoint(point, true, new Vector3()).distanceTo(point));
      }
    }
  }
  expect(frames).toBeGreaterThan(20);
  expect(nearestKnee).toBeGreaterThan(0.13);
  expect(nearestChest).toBeGreaterThan(0.18);
});
