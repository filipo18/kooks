import { COMMON } from './common.ts';

/** Copies a finished picture onto the screen, from light to the numbers a screen wants. */
export const PLAIN = /* glsl */ `
uniform sampler2D picture;
in vec2 vUv;
out vec4 outColour;
void main() {
  vec3 colour = clamp(texture(picture, vUv).rgb, 0.0, 1.0);
  outColour = vec4(mix(colour * 12.92, 1.055 * pow(colour, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, colour)), 1.0);
}
`;
/** The camera: exposure, light spilling over from bright spots, and the curve of a photograph. */
export const FINISH = /* glsl */ `
uniform sampler2D picture;
uniform sampler2D spill;
uniform sampler2D volume;
uniform float exposure;
uniform float time;
uniform vec2 pixel;
/** 1 with whitewater, and with light spilling over, to put in. */
uniform float clouds;
uniform highp sampler2D depthMap;
/** The camera's nearest and furthest, m. */
uniform vec2 reach;
uniform float spills;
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
  vec3 colour = texture(picture, vUv).rgb;
  if (clouds > 0.5) {
    vec4 white = whitewater();
    colour = colour * white.a + white.rgb;
  }
  if (spills > 0.5) colour += texture(spill, vUv).rgb * 0.018;
  vec2 off = vUv - 0.5;
  colour *= exposure * (1.0 - 0.45 * dot(off, off));
  colour = develop(colour);
  colour = mix(colour * 12.92, 1.055 * pow(colour, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, colour));
  colour += (hash(gl_FragCoord.xy + fract(time) * 61.0) - 0.5) * 0.014;
  outColour = vec4(colour, 1.0);
}
`;
/**
 * Smooths the stairs on edges in the finished picture. It finds which way an edge runs from the brightness of the
 * corners round a pixel, and averages along it. The idea is Timothy Lottes' FXAA, written afresh and much shorter.
 */
export const SMOOTH_EDGES = /* glsl */ `
uniform sampler2D picture;
uniform vec2 pixel;
in vec2 vUv;
out vec4 outColour;
float bright(vec3 c) { return dot(c, vec3(0.3, 0.6, 0.1)); }
void main() {
  vec3 here = texture(picture, vUv).rgb;
  float a = bright(textureOffset(picture, vUv, ivec2(-1, -1)).rgb), b = bright(textureOffset(picture, vUv, ivec2(1, -1)).rgb);
  float c = bright(textureOffset(picture, vUv, ivec2(-1, 1)).rgb), d = bright(textureOffset(picture, vUv, ivec2(1, 1)).rgb);
  float m = bright(here);
  float low = min(m, min(min(a, b), min(c, d))), high = max(m, max(max(a, b), max(c, d)));
  outColour = vec4(here, 1.0);
  if (high - low < max(0.045, high * 0.12)) return;
  vec2 way = vec2((c + d) - (a + b), (a + c) - (b + d));
  way = vec2(-way.x, way.y) * vec2(-1.0, 1.0);
  way = clamp(way / (min(abs(way.x), abs(way.y)) + 0.03 * (a + b + c + d) + 0.004), -8.0, 8.0) * pixel;
  vec3 near = 0.5 * (texture(picture, vUv + way * -0.1667).rgb + texture(picture, vUv + way * 0.1667).rgb);
  vec3 wide = 0.5 * near + 0.25 * (texture(picture, vUv - way * 0.5).rgb + texture(picture, vUv + way * 0.5).rgb);
  float w = bright(wide);
  outColour = vec4(w < low || w > high ? near : wide, 1.0);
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
