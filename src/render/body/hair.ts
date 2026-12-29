import {
  Bone, BufferAttribute, BufferGeometry, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Matrix4, MeshPhongMaterial,
  Quaternion, Skeleton, SkinnedMesh, Vector3,
} from 'three';
import { BOUNCE } from '../shaders/bounce.ts';
import type { BodyFile } from './bodyFile.ts';
import { facialHair } from './facialHair.ts';
import { BUNCHES, groom, TEMPLE_END } from './groom.ts';
import { BASE_END, BODY_END, BREAK_END, ESCAPES, FLY_END, HEIGHT, TAIL_LOCKS, TIE, TILE, TILES } from './ponytail.ts';
import type { Skeleton as Pose } from './skeleton.ts';
import { Sway } from './sway.ts';
import { tailClearance } from './tail.ts';

/** The parts of the hair that move by themselves: which way from the middle of the head, how often a second, and how calmly. */
const PARTS: [Vector3, number, number][] = [
  [new Vector3(0.2, 1, 0), 3.4, 0.35], [new Vector3(-1, 0, 0), 2.6, 0.3], [new Vector3(0, 0, -1), 3, 0.32], [new Vector3(0, 0, 1), 2.8, 0.32],
];
/** How far the tips may move, m. */
const MOST = 0.009;
/** Air at this speed pushes the hair as hard as its own weight, m/s. */
const BLOWN = 11;

/** Half width of each kind of lock in the atlas, m. */
const WIDTH = [0.013, 0.0066, 0.0057, 0.0049, 0.0029, 0.00063, 0.0043];

function picture(l: number, extra: boolean, coil: boolean, tail: boolean, single: boolean) {
  if (extra) return coil ? 3 : 4;
  if (single) return 5;
  if (l >= FLY_END) return 4;
  if (tail) return l < 30 ? 0 : l < 65 ? 2 : 3;
  if (l < BASE_END) return 0;
  if (coil) return 6;
  return l < BODY_END ? 1 + l % 2 : 3;
}

/** One mesh and one set of bones for all layers, with fewer triangles in the water. */
function locks(body: BodyFile) {
  const { hair: { knots: count, places }, joints, rider } = body;
  const middle = joints.scalp;
  const knots = 2 * count - 1;
  const tufts = facialHair(body);
  const guides = places.length / (3 * count);
  const fine = rider === 'noa' ? BREAK_END - BASE_END : BODY_END;
  const babyStart = rider === 'maya' ? TEMPLE_END : FLY_END;
  const baby = rider === 'noa' ? 0 : guides - babyStart - (rider === 'maya' ? ESCAPES : 0);
  const locks = guides + fine + baby;
  const vertices = locks * knots * 2 + 4 * tufts.length;
  const position = new BufferAttribute(new Float32Array(vertices * 3), 3);
  const normal = new BufferAttribute(new Int8Array(vertices * 3), 3, true);
  const along = new BufferAttribute(new Int8Array(vertices * 3), 3, true);
  const uv = new BufferAttribute(new Uint16Array(vertices * 2), 2, true);
  const shade = new BufferAttribute(new Uint8Array(vertices * 3), 3, true);
  const bone = new BufferAttribute(new Uint8Array(vertices * 4), 4);
  const weight = new BufferAttribute(new Uint8Array(vertices * 4), 4, true);
  const close = new Uint32Array((locks * (knots - 1) + tufts.length) * 6);
  const far = new Uint16Array(BODY_END * (count - 1) * 6);
  let vertex = 0, quad = 0;
  const path = groom(body);
  const edge = new Vector3();
  const axis = new Vector3();
  let seed = 59;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;

  function pair(p: Vector3, direction: Vector3, out: Vector3, across: Vector3, width: number, tile: number, t: number, brightness: number, exposure: number, coverage = 1) {
    for (const sign of [-1, 1]) {
      edge.copy(p).addScaledVector(across, sign * width);
      position.setXYZ(vertex, edge.x, edge.y, edge.z);
      edge.copy(out).addScaledVector(across, 0.21 * sign).normalize();
      normal.setXYZ(vertex, edge.x, edge.y, edge.z);
      along.setXYZ(vertex, direction.x, direction.y, direction.z);
      uv.setXY(vertex, (tile + 0.5 + 0.49 * sign) / TILES, t);
      shade.setXYZ(vertex, brightness * 0.5, exposure, coverage);
      vertex++;
    }
  }

  function join(index: Uint32Array | Uint16Array, at: number, step: number) {
    const b = vertex - 2;
    const a = b - 2 * step;
    index.set([a, a + 1, b, a + 1, b + 1, b], at * 6);
  }

  // Draw the tail and alternating scalp locks first so the plain ride can stop early.
  const tailCount = rider === 'maya' ? TAIL_LOCKS : 0;
  const plain = (tailCount + (BODY_END - tailCount) / 2) * (count - 1);
  let sparse = 0, full = plain;
  for (let lock = 0; lock < locks; lock++) {
    const extra = lock >= guides;
    const hairline = lock >= guides + fine;
    const startGuide = hairline ? babyStart - fine : rider === 'noa' ? BASE_END : 0;
    const l = extra ? lock - guides + startGuide : lock;
    const tail = l < tailCount;
    const coil = rider === 'noa' && l >= BASE_END;
    const wisp = l >= FLY_END;
    const temple = rider === 'maya' && l >= FLY_END && l < TEMPLE_END;
    const escaped = rider === 'maya' && l >= guides - ESCAPES;
    const single = l >= BREAK_END && !wisp;
    const tile = escaped ? 2 : picture(l, extra, coil, tail, single);
    const wide = WIDTH[tile] * (temple ? 0.57 : escaped ? 0.45 : 1) * (0.59 + random() * 0.76);
    const brightness = (0.68 + random() * 0.63) * (single ? 1.14 : 1);
    const layer = extra ? 0.94 : tail ? 0.82 : l < BASE_END ? 0.45 : l < BODY_END ? 0.8 : 1;
    const exposure = !wisp ? layer : temple ? 0.31 : escaped ? 0.69 : 0.42;
    const start = l * count;
    const tip = path[start + count - 1].clone().sub(middle).normalize();
    const near = PARTS.map(([way], i) => [Math.max(0.01, way.clone().normalize().dot(tip)), i] as const).sort((a, b) => b[0] - a[0]);
    const share = near[0][0] / (near[0][0] + near[1][0]);
    // Round the corners, keeping enough of the bend to hold a small curl.
    const curve = Array.from({ length: knots }, (_, k) => {
      const j = start + Math.floor(k / 2);
      const p = path[j].clone();
      if (k === 0 || k === knots - 1) return p;
      if (k % 2) return p.lerp(path[j + 1], 0.5);
      return p.multiplyScalar(0.75).addScaledVector(path[j - 1], 0.125).addScaledVector(path[j + 1], 0.125);
    });
    const roll = random() * Math.PI;
    if (extra) {
      const root = curve[0];
      const outward = root.clone().sub(middle).normalize();
      const side = new Vector3().crossVectors(outward, curve[2].clone().sub(root)).normalize();
      // Neighbouring baby hairs spread along the skin, then turn into the longer locks.
      if (hairline) root.addScaledVector(side, Math.cos(roll) * 0.006);
      for (let k = 1; k < knots; k++) {
        const t = k / (knots - 1);
        const point = curve[k];
        if (hairline) {
          point.addScaledVector(side, 0.006 * Math.cos(roll + t * 1.7)).lerp(root, 0.1 + 0.33 * Math.sin(roll));
          point.addScaledVector(outward, 0.0014 * Math.sin(Math.PI * t));
          continue;
        }
        if (coil) point.sub(root).applyAxisAngle(outward, 1.76).multiplyScalar(0.94).add(root);
        else point.addScaledVector(side, Math.sin(4 * t + roll * 2) * (0.004 + 0.004 * t));
        point.addScaledVector(outward, Math.sin(2.6 * t) * (tail ? 0.008 : 0.0015));
      }
    }
    const root = path[start];
    const fringe = !tail && !coil && root.x > joints.eyeR.x - 0.042 && root.y > joints.eyeR.y;
    const feather = (wisp ? 0.008 : 0.016) * (0.63 + 0.52 * Math.sin(roll));
    const across = new Vector3();
    const pivot = tail ? 0.48 + 0.13 * Math.cos(l % BUNCHES) : 0;
    for (let k = 0; k < knots; k++) {
      const t = k / (knots - 1);
      const p = curve[k];
      const direction = curve[Math.min(k + 1, knots - 1)].clone().sub(curve[Math.max(k - 1, 0)]).normalize();
      const out = p.clone().sub(middle).normalize();
      if (tail) out.set(Math.cos(roll), Math.cos(roll), Math.sin(2 * roll)).normalize();
      axis.crossVectors(direction, out).normalize();
      if (tail || coil) {
        // Keep the card from flipping as its direction crosses the outward normal.
        if (k === 0) across.copy(axis).applyAxisAngle(direction, roll);
        else across.addScaledVector(direction, -across.dot(direction)).normalize();
      } else {
        if (across.dot(axis) < 0) axis.negate();
        across.copy(axis);
      }
      const rootWidth = 0.23 + 0.77 * Math.sin(Math.min(1, t * 3.1) * 1.57);
      const half = wide * (tail || coil ? 1 : rootWidth) * (1 - 0.86 * t ** 3);
      // Let the scalp show through the bases of locks along the hairline.
      const coverage = fringe ? Math.min(1, p.distanceTo(root) / feather) ** 2 : 1;
      pair(p, direction, out, across, half, tile, tail ? 0.12 + 0.88 * t : t, brightness, exposure, coverage);
      const loose = (temple ? 0.1 : coil ? 0.22 : escaped ? 1 : l < BASE_END ? 0.14 : 0.67) * t * t;
      for (let i = vertex - 2; i < vertex; i++) {
        if (tail) {
          const root = Math.max(0, 1 - t / pivot);
          const end = Math.max(0, (t - pivot) / (1 - pivot));
          bone.setXYZW(i, 0, PARTS.length + 1, PARTS.length + 2, 0);
          weight.setXYZW(i, root, 1 - root - end, end, 0);
        } else {
          bone.setXYZW(i, 0, near[0][1] + 1, near[1][1] + 1, 0);
          const moving = Math.round(loose * 255);
          const first = Math.round(moving * share);
          weight.array.set([255 - moving, first, moving - first, 0], i * 4);
        }
      }
      if (!k) continue;
      join(close, quad++, 1);
      if (!extra && l < BODY_END && k % 2 === 0) join(far, tail || l % 2 === 0 ? sparse++ : full++, 2);
    }
  }

  for (const { root, end, out, width } of tufts) {
    const direction = end.clone().sub(root).normalize();
    const across = new Vector3().crossVectors(direction, out).normalize();
    const brightness = rider === 'sal' ? 0.34 + 0.44 * random() : 0.9 + random() * 0.43;
    pair(root, direction, out, across, width, 7, 0, brightness, 0.87);
    pair(end, direction, out, across, width * 0.68, 7, 1, brightness, 0.87);
    for (let i = vertex - 4; i < vertex; i++) weight.setX(i, 1);
    join(close, quad++, 1);
  }

  const portrait = new BufferGeometry().setIndex(new BufferAttribute(close, 1));
  portrait.setAttribute('position', position);
  portrait.setAttribute('normal', normal);
  portrait.setAttribute('along', along);
  portrait.setAttribute('uv', uv);
  portrait.setAttribute('shade', shade);
  portrait.setAttribute('skinWeight', weight);
  portrait.setAttribute('skinIndex', bone);
  const ride = new BufferGeometry().setIndex(new BufferAttribute(far, 1));
  for (const [key, attribute] of Object.entries(portrait.attributes)) ride.setAttribute(key, attribute);
  // The beard is only drawn up close. Move its short strip of points without
  // allocating a full set of face shapes for the thousands of scalp hairs.
  const start = (vertices - 4 * tufts.length) * 3;
  const rest = position.array.slice(start);
  const last = body.full.morphAttributes.position!.map(() => 0);
  const beard = (shapes: number[]) => {
    if (!tufts.length || shapes.every((value, i) => value === last[i])) return;
    const shift = new Vector3();
    tufts.forEach(({ shifts }, i) => {
      shift.set(0, 0, 0);
      shapes.forEach((value, j) => shift.addScaledVector(shifts[j], value));
      for (let k = i * 12; k < i * 12 + 12; k += 3) {
        position.setXYZ((start + k) / 3, rest[k] + shift.x, rest[k + 1] + shift.y, rest[k + 2] + shift.z);
      }
    });
    shapes.forEach((value, i) => last[i] = value);
    position.addUpdateRange(start, rest.length);
    position.needsUpdate = true;
  };
  return { portrait, ride, beard, plain: plain * 6 };
}

const colour = { maya: '#e7c894', teo: '#583f30', noa: '#302827', sal: '#aaa6a0' };

function hairMaterial(body: BodyFile, wet: { value: number }) {
  const map = new DataTexture(body.hair.strands ?? null, TILE * TILES, HEIGHT);
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  const material = new MeshPhongMaterial({
    color: colour[body.rider], map, alphaTest: 0.18, alphaToCoverage: true, side: DoubleSide,
  });
  material.addEventListener('dispose', () => map.dispose());
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wet = wet;
    shader.vertexShader = 'attribute vec3 along; attribute vec3 shade; varying vec3 vAlong; varying vec3 vShade;\n' + shader.vertexShader
      .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
        vAlong = normalMatrix * mat3(skinMatrix) * along;
        vShade = vec3(2.0 * shade.x, shade.yz);`);
    shader.fragmentShader = 'varying vec3 vAlong; varying vec3 vShade; uniform float wet;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', `
        vec4 fibre = texture2D(map, vMapUv);
        fibre.rgb /= max(fibre.a, 0.02);
        // When a wet lock is only a pixel across, shade the whole clump.
        float distant = wet * smoothstep(0.19, 0.83, fwidth(vMapUv.x) * ${TILES}.0);
        fibre.rgb = mix(fibre.rgb, vec3(0.67, 0.5, 0.53), distant);
        float depth = fibre.r;
        float pigment = fibre.b;
        float root = smoothstep(0.035, 0.55, vMapUv.y);
        float ao = vShade.y * (0.32 + 0.84 * depth) * (0.41 + 0.59 * root);
        diffuseColor.rgb *= ao * vShade.x * (0.32 + 1.94 * pigment * pigment);
        diffuseColor.rgb *= mix(vec3(0.56, 0.42, 0.34), vec3(1.0), root) * (0.86 - 0.29 * wet);
        fibre.a *= mix(vShade.z, 1.0, wet);
        diffuseColor.a = mix(fibre.a, 1.0 - smoothstep(0.73, 0.96, vMapUv.y), distant);`)
      .replace('#include <alphatest_fragment>', `
        if (diffuseColor.a < mix(0.072, 0.19, wet)) discard;
        diffuseColor.a = smoothstep(0.02, 0.8, diffuseColor.a);`)
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        ${BOUNCE}
        float sky = inverseTransformDirection(normal, viewMatrix).y;
        reflectedLight.indirectDiffuse = diffuseColor.rgb * skyFill * mix(vec3(0.34, 0.29, 0.27), vec3(0.61, 0.69, 0.82), 0.5 + 0.5 * sky);
        #if NUM_DIR_LIGHTS == 1
          vec3 L = directLight.direction;
          vec3 H = normalize(L + geometryViewDir);
          vec3 T = normalize(vAlong + (fibre.g - 0.5) * 0.32 * cross(vAlong, normal));
          // Two shifted Kajiya-Kay lobes. The deeper reflection takes the strand colour.
          vec3 first = normalize(T + (0.10 + 0.21 * (depth - 0.5)) * normal);
          vec3 second = normalize(T - (0.24 + 0.15 * (pigment - 0.5)) * normal);
          float glint = pow(max(0.0, 1.0 - pow2(dot(first, H))), mix(39.0, 76.0, wet));
          float sheen = pow(max(0.0, 1.0 - pow2(dot(second, H))), 12.0);
          float wrap = max(0.0, 0.23 + 0.77 * dot(normal, L));
          float through = pow2(max(0.0, dot(-L, geometryViewDir))) * (1.0 - wrap);
          reflectedLight.directDiffuse = directLight.color * diffuseColor.rgb * (wrap + through * 0.87) * RECIPROCAL_PI;
          // Broad reflection of the sky on the side facing away from the sun.
          vec3 up = viewMatrix[1].xyz;
          vec3 skyHalf = normalize(up + geometryViewDir);
          float scattered = pow(max(0.0, 1.0 - pow2(dot(second, skyHalf))), 9.0);
          float reflection = ao * root * (1.0 - 0.73 * distant);
          reflectedLight.indirectSpecular = skyFill * vec3(0.038, 0.046, 0.058) * scattered * reflection * max(0.0, sky);
          #if NUM_POINT_LIGHTS > 0
            // A wet lock at grazing incidence catches the moon even on dark hair.
            float rim = pow2(1.0 - abs(dot(normal, geometryViewDir))) * smoothstep(-0.2, 0.6, dot(normal, L));
            reflectedLight.indirectSpecular += 0.20 * skyFill * rim * wet;
          #endif
          reflectedLight.directSpecular = directLight.color * reflection * wrap
            * (glint * (0.052 + wet * 0.045) + sheen * diffuseColor.rgb * 0.18);
        #endif`);
  };
  return material;
}

/** Four groups of locks follow the head at different speeds. */
export class Hair {
  readonly mesh: SkinnedMesh;
  readonly beard: (shapes: number[]) => void;
  private readonly bones = [new Bone(), ...PARTS.map(() => new Bone()), new Bone(), new Bone()];
  private readonly tail = [new Sway(2.55, 0.72), new Sway(1.48, 0.56)];
  private readonly sways = PARTS.map(([, beats, calm]) => new Sway(beats, calm));
  private readonly portrait: BufferGeometry;
  private readonly ride: BufferGeometry;
  private readonly wet = { value: 1 };
  private readonly middle: Vector3;
  private readonly last = new Vector3();
  private readonly speed = new Vector3();
  private readonly pose?: Pose;
  private readonly plainCount: number;

  constructor(body: BodyFile, pose: Pose) {
    if (body.rider === 'maya') this.pose = pose;
    const { portrait, ride, plain, beard } = locks(body);
    this.beard = beard;
    this.plainCount = plain;
    this.portrait = portrait;
    this.ride = ride;
    const material = hairMaterial(body, this.wet);
    this.middle = body.joints.head.clone().lerp(body.joints.crown, 0.5);
    this.mesh = new SkinnedMesh(this.ride, material);
    this.mesh.bind(new Skeleton(this.bones, this.bones.map(() => new Matrix4())), new Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  closeUp(on: boolean): void {
    this.wet.value = on ? 0 : 1;
    this.mesh.geometry = on ? this.portrait : this.ride;
  }

  dispose(): void {
    this.portrait.dispose();
    this.ride.dispose();
  }

  /** Keep the whole ponytail and alternate scalp locks. */
  plain(on: boolean): void {
    this.ride.setDrawRange(0, on ? this.plainCount : Infinity);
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
    if (this.pose) {
      // Swing about the tie. The ends follow the crown more slowly than the roots.
      const tie = new Vector3(...TIE).applyMatrix4(head);
      const clear = tailClearance(this.pose, tie);
      const down = new Vector3(-0.32, -1, 0).normalize().applyQuaternion(turn);
      const wind = this.speed.clone().multiplyScalar(-0.12).clampLength(0, 1.4);
      wind.y -= 1 - 0.72 * Math.min(1, (fast / BLOWN) ** 2);
      this.tail.forEach((sway, i) => {
        const target = down.clone().lerp(wind, 0.39 + 0.41 * i);
        const direction = clear(sway.follow(target, dt, push.clone().multiplyScalar(1.4 + 0.6 * i)).clone().normalize());
        const swing = new Quaternion().setFromUnitVectors(down, direction);
        const bone = this.bones[PARTS.length + 1 + i];
        bone.matrixWorld.makeRotationFromQuaternion(swing.multiply(turn));
        bone.matrixWorld.setPosition(tie.clone().sub(new Vector3(...TIE).applyQuaternion(swing)));
      });
    }
    this.sways.forEach((sway, i) => {
      const by = sway.follow(goal, dt, push).clone().clampLength(0, MOST);
      // Never into the head.
      const out = PARTS[i][0].clone().normalize().applyQuaternion(turn);
      by.addScaledVector(out, Math.max(0, -by.dot(out)) * 0.85);
      this.bones[i + 1].matrixWorld.copy(head).setPosition(new Vector3().setFromMatrixPosition(head).add(by));
    });
  }
}
