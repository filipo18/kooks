import { Bone, Matrix4, PerspectiveCamera, Scene, ShaderMaterial, Skeleton, SkinnedMesh, type WebGLRenderer } from 'three';
import { expect, test } from 'vitest';
import { Motion } from '../src/render/motion.ts';

test('jitter is removed after every frame and history resets after a pause or a cut', () => {
  const motion = new Motion();
  const camera = new PerspectiveCamera();
  const original = camera.projectionMatrix.clone();
  for (const [time, fresh] of [[0, true], [0.016, false], [0.8, true], [0.81, false], [0.1, true]] as const) {
    motion.begin(camera, time, 0, 960, 540, 1);
    expect(motion.fresh).toBe(fresh);
    expect(motion.uniforms.since.value === 0).toBe(fresh);
    expect(camera.projectionMatrix.equals(original)).toBe(false);
    motion.end(camera);
    expect(camera.projectionMatrix.equals(original)).toBe(true);
  }
  motion.cut();
  motion.begin(camera, 0.116, 0, 960, 540, 1);
  expect(motion.fresh).toBe(true);
});

test('motion vectors use the last visible pose of a moving joint and start over on a cut', () => {
  const motion = new Motion();
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const mesh = new SkinnedMesh();
  const hand = new Bone();
  mesh.bind(new Skeleton([hand]), new Matrix4());
  scene.add(mesh);
  const positions: number[] = [];
  const renderer = {
    shadowMap: { autoUpdate: true },
    render() {
      const material = scene.overrideMaterial as ShaderMaterial;
      mesh.onBeforeRender(renderer, scene, camera, mesh.geometry, material, null!);
      const { bonesBefore, modelBefore } = material.uniforms;
      positions.push(bonesBefore.value.image.data[12] + modelBefore.value.elements[12]);
    },
  } as unknown as WebGLRenderer;
  const draw = (x: number, origin = 0) => {
    hand.matrixWorld.makeTranslation(x - origin, 0, 0);
    mesh.skeleton.update();
    motion.begin(camera, positions.length / 60, origin, 960, 540, 1);
    motion.draw(renderer, scene, camera);
    motion.end(camera);
  };
  draw(98);
  draw(99);
  draw(101, 200);
  draw(102, 200);
  motion.cut();
  draw(1);
  expect(positions).toEqual([98, 98, -101, -99, 1]);
  expect(renderer.shadowMap.autoUpdate).toBe(true);
  expect(scene.overrideMaterial).toBeNull();
});
