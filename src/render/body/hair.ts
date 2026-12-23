import {
  Bone, BufferAttribute, BufferGeometry, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Matrix4, MeshPhysicalMaterial, Quaternion, RGBAFormat, Skeleton,
  SkinnedMesh, Vector3,
} from 'three';
import type { BodyFile } from './bodyFile.ts';
import { TAIL_LOCKS, TIE } from './ponytail.ts';
import { Sway } from './sway.ts';

/** Half the width of a lock at its widest, and how far its middle stands up, m. */
const WIDE = 0.0105;
const ROUND = 0.0028;
/** The parts of the hair that move by themselves: which way from the middle of the head, how often a second, and how calmly. */
const PARTS: [Vector3, number, number][] = [
  [new Vector3(0.2, 1, 0), 3.4, 0.35], [new Vector3(-1, 0, 0), 2.6, 0.3], [new Vector3(0, 0, -1), 3, 0.32], [new Vector3(0, 0, 1), 2.8, 0.32],
];
/** How far the tips may move, m. */
const MOST = 0.009;
/** Air at this speed pushes the hair as hard as its own weight, m/s. */
const BLOWN = 11;

/** Strands with gaps between them that grow towards the tip: slopes across, how bright, and what is there at all. */
function strands(): DataTexture {
  const [w, h] = [64, 128];
  let seed = 5;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rows = Array.from({ length: w }, () => next());
  const height = (x: number) => 0.6 * Math.abs(Math.sin(x * 0.42)) + 0.5 * rows[((x % w) + w) % w];
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = y / (h - 1);
      const from = Math.abs((x + 0.5) / w - 0.5) * 2;
      const ends = 0.55 + 0.45 * rows[(x >> 2) * 3 % w];
      const there = from < 1 - 0.55 * t * t && t < ends;
      const o = (y * w + x) * 4;
      data[o] = 128 + 90 * Math.max(-1, Math.min(1, height(x - 1) - height(x + 1)));
      data[o + 1] = 128;
      data[o + 2] = 90 + 165 * rows[(x * 7) % w];
      data[o + 3] = there ? 255 : 0;
    }
  }
  const texture = new DataTexture(data, w, h, RGBAFormat);
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** A bent strip for each lock, three points across. Points move more with their part of the hair the nearer the tip they are. */
function locks({ hair: { knots, places }, joints }: BodyFile): BufferGeometry {
  const many = places.length / 3 / knots;
  const middle = joints.head.clone().lerp(joints.crown, 0.5);
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const bone: number[] = [];
  const weight: number[] = [];
  const index: number[] = [];
  const at = (i: number) => new Vector3().fromArray(places, i * 3);
  for (let l = 0; l < many; l++) {
    const tail = l < TAIL_LOCKS;
    const wide = WIDE * (0.7 + 0.6 * ((l * 0.618) % 1));
    const tip = at((l + 1) * knots - 1).sub(middle).normalize();
    // The two nearest parts share the lock.
    const near = PARTS.map(([way], i) => [Math.max(0.01, way.clone().normalize().dot(tip)), i] as const).sort((a, b) => b[0] - a[0]);
    const share = near[0][0] / (near[0][0] + near[1][0]);
    for (let k = 0; k < knots; k++) {
      const i = l * knots + k;
      const p = at(i);
      const along = at(Math.min(i + 1, l * knots + knots - 1)).sub(at(Math.max(i - 1, l * knots))).normalize();
      const out = p.clone().sub(middle).normalize();
      if (tail) out.set(Math.cos(l * 2.4), Math.cos(l * 2.4), Math.sin(l * 2.4));
      out.addScaledVector(along, -out.dot(along)).normalize();
      const across = new Vector3().crossVectors(along, out);
      const t = k / (knots - 1);
      // Lift each lock clear of the scalp without moving the root.
      const crest = Math.min(1, Math.max(0, (p.y - middle.y) / 0.06));
      const lift = 0.003 + 0.005 * crest * (0.5 + 0.5 * ((l * 0.76) % 1));
      p.addScaledVector(out, lift * Math.sin(t * 2.45));
      const half = wide * (0.2 + 0.8 * Math.sin(Math.min(1, t * 2) * 1.57)) * (1 - 0.6 * t * t);
      const loose = 0.85 * t * t;
      for (const c of [-1, 0, 1]) {
        position.push(...p.clone().addScaledVector(across, c * half).addScaledVector(out, c === 0 ? ROUND * (1 - 0.6 * t) : 0).toArray());
        normal.push(...out.clone().addScaledVector(across, 0.75 * c).normalize().toArray());
        uv.push((c + 1) / 2, t);
        if (tail) {
          const root = Math.max(0, 1 - 2 * t);
          const end = Math.max(0, 2 * t - 1);
          bone.push(0, PARTS.length + 1, PARTS.length + 2, 0);
          weight.push(root, 1 - root - end, end, 0);
          continue;
        }
        bone.push(0, near[0][1] + 1, near[1][1] + 1, 0);
        weight.push(1 - loose, loose * share, loose * (1 - share), 0);
      }
      if (k === 0) continue;
      const b = i * 3;
      for (const c of [0, 1]) index.push(b - 3 + c, b - 2 + c, b + c, b - 2 + c, b + 1 + c, b + c);
    }
  }
  const geometry = new BufferGeometry();
  for (const [name, list, size] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['skinWeight', weight, 4]] as const) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(list), size));
  }
  geometry.setAttribute('skinIndex', new BufferAttribute(new Uint8Array(bone), 4));
  return geometry.setIndex(index);
}

let shared: { geometry: BufferGeometry; material: MeshPhysicalMaterial } | null = null;

function make(body: BodyFile) {
  const picture = strands();
  const material = new MeshPhysicalMaterial({ color: '#ffdf99', roughness: 0.45, specularIntensity: 0.52, normalMap: picture, map: picture, alphaTest: 0.5, side: DoubleSide });
  // The one picture holds slopes, brightness and gaps, so it has to be read as such.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', 'vec4 lock = texture2D(map, vMapUv);\ndiffuseColor.rgb *= (0.35 + 0.95 * lock.b) * mix(vec3(0.36, 0.24, 0.16), vec3(1.0, 1.04, 1.3), smoothstep(0.0, 0.65, vMapUv.y));\ndiffuseColor.a = lock.a;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * mix(0.7, 1.2, lock.b);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + tbn[0] * (lock.r * 2.0 - 1.0) * 0.8);');
  };
  return { geometry: locks(body), material };
}

/** Wet hair. It hangs on the head, and four parts of it come after the head with weights of their own. */
export class Hair {
  readonly mesh: SkinnedMesh;
  private readonly bones = [new Bone(), ...PARTS.map(() => new Bone()), new Bone(), new Bone()];
  private readonly tail = [new Sway(2.8, 0.65), new Sway(1.9, 0.55)];
  private readonly sways = PARTS.map(([, beats, calm]) => new Sway(beats, calm));
  private readonly half: BufferGeometry;
  private readonly middle: Vector3;
  private readonly last = new Vector3();
  private readonly speed = new Vector3();

  constructor(body: BodyFile) {
    shared ??= make(body);
    this.middle = body.joints.head.clone().lerp(body.joints.crown, 0.5);
    this.mesh = new SkinnedMesh(shared.geometry, shared.material);
    this.half = shared.geometry.clone();
    this.half.setDrawRange(0, Math.floor(shared.geometry.index!.count / 6) * 3);
    this.mesh.bind(new Skeleton(this.bones, this.bones.map(() => new Matrix4())), new Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  /** Keep the whole ponytail and a random sample of the scalp locks. */
  plain(on: boolean): void {
    this.mesh.geometry = on ? this.half : shared!.geometry;
  }

  /** `middle` and `place` are the middle of the body in the picture and in the world. */
  follow(head: Matrix4, middle: Vector3, place: ArrayLike<number>, fresh: boolean, dt: number): void {
    const now = this.middle.clone().applyMatrix4(head).sub(middle).add(new Vector3(place[0], place[1], place[2]));
    const push = new Vector3();
    if (fresh) {
      this.speed.set(0, 0, 0);
      for (const sway of [...this.sways, ...this.tail]) sway.cut();
    } else if (dt > 1e-4) {
      const speed = now.clone().sub(this.last).divideScalar(dt);
      push.copy(this.speed).sub(speed).divideScalar(Math.max(dt, 1 / 60)).clampLength(0, 40).multiplyScalar(0.8);
      this.speed.lerp(speed, 1 - Math.exp(-dt / 0.04));
    }
    this.last.copy(now);
    // The air pushes it back, and a head on its side lets it hang.
    const fast = this.speed.length();
    const goal = this.speed.clone().multiplyScalar(-0.012 * Math.min(2, fast / BLOWN));
    const turn = new Quaternion().setFromRotationMatrix(head);
    const up = new Vector3(0, 1, 0).applyQuaternion(turn);
    goal.addScaledVector(up, 0.02).add(new Vector3(0, -0.02, 0));
    this.bones[0].matrixWorld.copy(head);
    // Swing about the tie. The ends follow the crown more slowly than the roots.
    const tie = new Vector3(...TIE).applyMatrix4(head);
    const down = new Vector3(-0.32, -1, 0).normalize().applyQuaternion(turn);
    const wind = this.speed.clone().multiplyScalar(-0.08).clampLength(0, 1.2);
    wind.y -= 1;
    this.tail.forEach((sway, i) => {
      const target = down.clone().lerp(wind, 0.43 + 0.28 * i);
      const direction = sway.follow(target, dt, push).clone().normalize();
      const swing = new Quaternion().setFromUnitVectors(down, direction);
      const bone = this.bones[PARTS.length + 1 + i];
      bone.matrixWorld.makeRotationFromQuaternion(swing.multiply(turn));
      bone.matrixWorld.setPosition(tie.clone().sub(new Vector3(...TIE).applyQuaternion(swing)));
    });
    this.sways.forEach((sway, i) => {
      const by = sway.follow(goal, dt, push).clone().clampLength(0, MOST);
      // Never into the head.
      const out = PARTS[i][0].clone().normalize().applyQuaternion(turn);
      by.addScaledVector(out, Math.max(0, -by.dot(out)) * 0.85);
      this.bones[i + 1].matrixWorld.copy(head).setPosition(new Vector3().setFromMatrixPosition(head).add(by));
    });
  }
}
