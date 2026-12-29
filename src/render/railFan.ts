import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, GLSL3, Mesh, ShaderMaterial, Vector3, type IUniform } from 'three';
import { LAID_OVER } from './film.ts';
import { FAN_FRAGMENT, FAN_VERTEX } from './shaders/drops.ts';

const ROWS = 56;
const ACROSS = 13;

const field = () => new BufferAttribute(new Float32Array(ROWS * ACROSS * 3), 3).setUsage(DynamicDrawUsage);

/** Each row leaves the rail at the same instant. The water nearest the tail stays low. */
export class RailFan {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly start = field();
  private readonly speed = field();
  private readonly launch = field();
  private readonly index = new BufferAttribute(new Uint16Array((ROWS - 1) * (ACROSS - 1) * 6), 1).setUsage(DynamicDrawUsage);
  private readonly side = new Int8Array(ROWS);
  private count = 0;
  private gap = false;

  constructor(uniforms: Record<string, IUniform>) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.start);
    geometry.setAttribute('speed', this.speed);
    geometry.setAttribute('launch', this.launch);
    geometry.setIndex(this.index);
    this.mesh = new Mesh(geometry, new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: FAN_VERTEX, fragmentShader: FAN_FRAGMENT, uniforms,
      side: DoubleSide, forceSinglePass: true, ...LAID_OVER,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.clear();
  }

  clear(): void {
    this.count = 0;
    this.mesh.visible = false;
  }

  release(time: number): void {
    this.gap = true;
    if (time - this.launch.getX(0) > 0.5) this.clear();
  }

  add(time: number, out: number, power: number, point: (u: number, at: Vector3, velocity: Vector3) => void): void {
    const { start, speed, launch, side } = this;
    if (this.count < 2 || launch.getX(0) - launch.getX(ACROSS) > 0.011 || side[0] !== out || this.gap) {
      for (const field of [start, speed, launch]) field.array.copyWithin(ACROSS * 3, 0);
      side.copyWithin(1, 0);
      this.count = Math.min(ROWS, this.count + 1);
    }
    if (this.gap) side[1] = 0;
    this.gap = false;
    side[0] = out;
    const at = new Vector3(), velocity = new Vector3();
    for (let j = 0; j < ACROSS; j++) {
      const u = j / (ACROSS - 1);
      point(u, at, velocity);
      start.setXYZ(j, at.x, at.y, at.z);
      speed.setXYZ(j, velocity.x, velocity.y, velocity.z);
      launch.setXYZ(j, time, u, power);
    }
    start.needsUpdate = speed.needsUpdate = launch.needsUpdate = true;

    let n = 0;
    for (let row = 1; row < this.count; row++) {
      // Never stretch a sheet across a jump or from one rail to the other.
      const k = row * ACROSS;
      if (time - launch.getX(k - ACROSS) > 0.5) break;
      if (side[row] !== side[row - 1] || launch.getX(k - ACROSS) - launch.getX(k) > 0.1) continue;
      for (let a = k; a < k + ACROSS - 1; a++) {
        this.index.array[n++] = a;
        this.index.array[n++] = a + 1;
        this.index.array[n++] = a - ACROSS;
        this.index.array[n++] = a - ACROSS;
        this.index.array[n++] = a + 1;
        this.index.array[n++] = a + 1 - ACROSS;
      }
    }
    this.index.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, n);
    this.mesh.visible = n > 0;
  }
}
