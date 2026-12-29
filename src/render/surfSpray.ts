import { BufferAttribute, Color, DynamicDrawUsage, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, Quaternion, ShaderMaterial, Vector3 } from 'three';
import { emptySample } from '../sim/water.ts';
import { LAID_OVER, type Film } from './film.ts';
import type { Motion } from './motion.ts';
import type { Pose } from './pose.ts';
import { RailFan } from './railFan.ts';
import { DROPS_FRAGMENT, DROPS_VERTEX } from './shaders/drops.ts';
import type { SurfSheet } from './surfSheet.ts';
import type { Sky } from './sky.ts';
import type { WaterLook } from './waterLook.ts';

const MOST = 6000;
/** How far from the rider the wave throws spray, m. */
const REACH = 26;

/** Water thrown off the board, the lip and the whitewater. Each drop is thrown once, and the graphics card flies it from there. */
export class SurfSpray {
  readonly fan: RailFan;
  readonly drops: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly from = new InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
  private readonly speed = new InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
  /** When it was thrown, how long it lasts, how big it is and how solid. Negative opacity marks spray close to the board. */
  private readonly kind = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly uniforms;
  private readonly water = emptySample();
  private next = 0;
  private time = 0;
  private owedByBoard = 0;
  private owedByWave = 0;

  constructor(sky: Sky, motion: Motion, film: Film, water?: WaterLook) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = MOST;
    for (const [name, attribute] of [['from', this.from], ['speed', this.speed], ['kind', this.kind]] as const) {
      attribute.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
    }
    this.uniforms = {
      ...sky.uniforms, ...motion.uniforms, ...film.behind, foamTile: water?.uniforms.foamTile ?? { value: null },
      boardSize: water?.uniforms.boardSize ?? { value: new Vector3(0.9, 0.03, 0.24) },
      clock: { value: 0 }, originX: { value: 0 }, tall: { value: 1000 }, eye: { value: new Vector3() }, going: { value: new Vector3() },
      lit: { value: new Color() }, openSky: { value: 1 }, shutter: { value: 0 },
    };
    this.fan = new RailFan(this.uniforms);
    this.drops = new Mesh(geometry, new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: DROPS_VERTEX, fragmentShader: DROPS_FRAGMENT, uniforms: this.uniforms, ...LAID_OVER,
    }));
    this.drops.frustumCulled = false;
  }

  /** Where the drops are seen from. */
  look(eye: Vector3, lit: Color, open: number, blur: boolean): void {
    this.uniforms.lit.value.copy(lit);
    this.uniforms.openSky.value = open;
    this.uniforms.shutter.value = blur ? 0.0025 : 0;
    this.uniforms.eye.value.copy(eye);
  }

  clear(): void {
    this.fan.clear();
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
    if (pose.mode !== 'riding' || pose.clearance > 0.005) {
      this.fan.release(this.time);
      return;
    }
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
    const speed = Math.min(1.2, relative.length() / 9);
    const sweep = Math.min(1, Math.abs(pose.turnRate) / 2.5);
    const load = Math.max(0, Math.min(1.5, pose.load));
    const cut = Math.abs(bank) * (0.54 + 0.80 * sweep) + 0.09 * Math.abs(relative.dot(side));
    const out = bank > 0 ? -1 : 1;
    const high = wave ? Math.max(0, Math.min(1, boardPos[1] / wave.height * 1.65)) : 0;
    const hard = Math.min(1, Math.max(0, cut - 0.12) * speed * (0.6 + 0.45 * load + 0.95 * high * sweep));
    const snap = hard * sweep;
    const crest = snap * high * Math.max(0, -out * side.x * 1.3);
    const { x: half, z: width } = this.uniforms.boardSize.value;
    const centre = new Vector3(...boardPos).addScaledVector(normal, wave ? water.depth + 0.02 : 0.025);
    const jet = 1.4 * speed + 3.5 * hard + 3.2 * crest;
    const lift = 0.92 * speed + 2.9 * hard + 4.4 * snap + 3.9 * crest;
    // The loaded rail cuts in. Water under the hull escapes to the outside of the turn.
    const point = (u: number, at: Vector3, velocity: Vector3) => {
      const back = 0.99 - (0.88 - 0.34 * snap) * u;
      const rail = width * (1 - 0.36 * back ** 2.4);
      at.copy(centre).addScaledVector(nose, -half * back).addScaledVector(side, out * rail * (1 - 2 * Math.min(1, Math.abs(bank) * 1.65)));
      velocity.copy(current).addScaledVector(relative, 0.14 + (0.29 - 0.25 * snap) * u)
        .addScaledVector(side, out * jet * (0.24 + 0.79 * u))
        .addScaledVector(normal, lift * (0.06 + 0.99 * u * u));
      velocity.x -= crest * (3.8 + 5.2 * u);
      velocity.y += hard * (0.25 * Math.sin(87 * this.time + 13 * u) + 0.19 * Math.sin(197 * this.time - 21 * u));
    };
    this.fan.add(this.time, out, hard, point);
    this.owedByBoard += (260 * speed + 2400 * hard) * dt;
    const at = new Vector3(), velocity = new Vector3();
    const scatter = () => Math.random() - 0.5;
    for (; this.owedByBoard >= 1; this.owedByBoard--) {
      const u = Math.sqrt(Math.random());
      point(u, at, velocity);
      velocity.addScaledVector(side, jet * 0.48 * scatter()).addScaledVector(normal, lift * 0.49 * scatter())
        .addScaledVector(nose, 2.4 * scatter());
      const mist = Math.random() < 0.37;
      const life = (0.17 + 0.20 * hard + 0.21 * snap) * (0.65 + 0.6 * Math.random());
      const size = mist ? 0.10 + 0.19 * Math.random() ** 2 : 0.005 + 0.020 * Math.random() ** 2.6;
      this.throwDrop(at.x, at.y, at.z, velocity.x, velocity.y, velocity.z, life, size, mist ? -0.155 : -0.74);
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
