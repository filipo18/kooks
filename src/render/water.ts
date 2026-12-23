import { BufferAttribute, BufferGeometry, Color, type Material, Mesh, MeshStandardMaterial, ShaderChunk, Vector2, Vector4 } from 'three';
import { WAVE_COUNT, type WaveList } from '../sim/waves.ts';
import { patchTexture, waterTextures } from './textures.ts';

const SIZE = 1400;
/** Metres covered by one repeat of the close-up texture, and of the large patches. */
const CLOSE = 11;
const PATCH = 173;
/** Corners of the mesh are this far apart near the camera, m, and this share of the distance further out. */
export const FINE = 0.25;
const COARSE = 0.03;

/** How much brighter the water gets for each unit of slope towards the sun, and for each metre above level. */
const SUNNY = 3.5;
const TOPS = 0.22;

/**
 * What one wave adds at a spot. The same sum as the physics, written for the graphics card. Plain numbers only, so
 * a test can run these very lines and compare them with the physics.
 */
export const WAVE_LINES = `
  float angle = kx * x + kz * z + phase;
  float c = cos(angle);
  float s = sin(angle);
  float k = sqrt(kx * kx + kz * kz) + 0.000001;
  height += size * c + 0.5 * k * size * size * (2.0 * c * c - 1.0);
  slope = -size * s * (1.0 + 2.0 * k * size * c);
  slopeX += kx * slope;
  slopeZ += kz * slope;
  movedX -= size * s * kx / k;
  movedZ -= size * s * kz / k;
`;

export const SEA_CODE = `
uniform vec4 seaWaves[${WAVE_COUNT}];
uniform vec2 seaCentre;
struct Sea { float height; vec2 slope; vec2 moved; };
/** The sea at a spot counted from seaCentre. Short waves melt away in the distance, where a pixel can't hold them. */
Sea seaAt(vec2 spot) {
  float x = spot.x;
  float z = spot.y;
  float far = length(spot);
  float height = 0.0;
  float slope = 0.0;
  float slopeX = 0.0;
  float slopeZ = 0.0;
  float movedX = 0.0;
  float movedZ = 0.0;
  for (int i = 0; i < ${WAVE_COUNT}; i++) {
    float kx = seaWaves[i].x;
    float kz = seaWaves[i].y;
    float phase = seaWaves[i].w;
    float reach = 80.0 / length(vec2(kx, kz) + 0.000001);
    float size = seaWaves[i].z * (1.0 - smoothstep(0.5 * reach, reach, far));
    ${WAVE_LINES}
  }
  return Sea(height, vec2(slopeX, slopeZ), vec2(movedX, movedZ));
}
`;

/** Puts our own lines at a spot in three.js's shader. If that spot is gone, the sea would quietly lie flat. */
function swap(code: string, spot: string, lines: string): string {
  if (!code.includes(spot)) throw new Error(`three.js has no ${spot} in this shader any more`);
  return code.replace(spot, () => lines);
}

/** The waves as the graphics card gets them, counted from a spot near the camera so its short numbers stay exact. */
export class SeaUniforms {
  readonly seaWaves = { value: Array.from({ length: WAVE_COUNT }, () => new Vector4()) };
  /** The spot they are counted from, in picture space. */
  readonly seaCentre = { value: new Vector2() };

  /** x and z are in the world, and originX is where the picture's zero is. */
  set(waves: WaveList, x: number, z: number, originX: number): void {
    const { anchor, kx, kz, size, phase } = waves;
    this.seaCentre.value.set(x - originX, z);
    this.seaWaves.value.forEach((wave, i) => {
      const at = kx[i] * (x - anchor[0]) + kz[i] * (z - anchor[1]) + phase[i];
      wave.set(kx[i], kz[i], size[i], at % (2 * Math.PI));
    });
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
    vMapUv += stay / ${CLOSE.toFixed(1)};
    vNormalMapUv += stay / ${CLOSE.toFixed(1)};
    vEmissiveMapUv += stay / ${PATCH.toFixed(1)};`);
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
  while (radii.at(-1)! < SIZE / 2) radii.push(radii.at(-1)! + Math.max(FINE, COARSE * radii.at(-1)!));
  const spokes = Math.round((2 * Math.PI) / COARSE);
  const position = new Float32Array(radii.length * (spokes + 1) * 3);
  const normal = new Float32Array(position.length);
  const uv = new Float32Array(radii.length * (spokes + 1) * 2);
  const index: number[] = [];
  radii.forEach((radius, i) => {
    for (let j = 0; j <= spokes; j++) {
      const at = i * (spokes + 1) + j;
      const x = radius * Math.cos((j / spokes) * 2 * Math.PI);
      const z = radius * Math.sin((j / spokes) * 2 * Math.PI);
      position.set([x, 0, z], at * 3);
      normal.set([0, 1, 0], at * 3);
      uv.set([x / SIZE + 0.5, 0.5 - z / SIZE], at * 2);
      if (i === 0 || j === spokes) continue;
      const inner = at - spokes - 1;
      index.push(inner, inner + 1, at, inner + 1, at + 1, at);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** The sea around the rider. Its shape comes from the physics' own list of waves, and its texture stays with the water. */
export class WaterSurface {
  readonly mesh: Mesh;
  readonly sea = new SeaUniforms();
  private readonly material: MeshStandardMaterial;

  constructor() {
    const { colour, bumps } = waterTextures();
    const patches = patchTexture();
    colour.repeat.setScalar(SIZE / CLOSE);
    bumps.repeat.setScalar(SIZE / CLOSE);
    patches.repeat.setScalar(SIZE / PATCH);
    this.material = new MeshStandardMaterial({
      map: colour, normalMap: bumps, normalScale: new Vector2(0.55, 0.55), roughness: 0.32, metalness: 0,
      emissive: new Color('#0e5a63'), emissiveMap: patches, emissiveIntensity: 0.55, envMapIntensity: 0.9,
      // A planing board presses a hollow into the water. The water here has none, so it is drawn slightly
      // further away than it is, which keeps it from covering the deck.
      polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 9000,
    });
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { seaWaves: this.sea.seaWaves, seaCentre: this.sea.seaCentre });
      shapeSea(shader);
    };
    this.mesh = new Mesh(discGeometry(), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }

  /** x and z are the world position under the camera, and originX is where the picture's zero is. */
  follow(waves: WaveList, x: number, z: number, originX: number): void {
    this.mesh.position.set(x - originX, 0, z);
    this.sea.set(waves, x, z, originX);
    const shift = (metres: number, size: number) => (((metres / size) % 1) + 1) % 1;
    for (const map of [this.material.map!, this.material.normalMap!]) map.offset.set(shift(x, CLOSE), shift(-z, CLOSE));
    this.material.emissiveMap!.offset.set(shift(x, PATCH), shift(-z, PATCH));
  }
}
