import { COMMON } from './common.ts';
import { MOVED, MOVED_FROM } from './motion.ts';
import { SKY_LOOKUP } from './sky.ts';

/** For everything see-through. It is drawn last, with no depth of its own. */
export const OVER = /* glsl */ `
uniform highp sampler2D depthMap;
/** The camera's nearest and furthest, m. */
uniform vec2 reach;
layout(location = 0) out vec4 outColour;
layout(location = 1) out vec4 outMoved;
/** 0 behind what is already in the picture, and 1 well in front of it, so nothing cuts a hard line through a puff. deep is how far off this is, m. */
float inFront(float deep, float soft) {
  float z = texelFetch(depthMap, ivec2(gl_FragCoord.xy), 0).r;
  return clamp((reach.x * reach.y / (reach.y - z * (reach.y - reach.x)) - deep) / soft, 0.0, 1.0);
}
/** Light and motion over what is there, both by how solid this is. */
void layOver(vec3 light, float solid, vec2 way) {
  if (solid < 0.004) discard;
  solid = min(1.0, solid);
  outColour = vec4(light * solid, 1.0 - solid);
  outMoved = vec4(way * solid, 0.0, 1.0 - solid);
}
`;
const LIGHT = /* glsl */ `
uniform vec3 lit;
uniform float openSky;
vec3 sprayLight(vec3 way) {
  float back = max(0.0, dot(normalize(way), sun));
  vec3 skyFill = skylight(vec3(0.0, 1.0, 0.0)) * (0.32 + 0.68 * openSky) / PI;
  return skyFill + sunlight * mix(vec3(0.09), lit, 0.91) * (0.105 + 0.58 * phase(back, 0.63));
}
`;
const FLIGHT = /* glsl */ `
in vec3 speed;
uniform float clock;
uniform float originX;
uniform vec3 eye;
${MOVED_FROM}
const float DRAG = 1.3;
vec3 flown(vec3 start, float age, float mist) {
  float gone = (1.0 - exp(-DRAG * age)) / DRAG;
  return start + speed * gone - vec3(originX, 9.81 * (1.0 - 0.6 * mist) * (age - gone) / DRAG, 0.0);
}
`;
export const FAN_VERTEX = /* glsl */ `
${FLIGHT}
in vec3 launch;
out vec4 vFan;
out vec3 vWay;
out float vDeep;
void main() {
  float age = clock - launch.x;
  vec3 at = flown(position, age, 0.0);
  vec4 view = viewMatrix * vec4(at, 1.0);
  gl_Position = projectionMatrix * view;
  vBefore = before * vec4(flown(position, max(0.0, age - since), 0.0), 1.0);
  vWay = at - eye;
  vDeep = -view.z;
  vFan = vec4(launch, age);
}
`;
export const FAN_FRAGMENT = /* glsl */ `
${COMMON}
${SKY_LOOKUP}
${MOVED}
${OVER}
${LIGHT}
uniform sampler2D foamTile;
in vec4 vFan;
in vec3 vWay;
in float vDeep;
void main() {
  float u = vFan.y;
  float power = vFan.z;
  float t = vFan.w / (0.18 + 0.30 * power);
  if (t >= 1.0) discard;
  // Long threads stretch along the throw. Holes open between them as the sheet thins.
  vec2 uv = vec2(vFan.x * 5.5 + u * 0.17, u * 0.85);
  vec4 folds = texture(foamTile, uv);
  vec4 threads = texture(foamTile, uv * vec2(3.2, 1.6) + folds.ba * 0.035);
  float strand = 0.36 * folds.r + 0.49 * threads.g + 0.15 * threads.b;
  float rim = smoothstep(0.78, 1.0, u);
  float intact = smoothstep(0.39, 0.73, strand - 0.31 * t - 0.22 * rim);
  float foam = smoothstep(0.065, 0.30, t);
  float density = (0.085 + 0.63 * foam) * intact + 0.070 * foam;
  density *= smoothstep(0.07, 0.55, u + (folds.b - 0.5) * 0.36) * (1.0 - smoothstep(0.88, 1.0, u));
  density *= (1.0 - smoothstep(0.31, 1.0, t)) * (0.5 + 0.5 * power);
  vec3 light = sprayLight(vWay) * (0.40 + 0.95 * threads.g);
  light *= mix(vec3(0.57, 0.77, 0.86), vec3(1.0), foam);
  layOver(light, density * inFront(vDeep, 0.055) * smoothstep(0.8, 2.7, vDeep), moved());
}
`;
/** Flying drops, each a small square drawn out the way it moves. Air slows them, and faint big ones are mist. */
export const DROPS_VERTEX = /* glsl */ `
${FLIGHT}
in vec3 from;
/** when it was thrown, how long it lasts, how big it is and how solid */
in vec4 kind;
uniform float tall;
uniform float shutter;
/** how fast the camera moves, m/s */
uniform vec3 going;
out vec2 vSpot;
flat out vec4 vMist;
out float vSolid;
out vec3 vWay;
out float vDeep;
void main() {
  float age = clock - kind.x;
  float left = 1.0 - age / max(kind.y, 0.001);
  if (left <= 0.0 || age < 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  float mist = step(0.1, kind.z);
  vec3 at = flown(from, age, mist);
  vec3 moving = speed * exp(-DRAG * age) - vec3(0.0, 9.81 * (1.0 - exp(-DRAG * age)) / DRAG, 0.0) - going;
  float far = distance(at, eye);
  float size = 0.5 * kind.z * (1.0 + 2.2 * age * mist);
  // A drop thinner than a pixel is drawn a pixel wide and fainter, so it doesn't flicker.
  float shown = max(size, 0.8 * far / (projectionMatrix[1][1] * tall));
  vec4 middle = viewMatrix * vec4(at, 1.0);
  vec4 centre = projectionMatrix * middle;
  float exposure = kind.w < 0.0 ? shutter * (1.0 + mist) : mix(0.0045, 0.010, mist);
  vec2 streak = (mat3(viewMatrix) * moving).xy * exposure;
  float drawn = length(streak);
  vec2 along = drawn > 1e-5 ? streak / drawn : vec2(1.0, 0.0);
  middle.xy += along * position.x * (shown + drawn) + vec2(-along.y, along.x) * position.y * shown;
  vSolid = abs(kind.w) * min(1.0, 2.0 * left) * min(1.0, age * 30.0 + 0.3) * pow(size / shown, 1.5) * mix(1.0, shown / (shown + drawn), 0.6);
  // Too close to the lens it is only a blur in the way.
  vSolid *= smoothstep(1.0, 3.5, -middle.z);
  // The same little packet of mist spreads out and thins as it travels.
  vSolid /= 1.0 + 5.0 * age * mist;
  if (kind.w < 0.0) vSolid *= smoothstep(0.012, 0.11, age);
  vMist = vec4(fract(from.xz), mist, step(kind.w, 0.0));
  vSpot = position.xy;
  vWay = at - eye;
  gl_Position = projectionMatrix * middle;
  // The whole drop moves as its middle does.
  vec4 was = before * vec4(flown(from, age - since, mist), 1.0);
  vBefore = vec4((was.xy / max(was.w, 1e-4) + gl_Position.xy / gl_Position.w - centre.xy / centre.w) * gl_Position.w, 0.0, gl_Position.w);
  vDeep = -middle.z;
}
`;
export const DROPS_FRAGMENT = /* glsl */ `
${COMMON}
${SKY_LOOKUP}
in vec2 vSpot;
flat in vec4 vMist;
in float vSolid;
in vec3 vWay;
in float vDeep;
${MOVED}
${OVER}
${LIGHT}
void main() {
  float round = max(0.0, 1.0 - dot(vSpot, vSpot));
  round *= round * 1.4;
  if (vMist.z > 0.5) {
    // Break the puff into filaments and glints that follow it as it moves.
    vec2 p = (vSpot + vMist.xy) * vec2(5.0, 9.0);
    float bits = hash(floor(p)) * hash(floor(p * 2.7));
    round *= vMist.w > 0.5 ? 0.16 + 6.8 * bits * bits : 0.22 + 1.8 * bits;
  }
  // A clear drop bends most sunlight onwards, so spray blazes against the sun and is dull with the sun behind you.
  vec3 light = sunlight * (0.20 + 0.60 * phase(dot(normalize(vWay), sun), 0.70)) + skylight(vec3(0.0, 1.0, 0.0)) / PI;
  if (vMist.w > 0.5) light = sprayLight(vWay);
  layOver(light, round * vSolid * inFront(vDeep, 0.12), moved());
}
`;
