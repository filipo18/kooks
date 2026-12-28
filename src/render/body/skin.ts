import { MeshStandardMaterial, Vector3, type Vector2, type WebGLRenderer } from 'three';
import { drawOnto } from '../drawOnto.ts';
import { SUIT_FRAGMENT, SUIT_VERTEX } from '../shaders/suit.ts';
import { BONES } from './bones.ts';
import type { BodyFile } from './bodyFile.ts';

/** How wide the body's picture is, pixels. */
const WIDE = 2048;
/** The eyes' picture: where its middle is, and how far a half turn of the eye is from it. Also in scripts/makeSurfer.ts. */
const EYE = new Vector3(0.9, 0.9, 0.07);

/** Draws the body's two pictures once: colour with roughness, and the slopes of seams and skin with the slopes of folds. */
const draw = (renderer: WebGLRenderer, { joints: J, full, rider }: BodyFile) => drawOnto(renderer, full, SUIT_VERTEX, SUIT_FRAGMENT, {
  ...Object.fromEntries(['shoulder', 'elbow', 'hand', 'hip', 'knee', 'foot', 'toes', 'eye'].map((name) => [name, { value: J[`${name}R`] }])),
  fingerJoints: { value: [1, 2, 3, 4, 5].flatMap(f => [1, 2, 3].map(k => J[`finger${f}${k}R`])) },
  rider: { value: { maya: 0, teo: 1, noa: 2, sal: 3 }[rider] },
  lip: { value: J.lip }, corner: { value: J.corner }, lid: { value: J.lid }, lower: { value: J.lower },
  head: { value: J.head }, neck: { value: J.neck1 }, tips: { value: [1, 2, 3, 4, 5].map((f) => J[`finger${f}4R`]) }, middleOfEye: { value: EYE },
}, WIDE, WIDE);

/** How far each joint is bent, 0 to 1, in the order of the bones. */
export type Bends = { value: Float32Array };

/** Rubber and skin: a plain material that reads the pictures above, and deepens the folds where a joint is bent. */
export function suitMaterial(renderer: WebGLRenderer, body: BodyFile, bends: Bends, gaze: { value: Vector2 }, dry: { value: number }): MeshStandardMaterial {
  const [look, slopes] = draw(renderer, body);
  const material = new MeshStandardMaterial({ map: look, normalMap: slopes, roughness: 1, metalness: 0 });
  material.addEventListener('dispose', () => look.renderTarget?.dispose());
  material.onBeforeCompile = (shader) => {
    shader.uniforms.bends = bends;
    shader.uniforms.gaze = gaze;
    shader.uniforms.dry = dry;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec2 gaze;
        uniform float bends[${BONES.length}];
        attribute vec2 kind;
        varying float vBent, vSkin, vSuit;`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        vMapUv += max(0.0, kind.y) * gaze;
        vSuit = smoothstep(-1.0, 1.0, kind.x);
        vSkin = (1.0 - smoothstep(-8.0, 0.0, kind.x)) * (1.0 - max(0.0, kind.y)) * (1.0 - smoothstep(1.71, 1.76, position.y));
        vBent = skinWeight.x * bends[int(skinIndex.x)] + skinWeight.y * bends[int(skinIndex.y)] + skinWeight.z * bends[int(skinIndex.z)] + skinWeight.w * bends[int(skinIndex.w)];`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vBent, vSkin, vSuit; uniform float dry;')
      .replace('#include <map_fragment>', `
        vec4 look = texture2D(map, vMapUv);
        diffuseColor.rgb *= pow(look.rgb, vec3(2.2));
        float wetPatch = vSuit * (1.0 - smoothstep(0.36, 0.65, look.a));
        diffuseColor.rgb *= 1.0 - 0.32 * wetPatch * (1.0 - dry / 0.235);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Diffuse bounce from the bright water below the rider.
        reflectedLight.indirectDiffuse += material.diffuseColor * vec3(0.135, 0.13, 0.12)
          * (1.0 - 0.6 * inverseTransformDirection(geometryNormal, viewMatrix).y);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = min(1.0, look.a + dry * vSuit);')
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
        // The sun is the only direct light. Spread some of its diffuse light around the
        // skin, preserving shadowing and total energy. Red travels furthest through skin.
        #if NUM_DIR_LIGHTS == 1
          float facingSun = dot(geometryNormal, directLight.direction);
          vec3 wrap = vec3(0.42, 0.23, 0.13);
          vec3 spread = max(vec3(0.0), facingSun + wrap) / ((1.0 + wrap) * (1.0 + wrap));
          vec3 scattered = directLight.color * BRDF_Lambert(material.diffuseColor) * spread;
          reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, scattered, 0.68 * vSkin);
        #endif`)
      .replace('#include <normal_fragment_maps>', `
        vec4 slopes = texture2D(normalMap, vNormalMapUv) * 2.0 - 1.0;
        normal = normalize(tbn * normalize(vec3(slopes.xy + slopes.zw * vBent, 1.0)));`);
  };
  return material;
}
