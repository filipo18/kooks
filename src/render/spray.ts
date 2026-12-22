import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Points, PointsMaterial } from 'three';
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { BoardShape } from '../sim/boardShape.ts';
import { waveHeight } from '../sim/waves.ts';
import type { Pose } from './pose.ts';
import { dropTexture } from './textures.ts';

const MOST = 2600;

/** Drops thrown up by the board. How many, and how hard, follows the power the board loses to the water. */
export class Spray {
  readonly points: Points;
  private readonly position = new BufferAttribute(new Float32Array(MOST * 3), 3);
  private readonly colour = new BufferAttribute(new Float32Array(MOST * 4), 4);
  /** x, y, z, three speeds, age, life for each drop, in world space. */
  private readonly drops = new Float64Array(MOST * 8);
  private next = 0;
  private owed = 0;
  private readonly shape: BoardShape;
  private readonly length: number;

  constructor(shape: BoardShape, length: number) {
    this.shape = shape;
    this.length = length;
    const geometry = new BufferGeometry();
    this.position.setUsage(DynamicDrawUsage);
    this.colour.setUsage(DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('color', this.colour);
    this.points = new Points(geometry, new PointsMaterial({
      size: 0.055, map: dropTexture(), vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  private throwDrop(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number): void {
    this.drops.set([x, y, z, vx, vy, vz, 0, life], this.next * 8);
    this.next = (this.next + 1) % MOST;
  }

  update(pose: Pose, dt: number, originX: number): void {
    const kilowatts = pose.splash / 1000;
    // Drops live and die near the board, where the water is as good as one tilted sheet.
    const [bx, , bz] = pose.boardPos;
    const level = waveHeight(pose.sea, bx, bz);
    const tiltX = (waveHeight(pose.sea, bx + 1, bz) - waveHeight(pose.sea, bx - 1, bz)) / 2;
    const tiltZ = (waveHeight(pose.sea, bx, bz + 1) - waveHeight(pose.sea, bx, bz - 1)) / 2;
    if (pose.mode !== 'swimming' && pose.clearance < 0.01 && dt > 0) {
      // Straight running loses about 1 kW, a hard carve 3, and a heavy landing more than 10.
      this.owed += Math.min(48, 0.8 * kilowatts + 3 * Math.max(0, kilowatts - 1.1) ** 1.25) * 60 * dt;
      const turn = new Matrix4().makeRotationFromQuaternion(new Quaternion(...pose.boardRot));
      const hard = Math.min(1, Math.max(0, kilowatts - 0.8) / 5);
      const side = Math.abs(pose.bank) > 0.06 ? Math.sign(pose.bank) : 0;
      while (this.owed >= 1) {
        this.owed--;
        // From the sunken rail in a carve, from both sides otherwise, and mostly near where the board meets the water.
        const rail = side !== 0 && Math.random() < 0.55 + 0.4 * hard ? side : Math.random() < 0.5 ? -1 : 1;
        const s = -0.85 + 1.05 * Math.random();
        const local = new Vector3((s * this.length) / 2, this.shape.bottomHeight(s), rail * this.shape.halfWidth(s)).applyMatrix4(turn);
        const out = new Vector3(0, 0, rail).applyMatrix4(turn).setY(0).normalize();
        // In a carve the water flies off the outside of the turn, away from the rider's lean.
        const away = side !== 0 && hard > 0.15 && Math.random() < 0.7 ? -side * rail : 1;
        const speed = (0.7 + 2.6 * Math.random()) * (0.6 + 1.5 * hard);
        this.throwDrop(
          pose.boardPos[0] + local.x, 0.02 + level + tiltX * local.x + tiltZ * local.z, pose.boardPos[2] + local.z,
          pose.boardVel[0] * (0.25 + 0.35 * Math.random()) + out.x * speed * away + (Math.random() - 0.5) * 0.8,
          (0.5 + 2.4 * Math.random()) * (0.55 + 1.5 * hard),
          pose.boardVel[2] * (0.25 + 0.35 * Math.random()) + out.z * speed * away + (Math.random() - 0.5) * 0.8,
          0.35 + 0.7 * Math.random(),
        );
      }
    }
    const { drops } = this;
    for (let i = 0; i < MOST; i++) {
      const o = i * 8;
      const life = drops[o + 7];
      if (life <= 0) continue;
      drops[o + 6] += dt;
      const left = 1 - drops[o + 6] / life;
      drops[o + 4] -= 9.81 * dt;
      const slow = 1 - 1.4 * dt;
      drops[o + 3] *= slow;
      drops[o + 5] *= slow;
      for (let k = 0; k < 3; k++) drops[o + k] += drops[o + 3 + k] * dt;
      if (left <= 0 || drops[o + 1] < level + tiltX * (drops[o] - bx) + tiltZ * (drops[o + 2] - bz) - 0.02) {
        drops[o + 7] = 0;
        this.colour.setXYZW(i, 1, 1, 1, 0);
        continue;
      }
      this.position.setXYZ(i, drops[o] - originX, drops[o + 1], drops[o + 2]);
      this.colour.setXYZW(i, 0.95, 0.99, 1, Math.min(1, left * 1.6) * 0.85);
    }
    this.position.needsUpdate = this.colour.needsUpdate = true;
  }

  clear(): void {
    this.drops.fill(0);
    for (let i = 0; i < MOST; i++) this.colour.setXYZW(i, 1, 1, 1, 0);
    this.colour.needsUpdate = true;
  }
}
