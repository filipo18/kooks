import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, MeshBasicMaterial, type DataTexture } from 'three';
import { restingSpot, type WaveList } from '../sim/waves.ts';
import type { SeaUniforms } from './water.ts';

const POINTS = 170;
const SPACING = 0.3;
const LIFE = 4.2;
/** Across the wake: a pale churned middle with bright edges that spread outwards. */
const COLUMNS = [
  { at: -1.25, light: 0 }, { at: -1, light: 1 }, { at: -0.55, light: 0.3 }, { at: 0, light: 0.6 },
  { at: 0.55, light: 0.3 }, { at: 1, light: 1 }, { at: 1.25, light: 0 },
];

interface Crumb {
  x: number;
  z: number;
  /** Sideways direction. */
  sx: number;
  sz: number;
  age: number;
  width: number;
  strength: number;
  along: number;
}

/** The trail a board leaves: a ribbon of foam that widens and fades. */
export class Wake {
  readonly mesh: Mesh;
  private readonly crumbs: Crumb[] = [];
  private readonly position = new BufferAttribute(new Float32Array(POINTS * COLUMNS.length * 3), 3);
  private readonly colour = new BufferAttribute(new Float32Array(POINTS * COLUMNS.length * 4), 4);
  private readonly uv = new BufferAttribute(new Float32Array(POINTS * COLUMNS.length * 2), 2);
  private readonly spread: number;

  constructor(foam: DataTexture, sea: SeaUniforms, spread = 0.75) {
    this.spread = spread;
    const geometry = new BufferGeometry();
    for (const [name, attribute] of [['position', this.position], ['color', this.colour], ['uv', this.uv]] as const) {
      attribute.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
    }
    const index: number[] = [];
    const n = COLUMNS.length;
    for (let i = 0; i < POINTS - 1; i++) {
      for (let j = 0; j < n - 1; j++) {
        const a = i * n + j;
        index.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
      }
    }
    geometry.setIndex(index);
    const material = new MeshBasicMaterial({ map: foam, vertexColors: true, transparent: true, depthWrite: false, side: 2 });
    sea.lay(material);
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  clear(): void {
    this.crumbs.length = 0;
  }

  /** startX and startZ are where the wake starts. Strength 0 leaves a gap, as in the air. */
  update(dt: number, startX: number, startZ: number, dirX: number, dirZ: number, width: number, strength: number, originX: number, waves: WaveList): void {
    const [x, z] = restingSpot(waves, startX, startZ);
    for (const c of this.crumbs) c.age += dt;
    while (this.crumbs.length && this.crumbs.at(-1)!.age > LIFE) this.crumbs.pop();
    const last = this.crumbs[0];
    const second = this.crumbs[1];
    const size = Math.hypot(dirX, dirZ) || 1;
    const now: Crumb = {
      x, z, sx: -dirZ / size, sz: dirX / size, age: 0, width, strength, along: 0,
    };
    const from = second ?? last;
    now.along = from ? from.along + Math.hypot(x - from.x, z - from.z) : 0;
    // The newest crumb rides along with the board until it is far enough from the one before.
    if (second && Math.hypot(x - second.x, z - second.z) < SPACING) this.crumbs[0] = now;
    else {
      this.crumbs.unshift(now);
      if (this.crumbs.length > POINTS) this.crumbs.pop();
    }

    const n = COLUMNS.length;
    const count = this.crumbs.length;
    for (let i = 0; i < count; i++) {
      const c = this.crumbs[i];
      const half = c.width * 0.5 + this.spread * c.age ** 0.75;
      const fade = c.strength * Math.min(1, c.age * 14 + 0.25) * Math.max(0, 1 - c.age / LIFE) ** 1.4;
      for (let j = 0; j < n; j++) {
        const { at, light } = COLUMNS[j];
        const k = i * n + j;
        this.position.setXYZ(k, c.x + c.sx * half * at - originX, 0.012, c.z + c.sz * half * at);
        // The churned middle dies away sooner than the edges.
        const middle = Math.abs(at) < 0.9 ? Math.max(0, 1 - c.age / (LIFE * 0.6)) : 1;
        this.colour.setXYZW(k, 0.93, 0.98, 0.98, Math.min(1, light * fade * middle));
        this.uv.setXY(k, c.along / 2.6, (at * half) / 2.6);
      }
    }
    this.position.needsUpdate = this.colour.needsUpdate = this.uv.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, Math.max(0, count - 1) * (n - 1) * 6);
  }
}
