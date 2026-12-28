import { readFileSync, statSync } from 'node:fs';
import { Line3, Mesh, type MeshStandardMaterial, Quaternion, Vector3, type WebGLRenderer, WebGLRenderTarget } from 'three';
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
vi.mock('../src/render/drawOnto.ts', () => ({ drawOnto: () => new WebGLRenderTarget(1, 1, { count: 2 }).textures }));

function file(id: RiderId) {
  const data = readFileSync(new URL(`../src/render/body/${id}.bin`, import.meta.url));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

const tuning = surfBoard(defaultTuning());
const board = buildBoard(tuning);

test.each(RIDER_IDS)('%s has a complete rig and both levels of detail', (id) => {
  const bytes = file(id);
  // The body, the skin picture and the hair all come down before the surfer shows.
  const part = (name: string) => statSync(new URL(`../src/render/body/${name}`, import.meta.url)).size;
  expect(bytes.byteLength).toBeLessThan(700_000);
  expect(bytes.byteLength + part(`${id}.webp`) + part('strands.rgba')).toBeLessThan(1_500_000);
  const body = readBody(bytes);
  expect(body.rider).toBe(id);
  expect(body.lashes).toHaveLength(44);
  expect(body.lashes.every((i) => i >= 0 && i < body.full.attributes.position.count)).toBe(true);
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
  const planted = resting(skeleton, id, 0).feet;
  for (let t = 0; t < 20; t += 0.125) {
    const pose = resting(skeleton, id, t);
    skeleton.solve(pose);
    const lateral = new Vector3().crossVectors(pose.hipsFacing, new Vector3(0, 1, 0));
    expect(pose.hipsUp.dot(lateral) * pose.chestUp.dot(lateral)).toBeLessThan(0);
    const trunk = new Line3(skeleton.at('pelvis', 'pelvis'), skeleton.at('chest', 'neck1'));
    for (const [i, side] of ['L', 'R'].entries()) {
      expect(skeleton.at('foot' + side, 'foot' + side).distanceTo(planted[i])).toBeLessThan(0.001);
      const up = new Vector3(0, 1, 0).applyQuaternion(skeleton.turn('foot' + side));
      expect(up.y).toBeCloseTo(1, 6);
      const thigh = new Line3(skeleton.at('thigh1' + side, 'hip' + side), skeleton.at('shin1' + side, 'knee' + side));
      for (const bone of ['hand', 'finger13', 'finger23', 'finger33', 'finger43', 'finger53']) {
        const point = skeleton.at(bone + side, bone + side);
        expect(trunk.closestPointToPoint(point, true, new Vector3()).distanceTo(point)).toBeGreaterThan(0.15);
        expect(thigh.closestPointToPoint(point, true, new Vector3()).distanceTo(point)).toBeGreaterThan(0.1);
        expect(point.z).toBeGreaterThan(-0.385);
      }
    }
  }
});

test.each(RIDER_IDS)('%s keeps the skin, cloth and turned edges separate at both levels of detail', (id) => {
  const { full, simple } = readBody(file(id));
  for (const shape of [full, simple]) {
    const { kind, uv } = shape.attributes;
    const index = shape.index!;
    let skin = 0, cloth = 0, lining = 0, crossed = 0;
    for (let t = 0; t < index.count; t += 3) {
      const first = index.getX(t);
      const side = Math.sign(kind.getX(first));
      if (side !== Math.sign(kind.getX(index.getX(t + 1))) || side !== Math.sign(kind.getX(index.getX(t + 2)))) crossed++;
      if (side < 0) skin++;
      else if (uv.getX(first) > 0.975 && uv.getY(first) > 0.975) lining++;
      else cloth++;
    }
    expect(crossed).toBe(0);
    expect(skin).toBeGreaterThan(0);
    expect(cloth).toBeGreaterThan(0);
    expect(lining).toBeGreaterThan(0);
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
  const close = vi.fn();
  finish({ ...readBody(file('teo')), photo: { close } as unknown as ImageBitmap });
  await first;
  expect(close).toHaveBeenCalledOnce();
  expect(wardrobe.model?.body.rider).toBe('noa');
  const model = wardrobe.model!;
  // Changing back before the next body arrives should keep the one already on screen.
  vi.mocked(theBody).mockResolvedValueOnce(readBody(file('maya')));
  await Promise.all([figure.wear('maya'), figure.wear('noa')]);
  expect(wardrobe.model).toBe(model);
  const freed = vi.spyOn(model.body.full, 'dispose');
  const material = model.mesh.material as MeshStandardMaterial;
  const target = vi.spyOn(material.map!.renderTarget!, 'dispose');
  const hair = vi.spyOn(model.hair.mesh.geometry, 'dispose');
  model.hair.closeUp(true);
  const portrait = vi.spyOn(model.hair.mesh.geometry, 'dispose');
  const bones = vi.spyOn(model.mesh.skeleton, 'dispose');
  model.skeleton.solve(resting(model.skeleton, 'noa', 0));
  model.move(0, true, [0, 0, 0, 1]);
  const lashes: Mesh[] = [];
  model.group.traverse(part => {
    if (part instanceof Mesh && part !== model.mesh && part.geometry.morphAttributes.position) lashes.push(part);
  });
  expect(lashes).toHaveLength(1);
  expect(lashes[0].morphTargetInfluences).toBe(model.mesh.morphTargetInfluences);
  const details: { dispose(): void }[] = [];
  lashes[0].traverse(part => {
    if (part instanceof Mesh) details.push(part.geometry, part.material);
  });
  expect(details).toHaveLength(6);
  for (const resource of details) vi.spyOn(resource, 'dispose');
  model.move(0);
  expect(lashes[0].parent).toBeNull();
  vi.mocked(theBody).mockResolvedValueOnce(readBody(file('sal')));
  await figure.wear('sal');
  expect(freed).toHaveBeenCalledOnce();
  expect(target).toHaveBeenCalledOnce();
  expect(hair).toHaveBeenCalledOnce();
  expect(portrait).toHaveBeenCalledOnce();
  expect(bones).toHaveBeenCalledOnce();
  for (const resource of details) expect(resource.dispose).toHaveBeenCalledOnce();
  expect(wardrobe.model?.body.rider).toBe('sal');
});

test.each(RIDER_IDS)('%s keeps both feet on the deck through turns, in full and plain detail', async (id) => {
  const renderer = {} as WebGLRenderer;
  const figure = new SurferFigure(renderer, board, tuning.boardLength);
  vi.mocked(theBody).mockResolvedValueOnce(readBody(file(id)));
  await figure.wear(id);
  const model = Wardrobe.for(renderer).model!;
  const { skeleton } = model;
  const rideHair = model.hair.mesh.geometry;
  skeleton.solve(resting(skeleton, id, 0));
  model.move(0, true);
  expect(model.hair.mesh.geometry.index!.count).toBeGreaterThan(rideHair.index!.count);
  expect(model.hair.mesh.geometry.attributes.position).toBe(rideHair.attributes.position);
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
      expect(hair).toBe(rideHair);
      expect(hair.drawRange.count < hair.index!.count).toBe(plain);
      for (const side of ['L', 'R']) {
        const ball = skeleton.at('foot' + side, 'toes' + side).applyQuaternion(new Quaternion(...pose.boardRot).invert());
        expect(ball.y - skeleton.joints.toesL.y).toBeCloseTo(footingAt(board, tuning.boardLength, ball.x, ball.z), 3);
      }
    }
  }
});

test('a body that breaks halfway leaves nothing on the graphics card', async () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const target = vi.spyOn(WebGLRenderTarget.prototype, 'dispose');
  const broken = readBody(file('noa'));
  delete broken.joints.crown;
  const freed = [vi.spyOn(broken.full, 'dispose'), vi.spyOn(broken.simple, 'dispose')];
  vi.mocked(theBody).mockResolvedValueOnce(broken).mockResolvedValueOnce(readBody(file('noa')));
  const wardrobe = Wardrobe.for({} as WebGLRenderer);
  await wardrobe.wear('noa');
  expect(warn).toHaveBeenCalledOnce();
  expect(wardrobe.model).toBeUndefined();
  for (const dispose of [target, ...freed]) expect(dispose).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1000);
  expect(wardrobe.model?.body.rider).toBe('noa');
  expect(target).toHaveBeenCalledOnce();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('a web page in place of the hair is refused', async () => {
  vi.stubGlobal('fetch', async (url: URL) => new Response(String(url).includes('strands') ? '<!doctype html>' : file('maya')));
  await expect(theBody('maya')).rejects.toThrow('hair');
  vi.unstubAllGlobals();
});
