import { COMMON } from './common.ts';
import { FOAM } from './foam.ts';
import { MOVED, MOVED_FROM } from './motion.ts';
import { OPTICS } from './optics.ts';
import { RIPPLES } from './ripples.ts';
import { SKY_LOOKUP } from './sky.ts';

/** Speed along the falling sheet, m/s. */
const FALL = 4.6;

/** Reads the wave's own tables, so the picture is the shape the physics rides. */
const TABLES = /* glsl */ `
precision highp sampler2D;
uniform sampler2D waveTable;
uniform sampler2D waveDrift;
/** water the sunlight has crossed, the edges of the open sky, and how thick the water is, in half wave heights */
uniform sampler2D waveLight;
/** crest along x, break along z, side, middle of the drawing along z */
uniform vec4 waveAt;
/** rows, columns, metres to the first row, metres between rows */
uniform vec4 waveSize;
/** half the wave's height, m */
uniform float unit;
/** 0 until the wave's light has been worked out, then 1 */
uniform float baked;
float waveRow(float z, vec4 waveAt) {
  return clamp(((z - waveAt.y) * waveAt.z - waveSize.z) / waveSize.w, 0.0, waveSize.x - 1.0);
}
vec4 waveRead(sampler2D from, float column, float row) {
  int c = int(clamp(column, 0.0, waveSize.y - 1.0));
  int r = int(floor(row));
  return mix(texelFetch(from, ivec2(c, r), 0), texelFetch(from, ivec2(c, min(r + 1, int(waveSize.x) - 1)), 0), fract(row));
}
`;

export const BETWEEN = (way: 'in' | 'out') => /* glsl */ `
centroid ${way} vec3 vWorld;
centroid ${way} vec3 vNormal;
/** How far the lip has rolled over, before it joins the whitewater. */
centroid ${way} float vCurtain;
/** crossed water, the edges of the open sky, thickness */
centroid ${way} vec4 vLight;
/** where the water was before the wave came: along z, then along x. Then foam, and how close to a thrown lip */
centroid ${way} vec4 vWater;
/** ahead of the crest, distance from the break, how much the pattern is squeezed, height, in half wave heights but for the third */
centroid ${way} vec4 vPlace;
/** along the wave, and metres along the sheet: for foam that rides with the wave */
centroid ${way} vec2 vRoll;
`;

/**
 * Lays the wave's table out as a surface. Past the ends of the sheet the water settles to a flat sea, so the wave and
 * the sea all around it are one surface with no seam.
 */
export const WATER_VERTEX = /* glsl */ `
${COMMON}
${TABLES}
uniform float time;
uniform float chopSize;
uniform vec3 eye;
/** How far the crest has come, m, for everything that stays with the water. */
uniform float crestAt;
uniform vec3 boardAt;
/** 1 when no whitewater is drawn on top, so the sheet has to heap up itself. */
uniform float heaps;
uniform sampler2D foamTile;
/** How fast the wave comes in, and how fast it breaks along its own side, m/s. */
uniform vec2 pace;
${MOVED_FROM}
${BETWEEN('out')}
/** Chop too small for the table and too big for the ripple textures. Height and slope. */
vec3 chop(vec2 p, float far, float time) {
  vec3 sum = vec3(0.0);
  #define WAVE(kx, kz, a, w, ph) { vec2 k = vec2(kx, kz); float n = length(k); float keep = a * (1.0 - smoothstep(0.4, 1.0, far * n * 0.012)); \\
    float at = dot(k, p) + w * time + ph; sum += vec3(keep * sin(at), keep * k * cos(at)); }
  WAVE(0.92, 0.31, 0.034, 2.9, 0.3)
  WAVE(1.33, -0.86, 0.022, 3.8, 2.1)
  WAVE(-0.71, 1.64, 0.018, 4.0, 4.4)
  WAVE(2.31, 1.12, 0.012, 5.0, 1.2)
  WAVE(2.05, -2.63, 0.009, 5.6, 5.1)
  WAVE(0.37, 0.52, 0.04, 2.4, 3.3)
  return sum;
}
/** Lumps along the top of the wave, so the crest is never a ruled line. Height and slope along z. */
vec2 lumps(float z) {
  vec2 sum = vec2(0.0);
  #define LUMP(k, a, p) sum += a * vec2(sin(k * z + p), k * cos(k * z + p));
  LUMP(0.83, 0.050, 0.4) LUMP(1.94, 0.030, 2.2) LUMP(4.7, 0.011, 1.0) LUMP(9.1, 0.0055, 4.0)
  return sum;
}
/** How the water at this corner moves, m/s, as opposed to the wave, which only passes through it. */
vec3 flow;
/** Where this corner of the water is, with everything the pixels need to know about it. */
vec3 waterAt() {
  float z = position.z + waveAt.w;
  float row = waveRow(z, waveAt);
  float column = position.x;
  float past = position.y;
  float settle = exp(-abs(past) / 6.0);
  vec4 here = waveRead(waveTable, column, row);
  vec4 drift = waveRead(waveDrift, column, row);
  vec4 ahead = waveRead(waveTable, column - 1.0, row);
  vec4 behind = waveRead(waveTable, column + 1.0, row);
  float reach = max(0.25, 0.5 * waveSize.w);
  vec4 up = waveRead(waveTable, column, waveRow(z + reach, waveAt));
  vec4 down = waveRead(waveTable, column, waveRow(z - reach, waveAt));
  // Water keeps its place in the pattern it had before the wave came. That says how it slides through the wave's shape:
  // along the sheet by q columns a second, and along the wave by w metres.
  vec4 driftAhead = waveRead(waveDrift, column - 1.0, row), driftBehind = waveRead(waveDrift, column + 1.0, row);
  float side = waveAt.z;
  vec4 shapeQ = (behind - ahead) * 0.5, shapeS = (up - down) * side / (2.0 * reach);
  vec2 driftQ = (driftBehind.xy - driftAhead.xy) * 0.5;
  vec2 driftS = (waveRead(waveDrift, column, waveRow(z + reach, waveAt)).xy - waveRead(waveDrift, column, waveRow(z - reach, waveAt)).xy) * side / (2.0 * reach);
  float restQ = shapeQ.x - driftQ.x, restS = shapeS.x - driftS.x;
  mat2 pattern = mat2(restQ, -driftQ.y, restS * side, 1.0 - driftS.y * side);
  float room = determinant(pattern);
  flow = vec3(0.0);
  if (past == 0.0 && abs(room) > 1e-4) {
    vec2 qw = inverse(pattern) * vec2(restS * pace.y - pace.x, -driftS.y * pace.y);
    float s1 = side * qw.y - pace.y;
    flow = clamp(vec3(pace.x + shapeQ.x * qw.x + shapeS.x * s1, shapeQ.y * qw.x + shapeS.y * s1, qw.y), -15.0, 15.0);
  }
  vec3 across = past == 0.0 ? vec3(ahead.xy - behind.xy, 0.0) : vec3(1.0, 0.0, 0.0);
  float wide = length(across);
  across = wide > 1e-5 ? across / wide : vec3(1.0, 0.0, 0.0);
  vec3 n = past == 0.0 ? normalize(cross(vec3(up.xy - down.xy, 2.0 * reach), across)) : vec3(0.0, 1.0, 0.0);

  vec3 spot = vec3(here.x + past, here.y * settle, z);
  // The unbroken shoulder eventually flattens into the open sea. Otherwise the final
  // cross-section repeats all the way to the horizon as a straight diagonal stripe.
  float shoulder = 1.0 - smoothstep(25.0, 100.0, (z - boardAt.z) * side);
  spot.y *= shoulder;
  flow *= shoulder;
  n = normalize(mix(vec3(0.0, 1.0, 0.0), n, shoulder));
  float high = spot.y / unit;
  vec3 world = vec3(waveAt.x + spot.x, spot.y, z);
  vec2 still = vec2(crestAt + spot.x, z);
  float far = distance(world, eye);
  // The physics knows nothing of the chop, so there is none near the board. It would seem to float and dive.
  float away = smoothstep(2.5, 9.0, distance(world.xz, boardAt.xz));
  vec3 small = chop(still, far, time) * chopSize;
  // The other lines of swell, behind and in front of this one.
  float open = max(1.0 - shoulder, smoothstep(9.0, 45.0, abs(spot.x + 4.0)));
  float line = spot.x * 0.115 + 0.35 * sin(z * 0.021) + 0.6;
  float swell = 0.42 * open * (0.7 + 0.3 * sin(z * 0.05 + 1.0));
  // Far off the corners are too far apart to follow it. There only its light and shade is left, and then nothing.
  small.xy += swell * vec2(sin(line) * smoothstep(170.0, 70.0, abs(spot.x)), 0.115 * cos(line) * smoothstep(900.0, 200.0, abs(spot.x)));
  small *= mix(1.0, 0.35, smoothstep(0.3, 1.2, high)) * away;
  vec3 out3 = n;
  n = normalize(n - vec3(small.y, 0.0, small.z) * max(n.y, 0.0));
  world += out3 * small.x;
  vec2 lump = lumps(z + 0.25 * sin(still.x * 1.7)) * smoothstep(0.5, 1.7, high) * away * unit;
  world.xy += lump.x * vec2(0.5, 1.0);
  // The edge of the lip hangs in uneven fingers.
  float finger = 0.45 * sin(z * 5.3 + 1.7 * sin(z * 2.1)) + 0.35 * sin(z * 11.9 + 2.0) + 0.2 * sin(z * 23.7);
  world.xy += here.w * here.w * finger * away * vec2(0.05, 0.10);
  n = normalize(n - vec3(0.0, 0.0, lump.y) * (max(n.y, 0.0) + 0.5 * n.x));
  vRoll = vec2(z, drift.z);
  float boil = heaps * smoothstep(0.55, 1.0, here.z) * settle;
  if (boil > 0.0) {
    vec2 at = vec2(z, drift.z - 2.2 * time);
    world += out3 * boil * 0.75 * (0.62 * textureLod(foamTile, at / 6.4, 4.0).b + 0.38 * textureLod(foamTile, at / 2.56 + 0.4, 4.0).b - 0.3);
  }

  vNormal = n;
  vWorld = world;
  float s = (z - waveAt.y) * side;
  vCurtain = smoothstep(0.0, 0.006, here.w) * smoothstep(-10.5, -7.0, s / unit);
  // Follow the falling ribs in the previous picture too. Their movement around the curl has no sideways drift.
  if (vCurtain > 0.0) {
    vec2 fall = vec2(pace.x, 0.0) - shapeS.xy * pace.y;
    float slope = across.x - across.y;
    float along = clamp((${FALL} + pace.x - fall.x + fall.y) * slope / max(0.16, slope * slope), -8.0, 8.0);
    flow = mix(flow, vec3(fall + across.xy * along, 0.0), vCurtain);
  }
  // Until the light is worked out: the front of the wave stands in some water's shade, and thin water is at the top.
  float front = smoothstep(-0.5, 0.5, spot.x / unit);
  vec4 guess = vec4(1.6 * front * (1.0 - smoothstep(0.4, 1.6, high)) * step(0.05, high), 0.0, PI - 0.9 * front * smoothstep(0.0, 0.5, high), 0.35 + 1.1 * (2.0 - clamp(high, 0.0, 2.0)));
  vLight = mix(guess, waveRead(waveLight, column, row), baked);
  vLight = mix(vec4(0.0, 0.0, PI, 3.0), vLight, settle * shoulder);
  float squeeze = 1.0;
  if (past == 0.0 && wide > 1e-4) squeeze = clamp(abs((ahead.x - driftAhead.x) - (behind.x - driftBehind.x)) / wide, 0.5, 5.0);
  vWater = vec4(z - drift.y, crestAt + spot.x - drift.x, here.z * settle, here.w);
  vPlace = vec4(spot.x / unit, s / unit, squeeze, high);
  return world;
}
void main() {
  vec3 world = waterAt();
  vBefore = before * vec4(world - flow * since, 1.0);
  vec4 seen = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * seen;
  // A planing board presses a hollow into the water. The water here has none, so near the board it counts as slightly
  // further away than it is, which keeps it from covering the deck.
  float back = seen.z - 0.16 * (1.0 - smoothstep(1.0, 1.7, distance(world, boardAt)));
  gl_Position.z = (projectionMatrix[2][2] * back + projectionMatrix[3][2]) / -back * gl_Position.w;
}
`;

/** Puts the pieces together for one pixel of water. */
export const WATER_FRAGMENT = /* glsl */ `
precision highp sampler2DShadow;
uniform vec3 eye;
uniform float time;
uniform float chopSize;
uniform float unit;
/** 1 for the finest ripples and bubbles */
uniform float fine;
uniform float crestAt;
uniform float heaps;
uniform float baked;
uniform vec3 foamTint;
uniform bool reef;
uniform float horizonLift;
uniform sampler2D roofMap;
uniform vec4 roofSpan;
/** Where the lip throws, lands and has shut the tube, in half wave heights from the break. */
uniform vec3 turns;
${COMMON}
${SKY_LOOKUP}
uniform sampler2D foamTile;
/** The board's marks: smoothed water, and foam. */
uniform sampler2D surfTrack;
uniform float trackSize;
uniform vec2 trackFrom;
/** How much of the water before a covered rider to clear away, and where the rider is. */
uniform float veil;
uniform float veilReach;
uniform vec3 veilAt;
/** The shadow of the rider and the board. */
uniform sampler2DShadow shadowMap;
uniform mat4 shadowPlace;
uniform float shadows;
/** From a place to the board's own space, and half the board's length, thickness and width, m. */
uniform mat4 onBoard;
uniform vec3 boardSize;
/** The rider and the board as seen from under the water by them, and the rider's place. The last is 0 when there is nothing to see. */
uniform sampler2D mirrorMap;
uniform mat4 mirrorAt;
uniform vec4 mirrored;
${RIPPLES}
${FOAM}
${OPTICS}
/** Light let through the top of the face, as a share of the sun's. */
const float TOP_GLOW = 0.075;
${BETWEEN('in')}
${MOVED}
layout(location = 0) out vec4 outColour;
layout(location = 1) out vec4 outMoved;

float shadowHere() {
  if (shadows < 0.5) return 1.0;
  vec3 at = (shadowPlace * vec4(vWorld, 1.0)).xyz;
  if (any(lessThan(at, vec3(0.0))) || any(greaterThan(at, vec3(1.0)))) return 1.0;
  float sum = 0.0;
  for (int i = 0; i < 4; i++) sum += texture(shadowMap, vec3(at.xy + (vec2(i & 1, i >> 1) - 0.5) * 0.0024, at.z - 0.001));
  // Water is full of light from the sides, so no shadow on it is black.
  return mix(0.28, 1.0, sum / 4.0);
}

/** How much of the sky the board takes from water close under it and beside it. */
float underBoard() {
  vec3 at = (onBoard * vec4(vWorld, 1.0)).xyz;
  // The board is pointed at both ends.
  float off = length(max(abs(at) - boardSize * vec3(1.0, 1.0, sqrt(max(0.0, 1.0 - pow(abs(at.x) / boardSize.x, 3.0)))), 0.0));
  return 1.0 - 0.62 * exp(-off * off * 28.0) - 0.16 * exp(-off * off * 4.0);
}
void main() {
  vec3 toEye = eye - vWorld;
  float far = length(toEye);
  toEye /= far;
  float ahead = vPlace.x, s = vPlace.y, high = vPlace.w;
  vec3 plain = normalize(vNormal);
  float steep = smoothstep(0.008, 0.24, 1.0 - plain.y) * smoothstep(-2.0, 0.0, ahead);
  // On the face the lines follow the drift. Over the lip they run forward and fall, keeping their place along the crest.
  vec4 lines = vec4(0.47, 0.44, 0.0, 0.5);
  if (fine > 0.5) {
    vec4 patchy = texture(foamTile, vWater.xy * vec2(0.13, 0.086));
    vec2 face = vWater.xy * vec2(0.57, 0.055);
    face.x += 0.086 * patchy.a;
    vec4 pulledLines = texture(ribTile, face);
    pulledLines.b *= smoothstep(0.34, 0.67, patchy.a + 0.32 * (patchy.b - 0.5)) * (0.44 + 0.21 * sunDisc);
    pulledLines.rg = mix(lines.rg, pulledLines.rg, 0.42 + 0.41 * patchy.a);
    vec2 fall = vec2(vRoll.x, unit * (ahead - high) - ${FALL} * time) * vec2(0.63, 0.087);
    lines = mix(pulledLines, texture(ribTile, fall), vCurtain);
  }
  float folds = lines.r - 0.47, ribs = lines.g - 0.44;
  float tear = sat(lines.r + 0.84 * ribs + 0.42 * (lines.a - 0.5));
  // A covered rider shows through the water between them and the camera.
  float feather = 0.0;
  if (veil > 0.0 && high > 0.52) {
    vec3 rider = veilAt - eye;
    float gap = length(rider);
    float along = dot(vWorld - eye, rider) / gap;
    float off = length(vWorld - eye - rider * (along / gap));
    float clear = veil * (1.0 - smoothstep(1.0, 2.1, off)) * (1.0 - smoothstep(gap - 1.1, gap - 0.6, along - veilReach));
    // It opens like a tear in the water, along the streaks of the falling lip.
    float torn = 0.44 * texture(foamTile, vRoll * vec2(0.42, 0.11)).b + 0.56 * tear;
    clear *= smoothstep(0.52, 0.86, high);
    float edge = 0.32 + 0.36 * smoothstep(0.12, 0.86, torn) - clear;
    if (edge < 0.0) discard;
    feather = (1.0 - smoothstep(0.0, 0.33, edge)) * mix(1.0, 0.26, vCurtain);
  }
  vec3 alongZ = vec3(0.0, 0.0, 1.0);
  vec3 upFlow = normalize(cross(plain, alongZ));
  float crossed = max(0.0, vLight.x) * unit;
  float open = sat(0.5 * (cos(vLight.y) - cos(vLight.z)));
  float shade = shadowHere();
  float room = underBoard();

  vec4 marks = texture(surfTrack, (vWater.yx - trackFrom) / trackSize);
  float slick = 0.85 * marks.r * marks.r * marks.r;
  pull(vWater.xy, vPlace.z * (1.0 + 1.6 * steep));
  float drawn = max(steep, vCurtain);
  vec4 r = ripples(vWater.xy, drawn, far) * vec4(vec2(1.0 - 0.8 * slick), 1.0 - 0.9 * slick, 1.0 - 0.8 * slick);
  r.xy += vec2(0.3 * folds + 0.60 * ribs, 0.21 * ribs) * drawn;
  r.xy *= chopSize;
  r.z *= chopSize * chopSize;
  // Far off every pixel holds many ripples, also where the card thinks otherwise.
  float many = smoothstep(50.0, 170.0, far);
  #ifdef AURORA
  // Keep the longer ripples in the path of the moon.
  if (far > 22.0) r.xy += oneRipple(vWater.xy, 49.0, 0.14, vec2(0.7, 0.4), 0.084 * smoothstep(22.0, 70.0, far)).xy;
  #endif
  r = vec4(r.xy * (1.0 - many), max(r.z, 0.03 * many), r.w * (1.0 - many));
  vec3 n = normalize(plain - alongZ * r.x - upFlow * r.y);
  // A ripple can't turn its back to the eye and still be seen.
  float facing = dot(n, toEye);
  n = normalize(n + toEye * 0.5 * (sqrt(facing * facing + 0.012) - facing));
  float rough = 0.0006 + r.z;
  float cosine = sat(dot(n, toEye));

  // Light in the water: sun that has come through the wave, and sky.
  vec3 sunHere = sunlight * shade * exp(-(absorb + scatter * 0.25) * crossed);
  vec3 skyHere = skylight(plain) * open * room;
  // Where the tube shuts there is nothing but foam inside.
  float shut = smoothstep(0.95, 0.6, open) * smoothstep(turns.z + 2.5, turns.z + 0.8, s);
  // Old foam lies where whitewater has been through, and round the break. A clean wave only has a few threads on its face.
  float been = smoothstep(6.0, -1.5, s + 0.5 * max(0.0, ahead));
  float old = mix(0.075 * steep, 0.34, been) * (1.0 - 0.6 * (1.0 - been) * smoothstep(-0.2, -3.0, ahead));
  // Bubbles from the fins disperse sooner than the wake from the rails.
  float trail = max(0.95 * marks.g, 0.24 * slick * slick);
  float glass = vCurtain * fine;
  Foam foam = foamAt(vWater.xy, max(vWater.z, shut) * (1.0 - glass), old, steep, far, slick, trail);
  float filaments = smoothstep(0.34, 0.78, tear) * smoothstep(0.13, 0.9, vWater.w);
  // Thin patches left by a broken wave open up between rafts of bubbles.
  float lace = smoothstep(0.26, 0.78, lines.a + 0.6 * ribs);
  if (fine > 0.5 && foam.cover > 0.01 && far < 19.0) {
    vec4 bubbles = textureGrad(foamTile, vWater.xy * 1.65, waterX * 1.65, waterY * 1.65);
    lace = mix(lace, smoothstep(0.45, 0.82, bubbles.g), 0.75 * smoothstep(19.0, 9.0, far));
  }
  foam.cover *= mix(0.08 + 0.9 * lace, 1.0, max(smoothstep(0.0, 0.15, trail), vWater.z));
  // Water pushed out in front of the breaker thins to a net of small bubbles.
  if (fine > 0.5 && s < -1.0 && high < 0.8 && ahead > 1.0 && ahead < 7.0) {
    vec4 froth = textureGrad(foamTile, vWater.xy * 0.73, waterX * 0.73, waterY * 0.73);
    vec2 behind = vec2(ahead - 0.41 - froth.a * 1.43, s - 0.6);
    vec4 roof = textureLod(roofMap, (behind - roofSpan.xz) / (roofSpan.yw - roofSpan.xz), 0.0);
    float push = smoothstep(0.02, 0.65, max(roof.w, roof.y)) * smoothstep(0.8, 0.2, high) * smoothstep(1.0, 2.4, ahead);
    float raft = push * smoothstep(0.64, 0.94, froth.r + 0.36 * (foam.net - 0.45) + 0.23 * (froth.g - 0.5));
    foam.cover = max(foam.cover, raft);
    foam.milk = max(foam.milk, 0.24 * push);
    foam.thick = max(foam.thick, 0.55 * raft);
  }
  foam.cover = mix(foam.cover, filaments + 0.24 * smoothstep(0.54, 0.95, tear), glass);
  foam.cover = max(sat(foam.cover), lines.b * drawn * (1.0 - slick));
  foam.milk = mix(foam.milk, 0.32 * filaments, glass);
  // Where the lip has fallen into the whitewater it turns white, and further down the whitewater takes over.
  float landed = baked * smoothstep(turns.y + 0.4, turns.y - 2.4, s) * smoothstep(0.02, 0.35, vWater.w);
  float sunk = (1.0 - heaps) * landed * smoothstep(1.15, 0.5, vPlace.w + 0.5 * (sat(foam.net) - 0.5));
  // The edge of the lip is torn into fingers and holes, thinner towards the tip.
  if (mix(foam.net, tear, glass) + 0.08 - 0.70 * smoothstep(0.52, 1.0, vWater.w) * (1.0 - landed) < 0.0 || sunk > 0.5) discard;
  float white = landed * smoothstep(1.45, 0.75, vPlace.w + 0.7 * (sat(foam.net) - 0.5));
  foam.cover = max(foam.cover, white);
  foam.thick = max(foam.thick, white);
  // Light also spreads sideways in water, so no shadow on it is black.
  vec3 lightIn = (sunHere + 0.2 * sunlight * room) * max(0.25, sun.y) + skyHere;
  vec3 deepColour = deepLight(lightIn, foam.milk);

  vec3 into = refract(-toEye, n, 0.75);
  float deep = min(vLight.w, 3.0) * unit / max(0.22, -dot(into, plain));
  vec3 body = deepColour * (1.0 - exp(-2.0 * deep * (absorb + 0.4)));
  // Level water shows its depth, dark and blue. Only a wave lifts light up into view.
  float lifted = smoothstep(0.25, 1.5, high) * smoothstep(-2.6, -0.4, ahead);
  float trough = smoothstep(7.0, 1.5, ahead) * smoothstep(-1.0, 0.6, ahead) * smoothstep(1.1, 0.1, high);
  body *= mix(vec3(0.42, 0.58, 0.78), vec3(1.0), lifted) * (1.0 - 0.42 * trough);
  body += glowLight(into, crossed, deep, foam.milk) * mix(1.0, shade, 0.7) * mix(vec3(0.50, 0.64, 0.87), vec3(1.0), lifted);
  body *= 1.0 - vec3(0.36, 0.28, 0.14) * smoothstep(1.85, 0.35, high) * smoothstep(12.0, 6.0, abs(ahead));
  // The reef stays put while the water slides over it. Follow the bent ray down to pale sand and ledges.
  if (reef) {
    vec2 bottom = vec2(crestAt + ahead * unit, vWorld.z) + into.xz * (2.8 + vWorld.y) / max(0.35, -into.y);
    vec4 shoal = texture(foamTile, bottom / 35.0);
    vec4 ledge = texture(foamTile, bottom / 9.0);
    float sand = smoothstep(0.42, 0.68, shoal.a + 0.42 * (ledge.b - 0.6));
    float pool = smoothstep(0.23, 0.62, shoal.a);
    float bed = (1.0 - lifted) * smoothstep(0.1, 0.95, plain.y);
    float caustic = 0.63 + 0.9 * ledge.g;
    if (fine > 0.5) {
      vec2 light = bottom / 6.7 + 0.04 * r.xy + time * vec2(0.037, 0.02);
      caustic += 0.72 * smoothstep(0.77, 0.98, texture(foamTile, light).r);
    }
    body *= 1.0 - bed * (0.28 - 0.2 * pool);
    body += lightIn * vec3(0.009, 0.063, 0.052) * bed * (0.20 + 0.8 * pool) * (0.42 + 0.58 * sand) * caustic;
  }
  // The top third of a face that stands up between you and the sun. The higher, the less water is in the light's way.
  float top = smoothstep(0.9, 2.0, high) * smoothstep(-0.7, 0.3, ahead) * smoothstep(0.08, 0.45, 1.0 - plain.y);
  vec2 level2 = normalize(toEye.xz + 1e-4);
  float against = 0.45 + 0.55 * smoothstep(-0.6, 0.7, -dot(level2, normalize(sun.xz)));
  body += TOP_GLOW * sunlight * exp(-absorb * (0.9 + 2.6 * max(0.0, 2.05 - high)) * unit) * top * against * mix(1.0, shade, 0.7) * vec3(0.8, 1.0, 0.72);
  #ifdef AURORA
  body += (vec3(0.002, 0.006, 0.012) + vec3(0.003, 0.020, 0.027) * lifted) * (0.6 + 0.4 * open) * room;
  #endif
  // Every ripple catches more or less of the sun as it leans, and gathers it under its top.
  body *= clamp(1.0 + 0.18 * r.w + 0.95 * (dot(n, sun) - dot(plain, sun)) + drawn * (0.24 * folds + 0.54 * ribs), 0.65, 1.5) * (1.0 - 0.12 * slick);
  // The lip is thin enough to see through: sky behind it from inside, the dark tube behind it from outside.
  vec3 tube = deepColour * 0.7 + vec3(0.004, 0.012, 0.012);
  float skyBehind = smoothstep(0.35, -0.2, plain.y) * smoothstep(-0.25, 0.05, -toEye.y + 0.1);
  if (deep < 2.8) {
    vec3 behind = tube;
    if (skyBehind > 0.0) behind = mix(tube, sky(normalize(-toEye + 0.15 * (into + toEye)), 3.0), skyBehind);
    body += behind * exp(-deep * (absorb * 1.5 + 1.6)) * 0.9;
  }

  // Mirror image: sky where the way is open, and the wave itself where it isn't.
  float shine = fresnel(cosine, rough);
  shine += 0.038 * drawn * (1.0 - shine);
  vec3 away = reflect(-toEye, n);
  away = normalize(away + plain * max(0.0, 0.02 - dot(away, plain)));
  // There are always ripples too small to draw, so no cloud is mirrored sharply.
  float level = 0.5 * log2(1.0 + rough * 900.0) + 2.8 - 1.3 * drawn;
  // A ray sent down by a ripple meets another ripple, and mostly goes up from there.
  float up = sqrt(away.y * away.y + horizonLift);
  vec3 image = sky(normalize(vec3(away.x, up, away.z)), level + 1.5 * smoothstep(0.35, 0.0, abs(away.y)));
  // Rays that run along the wave cross it slowly, so they count as steeper than they are.
  float angle = atan(up + 0.18 * abs(away.z), away.x);
  float soft = 0.10 + 1.6 * sqrt(rough) + 0.25 * abs(away.z);
  float clear = max(smoothstep(0.06, 0.02, vLight.y), smoothstep(vLight.y - soft, vLight.y + soft, angle)) * (1.0 - smoothstep(vLight.z - soft, vLight.z + soft, angle));
  clear *= mix(1.0, smoothstep(-0.05, 0.05, away.y), smoothstep(0.75, 0.45, open));
  clear = mix(clear, 1.0, smoothstep(0.93, 0.98, open));
  vec3 wall = mix(deepColour * 0.9, glowSize * sunlight * vec3(0.004, 0.030, 0.026), sat(away.y * 1.4 + 0.1));
  wall = mix(wall, vec3(0.42, 0.46, 0.48), smoothstep(turns.y + 1.0, turns.z, s + away.z * skySide * 2.0) * smoothstep(0.0, 1.0, ahead));
  #ifdef AURORA
  wall *= vec3(0.12, 0.25, 0.34);
  image *= 1.32;
  // A column of facets under each lit cabin catches the same warm light.
  if (far > 10.0 && plain.y > 0.92) {
    float x = skySpot(-toEye).x + r.x * 0.012;
    float panes = textureLod(skyMap, vec2(x, 0.095 + 0.17 * r.y), 2.2).r;
    image += vec3(1.0, 0.40, 0.11) * max(0.0, panes - 0.06) * smoothstep(10.0, 50.0, far);
  }
  #endif
  image = mix(wall, image, clear) * mix(room, 1.0, 0.5);
  // Just behind the top the sea lies in the wave's lee. That dark band is what the crest stands out against.
  float lee = smoothstep(-0.2, -1.6, ahead) * smoothstep(-26.0, -5.0, ahead) * (1.0 - smoothstep(15.0, 42.0, far));
  image *= 1.0 - 0.45 * lee;
  body *= 1.0 - 0.35 * lee;
  // Only water that faces the way it does by the board. A roof over the rider would need a picture of its own.
  if (mirrored.w > 0.5 && plain.y > 0.2) {
    vec3 gap = mirrored.xyz - vWorld;
    float off = length(gap);
    if (off < 6.0) {
      vec4 spot = mirrorAt * vec4(vWorld + away * off, 1.0);
      vec2 at = spot.xy / spot.w;
      if (spot.w > 0.0 && at == clamp(at, 0.0, 1.0)) {
        vec4 seen = textureLod(mirrorMap, at, 1.0 + 0.5 * log2(1.0 + rough * 4000.0)) * smoothstep(6.0, 4.0, off) * smoothstep(0.2, 0.5, plain.y);
        image = image * (1.0 - seen.a) + seen.rgb;
      }
    }
  }
  vec3 colour = mix(body, image, shine);
  // As bright as it really is, the glitter would be as white as foam and hide where the wave is broken. Near the
  // rider only a glint of it is left.
  float glint = glitter(n, toEye, sun, rough + 0.0009);
  #ifdef AURORA
  glint *= 1.0 - 0.76 * many;
  #endif
  float known = smoothstep(15.0, 55.0, far);
  colour += sunHere * step(crossed, 3.0) * mix(0.6 * glint * glint / (glint * glint + 12.0), min(4.0, glint), known);

  vec3 frothOut = normalize(plain - alongZ * (foam.slope.x + r.x * 0.5) - upFlow * (foam.slope.y + r.y * 0.5));
  vec3 frothSun = mix(sunHere, vec3(dot(sunHere, vec3(0.33))), 0.5);
  float tone = foam.tone;
  if (heaps > 0.5 && vWater.z > 0.3) {
    // With no whitewater drawn on top, the foam on the sheet rolls with the wave instead of staying behind.
    vec2 roll = vec2(vRoll.x, vRoll.y - 2.2 * time);
    vec4 heap = texture(foamTile, roll / 6.4), crumbs = texture(foamTile, roll / 2.1 + 0.3);
    tone = mix(tone, 0.25 + 0.9 * smoothstep(0.25, 0.8, 0.6 * heap.b + 0.4 * crumbs.b), smoothstep(0.3, 0.7, vWater.z));
  }
  // Thin foam on glowing water glows with it.
  vec3 froth = foamLight(frothOut, toEye, frothSun, open * room, foam.thick) * tone + body * 0.55 * (1.0 - shut);
  // In the thick of it light comes from every side, as it does in the whitewater around it.
  froth = mix(froth, (sunlight * vec3(0.075, 0.084, 0.095) + skylight(vec3(0.0, 1.0, 0.0)) * 0.2) * (0.7 + 0.5 * tone), white);
  colour = mix(colour, froth * foamTint, foam.cover * (0.72 + 0.28 * foam.thick));
  colour = mix(colour, (sunlight * 0.15 + skyHere * 0.29) * foamTint, feather);
  outColour = vec4(clamp(haze(colour, -toEye, far), 0.0, 60.0), 1.0);
  outMoved = vec4(moved(), 0.0, 1.0);
}
`;
