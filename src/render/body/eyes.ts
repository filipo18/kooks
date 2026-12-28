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
      for (let k = 0; k < width; k++) {
        const a = k / width * Math.PI * 2;
        const y = r * Math.cos(a), z = r * Math.sin(a);
        // Tuck the white behind the lower lid and outer corner.
        const tuck = Math.min(0, y + 1) * 0.26 - Math.max(0, z * sign - 7) * 0.47;
        pos.push(lower.x - 0.00062 + (front + tuck) * 0.001, centre + y * 0.001, eye.z + z * 0.001);
        offsets.push(z, y, sign);
        if (!j) continue;
        const i = start + (j - 1) * width + k, n = start + (j - 1) * width + (k + 1) % width;
        index.push(i, i + width, n + width);
        if (j > 1) index.push(i, n + width, n);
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
  uniform float opening;
  uniform vec3 tint;
  // The moving upper lid shades the iris. Distances are measured from the gaze axis.
  float shade() {
    float gap = opening - lidAt.y - 0.023 * lidAt.x * lidAt.x;
    return 0.12 + 0.88 * smoothstep(0.3, 7.1, gap);
  }
`;

const pigment = /* glsl */ `
  float r = length(irisAt);
  float angle = atan(irisAt.y, irisAt.x + 0.00001);
  float rays = 0.12 * sin(69.0 * angle + r) + 0.14 * sin(41.0 * angle - r * 2.0) + 0.14 * sin(19.0 * angle);
  vec3 iris = mix(tint * vec3(1.47, 1.0, 0.55), tint, smoothstep(2.6, 4.5, r + rays));
  iris *= (1.0 + rays) * (1.0 - 0.88 * smoothstep(4.72, 5.94, r + rays * 0.3));
  iris = mix(vec3(0.003, 0.002, 0.002), iris, smoothstep(2.48, 2.87, r));
  vec3 white = mix(vec3(0.35, 0.34, 0.31), vec3(0.29, 0.195, 0.16), smoothstep(7.5, 13.0, r));
  vec3 eye = mix(iris, white, smoothstep(5.87, 6.72, r));
  float duct = 1.0 - smoothstep(-11.2, -8.1, lidAt.x);
  diffuseColor.rgb = mix(eye, vec3(0.33, 0.135, 0.105), duct) * shade();
`;

/** Two eyes fix on one point 2.5 m ahead. The lids stay put when the eyes turn. */
export function eyes(body: BodyFile, gaze: { value: Vector2 }, opening: { value: number }) {
  const pair = new Group();
  const tint = new Color(({ maya: 0x62847b, teo: 0x824924, noa: 0x64371e, sal: 0x64786b })[body.rider]);
  for (const clear of [false, true]) {
    const material = new MeshStandardMaterial({ roughness: clear ? 0.115 : 0.87, transparent: clear, depthWrite: !clear });
    material.customProgramCacheKey = () => clear ? 'cornea' : 'iris';
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { gaze, opening, tint: { value: tint }, spacing: { value: body.joints.eyeR.z } });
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
          float wetLine = 1.0 - smoothstep(0.0, 0.45, abs(lidAt.y + 3.42 - 0.013 * lidAt.x * lidAt.x));
          vec3 sky = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
          float sheen = smoothstep(0.0, 0.22, sky.y) * (1.0 - smoothstep(0.45, 0.87, sky.y));
          float wet = 0.016 + 0.16 * fresnel + 0.23 * wetLine;
          float glint = pow(saturate(dot(sky, normalize(vec3(0.91, 0.33, -0.29)))), 250.0);
          vec3 reflection = 0.65 * totalSpecular + vec3(0.016, 0.024, 0.032) * sheen + vec3(0.075, 0.06, 0.05) * wetLine;
          diffuseColor.a = wet;
          outgoingLight = (reflection * (0.18 + 0.82 * shade()) + vec3(1.0) * glint) / wet;
          #include <opaque_fragment>`);
      } else {
        shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', pigment)
          .replace('#include <opaque_fragment>', 'outgoingLight = totalDiffuse * 0.36 + diffuseColor.rgb * 0.23;\n#include <opaque_fragment>');
      }
    };
    const layer = new Mesh(surface(body, clear), material);
    layer.receiveShadow = !clear;
    pair.add(layer);
  }
  return pair;
}
