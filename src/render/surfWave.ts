import {
  BufferAttribute, BufferGeometry, DataTexture, FloatType, Mesh, MeshStandardMaterial, NearestFilter, RGBAFormat, Vector2, Vector3, Vector4, type WebGLRenderer,
} from 'three';
import type { SurfWave } from '../sim/surf/wave.ts';
import type { Pose } from './pose.ts';
import { WATER_COLOUR, WATER_GLOW, WATER_NORMAL, WATER_ROUGHNESS, WATER_SHINE, WATER_UNIFORMS, WATER_VARYINGS } from './surfLook.ts';
import { SurfSheet } from './surfSheet.ts';
import { REPEAT, surfTexture } from './surfTextures.ts';
import { SurfTrack } from './surfTrack.ts';

/**
 * Lines of corners along the wave, by metres from the break: close together where it breaks, then further and further
 * apart. They ride along with the break, so its shape never shimmers as it moves over them.
 */
const FINE = 0.2;
const COARSE = 0.7;
const FINE_FROM = -18;
const FINE_TO = 5;
const NEAR = 60;
const FURTHER = 1.08;
/** How far the drawing reaches each way along the wave, m. */
const LONG = 720;
/** A break further off than this isn't worth following. */
const OUT_OF_SIGHT = 120;
/** The sheet's two ends carry on as flat sea, with corners this far past them, m. */
const PAST = [2, 5, 10, 20, 40, 80, 160, 320, 680];

/** Reads the wave's own table on the graphics card, so the picture is the shape the physics rides. */
const TABLE_CODE = `
uniform sampler2D waveTable;
uniform sampler2D waveDrift;
uniform sampler2D surfTile;
/** crest along x, break along z, side, middle of the drawing along z */
uniform vec4 waveAt;
/** rows, columns, metres to the first row, metres between rows */
uniform vec4 waveSize;
/** the crest and the picture's z, counted from a spot near by where every texture starts again */
uniform vec2 waveRest;
uniform float waveTime;
float waveRow(float z) {
  return clamp(((z - waveAt.y) * waveAt.z - waveSize.z) / waveSize.w, 0.0, waveSize.x - 1.0);
}
vec4 waveRead(sampler2D from, float column, float row) {
  int c = int(clamp(column, 0.0, waveSize.y - 1.0));
  int r = int(floor(row));
  return mix(texelFetch(from, ivec2(c, r), 0), texelFetch(from, ivec2(c, min(r + 1, int(waveSize.x) - 1)), 0), fract(row));
}
`;

/**
 * Metres ahead of the crest, height and foam for a corner, and the slopes both ways. Past the ends of the sheet the
 * water settles to a flat sea, so the wave and the sea around it are one surface with no seam.
 */
const SHAPE_CODE = `
  float wz = position.z + waveAt.w;
  float row = waveRow(wz);
  float column = position.x;
  float past = position.y;
  float settle = exp(-abs(past) / 6.0);
  vec4 here = waveRead(waveTable, column, row);
  vec4 drift = waveRead(waveDrift, column, row);
  vec4 ahead = waveRead(waveTable, column - 1.0, row);
  vec4 behind = waveRead(waveTable, column + 1.0, row);
  float reach = max(0.25, 0.5 * waveSize.w);
  vec4 up = waveRead(waveTable, column, waveRow(wz + reach));
  vec4 down = waveRead(waveTable, column, waveRow(wz - reach));
  vec3 across = past == 0.0 ? vec3(ahead.xy - behind.xy, 0.0) : vec3(1.0, 0.0, 0.0);
  across = dot(across, across) > 1e-10 ? normalize(across) : vec3(1.0, 0.0, 0.0);
  vec3 along = vec3(up.xy - down.xy, 2.0 * reach);
  vec3 objectNormal = normalize(cross(along, across));
  if (past != 0.0) objectNormal = vec3(0.0, 1.0, 0.0);
  vec3 spot = vec3(here.x + past, here.y * settle, wz);
  // Whitewater boils: it heaps up in lumps that roll down its front.
  vBoil = 0.5;
  float boil = smoothstep(0.55, 1.0, here.z) * settle;
  if (boil > 0.0) {
    vec2 at = vec2(wz - waveRest.y, drift.z - 2.2 * waveTime);
    vBoil = 0.62 * textureLod(surfTile, at / 6.4, 2.0).g + 0.38 * textureLod(surfTile, at / 2.56 + 0.4, 2.0).g;
    spot += objectNormal * boil * 0.8 * (vBoil - 0.42);
  }
  vWave = vec4(spot.xy, here.z * settle, here.w);
  vRest = vec2(waveRest.x + spot.x - drift.x, wz - waveRest.y - drift.y);
  vRoll = vec2(wz - waveRest.y, drift.z);
  vAcross = across;
  vUpright = objectNormal;
`;

function sheet(columns: number, side: number): BufferGeometry {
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
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(position.length).fill(1), 3));
  geometry.setIndex(index);
  return geometry;
}

function numbers(data: Float32Array, columns: number, rows: number): DataTexture {
  const table = new DataTexture(data, columns, rows, RGBAFormat, FloatType);
  table.minFilter = table.magFilter = NearestFilter;
  table.needsUpdate = true;
  return table;
}

/** Puts our own lines at a spot in three.js's shader. If that spot is gone, the water would quietly look wrong. */
function swap(code: string, spot: string, lines: string): string {
  if (!code.includes(spot)) throw new Error(`three.js has no ${spot} in this shader any more`);
  return code.replace(spot, () => lines);
}

const lap = (metres: number) => metres - Math.floor(metres / REPEAT) * REPEAT;

/** The wave being surfed, and the sea all around it. */
export class SurfWaveSurface {
  readonly mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  /** Reads the same table for the camera and the spray. Null when not surfing. */
  sheet: SurfSheet | null = null;
  readonly track = new SurfTrack();
  /** The corners for a right and for a left, by columns and side. Most waves share them. */
  private readonly laidOut = new Map<string, BufferGeometry>();
  /** The next wave, with its tables already on the graphics card. */
  private coming: { sheet: SurfSheet; tables: DataTexture[] } | null = null;
  private readonly uniforms = {
    waveTable: { value: null as DataTexture | null },
    waveDrift: { value: null as DataTexture | null },
    surfTile: { value: surfTexture() },
    surfTrack: { value: this.track.target.texture },
    waveAt: { value: new Vector4() },
    waveSize: { value: new Vector4() },
    waveRest: { value: new Vector2() },
    waveTime: { value: 0 },
    waveHeight: { value: 1 },
    veil: { value: 0 },
    veilAt: { value: new Vector3() },
  };

  constructor() {
    const material = new MeshStandardMaterial({
      roughness: 1, side: 2, envMapIntensity: 0.8,
      // A planing board presses a hollow into the water. The water here has none, so it is drawn slightly
      // further away than it is, which keeps it from covering the deck.
      polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 9000,
    });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      let code = swap(shader.vertexShader, '#include <common>', `#include <common>\n${TABLE_CODE}\n${WATER_VARYINGS}`);
      code = swap(code, '#include <beginnormal_vertex>', SHAPE_CODE);
      shader.vertexShader = swap(code, '#include <begin_vertex>', 'vec3 transformed = vec3(spot.x + waveAt.x, spot.yz);');
      code = swap(shader.fragmentShader, '#include <common>', `#include <common>\n${WATER_UNIFORMS}\n${WATER_VARYINGS}`);
      code = swap(code, '#include <color_fragment>', WATER_COLOUR);
      code = swap(code, '#include <roughnessmap_fragment>', WATER_ROUGHNESS);
      code = swap(code, '#include <normal_fragment_maps>', WATER_NORMAL);
      code = swap(code, '#include <lights_fragment_end>', WATER_SHINE);
      shader.fragmentShader = swap(code, '#include <emissivemap_fragment>', WATER_GLOW);
    };
    this.mesh = new Mesh(new BufferGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
  }

  private corners(columns: number, side: number): BufferGeometry {
    const key = `${columns} ${side}`;
    let geometry = this.laidOut.get(key);
    if (!geometry) this.laidOut.set(key, (geometry = sheet(columns, side)));
    return geometry;
  }

  /** Does one part of getting the next wave ready. Call it once a picture, so none of them is late. */
  prepare(sheet: SurfSheet, renderer: WebGLRenderer): void {
    if (this.sheet?.wave === sheet.wave) return;
    if (this.coming?.sheet !== sheet) {
      if (this.coming) for (const table of this.coming.tables) table.dispose();
      this.coming = { sheet, tables: [] };
    }
    const { tables } = this.coming;
    const { rows, columns } = sheet.table;
    if (tables.length < 2) {
      const table = numbers(tables.length ? sheet.drift : sheet.drawn, columns, rows);
      renderer.initTexture(table);
      tables.push(table);
    } else this.corners(columns, sheet.wave.side);
  }

  /** z is the rider's, and originX is where the picture's zero is. */
  follow(wave: SurfWave | null, time: number, z: number, originX: number): void {
    this.mesh.visible = wave !== null;
    const { uniforms } = this;
    if (!wave) {
      this.sheet = null;
      return;
    }
    if (wave !== this.sheet?.wave) {
      const ready = this.coming?.sheet.wave === wave ? this.coming : null;
      this.sheet = ready?.sheet ?? new SurfSheet(wave, time);
      const { rows, columns, from, spacing } = wave.table;
      uniforms.waveTable.value?.dispose();
      uniforms.waveDrift.value?.dispose();
      uniforms.waveTable.value = ready?.tables[0] ?? numbers(this.sheet.drawn, columns, rows);
      uniforms.waveDrift.value = ready?.tables[1] ?? numbers(this.sheet.drift, columns, rows);
      if (ready) this.coming = null;
      uniforms.waveSize.value.set(rows, columns, from, spacing);
      uniforms.waveHeight.value = wave.height;
      this.mesh.geometry = this.corners(columns, wave.side);
      this.track.clear();
    }
    const crest = wave.crestX(time);
    const broken = wave.breakZ(time);
    uniforms.waveAt.value.set(crest - originX, broken, wave.side, Math.abs(z - broken) < OUT_OF_SIGHT ? broken : Math.round(z / COARSE) * COARSE);
    uniforms.waveRest.value.set(lap(crest), z - lap(z));
    // Kept short, so it stays exact on a long ride. Everything it moves repeats in this time.
    uniforms.waveTime.value = time % (REPEAT * 10);
  }

  /** Lets the player see a rider the wave has covered. At is the rider as the camera sees them, and much runs from 0 to 1. */
  seeThrough(at: Vector3, much: number): void {
    this.uniforms.veilAt.value.copy(at);
    this.uniforms.veil.value = much;
  }

  /** Paints the board's track on the water it is riding over. */
  mark(renderer: WebGLRenderer, pose: Pose, dt: number): void {
    const { sheet } = this;
    if (!sheet || dt <= 0) return;
    const [x, y, z] = pose.boardPos;
    const { time } = pose;
    const crest = sheet.wave.crestX(time);
    const near = sheet.nearest(x - crest, y, z, time);
    const row = sheet.row(z, time);
    const wet = (pose.mode === 'riding' || pose.mode === 'paddling') && pose.clearance < 0.02 ? Math.min(1, pose.speed / 4) : 0;
    const hard = Math.min(1, Math.abs(pose.bank) * 0.9 + Math.abs(pose.slide) * 0.8);
    // A thin line on both sides, and a torn white edge on the outside of a turn.
    const over = Math.max(-1, Math.min(1, pose.bank * 2.5));
    const foam = [over, -over].map((side) => wet * (0.6 + 0.4 * hard * Math.max(0, side) - 0.25 * hard * Math.max(0, -side)));
    this.track.paint(
      renderer, crest + near.ahead - sheet.driftAt(row, near.column, 0), z - sheet.driftAt(row, near.column, 1),
      0.85 + 0.7 * hard, wet, [foam[0], foam[1]], dt,
    );
  }
}
