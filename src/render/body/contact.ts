import { Vector3, Vector4, type WebGLProgramParametersWithUniforms } from 'three';
import { WITH_SHORTS } from './bones.ts';
import type { Skeleton } from './skeleton.ts';

// Two endpoints per limb, with the radius in metres in w. The shoulder girdle,
// ribs and head span the middle. These block the sky, independently of the sun.
const PAIRS = 11;

export class Contact {
  readonly limbs = { value: Array.from({ length: 2 * PAIRS }, () => new Vector4()) };
  readonly soles = { value: Array.from({ length: 4 }, () => new Vector3()) };
  readonly deck = { value: new Vector4(0, 0, 0, 1) };

  follow(skeleton: Skeleton): void {
    let i = 0;
    const end = (p: Vector3, r: number) => this.limbs.value[i++].set(p.x, p.y, p.z, r);
    const at = (name: string) => skeleton.at(name, name);
    end(at('pelvis'), 0.123);
    end(at('spine4'), 0.121);
    for (const s of ['L', 'R']) end(at('chest').lerp(skeleton.at('upper1' + s, 'shoulder' + s), 0.51), 0.098);
    end(at('neck2'), 0.062);
    end(at('head'), 0.099);
    for (const [k, s] of ['L', 'R'].entries()) {
      const elbow = skeleton.at('fore1' + s, 'elbow' + s);
      const knee = skeleton.at('shin1' + s, 'knee' + s);
      end(skeleton.at('upper1' + s, 'shoulder' + s), 0.062);
      end(elbow, 0.043);
      end(elbow, 0.045);
      end(at('hand' + s), 0.029);
      end(skeleton.at('thigh1' + s, 'hip' + s), 0.093);
      end(knee, 0.063);
      end(knee, 0.055);
      const ankle = at('foot' + s);
      end(ankle, 0.034);
      // The heel can come up independently of the ball of the foot.
      const ball = at('toes' + s);
      const up = new Vector3(0, 1, 0).applyQuaternion(skeleton.turn('foot' + s));
      this.soles.value[2 * k].copy(ankle).addScaledVector(up, 0.029 - skeleton.ankle);
      this.soles.value[2 * k + 1].copy(ball).lerp(skeleton.at('toes' + s, 'toeTip' + s), 0.45);
    }
    this.deck.value.set(0, 0, 0, 1);
  }

  light(shader: WebGLProgramParametersWithUniforms): void {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float woven; centroid varying float vHem;')
      .replace('#include <project_vertex>', `${FLEX}\n#include <project_vertex>`);
    shader.uniforms.limbs = this.limbs;
    shader.uniforms.deckPlane = this.deck;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${OCCLUSION}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${FILL}`);
  }
}

// Fabric beyond the joint moves with one bone, but its creases still
// deepen with the bend. The same applies to the calf and shoulder blade.
const bend = (bone: string) => `bends[position.z < 0.0 ? ${WITH_SHORTS.indexOf(bone + 'L')} : ${WITH_SHORTS.indexOf(bone + 'R')}]`;
const FLEX = /* glsl */ `
  float side = abs(position.z);
  float jointBend = position.y < 0.735 ? ${bend('kneeHalf')} : ${bend('hipHalf')};
  if (position.y > 1.17 || side > 0.263) {
    jointBend = mix(${bend('shoulderHalf')}, ${bend('elbowHalf')}, smoothstep(0.255, 0.345, side));
  }
  vBent = max(vBent, 0.82 * jointBend);
  if (kind.x > 0.0) {
    // The jersey tightens quickly once a joint bends. Loose shorts
    // already have creases in their mesh, so keep the fine folds shallow.
    float tension = smoothstep(0.2, 0.83, vBent);
    vBent = mix(0.16 + 1.06 * tension, 0.73 * vBent, woven);
  }
  // Measure from the tilted opening of the shorts. It rides up behind
  // a bent knee and swings with the cloth even after the leg stops.
  vHem = 0.0;
  if (woven > 0.5 && position.y < 0.68 && position.y > 0.39 && kind.x < 0.0) {
    mat4 hem = getBoneMatrix(position.z < 0.0 ? ${WITH_SHORTS.indexOf('hemL')}.0 : ${WITH_SHORTS.indexOf('hemR')}.0);
    vec3 up = normalize(cross(hem[2].xyz, hem[0].xyz));
    vec3 opening = (hem * vec4(0.034, 0.597, sign(position.z) * 0.126, 1.0)).xyz;
    vHem = smoothstep(-0.046, 0.009, dot(up, transformed - opening)) * smoothstep(0.464, 0.54, position.y);
  }
`;

const OCCLUSION = /* glsl */ `
  centroid varying float vHem;
  uniform vec4 limbs[${2 * PAIRS}], deckPlane;

  float openSky(vec3 p, vec3 n) {
    // At the nearest point of each limb, estimate how much of a hemisphere
    // it hides. A surface facing out of its own limb sees none of it.
    float shade = 0.0;
    for (int i = 0; i < ${2 * PAIRS}; i += 2) {
      vec4 a = limbs[i], axis = limbs[i + 1] - a;
      vec3 d = a.xyz - p;
      float t = saturate(-dot(d, axis.xyz) / max(0.0001, dot(axis.xyz, axis.xyz)));
      d += t * axis.xyz;
      float r = a.w + t * axis.w;
      float inv = inversesqrt(max(dot(d, d), r * r));
      float toward = saturate((dot(n, d) + 0.38 * r) * inv);
      shade += toward * max(0.0, pow2(r * inv) - 0.035);
    }
    return max(0.16, exp2(-2.1 * shade));
  }
`;

const FILL = /* glsl */ `
  #ifdef WET_FILM
    vec3 surface = cameraPosition - vViewPosition * mat3(viewMatrix);
    vec3 outward = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
    float visibleSky = openSky(surface, outward);
    float gap = dot(deckPlane, vec4(surface, 1.0));
    float shelter = smoothstep(0.0, 0.057, gap);
    visibleSky *= mix(0.29, 1.0, shelter) * (1.0 - 0.71 * vHem);
    // The bright upper sky and the darker green wall meet at the horizon.
    // The shore side is warmer and gets much less light from the water.
    float high = smoothstep(-0.54, 0.96, n.y);
    float wall = saturate(0.44 - 0.54 * n.x - 0.23 * n.y + 0.38 * wash.z);
    vec3 above = vec3(0.26, 0.35, 0.51) * high * high;
    vec3 below = vec3(0.053, 0.119, 0.107) * wall;
    vec3 skyLight = skyFill * (above + below);
    reflectedLight.indirectDiffuse *= mix(1.0, 0.46 + 0.49 * high, wet);
    reflectedLight.indirectDiffuse += material.diffuseColor * skyLight * wet;
    float fabric = woven * vSuit;
    float rubber = vSuit - fabric;
    // The jersey face of a suit scatters light, even when damp. A
    // smooth reflection only survives on small patches of standing water.
    float soaked = 1.0 - smoothstep(0.49, 0.645, look.a);
    float sheen = 1.0 - 0.94 * fabric - rubber * (0.88 - wet * (0.115 + 0.31 * soaked));
    // The top of a compressed fold catches the sky. Long ridges along
    // the waist need less of this than the small folds inside a joint.
    float exposed = smoothstep(0.13, 0.29, abs(vRest.y - 0.98));
    float curl = saturate(crease) * high * rubber * wet * (0.21 + 0.52 * exposed);
    reflectedLight.indirectDiffuse += skyFill * vec3(0.048, 0.061, 0.078) * curl;
    float bare = vSkin * (1.0 - smoothstep(1.46, 1.57, vRest.y));
    float filmPatch = 1.0 - smoothstep(0.47, 0.67, look.a);
    sheen *= 1.0 - bare * mix(0.52 * filmPatch, 0.8 - 0.88 * filmPatch, wet);
    // Light scattered through skin softens the transition from the
    // shaded underside of the thigh to the sunlit calf.
    float leg = bare * wet * (1.0 - smoothstep(0.08, 0.24, abs(vRest.y - 0.64)));
    reflectedLight.indirectDiffuse += material.diffuseColor * skyFill * vec3(0.14, 0.094, 0.083) * leg * (1.0 - high);
    reflectedLight.indirectSpecular += skyLight * (0.022 + 0.33 * edge) * (0.39 + coat) * wet;
    reflectedLight.indirectSpecular *= visibleSky * sheen * (1.0 - 0.52 * vSkin * (1.0 - high) * wet);
    reflectedLight.directSpecular *= sheen * mix(visibleSky, 1.0, 0.68);
    #if NUM_DIR_LIGHTS == 1
      // At sunset the warm direct light belongs on sun-facing edges.
      // Keep the shaded side cool even when the horizon in the panorama is gold.
      vec3 sun = inverseTransformDirection(L, viewMatrix);
      float low = (1.0 - smoothstep(0.16, 0.43, sun.y)) * wet;
      float turned = 1.0 - smoothstep(-0.15, 0.22, broad);
      reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(0.53, 0.73, 0.95), low);
      reflectedLight.directDiffuse *= 1.0 - 0.69 * low * turned * vSkin;
      float sunEdge = edge * smoothstep(-0.02, 0.44, NL);
      reflectedLight.directSpecular += directLight.color * sunEdge * wet
        * (vSkin * (0.025 + 0.25 * low) * (1.0 - bare * 0.58 * (1.0 - filmPatch)) + rubber * (0.018 + 0.047 * soaked));
      // From the riding camera, the sun's reflection on a whole limb reads as varnish, and on
      // the back of a thigh as a pale patch. Leave only enough of it to look wet.
      reflectedLight.directSpecular *= 1.0 - wet * (0.62 * vSkin + 0.78 * vSuit);
    #endif
    reflectedLight.indirectDiffuse *= visibleSky;
  #endif
`;

/** Soft contact beneath each foot on the glass and on the tail pad. */
export function shadeDeck(shader: WebGLProgramParametersWithUniforms, soles?: Contact['soles']): void {
  // The upright board in the menu uses the same program, with no rider on it.
  shader.uniforms.soles = soles ?? { value: Array.from({ length: 4 }, () => new Vector3(0, -10, 0)) };
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 soles[4];')
    .replace('#include <opaque_fragment>', `
      vec3 surface = cameraPosition - vViewPosition * mat3(viewMatrix);
      for (int i = 0; i < 4; i += 2) {
        vec3 a = soles[i] - surface, axis = soles[i + 1] - soles[i];
        float t = saturate(-dot(a, axis) / max(0.001, dot(axis, axis)));
        float gap = length(a + t * axis);
        outgoingLight *= 0.25 + 0.75 * smoothstep(0.029, 0.082, gap);
      }
      #include <opaque_fragment>`);
}
