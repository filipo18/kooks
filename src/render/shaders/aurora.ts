import { LOFOTEN } from '../sky/lofoten.ts';
import { COMMON } from './common.ts';

export const COAST = /* glsl */ `
${LOFOTEN}
vec3 moonlit(vec2 uv, vec3 air, float glow, out float sky) {
  float bearing = (fract(uv.x) - 0.5) * 360.0;
  float facing = smoothstep(0.0, 0.8, cos(radians(bearing - 87.0)));
  vec3 snow = vec3(0.018, 0.034, 0.074) + vec3(0.004, 0.023, 0.010) * glow * facing;
  vec3 pane = sin(bearing * 4.1) > 0.0 ? vec3(1.7, 0.61, 0.12) : vec3(0.005, 0.009, 0.013);
  return lofoten(uv, air, vec3(0.085, 0.125, 0.18), snow, vec3(0.026, 0.051, 0.092), pane, 1.0, sky);
}
`;

export const NIGHT = /* glsl */ `
${COMMON}
${COAST}
uniform vec3 moon;
in vec2 vUv;
out vec4 outColour;

float cloud(vec2 p) {
  vec2 i = floor(p), f = smoothstep(0.0, 1.0, fract(p));
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}

float stars(vec2 p, float count) {
  vec2 cell = floor(p);
  vec3 seed = hash3(vec3(cell, count));
  vec2 off = (fract(p) - 0.18 - seed.xy * 0.64) * 13.0;
  float bright = pow(seed.z, count);
  return exp(-dot(off, off) / (0.26 + bright * 0.18)) * bright;
}

void main() {
  float a = (vUv.x - 0.5) * 2.0 * PI;
  float h = vUv.y * vUv.y * 0.5 * PI;
  vec3 d = vec3(cos(a) * cos(h), sin(h), sin(a) * cos(h));
  float r = length(d - moon);
  vec3 colour = vec3(0.004, 0.008, 0.022) + vec3(0.021, 0.041, 0.069) * exp(-h * 10.0);
  colour += vec3(0.040, 0.064, 0.098) * (exp(-r * 5.0) + 2.6 * exp(-r * 37.0));

  vec2 air = vec2(d.z - d.x, h * 5.0);
  float veil = 0.48 * cloud(air * 5.0) + 0.27 * cloud(air * 13.0) + 0.15 * cloud(air * 37.0) + 0.10 * cloud(air * 90.0);
  colour += vec3(0.019, 0.022, 0.030) * smoothstep(0.42, 0.94, veil) * exp(-h * 9.0);
  float band = abs(dot(d, normalize(vec3(0.47, 0.79, 0.38))));
  float dust = 0.55 * cloud(d.xz * 16.0) + 0.32 * cloud(d.xz * 43.0) + 0.13 * cloud(d.xz * 110.0);
  colour += vec3(0.011, 0.010, 0.019) * exp(-band * band * 45.0) * dust;
  vec2 p = vec2(a, h) * 50.0;
  float star = stars(p, 5.0) * 0.048 + stars(p * 1.13, 30.0) * 0.21;
  colour += vec3(0.81, 0.94, 1.0) * star * smoothstep(0.02, 0.17, h) * cos(h);
  float sky;
  colour = moonlit(vUv, colour, 0.86, sky);
  outColour = vec4(colour, sky);
}
`;

// Trace the foot of the curtain in bearing and elevation. A fold can double back over itself.
// Rays lean towards a common point high overhead.
export const CURTAIN = /* glsl */ `
uniform float seconds;
uniform float strength;
out vec4 ray;
out float foot;
void main() {
  float s = uv.x * 192.0 + 15.0;
  foot = s;
  // Four close layers give the sheet depth, with a fainter arc behind.
  bool distant = gl_InstanceID == 4;
  float layer = distant ? 0.0 : float(gl_InstanceID) - 1.5;
  float t = seconds + (distant ? 18.0 : 0.24 * layer);
  float a = s + 5.0 + 3.5 * sin(t * 0.13) + 1.6 * sin(t * 0.23 + s * 0.09);
  float turn = s * 0.23 - t * 0.16 + 0.32 * sin(s * 0.31 + t * 0.23);
  float pleat = 0.68 * s + 1.4 * sin(turn) + 0.39 * t;
  float fold = 0.5 + 0.5 * sin(s * 0.12 + 0.25 * t);
  float h = 9.1 + 4.3 * sin(s * 0.107 + 1.5 - t * 0.081) + 2.4 * sin(turn);
  a += 7.5 * cos(turn) + (1.9 + fold) * cos(pleat);
  h += (1.35 + 1.20 * fold) * sin(pleat) + 0.45 * sin(1.22 * s + 0.42 * t) + 0.19 * cos(2.32 * s - 0.18 * t);
  a += 12.0 + layer * 0.58;
  h += 3.2 + layer * 0.24;
  if (distant) h = 2.2 + h * 0.52;
  float y = uv.y * 3.4 - 0.24;
  float tall = 7.0 + 2.1 * sin(s * 0.17 + t * 0.27) + 1.8 * cos(s * 0.52 - t * 0.58);
  float up = h + tall * y;
  a += (up - h) * 0.44 * sin(radians(141.0 - a));
  float stream = s + t * 0.69 + 0.6 * sin(0.5 * s - 0.47 * t);
  float fine = 0.32 * sin(7.7 * stream) + 0.25 * sin(14.2 * stream + 1.7 * t) + 0.20 * cos(20.3 * stream);
  float beam = max(0.1, 0.82 + 0.34 * sin(stream * 2.1) + 0.28 * cos(stream * 3.6) + fine);
  float bright = 0.62 + 0.27 * sin(s * 0.49 - t * 0.57) + 0.19 * cos(s * 0.16 + 0.32 * t);
  float cluster = 0.50 + 0.50 * sin(0.106 * s + 1.43 + 0.13 * t);
  float ends = smoothstep(20.0, 40.0, s) * (1.0 - smoothstep(128.0, 159.0, s));
  ends *= distant ? 0.29 : 0.25;
  ray = vec4(y, beam, strength * ends * bright * (0.052 + cluster * cluster), smoothstep(0.77, 1.26, strength * bright));
  gl_Position = vec4((a - 15.0) / 96.0 - 1.0, up / 26.0 - 1.0, 0.0, 1.0);
}
`;

export const GLOW = /* glsl */ `
in vec4 ray;
in float foot;
out vec4 colour;
void main() {
  float y = ray.x;
  // Feather the tips where many rays land in the same pixel.
  float soft = 1.0 / (1.0 + 2.4 * abs(dFdx(foot)));
  float green = smoothstep(-0.17, 0.09, y) * exp(-2.6 * max(y, 0.0)) + 0.27 * smoothstep(-0.20, 0.1, y) * exp(-0.9 * max(y, 0.0));
  float high = smoothstep(0.34, 1.15, y) * exp(-1.35 * max(0.0, y - 1.0));
  float edge = exp(-360.0 * y * y) * ray.w;
  vec3 light = vec3(0.078, 1.0, 0.245) * green + vec3(0.146, 0.016, 0.172) * high + vec3(0.69, 0.015, 0.36) * edge;
  colour = vec4(light * ray.z * mix(0.34 + 0.66 * ray.y, ray.y * ray.y, smoothstep(0.0, 0.65, y)) * 0.59 * soft * (1.0 - smoothstep(2.0, 3.0, y)), 1.0);
}
`;
