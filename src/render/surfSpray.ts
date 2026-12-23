import { BufferAttribute, DynamicDrawUsage, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, Quaternion, ShaderMaterial, Vector3 } from 'three';
import { emptySample } from '../sim/water.ts';
import { LAID_OVER, type Film } from './film.ts';
import type { Motion } from './motion.ts';
import type { Pose } from './pose.ts';
import { DROPS_FRAGMENT, DROPS_VERTEX } from './shaders/drops.ts';
import type { SurfSheet } from './surfSheet.ts';
import type { Sky } from './sky.ts';

const MOST = 6000;
/** How far from the rider the wave throws spray, m. */
const REACH = 26;

/** Water thrown off the board, the lip and the whitewater. Each drop is thrown once, and the graphics card flies it from there. */
export class SurfSpray {
  readonly drops: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly from = new InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
  private readonly speed = new InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
  /** When it was thrown, how long it lasts, how big it is and how solid. */
  private readonly kind = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly uniforms;
  private readonly water = emptySample();
  private next = 0;
  private time = 0;
  private owedByBoard = 0;
  private owedByWave = 0;

  constructor(sky: Sky, motion: Motion, film: Film) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = MOST;
    for (const [name, attribute] of [['from', this.from], ['speed', this.speed], ['kind', this.kind]] as const) {
      attribute.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
    }
    this.uniforms = { ...sky.uniforms, ...motion.uniforms, ...film.behind, clock: { value: 0 }, originX: { value: 0 }, tall: { value: 1000 }, eye: { value: new Vector3() }, going: { value: new Vector3() } };
    this.drops = new Mesh(geometry, new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: DROPS_VERTEX, fragmentShader: DROPS_FRAGMENT, uniforms: this.uniforms, ...LAID_OVER,
    }));
    this.drops.frustumCulled = false;
  }

  /** Where the drops are seen from. */
  look(eye: Vector3): void {
    this.uniforms.eye.value.copy(eye);
  }

  clear(): void {
    this.kind.array.fill(0);
    this.kind.clearUpdateRanges();
    this.kind.addUpdateRange(0, MOST * 4);
    this.kind.needsUpdate = true;
    this.time = 1;
    this.owedByBoard = this.owedByWave = 0;
  }

  private throwDrop(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, solid: number): void {
    const i = this.next;
    this.from.setXYZ(i, x, y, z);
    this.speed.setXYZ(i, vx, vy, vz);
    this.kind.setXYZW(i, this.time, life, size, solid);
    this.next = (i + 1) % MOST;
  }

  update(pose: Pose, sheet: SurfSheet | null, dt: number, originX: number, pixelsTall: number): void {
    this.time += dt;
    const { uniforms } = this;
    uniforms.clock.value = this.time;
    uniforms.originX.value = originX;
    uniforms.tall.value = pixelsTall;
    uniforms.going.value.set(pose.boardVel[0], 0, pose.boardVel[2]);
    if (dt <= 0) return;
    const first = this.next;
    this.offBoard(pose, dt);
    if (sheet) this.offWave(pose, sheet, dt);
    this.send(first, this.next);
  }

  /** Hands the graphics card the new drops and nothing else. */
  private send(first: number, end: number): void {
    if (first === end) return;
    for (const attribute of [this.from, this.speed, this.kind]) {
      const each = attribute.itemSize;
      if (first < end) attribute.addUpdateRange(first * each, (end - first) * each);
      else {
        attribute.addUpdateRange(first * each, (MOST - first) * each);
        if (end > 0) attribute.addUpdateRange(0, end * each);
      }
      attribute.needsUpdate = true;
    }
  }

  /** A fan off the rail. The wave can be doing positive work on the board through a turn, so
   * measure how fast the rail cuts across the water, even when no energy is lost overall. */
  private offBoard(pose: Pose, dt: number): void {
    if (pose.mode !== 'riding' || pose.clearance > 0.005) return;
    const { boardPos, boardVel, wave } = pose;
    const { water } = this;
    if (wave) wave.sample(...boardPos, pose.time, water);
    const normal = wave ? new Vector3(...water.normal).normalize() : new Vector3(0, 1, 0);
    const current = wave ? new Vector3(...water.velocity) : new Vector3();
    const relative = new Vector3(...boardVel).sub(current);
    const turn = new Matrix4().makeRotationFromQuaternion(new Quaternion(...pose.boardRot));
    const nose = new Vector3().setFromMatrixColumn(turn, 0).projectOnPlane(normal).normalize();
    const side = new Vector3().crossVectors(nose, normal);
    const bank = -new Vector3().setFromMatrixColumn(turn, 2).dot(normal);
    const cross = relative.dot(side);
    const speed = Math.min(1, relative.length() / 8);
    const cut = Math.abs(bank) * speed + Math.abs(cross) * 0.12;
    const load = Math.max(0, Math.min(1.5, pose.load));
    // A quick change of heading sweeps the loaded tail through the water.
    const sweep = Math.min(1, Math.abs(pose.turnRate) / 3);
    const snap = sweep * Math.min(1, Math.abs(bank) * speed * load);
    const hard = Math.min(1, Math.max(0, cut - 0.12) * (0.45 + 0.3 * load) + 0.5 * snap);
    this.owedByBoard += (320 * speed + 2400 * hard) * dt;
    const centre = new Vector3(...boardPos).addScaledVector(normal, wave ? water.depth + 0.035 : 0.025);
    const at = new Vector3(), velocity = new Vector3();
    for (; this.owedByBoard >= 1; this.owedByBoard--) {
      const out = Math.abs(bank) > 0.15 ? -Math.sign(bank) : Math.random() < 0.5 ? 1 : -1;
      const back = 0.8 - (0.56 - 0.34 * snap) * Math.random();
      at.copy(centre).addScaledVector(nose, -back).addScaledVector(side, out * 0.16);
      // The top of the fan rises more steeply, then falls behind under drag.
      const height = Math.random();
      const jet = (0.55 + 0.85 * Math.random() - 0.36 * snap * height) * (1.3 * speed + 3.8 * hard);
      const lift = (0.35 + height) * (0.9 * speed + 2.8 * hard + 2.4 * snap);
      velocity.copy(current).addScaledVector(relative, 0.15 + (0.36 - 0.2 * snap) * Math.random())
        .addScaledVector(side, out * jet).addScaledVector(normal, lift);
      const mist = Math.random() < 0.28;
      this.throwDrop(at.x, at.y, at.z, velocity.x, velocity.y, velocity.z, mist ? 0.20 + 0.18 * Math.random() : 0.25 + 0.45 * Math.random() + 0.2 * hard,
        mist ? 0.12 + (0.04 + 0.14 * hard) * Math.random() : 0.014 + 0.02 * Math.random(), mist ? 0.15 : 0.86);
    }
  }

  /** Size and how solid: mostly small bright drops, with some wide faint puffs between them. */
  private dropOrMist(): [number, number] {
    return Math.random() < 0.7 ? [0.018 + 0.03 * Math.random(), 0.85] : [0.2 + 0.4 * Math.random(), 0.1];
  }

  /** Off the tip of the lip, up from where it lands, and off the front of the whitewater. */
  private offWave(pose: Pose, sheet: SurfSheet, dt: number): void {
    this.owedByWave += 3000 * dt;
    const { wave, table } = sheet;
    const { time } = pose;
    const crest = wave.crestX(time);
    const c = wave.speed;
    const here = pose.boardPos[2];
    const [first, last] = [sheet.lips.findIndex((tip) => tip >= 0), sheet.lips.findLastIndex((tip) => tip >= 0)];
    const zOf = (row: number) => wave.breakZ(time) + (table.from + row * table.spacing) * wave.side;
    for (; this.owedByWave >= 1; this.owedByWave--) {
      // Half of it where the lip is, which is short, and the rest anywhere near.
      const z = first >= 0 && Math.random() < 0.5 ? zOf(first + Math.random() * (last - first)) : here + (Math.random() * 2 - 1) * REACH;
      if (Math.abs(z - here) > REACH) continue;
      const row = sheet.row(z, time);
      const spread = () => Math.random() - 0.5;
      const tip = sheet.lips[Math.round(row)];
      if (tip >= 0) {
        const [x, y] = [crest + sheet.read(row, tip, 0), sheet.read(row, tip, 1)];
        if (y < 0.35) this.throwDrop(x + 0.3 * spread(), 0.05, z, c * (0.85 + 0.5 * Math.random()), 0.6 + 3.2 * Math.random(), 1.8 * spread(), 0.35 + 0.5 * Math.random(), ...this.dropOrMist());
        else this.throwDrop(x + 0.1 * spread(), y + 0.1 * spread(), z, c + 1.5 * Math.random(), 0.4 + 1.2 * spread(), 0.8 * spread(), 0.25 + 0.3 * Math.random(), 0.02 + 0.03 * Math.random(), 0.8);
        continue;
      }
      const front = sheet.fronts[Math.round(row)];
      if (front < 0 || Math.random() < 0.55) continue;
      const column = Math.min(table.columns - 1, front + Math.random() * 0.12 * table.columns);
      const at = Math.floor(column);
      this.throwDrop(crest + sheet.read(row, at, 0), sheet.read(row, at, 1) + 0.05, z, c * (0.75 + 0.5 * Math.random()), 0.6 + 2.4 * Math.random(), 1.6 * spread(), 0.4 + 0.5 * Math.random(), ...this.dropOrMist());
    }
  }
}
