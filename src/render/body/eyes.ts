import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial, type Vector2 } from 'three';
import type { BodyFile } from './bodyFile.ts';

/**
 * Cross sections in millimetres. The iris dips towards the pupil. The clear
 * cornea bulges out in front of it and joins the tear film over the white.
 */
function surface(body: BodyFile, clear: boolean) {
  const pos: number[] = [], offsets: number[] = [], index: number[] = [];
  const { lid, lower } = body.joints;
  const centre = 0.55 * lid.y + 0.45 * lower.y;
  const width = 48;
  for (const sign of [-1, 1]) {
    const start = pos.length / 3;
    // Fit the iris to the actual opening. The eye bone sits nearer the
    // tear duct on the men, especially when seen from three quarters.
    const rim = sign === 1 ? 0 : body.lashes.length / 2;
    const skin = body.full.attributes.position;
    const across = (skin.getZ(body.lashes[rim]) + skin.getZ(body.lashes[rim + 10])) / 2;
    const eye = sign === 1 ? body.joints.eyeR : body.joints.eyeL;
    for (const [j, r] of [0, 2, 3.5, 4.8, 5.7, 6.2, 7, 9, 11, 13, 15, 16.5].entries()) {
      const curve = Math.sqrt(18 * 18 - r * r) - 18;
      const front = clear ? curve + 0.09 + Math.max(0, 1 - r * r / 39) * 0.95 : Math.min(curve, -1.54 + 0.014 * r * r);
      const axis = eye.z + (across - eye.z) * Math.max(0, Math.min(1, (12 - r) / 6));
      const ring = pos.length / 3;
      for (let k = 0; k < (j ? width : 1); k++) {
        const a = k / width * Math.PI * 2;
        const y = r * Math.cos(a), z = r * Math.sin(a);
        // Tuck the white behind the lower lid and outer corner.
        const tuck = Math.min(0, y + 1) * 0.26 - Math.max(0, z * sign - 7) * 0.47;
        pos.push(lower.x - 0.00062 + (front + tuck) * 0.001, centre + y * 0.001, axis + z * 0.001);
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
  varying vec2 irisAt, lidAt, glintAt;
  uniform float opening, lowerLid;
  uniform vec3 tint;
  // The moving upper lid shades the iris. Distances are measured from the gaze axis.
  float aboveRim() {
    return lidAt.y + lowerLid - 0.46 - 0.017 * lidAt.x * lidAt.x;
  }
  float shade() {
    float gap = opening - lidAt.y - 0.023 * lidAt.x * lidAt.x;
    float lash = 0.22 + 0.78 * smoothstep(0.0, 5.3, gap);
    float corner = 1.0 - 0.32 * smoothstep(6.7, 13.0, abs(lidAt.x));
    return lash * corner * (0.57 + 0.43 * smoothstep(-0.15, 1.4, aboveRim()));
  }
`;

const pigment = /* glsl */ `
  float r = length(irisAt);
  float angle = atan(irisAt.y, irisAt.x + 0.00001);
  float rays = 0.12 * sin(69.0 * angle + r) + 0.14 * sin(41.0 * angle - r * 2.0) + 0.14 * sin(19.0 * angle);
  vec3 iris = mix(tint * vec3(1.47, 1.0, 0.55), tint, smoothstep(2.6, 4.5, r + rays));
  iris *= (1.0 + rays) * (1.0 - 0.74 * smoothstep(4.43, 5.72, r + rays * 0.3));
  iris = mix(vec3(0.003, 0.002, 0.002), iris, smoothstep(2.1, 2.51, r));
  vec3 white = mix(vec3(0.37, 0.36, 0.33), vec3(0.31, 0.19, 0.165), smoothstep(7.5, 13.0, r));
  vec3 eye = mix(iris, white, smoothstep(5.37, 6.47, r));
  float duct = 1.0 - smoothstep(-10.8, -8.8, lidAt.x);
  float outer = smoothstep(9.0, 13.0, lidAt.x);
  float rim = 1.0 - smoothstep(-0.15, 0.73, aboveRim());
  diffuseColor.rgb = mix(eye, vec3(0.31, 0.129, 0.083), max(max(duct, outer), 0.72 * rim)) * shade();
`;

/** Two eyes fix on one point 2.5 m ahead. The lids stay put when the eyes turn. */
export function eyes(body: BodyFile, gaze: { value: Vector2 }, opening: { value: number }) {
  const pair = new Group();
  const lowerLid = 0.55 * (body.joints.lid.y - body.joints.lower.y) * 1000;
  const tint = new Color(({ maya: 0x717e7a, teo: 0x7a4c2a, noa: 0x5f3820, sal: 0x6e776d })[body.rider]);
  for (const clear of [false, true]) {
    const material = new MeshStandardMaterial({ roughness: clear ? 0.115 : 0.87, transparent: clear, depthWrite: !clear });
    material.customProgramCacheKey = () => clear ? 'cornea' : 'iris';
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { gaze, opening, lowerLid: { value: lowerLid }, tint: { value: tint }, spacing: { value: body.joints.eyeR.z } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 offset;
          varying vec2 irisAt, lidAt, glintAt;
          uniform float spacing, opening;
          uniform vec2 gaze;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec2 shift = -14.0 * (gaze * (PI / 0.07) + vec2(offset.z * spacing / 2.5, 0.0));
          // The cornea follows the pupil. Keep the white seated under both
          // lids even when the pupil travels right out to a corner.
          vec2 slide = shift * (1.0 - smoothstep(2.0, 9.0, length(offset.xy)));
          lidAt = (offset.xy + slide) * vec2(offset.z, 1.0);
          irisAt = offset.xy + slide - shift;
          transformed.zy += 0.001 * slide;
          vec3 toCamera = normalize(-(modelViewMatrix * vec4(transformed, 1.0)).xyz);
          vec3 localView = toCamera * mat3(modelViewMatrix);
          glintAt = irisAt - vec2(-1.44, 1.06) - 4.1 * localView.zy + 0.32 * shift;
          transformed.x -= 0.002 * (1.0 - smoothstep(-2.0, 1.0, opening));`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + socket);
      if (clear) {
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
          float fresnel = pow(1.0 - saturate(dot(geometryViewDir, geometryNormal)), 5.0);
          float wetLine = (1.0 - smoothstep(0.0, 0.45, abs(aboveRim()))) * (1.0 - smoothstep(4.0, 10.0, abs(lidAt.x)));
          vec3 reflected = reflect(-geometryViewDir, geometryNormal);
          vec3 sky = inverseTransformDirection(reflected, viewMatrix);
          float sheen = smoothstep(-0.04, 0.15, sky.y) * (1.0 - smoothstep(0.25, 0.65, sky.y));
          vec3 reflection = iblIrradiance * (0.064 * sheen + 0.16 * wetLine) * shade();
          #if NUM_DIR_LIGHTS == 1
            // A single bright patch of sky on the cornea. Filter the spot
            // by the pixel footprint so it survives a glance or a blink.
            float width = 0.164 + 0.12 * dot(fwidth(glintAt), fwidth(glintAt));
            float glint = exp(-dot(glintAt, glintAt) / width) * 0.164 / width;
            reflection += directionalLights[0].color * (glint * (0.34 + shade()) + 0.022 * wetLine * shade());
          #endif
          diffuseColor.a = 0.018 + 0.14 * fresnel + 0.09 * wetLine;
          outgoingLight = reflection / diffuseColor.a;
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
