import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Matrix4, Points, Quaternion, ShaderMaterial, Vector3 } from 'three';
import type { Pose } from './pose.ts';
import type { SurfSheet } from './surfSheet.ts';

const MOST = 6000;
/** How far from the rider the wave throws spray, m. */
const REACH = 26;

/** Water thrown off the board, the lip and the whitewater. Each drop is thrown once, and the graphics card flies it from there. */
export class SurfSpray {
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  private readonly from = new BufferAttribute(new Float32Array(MOST * 3), 3);
  private readonly speed = new BufferAttribute(new Float32Array(MOST * 3), 3);
  /** When it was thrown, how long it lasts, how big it is and how solid. */
  private readonly kind = new BufferAttribute(new Float32Array(MOST * 4), 4);
  private next = 0;
  private time = 0;
  private owedByBoard = 0;
  private owedByWave = 0;

  constructor() {
    const geometry = new BufferGeometry();
    for (const [name, attribute] of [['position', this.from], ['speed', this.speed], ['kind', this.kind]] as const) {
      attribute.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
    }
    this.points = new Points(geometry, new ShaderMaterial({
      uniforms: { time: { value: 0 }, originX: { value: 0 }, tall: { value: 1000 } },
      vertexShader: `
        attribute vec3 speed;
        attribute vec4 kind;
        uniform float time;
        uniform float originX;
        uniform float tall;
        varying float vSolid;
        void main() {
          float age = time - kind.x;
          float left = 1.0 - age / max(kind.y, 0.001);
          vSolid = kind.w * min(1.0, 2.0 * left) * min(1.0, age * 30.0 + 0.3);
          // Air slows fine drops: speed dies away as exp(-drag * age).
          const float drag = 1.3;
          float gone = (1.0 - exp(-drag * age)) / drag;
          vec3 at = position + speed * gone;
          at.x -= originX;
          at.y -= 9.81 * (age - gone) / drag;
          vec4 seen = modelViewMatrix * vec4(at, 1.0);
          gl_Position = left > 0.0 && age >= 0.0 ? projectionMatrix * seen : vec4(0.0, 0.0, 2.0, 1.0);
          gl_PointSize = min(90.0, tall * kind.z * (1.0 + 2.2 * age * step(0.1, kind.z)) * projectionMatrix[1][1] / max(0.3, -seen.z));
          // Too close to the lens it is only a blur in the way.
          vSolid *= smoothstep(1.0, 3.5, -seen.z);
        }`,
      fragmentShader: `
        varying float vSolid;
        void main() {
          float off = length(gl_PointCoord - 0.5) * 2.0;
          float solid = vSolid * (1.0 - smoothstep(0.35, 1.0, off));
          if (solid < 0.01) discard;
          gl_FragColor = vec4(0.93, 0.97, 0.98, solid);
        }`,
      transparent: true, depthWrite: false,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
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

  update(pose: Pose, sheet: SurfSheet, dt: number, originX: number, pixelsTall: number): void {
    this.time += dt;
    const { uniforms } = this.points.material;
    uniforms.time.value = this.time;
    uniforms.originX.value = originX;
    uniforms.tall.value = pixelsTall / 2;
    if (dt <= 0) return;
    const first = this.next;
    this.offBoard(pose, dt);
    this.offWave(pose, sheet, dt);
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

  /** Off the outside of the board in a turn, in a fan that grows with the power lost to the water. */
  private offBoard(pose: Pose, dt: number): void {
    if (pose.mode !== 'riding' || pose.clearance > 0.02) return;
    const kilowatts = pose.splash / 1000;
    const hard = Math.min(1, Math.max(0, kilowatts - 0.9) / 4);
    this.owedByBoard += (40 + 60 * Math.min(1, kilowatts) + 2200 * hard) * dt;
    const turn = new Matrix4().makeRotationFromQuaternion(new Quaternion(...pose.boardRot));
    const nose = new Vector3().setFromMatrixColumn(turn, 0);
    const top = new Vector3().setFromMatrixColumn(turn, 1);
    const side = new Vector3().setFromMatrixColumn(turn, 2);
    const into = Math.abs(pose.bank) > 0.08 ? Math.sign(pose.bank) : 0;
    const { boardVel: v, boardPos: p } = pose;
    for (; this.owedByBoard >= 1; this.owedByBoard--) {
      // The sunken rail pushes water out under the board, away from the middle of the turn.
      const rail = into || (Math.random() < 0.5 ? 1 : -1);
      const out = into ? -into : rail;
      const s = -0.75 + 0.75 * Math.random() ** 1.5;
      const at = [0, 1, 2].map((k) => p[k] + s * nose.getComponent(k) + (into ? 0.12 * out : 0.2 * rail) * side.getComponent(k) + 0.02 * top.getComponent(k));
      const quick = (0.4 + Math.random()) * (0.7 + 4.2 * hard);
      const lift = (0.3 + Math.random()) * (0.7 + 2.4 * hard);
      const kept = 0.15 + 0.4 * Math.random();
      const speed = [0, 1, 2].map((k) => kept * v[k] + quick * out * side.getComponent(k) + (Math.random() - 0.5) * 0.9);
      const fine = Math.random();
      this.throwDrop(at[0], at[1], at[2], speed[0], speed[1] + lift, speed[2], 0.35 + 0.65 * Math.random(), fine < 0.85 ? 0.018 + 0.028 * Math.random() : 0.12 + 0.25 * hard * Math.random(), fine < 0.85 ? 0.85 : 0.13);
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
