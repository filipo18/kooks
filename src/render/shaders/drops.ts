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
/** Flying drops, each a small square drawn out the way it moves. Air slows them, and faint big ones are mist. */
export const DROPS_VERTEX = /* glsl */ `
in vec3 from;
in vec3 speed;
/** when it was thrown, how long it lasts, how big it is and how solid */
in vec4 kind;
uniform float clock;
uniform float originX;
uniform float tall;
uniform vec3 eye;
/** how fast the camera moves, m/s */
uniform vec3 going;
${MOVED_FROM}
out vec2 vSpot;
flat out vec3 vMist;
out float vSolid;
out vec3 vWay;
out float vDeep;
const float DRAG = 1.3;
/** Where the drop is when it has flown this long. */
vec3 dropAt(float age, float mist) {
  float gone = (1.0 - exp(-DRAG * age)) / DRAG;
  return from + speed * gone - vec3(originX, 9.81 * (1.0 - 0.6 * mist) * (age - gone) / DRAG, 0.0);
}
void main() {
  float age = clock - kind.x;
  float left = 1.0 - age / max(kind.y, 0.001);
  if (left <= 0.0 || age < 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  float mist = step(0.1, kind.z);
  vec3 at = dropAt(age, mist);
  vec3 moving = speed * exp(-DRAG * age) - vec3(0.0, 9.81 * (1.0 - exp(-DRAG * age)) / DRAG, 0.0) - going;
  float far = distance(at, eye);
  float size = 0.5 * kind.z * (1.0 + 2.2 * age * mist);
  // A drop thinner than a pixel is drawn a pixel wide and fainter, so it doesn't flicker.
  float shown = max(size, 0.8 * far / (projectionMatrix[1][1] * tall));
  vec4 middle = viewMatrix * vec4(at, 1.0);
  vec4 centre = projectionMatrix * middle;
  vec2 streak = (mat3(viewMatrix) * moving).xy * mix(0.0045, 0.010, mist);
  float drawn = length(streak);
  vec2 along = drawn > 1e-5 ? streak / drawn : vec2(1.0, 0.0);
  middle.xy += along * position.x * (shown + drawn) + vec2(-along.y, along.x) * position.y * shown;
  vSolid = kind.w * min(1.0, 2.0 * left) * min(1.0, age * 30.0 + 0.3) * pow(size / shown, 1.5) * mix(1.0, shown / (shown + drawn), 0.6);
  // Too close to the lens it is only a blur in the way.
  vSolid *= smoothstep(1.0, 3.5, -middle.z);
  // The same little packet of mist spreads out and thins as it travels.
  vSolid /= 1.0 + 5.0 * age * mist;
  vMist = vec3(fract(from.xz), mist);
  vSpot = position.xy;
  vWay = at - eye;
  gl_Position = projectionMatrix * middle;
  // The whole drop moves as its middle does.
  vec4 was = before * vec4(dropAt(age - since, mist), 1.0);
  vBefore = vec4((was.xy / max(was.w, 1e-4) + gl_Position.xy / gl_Position.w - centre.xy / centre.w) * gl_Position.w, 0.0, gl_Position.w);
  vDeep = -middle.z;
}
`;
export const DROPS_FRAGMENT = /* glsl */ `
${COMMON}
${SKY_LOOKUP}
in vec2 vSpot;
flat in vec3 vMist;
in float vSolid;
in vec3 vWay;
in float vDeep;
${MOVED}
${OVER}
void main() {
  float round = max(0.0, 1.0 - dot(vSpot, vSpot));
  round *= round * 1.4;
  if (vMist.z > 0.5) {
    // Break the puff into filaments and glints that follow it as it moves.
    vec2 p = (vSpot + vMist.xy) * vec2(5.0, 9.0);
    round *= 0.22 + 1.8 * hash(floor(p)) * hash(floor(p * 2.7));
  }
  // A clear drop bends most sunlight onwards, so spray blazes against the sun and is dull with the sun behind you.
  vec3 light = sunlight * (0.20 + 0.60 * phase(dot(normalize(vWay), sun), 0.70)) + skylight(vec3(0.0, 1.0, 0.0)) / PI;
  layOver(light, round * vSolid * inFront(vDeep, 0.12), moved());
}
`;
