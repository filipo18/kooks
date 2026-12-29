import { MeshStandardMaterial, Texture, Vector3, type Vector2, type WebGLRenderer } from 'three';
import { BOUNCE } from '../shaders/bounce.ts';
import { drawOnto } from '../drawOnto.ts';
import { SUIT_FRAGMENT, SUIT_VERTEX } from '../shaders/suit.ts';
import { skinDetails } from './dermis.ts';
import type { Contact } from './contact.ts';
import { WITH_SHORTS } from './bones.ts';
import type { BodyFile } from './bodyFile.ts';

/** How wide the body's picture is, pixels. */
const WIDE = 2048;
// A 512-pixel square in the original UVs covers the face from chin to hairline.
const PORTRAIT = new Vector3(1536 / WIDE, 736 / WIDE, 4);
/** The eyes' picture: where its middle is, and how far a half turn of the eye is from it. Also in scripts/makeSurfer.ts. */
const EYE = new Vector3(0.9, 0.9, 0.07);

/** Draws the body's two pictures once: colour with roughness, and the slopes of seams and skin with the slopes of folds. */
const draw = (renderer: WebGLRenderer, { joints: J, full, rider }: BodyFile, photo: Texture, portrait: boolean) => drawOnto(renderer, full, SUIT_VERTEX, SUIT_FRAGMENT, {
  ...Object.fromEntries(['shoulder', 'elbow', 'hand', 'hip', 'knee', 'foot', 'toes', 'eye'].map((name) => [name, { value: J[`${name}R`] }])),
  fingerJoints: { value: [1, 2, 3, 4, 5].flatMap(f => [1, 2, 3].map(k => J[`finger${f}${k}R`])) },
  skinPhoto: { value: photo }, windowUV: { value: portrait ? PORTRAIT : new Vector3(0, 0, 1) },
  rider: { value: { maya: 0, teo: 1, noa: 2, sal: 3 }[rider] },
  lip: { value: J.lip }, corner: { value: J.corner }, lid: { value: J.lid }, lower: { value: J.lower },
  head: { value: J.head }, neck: { value: J.neck1 }, tips: { value: [1, 2, 3, 4, 5].map((f) => J[`finger${f}4R`]) }, middleOfEye: { value: EYE },
}, portrait ? 1024 : WIDE, portrait ? 1024 : WIDE);

/** How far each joint is bent, 0 to 1, in the order of the bones. */
export type Bends = { value: Float32Array };

/** Bake before creating the meshes so each step can run in a separate frame. */
export function prepareSkin(renderer: WebGLRenderer, body: BodyFile) {
  const photo = new Texture(body.photo);
  photo.flipY = false;
  photo.needsUpdate = true;
  let maps: Texture[] = [];
  try {
    maps = draw(renderer, body, photo, false);
    const [look, slopes] = maps;
    const [face, relief] = draw(renderer, body, photo, true);
    return { look, slopes, face, relief };
  } catch (error) {
    maps[0]?.renderTarget?.dispose();
    throw error;
  } finally {
    photo.dispose();
  }
}

export type Skin = ReturnType<typeof prepareSkin>;

export function disposeSkin({ look, face }: Skin) {
  look.renderTarget?.dispose();
  face.renderTarget?.dispose();
}

/** Rubber and skin share a material. The folds deepen where the joints bend. */
export function suitMaterial(
  body: BodyFile, pictures: Skin, bends: Bends, gaze: { value: Vector2 }, dry: { value: number }, wash: { value: Vector3 }, contact: Contact,
): MeshStandardMaterial {
  const { look, slopes, face, relief } = pictures;
  const { scatter, detail } = skinDetails();
  const material = new MeshStandardMaterial({ map: look, normalMap: slopes, roughness: 1, metalness: 0 });
  material.addEventListener('dispose', () => {
    disposeSkin(pictures);
    scatter.dispose();
    detail.dispose();
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.faceMap = { value: face };
    shader.uniforms.faceSlopes = { value: relief };
    shader.uniforms.portrait = { value: PORTRAIT };
    shader.uniforms.scatter = { value: scatter };
    shader.uniforms.detail = { value: detail };
    shader.uniforms.socket = { value: body.joints.eyeR };
    shader.uniforms.bends = bends;
    shader.uniforms.gaze = gaze;
    shader.uniforms.dry = dry;
    shader.uniforms.wash = wash;
    // Board shorts are thin cloth. The suits are rubber and keep more of a wet shine.
    shader.uniforms.woven = { value: body.rider === 'teo' ? 1 : 0 };
    // Only the full mesh has face shapes. The simple ride keeps the original lighting.
    if (shader.morphTargets) shader.fragmentShader = '#define WET_FILM\n' + shader.fragmentShader;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec2 gaze;
        uniform float dry;
        uniform vec3 socket;
        uniform float bends[${WITH_SHORTS.length}];
        attribute vec2 kind;
        varying vec3 vRest;
        // Between samples, a value can run past its triangle and turn a pixel black. Centroid keeps it inside.
        centroid varying float vBent, vSkin, vSuit, vThin, vCheek;`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        vRest = position;
        vMapUv += max(0.0, kind.y) * gaze;
        // The small eye spheres give way to the separate irises and corneas up close.
        if (kind.y > 0.5 && dry > 0.0) transformed = vec3(0.0);
        vec3 face = vec3(position.xy, abs(position.z)) - socket;
        float ear = smoothstep(0.035, 0.048, face.z) * (1.0 - smoothstep(0.021, 0.046, abs(face.y + 0.015)));
        float nose = smoothstep(0.028, 0.046, face.x) * (1.0 - smoothstep(0.011, 0.022, abs(position.z)));
        vThin = 0.6 * ear + 0.65 * nose * (1.0 - smoothstep(0.015, 0.03, abs(face.y + 0.036)));
        vCheek = smoothstep(-0.122, -0.07, face.y) * (1.0 - smoothstep(-0.02, 0.02, face.y))
          * smoothstep(0.023, 0.054, abs(position.z)) * smoothstep(-0.06, 0.0, face.x);
        vSuit = smoothstep(-1.0, 1.0, kind.x);
        vSkin = (1.0 - smoothstep(-8.0, 0.0, kind.x)) * (1.0 - max(0.0, kind.y));
        vBent = skinWeight.x * bends[int(skinIndex.x)] + skinWeight.y * bends[int(skinIndex.y)] + skinWeight.z * bends[int(skinIndex.z)] + skinWeight.w * bends[int(skinIndex.w)];`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest; centroid varying float vBent, vSkin, vSuit, vThin, vCheek; uniform float dry, woven; uniform vec3 portrait, wash; uniform sampler2D scatter, detail, faceMap, faceSlopes;')
      .replace('#include <map_fragment>', `
        vec4 look = texture2D(map, vMapUv);
        vec4 slopes = texture2D(normalMap, vNormalMapUv);
        // Oil lies over the pores in patches, so read how shiny the skin is without its grain.
        float evenShine = look.a;
        if (dry > 0.0) {
          vec2 uv = (vMapUv - portrait.xy) * portrait.z;
          vec2 edge = abs(uv - 0.5);
          float weight = vSkin * (1.0 - smoothstep(0.43, 0.49, max(edge.x, edge.y)));
          look = mix(look, texture2D(faceMap, uv), weight);
          evenShine = mix(texture2D(map, vMapUv, 3.0).a, texture2D(faceMap, uv, 4.0).a, weight);
          slopes = mix(slopes, texture2D(faceSlopes, uv), weight);
        }
        diffuseColor.rgb *= pow(look.rgb, vec3(2.2));
        float wetPatch = vSuit * (1.0 - smoothstep(0.36, 0.65, look.a));
        diffuseColor.rgb *= 1.0 - 0.12 * wetPatch * (1.0 - dry / 0.235);
        // The soft light on the beach lifts the dye, so hold it down there.
        diffuseColor.rgb *= 1.0 - 0.3 * vSuit * dry / 0.235;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        ${BOUNCE}
        // Leave the sky's colour in the shadows, especially under the lip of a wave.
        vec3 n = inverseTransformDirection(geometryNormal, viewMatrix);
        float up = n.y;
        vec3 bounce = material.diffuseColor * skyFill * vec3(0.135, 0.13, 0.12) * (1.0 - 0.6 * up);
        #if NUM_DIR_LIGHTS == 1
          vec3 fill = material.diffuseColor * directionalLights[0].color * (0.026 + 0.005 * up);
          // Light that crosses the boundary of a shadow travels farther in
          // red. Keep some warm light in the skin even under the chin.
          float shade = 1.0 - smoothstep(-0.15, 0.54, broad);
          vec3 warm = mix(vec3(1.0), vec3(1.1, 0.965, 0.91), shade);
          bounce = mix(bounce, warm * fill + (0.12 + 0.18 * up) * reflectedLight.indirectDiffuse, vSkin);
          reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(1.05, 0.98, 0.94), vSkin * shade);
        #endif
        #ifdef WET_FILM
          float sea = saturate(0.35 - 0.5 * n.y - 0.35 * n.x + 0.35 * wash.z);
          vec3 water = skyFill * vec3(0.062, 0.22, 0.23) * sea * wet;
          bounce += (water + 0.14 * skyFill * vSuit * wet) * material.diffuseColor;
          float ridge = saturate(1.65 * crease + 0.7 * smoothstep(1.29, 1.44, vRest.y)
            + 0.51 * (1.0 - smoothstep(0.012, 0.08, abs(vRest.z))) + 0.48 * flow);
          float cloth = vSuit * wet * (1.0 - ridge);
          reflectedLight.indirectSpecular *= 1.0 - 0.68 * cloth;
          vec3 coatNormal = normalize(mix(nonPerturbedNormal, geometryNormal, 0.6));
          float edge = pow2(1.0 - saturate(dot(geometryViewDir, coatNormal)));
          vec3 reflected = mix(skyFill * vec3(0.068, 0.098, 0.14), water, sea);
          reflectedLight.indirectSpecular += reflected * (0.02 + 0.76 * edge) * (1.0 - 0.81 * cloth) * (0.31 + 0.69 * coat) * wet;
          #if NUM_DIR_LIGHTS == 1
            float rim = edge * smoothstep(-0.15, 0.64, NL);
            reflectedLight.directSpecular += directLight.color * rim * (0.014 + 0.078 * coat) * (0.31 + 0.69 * wet) * (1.0 - vSuit * (0.7 * woven + 0.6 * (1.0 - wet) * (1.0 - woven)));
          #endif
        #endif
        reflectedLight.indirectDiffuse += bounce;
        reflectedLight.indirectSpecular *= 1.0 - vSkin * (0.81 - 0.41 * wet);`)
      .replace('#include <roughnessmap_fragment>', `
        float wet = 1.0 - smoothstep(0.0, 0.23, dry);
        vec4 pores = texture2D(detail, vNormalMapUv * 35.0, -2.0 * dry) - 0.5;
        #ifdef WET_FILM
          // Let water run down the standing body and fade the pattern below a pixel.
          float run = dot(vRest, vec3(47.0, 21.0, -32.0)) + 6.1 * wash.y;
          float phase = run + 1.8 * sin(62.0 * vRest.z + 23.0 * vRest.x);
          float streak = sin(phase);
          float flow = wash.x * (0.54 + 0.46 * streak) * (1.0 - smoothstep(0.5, 1.7, fwidth(phase)));
          float coat = saturate((0.57 - look.a) * 2.8 + 0.31 + flow);
          float roughnessFactor = clamp(look.a + 0.36 * pores.a * vSkin - 0.066 * wet - 0.082 * coat * wet + dry * vSuit, 0.27, 1.0);
          diffuseColor.rgb *= 1.0 - vSuit * (0.04 + 0.06 * flow) - vSkin * (0.04 * wet + 0.07 * flow);
        #else
          float roughnessFactor = clamp(look.a + dry * vSuit + vSkin * (0.31 * pores.a - 0.09 * wet), 0.34 * vSkin, 1.0);
        #endif`)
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
          float through = vThin * smoothstep(-0.26, 0.61, -broad) * (0.53 + 0.47 * saturate(dot(-L, geometryViewDir)));
          diffuse += directionalLights[0].color * vec3(0.072, 0.018, 0.007) * (1.0 - 0.55 * wet) * through * sqrt(material.diffuseColor);
          #if NUM_SPOT_LIGHTS > 0
            // Replace just the sun so the rim and reflected northern lights survive.
            vec3 mirrored = F_Schlick(material.specularColor, material.specularF90, saturate(dot(geometryViewDir, normalize(L + geometryViewDir))));
            reflectedLight.directDiffuse += vSkin * (diffuse - directLight.color * BRDF_Lambert(material.diffuseColor) * saturate(NL) * (1.0 - mirrored));
          #else
            reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, diffuse, vSkin);
          #endif
          // Short down catches grazing light on the cheek.
          float fuzz = vCheek * pow2(1.0 - saturate(dot(nonPerturbedNormal, geometryViewDir)));
          reflectedLight.directDiffuse += directionalLights[0].color * sqrt(material.diffuseColor) * fuzz * dry * 0.24 * smoothstep(-0.45, 0.34, broad);
          // Share the reflected light between the skin and its smoother surface film.
          float oil = 1.0 - smoothstep(0.35, 0.57, mix(evenShine, roughnessFactor, wet));
          float film = mix(0.34, 0.49, wet) * vSkin * oil;
          reflectedLight.directSpecular *= 1.0 - vSkin * mix(0.93, 0.52 - 0.33 * oil, wet);
          float alpha = mix(0.17, 0.052, wet);
          #ifdef WET_FILM
            film += (0.09 + 0.38 * coat) * vSuit * mix(0.08, 1.0, wet) * (1.0 - 0.6 * woven) + 0.12 * coat * vSkin * wet;
            alpha = mix(mix(0.17, 0.079, wet), 0.16, vSuit) + min(radiusInv * 0.0014, 0.13);
          #endif
          // On dry skin every pore would flash by itself and look like glitter, so the film lies smoother than the pores.
          vec3 filmNormal = normalize(mix(nonPerturbedNormal, geometryNormal, mix(0.38, 1.0, max(wet, vSuit))));
          float NH = saturate(dot(filmNormal, normalize(L + geometryViewDir)));
          float gloss = D_GGX(alpha, NH) * V_GGX_SmithCorrelated(alpha, saturate(NL), dotNVms);
          reflectedLight.directSpecular = mix(reflectedLight.directSpecular, directLight.color * (0.028 * gloss * saturate(NL)), film);
        #endif`)
      .replace('#include <normal_fragment_maps>', `
        slopes = slopes * 2.0 - 1.0;
        float oiliness = 1.0 - smoothstep(0.4, 0.65, look.a);
        // The neck has far fewer texels per centimetre than the face.
        float grain = vSkin * (0.34 + 0.66 * smoothstep(1.59, 1.64, vRest.y));
        slopes.xy += (0.32 + 0.04 * oiliness) * pores.xy * grain;
        diffuseColor.rgb *= 1.0 + 0.4 * pores.z * grain;
        #ifdef WET_FILM
          slopes.zw *= 1.97;
          float crease = length(slopes.zw) * vBent;
          diffuseColor.rgb *= 1.0 - min(0.49, 0.76 * crease) * vSuit;
          slopes.xy += flow * vec2(0.083, -0.107);
        #endif
        normal = normalize(tbn * normalize(vec3(slopes.xy + slopes.zw * vBent, 1.0)));`);
    contact.light(shader);
  };
  return material;
}
