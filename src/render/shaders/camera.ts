import { COMMON } from './common.ts';

/** Lays the whitewater over the scene, light and motion both, and lets as much of the scene through as the whitewater does. */
export const LAY_OVER = /* glsl */ `
uniform sampler2D volume;
/** How far off the whitewater is, m. */
uniform sampler2D volumeFar;
uniform highp sampler2D depthMap;
/** The camera's nearest and furthest, m. */
uniform vec2 reach;
/** From a spot on the picture to a place, and where whitewater was one picture ago from where it is now, m. */
uniform mat4 unproject;
uniform vec3 rolled;
uniform vec3 eye;
uniform mat4 before;
uniform vec2 jitter;
in vec2 vUv;
layout(location = 0) out vec4 outColour;
layout(location = 1) out vec4 outMoved;
float farAt(ivec2 at) {
  float z = texelFetch(depthMap, at, 0).r;
  return reach.x * reach.y / (reach.y - z * (reach.y - reach.x));
}
/**
 * The whitewater is drawn at half size. Next to an edge, like the rider's, spreading it out would leave a halo, so
 * there it is taken from the neighbour that is about as far away as this pixel.
 */
vec4 whitewater() {
  ivec2 most = textureSize(depthMap, 0) - 1;
  ivec2 half2 = textureSize(volume, 0) - 1;
  vec2 at = vUv * vec2(textureSize(volume, 0)) - 0.5;
  ivec2 low = ivec2(floor(at));
  float here = farAt(ivec2(gl_FragCoord.xy));
  float best = 1e9, least = 1e9, most4 = 0.0;
  ivec2 pick = low;
  for (int i = 0; i < 4; i++) {
    ivec2 to = clamp(low + ivec2(i & 1, i >> 1), ivec2(0), half2);
    float far = farAt(min(to * 2 + 1, most));
    least = min(least, far);
    most4 = max(most4, far);
    if (abs(far - here) < best) { best = abs(far - here); pick = to; }
  }
  if (max(most4, here) - min(least, here) < 0.12 * here) return texture(volume, vUv);
  return texelFetch(volume, pick, 0);
}
void main() {
  vec4 white = whitewater();
  if (white.a > 0.999) discard;
  vec4 ray = unproject * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec4 was = before * vec4(eye + normalize(ray.xyz / ray.w - eye) * texture(volumeFar, vUv).r - rolled, 1.0);
  vec2 way = 0.5 * (vUv * 2.0 - 1.0 - jitter - was.xy / max(was.w, 1e-4));
  outColour = white;
  outMoved = vec4(way * (1.0 - white.a), 0.0, white.a);
}
`;
/** The camera: exposure, light spilling over from bright spots, and the curve of a photograph. */
export const FINISH = /* glsl */ `
#ifdef PORTRAIT
uniform sampler2D portrait;
uniform vec4 bounds;
#endif
uniform sampler2D picture;
uniform sampler2D spill;
uniform float exposure;
uniform float time;
/** 1 with light spilling over to put in. */
uniform float spills;
uniform float sharp;
uniform sampler2D movedMap;
uniform highp sampler2D depthMap;
uniform vec2 jitter;
uniform vec2 reach;
uniform float shutter;
in vec2 vUv;
out vec4 outColour;
${COMMON}
/** Shadows roll in, highlights roll off slowly, as on film. Each colour bleaches towards white when it is very bright. */
vec3 develop(vec3 x) {
  // Bright colours lose some of their strength before the curve, so white water and sun don't turn yellow or cyan.
  float most = max(x.r, max(x.g, x.b));
  x = mix(x, vec3(dot(x, vec3(0.25, 0.6, 0.15))), 0.55 * smoothstep(0.6, 5.0, most));
  x = max(x, 0.0);
  vec3 a = x * (2.35 * x + 0.06);
  vec3 b = x * (2.23 * x + 0.58) + 0.135;
  return clamp(a / b, 0.0, 1.0);
}
float viewZ(vec2 uv) {
  return reach.x * reach.y / (reach.y - texture(depthMap, uv).r * (reach.y - reach.x));
}
// Keep the resolved history sharp. Integrate motion only in the final picture, stopping at a different surface.
vec3 expose(vec3 centre) {
  vec2 uv = vUv + jitter * 0.5;
  vec2 size = vec2(textureSize(picture, 0));
  vec2 travel = texture(movedMap, uv).xy * shutter;
  float pixels = length(travel * size);
  if (pixels < 0.8) return centre;
  float z = viewZ(uv);
  // A fast hand should still have fingers. Allow a longer streak out over the water.
  travel *= min(1.0, mix(3.0, 7.0, smoothstep(5.0, 12.0, z)) / pixels);
  vec2 onward = 1.5 * travel / max(1e-6, length(travel * size));
  vec3 sum = centre;
  float weight = 1.0;
  for (int i = -2; i <= 2; i++) {
    if (i == 0) continue;
    vec2 offset = travel * (float(i) * 0.22);
    // The smoothed edge of a surface spreads a pixel past its depth. Look that much
    // farther, or a bright edge leaves a dotted copy of itself on the water.
    float away = max(abs(viewZ(uv + offset) - z), abs(viewZ(uv + offset + sign(float(i)) * onward) - z));
    float w = 1.0 - smoothstep(0.015 * z, 0.055 * z, away);
    sum += w * texture(picture, vUv + offset).rgb;
    weight += w;
  }
  return mix(centre, sum / weight, smoothstep(0.8, 2.0, pixels));
}
void main() {
  vec3 colour = texture(picture, vUv).rgb;
  // Laying pictures over each other softens them a little. This brings the edge back, but never past what is next to it.
  vec3 a = textureOffset(picture, vUv, ivec2(1, 0)).rgb, b = textureOffset(picture, vUv, ivec2(-1, 0)).rgb;
  vec3 c = textureOffset(picture, vUv, ivec2(0, 1)).rgb, d = textureOffset(picture, vUv, ivec2(0, -1)).rgb;
  vec3 low = min(colour, min(min(a, b), min(c, d))), high = max(colour, max(max(a, b), max(c, d)));
  colour = clamp(colour + (colour - 0.25 * (a + b + c + d)) * sharp, low, high);
  #ifdef PORTRAIT
    vec2 at = (vUv - bounds.xy) * bounds.zw;
    vec2 edge = min(at, 1.0 - at);
    float weight = smoothstep(0.0, 0.08, min(edge.x, edge.y));
    if (weight > 0.0) colour = mix(colour, textureLod(portrait, at, 0.0).rgb, weight);
  #endif
  if (shutter > 0.0) colour = expose(colour);
  if (spills > 0.5) colour = mix(colour, texture(spill, vUv).rgb * 0.2, 0.075);
  vec2 off = vUv - 0.5;
  colour *= exposure * (1.0 - 0.45 * dot(off, off));
  colour = develop(colour);
  colour = mix(colour * 12.92, 1.055 * pow(colour, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, colour));
  colour += (hash(gl_FragCoord.xy + fract(time) * 61.0) - 0.5) * 0.014;
  outColour = vec4(colour, 1.0);
}
`;
/** Halves a picture, for the spill of light. The first step holds back what only sparkles. */
export const SHRINK = /* glsl */ `
uniform sampler2D picture;
uniform vec2 pixel;
uniform float first;
in vec2 vUv;
out vec4 outColour;
void main() {
  vec3 sum = vec3(0.0);
  float weight = 0.0;
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    vec3 c = texture(picture, vUv + (vec2(x, y) * 2.0 - 1.0) * pixel).rgb;
    float w = first > 0.5 ? 1.0 / (1.0 + max(c.r, max(c.g, c.b)) * 0.5) : 1.0;
    sum += c * w;
    weight += w;
  }
  outColour = vec4(sum / weight, 1.0);
}
`;
export const GROW = /* glsl */ `
uniform sampler2D picture;
uniform vec2 pixel;
in vec2 vUv;
out vec4 outColour;
void main() {
  vec3 sum = texture(picture, vUv).rgb * 4.0;
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) sum += texture(picture, vUv + (vec2(x, y) * 2.0 - 1.0) * pixel * 1.5).rgb * 2.0;
  outColour = vec4(sum / 12.0, 1.0);
}
`;
