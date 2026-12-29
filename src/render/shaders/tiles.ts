/** Textures drawn once by the graphics card. All of them repeat without a seam. */

/** Ripples as slopes: x and y, height, and the slopes squared, so far away their blur still knows how rough it was. */
export const RIPPLE_TILE = /* glsl */ `
uniform float seed;
/** Shortest and longest waves, as how many fit across, and how much they favour the wind's way. */
uniform vec3 band;
in vec2 vUv;
out vec4 outColour;
void main() {
  vec2 slope = vec2(0.0);
  float height = 0.0;
  const int COUNT = 220;
  for (int i = 0; i < COUNT; i++) {
    vec3 r = hash3(vec3(float(i), seed, 7.0));
    vec3 q = hash3(vec3(float(i), seed, 19.0));
    float many = band.x * pow(band.y / band.x, r.x);
    float way = (r.y - 0.5) * PI * band.z + (q.y - 0.5) * 0.6;
    vec2 k = round(many * vec2(cos(way), sin(way)));
    float n = length(k);
    if (n < 0.5) continue;
    // Each octave of ripples is about as steep as the next, which is what the wind leaves on real water.
    float steep = 0.6 + 0.8 * q.z;
    float at = 2.0 * PI * (dot(k, vUv) + r.z);
    // Sharper tops than troughs.
    slope += k / n * steep * (cos(at) + 0.35 * cos(2.0 * at));
    height += steep / n * (sin(at) + 0.175 * sin(2.0 * at));
  }
  slope *= 0.1;
  outColour = vec4(slope, height * 0.35, dot(slope, slope));
}
`;

const GRID = /* glsl */ `
float grid(vec2 p, float n, float s) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define G(o) hash3(vec3(mod(i + o, n), s)).x
  return mix(mix(G(vec2(0, 0)), G(vec2(1, 0)), f.x), mix(G(vec2(0, 1)), G(vec2(1, 1)), f.x), f.y);
}
float rough(vec2 uv, float n, float s, int octaves) {
  float sum = 0.0, size = 0.5;
  for (int i = 0; i < octaves; i++) { sum += size * grid(uv * n, n, s + float(i)); n *= 2.0; size *= 0.5; }
  return sum;
}
`;

/** Long ripples, fine ribs and broken lines of air. The tile stretches along the flow. */
export const RIB_TILE = /* glsl */ `
in vec2 vUv;
out vec4 outColour;
${GRID}
void main() {
  vec2 p = vUv;
  float sweep = rough(p, 4.0, 51.0, 4);
  p.x += 0.045 * sweep + 0.007 * rough(p, 17.0, 27.0, 4);
  float folds = rough(p, 13.0, 9.0, 4);
  float ribs = rough(p, 68.0, 32.0, 3);
  float bubbles = grid(p * 245.0, 245.0, 6.0);
  float thread = 1.0 - smoothstep(0.0, 0.045, abs(folds - 0.47));
  float air = thread * smoothstep(0.46, 0.69, sweep + 0.28 * (ribs - 0.45)) * bubbles;
  outColour = vec4(folds, ribs, air, bubbles);
}
`;

/**
 * Foam in four layers. Old foam is a net: bubbles gather in lines between cells of clear water. Red is that net,
 * high in the lines and low in the holes. Green is a finer net, blue is froth for relief, alpha is slow patches.
 */
export const FOAM_TILE = /* glsl */ `
in vec2 vUv;
out vec4 outColour;
${GRID}
/** Distance to the nearest and second nearest of scattered points. */
vec2 cells(vec2 uv, float n, float s) {
  vec2 p = uv * n, i = floor(p), f = fract(p);
  vec2 best = vec2(9.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(x, y);
    vec2 r = o + hash3(vec3(mod(i + o, n), s)).xy - f;
    float d = dot(r, r);
    if (d < best.x) best = vec2(d, best.x); else if (d < best.y) best.y = d;
  }
  return sqrt(best);
}
float net(vec2 uv, float n, float s) { vec2 c = cells(uv, n, s); return 1.0 - smoothstep(0.0, 0.75, c.y - c.x); }
void main() {
  vec2 bend = vec2(rough(vUv, 5.0, 3.0, 5), rough(vUv, 5.0, 23.0, 5)) - 0.5;
  vec2 fineBend = vec2(rough(vUv, 24.0, 43.0, 3), rough(vUv, 24.0, 53.0, 3)) - 0.5;
  vec2 uv = vUv + bend * 0.22 + fineBend * 0.03;
  float big = net(uv, 7.0, 1.0);
  float middle = net(uv + 0.31, 17.0, 2.0);
  float small = net(uv + fineBend * 0.02, 41.0, 5.0);
  float dust = net(vUv + fineBend * 0.02, 97.0, 9.0);
  float patches = rough(vUv + bend * 0.1, 3.0, 71.0, 5);
  float lace = 0.42 * big + 0.27 * middle + 0.17 * small + 0.14 * patches * 1.6;
  float fine = 0.45 * middle + 0.33 * small + 0.22 * dust;
  float froth = 0.0, size = 0.5, n = 9.0;
  for (int i = 0; i < 5; i++) { froth += size * (1.0 - cells(vUv + bend * 0.12, n, 80.0 + float(i)).x); n *= 2.0; size *= 0.55; }
  outColour = vec4(lace, fine, froth, patches);
}
`;

/** Noise in three directions for the whitewater. Red: heaped, like cauliflower. Green: finer. Blue and alpha: smooth. */
export const HEAP_TILE = /* glsl */ `
uniform float layer;
in vec2 vUv;
out vec4 outColour;
float cell(vec3 p, float n, float s) {
  p *= n;
  vec3 i = floor(p), f = fract(p);
  float best = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(x, y, z);
    vec3 r = o + hash3(mod(i + o, n) + s * 57.0) - f;
    best = min(best, dot(r, r));
  }
  return 1.0 - min(1.0, sqrt(best));
}
float soft(vec3 p, float n, float s) {
  p *= n;
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float sum = 0.0;
  for (int c = 0; c < 8; c++) {
    vec3 o = vec3(c & 1, (c >> 1) & 1, c >> 2);
    vec3 w = mix(1.0 - f, f, o);
    sum += w.x * w.y * w.z * hash3(mod(i + o, n) + s * 91.0).x;
  }
  return sum;
}
void main() {
  vec3 p = vec3(vUv, layer);
  vec3 q = p + 0.05 * (vec3(soft(p, 6.0, 1.0), soft(p, 6.0, 2.0), soft(p, 6.0, 3.0)) - 0.5);
  float big = 0.55 * cell(q, 4.0, 1.0) + 0.28 * cell(q, 9.0, 2.0) + 0.17 * cell(q, 18.0, 3.0);
  float fine = 0.6 * cell(q, 11.0, 4.0) + 0.4 * cell(p, 23.0, 5.0);
  float smoothOne = 0.5 * soft(p, 4.0, 6.0) + 0.3 * soft(p, 8.0, 7.0) + 0.2 * soft(p, 16.0, 8.0);
  float smoothTwo = 0.5 * soft(p, 5.0, 9.0) + 0.3 * soft(p, 10.0, 10.0) + 0.2 * soft(p, 21.0, 11.0);
  outColour = vec4(big, fine, smoothOne, smoothTwo);
}
`;

export const FULLSCREEN = /* glsl */ `
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
