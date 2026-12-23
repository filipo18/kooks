import { readFileSync } from 'node:fs';
import { MeshStandardMaterial, Quaternion, Vector3, type WebGLRenderer } from 'three';
import { expect, test, vi } from 'vitest';
import { footingAt } from '../src/render/boardMesh.ts';
import { resting } from '../src/render/body/beach.ts';
import { readBody, theBody } from '../src/render/body/bodyFile.ts';
import { BONES } from '../src/render/body/bones.ts';
import { Wardrobe } from '../src/render/body/model.ts';
import { Skeleton } from '../src/render/body/skeleton.ts';
import { emptyPose } from '../src/render/pose.ts';
import { SurferFigure } from '../src/render/surfRider.ts';
import { buildBoard, surfBoard } from '../src/sim/boardShape.ts';
import { RIDER_IDS, type RiderId } from '../src/sim/surf/gear.ts';
import { defaultTuning } from '../src/sim/tuning.ts';

vi.mock('../src/render/body/bodyFile.ts', { spy: true });
vi.mock('../src/render/body/skin.ts', () => ({ suitMaterial: () => new MeshStandardMaterial() }));

function file(id: RiderId) {
  const data = readFileSync(new URL(`../src/render/body/${id}.bin`, import.meta.url));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

const tuning = surfBoard(defaultTuning());
const board = buildBoard(tuning);

test.each(RIDER_IDS)('%s has a complete rig and both levels of detail', (id) => {
  const bytes = file(id);
  expect(bytes.byteLength).toBeLessThan(600000);
  const body = readBody(bytes);
  expect(body.rider).toBe(id);
  const { position, skinIndex, skinWeight } = body.full.attributes;
  const seen = new Set<number>();
  let error = 0;
  for (let i = 0; i < position.count; i++) {
    let total = 0;
    for (let k = 0; k < 4; k++) {
      total += skinWeight.getComponent(i, k);
      if (skinWeight.getComponent(i, k)) seen.add(skinIndex.getComponent(i, k));
    }
    error = Math.max(error, Math.abs(total - 1));
  }
  expect(error).toBeLessThan(0.00001);
  expect(seen).toEqual(new Set(BONES.keys()));
  expect(body.simple.index!.count).toBeLessThan(body.full.index!.count / 2);
  for (const shape of [body.simple, body.full]) expect(shape.index!.array.every((i) => i < position.count)).toBe(true);
  const skeleton = new Skeleton(body.joints);
  for (let t = 0; t < 10; t += 0.125) {
    const pose = resting(skeleton, t);
    skeleton.solve(pose);
    for (const [i, side] of ['L', 'R'].entries()) {
      expect(skeleton.at('foot' + side, 'foot' + side).distanceTo(pose.feet[i])).toBeLessThan(0.001);
      expect(Math.abs(skeleton.at('hand' + side, 'hand' + side).z - pose.hips.z)).toBeGreaterThan(0.218);
    }
  }
});

test('a late response cannot replace the last surfer, and switching frees the previous one', async () => {
  const renderer = {} as WebGLRenderer;
  const figure = new SurferFigure(renderer, board, tuning.boardLength);
  const wardrobe = Wardrobe.for(renderer);
  let finish!: (body: ReturnType<typeof readBody>) => void;
  const late = new Promise<ReturnType<typeof readBody>>((resolve) => { finish = resolve; });
  vi.mocked(theBody).mockImplementationOnce(() => late).mockResolvedValueOnce(readBody(file('noa')));
  const first = figure.wear('teo');
  await figure.wear('noa');
  finish(readBody(file('teo')));
  await first;
  expect(wardrobe.model?.body.rider).toBe('noa');
  const model = wardrobe.model!;
  // Changing back before the next body arrives should keep the one already on screen.
  vi.mocked(theBody).mockResolvedValueOnce(readBody(file('maya')));
  await Promise.all([figure.wear('maya'), figure.wear('noa')]);
  expect(wardrobe.model).toBe(model);
  const freed = vi.spyOn(model.body.full, 'dispose');
  const hair = vi.spyOn(model.hair.mesh.geometry, 'dispose');
  const bones = vi.spyOn(model.mesh.skeleton, 'dispose');
  vi.mocked(theBody).mockResolvedValueOnce(readBody(file('sal')));
  await figure.wear('sal');
  expect(freed).toHaveBeenCalledOnce();
  expect(hair).toHaveBeenCalledOnce();
  expect(bones).toHaveBeenCalledOnce();
  expect(wardrobe.model?.body.rider).toBe('sal');
});

test.each(RIDER_IDS)('%s keeps both feet on the deck through turns, in full and plain detail', async (id) => {
  const renderer = {} as WebGLRenderer;
  const figure = new SurferFigure(renderer, board, tuning.boardLength);
  vi.mocked(theBody).mockResolvedValueOnce(readBody(file(id)));
  await figure.wear(id);
  const model = Wardrobe.for(renderer).model!;
  const { skeleton } = model;
  let restart = 0;
  for (const plain of [false, true]) {
    figure.plain(plain);
    for (const lean of [-0.85, 0, 0.85]) for (const reach of [0.48, 0.73, 0.91]) {
      const pose = emptyPose();
      pose.roped = false;
      pose.restarts = ++restart;
      pose.lean = pose.edge = lean;
      pose.boardPos = [0, 0, 0];
      pose.boardVel = [8, 0, 0];
      pose.boardRot = [Math.sin(lean / 2), 0, 0, Math.cos(lean / 2)];
      pose.riderPos = [-0.2, reach * Math.cos(lean), reach * Math.sin(lean)];
      figure.update(pose, 0, new Vector3(), 1 / 60);
      expect(model.mesh.geometry).toBe(plain ? model.body.simple : model.body.full);
      const hair = model.hair.mesh.geometry;
      expect(hair.drawRange.count < hair.index!.count).toBe(plain);
      for (const side of ['L', 'R']) {
        const ball = skeleton.at('foot' + side, 'toes' + side).applyQuaternion(new Quaternion(...pose.boardRot).invert());
        expect(ball.y - skeleton.joints.toesL.y).toBeCloseTo(footingAt(board, tuning.boardLength, ball.x, ball.z), 3);
      }
    }
  }
});
