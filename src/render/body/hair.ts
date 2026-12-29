import {
  Bone, BufferAttribute, BufferGeometry, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MathUtils, Matrix4, MeshPhongMaterial,
  Quaternion, Skeleton, SkinnedMesh, Vector3,
} from 'three';
import { BOUNCE } from '../shaders/bounce.ts';
import type { BodyFile } from './bodyFile.ts';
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
  const guides = places.length / (3 * count);
  const fine = rider === 'noa' ? BREAK_END - BASE_END : BODY_END;
  // The wisps on the forehead share the translucent lashes mesh.
  // Some of the loose locks fall in front of the ears, all along the same line. They would look like a painted stroke.
  const stacked = (l: number) => rider === 'maya' && l >= guides - ESCAPES && places[l * count * 3] > middle.x + 0.01;
  const loose = Array.from({ length: ESCAPES }, (_, i) => guides - ESCAPES + i).filter((l) => !stacked(l)).length;
  const cards = rider === 'noa' ? guides : rider === 'maya' ? TEMPLE_END + loose : FLY_END;
  const locks = cards + fine;
  const vertices = locks * knots * 2;
  const position = new BufferAttribute(new Float32Array(vertices * 3), 3);
  const normal = new BufferAttribute(new Int8Array(vertices * 3), 3, true);
  const along = new BufferAttribute(new Int8Array(vertices * 3), 3, true);
  const uv = new BufferAttribute(new Uint16Array(vertices * 2), 2, true);
  const shade = new BufferAttribute(new Uint8Array(vertices * 3), 3, true);
  const bone = new BufferAttribute(new Uint8Array(vertices * 4), 4);
  const weight = new BufferAttribute(new Uint8Array(vertices * 4), 4, true);
  const close = new Uint32Array(locks * (knots - 1) * 6);
  const far = new Uint16Array(BODY_END * (count - 1) * 6);
  let vertex = 0, quad = 0;
  const { path, tones, surface } = groom(body);
  const flat = rider === 'maya' || rider === 'sal';
  const edge = new Vector3();
  const axis = new Vector3();
  let seed = 59;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;

  function pair(p: Vector3, direction: Vector3, out: Vector3, across: Vector3, width: number, tile: number, t: number, brightness: number, exposure: number, coverage = 1) {
    for (const sign of [-1, 1]) {
      edge.copy(p).addScaledVector(across, sign * width);
      position.setXYZ(vertex, edge.x, edge.y, edge.z);
      let alpha = coverage;
      if (rider === 'teo') {
        // Fade the short cut into the neck and sideburns before the cards meet the ears.
        const side = MathUtils.smoothstep(edge.x - middle.x, -0.048, 0.012);
        alpha *= MathUtils.smoothstep(edge.y - middle.y + 0.068 - 0.064 * side, -0.009, 0.012);
      } else if (rider === 'noa') {
        // Fade the bottom curls before they stick out beyond the ear.
        alpha *= 1 - MathUtils.smoothstep(middle.y - edge.y, 0.008, 0.031) * MathUtils.smoothstep(Math.abs(edge.z), 0.073, 0.083);
      }
      edge.copy(out).addScaledVector(across, 0.24 * sign).normalize();
      normal.setXYZ(vertex, edge.x, edge.y, edge.z);
      along.setXYZ(vertex, direction.x, direction.y, direction.z);
      uv.setXY(vertex, (tile + 0.5 + 0.49 * sign) / TILES, t);
      shade.setXYZ(vertex, Math.min(1, brightness * 0.5), exposure, alpha);
      vertex++;
    }
  }

  function join(index: Uint32Array | Uint16Array, at: number, step: number) {
    const b = vertex - 2;
    const a = b - 2 * step;
    index.set([a, a + 1, b, a + 1, b + 1, b], at * 6);
  }

  // Draw the tail and a subset of scalp locks first so the plain ride can stop early.
  const tailCount = rider === 'maya' ? TAIL_LOCKS : 0;
  const stride = flat ? 3 : 2;
  const plain = (tailCount + (BODY_END - tailCount) / stride) * (count - 1);
  let sparse = 0, full = plain;
  for (let lock = 0; lock < guides + fine; lock++) {
    const extra = lock >= guides;
    const startGuide = rider === 'noa' ? BASE_END : 0;
    const l = extra ? lock - guides + startGuide : lock;
    const tail = l < tailCount;
    const coil = rider === 'noa' && l >= BASE_END;
    const wisp = l >= FLY_END;
    const temple = rider === 'maya' && l >= FLY_END && l < TEMPLE_END;
    const escaped = rider === 'maya' && l >= guides - ESCAPES;
    if (wisp && !temple && !escaped && !coil) continue;
    if (stacked(l)) continue;
    const single = l >= BREAK_END && !wisp;
    const tile = temple ? 2 : escaped ? 3 : picture(l, extra, coil, tail, single);
    const width = tail ? 0.94 : flat ? 0.64 : coil ? 0.85 : 0.8;
    const scale = single ? 1.22 : temple ? 0.105 : escaped ? 0.49 : width;
    const base = !extra && !tail && l < BASE_END;
    const wide = WIDTH[tile] * scale * (base ? 0.98 + random() * 0.48 : 0.51 + random() * 0.86);
    const light = random();
    // Let a few silver hairs catch the light without brightening a whole lock.
    const brightness = (single && rider === 'sal' ? 0.43 + 1.62 * light : 0.79 + light * 0.42) * tones[l];
    const layer = extra ? 0.91 : tail ? 0.82 : l < BASE_END ? 0.54 : l < BODY_END ? 0.81 : 1;
    const exposure = (!wisp ? layer : escaped ? 0.74 : 0.66) * (coil ? 0.75 : 1);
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
    // Rounding can pull a lock through the skull at the crown. Seat the
    // underlayer on the actual triangles again before laying wisps over it.
    if (base) {
      for (let k = 1; k < knots; k++) {
        const p = curve[k];
        if (p.y < middle.y) continue;
        const floor = surface(p.clone().sub(middle).normalize(), 0.003 * Math.min(1, k / 4));
        if (p.distanceToSquared(middle) < floor.distanceToSquared(middle)) p.copy(floor);
      }
    }
    const roll = random() * Math.PI;
    if (extra) {
      const root = curve[0];
      const outward = root.clone().sub(middle).normalize();
      const side = new Vector3().crossVectors(outward, curve[2].clone().sub(root)).normalize();
      for (let k = 1; k < knots; k++) {
        const t = k / (knots - 1);
        const point = curve[k];
        if (flat && !tail) {
          const bow = Math.sin(Math.PI * t);
          point.addScaledVector(side, 0.008 * Math.sin(2 * roll + 6 * t) * bow);
          const away = point.clone().sub(middle).normalize();
          point.addScaledVector(away, (0.001 + 0.003 * Math.sin(5 * t + roll * 2)) * bow);
          continue;
        }
        if (coil) point.sub(root).applyAxisAngle(outward, 1.76).add(root);
        else point.addScaledVector(side, Math.sin(4 * t + roll * 2) * (0.002 + 0.004 * t));
        point.addScaledVector(outward, Math.sin(2.6 * t) * (tail ? 0.008 : 0.0015));
      }
    }
    const root = path[start];
    const fringe = !tail && !wisp && (flat || (!coil && root.x > joints.eyeR.x - 0.052 && root.y > joints.eyeR.y));
    const feather = (extra ? 0.014 : flat ? 0.031 : 0.035) * (0.47 + 0.71 * Math.sin(roll));
    const firstRow = temple ? 0.13 : tail ? 0.16 : flat && extra ? 0.12 : 0;
    const lastRow = temple ? 0.85 : flat && !wisp && !tail ? 0.84 : 1;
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
      const rootWidth = 0.1 + 0.9 * Math.sin(Math.min(1, t * 2.8) * 1.57);
      const half = wide * (tail || coil ? 1 : rootWidth) * (1 - 0.86 * t ** 3);
      // Let the scalp show through the bases of locks along the hairline.
      const coverage = fringe ? Math.min(1, p.distanceTo(root) / feather) ** 2 : 1;
      const row = MathUtils.lerp(firstRow, lastRow, t);
      // Shade the lower layers and the damp hair where it tightens into the band.
      const band = rider !== 'maya' || wisp ? 1 : tail ? 0.54 + 0.46 * Math.min(1, t * 4) : 1 - 0.51 * t ** 4;
      const streak = 0.96 + 0.14 * Math.sin(7 * t + roll * 2);
      pair(p, direction, out, across, half, tile, row, brightness * streak, exposure * band, coverage);
      const loose = (temple ? 0.1 : coil ? 0.22 : escaped ? 1 : flat ? 0.06 : l < BASE_END ? 0.14 : 0.67) * t * t;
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
      if (!extra && l < BODY_END && k % 2 === 0) join(far, tail || l % stride === 0 ? sparse++ : full++, 2);
    }
  }

  const portrait = new BufferGeometry().setIndex(new BufferAttribute(close, 1));
  // Keep the underlayer solid. Blend the wisps and outer curls over it so
  // their coverage can drop below a single multisample at the silhouette.
  const dense = (rider === 'noa' ? BODY_END : BASE_END) * (knots - 1) * 6;
  portrait.addGroup(0, dense, 0);
  portrait.addGroup(dense, close.length - dense, 1);
  portrait.setAttribute('position', position);
  portrait.setAttribute('normal', normal);
  portrait.setAttribute('along', along);
  portrait.setAttribute('uv', uv);
  portrait.setAttribute('shade', shade);
  portrait.setAttribute('skinWeight', weight);
  portrait.setAttribute('skinIndex', bone);
  const ride = new BufferGeometry().setIndex(new BufferAttribute(far, 1));
  for (const [key, attribute] of Object.entries(portrait.attributes)) ride.setAttribute(key, attribute);
  return { portrait, ride, plain: plain * 6 };
}

const colour = { maya: '#dfb688', teo: '#583f30', noa: '#302827', sal: '#aaa6a0' };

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
    shader.uniforms.gloss = { value: { maya: 0.115, noa: 0.08, teo: 0.066, sal: 0.088 }[body.rider] };
    shader.vertexShader = 'attribute vec3 along; attribute vec3 shade; varying vec3 vAlong; centroid varying vec3 vShade;\n' + shader.vertexShader
      .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
        vAlong = normalMatrix * mat3(skinMatrix) * along;
        vShade = vec3(2.0 * shade.x, shade.yz);`);
    shader.fragmentShader = 'varying vec3 vAlong; centroid varying vec3 vShade; uniform float wet, gloss;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', `
        vec4 fibre = texture2D(map, vMapUv);
        fibre.rgb /= max(fibre.a, 0.02);
        // When a wet lock is only a pixel across, shade the whole clump.
        float pixel = fwidth(vMapUv.x) * ${TILES}.0;
        float distant = wet * smoothstep(0.19, 0.83, pixel);
        fibre.rgb = mix(fibre.rgb, vec3(0.67, 0.5, 0.53), distant);
        float depth = fibre.r;
        float pigment = fibre.b;
        float root = smoothstep(0.045, 0.54, vMapUv.y + (pigment - 0.5) * 0.14);
        float ao = vShade.y * (0.32 + 0.81 * depth) * (0.59 + 0.41 * root);
        diffuseColor.rgb *= ao * vShade.x * (0.27 + 2.01 * pigment * pigment);
        diffuseColor.rgb *= mix(vec3(0.65, 0.52, 0.44), vec3(1.0), root) * (0.82 - 0.12 * wet);
        // Centroid keeps the shade inside the lock between samples. Where that does nothing, the root still needs a floor.
        float cover = max(0.0, vShade.z);
        fibre.a *= mix(cover, sqrt(cover), wet);
        diffuseColor.a = mix(fibre.a, (1.0 - smoothstep(0.73, 0.96, vMapUv.y)) * sqrt(cover), distant);`)
      .replace('#include <alphatest_fragment>', `
        #ifdef ALPHA_TO_COVERAGE
          if (diffuseColor.a < mix(0.072, 0.19, wet)) discard;
          diffuseColor.a = smoothstep(0.045, 0.91, diffuseColor.a);
        #else
          diffuseColor.a *= mix(0.73, 0.44, smoothstep(0.17, 0.81, pixel));
        #endif`)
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
          vec3 first = normalize(T + (0.065 + 0.29 * (depth - 0.5)) * normal);
          vec3 second = normalize(T - (0.24 + 0.15 * (pigment - 0.5)) * normal);
          float glint = pow(max(0.0, 1.0 - pow2(dot(first, H))), mix(79.0, 31.0, wet));
          float sheen = pow(max(0.0, 1.0 - pow2(dot(second, H))), 12.0);
          float wrap = max(0.0, 0.23 + 0.77 * dot(normal, L));
          float through = pow2(max(0.0, dot(-L, geometryViewDir))) * (1.0 - wrap);
          reflectedLight.directDiffuse = directLight.color * diffuseColor.rgb * (wrap + through * 0.87) * RECIPROCAL_PI;
          // Broad reflection of the sky on the side facing away from the sun.
          vec3 up = viewMatrix[1].xyz;
          vec3 skyHalf = normalize(up + geometryViewDir);
          float scattered = pow(max(0.0, 1.0 - pow2(dot(second, skyHalf))), 9.0);
          vec3 tint = min(vec3(1.0), 0.58 + 3.5 * diffuse);
          float reflection = (0.37 + 0.85 * pigment) * ao * (0.19 + 0.81 * root) * (1.0 - 0.21 * distant);
          reflectedLight.indirectSpecular = skyFill * vec3(0.059, 0.062, 0.074) * tint * scattered * reflection * max(0.0, sky);
          // Light passes through the thin outer hairs, particularly at the silhouette.
          float grazing = pow2(1.0 - abs(dot(normal, geometryViewDir)));
          reflectedLight.directDiffuse += directLight.color * grazing * through * ao * (0.034 + 0.42 * diffuseColor.rgb);
          #if NUM_POINT_LIGHTS > 0
            // A wet lock at grazing incidence catches the moon even on dark hair.
            float rim = grazing * smoothstep(-0.2, 0.6, dot(normal, L));
            reflectedLight.indirectSpecular += 0.20 * skyFill * rim * wet;
          #endif
          reflectedLight.directSpecular = directLight.color * reflection * wrap
            * (glint * gloss * (1.0 + wet) * tint + sheen * diffuseColor.rgb * 0.18);
        #endif`);
  };
  return material;
}

/** Four groups of locks follow the head at different speeds. */
export class Hair {
  readonly mesh: SkinnedMesh;
  private readonly bones = [new Bone(), ...PARTS.map(() => new Bone()), new Bone(), new Bone()];
  private readonly tail = [new Sway(2.55, 0.72), new Sway(1.48, 0.56)];
  private readonly sways = PARTS.map(([, beats, calm]) => new Sway(beats, calm));
  private readonly layers: MeshPhongMaterial[];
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
    const { portrait, ride, plain } = locks(body);
    this.plainCount = plain;
    this.portrait = portrait;
    this.ride = ride;
    const material = hairMaterial(body, this.wet);
    const fine = material.clone();
    fine.onBeforeCompile = material.onBeforeCompile;
    fine.transparent = true;
    fine.forceSinglePass = true;
    fine.depthWrite = false;
    fine.alphaToCoverage = false;
    this.layers = [material, fine];
    this.middle = body.joints.head.clone().lerp(body.joints.crown, 0.5);
    this.mesh = new SkinnedMesh(this.ride, material);
    this.mesh.bind(new Skeleton(this.bones, this.bones.map(() => new Matrix4())), new Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  closeUp(on: boolean): void {
    this.wet.value = on ? 0 : 1;
    this.mesh.material = on ? this.layers : this.layers[0];
    this.mesh.geometry = on ? this.portrait : this.ride;
  }

  dispose(): void {
    // The model disposes the main material and its shared atlas.
    this.mesh.material = this.layers[0];
    this.layers[1].dispose();
    this.portrait.dispose();
    this.ride.dispose();
  }

  /** Keep the whole ponytail and thin the scalp locks. */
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
