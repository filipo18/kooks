import {
  Bone, BufferAttribute, BufferGeometry, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Matrix4, MeshPhysicalMaterial, Quaternion, RGBAFormat, Skeleton,
  SkinnedMesh, Vector3,
} from 'three';
import type { BodyFile } from './bodyFile.ts';
import { TAIL_LOCKS, TIE, WISPS } from './ponytail.ts';
import { Sway } from './sway.ts';

/** Half the width of a lock at its widest, m. */
const WIDE = 0.0052;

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
  const [w, h] = [128, 256];
  let seed = 5;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const data = new Uint8Array(w * h * 4);
  // Paint slightly wandering fibres with independent starts and frayed ends.
  for (let i = 0; i < 80; i++) {
    const centre = 0.08 + 0.84 * next();
    const phase = next() * 6.28;
    const start = next() ** 2 * 0.19;
    const end = 0.72 + 0.28 * next() - 0.18 * Math.abs(centre - 0.5);
    const light = 122 + 126 * next();
    const width = 0.85 + next() * 1.15;
    for (let y = Math.floor(start * h); y < end * h; y++) {
      const t = y / h;
      const taper = Math.min(1, (end - t) * 9, (t - start) * 15);
      const x = w * (centre + (0.021 + t * 0.048) * Math.sin(phase + 5.3 * t));
      for (let u = Math.floor(x) - 2; u <= Math.ceil(x) + 2; u++) {
        const d = (u - x) / width;
        if (Math.abs(d) >= 1 || taper <= 0) continue;
        const alpha = Math.min(1, (1 - Math.abs(d)) * 1.8) * taper;
        const o = 4 * (y * w + u);
        if (alpha * 255 <= data[o + 3]) continue;
        data[o] = 128 + 86 * d;
        data[o + 1] = 128;
        data[o + 2] = light;
        data[o + 3] = 255 * alpha;
      }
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

/** A bent strip for each lock, two points across. Points move more with their part of the hair the nearer the tip they are. */
function locks({ hair: { knots: count, places }, joints, rider }: BodyFile): BufferGeometry {
  const sources = places.length / 3 / count;
  const many = sources + Math.floor((sources - WISPS) * (rider === 'noa' ? 1 : 0.5));
  const knots = 2 * count - 1;
  const middle = joints.scalp;
  const vertices = many * knots * 2;
  const position = new BufferAttribute(new Float32Array(vertices * 3), 3);
  const normal = new BufferAttribute(new Float32Array(vertices * 3), 3);
  const uv = new BufferAttribute(new Float32Array(vertices * 2), 2);
  const bone = new BufferAttribute(new Uint8Array(vertices * 4), 4);
  const weight = new BufferAttribute(new Float32Array(vertices * 4), 4);
  const index = new Uint32Array(many * (knots - 1) * 6);
  const path = Array.from({ length: sources * count }, (_, i) => new Vector3().fromArray(places, i * 3));
  // A finer strand separates from the lock as it grows. Wind another curl
  // around the same axis for the particularly tight coils.
  for (let l = sources; l < many; l++) {
    const start = (l - sources) * count;
    const root = path[start];
    const axis = root.clone().sub(middle).normalize();
    const drift = new Vector3(Math.sin(l * 4.13), Math.cos(l), Math.cos(l * 2.71));
    for (let k = 0; k < count; k++) {
      const t = k / (count - 1);
      const p = path[start + k].clone();
      if (rider === 'noa') p.sub(root).applyAxisAngle(axis, 1.65).multiplyScalar(0.94).add(root);
      path.push(p.addScaledVector(drift, Math.min(1, t * 3) * (0.002 + 0.004 * Math.sin(t * 4 + l))));
    }
  }
  // A quadratic spline rounds each corner without taking the curl out.
  const at = (i: number) => {
    const k = i % knots;
    const j = Math.floor(i / knots) * count + Math.floor(k / 2);
    const p = path[j].clone();
    if (k === 0 || k === knots - 1) return p;
    if (k % 2) return p.lerp(path[j + 1], 0.5);
    return p.multiplyScalar(0.75).addScaledVector(path[j - 1], 0.125).addScaledVector(path[j + 1], 0.125);
  };
  const edge = new Vector3();
  let vertex = 0;
  for (let l = 0; l < many; l++) {
    const fine = l >= sources;
    const tail = rider === 'maya' && l % sources < TAIL_LOCKS;
    const wisp = !fine && l >= sources - WISPS;
    const breadth = wisp ? 0.075 : rider === 'noa' ? 0.44 : tail ? 1.7 : 1;
    const wide = WIDE * (0.4 + 0.96 * ((l * 0.618) % 1)) * breadth * (fine ? 0.52 : 1);
    const tip = at((l + 1) * knots - 1).sub(middle).normalize();
    // The two nearest parts share the lock.
    const near = PARTS.map(([way], i) => [Math.max(0.01, way.clone().normalize().dot(tip)), i] as const).sort((a, b) => b[0] - a[0]);
    const share = near[0][0] / (near[0][0] + near[1][0]);
    for (let k = 0; k < knots; k++) {
      const i = l * knots + k;
      const p = at(i);
      if (tail) {
        // Bury the roots under the tie, then arc gently down towards the back.
        p.x += 0.026 * (1 - Math.min(1, k / 6)) ** 2;
        p.y -= 0.018 * Math.sin(Math.PI * Math.min(1, k / 10));
      }
      const along = at(Math.min(i + 1, l * knots + knots - 1)).sub(at(Math.max(i - 1, l * knots))).normalize();
      const out = p.clone().sub(middle).normalize();
      if (tail) out.set(Math.cos(l * 2.4), Math.cos(l * 2.4), Math.sin(l * 2.4));
      out.addScaledVector(along, -out.dot(along)).normalize();
      const across = new Vector3().crossVectors(along, out);
      const t = k / (knots - 1);
      const half = wide * (tail ? 1 : 0.21 + 0.79 * Math.sin(Math.min(1, t * 3.1) * 1.57)) * (1 - 0.87 * t ** 3);
      const loose = (rider === 'noa' ? 0.25 : 0.67) * t * t;
      for (const c of [-1, 1]) {
        const v = vertex++;
        edge.copy(p).addScaledVector(across, c * half).toArray(position.array, 3 * v);
        edge.copy(p).sub(middle).normalize().lerp(out, tail ? 1 : 0.25).addScaledVector(across, 0.28 * c).normalize().toArray(normal.array, 3 * v);
        uv.setXY(v, (c * (l % 2 ? -1 : 1) + 1) / 2, tail ? 0.18 + 0.82 * t : wisp ? 0.32 * t : t);
        if (tail) {
          const root = Math.max(0, 1 - 2 * t);
          const end = Math.max(0, 2 * t - 1);
          bone.setXYZW(v, 0, PARTS.length + 1, PARTS.length + 2, 0);
          weight.setXYZW(v, root, 1 - root - end, end, 0);
          continue;
        }
        bone.setXYZW(v, 0, near[0][1] + 1, near[1][1] + 1, 0);
        weight.setXYZW(v, 1 - loose, loose * share, loose * (1 - share), 0);
      }
      if (k === 0) continue;
      const b = i * 2;
      index.set([b - 2, b - 1, b, b - 1, b + 1, b], 6 * (i - l - 1));
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
  geometry.setAttribute('uv', uv);
  geometry.setAttribute('skinWeight', weight);
  geometry.setAttribute('skinIndex', bone);
  return geometry.setIndex(new BufferAttribute(index, 1));
}

const colour = { maya: '#ffe2a1', teo: '#633f2c', noa: '#2d211f', sal: '#b7b2b1' };

function make(body: BodyFile) {
  const picture = strands();
  const material = new MeshPhysicalMaterial({
    color: colour[body.rider], roughness: 0.45, specularIntensity: 0.55, normalMap: picture,
    map: picture, alphaTest: 0.23, alphaToCoverage: true, side: DoubleSide,
  });
  material.addEventListener('dispose', () => picture.dispose());
  // The one picture holds slopes, brightness and gaps, so it has to be read as such.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', 'vec4 lock = texture2D(map, vMapUv);\ndiffuseColor.rgb *= (0.22 + 1.03 * lock.b * lock.b) * mix(vec3(0.27, 0.205, 0.175), vec3(1.0, 1.0, 1.1), smoothstep(0.05, 0.49, vMapUv.y));\ndiffuseColor.a = lock.a;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * mix(0.7, 1.2, lock.b);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse += material.diffuseColor * vec3(0.2, 0.17, 0.155);`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + tbn[0] * (lock.r * 2.0 - 1.0) * 0.46);');
  };
  return { geometry: locks(body), material };
}

/** Wet hair. It hangs on the head, and four parts of it come after the head with weights of their own. */
export class Hair {
  readonly mesh: SkinnedMesh;
  private readonly bones = [new Bone(), ...PARTS.map(() => new Bone()), new Bone(), new Bone()];
  private readonly tail = [new Sway(2.8, 0.65), new Sway(1.9, 0.55)];
  private readonly sways = PARTS.map(([, beats, calm]) => new Sway(beats, calm));
  private readonly portrait: BufferGeometry;
  private readonly ride = new BufferGeometry();
  private readonly middle: Vector3;
  private readonly last = new Vector3();
  private readonly speed = new Vector3();

  constructor(body: BodyFile) {
    const { geometry, material } = make(body);
    this.portrait = geometry;
    // At riding distance keep the whole ponytail and the main locks, joining
    // alternate knots. Both drawings share the same vertices and bones.
    for (const [key, attribute] of Object.entries(geometry.attributes)) this.ride.setAttribute(key, attribute);
    const { knots, places } = body.hair;
    const locks = places.length / (3 * knots) - WISPS;
    const index = new Uint16Array(locks * (knots - 1) * 6);
    for (let l = 0; l < locks; l++) for (let k = 0; k < knots - 1; k++) {
      const a = 2 * l * (2 * knots - 1) + 4 * k;
      index.set([a, a + 1, a + 4, a + 1, a + 5, a + 4], (l * (knots - 1) + k) * 6);
    }
    this.ride.setIndex(new BufferAttribute(index, 1));
    this.middle = body.joints.head.clone().lerp(body.joints.crown, 0.5);
    this.mesh = new SkinnedMesh(this.ride, material);
    this.mesh.bind(new Skeleton(this.bones, this.bones.map(() => new Matrix4())), new Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  closeUp(on: boolean): void {
    this.mesh.geometry = on ? this.portrait : this.ride;
  }

  dispose(): void {
    this.portrait.dispose();
    this.ride.dispose();
  }

  /** Keep the whole ponytail and a random sample of the scalp locks. */
  plain(on: boolean): void {
    this.ride.setDrawRange(0, on ? Math.floor(this.ride.index!.count / 6) * 3 : Infinity);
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
