import { BufferAttribute, BufferGeometry, GLSL3, type Material, Mesh, ShaderChunk, ShaderMaterial, Vector2, Vector3, Vector4 } from 'three';
import { WAVE_COUNT, type WaveList } from '../sim/waves.ts';
import { SEA_VERTEX } from './shaders/sea.ts';
import { SEA_CODE, WAVE_LINES } from './shaders/seaWaves.ts';
import { WATER_FRAGMENT } from './shaders/water.ts';
import { TURNS } from './surfBake.ts';
import type { WakeMap } from './wake.ts';
import type { WaterLook } from './waterLook.ts';

export { WAVE_LINES };

/** How far out the sea is drawn, m. */
const REACH = 3200;
/** Corners of the mesh are this far apart near the camera, m, and this share of the distance further out. */
export const FINE = 0.25;
const COARSE = 0.03;

/** How much brighter the water gets for each unit of slope towards the sun, and for each metre above level. */
const SUNNY = 3.5;
const TOPS = 0.22;

/** Puts our own lines at a spot in three.js's shader. If that spot is gone, the sea would quietly lie flat. */
function swap(code: string, spot: string, lines: string): string {
  if (!code.includes(spot)) throw new Error(`three.js has no ${spot} in this shader any more`);
  return code.replace(spot, () => lines);
}

/** The waves as the graphics card gets them, counted from a spot near the camera so its short numbers stay exact. */
export class SeaUniforms {
  readonly seaWaves = { value: Array.from({ length: WAVE_COUNT }, () => new Vector4()) };
  /** The same waves one picture earlier, counted from the same spot. */
  readonly seaWavesBefore = { value: Array.from({ length: WAVE_COUNT }, () => new Vector4()) };
  /** The spot they are counted from, in picture space. */
  readonly seaCentre = { value: new Vector2() };
  private last: { anchor: number[]; size: number[]; phase: number[] } | null = null;

  /** x and z are in the world, and originX is where the picture's zero is. */
  set(waves: WaveList, x: number, z: number, originX: number): void {
    const { kx, kz } = waves;
    const now = { anchor: [...waves.anchor], size: [...waves.size], phase: [...waves.phase] };
    this.seaCentre.value.set(x - originX, z);
    for (const [list, { anchor, size, phase }] of [[this.seaWaves, now], [this.seaWavesBefore, this.last ?? now]] as const) {
      list.value.forEach((wave, i) => {
        const at = kx[i] * (x - anchor[0]) + kz[i] * (z - anchor[1]) + phase[i];
        wave.set(kx[i], kz[i], size[i], at % (2 * Math.PI));
      });
    }
    this.last = now;
  }

  /** Makes a flat thing drawn with this material lie on the sea and rock with it. Its corners are in picture space. */
  lay(material: Material): void {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.seaWaves = this.seaWaves;
      shader.uniforms.seaCentre = this.seaCentre;
      shader.vertexShader = swap(shader.vertexShader, '#include <common>', `#include <common>\n${SEA_CODE}`);
      shader.vertexShader = swap(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
        transformed.xz += seaAt(transformed.xz - seaCentre).moved;
        transformed.y += seaAt(transformed.xz - seaCentre).height;`);
    };
  }
}

/** Gives the sea's own shader its height, slope and glow. */
export function shapeSea(shader: { vertexShader: string; fragmentShader: string }): void {
  const common = `#include <common>\n${SEA_CODE}\nvarying vec2 vSeaSpot;`;
  let code = swap(shader.vertexShader, '#include <common>', common);
  code = swap(code, '#include <uv_vertex>', `#include <uv_vertex>
    Sea sea = seaAt(position.xz);
    vSeaSpot = position.xz;
    // Texture belongs to the water, so look up where the water here has come from.
    vec2 stay = vec2(-sea.moved.x, sea.moved.y);
    vMapUv += stay / 11.0;
    vNormalMapUv += stay / 11.0;
    vEmissiveMapUv += stay / 173.0;`);
  shader.vertexShader = swap(code, '#include <begin_vertex>', '#include <begin_vertex>\n transformed.y += sea.height;');

  code = swap(shader.fragmentShader, '#include <common>', common);
  code = swap(code, '#include <normal_fragment_begin>', `
    Sea sea = seaAt(vSeaSpot);
    vec3 seaNormal = normalize((viewMatrix * vec4(-sea.slope.x, 1.0, -sea.slope.y, 0.0)).xyz);
    ${swap(ShaderChunk.normal_fragment_begin, 'normalize( vNormal )', 'seaNormal')}`);
  // Swell slopes only a few degrees, too little to read by its shading alone. So slopes that face the sun and
  // the tops of the swell glow a little, and the rest goes darker.
  shader.fragmentShader = swap(code, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    float glow = 1.0 + clamp(${SUNNY.toFixed(1)} * dot(sea.slope, vec2(0.66, 0.75)) + ${TOPS.toFixed(2)} * sea.height, -0.6, 1.1);
    totalEmissiveRadiance *= glow;
    diffuseColor.rgb *= 0.35 + 0.65 * glow;`);
}

/** Rings of corners, close together in the middle and further apart with distance. */
function discGeometry(): BufferGeometry {
  const radii = [0];
  while (radii.at(-1)! < REACH) radii.push(radii.at(-1)! + Math.max(FINE, COARSE * radii.at(-1)!));
  const spokes = Math.round((2 * Math.PI) / COARSE);
  const position = new Float32Array(radii.length * (spokes + 1) * 3);
  const index: number[] = [];
  radii.forEach((radius, i) => {
    for (let j = 0; j <= spokes; j++) {
      const at = i * (spokes + 1) + j;
      position.set([radius * Math.cos((j / spokes) * 2 * Math.PI), 0, radius * Math.sin((j / spokes) * 2 * Math.PI)], at * 3);
      if (i === 0 || j === spokes) continue;
      const inner = at - spokes - 1;
      index.push(inner, inner + 1, at, inner + 1, at + 1, at);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

/** The sea around the rider when there is no wave to surf. Its shape comes from the physics' own list of waves. */
export class WaterSurface {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly sea = new SeaUniforms();
  private readonly uniforms;

  constructor(look: WaterLook, wakes: WakeMap) {
    const { seaWaves, seaWavesBefore, seaCentre } = this.sea;
    this.uniforms = {
      ...look.uniforms, ...wakes.uniforms, seaWaves, seaWavesBefore, seaCentre, seaFrom: { value: new Vector2() },
      // There is no wave, so nothing stands in its shade, and the break is far away.
      roofMap: { value: null }, unit: { value: 1 }, baked: { value: 0 }, heaps: { value: 1 }, turns: { value: new Vector3(...TURNS) }, veil: { value: 0 }, veilAt: { value: new Vector3() },
    };
    this.mesh = new Mesh(discGeometry(), new ShaderMaterial({ glslVersion: GLSL3, vertexShader: SEA_VERTEX, fragmentShader: WATER_FRAGMENT, uniforms: this.uniforms }));
    this.mesh.frustumCulled = false;
  }

  /** x and z are the world position under the camera, and originX is where the picture's zero is. */
  follow(waves: WaveList, x: number, z: number, originX: number): void {
    this.uniforms.seaFrom.value.set(x, z);
    this.sea.set(waves, x, z, originX);
  }
}
