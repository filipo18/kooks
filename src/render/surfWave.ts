import {
  BufferAttribute, BufferGeometry, Color, DataTexture, DataUtils, FloatType, GLSL3, HalfFloatType, LinearFilter, Matrix4, Mesh, NearestFilter, Quaternion, RGBAFormat,
  ShaderMaterial, Vector2, Vector3, Vector4, type PerspectiveCamera, type Texture, type WebGLRenderer, type WebGLRenderTarget,
} from 'three';
import type { SurfWave } from '../sim/surf/wave.ts';
import type { Cloud } from './film.ts';
import { fullscreen, paint } from './passes.ts';
import type { Pose } from './pose.ts';
import { WATER_FRAGMENT, WATER_VERTEX } from './shaders/water.ts';
import { WHITEWATER } from './shaders/whitewater.ts';
import { ROOF, TURNS, type Baked } from './surfBake.ts';
import { SurfSheet } from './surfSheet.ts';
import { REPEAT, SurfTrack } from './surfTrack.ts';
import type { WaterLook } from './waterLook.ts';

/**
 * Lines of corners along the wave, by metres from the break: close together where it breaks, then further and further
 * apart. They ride along with the break, so its shape never shimmers as it moves over them.
 */
const FINE = 0.15;
const COARSE = 0.7;
const FINE_FROM = -18;
const FINE_TO = 5;
const NEAR = 45;
const FURTHER = 1.13;
/** How far the drawing reaches each way along the wave, m. */
const LONG = 3200;
/** A break further off than this isn't worth following. */
const OUT_OF_SIGHT = 120;
/** The sheet's two ends carry on as flat sea, with corners this far past them, m. */
const PAST = [...Array.from({ length: 34 }, (_, i) => 1.1 * (1.18 ** (i + 1) - 1) / 0.18), 3200];
/** How long the light takes to come up when it arrives late, s. */
const DAWN = 0.4;

function corners(columns: number, side: number): BufferGeometry {
  const go = (to: number) => {
    const line = [0];
    for (let step = FINE; line.at(-1)! < LONG; line.push(line.at(-1)! + step)) {
      if (line.at(-1)! > to) step = Math.max(COARSE, step * (line.at(-1)! > NEAR ? FURTHER : 1));
    }
    return line;
  };
  const lines = [...go(-FINE_FROM).slice(1).reverse().map((z) => -z), ...go(FINE_TO)];
  const across = [...[...PAST].reverse().map((past) => [0, past]), ...Array.from({ length: columns }, (_, i) => [i, 0]), ...PAST.map((past) => [columns - 1, -past])];
  const wide = across.length;
  const position = new Float32Array(wide * lines.length * 3);
  const index: number[] = [];
  lines.forEach((z, j) => across.forEach(([column, past], i) => {
    const at = j * wide + i;
    position.set([column, past, z * side], at * 3);
    if (!i || !j) return;
    // The front of every triangle faces the air, whichever way the wave runs.
    if (side > 0) index.push(at - wide - 1, at - wide, at - 1, at - 1, at - wide, at);
    else index.push(at - wide - 1, at - 1, at - wide, at - 1, at, at - wide);
  }));
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

function numbers(data: Float32Array | Uint16Array, wide: number, tall: number, blend = false): DataTexture {
  const table = new DataTexture(data, wide, tall, RGBAFormat, data instanceof Float32Array ? FloatType : HalfFloatType);
  table.minFilter = table.magFilter = blend ? LinearFilter : NearestFilter;
  table.needsUpdate = true;
  return table;
}

/** What a wave has on the graphics card. The last two come with its light. */
interface Tables {
  shape: DataTexture;
  drift: DataTexture;
  light: DataTexture;
  roof: DataTexture;
}
const PARTS: [keyof Tables, (sheet: SurfSheet, baked: Baked | null) => DataTexture | null][] = [
  ['shape', ({ drawn, table }) => numbers(drawn, table.columns, table.rows)],
  ['drift', ({ drift, table }) => numbers(drift, table.columns, table.rows)],
  ['light', ({ table }, baked) => baked && numbers(baked.light, table.columns, table.rows)],
  ['roof', (_, baked) => baked && numbers(baked.roof, ROOF.wide, ROOF.tall, true)],
];

/** The wave being surfed, the whitewater on it, and the sea all around it. */
export class SurfWaveSurface implements Cloud {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  /** Reads the same table for the camera and the spray. Null when not surfing. */
  sheet: SurfSheet | null = null;
  readonly track = new SurfTrack();
  readonly rolls = new Vector3();
  private tables: Partial<Tables> = {};
  /** The corners for a right and for a left, by columns and side. Most waves share them. */
  private readonly laidOut = new Map<string, BufferGeometry>();
  /** The next wave, with its tables already on the graphics card. */
  private coming: { sheet: SurfSheet; tables: Partial<Tables> } | null = null;
  /** Everything worked out about waves that may be ridden again. */
  private readonly known = new WeakMap<SurfWave, SurfSheet>();
  private readonly whitewater: ShaderMaterial;
  private readonly uniforms;

  constructor(look: WaterLook) {
    this.uniforms = {
      ...look.uniforms,
      waveTable: { value: null as Texture | null }, waveDrift: { value: null as Texture | null }, waveLight: { value: null as Texture | null }, roofMap: { value: null as Texture | null },
      surfTrack: { value: this.track.target.texture }, trackSize: { value: REPEAT }, trackFrom: { value: new Vector2() },
      waveAt: { value: new Vector4() }, pace: { value: new Vector2() }, waveSize: { value: new Vector4() }, unit: { value: 1 }, crestAt: { value: 0 }, baked: { value: 0 },
      turns: { value: new Vector3(...TURNS) }, roofSpan: { value: new Vector4(ROOF.back, ROOF.front, ROOF.first, ROOF.last) },
      shoulder: { value: new Vector2() }, veil: { value: 0 }, veilAt: { value: new Vector3() }, heaps: { value: 0 },
      depthMap: { value: null as Texture | null }, unproject: { value: new Matrix4() }, pixelAngle: { value: 0.001 },
    };
    this.mesh = new Mesh(new BufferGeometry(), new ShaderMaterial({ glslVersion: GLSL3, vertexShader: WATER_VERTEX, fragmentShader: WATER_FRAGMENT, uniforms: this.uniforms, side: 2 }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.whitewater = fullscreen(WHITEWATER, this.uniforms);
  }

  /** Draws whitewater as a cloud with a body, or as part of the sheet. */
  heap(body: boolean, bay = false): void {
    this.uniforms.heaps.value = body ? 0 : 1;
    const { whitewater } = this;
    if (bay !== !!whitewater.defines.LOFOTEN) {
      if (bay) whitewater.defines.LOFOTEN = 1;
      else delete whitewater.defines.LOFOTEN;
      whitewater.needsUpdate = true;
    }
  }

  /** Whether there is whitewater to draw on top of the sheet. */
  get cloud(): Cloud | null {
    return this.uniforms.heaps.value === 0 && this.tables.roof ? this : null;
  }

  private corners(columns: number, side: number): BufferGeometry {
    const key = `${columns} ${side}`;
    let geometry = this.laidOut.get(key);
    if (!geometry) this.laidOut.set(key, (geometry = corners(columns, side)));
    return geometry;
  }

  /** Puts one more part of a wave on the graphics card. Returns false when there is nothing left to do. */
  private load(tables: Partial<Tables>, sheet: SurfSheet, renderer: WebGLRenderer): boolean {
    for (const [name, make] of PARTS) {
      if (tables[name]) continue;
      const table = make(sheet, sheet.baked);
      if (!table) return false;
      renderer.initTexture(table);
      tables[name] = table;
      return true;
    }
    return false;
  }

  /** Does one part of getting a wave ready, the next one or the one being ridden. Call it once a picture, so none of them is late. */
  prepare(sheet: SurfSheet, renderer: WebGLRenderer): void {
    // Nothing is coming when nobody is surfing.
    if (!this.sheet) return;
    if (this.sheet.wave === sheet.wave) {
      // It was needed before its light was worked out. Here is the light.
      this.sheet.baked ??= sheet.baked;
      this.load(this.tables, this.sheet, renderer);
      return;
    }
    if (this.coming?.sheet !== sheet) {
      if (this.coming) for (const table of Object.values(this.coming.tables)) table.dispose();
      this.coming = { sheet, tables: {} };
      this.known.set(sheet.wave, sheet);
    }
    if (!this.load(this.coming.tables, sheet, renderer)) this.corners(sheet.table.columns, sheet.wave.side);
  }

  /** z is the rider's, and originX is where the picture's zero is. */
  follow(wave: SurfWave | null, time: number, z: number, originX: number, dt: number): void {
    this.mesh.visible = wave !== null;
    const { uniforms } = this;
    if (!wave) {
      this.sheet = null;
      return;
    }
    if (wave !== this.sheet?.wave) {
      const ready = this.coming?.sheet.wave === wave ? this.coming : null;
      const sheet = ready?.sheet ?? this.known.get(wave) ?? new SurfSheet(wave, time);
      const tables = ready?.tables ?? {};
      for (const [name, make] of PARTS) {
        // The light may not have been worked out yet. It follows through prepare().
        const table = tables[name] ?? make(sheet, sheet.baked);
        if (table) tables[name] = table;
      }
      for (const table of Object.values(this.tables)) table.dispose();
      this.known.set(wave, sheet);
      this.sheet = sheet;
      this.tables = tables;
      if (ready) this.coming = null;
      const { rows, columns, from, spacing } = wave.table;
      uniforms.waveTable.value = this.tables.shape!;
      uniforms.waveDrift.value = this.tables.drift!;
      uniforms.waveSize.value.set(rows, columns, from, spacing);
      uniforms.unit.value = wave.height / 2;
      const crest = (along: number) => sheet.top(0, wave.breakZ(time) + wave.side * along * uniforms.unit.value, time) / uniforms.unit.value;
      uniforms.shoulder.value.set(crest(4), crest(20));
      uniforms.baked.value = this.tables.light ? 1 : 0;
      this.mesh.geometry = this.corners(columns, wave.side);
      this.track.clear();
    }
    uniforms.waveLight.value = this.tables.light ?? this.tables.shape!;
    uniforms.roofMap.value = this.tables.roof ?? null;
    if (this.tables.light) uniforms.baked.value = Math.min(1, uniforms.baked.value + dt / DAWN);
    const crest = wave.crestX(time);
    const broken = wave.breakZ(time);
    uniforms.waveAt.value.set(crest - originX, broken, wave.side, Math.abs(z - broken) < OUT_OF_SIGHT ? broken : Math.round(z / COARSE) * COARSE);
    uniforms.crestAt.value = crest;
    // Broken water falls back through the wave, and boils up a little. The whitewater's shader moves its lumps like this.
    this.rolls.set(0.65 * wave.speed, 0.35 * uniforms.unit.value, 0);
    uniforms.pace.value.set(wave.speed, wave.peelSpeed(time));
  }

  /** Draws the whitewater for the film. */
  paint(renderer: WebGLRenderer, into: WebGLRenderTarget, depth: Texture, camera: PerspectiveCamera): void {
    const { uniforms } = this;
    uniforms.depthMap.value = depth;
    uniforms.unproject.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
    uniforms.pixelAngle.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / into.height;
    paint(renderer, this.whitewater, into);
  }

  /**
   * How much of the sun reaches a spot by the wave, colour by colour, and how much of the sky it sees, 0 to 1. Things
   * with ordinary materials don't know about the wave, so the light on the rider has to be told.
   */
  lightAt(x: number, y: number, z: number, time: number): { sun: Color; open: number } {
    const { sheet, uniforms } = this;
    const sun = new Color(1, 1, 1);
    if (!sheet) return { sun, open: 1 };
    const ahead = x - sheet.wave.crestX(time);
    const way = uniforms.sun.value;
    let crossed = 0;
    let gone = 0.25;
    for (let i = 0; i < 9; i++) {
      const step = 0.22 + 0.09 * i;
      const at = gone + step / 2;
      if (sheet.nearest(ahead + way.x * at, y + way.y * at, z + way.z * at, time).depth > 0) crossed += step;
      gone += step;
    }
    const { absorb, scatter } = uniforms;
    for (const k of ['r', 'g', 'b'] as const) sun[k] = Math.exp(-(absorb.value[k] + 0.25 * scatter.value[k]) * crossed) * (crossed > 0 ? 0.6 : 1);
    if (!sheet.baked) return { sun, open: 1 };
    const near = sheet.nearest(ahead, y, z, time);
    const spot = (Math.round(sheet.row(z, time)) * sheet.table.columns + Math.round(near.column)) * 4;
    const [first, last] = [1, 2].map((i) => DataUtils.fromHalfFloat(sheet.baked!.light[spot + i]));
    return { sun, open: Math.min(1, Math.max(0, 0.5 * (Math.cos(first) - Math.cos(last)))) };
  }

  /** Lets the player see a rider the wave has covered. Much runs from 0 to 1. */
  seeThrough(at: Vector3, much: number): void {
    this.uniforms.veilAt.value.copy(at);
    this.uniforms.veil.value = much;
  }

  /** Paints the board's track on the water it is riding over. */
  mark(renderer: WebGLRenderer, pose: Pose, dt: number): void {
    const { sheet } = this;
    if (!sheet || dt <= 0) return;
    // A sliding tail sweeps out a different arc from the middle of the board.
    const tail = new Vector3(-0.54, 0, 0).applyQuaternion(new Quaternion(...pose.boardRot));
    const [x, y, z] = tail.add(new Vector3(...pose.boardPos));
    const { time } = pose;
    const crest = sheet.wave.crestX(time);
    const near = sheet.nearest(x - crest, y, z, time);
    const row = sheet.row(z, time);
    const wet = (pose.mode === 'riding' || pose.mode === 'paddling') && pose.clearance < 0.02 ? Math.min(1, pose.speed / 4) : 0;
    const hard = Math.min(1, Math.abs(pose.bank) * 0.9 + Math.abs(pose.slide) * 0.8);
    // A thin line on both sides, and a torn white edge on the outside of a turn.
    const over = Math.max(-1, Math.min(1, 2 * pose.bank - pose.slide));
    const foam = [over, -over].map((side) => wet * (0.41 + 0.59 * hard * Math.max(0, side) - 0.28 * hard * Math.max(0, -side)));
    this.track.paint(
      renderer, crest + near.ahead - sheet.driftAt(row, near.column, 0), z - sheet.driftAt(row, near.column, 1),
      0.59 + 0.9 * hard, wet, [foam[0], foam[1]], dt,
    );
  }
}
