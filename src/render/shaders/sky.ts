/**
 * The sky above the horizon, drawn once into a wide picture and looked up from then on. Rows are squeezed towards the
 * horizon, where the eye looks. One unit of light is about 20 000 cd/m2, so white foam in full sun comes out near 1.
 *
 * It is drawn for a wave that breaks to the right. For a left everything along the wave is mirrored, the sun included.
 */
export const SKY_LOOKUP = /* glsl */ `
uniform sampler2D skyMap;
/** Which way the wave breaks: 1 along +z, -1 along -z. */
uniform float skySide;
uniform vec3 sun;
/** Sunlight on a surface facing it, down at the sea. */
uniform vec3 sunlight;
vec2 skySpot(vec3 d) {
  float up = asin(clamp(d.y, -1.0, 1.0)) / (0.5 * PI);
  return vec2(atan(d.z * skySide, d.x) / (2.0 * PI) + 0.5, sqrt(max(up, 0.0)));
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

/** Sunlight scattered once by air and by sea haze, added up along the line of sight, then clouds and far land. */
export const SKY_BAKE = /* glsl */ `
uniform vec3 sun;
in vec2 vUv;
out vec4 outColour;
const vec3 AIR = vec3(5.8e-6, 13.5e-6, 33.1e-6);
const float MIST = 7e-6;
const float GROUND = 6360e3;
const float TOP = 6420e3;
vec2 depthTo(vec3 from, vec3 d, float far) {
  vec2 sum = vec2(0.0);
  float step = far / 8.0;
  for (int i = 0; i < 8; i++) {
    float h = length(from + d * step * (float(i) + 0.5)) - GROUND;
    sum += exp(-h / vec2(8000.0, 1100.0)) * step;
  }
  return sum;
}
float leave(vec3 p, vec3 d) {
  float b = dot(p, d);
  return -b + sqrt(max(0.0, b * b - dot(p, p) + TOP * TOP));
}
vec3 through(vec2 depth) { return exp(-(AIR * depth.x + MIST * 1.1 * depth.y + vec3(0.65, 1.88, 0.085) * 1e-6 * depth.x)); }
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
  vec3 d = vec3(cos(up) * cos(turn), sin(up) + 0.002, cos(up) * sin(turn));
  d = normalize(d);
  vec3 eye = vec3(0.0, GROUND + 5.0, 0.0);
  float far = leave(eye, d);
  vec3 airSum = vec3(0.0), mistSum = vec3(0.0);
  vec2 gone = vec2(0.0);
  const int STEPS = 40;
  float last = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float t = pow(float(i + 1) / float(STEPS), 2.5) * far;
    float step = t - last;
    vec3 p = eye + d * (last + 0.5 * step);
    last = t;
    float h = length(p) - GROUND;
    vec2 here = exp(-h / vec2(8000.0, 1100.0)) * step;
    gone += here;
    vec3 passed = through(gone + depthTo(p, sun, leave(p, sun)));
    airSum += passed * here.x;
    mistSum += passed * here.y;
  }
  float c = dot(d, sun);
  // Light bounced more than once is left out by the sum above. A share of it back, mostly near the horizon.
  vec3 thick = AIR * gone.x + MIST * gone.y;
  vec3 many = vec3(0.034, 0.046, 0.058) * (1.0 - exp(-0.55 * thick));
  vec3 light = 6.4 * (AIR * airSum * 0.0597 * (1.0 + c * c) + MIST * mistSum * (0.75 * phase(c, 0.76) + 0.25 * phase(c, 0.2)) + many);

  // Thin high streaks, and a few small heaps low down.
  vec3 sunHere = 6.4 * through(depthTo(eye, sun, leave(eye, sun)));
  float rise = max(d.y, 0.012);
  vec2 high = d.xz / rise * vec2(0.55, 1.5);
  float streak = cloudy(high * 0.7 + 4.0 * cloudy(high * 0.35, 3), 6);
  float veil = smoothstep(0.46, 0.85, streak) * 0.5 * smoothstep(0.02, 0.2, d.y);
  light = mix(light, sunHere * (0.055 + 0.10 * phase(c, 0.6)) + light * 0.6, veil);
  vec2 low = d.xz / rise * 0.55;
  float field = cloudy(low + 7.3, 7);
  float heap = smoothstep(0.53, 0.64, field) * smoothstep(0.03, 0.09, d.y) * smoothstep(0.75, 0.3, d.y);
  float inside = smoothstep(0.53, 0.8, cloudy(low + 7.3 + sun.xz * 0.10, 7));
  vec3 heapLight = sunHere * (0.16 * exp(-3.0 * inside) + 0.09 * phase(c, 0.75) * (1.0 - inside)) + vec3(0.16, 0.19, 0.23);
  light = mix(light, mix(heapLight, light, 0.35 + 0.5 * exp(-d.y * 9.0)), heap);

  // Land lies all along the beach side and ends in a point past the far end of the wave, then open sea. So at a glance
  // you know which way the beach is and which way you ride. Two ridges and a strip of sand, the furthest one first.
  for (int i = 0; i < 3; i++) {
    float near = float(i);
    float ends = 1.98 - 0.07 * near;
    float body = 1.0 - smoothstep(0.72, 1.0, abs(turn) / ends);
    float ridge = i == 2 ? 0.0036 : (0.012 + 0.22 * pow(cloudy(vec2(turn * (2.3 + 3.0 * near) + near * 31.0, 3.0), 6), 2.2)) * (1.0 - 0.66 * near);
    float land = smoothstep(0.0, 0.0012, ridge * sqrt(body) - up);
    vec3 ground = mix(vec3(0.050, 0.062, 0.040), vec3(0.10, 0.085, 0.06), cloudy(vec2(turn * 60.0, up * 300.0), 4)) * (0.6 + 0.8 * cloudy(vec2(turn * 40.0, up * 160.0), 4));
    if (i == 2) ground = vec3(0.42, 0.36, 0.26);
    light = mix(light, mix(ground * 1.6, light, 0.66 - 0.17 * near), land);
  }
  outColour = vec4(light, 1.0);
}
`;

export const SKY_VERTEX = /* glsl */ `
out vec3 vWay;
void main() {
  vWay = position;
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position.z = gl_Position.w * 0.999999;
}
`;
export const SKY_FRAGMENT = /* glsl */ `
in vec3 vWay;
out vec4 outColour;
void main() {
  vec3 d = normalize(vWay);
  float c = dot(d, sun);
  vec3 colour = sky(d, 0.0);
  // The sun is half a degree wide and far brighter than a camera can hold.
  colour += sunlight * (smoothstep(0.99997, 0.99999, c) * 400.0 + 0.9 * exp((c - 1.0) * 2600.0));
  outColour = vec4(colour, 1.0);
}
`;
