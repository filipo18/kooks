import { readFileSync } from 'node:fs';
import { MeshPhongMaterial, MeshStandardMaterial, Vector3, type WebGLRenderer } from 'three';
import { expect, test, vi } from 'vitest';
import { readBody, theBody } from '../src/render/body/bodyFile.ts';
import { eyelashes } from '../src/render/body/lashes.ts';
import { Wardrobe } from '../src/render/body/model.ts';
import { HEIGHT, LOCKS, TAIL_LOCKS, TILE, TILES } from '../src/render/body/ponytail.ts';
import { emptyPose } from '../src/render/pose.ts';
import { SurferFigure } from '../src/render/surfRider.ts';
import { buildBoard, surfBoard } from '../src/sim/boardShape.ts';
import { RIDER_IDS, type RiderId } from '../src/sim/surf/gear.ts';
import { defaultTuning } from '../src/sim/tuning.ts';

vi.mock('../src/render/body/bodyFile.ts', { spy: true });
vi.mock('../src/render/body/skin.ts', () => ({ prepareSkin: () => [], suitMaterial: () => new MeshStandardMaterial() }));

function dressed(id: RiderId) {
  const file = readFileSync(new URL(`../src/render/body/${id}.bin`, import.meta.url));
  const body = readBody(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  body.hair.strands = new Uint8Array(readFileSync(new URL('../src/render/body/strands.rgba', import.meta.url)));
  return body;
}

test('the strand atlas stays premultiplied when the GPU averages texels', () => {
  const pixels = dressed('maya').hair.strands!;
  let excess = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    excess = Math.max(excess, Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) - pixels[i + 3]);
  }
  expect(excess).toBe(0);
});

test.each(RIDER_IDS)('%s keeps hair within the asset budget and releases the atlas on a switch', async (id) => {
  const body = dressed(id);
  const { knots, places, strands } = body.hair;
  expect(places.length).toBe(LOCKS * knots * 3);
  expect(strands!.length).toBe(TILE * TILES * HEIGHT * 4);
  expect(places.length * 2 + strands!.byteLength).toBeLessThan(600000);
  vi.mocked(theBody).mockResolvedValueOnce(body);
  const wardrobe = Wardrobe.for({} as WebGLRenderer);
  await wardrobe.wear(id);
  const hair = wardrobe.model!.hair;
  const material = hair.mesh.material as MeshPhongMaterial;
  const dispose = vi.spyOn(material.map!, 'dispose');
  for (const beach of [false, true]) {
    hair.closeUp(beach);
    const { attributes, index } = hair.mesh.geometry;
    expect(index!.array.every((i) => i < attributes.position.count)).toBe(true);
    const weights = attributes.skinWeight;
    let error = 0;
    for (let i = 0; i < weights.count; i++) {
      error = Math.max(error, Math.abs(1 - weights.getX(i) - weights.getY(i) - weights.getZ(i) - weights.getW(i)));
    }
    expect(error).toBeLessThan(1e-6);
  }
  const next = id === 'maya' ? 'teo' : 'maya';
  vi.mocked(theBody).mockResolvedValueOnce(dressed(next));
  await wardrobe.wear(next);
  expect(dispose).toHaveBeenCalledOnce();
});

test.each(RIDER_IDS)('%s keeps fine hairs on both temples still through a blink and a grin', (id) => {
  const body = dressed(id);
  const { geometry } = eyelashes(body);
  const { position } = geometry.attributes;
  const { eyeR } = body.joints;
  const sides = new Set<number>();
  let movement = 0;
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) < eyeR.y + 0.035 || Math.abs(position.getZ(i)) < 0.04) continue;
    sides.add(Math.sign(position.getZ(i)));
    for (const shape of geometry.morphAttributes.position!) {
      movement = Math.max(movement, new Vector3().fromBufferAttribute(shape, i).length());
    }
  }
  expect(sides).toEqual(new Set([-1, 1]));
  expect(movement).toBe(0);
});

test('the ponytail stays outside the chest in both deep turns', async () => {
  const renderer = {} as WebGLRenderer;
  const tuning = surfBoard(defaultTuning());
  const surfer = new SurferFigure(renderer, buildBoard(tuning), tuning.boardLength);
  vi.mocked(theBody).mockResolvedValueOnce(dressed('maya'));
  await surfer.wear('maya');
  const { hair, body, skeleton } = Wardrobe.for(renderer).model!;
  for (const lean of [-0.94, 0.94]) {
    const pose = emptyPose();
    pose.roped = false;
    pose.lean = lean;
    pose.restarts = lean < 0 ? 1 : 2;
    pose.edge = Math.sign(lean);
    pose.turnRate = 2 * lean;
    pose.trim = 0.35;
    pose.boardPos = [0, 0.08, 0];
    pose.boardVel = [8, 0, 0];
    pose.riderPos = [-0.19, 0.13 + 0.69 * Math.cos(lean), 0.69 * Math.sin(lean)];
    pose.boardRot = [Math.sin(lean * 0.43), 0, 0, Math.cos(lean * 0.43)];
    surfer.update(pose, 0, new Vector3(), 1 / 60);
    const chest = skeleton.at('chest', 'chest');
    const neck = skeleton.at('neck1', 'neck1');
    const p = new Vector3();
    const points = hair.mesh.geometry.attributes.position;
    let clearance = Infinity;
    for (let i = 0; i < TAIL_LOCKS * (2 * body.hair.knots - 1) * 2; i++) {
      hair.mesh.applyBoneTransform(i, p.fromBufferAttribute(points, i));
      clearance = Math.min(clearance, p.distanceTo(chest) - 0.11, p.distanceTo(neck) - 0.08);
    }
    expect(clearance).toBeGreaterThan(0);
  }
});
