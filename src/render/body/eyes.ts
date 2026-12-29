import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial, type Vector2 } from 'three';
import type { BodyFile } from './bodyFile.ts';

/**
 * Cross sections in millimetres. The iris dips towards the pupil. The clear
 * cornea bulges out in front of it and joins the tear film over the white.
 */
function surface(body: BodyFile, clear: boolean) {
  const pos: number[] = [], offsets: number[] = [], index: number[] = [];
  const { eyeR, lid, lower } = body.joints;
  const centre = 0.55 * lid.y + 0.45 * lower.y;
  const width = 48;
  for (const sign of [-1, 1]) {
    const start = pos.length / 3;
    const eye = sign === 1 ? eyeR : body.joints.eyeL;
    for (const [j, r] of [0, 2, 3.5, 4.8, 5.7, 6.2, 7, 9, 11, 13, 15, 16.5].entries()) {
      const curve = Math.sqrt(18 * 18 - r * r) - 18;
      const front = clear ? curve + 0.09 + Math.max(0, 1 - r * r / 39) * 0.95 : Math.min(curve, -1.54 + 0.014 * r * r);
      const ring = pos.length / 3;
      for (let k = 0; k < (j ? width : 1); k++) {
        const a = k / width * Math.PI * 2;
        const y = r * Math.cos(a), z = r * Math.sin(a);
        // Tuck the white behind the lower lid and outer corner.
        const tuck = Math.min(0, y + 1) * 0.26 - Math.max(0, z * sign - 7) * 0.47;
        pos.push(lower.x - 0.00062 + (front + tuck) * 0.001, centre + y * 0.001, eye.z + z * 0.001);
        offsets.push(z, y, sign);
        if (!j) continue;
        // One shared tip keeps the highlight smooth across the pupil.
        const i = ring + k, n = ring + (k + 1) % width;
        if (j === 1) index.push(start, i, n);
        else index.push(i - width, i, n, i - width, n, n - width);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('offset', new BufferAttribute(new Float32Array(offsets), 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

const socket = /* glsl */ `
  varying vec2 irisAt, lidAt;
  uniform float opening, lowerLid;
  uniform vec3 tint;
  // The moving upper lid shades the iris. Distances are measured from the gaze axis.
  float shade() {
    float gap = opening - lidAt.y - 0.023 * lidAt.x * lidAt.x;
    return 0.17 + 0.83 * smoothstep(0.4, 5.9, gap);
  }
`;

const pigment = /* glsl */ `
  float r = length(irisAt);
  float angle = atan(irisAt.y, irisAt.x + 0.00001);
  float rays = 0.12 * sin(69.0 * angle + r) + 0.14 * sin(41.0 * angle - r * 2.0) + 0.14 * sin(19.0 * angle);
  vec3 iris = mix(tint * vec3(1.47, 1.0, 0.55), tint, smoothstep(2.6, 4.5, r + rays));
  iris *= (1.0 + rays) * (1.0 - 0.88 * smoothstep(4.72, 5.94, r + rays * 0.3));
  iris = mix(vec3(0.003, 0.002, 0.002), iris, smoothstep(2.48, 2.87, r));
  vec3 white = mix(vec3(0.46, 0.45, 0.42), vec3(0.32, 0.21, 0.18), smoothstep(7.5, 13.0, r));
  vec3 eye = mix(iris, white, smoothstep(5.87, 6.72, r));
  float duct = 1.0 - smoothstep(-11.2, -8.1, lidAt.x);
  diffuseColor.rgb = mix(eye, vec3(0.33, 0.135, 0.105), duct) * shade();
`;

/** Two eyes fix on one point 2.5 m ahead. The lids stay put when the eyes turn. */
export function eyes(body: BodyFile, gaze: { value: Vector2 }, opening: { value: number }) {
  const pair = new Group();
  const lowerLid = 0.55 * (body.joints.lid.y - body.joints.lower.y) * 1000;
  const tint = new Color(({ maya: 0x72857e, teo: 0x824924, noa: 0x64371e, sal: 0x64786b })[body.rider]);
  for (const clear of [false, true]) {
    const material = new MeshStandardMaterial({ roughness: clear ? 0.115 : 0.87, transparent: clear, depthWrite: !clear });
    material.customProgramCacheKey = () => clear ? 'cornea' : 'iris';
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { gaze, opening, lowerLid: { value: lowerLid }, tint: { value: tint }, spacing: { value: body.joints.eyeR.z } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 offset;
          varying vec2 irisAt, lidAt;
          uniform float spacing, opening;
          uniform vec2 gaze;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          irisAt = offset.xy;
          vec2 shift = -17.0 * (gaze * (PI / 0.07) + vec2(offset.z * spacing / 2.5, 0.0));
          shift *= 1.0 - smoothstep(6.5, 16.5, length(irisAt));
          lidAt = (offset.xy + shift) * vec2(offset.z, 1.0);
          transformed.zy += 0.001 * shift;
          transformed.x -= 0.002 * (1.0 - smoothstep(-2.0, 1.0, opening));`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + socket);
      if (clear) {
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
          float fresnel = pow(1.0 - saturate(dot(geometryViewDir, geometryNormal)), 5.0);
          float wetLine = 1.0 - smoothstep(0.0, 0.62, abs(lidAt.y + lowerLid - 0.71 - 0.012 * lidAt.x * lidAt.x));
          vec3 reflected = reflect(-geometryViewDir, geometryNormal);
          vec3 sky = inverseTransformDirection(reflected, viewMatrix);
          float sheen = smoothstep(-0.03, 0.09, sky.y) * (1.0 - smoothstep(0.34, 0.74, sky.y));
          vec3 reflection = totalSpecular + iblIrradiance * (0.065 * sheen + 0.19 * wetLine);
          #if NUM_DIR_LIGHTS == 1
            vec3 bright = normalize(geometryViewDir + 0.58 * directLight.direction);
            float glint = pow(saturate(dot(reflected, bright)), 221.0);
            reflection += directLight.color * (0.92 * glint + 0.005 * sheen + 0.014 * wetLine);
          #endif
          diffuseColor.a = 0.022 + 0.16 * fresnel + 0.21 * wetLine;
          outgoingLight = reflection * (0.08 + 0.92 * shade()) / diffuseColor.a;
          #include <opaque_fragment>`);
      } else {
        shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', pigment)
          .replace('#include <opaque_fragment>', `
            outgoingLight = totalDiffuse * 0.35 + diffuseColor.rgb * iblIrradiance * 0.16;
            #if NUM_DIR_LIGHTS == 1
              outgoingLight += diffuseColor.rgb * directionalLights[0].color * 0.039;
            #endif
            #include <opaque_fragment>`);
      }
    };
    const layer = new Mesh(surface(body, clear), material);
    layer.receiveShadow = !clear;
    pair.add(layer);
  }
  return pair;
}
