import {
  Bone, BufferAttribute, BufferGeometry, DataTexture, LinearMipmapLinearFilter, Matrix4, RepeatWrapping, RGBAFormat, Skeleton, SkinnedMesh, Vector3, type Material,
} from 'three';

/** A cord is drawn at least this wide as seen from the camera, as a share of how far away it is. That is about a pixel. */
const THINNEST = 0.00085;

/** Makes a material that never gets thinner than a pixel, or a far cord would break up into dots. */
export function neverThin<T extends Material>(material: T, radius: number): T {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      mvPosition.xyz += normalize(transformedNormal) * max(0.0, ${THINNEST.toFixed(6)} * -mvPosition.z / projectionMatrix[1][1] * 1.9 - ${radius.toFixed(5)});
      gl_Position = projectionMatrix * mvPosition;`);
  };
  material.customProgramCacheKey = () => `cord ${radius}`;
  return material;
}

/** A round cord through a row of points, each with a matrix of its own, so it bends like a rope and not like a wire. */
export class Cord {
  readonly mesh: SkinnedMesh;
  private readonly bones: Bone[];

  /** `turns` is how often its picture goes round per metre of `length`. */
  constructor(points: number, length: number, radius: number, material: Material, around = 7) {
    const [position, normal, uv, bone, weight, index]: number[][] = [[], [], [], [], [], []];
    const step = length / (points - 1);
    // Two rings between points, half and half, make the bends round.
    const rings = (points - 1) * 2 + 1;
    for (let i = 0; i < rings; i++) {
      const at = i / 2;
      const low = Math.min(points - 2, Math.floor(at));
      const share = at - low;
      for (let j = 0; j <= around; j++) {
        const turn = (j / around) * 2 * Math.PI;
        const [y, z] = [Math.cos(turn), Math.sin(turn)];
        position.push(at * step, y * radius, z * radius);
        normal.push(0, y, z);
        uv.push((at * step) / (2 * Math.PI * radius), j / around);
        bone.push(low, low + 1, 0, 0);
        weight.push(1 - share, share, 0, 0);
      }
    }
    const n = around + 1;
    for (let i = 0; i < rings - 1; i++) {
      for (let j = 0; j < around; j++) {
        const a = i * n + j;
        index.push(a, a + 1, a + n, a + n, a + 1, a + n + 1);
      }
    }
    const geometry = new BufferGeometry();
    for (const [name, list, size] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['skinWeight', weight, 4]] as const) {
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(list), size));
    }
    geometry.setAttribute('skinIndex', new BufferAttribute(new Uint8Array(bone), 4));
    geometry.setIndex(index);
    this.bones = Array.from({ length: points }, () => new Bone());
    this.mesh = new SkinnedMesh(geometry, material);
    this.mesh.bind(new Skeleton(this.bones, this.bones.map((_, i) => new Matrix4().makeTranslation(-i * step, 0, 0))), new Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  lay(points: readonly Vector3[]): void {
    const [x, y, z] = [new Vector3(), new Vector3(), new Vector3()];
    // Carried along the cord, so it never twists between two points.
    const up = new Vector3(0.1, 1, 0.05).normalize();
    points.forEach((p, i) => {
      x.copy(points[Math.min(points.length - 1, i + 1)]).sub(points[Math.max(0, i - 1)]).normalize();
      y.copy(up).addScaledVector(x, -up.dot(x));
      if (y.lengthSq() < 1e-6) y.set(-x.y, x.x, 0);
      y.normalize();
      up.copy(y);
      this.bones[i].matrixWorld.makeBasis(x, y, z.crossVectors(x, y)).setPosition(p);
    });
  }
}

/** Slopes and dirt of a braided rope: strands that go over and under each other. Red is along, green is round, blue is how clean. */
export function braid(): DataTexture {
  const size = 64;
  const height = (x: number, y: number) => {
    const [a, b] = [((x + y) / size) * 2, ((x - y) / size) * 2].map((v) => ((v % 1) + 1) % 1);
    const over = (Math.floor(((x + y) / size) * 2) + Math.floor(((x - y) / size) * 2)) & 1;
    return over ? Math.sin(a * Math.PI) ** 0.6 * (0.7 + 0.3 * Math.sin(b * Math.PI)) : Math.sin(b * Math.PI) ** 0.6 * (0.7 + 0.3 * Math.sin(a * Math.PI));
  };
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [dx, dy] = [height(x - 1, y) - height(x + 1, y), height(x, y - 1) - height(x, y + 1)];
      const n = new Vector3(dx * 2.2, dy * 2.2, 1).normalize();
      data.set([128 + 127 * n.x, 128 + 127 * n.y, 128 + 127 * n.z, 255], (y * size + x) * 4);
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
