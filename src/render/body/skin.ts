import {
  DoubleSide, GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, NoBlending, OrthographicCamera, RGBAFormat, Scene, ShaderMaterial,
  Vector3, WebGLRenderTarget, type Texture, type WebGLRenderer,
} from 'three';
import { fullscreen, paint } from '../passes.ts';
import { GROW_EDGES, SUIT_FRAGMENT, SUIT_VERTEX } from '../shaders/suit.ts';
import { BONES } from './bones.ts';
import type { BodyFile } from './bodyFile.ts';

/** How wide the body's picture is, pixels. */
const WIDE = 2048;
/** The eyes' picture: where its middle is, and how far a half turn of the eye is from it. Also in scripts/makeSurfer.ts. */
const EYE = new Vector3(0.9, 0.9, 0.07);

/** Draws the body's two pictures once: colour with roughness, and the slopes of seams and drops with the slopes of folds. */
function draw(renderer: WebGLRenderer, { joints: J, full }: BodyFile, wide: number): Texture[] {
  const target = (last: boolean) => new WebGLRenderTarget(wide, wide, {
    count: 2, format: RGBAFormat, depthBuffer: false, magFilter: LinearFilter, minFilter: last ? LinearMipmapLinearFilter : LinearFilter, generateMipmaps: last, anisotropy: last ? 4 : 1,
  });
  const [first, second] = [target(true), target(false)];
  const material = new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: SUIT_VERTEX, fragmentShader: SUIT_FRAGMENT, side: DoubleSide, depthTest: false, depthWrite: false, blending: NoBlending,
    uniforms: {
      ...Object.fromEntries(['shoulder', 'elbow', 'hand', 'hip', 'knee', 'foot', 'toes', 'eye'].map((name) => [name, { value: J[`${name}R`] }])),
      head: { value: J.head }, neck: { value: J.neck1 }, tips: { value: [1, 2, 3, 4, 5].map((f) => J[`finger${f}4R`]) }, middleOfEye: { value: EYE },
    },
  });
  const flat = new Mesh(full, material);
  flat.frustumCulled = false;
  const stage = new Scene();
  stage.add(flat);
  const clear = renderer.getClearAlpha();
  renderer.setClearAlpha(0);
  renderer.setRenderTarget(first);
  renderer.render(stage, new OrthographicCamera());
  const pictures = { look: { value: null as Texture | null }, slopes: { value: null as Texture | null }, far: { value: 1 } };
  const grow = fullscreen(GROW_EDGES, pictures);
  let [from, to] = [first, second];
  for (const far of [1, 2, 4, 8]) {
    [pictures.look.value, pictures.slopes.value] = from.textures;
    pictures.far.value = far;
    paint(renderer, grow, to);
    [from, to] = [to, from];
  }
  renderer.setRenderTarget(null);
  renderer.setClearAlpha(clear);
  material.dispose();
  grow.dispose();
  second.dispose();
  return first.textures;
}

const made = new WeakMap<WebGLRenderer, { look: Texture; slopes: Texture }>();

/** How far each joint is bent, 0 to 1, in the order of the bones. */
export type Bends = { value: Float32Array };

/** Rubber and skin: a plain material that reads the pictures above, and deepens the folds where a joint is bent. */
export function suitMaterial(renderer: WebGLRenderer, body: BodyFile, bends: Bends): MeshStandardMaterial {
  let maps = made.get(renderer);
  if (!maps) {
    const [look, slopes] = draw(renderer, body, WIDE);
    maps = { look, slopes };
    made.set(renderer, maps);
  }
  const material = new MeshStandardMaterial({ map: maps.look, normalMap: maps.slopes, roughness: 1, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.bends = bends;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float bends[${BONES.length}];\nvarying float vBent;`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        vBent = skinWeight.x * bends[int(skinIndex.x)] + skinWeight.y * bends[int(skinIndex.y)] + skinWeight.z * bends[int(skinIndex.z)] + skinWeight.w * bends[int(skinIndex.w)];`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vBent;')
      .replace('#include <map_fragment>', 'vec4 look = texture2D(map, vMapUv);\ndiffuseColor.rgb *= pow(look.rgb, vec3(2.2));')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = look.a;')
      .replace('#include <normal_fragment_maps>', `
        vec4 slopes = texture2D(normalMap, vNormalMapUv) * 2.0 - 1.0;
        normal = normalize(tbn * normalize(vec3(slopes.xy + slopes.zw * vBent, 1.0)));`);
  };
  return material;
}
