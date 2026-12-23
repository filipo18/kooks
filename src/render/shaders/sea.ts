import { COMMON } from './common.ts';
import { SEA_BEFORE, SEA_CODE } from './seaWaves.ts';
import { MOVED_FROM } from './motion.ts';
import { BETWEEN } from './water.ts';

/** Lays out the open sea, with no surf on it. Its waves are the physics' own list, and it looks like the water a wave is made of. */
export const SEA_VERTEX = /* glsl */ `
${COMMON}
${SEA_CODE}
${SEA_BEFORE}
uniform vec3 boardAt;
/** The spot the waves are counted from, in the world: along x, then z. */
uniform vec2 seaFrom;
${MOVED_FROM}
${BETWEEN('out')}
void main() {
  Sea sea = seaAt(position.xz);
  vec3 world = position + vec3(seaCentre.x, sea.height, seaCentre.y);
  vWorld = world;
  vNormal = normalize(vec3(-sea.slope.x, 1.0, -sea.slope.y));
  vAcross = vec3(1.0, 0.0, 0.0);
  vLight = vec4(0.0, 0.0, PI, 3.0);
  // The pattern belongs to the water, so look it up where the water here has come from.
  vec2 rest = seaFrom + position.xz - sea.moved;
  vWater = vec4(rest.yx, 0.0, 0.0);
  vPlace = vec4(20.0, 100.0, 1.0, sea.height);
  vRoll = rest.yx;
  // The same water one picture ago.
  vec2 was = position.xz - sea.moved;
  was += seaBefore(was).moved;
  vBefore = before * vec4(was.x + seaCentre.x, seaBefore(was).height, was.y + seaCentre.y, 1.0);
  vec4 seen = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * seen;
  // A planing board presses a hollow into the water. The water here has none, so near the board it counts as slightly
  // further away than it is, which keeps it from covering the deck.
  float back = seen.z - 0.5 * (1.0 - smoothstep(1.2, 3.5, distance(world, boardAt)));
  gl_Position.z = (projectionMatrix[2][2] * back + projectionMatrix[3][2]) / -back * gl_Position.w;
}
`;
