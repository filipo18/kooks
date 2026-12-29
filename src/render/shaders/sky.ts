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
uniform float hazeScale;
uniform float sunDisc;
vec2 skySpot(vec3 d) {
  float up = asin(clamp(d.y, -1.0, 1.0)) / (0.5 * PI);
  return vec2((atan(d.z * skySide, d.x) + skyTurn) / (2.0 * PI) + 0.5, sqrt(max(up, 0.0)));
}
#ifdef AURORA
uniform sampler2D curtains;
vec3 sky(vec3 d, float level) {
  vec2 spot = skySpot(d);
  vec4 background = textureLod(skyMap, spot, level);
  // The moving layer covers 192 degrees across and 52 up. The static alpha hides it behind the shore.
  float bearing = fract(spot.x - 0.5) * 360.0;
  vec2 at = vec2((bearing - 15.0) / 192.0, spot.y * spot.y * (90.0 / 52.0));
  vec3 glow = textureLod(curtains, at, max(level, 0.4)).rgb;
  if (level < 1.0) {
    glow = glow * 0.65 + textureLod(curtains, at, 2.5).rgb * 0.15 + textureLod(curtains, at, 5.2).rgb * 0.20;
    glow /= 1.0 + glow.g * 0.74;
  }
  return background.rgb + background.a * glow;
}
#else
vec3 sky(vec3 d, float level) { return textureLod(skyMap, skySpot(d), level).rgb; }
#endif
/** Light from the open sky on a surface facing this way. */
vec3 skylight(vec3 n) { return PI * textureLod(skyMap, skySpot(normalize(vec3(n.x, max(n.y, 0.0) + 0.35, n.z))), 8.0).rgb; }
/** What distance does to anything seen through it. */
vec3 haze(vec3 colour, vec3 toward, float far) {
  vec3 flatWay = normalize(vec3(toward.x, 0.015, toward.z));
  return mix(textureLod(skyMap, skySpot(flatWay), 3.0).rgb, colour, exp(-far * hazeScale * vec3(0.0009, 0.00115, 0.0015)));
}
`;

/** Unpacks the photographed sky (scripts/makeSky.ts packs it) and puts the far land in front of it. */
export const SKY_BAKE = /* glsl */ `
/** The photograph's detail, and how bright each part of it is. */
uniform sampler2D detail;
uniform sampler2D brightness;
/** 0 until the photograph is here. */
uniform float photo;
uniform bool beach;
uniform bool jetty;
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

  #ifdef LOFOTEN
  light = bay(vUv, light, shoreLight);
  #endif

  // Land lies all along the beach side and ends in a point past the far end of the wave, then open sea. So at a glance
  // you know which way the beach is and which way you ride. Two ridges and a strip of sand, the furthest one first.
  if (beach && up < 0.24 && abs(turn) < 1.98) {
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
  // The jetty is well beyond the shoulder. Piles, braces and rails recede towards the beach.
  if (jetty && up < 0.13 && turn > 1.24 && turn < 2.12) {
    float x = tan(turn - 1.57);
    float y = tan(up) / cos(turn - 1.57);
    float bay = fract((x - 0.61) / 0.052);
    float post = min(bay, 1.0 - bay);
    float grain = noise(vec2(x * 260.0, y * 82.0));
    vec3 wood = vec3(0.053, 0.041, 0.033) * (0.65 + grain);
    if (y < 0.058 && (post < 0.087 || abs(post - 0.50 + abs(y - 0.029) * 20.0) < 0.048))
      light = wood * (y < 0.016 ? 0.56 : 1.0);
    if (y < 0.05 && abs(bay - 0.25) < 0.065) light = wood * 0.58;
    if (y > 0.048 && y < 0.061) light = wood * (y > 0.055 ? 2.4 : 0.8);
    if (y > 0.061 && y < 0.075 && (post < 0.027 || abs(y - 0.073) < 0.001 || abs(y - 0.067) < 0.00072))
      light = wood * 1.4;
    // A red and white beacon on the end.
    if (abs(x - 0.574) < 0.007 && y > 0.06 && y < 0.117) light = y > 0.09 ? vec3(0.62, 0.037, 0.013) : vec3(0.66);
    if (abs(x - 0.574) < 0.013 && abs(y - 0.116) < 0.0025) light = wood;
    if (abs(x - 0.574) < 0.004 && abs(y - 0.123) < 0.005) light = vec3(1.0, 0.068, 0.013);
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
#ifdef AURORA
uniform float activity;
#endif
#ifdef LOFOTEN
uniform sampler2D detail;
uniform sampler2D brightness;
#endif
in vec3 vWay;
layout(location = 0) out vec4 outColour;
layout(location = 1) out vec4 outMoved;
void main() {
  vec3 d = normalize(vWay);
  float c = dot(d, sun);
  #ifdef AURORA
  float skyFraction;
  vec3 colour = moonlit(skySpot(d), sky(d, 0.0), activity, skyFraction);
  if (d.y < 0.0) colour = sky(d, 4.0);
  // A half degree disc is only six texels in the panorama. Draw it at screen resolution.
  vec3 moon = mat3(viewMatrix) * sun;
  vec3 ray = mat3(viewMatrix) * d;
  vec2 p = ray.xy * (moon.z / ray.z) - moon.xy;
  float r = length(p);
  float aa = 0.65 * fwidth(r);
  float disc = 1.0 - smoothstep(0.0045 - aa, 0.0045 + aa, r);
  colour += vec3(0.82, 0.91, 1.0) * (1.05 * disc + 0.25 * exp(-r * 160.0)) * step(0.0, c);
  #else
  // The sun is half a degree wide and far brighter than a camera can hold.
  vec3 disc = sunlight * sunDisc * (smoothstep(0.99997, 0.99999, c) * 400.0 + 0.9 * exp((c - 1.0) * 2600.0));
  #ifdef LOFOTEN
  vec2 uv = skySpot(d);
  vec3 colour = bay(uv, texture(detail, uv).rgb * exp2(texture(brightness, uv).r * 8.0 - 6.0) + disc, sunlight);
  if (d.y < 0.0) colour = mix(vec3(0.11, 0.18, 0.23), sky(d, 4.0), 0.35);
  #else
  vec3 colour = sky(d, 0.0) + disc;
  #endif
  #endif
  outColour = vec4(colour, 1.0);
  outMoved = vec4(moved(), 0.0, 1.0);
}
`;
