import { readFileSync } from 'node:fs';
import { MeshStandardMaterial, Quaternion, Vector3, type WebGLRenderer } from 'three';
import { beforeAll, expect, test, vi } from 'vitest';
import { Face } from '../src/render/body/face.ts';
import { BONES } from '../src/render/body/bones.ts';
import { ride } from './helpers.ts';
import type { Skeleton } from '../src/render/body/skeleton.ts';
import { blendPose, emptyPose, readPose, type Pose } from '../src/render/pose.ts';
import { neutralControls } from '../src/sim/controls.ts';
import { buildBoard, surfBoard } from '../src/sim/boardShape.ts';
import { defaultTuning } from '../src/sim/tuning.ts';
import { deckAt, footingAt } from '../src/render/boardMesh.ts';
import { World } from '../src/sim/world.ts';

vi.mock('../src/render/body/bodyFile.ts', async (real) => {
  const module = await real<typeof import('../src/render/body/bodyFile.ts')>();
  const file = readFileSync(new URL('../src/render/body/maya.bin', import.meta.url));
  const body = module.readBody(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  return { ...module, theBody: () => Promise.resolve(body) };
});
vi.mock('../src/render/body/skin.ts', () => ({ prepareSkin: () => [], suitMaterial: () => new MeshStandardMaterial() }));

const { SurferFigure } = await import('../src/render/surfRider.ts');
const { RiderFigure } = await import('../src/render/rider.ts');
const { middleOf } = await import('../src/render/body/settle.ts');
const TOW = new Vector3(14, 1.9, 0);
const RAD = Math.PI / 180;
type Insides = { skeleton: Skeleton; now: Parameters<typeof middleOf>[0] };
const inside = (figure: object) => figure as unknown as Insides;
const tuning = surfBoard(defaultTuning());
const board = buildBoard(tuning);
let surfer: InstanceType<typeof SurferFigure>;
let rider: InstanceType<typeof RiderFigure>;

beforeAll(async () => {
  surfer = new SurferFigure({} as WebGLRenderer, board, tuning.boardLength);
  rider = new RiderFigure({} as WebGLRenderer);
  await Promise.all([surfer.wear('maya'), rider.wear('maya')]);
});

let restart = 100;

/** Someone leaning this far, rad, with the board banked with them and the legs this long, m. */
function leaning(lean: number, reach: number, back = 0, change: Partial<Pose> = {}): Pose {
  const bank = lean * 0.85;
  const foot = [-0.2, 0.05 + 0.02 * Math.cos(bank), 0.02 * Math.sin(bank)];
  const way = new Vector3(-back, Math.cos(lean), Math.sin(lean)).normalize().multiplyScalar(reach);
  return {
    ...emptyPose(), boardPos: [0, 0.05, 0], boardRot: [Math.sin(bank / 2), 0, 0, Math.cos(bank / 2)], boardVel: [8, 0, 0],
    riderPos: [foot[0] + way.x, foot[1] + way.y, foot[2] + way.z], roped: false, lean, bank, edge: Math.sign(lean), restarts: ++restart, ...change,
  };
}

const LIMBS: [string, string, string, string][] = [
  ['thigh2', 'hip', 'knee', 'kneeHalf'], ['shin1', 'knee', 'foot', 'foot'], ['upper2', 'shoulder', 'elbow', 'elbowHalf'], ['fore1', 'elbow', 'hand', 'hand'],
];

test('limbs meet at every joint, and nothing is lost, from 65 degrees one way to 65 the other', () => {
  for (const figure of [surfer, rider]) {
    for (let lean = -65; lean <= 65; lean += 13) {
      for (const reach of [0.38, 0.55, 0.75, 0.95, 1.06]) {
        for (const back of [-0.3, 0, 0.45]) {
          figure.update(leaning(lean * RAD, reach, back), 0, TOW, 1 / 60);
          const { skeleton } = inside(figure);
          for (const s of ['L', 'R']) {
            for (const [bone, , end, next] of LIMBS) {
              const gap = skeleton.at(bone + s, end + s).distanceTo(skeleton.at(next + s, end + s));
              expect(gap, `${bone}${s} at ${lean} degrees, legs ${reach} m, ${back} back`).toBeLessThan(0.012);
            }
          }
        }
      }
    }
  }
});

test('the feet stay on the deck and the weight is where the physics has it', () => {
  let [worst, lift] = [0, 0];
  for (let lean = -65; lean <= 65; lean += 13) {
    for (const reach of [0.5, 0.65, 0.8, 0.9]) {
      const pose = leaning(lean * RAD, reach);
      surfer.update(pose, 0, TOW, 1 / 60);
      const { skeleton, now } = inside(surfer);
      worst = Math.max(worst, middleOf(now, skeleton).distanceTo(new Vector3(...pose.riderPos)));
      for (const s of ['L', 'R']) {
        const ball = skeleton.at(`foot${s}`, `toes${s}`).sub(new Vector3(...pose.boardPos)).applyAxisAngle(new Vector3(1, 0, 0), -pose.bank);
        const pad = s === 'R' ? 0.005 : 0;
        lift = Math.max(lift, Math.abs(ball.y - deckAt(board, tuning.boardLength, ball.x, ball.z) - pad - skeleton.joints.toesL.y));
      }
    }
  }
  console.log(`weight at most ${(worst * 100).toFixed(1)} cm off, feet ${(lift * 1000).toFixed(1)} mm`);
  expect(worst).toBeLessThan(0.08);
  expect(lift).toBeLessThan(0.001);
});

test('with the weight on the tail the chest stays ahead of the hips', () => {
  surfer.update(leaning(0, 0.72, 0.42, { pressure: [-0.35, 0] }), 0, TOW, 1 / 60);
  const { skeleton } = inside(surfer);
  const hips = skeleton.at('pelvis', 'pelvis');
  const chest = skeleton.at('chest', 'neck1');
  expect(chest.x).toBeGreaterThan(hips.x + 0.05);
  // Standing on bent knees, not sitting on the board.
  expect(hips.y).toBeGreaterThan(0.45);
});

test('nothing jumps between one picture and the next, through a whole turn, a fall and getting up', () => {
  const places = () => ['L', 'R'].flatMap((s) => [inside(surfer).skeleton.at(`hand${s}`, `hand${s}`), inside(surfer).skeleton.at(`thigh2${s}`, `knee${s}`)]).concat(inside(surfer).skeleton.at('head', 'crown'));
  const run = (name: string, at: (t: number) => Pose, most: number) => {
    let before: Vector3[] | null = null;
    let worst = 0;
    for (let t = 0; t < 3; t += 1 / 60) {
      surfer.update({ ...at(t), restarts: name.length }, 0, TOW, 1 / 60);
      const now = places();
      if (before) now.forEach((p, i) => (worst = Math.max(worst, p.distanceTo(before![i]))));
      before = now;
    }
    expect(worst * 60, `${name}, m/s`).toBeLessThan(most);
  };
  run('turning', (t) => {
    const lean = 1.1 * Math.sin(t * 3);
    return leaning(lean, 0.72 + 0.2 * Math.cos(t * 6), 0.2 * Math.sin(t * 5), { edge: Math.sin(t * 3 + 0.5), turnRate: 2.5 * Math.sin(t * 3) });
  }, 9);
  run('getting up slowly', (t) => leaning(0, 0.35 + 0.18 * t, 0, { mode: 'paddling', rise: Math.min(1, t / 2) }), 5);
  run('falling off', (t) => leaning(0, 0.8, 0, t < 1 ? {} : { mode: 'crashed', bodyRot: [Math.sin(t - 1), 0, 0, Math.cos(t - 1)] }), 9);
});

test('the body is light enough', () => {
  let triangles = 0;
  surfer.group.traverse((part) => {
    const shape = (part as { geometry?: { index: { count: number } | null } }).geometry;
    triangles += (shape?.index?.count ?? 0) / 3;
  });
  expect(triangles).toBeGreaterThan(20_000);
  expect(triangles).toBeLessThan(50_000);
});

test('pumping changes the stance even before the hips catch up, with both feet planted', () => {
  const stance = (trim: number) => {
    const pose = leaning(0, 0.72, 0, { trim });
    surfer.update(pose, 0, TOW, 1 / 60);
    const { skeleton, now } = inside(surfer);
    expect(middleOf(now, skeleton).distanceTo(new Vector3(...pose.riderPos))).toBeLessThan(0.02);
    return {
      head: skeleton.at('head', 'head').x,
      hand: skeleton.at('handL', 'handL').y,
      heel: skeleton.at('footR', 'footR').y,
      feet: ['L', 'R'].map((side) => skeleton.at('foot' + side, 'toes' + side)),
    };
  };
  const back = stance(-1);
  const front = stance(1);
  expect(front.head - back.head).toBeGreaterThan(0.11);
  expect(back.hand - front.hand).toBeGreaterThan(0.2);
  expect(front.heel - back.heel).toBeGreaterThan(0.02);
  front.feet.forEach((foot, i) => expect(foot.distanceTo(back.feet[i])).toBeLessThan(0.001));
});

test('the drawn surfer follows a back-to-front weight transfer on a running wave', () => {
  const world = new World({ switches: { surf: true }, seed: 0 });
  const [a, b, pose] = [emptyPose(), emptyPose(), emptyPose()];
  const press = (trim: number) => {
    for (let frame = 0; frame < 24; frame++) {
      for (const p of [a, b]) {
        world.step({ ...neutralControls(), trim });
        readPose(world, p);
      }
      blendPose(a, b, 0.5, pose);
      surfer.update(pose, 0, TOW, 1 / 60);
    }
    const { skeleton } = inside(surfer);
    expect(pose.trim).toBeCloseTo(trim);
    return skeleton.at('head', 'head').sub(new Vector3(...pose.boardPos)).applyQuaternion(new Quaternion(...pose.boardRot).invert()).x;
  };
  const load = press(-1);
  const release = press(1);
  expect(release - load).toBeGreaterThan(0.2);
});

test('the hands rise on extension and settle on compression at the same hip height', () => {
  const stroke = (direction: number) => {
    const id = ++restart;
    for (let frame = 0; frame <= 10; frame++) {
      const height = 0.73 + direction * (frame - 10) * 0.014;
      surfer.update(leaning(0, height, 0, { restarts: id }), 0, TOW, 1 / 60);
    }
    const { skeleton } = inside(surfer);
    return skeleton.at('handL', 'handL').y - skeleton.at('chest', 'neck1').y;
  };
  expect(stroke(1) - stroke(-1)).toBeGreaterThan(0.04);
});

test('the ponytail swings under acceleration and resets at the next wave', () => {
  const { hair } = surfer as unknown as { hair: { mesh: import('three').SkinnedMesh } };
  const id = ++restart;
  const tip = () => {
    const end = hair.mesh.skeleton.bones.at(-1)!;
    const head = hair.mesh.skeleton.bones[0];
    return new Vector3(-0.2, 1.32, 0).applyMatrix4(end.matrixWorld).applyMatrix4(head.matrixWorld.clone().invert());
  };
  const pose = leaning(0, 0.72, 0, { restarts: id });
  surfer.update(pose, 0, TOW, 1 / 60);
  const rest = tip();
  for (let i = 0; i < 30; i++) {
    pose.riderPos[0] += 8 / 60;
    pose.boardPos[0] += 8 / 60;
    surfer.update(pose, 0, TOW, 1 / 60);
  }
  expect(tip().x).toBeLessThan(rest.x - 0.06);
  surfer.update({ ...pose, restarts: ++restart }, 0, TOW, 1 / 60);
  expect(tip().distanceTo(rest)).toBeLessThan(0.001);
});

test.each(['paddling', 'crashed', 'swimming'] as const)('a pop-up after %s starts without a previous push', (mode) => {
  const state = surfer as unknown as { extension: number; moves: { stroke: number } };
  let id = ++restart;
  const frame = (reach: number, change: Partial<Pose>) =>
    surfer.update(leaning(0, reach, 0, { ...change, restarts: id }), 0, TOW, 1 / 60);
  frame(0.65, { trim: 1 });
  frame(0.85, { trim: 1 });
  expect(state.extension).toBeGreaterThan(0.1);
  expect(state.moves.stroke).toBeGreaterThan(0);
  if (mode === 'paddling') id = ++restart;
  frame(0.3, { mode, rise: 0 });
  frame(0.4, { mode: 'paddling', rise: 0.1 });
  expect(state.extension).toBe(0);
  expect(state.moves.stroke).toBe(0);
  frame(0.45, { mode: 'paddling', rise: 0.2 });
  expect(state.extension).toBeGreaterThan(0.1);
});

test('both feet follow the rebuilt surf rocker', () => {
  const changed = buildBoard(surfBoard({ ...defaultTuning(), surfTailRocker: 0.15, surfNoseRocker: 0.02 }));
  surfer.setBoard(changed, tuning.boardLength);
  try {
    const pose = leaning(0, 0.75);
    surfer.update(pose, 0, TOW, 1 / 60);
    const { skeleton } = inside(surfer);
    for (const side of ['L', 'R']) {
      const ball = skeleton.at('foot' + side, 'toes' + side).sub(new Vector3(...pose.boardPos));
      const pad = side === 'R' ? 0.005 : 0;
      expect(ball.y - skeleton.joints.toesL.y).toBeCloseTo(deckAt(changed, tuning.boardLength, ball.x, ball.z) + pad, 3);
    }
  } finally {
    surfer.setBoard(board, tuning.boardLength);
  }
});
test('the skinned heels and toes clear maximum rocker through the pop-up and heelside stall', () => {
  const shape = buildBoard({ ...tuning, tailRocker: 0.15, noseRocker: 0.3 });
  const mesh = (surfer as unknown as { mesh: import('three').SkinnedMesh }).mesh;
  const { position, skinIndex } = mesh.geometry.attributes;
  const feet = ['footL', 'footR', 'toesL', 'toesR'].map((name) =>
    Array.from({ length: position.count }, (_, i) => i).filter((i) => skinIndex.getX(i) === BONES.indexOf(name)));
  const id = ++restart;
  const p = new Vector3();
  surfer.setBoard(shape, tuning.boardLength);
  try {
    for (let frame = 0; frame <= 70; frame++) {
      const rise = Math.min(1, frame / 40);
      const pose = leaning(0, 0.3 + 0.4 * rise, 0, {
        mode: rise < 1 ? 'paddling' : 'riding', rise, restarts: id,
        trim: frame > 40 ? -1 : 0, lean: frame > 40 ? -0.8 : 0,
      });
      surfer.update(pose, 0, TOW, 1 / 60);
      const origin = new Vector3(...pose.boardPos);
      for (const vertices of feet) {
        let minimum = Infinity;
        for (const i of vertices) {
          mesh.getVertexPosition(i, p).sub(origin);
          if (Math.abs(p.x) > tuning.boardLength / 2) continue;
          minimum = Math.min(minimum, p.y - footingAt(shape, tuning.boardLength, p.x, p.z));
        }
        expect(minimum, 'frame ' + frame).toBeGreaterThan(-0.002);
        if (rise === 1) expect(minimum).toBeLessThan(0.006);
      }
    }
  } finally {
    surfer.setBoard(board, tuning.boardLength);
  }
});

test('a steered launch opens the arms, folds on impact and settles back into trim', () => {
  const world = new World({ switches: { surf: true }, seed: 0 });
  const up = world.wave!.side;
  const pose = emptyPose();
  const frames: { clearance: number; load: number; upright: number; front: number; back: number }[] = [];
  let tick = 0;
  ride(world, 4.5, (t) => ({
    edge: t < 1.5 ? 0 : t < 2.15 ? up : t < 2.45 ? -up : t < 2.65 ? up : 0,
    crouch: t >= 1.5 && t < 2.35,
  }), () => {
    if (++tick % 2) return;
    readPose(world, pose);
    surfer.update(pose, 0, TOW, 1 / 60);
    const { now, skeleton } = inside(surfer);
    const inverse = new Quaternion(...pose.boardRot).invert();
    const local = (v: Vector3) => v.clone().sub(new Vector3(...pose.boardPos)).applyQuaternion(inverse);
    for (const side of ['L', 'R']) {
      const ball = local(skeleton.at('foot' + side, 'toes' + side));
      expect(ball.y - skeleton.joints.toesL.y).toBeCloseTo(footingAt(board, tuning.boardLength, ball.x, ball.z), 3);
      if (pose.clearance > 0.7) {
        const hip = skeleton.at('thigh1' + side, 'hip' + side);
        const ankle = skeleton.at('foot' + side, 'foot' + side);
        expect(hip.distanceTo(ankle)).toBeLessThan(0.85 * (skeleton.thigh + skeleton.shin));
        expect(local(now.hips).y).toBeGreaterThan(0.35);
      }
    }
    frames.push({
      clearance: pose.clearance, load: pose.load, upright: now.chestUp.y,
      front: skeleton.at('handL', 'handL').y - now.hips.y,
      back: skeleton.at('handR', 'handR').y - now.hips.y,
    });
  });
  const turn = frames[125];
  const air = frames.reduce((a, b) => a.clearance > b.clearance ? a : b);
  const apex = frames.indexOf(air);
  const touchdown = frames.findIndex((frame, i) => i > apex && frame.clearance <= 0 && frame.load > 2);
  expect(touchdown).toBeGreaterThan(0);
  const landing = frames[touchdown + 12];
  const trim = frames[frames.length - 1];
  expect(world.mode).toBe('riding');
  expect(air.clearance).toBeGreaterThan(0.7);
  expect(air.front - turn.front).toBeGreaterThan(0.2);
  expect(air.back - air.front).toBeGreaterThan(0.05);
  expect(air.front - landing.front).toBeGreaterThan(0.2);
  expect(air.back - landing.back).toBeGreaterThan(0.25);
  expect(trim.upright - landing.upright).toBeGreaterThan(0.08);
  expect(trim.front - landing.front).toBeGreaterThan(0.1);
});

test('moving the board and surfer together preserves the airborne pose', () => {
  const relative = (offset: Vector3) => {
    const pose = leaning(0.45, 0.62, 0.12, { clearance: 0.8, trim: 1 });
    for (const point of [pose.riderPos, pose.boardPos]) {
      point[0] += offset.x;
      point[1] += offset.y;
      point[2] += offset.z;
    }
    surfer.update(pose, 0, TOW, 1 / 60);
    const { skeleton } = inside(surfer);
    return ['head', 'handL', 'handR', 'footL', 'footR'].map((joint) => skeleton.at(joint, joint).sub(offset));
  };
  const origin = relative(new Vector3());
  relative(new Vector3(80, 3, -120)).forEach((point, i) => expect(point.distanceTo(origin[i])).toBeLessThan(0.001));
});

test('the face reacts to a push, a drop, a landing and a fall, then relaxes', () => {
  const pose = leaning(0, 0.74);
  const hold = (change: Partial<Pose>, frames: number) => {
    Object.assign(pose, change);
    for (let i = 0; i < frames; i++) surfer.update(pose, 0, TOW, 1 / 60);
    return (surfer as unknown as { mesh: import('three').SkinnedMesh }).mesh.morphTargetInfluences!.slice(1, 5);
  };
  expect(hold({}, 1)).toEqual([0, 0, 0, 0]);
  expect(hold({ trim: 1 }, 7)[0]).toBeGreaterThan(0.5);
  expect(Math.max(...hold({}, 70))).toBeLessThan(0.001);
  expect(hold({ edge: -1 }, 9)[0]).toBeGreaterThan(0.5);
  expect(hold({ edge: 0, boardVel: [8, -5, 0] }, 10)[1]).toBeGreaterThan(0.7);
  hold({ boardVel: [8, 0, 0], clearance: 0.1 }, 3);
  expect(hold({ boardPos: [0, 0.4, 0], clearance: 0.4 }, 18)[1]).toBeGreaterThan(0.7);
  expect(hold({ clearance: 0, load: 2 }, 3)[3]).toBe(0);
  expect(hold({ load: 1 }, 32)[3]).toBeGreaterThan(0.6);
  expect(Math.max(...hold({}, 90))).toBeLessThan(0.001);
  hold({ clearance: 0.5 }, 15);
  expect(hold({ clearance: 0, mode: 'crashed' }, 12)[2]).toBeGreaterThan(0.7);
  expect(hold({}, 10)[3]).toBe(0);
  expect(hold({ mode: 'riding', restarts: ++restart }, 1)).toEqual([0, 0, 0, 0]);
});

test('coming out of a barrel brings a smile but a new wave clears it', () => {
  const wave = new World({ switches: { surf: true } }).wave!;
  const cover = vi.spyOn(wave, 'barrelAt').mockReturnValue(0.63);
  const pose = leaning(0, 0.71, 0, { wave });
  const grin = () => (surfer as unknown as { mesh: import('three').SkinnedMesh }).mesh.morphTargetInfluences![4];
  for (let i = 0; i < 30; i++) surfer.update(pose, 0, TOW, 1 / 60);
  expect(grin()).toBe(0);
  cover.mockReturnValue(0);
  for (let i = 0; i < 30; i++) surfer.update(pose, 0, TOW, 1 / 60);
  expect(grin()).toBeGreaterThan(0.65);
  surfer.update({ ...pose, wave: null }, 0, TOW, 1 / 60);
  expect(grin()).toBe(0);
});

test('the eyes widen at take-off speeds but stay calm through a pump and its release', () => {
  const face = new Face();
  const pose = emptyPose();
  face.react(pose, 0, true, 1 / 60);
  pose.boardVel[1] = -1.9;
  expect(face.react(pose, 0, false, 0.1)[1]).toBe(0);
  pose.boardVel[1] = -2.4;
  pose.trim = 1;
  const [effort, wide] = face.react(pose, 0, false, 0.1);
  expect(effort).toBeGreaterThan(0.6);
  expect(wide).toBe(0);
  pose.trim = 0;
  expect(face.react(pose, 0, false, 0.1)[1]).toBe(0);
  pose.edge = -1;
  expect(face.react(pose, 0, false, 0.1)[1]).toBeGreaterThan(0.6);
});

test('a low hop, a short flight or the water dropping away earns no grin', () => {
  for (const [height, frames, rise] of [[0.27, 24, 0.2], [0.4, 16, 0.2], [0.4, 24, 0.07]]) {
    const face = new Face(), pose = emptyPose();
    pose.clearance = height;
    for (let i = 0; i < frames; i++) {
      pose.boardPos[1] = rise * Math.sin(Math.PI * i / frames);
      face.react(pose, 0, i === 0, 1 / 60);
    }
    pose.clearance = 0;
    for (let i = 0; i < 60; i++) expect(face.react(pose, 0, false, 1 / 60)[3]).toBe(0);
  }
});

test.each(['landing', 'barrel'])('a fall in the middle of a grin clears the %s', (move) => {
  const face = new Face(), pose = emptyPose();
  const air = move === 'landing';
  for (let i = 0; i < 30; i++) {
    pose.clearance = air ? 0.35 : 0;
    pose.boardPos[1] = pose.clearance * Math.sin(Math.PI * i / 30);
    face.react(pose, air ? 0 : 0.63, i === 0, 1 / 60);
  }
  pose.clearance = 0;
  const grin = () => face.react(pose, 0, false, 1 / 60)[3];
  for (let i = 0; i < 12; i++) expect(grin()).toBe(0);
  for (let i = 0; i < 21; i++) grin();
  expect(grin()).toBeGreaterThan(0.8);
  pose.mode = 'crashed';
  expect(grin()).toBe(0);
  pose.mode = 'riding';
  for (let i = 0; i < 60; i++) expect(grin()).toBe(0);
});
