import { MeshStandardMaterial, Texture, Vector3, type Vector2, type WebGLRenderer } from 'three';
import { drawOnto } from '../drawOnto.ts';
import { SUIT_FRAGMENT, SUIT_VERTEX } from '../shaders/suit.ts';
import { skinDetails } from './dermis.ts';
import { WITH_SHORTS } from './bones.ts';
import type { BodyFile } from './bodyFile.ts';

/** How wide the body's picture is, pixels. */
const WIDE = 2048;
/** The eyes' picture: where its middle is, and how far a half turn of the eye is from it. Also in scripts/makeSurfer.ts. */
const EYE = new Vector3(0.9, 0.9, 0.07);

/** Draws the body's two pictures once: colour with roughness, and the slopes of seams and skin with the slopes of folds. */
const draw = (renderer: WebGLRenderer, { joints: J, full, rider }: BodyFile, photo: Texture) => drawOnto(renderer, full, SUIT_VERTEX, SUIT_FRAGMENT, {
  ...Object.fromEntries(['shoulder', 'elbow', 'hand', 'hip', 'knee', 'foot', 'toes', 'eye'].map((name) => [name, { value: J[`${name}R`] }])),
  fingerJoints: { value: [1, 2, 3, 4, 5].flatMap(f => [1, 2, 3].map(k => J[`finger${f}${k}R`])) },
  skinPhoto: { value: photo },
  rider: { value: { maya: 0, teo: 1, noa: 2, sal: 3 }[rider] },
  lip: { value: J.lip }, corner: { value: J.corner }, lid: { value: J.lid }, lower: { value: J.lower },
  head: { value: J.head }, neck: { value: J.neck1 }, tips: { value: [1, 2, 3, 4, 5].map((f) => J[`finger${f}4R`]) }, middleOfEye: { value: EYE },
}, WIDE, WIDE);

/** How far each joint is bent, 0 to 1, in the order of the bones. */
export type Bends = { value: Float32Array };

/** Bake before creating the meshes so each step can run in a separate frame. */
export function prepareSkin(renderer: WebGLRenderer, body: BodyFile) {
  const photo = new Texture(body.photo);
  photo.flipY = false;
  photo.needsUpdate = true;
  try {
    return draw(renderer, body, photo);
  } finally {
    photo.dispose();
  }
}

/** Rubber and skin share a material. The folds deepen where the joints bend. */
export function suitMaterial(body: BodyFile, pictures: Texture[], bends: Bends, gaze: { value: Vector2 }, dry: { value: number }): MeshStandardMaterial {
  const [look, slopes] = pictures;
  const { scatter, detail } = skinDetails();
  const material = new MeshStandardMaterial({ map: look, normalMap: slopes, roughness: 1, metalness: 0 });
  material.addEventListener('dispose', () => {
    look.renderTarget?.dispose();
    scatter.dispose();
    detail.dispose();
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.scatter = { value: scatter };
    shader.uniforms.detail = { value: detail };
    shader.uniforms.socket = { value: body.joints.eyeR };
    shader.uniforms.bends = bends;
    shader.uniforms.gaze = gaze;
    shader.uniforms.dry = dry;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec2 gaze;
        uniform float dry;
        uniform vec3 socket;
        uniform float bends[${WITH_SHORTS.length}];
        attribute vec2 kind;
        varying float vBent, vSkin, vSuit, vThin;`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        vMapUv += max(0.0, kind.y) * gaze;
        // The small eye spheres give way to the separate irises and corneas up close.
        if (kind.y > 0.5 && dry > 0.0) transformed = vec3(0.0);
        vec3 face = vec3(position.xy, abs(position.z)) - socket;
        float ear = smoothstep(0.043, 0.057, face.z) * (1.0 - smoothstep(0.021, 0.046, abs(face.y + 0.015)));
        float nose = smoothstep(0.028, 0.046, face.x) * (1.0 - smoothstep(0.011, 0.022, abs(position.z)));
        vThin = 0.52 * ear + 0.54 * nose * (1.0 - smoothstep(0.015, 0.03, abs(face.y + 0.036)));
        vSuit = smoothstep(-1.0, 1.0, kind.x);
        vSkin = (1.0 - smoothstep(-8.0, 0.0, kind.x)) * (1.0 - max(0.0, kind.y));
        vBent = skinWeight.x * bends[int(skinIndex.x)] + skinWeight.y * bends[int(skinIndex.y)] + skinWeight.z * bends[int(skinIndex.z)] + skinWeight.w * bends[int(skinIndex.w)];`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vBent, vSkin, vSuit, vThin; uniform float dry; uniform sampler2D scatter, detail;')
      .replace('#include <map_fragment>', `
        vec4 look = texture2D(map, vMapUv);
        diffuseColor.rgb *= pow(look.rgb, vec3(2.2));
        float wetPatch = vSuit * (1.0 - smoothstep(0.36, 0.65, look.a));
        diffuseColor.rgb *= 1.0 - 0.32 * wetPatch * (1.0 - dry / 0.235);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Leave the sky's colour in the shadows, especially under the lip of a wave.
        float up = inverseTransformDirection(geometryNormal, viewMatrix).y;
        vec3 bounce = material.diffuseColor * vec3(0.135, 0.13, 0.12) * (1.0 - 0.6 * up);
        #if NUM_DIR_LIGHTS == 1
          vec3 fill = material.diffuseColor * directionalLights[0].color * (0.021 + 0.009 * up);
          bounce = mix(bounce, fill + (0.22 + 0.25 * up) * reflectedLight.indirectDiffuse, vSkin);
        #endif
        reflectedLight.indirectDiffuse += bounce;
        reflectedLight.indirectSpecular *= 1.0 - vSkin * (0.49 - 0.21 * wet);`)
      .replace('#include <roughnessmap_fragment>', `
        float wet = 1.0 - smoothstep(0.0, 0.23, dry);
        vec4 pores = texture2D(detail, vNormalMapUv * 35.0) - 0.5;
        float roughnessFactor = clamp(look.a + dry * vSuit + vSkin * (0.31 * pores.a - 0.09 * wet), 0.34 * vSkin, 1.0);`)
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
        #if NUM_DIR_LIGHTS == 1
          // Measure curvature before adding pore detail. Distances are in metres.
          float radiusInv = length(fwidth(nonPerturbedNormal)) / max(0.00001, length(fwidth(vViewPosition)));
          float curvature = clamp(radiusInv * 0.003, 0.08, 1.0);
          vec3 L = directLight.direction;
          float NL = dot(geometryNormal, L);
          float broad = dot(nonPerturbedNormal, L);
          vec3 spread = texture2D(scatter, vec2(0.5 + 0.5 * broad, curvature)).rgb;
          spread += vec3(0.26, 0.48, 0.68) * (max(NL, 0.0) - max(broad, 0.0));
          vec3 diffuse = directLight.color * BRDF_Lambert(material.diffuseColor) * max(spread, 0.0);
          // The shadow map blocks the far surface of the ear, so use the incident sunlight here.
          float through = vThin * smoothstep(0.0, 0.7, -broad) * (0.28 + 0.72 * saturate(dot(-L, geometryViewDir)));
          diffuse += directionalLights[0].color * vec3(0.068, 0.018, 0.008) * through * sqrt(material.diffuseColor);
          reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, diffuse, vSkin);
          // Share the reflected light between the skin and its smoother surface film.
          float film = mix(0.07, 0.49, wet) * vSkin * (1.0 - smoothstep(0.38, 0.64, roughnessFactor));
          reflectedLight.directSpecular *= 1.0 - vSkin * (0.4 - 0.18 * wet);
          float alpha = mix(0.095, 0.052, wet);
          float NH = saturate(dot(geometryNormal, normalize(L + geometryViewDir)));
          float gloss = D_GGX(alpha, NH) * V_GGX_SmithCorrelated(alpha, saturate(NL), dotNVms);
          reflectedLight.directSpecular = mix(reflectedLight.directSpecular, directLight.color * (0.028 * gloss * saturate(NL)), film);
        #endif`)
      .replace('#include <normal_fragment_maps>', `
        vec4 slopes = texture2D(normalMap, vNormalMapUv) * 2.0 - 1.0;
        slopes.xy += 0.29 * pores.xy * vSkin;
        diffuseColor.rgb *= 1.0 + 0.27 * pores.z * vSkin;
        normal = normalize(tbn * normalize(vec3(slopes.xy + slopes.zw * vBent, 1.0)));`);
  };
  return material;
}
