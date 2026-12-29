import { readFileSync, statSync } from 'node:fs';
import { Box3, Line3, Mesh, type MeshStandardMaterial, Quaternion, Ray, type SkinnedMesh, Vector2, Vector3, type WebGLRenderer, WebGLRenderTarget } from 'three';
import { expect, test, vi } from 'vitest';
import { footingAt } from '../src/render/boardMesh.ts';
import { resting } from '../src/render/body/beach.ts';
import { readBody, theBody } from '../src/render/body/bodyFile.ts';
import { BONES, WITH_SHORTS } from '../src/render/body/bones.ts';
import { skinDetails } from '../src/render/body/dermis.ts';
import { eyes } from '../src/render/body/eyes.ts';
import { Wardrobe } from '../src/render/body/model.ts';
import { Skeleton } from '../src/render/body/skeleton.ts';
import { drawOnto } from '../src/render/drawOnto.ts';
import { emptyPose } from '../src/render/pose.ts';
import { SurferFigure } from '../src/render/surfRider.ts';
import { buildBoard, surfBoard } from '../src/sim/boardShape.ts';
import { RIDER_IDS, type RiderId } from '../src/sim/surf/gear.ts';
import { defaultTuning } from '../src/sim/tuning.ts';

vi.mock('../src/render/body/bodyFile.ts', { spy: true });
vi.mock('../src/render/drawOnto.ts', () => ({ drawOnto: vi.fn(() => new WebGLRenderTarget(1, 1, { count: 2 }).textures) }));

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
  expect(seen).toEqual(new Set((id === 'teo' ? WITH_SHORTS : BONES).keys()));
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

test.each(RIDER_IDS)('%s keeps the whole face inside the close-up maps and frees both pairs', async id => {
  const wardrobe = Wardrobe.for({} as WebGLRenderer);
  const body = readBody(file(id));
  vi.mocked(theBody).mockResolvedValueOnce(body);
  const bake = vi.mocked(drawOnto).mockClear();
  await wardrobe.wear(id);
  expect(bake).toHaveBeenCalledTimes(2);
  const [, , , , uniforms, width] = bake.mock.calls[1];
  const crop: Vector3 = uniforms.windowUV.value;
  expect(crop.z * width).toBeGreaterThan(bake.mock.calls[0][5]);
  const { position, uv, kind } = body.full.attributes;
  const eye = body.joints.eyeR;
  let edge = 0, count = 0;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i) - eye.y;
    if (kind.getY(i) || position.getX(i) < eye.x || y < -0.11 || y > 0.06) continue;
    // The eye sockets, inner mouth and teeth have their own patches.
    if (uv.getX(i) < 0.16 || uv.getY(i) < 0.14 || uv.getY(i) > 0.94) continue;
    edge = Math.max(edge, Math.abs((uv.getX(i) - crop.x) * crop.z - 0.5), Math.abs((uv.getY(i) - crop.y) * crop.z - 0.5));
    count++;
  }
  expect(count).toBeGreaterThan(1700);
  expect(edge).toBeLessThan(0.43);
  const targets = bake.mock.results.map(({ value }) => vi.spyOn(value[0].renderTarget, 'dispose'));
  wardrobe.model!.dispose();
  for (const dispose of targets) expect(dispose).toHaveBeenCalledOnce();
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
  model.move(1, true, [0, 1, 0, 0]);
  expect(model.mesh.morphTargetInfluences).toEqual([1, 0, 1, 0, 0, 0]);
  model.move(0, true, [0, 1, 0, 0]);
  expect(model.mesh.morphTargetInfluences).toEqual([0.04, 0, 1, 0, 0, 1]);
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
  expect(target).toHaveBeenCalledTimes(2);
  for (const dispose of freed) expect(dispose).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1000);
  expect(wardrobe.model?.body.rider).toBe('noa');
  expect(target).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('a web page in place of the hair is refused', async () => {
  vi.stubGlobal('fetch', async (url: URL) => new Response(String(url).includes('strands') ? '<!doctype html>' : file('maya')));
  await expect(theBody('maya')).rejects.toThrow('hair');
  vi.unstubAllGlobals();
});

/** Test the triangles after skinning, including the inside of the folded hem. */
function legCheck(mesh: SkinnedMesh) {
  const { position, kind } = mesh.geometry.attributes;
  const index = mesh.geometry.index!.array;
  const points = new Map<number, Vector3>();
  type Face = { bounds: Box3; corners: Vector3[] };
  const legs: Face[] = [], shorts: Face[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const ids = [index[t], index[t + 1], index[t + 2]];
    const skin = kind.getX(ids[0]) < 0;
    if (ids.every(i => position.getY(i) > (skin ? 0.65 : 0.9)) || ids.every(i => position.getY(i) < 0.2)) continue;
    const corners = ids.map(i => {
      if (!points.has(i)) points.set(i, new Vector3());
      return points.get(i)!;
    });
    (skin ? legs : shorts).push({ bounds: new Box3(), corners });
  }
  expect(Math.min(legs.length, shorts.length)).toBeGreaterThan(100);
  const ray = new Ray(), hit = new Vector3();
  const crosses = (edges: Vector3[], [a, b, c]: Vector3[]) => {
    for (let i = 0; i < 3; i++) {
      ray.origin.copy(edges[i]);
      ray.direction.subVectors(edges[(i + 1) % 3], edges[i]);
      const length = ray.direction.length();
      ray.direction.normalize();
      if (!ray.intersectTriangle(a, b, c, false, hit)) continue;
      // Meeting at the edge where the lining is sewn to the leg is fine.
      const distance = hit.distanceTo(ray.origin);
      if (distance > 0.000001 && distance < length - 0.000001) return true;
    }
    return false;
  };
  return () => {
    for (const [i, point] of points) mesh.getVertexPosition(i, point);
    for (const face of [...legs, ...shorts]) face.bounds.setFromPoints(face.corners);
    for (const leg of legs) for (const cloth of shorts) {
      if (!leg.bounds.intersectsBox(cloth.bounds)) continue;
      if (crosses(leg.corners, cloth.corners) || crosses(cloth.corners, leg.corners)) return false;
    }
    return true;
  };
}

test('the hems lag, fill and cling, clear both bent knees and settle after a pause', async () => {
  const renderer = {} as WebGLRenderer;
  const figure = new SurferFigure(renderer, board, tuning.boardLength);
  vi.mocked(theBody).mockResolvedValueOnce(readBody(file('teo')));
  await figure.wear('teo');
  const { mesh, shorts } = Wardrobe.for(renderer).model!;
  const pose = emptyPose();
  const tow = new Vector3();
  pose.roped = false;
  pose.boardVel = [10, 0, 0];
  const relative = (side: string) => {
    const bone = (name: string) => mesh.skeleton.bones[WITH_SHORTS.indexOf(name + side)].matrixWorld;
    return bone('thigh2').clone().invert().multiply(bone('hem'));
  };
  for (const plain of [false, true]) {
    figure.plain(plain);
    const clear = legCheck(mesh);
    for (const lean of [-1.12, -0.75, 0, 0.75, 1.12]) {
      pose.restarts++;
      pose.lean = pose.edge = lean;
      pose.boardRot = [Math.sin(lean / 2), 0, 0, Math.cos(lean / 2)];
      for (const [i, dt] of [1 / 120, 1 / 30, 0.1, 0.1, 1 / 60, 1].entries()) {
        const reach = [0.9, 0.38, 0.42, 0.6, 0.48, 0.74][i];
        pose.time += dt;
        pose.riderPos = [-0.2, reach * Math.cos(lean), reach * Math.sin(lean)];
        pose.clearance = i === 2 || i === 3 ? 0.8 : 0;
        pose.splash = pose.clearance ? 0 : 8000;
        figure.update(pose, 0, tow, dt);
        expect(clear(), 'lean ' + lean + ', frame ' + i).toBe(true);
        for (const side of ['L', 'R']) {
          const scale = relative(side).elements[0];
          if (i === 0 || i === 5) expect(scale).toBeCloseTo(0.955);
          if (i === 3 && !lean) expect(scale).toBeGreaterThan(1.09);
        }
      }
    }
    pose.restarts++;
    pose.mode = 'paddling';
    pose.boardRot = [0, 0, 0, 1];
    pose.edge = pose.lean = 0;
    for (const rise of [0, 0.3, 0.42, 0.5, 0.6, 0.7, 0.8]) {
      pose.rise = rise;
      pose.riderPos = [-0.2, 0.34 + 0.42 * rise, 0];
      figure.update(pose, 0, tow, 1 / 30);
      expect(clear(), 'pop-up at ' + rise).toBe(true);
    }
    pose.mode = 'riding';
  }
  // With the thigh fixed, a sideways jolt leaves the hem behind, then the
  // same spring settles back to the same place at different frame rates.
  pose.clearance = 0.7;
  const centre = new Vector3(0.034, 0.6, -0.126);
  const at = () => centre.clone().applyMatrix4(relative('L'));
  for (const hz of [24, 60, 120]) {
    const dt = 1 / hz;
    const shifted = new Vector3(0.08, 0, 0);
    shorts!.follow(pose, tow, true, dt);
    const rest = at();
    shorts!.follow(pose, shifted, false, dt);
    expect(at().distanceTo(rest)).toBeGreaterThan(0.002);
    for (let i = 0; i < hz; i++) shorts!.follow(pose, shifted, false, dt);
    expect(at().distanceTo(rest)).toBeLessThan(0.0001);
  }
  figure.update(pose, 0, tow, 0.1);
  expect(mesh.morphTargetInfluences![2]).toBeGreaterThan(0.5);
  const bones = vi.spyOn(mesh.skeleton, 'dispose');
  vi.mocked(theBody).mockResolvedValueOnce(readBody(file('sal')));
  await figure.wear('sal');
  expect(bones).toHaveBeenCalledOnce();
  const sal = Wardrobe.for(renderer).model!;
  expect(sal.shorts).toBeUndefined();
  pose.clearance = 0;
  figure.update(pose, 0, tow, 1 / 60);
  expect(sal.mesh.morphTargetInfluences!.slice(1, 5)).toEqual([0, 0, 0, 0]);
});

test.each(RIDER_IDS)('%s rejects a body cut short in the geometry or the last face shape', (id) => {
  const bytes = file(id);
  expect(() => readBody(bytes.slice(0, bytes.byteLength / 2))).toThrow(RangeError);
  expect(() => readBody(bytes.slice(0, -1))).toThrow(RangeError);
});

test('each surfer reacts with a different strength, from Sal to Noa', async () => {
  const wardrobe = Wardrobe.for({} as WebGLRenderer);
  let previous = 0;
  for (const id of ['sal', 'teo', 'maya', 'noa'] as const) {
    vi.mocked(theBody).mockResolvedValueOnce(readBody(file(id)));
    await wardrobe.wear(id);
    const model = wardrobe.model!;
    model.skeleton.solve(resting(model.skeleton, id, 0));
    model.move(0, true, [0, 0, 1, 0]);
    const [closed, , , wince] = model.mesh.morphTargetInfluences!;
    expect(wince).toBeGreaterThan(previous + 0.07);
    expect(closed).toBeLessThan(0.7);
    previous = wince;
  }
});

test('the pore map averages to neutral skin at riding distance', () => {
  const { detail, scatter } = skinDetails();
  const data = detail.image.data as Uint8Array;
  expect(detail.generateMipmaps).toBe(true);
  for (let channel = 0; channel < 4; channel++) {
    const values = data.filter((_, i) => i % 4 === channel);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    expect(Math.abs(mean - 128)).toBeLessThan(6);
    expect(Math.min(...values)).toBeLessThan(64);
    expect(Math.max(...values)).toBeGreaterThan(192);
  }
  detail.dispose();
  scatter.dispose();
});

test.each(RIDER_IDS)('%s has a smooth cornea across the centre of each pupil', (id) => {
  const pair = eyes(readBody(file(id)), { value: new Vector2() }, { value: 4 });
  const cornea = pair.children.find(layer => layer instanceof Mesh && layer.material.transparent) as Mesh;
  const { normal, offset } = cornea.geometry.attributes;
  const tips = [];
  for (let i = 0; i < offset.count; i++) {
    if (offset.getX(i) || offset.getY(i)) continue;
    tips.push(offset.getZ(i));
    expect(normal.getX(i)).toBeGreaterThan(0.99);
  }
  expect(tips.sort()).toEqual([-1, 1]);
  expect(cornea.geometry.index!.array.every(i => i < normal.count)).toBe(true);
});

test.each(RIDER_IDS)('%s shows teeth in a grin and never behind closed lips, even mid-blink', async (id) => {
  const wardrobe = Wardrobe.for({} as WebGLRenderer);
  vi.mocked(theBody).mockResolvedValueOnce(readBody(file(id)));
  await wardrobe.wear(id);
  const model = wardrobe.model!;
  const { full, simple } = model.body;
  const { uv } = full.attributes;
  // Look for the enamel swatch in the triangles actually sent to the card.
  const teeth = (geometry: typeof full) => geometry.index!.array.slice(0, geometry.drawRange.count)
    .some(i => uv.getX(i) > 0.977 && uv.getY(i) > 0.948 && uv.getY(i) < 0.968);
  model.skeleton.solve(resting(model.skeleton, id, 0));
  model.move(0, true, [0, 0, 0, 1]);
  expect(teeth(full)).toBe(true);
  for (const blink of [0, 0.5, 1]) {
    model.move(blink, true);
    expect(teeth(full)).toBe(false);
  }
  expect(teeth(simple)).toBe(false);
});

test('Teo keeps the two hems apart when his back knee folds in', async () => {
  const renderer = {} as WebGLRenderer;
  const figure = new SurferFigure(renderer, board, tuning.boardLength);
  vi.mocked(theBody).mockResolvedValueOnce(readBody(file('teo')));
  await figure.wear('teo');
  const { mesh, skeleton } = Wardrobe.for(renderer).model!;
  const pose = emptyPose();
  pose.roped = false;
  pose.boardRot = [Math.sin(-0.245), 0, 0, Math.cos(-0.245)];
  pose.boardVel = [10, 0, 2];
  pose.riderPos = [-0.44, 0.54, -0.305];
  pose.lean = -0.58;
  pose.bank = -0.49;
  pose.edge = 0.26;
  pose.trim = 0.59;
  pose.slide = -0.28;
  pose.clearance = 0.7;
  figure.update(pose, 0, new Vector3(), 0.1);
  const knee = (side: string) => skeleton.at('shin1' + side, 'knee' + side);
  expect(knee('L').distanceTo(knee('R'))).toBeGreaterThan(0.26);
  expect(legCheck(mesh)()).toBe(true);
});
