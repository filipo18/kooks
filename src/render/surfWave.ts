import { BufferAttribute, BufferGeometry, Color, DataTexture, FloatType, Mesh, MeshStandardMaterial, NearestFilter, RGBAFormat, Vector4 } from 'three';
import type { SurfWave } from '../sim/surf/wave.ts';
import { WHITE_LINES } from './surfLines.ts';

/** How far along the wave it is drawn, m, and how far apart the corners are. */
const LONG = 320;
const APART = 0.8;

/** Reads the wave's own table on the graphics card, so the picture is the shape the physics rides. */
const TABLE_CODE = `
uniform sampler2D waveTable;
/** crest along x, break along z, side, middle of the drawing along z */
uniform vec4 waveAt;
/** rows, columns, metres to the first row, metres between rows */
uniform vec4 waveSize;
vec4 waveCell(float row, float column) {
  return texelFetch(waveTable, ivec2(int(clamp(column, 0.0, waveSize.y - 1.0)), int(clamp(row, 0.0, waveSize.x - 1.0))), 0);
}
/** Metres ahead of the crest, height and foam, for a column and a spot along the wave. */
vec4 waveSheet(float column, float z) {
  float row = clamp(((z - waveAt.y) * waveAt.z - waveSize.z) / waveSize.w, 0.0, waveSize.x - 1.0);
  return mix(waveCell(floor(row), column), waveCell(floor(row) + 1.0, column), fract(row));
}
`;

function sheet(columns: number): BufferGeometry {
  const along = Math.round(LONG / APART) + 1;
  const position = new Float32Array(columns * along * 3);
  const index: number[] = [];
  for (let j = 0; j < along; j++) {
    for (let i = 0; i < columns; i++) {
      const at = j * columns + i;
      position.set([i, 0, (j - (along - 1) / 2) * APART], at * 3);
      if (i && j) index.push(at - columns - 1, at - columns, at - 1, at - 1, at - columns, at);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(position.length).fill(1), 3));
  geometry.setIndex(index);
  return geometry;
}

/** The wave being surfed. */
export class SurfWaveSurface {
  readonly mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  private readonly at = { value: new Vector4() };
  private readonly size = { value: new Vector4() };
  private readonly table = { value: null as DataTexture | null };
  private wave: SurfWave | null = null;

  constructor() {
    const material = new MeshStandardMaterial({ color: new Color('#1c7f8c'), roughness: 0.35, side: 2 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { waveTable: this.table, waveAt: this.at, waveSize: this.size });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${TABLE_CODE}\nvarying vec4 vWave;`)
        .replace('#include <beginnormal_vertex>', `
          float wz = position.z + waveAt.w;
          vec4 here = waveSheet(position.x, wz);
          vec4 ahead = waveSheet(position.x - 1.0, wz);
          vec4 behind = waveSheet(position.x + 1.0, wz);
          vec4 further = waveSheet(position.x, wz + 0.5);
          vec3 across = vec3(ahead.xy - behind.xy, 0.0);
          vec3 along = vec3(further.xy - here.xy, 0.5);
          vec3 objectNormal = normalize(cross(along, across));
          vWave = vec4(here.xy, wz, here.z);`)
        .replace('#include <begin_vertex>', 'vec3 transformed = vec3(here.x + waveAt.x, here.y, wz);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec4 vWave;')
        .replace('#include <color_fragment>', `#include <color_fragment>\n${WHITE_LINES}`);
    };
    this.mesh = new Mesh(new BufferGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
  }

  /** z is the rider's, and originX is where the picture's zero is. */
  follow(wave: SurfWave | null, time: number, z: number, originX: number): void {
    this.mesh.visible = wave !== null;
    if (!wave) return;
    if (wave !== this.wave) {
      this.wave = wave;
      const { rows, columns, from, spacing, data } = wave.table;
      this.table.value?.dispose();
      const table = new DataTexture(data, columns, rows, RGBAFormat, FloatType);
      table.minFilter = table.magFilter = NearestFilter;
      table.needsUpdate = true;
      this.table.value = table;
      this.size.value.set(rows, columns, from, spacing);
      this.mesh.geometry.dispose();
      this.mesh.geometry = sheet(columns);
    }
    this.at.value.set(wave.crestX(time) - originX, wave.breakZ(time), wave.side, Math.round(z / APART) * APART);
  }
}
