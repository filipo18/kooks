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
uniform float openSky, tint;
vec3 sprayLight(vec3 way) {
  float back = max(0.0, dot(normalize(way), sun));
  vec3 skyFill = skylight(vec3(0.0, 1.0, 0.0)) * (0.32 + 0.68 * openSky) / PI;
  vec3 light = skyFill + sunlight * mix(vec3(0.09), lit, 0.91) * (0.105 + 0.58 * phase(back, 0.63));
  float white = dot(light, vec3(0.24, 0.68, 0.08));
  return mix(white * vec3(0.91, 1.0, 1.03), light, tint);
}
`;
export const DRAG = 1.3;
const FLIGHT = /* glsl */ `
in vec3 speed;
uniform float clock;
uniform float originX;
uniform vec3 eye;
${MOVED_FROM}
const float DRAG = ${DRAG};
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
  float t = vFan.w / (0.19 + 0.30 * power);
  if (t >= 1.0) discard;
  // The ridges run away from the rail. Thinner parts split first.
  vec2 p = vec2(vFan.x * 1.35, u * 1.12);
  vec4 folds = texture(foamTile, p * vec2(0.9, 0.48));
  vec4 strings = texture(foamTile, p * vec2(2.3, 3.4) + folds.ba * 0.088);
  vec4 flecks = texture(foamTile, p * vec2(8.0, 7.2) + strings.ba * 0.046, -0.75);
  float ridge = smoothstep(0.74, 0.96, strings.r * 0.65 + strings.g * 0.35);
  float breakup = smoothstep(0.12, 0.47, t);
  float lace = 0.31 * folds.r + 0.33 * strings.r + 0.36 * flecks.g;
  float edge = u + (folds.b - 0.58) * t * 0.25;
  // How fast adjacent rows separate, in metres per second of launch time.
  vec2 dx = dFdx(vFan.xy), dy = dFdy(vFan.xy);
  vec3 right = dFdx(vWay), down = dFdy(vWay);
  float stretch = length(right * dy.y - down * dx.y) / max(1e-10, abs(dx.x * dy.y - dy.x * dx.y));
  float tear = smoothstep(17.0, 45.0, stretch);
  float intact = smoothstep(0.34, 0.44, lace - breakup * 0.24 - t * 0.18 - 0.42 * tear);
  vec3 normal = normalize(cross(right, down));
  float glint = abs(dot(normal, normalize(sun - normalize(vWay))));
  float shine = smoothstep(0.78, 0.94, flecks.g) * ridge * (0.25 + 2.8 * smoothstep(0.70, 0.98, glint));
  float rim = smoothstep(0.88, 0.97, edge);
  float density = intact * (0.078 + ridge * 0.52 + breakup * 0.69 + 0.20 * rim);
  density *= smoothstep(0.02, 0.28, u) * (1.0 - smoothstep(0.965, 0.998, edge));
  density *= (1.0 - smoothstep(0.6, 1.0, t)) * (0.45 + 0.55 * power);
  vec3 light = sprayLight(vWay) * (0.63 + 0.56 * flecks.g + 1.45 * shine);
  light *= mix(vec3(0.19, 0.37, 0.45), vec3(1.0), max(max(ridge, rim), breakup));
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
  if (kind.z < 0.0) {
    vec3 n = vec3(kind.w, sqrt(max(0.0, 1.0 - kind.w * kind.w)), 0.0);
    vec3 spot = from - vec3(originX, 0.0, 0.0) + speed * age;
    spot += (vec3(n.y, -n.x, 0.0) * position.x + vec3(0.0, 0.0, position.y)) * -kind.z;
    vec4 view = viewMatrix * vec4(spot, 1.0);
    gl_Position = projectionMatrix * view;
    vBefore = before * vec4(spot - since * speed, 1.0);
    vSpot = position.xy;
    vSolid = left;
    vWay = spot - eye;
    vDeep = -view.z;
    vMist = vec4(fract(from.xz), -1.0, 1.0);
    return;
  }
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
  float fade = kind.w < 0.0 && kind.z > 0.015 && mist < 0.5 ? 7.0 : 2.0;
  vSolid = abs(kind.w) * min(1.0, fade * left) * min(1.0, age * 30.0 + 0.3) * pow(size / shown, 1.5) * mix(1.0, shown / (shown + drawn), 0.6);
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
  if (vMist.z < 0.0) {
    float r = length(vSpot);
    float ring = r - 0.18 - 0.66 * (1.0 - vSolid);
    float ridge = 1.0 - smoothstep(0.01, 0.16, abs(ring));
    float bubbles = hash(floor((vSpot + vMist.xy) * 6.0));
    float foam = (1.0 - smoothstep(0.05, 0.5, r)) * smoothstep(0.45, 0.89, bubbles);
    float dimple = 1.0 - smoothstep(0.0, 0.14, abs(ring + 0.18));
    float bright = ridge * (0.1 + 0.48 * bubbles) + foam;
    layOver(sprayLight(vWay) * bright, (bright + 0.4 * dimple) * vSolid * inFront(vDeep, 0.03), moved());
    return;
  }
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

/** Water climbing the low rail and spilling round the fins. */
export const WASH_VERTEX = /* glsl */ `
${MOVED_FROM}
uniform vec3 contact, forward, outside, up, boardSize, going;
uniform float pressure, originX, clock;
uniform sampler2D foamTile;
out vec3 vWash;
out vec3 vWay;
out float vDeep;
void main() {
  float back = mix(-0.56, 1.94, uv.x);
  float tail = smoothstep(0.35, 1.15, back);
  float across = mix(-0.72, 0.94, uv.y);
  float rail = -boardSize.z * (0.73 - 0.23 * tail);
  float root = mix(rail + 0.07, 0.15, tail);
  float width = 0.22 + 0.22 * tail;
  float d = (across - root) / width;
  float rough = textureLod(foamTile, vec2(back * 0.5 - clock * 2.5, across), 2.0).b;
  float high = (0.025 + 0.175 * pressure + 0.08 * (rough - 0.55)) * exp(-d * d);
  high *= smoothstep(-0.56, -0.02, back) * (1.0 - smoothstep(0.92, 1.75, back));
  vec3 at = contact + up * high + outside * across - forward * (boardSize.x * back);
  at.x -= originX;
  vec4 view = viewMatrix * vec4(at, 1.0);
  gl_Position = projectionMatrix * view;
  vBefore = before * vec4(at - going * since, 1.0);
  vWash = vec3(back, d, across);
  vWay = at - cameraPosition;
  vDeep = -view.z;
}
`;
export const WASH_FRAGMENT = /* glsl */ `
${COMMON}
${SKY_LOOKUP}
${MOVED}
${OVER}
${LIGHT}
uniform sampler2D foamTile;
uniform float clock, pressure;
in vec3 vWash;
in vec3 vWay;
in float vDeep;
void main() {
  float back = vWash.x;
  vec2 p = vec2(back - clock * 5.0, vWash.z);
  vec4 roll = texture(foamTile, p * vec2(0.59, 0.75));
  vec4 beads = texture(foamTile, p * vec2(1.44, 1.6) + roll.ba * 0.065);
  float tail = smoothstep(0.24, 1.0, back);
  float d = abs(vWash.y + 0.7 * (roll.b - 0.58));
  float seal = (1.0 - smoothstep(0.28, 1.54, d)) * smoothstep(-0.49, 0.08, back) * (1.0 - smoothstep(1.03, 1.89, back));
  float edge = smoothstep(0.53, 0.86, 0.55 * roll.r + 0.45 * beads.g);
  float crest = 1.0 - smoothstep(0.0, 0.15, d);
  float foam = sat(0.10 + 0.21 * tail + 0.70 * edge + 0.4 * crest);
  vec3 light = sprayLight(vWay) * mix(vec3(0.045, 0.16, 0.17), vec3(1.0), foam * foam);
  float solid = seal * (0.33 + 0.67 * pressure) * (0.52 + 0.46 * tail + 0.3 * edge);
  layOver(light, solid * inFront(vDeep, 0.035), moved());
}
`;
