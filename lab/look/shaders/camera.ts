import { COMMON } from './common.ts';

/** The camera: exposure, light spilling over from bright spots, and the curve of a photograph. */
export const FINISH = /* glsl */ `
uniform sampler2D picture;
uniform sampler2D spill;
uniform sampler2D volume;
uniform float exposure;
uniform float time;
uniform vec2 pixel;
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
void main() {
  vec3 colour = texture(picture, vUv).rgb;
  #ifdef VOLUME
  vec4 white = texture(volume, vUv);
  colour = colour * white.a + white.rgb;
  #endif
  #ifdef SPILL
  colour += texture(spill, vUv).rgb * 0.018;
  #endif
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
