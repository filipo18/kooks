import { MOVED, MOVED_FROM } from './motion.ts';

/**
 * The sky above the horizon, a photograph with land added, read from one wide picture. Rows are squeezed towards the
 * horizon, where the eye looks. One unit of light is about 20 000 cd/m2, so white foam in full sun comes out near 1.
 *
 * It is laid out for a wave that breaks to the right. For a left everything along the wave is mirrored, the sun
 * included. Behind the boat, and with a kite, all of it is turned round.
 */
export const SKY_LOOKUP = /* glsl */ `
uniform sampler2D skyMap;
/** Which way the wave breaks: 1 along +z, -1 along -z. */
uniform float skySide;
/** How far the whole sky is turned, rad. */
uniform float skyTurn;
uniform vec3 sun;
/** Sunlight on a surface facing it, down at the sea. */
uniform vec3 sunlight;
vec2 skySpot(vec3 d) {
  float up = asin(clamp(d.y, -1.0, 1.0)) / (0.5 * PI);
  return vec2((atan(d.z * skySide, d.x) + skyTurn) / (2.0 * PI) + 0.5, sqrt(max(up, 0.0)));
}
vec3 sky(vec3 d, float level) { return textureLod(skyMap, skySpot(d), level).rgb; }
/** Light from the open sky on a surface facing this way. */
vec3 skylight(vec3 n) { return PI * textureLod(skyMap, skySpot(normalize(vec3(n.x, max(n.y, 0.0) + 0.35, n.z))), 8.0).rgb; }
/** What distance does to anything seen through it. */
vec3 haze(vec3 colour, vec3 toward, float far) {
  vec3 flatWay = normalize(vec3(toward.x, 0.015, toward.z));
  return mix(sky(flatWay, 3.0), colour, exp(-far * vec3(0.0009, 0.00115, 0.0015)));
}
`;

/** Unpacks the photographed sky (scripts/makeSky.ts packs it) and puts the far land in front of it. */
export const SKY_BAKE = /* glsl */ `
/** The photograph's detail, and how bright each part of it is. */
uniform sampler2D detail;
uniform sampler2D brightness;
/** 0 until the photograph is here. */
uniform float photo;
uniform vec3 shoreSun;
uniform vec3 shoreLight;
in vec2 vUv;
out vec4 outColour;
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
float cloudy(vec2 p, int octaves) {
  float sum = 0.0, size = 0.5;
  for (int i = 0; i < octaves; i++) { sum += size * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; size *= 0.5; }
  return sum;
}
void main() {
  float up = vUv.y * vUv.y * 0.5 * PI;
  float turn = (vUv.x - 0.5) * 2.0 * PI;
  vec3 light = mix(vec3(0.42, 0.50, 0.58), vec3(0.07, 0.13, 0.27), sqrt(vUv.y));
  if (photo > 0.5) light = texture(detail, vUv).rgb * exp2(texture(brightness, vUv).r * 8.0 - 6.0);

  // Land lies all along the beach side and ends in a point past the far end of the wave, then open sea. So at a glance
  // you know which way the beach is and which way you ride. Two ridges and a strip of sand, the furthest one first.
  if (up < 0.24 && abs(turn) < 1.98) {
    vec3 outToSea = vec3(-cos(turn), 0.0, -sin(turn));
    vec3 across = vec3(outToSea.z, 0.0, -outToSea.x);
    vec3 sky = light;
    for (int i = 0; i < 3; i++) {
      float near = float(i);
      float ends = 1.98 - 0.07 * near;
      float body = 1.0 - smoothstep(0.72, 1.0, abs(turn) / ends);
      float ridge = i == 2 ? 0.005 * smoothstep(0.20, 0.66, cloudy(vec2(turn * 18.0, 3.2), 4))
        : (0.012 + 0.22 * pow(cloudy(vec2(turn * (2.3 + 3.0 * near) + near * 31.0, 3.0), 6), 2.2)) * (1.0 - 0.66 * near);
      float land = smoothstep(0.0, 0.0012, ridge * sqrt(body) - up);
      if (land <= 0.0) continue;
      // Ridges, scrub and sand have a rough, diffuse surface. Bake their normals and
      // lighting in the sky panorama once, so the water sees the same lit coastline.
      vec2 p = vec2(turn * 21.0 + up * 7.0, up * 40.0);
      float slope = cloudy(p, 4) - cloudy(p + vec2(0.15, 0.0), 4);
      float rock = cloudy(vec2(turn * 60.0, up * 300.0), 4);
      vec3 n = normalize(outToSea + across * (slope * 6.0) + vec3(0.0, rock + 0.25, 0.0));
      vec3 albedo = mix(vec3(0.045, 0.068, 0.036), vec3(0.15, 0.115, 0.077), rock * rock);
      if (i == 2) {
        n = normalize(0.18 * outToSea + vec3(0.0, 1.0, 0.0));
        albedo = mix(vec3(0.24, 0.20, 0.15), vec3(0.50, 0.43, 0.33), noise(vec2(turn * 65.0, 8.0)));
      }
      vec3 ground = albedo * (sky + shoreLight * max(0.0, dot(n, shoreSun)) / PI);
      float fog = (0.67 - 0.17 * near) * exp(-up * 2.5);
      light = mix(light, mix(ground, sky, fog), land);
    }
  }
  outColour = vec4(light, 1.0);
}
`;

export const SKY_VERTEX = /* glsl */ `
${MOVED_FROM}
out vec3 vWay;
void main() {
  vWay = position;
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  // So far away that only turning the camera moves it.
  vBefore = before * vec4(position, 0.0);
  gl_Position.z = gl_Position.w * 0.999999;
}
`;
export const SKY_FRAGMENT = /* glsl */ `
${MOVED}
in vec3 vWay;
layout(location = 0) out vec4 outColour;
layout(location = 1) out vec4 outMoved;
void main() {
  vec3 d = normalize(vWay);
  float c = dot(d, sun);
  vec3 colour = sky(d, 0.0);
  // The sun is half a degree wide and far brighter than a camera can hold.
  colour += sunlight * (smoothstep(0.99997, 0.99999, c) * 400.0 + 0.9 * exp((c - 1.0) * 2600.0));
  outColour = vec4(colour, 1.0);
  outMoved = vec4(moved(), 0.0, 1.0);
}
`;
