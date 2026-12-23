import { BufferAttribute, BufferGeometry, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Vector3 } from 'three';
import { emptySample } from '../sim/water.ts';
import type { BodyFile } from './body/bodyFile.ts';
import type { Skeleton } from './body/skeleton.ts';
import { PLUG } from './boardMesh.ts';
import { braid, Cord, neverThin } from './cord.ts';
import type { Pose } from './pose.ts';
import type { Ground } from './rider.ts';

const POINTS = 26;
/** A six foot leash, m. */
const LONG = 1.8;
const THICK = 0.0035;
/** Height of the cuff over the ankle, how tall it is, and how far it stands off the leg, m. */
const CUFF_UP = 0.045;
const CUFF_TALL = 0.055;
const CUFF_OFF = 0.0055;
const STEP = 1 / 120;
/** Water takes up most of the cord's speed, air hardly any, 1/s. */
const WATER_DRAG = 9;
const AIR_DRAG = 0.6;
/** Half the board's width near the tail, and the height of its deck there, m. */
const TAIL_WIDE = 0.19;
const DECK = 0.03;

/** A band that fits the leg: as far out as the leg is in each direction, plus a little. */
function cuffShape(body: BodyFile): BufferGeometry {
  const foot = body.joints.footR;
  const way = body.joints.kneeR.clone().sub(foot).normalize();
  const ahead = new Vector3(1, 0, 0).addScaledVector(way, -way.x).normalize();
  const right = new Vector3().crossVectors(ahead, way);
  const place = body.full.getAttribute('position');
  const many = 28;
  const far = new Float32Array(many);
  const p = new Vector3();
  for (let i = 0; i < place.count; i++) {
    p.fromBufferAttribute(place, i).sub(foot);
    const up = p.dot(way);
    if (up < CUFF_UP - 0.015 || up > CUFF_UP + CUFF_TALL + 0.015 || p.length() > 0.2) continue;
    const [a, b] = [p.dot(ahead), p.dot(right)];
    const slot = Math.round(((Math.atan2(b, a) / (2 * Math.PI) + 1) % 1) * many) % many;
    far[slot] = Math.max(far[slot], Math.hypot(a, b));
  }
  const round = Array.from(far, (r, i) => Math.max(r, (far[(i + many - 1) % many] + far[(i + 1) % many]) / 2, 0.025) + CUFF_OFF);
  // Inside edge, outside with rounded lips, inside edge.
  const profile: [number, number][] = [[0.002, -0.006], [0, -0.001], [0.006, 0.0005], [0.5 * CUFF_TALL, 0.001], [CUFF_TALL - 0.006, 0.0005], [CUFF_TALL, -0.001], [CUFF_TALL - 0.002, -0.006]];
  const [position, uv, index]: number[][] = [[], [], []];
  for (let i = 0; i <= many; i++) {
    const turn = (i / many) * 2 * Math.PI;
    // The strap overlaps itself on the outside of the leg.
    const lap = 0.003 * Math.max(0, 1 - Math.abs(i / many - 0.3) / 0.07) ** 0.3;
    for (const [up, out] of profile) {
      const r = round[i % many] + out + lap;
      position.push(...foot.clone().addScaledVector(way, CUFF_UP + up).addScaledVector(ahead, r * Math.cos(turn)).addScaledVector(right, r * Math.sin(turn)).toArray());
      uv.push(i / many, up / CUFF_TALL);
    }
  }
  const n = profile.length;
  for (let i = 0; i < many; i++) for (let j = 0; j < n - 1; j++) {
    const a = i * n + j;
    index.push(a, a + 1, a + n, a + n, a + 1, a + n + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The leash from the board's tail to the back ankle. It falls, floats and drags behind by itself, and never pulls on anything. */
export class Leash {
  readonly group = new Group();
  private readonly cord: Cord;
  private readonly cuff: Mesh;
  private readonly points = Array.from({ length: POINTS }, () => new Vector3());
  /** The same points a step ago. */
  private readonly before = Array.from({ length: POINTS }, () => new Vector3());
  private readonly water = emptySample();
  private readonly last = new Vector3();
  private spare = 0;

  constructor(body: BodyFile) {
    this.cord = new Cord(POINTS, LONG, THICK, neverThin(new MeshPhysicalMaterial({ color: '#f07a45', roughness: 0.22, clearcoat: 0.5, clearcoatRoughness: 0.1 }), THICK));
    const weave = braid();
    weave.repeat.set(18, 3);
    const strap = new MeshStandardMaterial({ color: '#15181a', roughness: 0.72, normalMap: weave });
    strap.addEventListener('dispose', () => weave.dispose());
    strap.normalScale.setScalar(0.35);
    this.cuff = new Mesh(cuffShape(body), strap);
    this.cuff.castShadow = this.cuff.receiveShadow = true;
    this.cuff.matrixAutoUpdate = false;
    this.group.add(this.cord.mesh, this.cuff);
  }

  follow(skeleton: Skeleton, ground: Ground, pose: Pose, fresh: boolean, dt: number): void {
    const { points, before } = this;
    const { nose, top, side, board } = ground;
    const turn = skeleton.turn('shin2R');
    const shin = skeleton.at('shin2R', 'footR');
    const from = skeleton.joints.footR.clone().applyQuaternion(turn).negate().add(shin);
    this.cuff.matrix.compose(from, turn, new Vector3(1, 1, 1));
    this.cuff.matrixWorldNeedsUpdate = true;
    const ankle = shin.clone().add(new Vector3(-0.052, CUFF_UP + 0.02, 0.015).applyQuaternion(turn)).sub(board);
    const plug = nose.clone().multiplyScalar(PLUG).addScaledVector(top, DECK);

    // Points are kept from the board, so the world going by is a stream past them.
    const now = new Vector3(...pose.boardPos);
    const moved = now.clone().sub(this.last);
    this.last.copy(now);
    if (fresh || moved.length() > 3) {
      points.forEach((p, i) => {
        const t = i / (POINTS - 1);
        p.lerpVectors(plug, ankle, t).addScaledVector(nose, -0.75 * Math.sin(t * Math.PI));
        before[i].copy(p);
      });
      moved.set(0, 0, 0);
      this.spare = 0;
    }
    this.spare = Math.min(0.1, this.spare + dt);
    const steps = Math.floor(this.spare / STEP);
    this.spare -= steps * STEP;
    // The stream is only felt through drag: a point left alone falls behind at the speed of the water.
    const air = new Vector3(...pose.boardVel).negate();
    // Sample at the tail. Banking the board must not lift the water beneath the leash.
    const { water } = this;
    pose.wave?.sample(now.x + plug.x, now.y + plug.y, now.z + plug.z, pose.time, water);
    const normal = pose.wave ? new Vector3(...water.normal) : top;
    const stream = pose.wave ? new Vector3(...water.velocity).add(air) : air;
    const surface = pose.wave ? plug.dot(normal) + water.depth : 0;
    const part = LONG / (POINTS - 1);
    // When the board is further off than it is long, it stretches. It is soft rubber.
    const long = Math.max(part, (plug.distanceTo(ankle) / (POINTS - 1)) * 1.001);
    const v = new Vector3();
    const local = new Vector3();
    for (let s = 0; s < steps; s++) {
      for (let i = 1; i < POINTS - 1; i++) {
        const p = points[i];
        v.copy(p).sub(before[i]).divideScalar(STEP);
        const wet = p.dot(normal) < surface + 0.02;
        const drag = 1 - Math.exp(-(wet ? WATER_DRAG : AIR_DRAG) * STEP);
        v.lerp(wet ? stream : air, drag);
        v.y -= (wet ? 0.5 : 9.81) * STEP;
        before[i].copy(p);
        p.addScaledVector(v.clampLength(0, 14), STEP);
      }
      for (let pass = 0; pass < 14; pass++) {
        points[0].copy(plug);
        points[POINTS - 1].copy(ankle);
        for (let i = 0; i < POINTS - 1; i++) {
          const [a, b] = [points[i], points[i + 1]];
          v.copy(b).sub(a);
          const far = v.length() || 1e-6;
          const [wa, wb] = [i === 0 ? 0 : 1, i === POINTS - 2 ? 0 : 1];
          v.multiplyScalar((far - long) / far / Math.max(1, wa + wb));
          a.addScaledVector(v, wa);
          b.addScaledVector(v, -wb);
        }
        // Rubber that thick doesn't fold: two points that are two apart keep their distance.
        for (let i = 0; i < POINTS - 2; i++) {
          const [a, b] = [points[i], points[i + 2]];
          v.copy(b).sub(a);
          const far = v.length() || 1e-6;
          if (far > 1.9 * long) continue;
          v.multiplyScalar((0.18 * (far - 1.9 * long)) / far);
          if (i > 0) a.add(v);
          if (i < POINTS - 3) b.sub(v);
        }
      }
      // It lies on the deck, and on the water around and behind the board.
      for (let i = 1; i < POINTS - 1; i++) {
        const p = points[i];
        local.set(p.dot(nose), p.dot(top), p.dot(side));
        const onBoard = Math.abs(local.z) < TAIL_WIDE && local.x > -0.9 && local.x < 0.8;
        const depth = onBoard ? DECK + 0.03 * local.x * local.x - local.y : surface - 0.03 - p.dot(normal);
        if (depth > 0 && depth < 0.25) p.addScaledVector(onBoard ? top : normal, depth * (onBoard ? 1 : 0.3));
      }
    }
    points[0].copy(plug);
    points[POINTS - 1].copy(ankle);
    this.cord.lay(points.map((p) => p.clone().add(board)));
  }
}
