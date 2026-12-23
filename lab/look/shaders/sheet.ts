/** Lays the wave's table out as a surface. The first and last column run on as open sea, so there is no join to hide. */
export const SHEET_VERTEX = /* glsl */ `
precision highp sampler2D;
uniform sampler2D waveTable;
uniform sampler2D waveNormal;
uniform sampler2D waveLight;
uniform sampler2D waveFlow;
/** crest along x, break along z, side */
uniform vec4 waveAt;
/** rows, columns, metres to the first row, metres between rows */
uniform vec4 waveSize;
uniform float time;
uniform vec3 eye;
uniform vec3 turns;
uniform vec2 lipAt;
centroid out vec3 vWorld;
centroid out vec3 vOut;
centroid out vec3 vUpFlow;
centroid out vec4 vLight;
/** Where the water came from (along z, along x), foam, thickness */
centroid out vec4 vWater;
/** ahead of the crest, distance from the break, column of the table, height */
centroid out vec4 vPlace;

vec4 cellOf(sampler2D map, float row, float column) { return texelFetch(map, ivec2(int(column), int(row)), 0); }
vec4 onSheet(sampler2D map, float row, float column) {
  float r = floor(row);
  float n = min(r + 1.0, waveSize.x - 1.0);
  return mix(cellOf(map, r, column), cellOf(map, n, column), row - r);
}
/** Chop too small for the table and too big for the ripple textures. Height and slope. */
vec3 chop(vec2 p, float far) {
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
  LUMP(0.83, 0.050, 0.4) LUMP(1.94, 0.030, 2.2) LUMP(4.7, 0.011, 1.0) LUMP(9.1, 0.0055, 4.0) LUMP(17.3, 0.0022, 0.0)
  return sum;
}
void main() {
  float column = clamp(position.x, 0.0, waveSize.y - 1.0);
  float row = clamp((position.y - waveSize.z) / waveSize.w, 0.0, waveSize.x - 1.0);
  vec4 here = onSheet(waveTable, row, column);
  vec4 facing = onSheet(waveNormal, row, column);
  vLight = onSheet(waveLight, row, column);
  vec4 flow = onSheet(waveFlow, row, column);
  float past = position.x - column;
  // Out beyond the table: 40 steps that grow, out to the horizon.
  float run = past == 0.0 ? 0.0 : -sign(past) * 0.4 * (exp(abs(past) * 0.21) - 1.0);
  float ahead = here.x + run;
  float z = waveAt.y + waveAt.z * position.y;
  vec3 world = vec3(waveAt.x + ahead, here.y, z);
  float far = distance(world, eye);
  vec3 small = chop(world.xz, far);
  // The other lines of swell, behind and in front of this one.
  float open = smoothstep(9.0, 45.0, abs(ahead + 4.0));
  float line = world.x * 0.115 + 0.35 * sin(world.z * 0.021) + 0.6;
  float swell = 0.42 * open * (0.7 + 0.3 * sin(world.z * 0.05 + 1.0));
  small.x += swell * sin(line);
  small.y += swell * 0.115 * cos(line);
  vec3 n = normalize(facing.xyz);
  float calm = mix(1.0, 0.35, smoothstep(0.3, 1.2, here.y));
  small *= calm;
  n = normalize(n - vec3(small.y, 0.0, small.z) * max(n.y, 0.0));
  world += normalize(facing.xyz) * small.x;
  vec2 lump = lumps(z + 0.25 * sin(world.x * 1.7)) * smoothstep(0.5, 1.7, here.y);
  world.y += lump.x;
  world.x += 0.5 * lump.x;
  // The edge of the lip hangs in uneven fingers.
  float tip = 1.0 - smoothstep(0.0, 16.0, abs(column - lipAt.x));
  tip *= smoothstep(turns.x, turns.x - 1.5, position.y) * smoothstep(turns.y - 1.0, turns.y + 0.5, position.y);
  float finger = 0.45 * sin(z * 5.3 + 1.7 * sin(z * 2.1)) + 0.35 * sin(z * 11.9 + 2.0) + 0.2 * sin(z * 23.7);
  world += tip * finger * vec3(0.05, 0.10, 0.0);
  n = normalize(n - vec3(0.0, 0.0, lump.y) * (max(n.y, 0.0) + 0.5 * n.x));
  vOut = n;
  vUpFlow = normalize(cross(n, vec3(0.0, 0.0, 1.0)));
  vWorld = world;
  vWater = vec4(z, waveAt.x + flow.x + run, here.z * exp(-max(0.0, abs(run)) / 25.0), facing.w);
  vPlace = vec4(ahead, position.y, column, here.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;
