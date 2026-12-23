/** Noise and beads of water for the pictures drawn once onto the rider and the board. */
export const BUMPS = /* glsl */ `
  float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float rough3(vec3 p) { return 0.5 * noise(p) + 0.3 * noise(p * 2.1 + 7.0) + 0.2 * noise(p * 4.3 + 3.0); }

  // How far a bead of water stands up here, m, with cells of that size and beads in a share that many of them.
  float drops(vec3 p, float size, float many) {
    vec3 g = p / size;
    vec3 i = floor(g);
    float best = 0.0;
    for (int n = 0; n < 8; n++) {
      vec3 c = i + vec3(n & 1, (n >> 1) & 1, (n >> 2) & 1);
      float r = hash(c + 3.7);
      if (r > many) continue;
      vec3 at = c + 0.5 * (vec3(hash(c), hash(c + 11.0), hash(c + 23.0)) - 0.5);
      float wide = 0.12 + 0.2 * hash(c + 5.0) * hash(c + 9.0);
      best = max(best, max(0.0, 1.0 - dot(g - at, g - at) / (wide * wide)) * wide);
    }
    return best * size;
  }`;

/** Grows a picture over its edges, so the empty parts next to them don't bleed in. */
export const GROW_EDGES = /* glsl */ `
  precision highp float;
  uniform sampler2D look, slopes;
  uniform int far;
  layout(location = 0) out vec4 outLook;
  layout(location = 1) out vec4 outSlopes;
  void main() {
    ivec2 at = ivec2(gl_FragCoord.xy), most = textureSize(look, 0) - 1;
    outLook = texelFetch(look, at, 0);
    outSlopes = texelFetch(slopes, at, 0);
    if (outLook.a > 0.0) return;
    vec4 a = vec4(0.0), b = vec4(0.0);
    float n = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      ivec2 to = clamp(at + ivec2(x, y) * far, ivec2(0), most);
      vec4 c = texelFetch(look, to, 0);
      if (c.a > 0.0) { a += c; b += texelFetch(slopes, to, 0); n++; }
    }
    if (n > 0.0) { outLook = a / n; outSlopes = b / n; }
  }`;
