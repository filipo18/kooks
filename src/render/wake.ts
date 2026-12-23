import {
  BufferAttribute, BufferGeometry, CustomBlending, DynamicDrawUsage, LinearFilter, MaxEquation, Mesh, OneFactor, OrthographicCamera, Scene, ShaderMaterial,
  UnsignedByteType, Vector2, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { restingSpot, type WaveList } from '../sim/waves.ts';

const POINTS = 170;
const SPACING = 0.3;
const LIFE = 4.2;
/** The picture all wakes are drawn into: metres each way, and pixels. */
const WIDE = 120;
const PIXELS = 1024;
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
}

/** The trail a board leaves on the sea: a ribbon of foam that widens and fades, laid out where the water rests. */
export class Wake {
  readonly mesh: Mesh;
  private readonly crumbs: Crumb[] = [];
  private readonly position = new BufferAttribute(new Float32Array(POINTS * COLUMNS.length * 3), 3);
  /** How smooth the water is there, and how foamy. */
  private readonly mark = new BufferAttribute(new Float32Array(POINTS * COLUMNS.length * 2), 2);
  private readonly spread: number;

  constructor(spread = 0.75) {
    this.spread = spread;
    const geometry = new BufferGeometry();
    for (const [name, attribute] of [['position', this.position], ['mark', this.mark]] as const) {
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
    this.mesh = new Mesh(geometry);
    this.mesh.frustumCulled = false;
  }

  clear(): void {
    this.crumbs.length = 0;
  }

  /** startX and startZ are where the wake starts. Strength 0 leaves a gap, as in the air. */
  update(dt: number, startX: number, startZ: number, dirX: number, dirZ: number, width: number, strength: number, originX: number, waves: WaveList): void {
    const [x, z] = restingSpot(waves, startX, startZ);
    for (const c of this.crumbs) c.age += dt;
    while (this.crumbs.length && this.crumbs.at(-1)!.age > LIFE) this.crumbs.pop();
    const second = this.crumbs[1];
    const size = Math.hypot(dirX, dirZ) || 1;
    const now: Crumb = {
      x, z, sx: -dirZ / size, sz: dirX / size, age: 0, width, strength,
    };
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
        this.position.setXYZ(k, c.x + c.sx * half * at - originX, 0, c.z + c.sz * half * at);
        // The churned middle dies away sooner than the edges.
        const middle = Math.abs(at) < 0.9 ? Math.max(0, 1 - c.age / (LIFE * 0.6)) : 1;
        this.mark.setXY(k, Math.abs(at) < 1.2 ? 0.9 * Math.min(1, 1.6 * fade) : 0, Math.min(1, light * fade * middle));
      }
    }
    this.position.needsUpdate = this.mark.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, Math.max(0, count - 1) * (n - 1) * 6);
  }
}

/** Every wake seen from straight above, for the water to read its foam from. It is drawn afresh for each picture. */
export class WakeMap {
  private readonly target = new WebGLRenderTarget(PIXELS, PIXELS, { type: UnsignedByteType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  readonly uniforms = { surfTrack: { value: this.target.texture }, trackSize: { value: WIDE }, trackFrom: { value: new Vector2() } };
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly from = { value: new Vector2() };

  constructor(wakes: readonly Wake[]) {
    const material = new ShaderMaterial({
      uniforms: { from: this.from },
      vertexShader: `attribute vec2 mark; uniform vec2 from; varying vec2 vMark; varying vec2 vSpot;
        void main() { vMark = mark; vSpot = (position.xz - from) / ${WIDE.toFixed(1)} * 2.0 - 1.0; gl_Position = vec4(vSpot, 0.0, 1.0); }`,
      fragmentShader: `varying vec2 vMark; varying vec2 vSpot;
        void main() { gl_FragColor = vec4(vMark * (1.0 - smoothstep(0.85, 0.97, max(abs(vSpot.x), abs(vSpot.y)))), 0.0, 1.0); }`,
      blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor, depthTest: false, depthWrite: false, transparent: true, side: 2,
    });
    for (const wake of wakes) {
      wake.mesh.material = material;
      this.scene.add(wake.mesh);
    }
  }

  /** x and z are what the picture is taken over, in the world. */
  draw(renderer: WebGLRenderer, x: number, z: number, originX: number): void {
    // Whole pixels at a time, so the foam doesn't shimmer as the picture moves along.
    const [left, low] = [x, z].map((at) => (Math.round(((at - WIDE / 2) * PIXELS) / WIDE) * WIDE) / PIXELS);
    this.uniforms.trackFrom.value.set(left, low);
    this.from.value.set(left - originX, low);
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(null);
  }
}
