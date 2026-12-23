import { COMMON } from './common.ts';
import { SKY_LOOKUP } from './sky.ts';

/**
 * Flying drops. Nothing is kept from frame to frame: each drop's place follows from the clock and its own number.
 * Drops are born in bunches, because water tears off in sheets and threads first.
 */
export const DROPS_VERTEX = /* glsl */ `
precision highp sampler2D;
uniform sampler2D waveTable;
uniform vec4 waveAt;
uniform vec4 waveSize;
uniform float time;
uniform vec3 eye;
uniform vec2 speeds;
uniform vec2 screen;
uniform vec3 turns;
/** The columns at the edge of the lip and on top of the wave. */
uniform vec2 lipAt;
in float number;
out vec2 vSpot;
out float vSeen;
out vec3 vPlaceSeen;
${COMMON}
vec3 onTable(float s, float column) {
  float row = clamp((s - waveSize.z) / waveSize.w, 0.0, waveSize.x - 1.0);
  ivec2 at = ivec2(int(column), int(row));
  return mix(texelFetch(waveTable, at, 0), texelFetch(waveTable, min(at + ivec2(0, 1), ivec2(waveSize.yx) - 1), 0), fract(row)).xyz;
}
void main() {
  vec3 r = hash3(vec3(number, 1.0, 5.0));
  float kind = r.z;
  float life = kind < 0.45 ? 0.75 : kind < 0.75 ? 1.1 : 1.0;
  float turn = floor(time / life + r.x);
  float age = (time / life + r.x - turn) * life;
  vec3 q = hash3(vec3(number, turn, 11.0));
  vec3 e = hash3(vec3(number, turn, 29.0)) - 0.5;
  vec3 u = hash3(vec3(number, turn, 47.0)) - 0.5;
  vec3 g = e + u;
  float peel = speeds.y;
  // Bunches: drops born near each other share a spot along the wave.
  float bunch = floor(q.x * 46.0);
  vec3 bunched = hash3(vec3(bunch, floor(time / life + r.x), 3.0));
  float s0, a0, y0;
  vec3 v;
  float drag, size;
  if (kind < 0.45) {
    // Off the edge of the lip, thrown ahead with it.
    s0 = mix(turns.x + 0.4, turns.y, bunched.x) + g.z * 0.22;
    vec3 tip = onTable(s0, lipAt.x);
    a0 = tip.x + g.x * 0.07; y0 = tip.y + g.y * 0.07;
    float fell = clamp((turns.x - s0) / (turns.x - turns.y), 0.0, 1.0) * 0.62;
    v = vec3(3.0 + g.x * 1.6, 0.5 - 9.81 * fell + g.y * 1.7 + 0.5, g.z * 0.9);
    drag = 1.2; size = 0.0016 + 0.007 * pow(q.y, 5.0) * bunched.y;
  } else if (kind < 0.75) {
    // Blown back off the top.
    s0 = mix(turns.x + 2.0, turns.y, bunched.x) + g.z * 0.35;
    vec3 top = onTable(s0, lipAt.y);
    a0 = top.x + 0.25 + g.x * 0.3; y0 = top.y + 0.02;
    v = vec3(-0.3 + g.x * 1.2, 1.4 + g.y * 1.6 + bunched.y * 1.1, g.z * 0.8);
    drag = 3.0; size = 0.0013 + 0.002 * q.y * q.y;
  } else {
    // Up from where the lip lands, and off the front of the whitewater.
    s0 = turns.y + 0.8 - 14.0 * bunched.x * bunched.x + g.z * 0.5;
    vec3 foot = onTable(s0, lipAt.x);
    a0 = foot.x + g.x * 0.5; y0 = max(foot.y, 0.0) + 0.1;
    float force = mix(1.0, 0.45, smoothstep(turns.z, turns.z - 7.0, s0));
    v = vec3(1.3 + g.x * 2.8, (3.1 + g.y * 3.4 + bunched.y * 1.6) * force, g.z * 2.0);
    drag = 1.4; size = 0.0018 + 0.009 * pow(q.y, 5.0);
  }
  float slow = (1.0 - exp(-drag * age)) / drag;
  // Air, blowing towards the sea, slows small drops to its own speed. All of it seen from the moving wave.
  float wind = -speeds.x - 2.5;
  float a = a0 + v.x * slow + (kind < 0.75 && kind >= 0.45 ? wind : wind * 0.35) * (age - slow);
  float y = y0 + v.y * slow - 9.81 / drag * (age - slow);
  float s = s0 - peel * age + v.z * slow;
  vec3 world = vec3(waveAt.x + a, y, waveAt.y + waveAt.z * s);
  vec3 moving = vec3(v.x * exp(-drag * age), v.y * exp(-drag * age) - 9.81 * slow, v.z);
  float far = distance(world, eye);
  vec4 middle = viewMatrix * vec4(world, 1.0);
  vec3 blur = mat3(viewMatrix) * moving * 0.0035;
  float pixelSize = 2.0 * far / (projectionMatrix[1][1] * screen.y);
  // A drop thinner than a pixel is drawn a pixel wide and fainter.
  float shown = max(size, 0.75 * pixelSize);
  vSeen = min(1.0, pow(size / shown, 1.5)) * smoothstep(0.0, 0.03, age) * smoothstep(life, life * 0.7, age) * step(-0.05, y);
  vec2 along = length(blur.xy) > 1e-5 ? normalize(blur.xy) : vec2(1.0, 0.0);
  float longer = shown + 0.5 * length(blur.xy);
  middle.xy += along * position.x * longer + vec2(-along.y, along.x) * position.y * shown;
  vSeen *= mix(1.0, shown / longer, 0.6);
  // Right in front of the lens they would be out of focus.
  vSeen *= smoothstep(0.5, 3.0, far);
  vSpot = position.xy;
  vPlaceSeen = world;
  gl_Position = projectionMatrix * middle;
}
`;
export const DROPS_FRAGMENT = /* glsl */ `
uniform vec3 eye;
${COMMON}
${SKY_LOOKUP}
in vec2 vSpot;
in float vSeen;
in vec3 vPlaceSeen;
out vec4 outColour;
void main() {
  float round = 1.0 - smoothstep(0.35, 1.0, dot(vSpot, vSpot));
  vec3 way = normalize(vPlaceSeen - eye);
  float c = dot(way, sun);
  // A clear ball bends most sunlight onwards, so drops blaze against the sun and are dull with it behind you.
  vec3 light = sunlight * (0.10 + 0.55 * phase(c, 0.70)) + skylight(vec3(0.0, 1.0, 0.0)) / PI * 0.8;
  outColour = vec4(light, round * vSeen);
}
`;
